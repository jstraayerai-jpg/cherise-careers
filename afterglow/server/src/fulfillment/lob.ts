/**
 * Lob (lob.com) — prints in the United States and mails by USPS First-Class.
 * A real integration: with a `test_` key Lob validates and renders a proof but never
 * prints or mails; with a `live_` key it prints, mails and charges.
 *
 * Facts used here come from Lob's published OpenAPI description and help centre, as
 * recorded in docs/research/fulfillment-providers.md. Prices are Lob's list prices for
 * the free Developer plan and are not returned by the API — treat them as estimates.
 */
import type { CostEstimate, OrderMode, OrderStatus } from "../../../shared/types.ts";
import { getSpec } from "../../../shared/postcard/specs.ts";
import { ProviderError, type Availability, type FulfillmentAdapter, type Party, type StatusResult, type SubmitRequest, type SubmitResult } from "./adapter.ts";

const BASE = "https://api.lob.com/v1";
const DOMESTIC_CENTS = 91; // 4x6 First-Class, $0.909
const INTERNATIONAL_FEE_CENTS = 143; // $1.429 international 4x6 fee

export interface LobOptions {
  apiKey: string;
  allowLive: boolean;
  env: string;
  fetch: typeof fetch;
}

interface LobPostcard {
  id: string;
  status?: string;
  expected_delivery_date?: string | null;
  deleted?: boolean;
  failure_reason?: { message?: string } | null;
  tracking_events?: { name?: string; type?: string; time?: string }[];
  error?: { message?: string; status_code?: number };
}

export class LobAdapter implements FulfillmentAdapter {
  id = "lob";
  label = "Lob";
  idempotent = true; // Idempotency-Key header, honoured for 24 hours
  private opts: LobOptions;

  constructor(opts: LobOptions) {
    // Automated tests must never be able to reach a paid endpoint.
    if (opts.env === "test" && opts.apiKey.startsWith("live_")) throw new Error("Refusing to configure a live Lob key in a test environment.");
    this.opts = opts;
  }

  private get isLiveKey() {
    return this.opts.apiKey.startsWith("live_");
  }

  mode(): OrderMode {
    return this.isLiveKey ? "live" : "test";
  }

  available(): Availability {
    if (!/^(test|live)_/.test(this.opts.apiKey)) return { ok: false, reason: "LOB_API_KEY should start with test_ or live_." };
    if (this.isLiveKey && !this.opts.allowLive) {
      return { ok: false, reason: "A live Lob key is set, but real orders are switched off. Set AFTERGLOW_ALLOW_LIVE_ORDERS=true when you are ready to send real post." };
    }
    return { ok: true, reason: null };
  }

  supports(country: string, returnAddress: Party | null): Availability {
    if (country === "US") return { ok: true, reason: null };
    // Lob: international mail requires a US-based return address.
    if (returnAddress?.address.country !== "US") {
      return { ok: false, reason: "Lob needs a United States return address to mail abroad. Add one in Settings (a US relative's address works), or route this country elsewhere." };
    }
    return { ok: true, reason: null };
  }

  specFor() {
    return getSpec("lob-4x6");
  }

  quote(country: string): CostEstimate {
    const domestic = country === "US";
    const postage = domestic ? 0 : INTERNATIONAL_FEE_CENTS;
    return {
      provider: this.id,
      mode: this.mode(),
      currency: "USD",
      printCents: DOMESTIC_CENTS,
      postageCents: postage,
      totalCents: DOMESTIC_CENTS + postage,
      basis: "price-list",
      note: domestic
        ? "Lob list price for a 4×6 First-Class postcard, printing and postage together. The API does not return a price."
        : "Lob list price plus its international fee. Lob does not state whether the fee replaces or adds to the base price; this assumes it adds.",
      deliveryDays: domestic ? [7, 11] : [14, 25],
      printedIn: "United States",
    };
  }

  private async call(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<LobPostcard> {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Basic ${Buffer.from(`${this.opts.apiKey}:`).toString("base64")}`);
    if (init.idempotencyKey) headers.set("idempotency-key", init.idempotencyKey);
    let res: Response;
    try {
      res = await this.opts.fetch(`${BASE}${path}`, { ...init, headers, signal: AbortSignal.timeout(60_000) });
    } catch (err) {
      throw new ProviderError(`Could not reach Lob (${err instanceof Error ? err.message : "network error"}).`, true);
    }
    let body: LobPostcard;
    try {
      body = (await res.json()) as LobPostcard;
    } catch {
      throw new ProviderError(`Lob answered ${res.status} with something unreadable.`, res.status >= 500);
    }
    if (!res.ok) {
      const message = body.error?.message ?? `Lob answered ${res.status}`;
      // 429 and 5xx are worth another try; 4xx means the request itself is wrong.
      throw new ProviderError(`Lob: ${message}`, res.status === 429 || res.status >= 500);
    }
    return body;
  }

  async submit(req: SubmitRequest): Promise<SubmitResult> {
    const ok = this.available();
    if (!ok.ok) throw new ProviderError(ok.reason!, false);
    const form = new FormData();
    const party = (prefix: "to" | "from", p: Party) => {
      form.set(`${prefix}[name]`, p.name.slice(0, 40));
      form.set(`${prefix}[address_line1]`, p.address.line1);
      if (p.address.line2) form.set(`${prefix}[address_line2]`, p.address.line2);
      form.set(`${prefix}[address_city]`, p.address.city);
      if (p.address.region) form.set(`${prefix}[address_state]`, p.address.region);
      form.set(`${prefix}[address_zip]`, p.address.postalCode);
      form.set(`${prefix}[address_country]`, p.address.country);
    };
    party("to", req.to);
    if (req.from) party("from", req.from);
    form.set("description", req.description.slice(0, 255));
    form.set("size", "4x6");
    form.set("mail_type", "usps_first_class");
    form.set("use_type", "operational");
    for (const [k, v] of Object.entries(req.metadata)) form.set(`metadata[${k}]`, v.slice(0, 500));
    form.set("front", new Blob([new Uint8Array(req.front)], { type: "image/jpeg" }), "front.jpg");
    form.set("back", new Blob([new Uint8Array(req.back)], { type: "image/jpeg" }), "back.jpg");
    const card = await this.call("/postcards", { method: "POST", body: form, idempotencyKey: req.idempotencyKey });
    if (card.status === "failed") throw new ProviderError(`Lob could not render the artwork: ${card.failure_reason?.message ?? "unknown reason"}`, false);
    return {
      providerOrderId: card.id,
      status: "submitted",
      expectedDelivery: card.expected_delivery_date ?? null,
      note: this.mode() === "test" ? "Lob test mode: a proof was rendered. Nothing is printed or mailed." : "Accepted by Lob.",
    };
  }

  async status(providerOrderId: string): Promise<StatusResult> {
    const card = await this.call(`/postcards/${encodeURIComponent(providerOrderId)}`);
    if (card.deleted) return { status: "cancelled", note: "Cancelled at Lob." };
    if (card.status === "failed") return { status: "failed", note: card.failure_reason?.message ?? "Lob could not produce this card." };
    const events = card.tracking_events ?? [];
    const last = events[events.length - 1];
    const map: Record<string, OrderStatus> = {
      Mailed: "mailed",
      "In Transit": "in_transit",
      "In Local Area": "in_transit",
      "Processed for Delivery": "in_transit",
      "International Exit": "in_transit",
      Delivered: "delivered",
      "Re-Routed": "in_transit",
      "Returned to Sender": "needs_attention",
    };
    const status: OrderStatus = last?.name && map[last.name] ? map[last.name] : card.status === "rendered" ? "in_production" : "submitted";
    return { status, expectedDelivery: card.expected_delivery_date ?? null, note: last?.name ?? (this.mode() === "test" ? "Test mode — no tracking" : undefined) };
  }

  async cancel(providerOrderId: string): Promise<void> {
    // Lob allows cancellation for a few minutes after creation.
    await this.call(`/postcards/${encodeURIComponent(providerOrderId)}`, { method: "DELETE" });
  }
}
