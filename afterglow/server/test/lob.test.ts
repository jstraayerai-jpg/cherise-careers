/**
 * The Lob adapter, against a stubbed `fetch`. These pin the wire format (so a real key
 * works the first time) and the rules that keep test keys, live keys and "no key"
 * apart. No request ever leaves the process.
 */
import { describe, expect, it } from "vitest";
import { ProviderError, type SubmitRequest } from "../src/fulfillment/adapter.ts";
import { LobAdapter } from "../src/fulfillment/lob.ts";
import { adapters } from "../src/fulfillment/registry.ts";
import { getSpec } from "../../shared/postcard/specs.ts";
import { makeCtx } from "./helpers.ts";

const TEST_KEY = "test_0000000000000000000000000000fake";
// A placeholder with the live prefix. It is not a key and nothing is ever sent with it.
const LIVE_PREFIXED = "live_0000000000000000000000000000fake";

interface Seen {
  url: string;
  init: RequestInit;
  headers: Headers;
}

function stub(reply: (seen: Seen) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  const fetchStub: typeof fetch = async (input, init = {}) => {
    const s = { url: String(input), init, headers: new Headers(init.headers) };
    seen.push(s);
    return reply(s);
  };
  return { seen, fetch: fetchStub };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const noNetwork: typeof fetch = async (input) => {
  throw new Error(`no network call was expected, got ${String(input)}`);
};

const US = { name: "Carol Bennett", address: { line1: "1425 Seagrape Lane", line2: "Apt 3", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" } };
const DK = { name: "Inge og Søren Madsen", address: { line1: "Birkevej 12", city: "Aarhus C", postalCode: "8000", country: "DK" } };

const request = (over: Partial<SubmitRequest> = {}): SubmitRequest => ({
  idempotencyKey: "afterglow:hh_1:2026-W48:rcp_1",
  description: "Afterglow 2026-W48 US",
  to: US,
  from: null,
  front: Buffer.from("FRONT-JPEG-BYTES"),
  back: Buffer.from("BACK-JPEG-BYTES"),
  spec: getSpec("lob-4x6"),
  metadata: { week: "2026-W48", order: "ord_1" },
  ...over,
});

describe("keys and modes", () => {
  it("refuses to be built with a live key in the test environment", () => {
    expect(() => new LobAdapter({ apiKey: LIVE_PREFIXED, allowLive: true, env: "test", fetch: noNetwork })).toThrow(/live Lob key in a test environment/);
  });

  it("an instance configured with a live key in the test environment cannot produce an adapter at all", () => {
    const t = makeCtx({ lobApiKey: LIVE_PREFIXED, allowLiveOrders: true });
    expect(() => adapters(t.ctx)).toThrow(/test environment/);
  });

  it("reads test or live from the key prefix", () => {
    expect(new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "test", fetch: noNetwork }).mode()).toBe("test");
    expect(new LobAdapter({ apiKey: LIVE_PREFIXED, allowLive: true, env: "production", fetch: noNetwork }).mode()).toBe("live");
  });

  it("a test key is available without any switch", () => {
    expect(new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "development", fetch: noNetwork }).available()).toEqual({ ok: true, reason: null });
  });

  it("a live key is unavailable until real orders are switched on", () => {
    const off = new LobAdapter({ apiKey: LIVE_PREFIXED, allowLive: false, env: "production", fetch: noNetwork });
    expect(off.available().ok).toBe(false);
    expect(off.available().reason).toMatch(/AFTERGLOW_ALLOW_LIVE_ORDERS/);
    expect(new LobAdapter({ apiKey: LIVE_PREFIXED, allowLive: true, env: "production", fetch: noNetwork }).available().ok).toBe(true);
  });

  it("a live key that is not switched on makes no network call when asked to submit", async () => {
    const { seen, fetch } = stub(() => json({ id: "psc_should_not_happen" }));
    const lob = new LobAdapter({ apiKey: LIVE_PREFIXED, allowLive: false, env: "production", fetch });
    await expect(lob.submit(request())).rejects.toMatchObject({ retryable: false });
    expect(seen).toHaveLength(0);
  });

  it("rejects something that is not a Lob key", () => {
    const bad = new LobAdapter({ apiKey: "sk-not-a-lob-key", allowLive: false, env: "development", fetch: noNetwork });
    expect(bad.available().ok).toBe(false);
  });
});

describe("where it can mail", () => {
  const lob = new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "test", fetch: noNetwork });

  it("mails within the United States without a return address", () => {
    expect(lob.supports("US", null).ok).toBe(true);
  });

  it("cannot mail abroad without a United States return address", () => {
    const none = lob.supports("DK", null);
    expect(none.ok).toBe(false);
    expect(none.reason).toMatch(/return address/i);
    expect(lob.supports("DK", { name: "Us", address: { line1: "Rua A 1", city: "Lisboa", postalCode: "1200-109", country: "PT" } }).ok).toBe(false);
    expect(lob.supports("DK", US).ok).toBe(true);
    expect(lob.supports("PT", US).ok).toBe(true);
  });

  it("uses the 4×6 card: 1875 × 1275 px with bleed at 300 dpi", () => {
    const spec = lob.specFor();
    expect(spec.id).toBe("lob-4x6");
    expect(Math.round((spec.trimW + 2 * spec.bleed) * spec.dpi)).toBe(1875);
    expect(Math.round((spec.trimH + 2 * spec.bleed) * spec.dpi)).toBe(1275);
    expect(spec.addressing).toBe("provider");
  });

  it("quotes from the price list, in dollars, and more for a card that leaves the country", () => {
    const home = lob.quote("US");
    const abroad = lob.quote("DK");
    expect(home).toMatchObject({ provider: "lob", mode: "test", currency: "USD", basis: "price-list", printedIn: "United States" });
    expect(home.totalCents).toBe(home.printCents + home.postageCents);
    expect(home.totalCents).toBeGreaterThanOrEqual(85);
    expect(home.totalCents).toBeLessThanOrEqual(110);
    expect(abroad.totalCents).toBeGreaterThan(home.totalCents);
    expect(abroad.note).toMatch(/international/i);
  });
});

describe("creating a postcard", () => {
  it("posts multipart to /v1/postcards with Basic auth and the idempotency key", async () => {
    const { seen, fetch } = stub(() => json({ id: "psc_208e45e48d271294", status: "processed", expected_delivery_date: "2026-12-09" }));
    const lob = new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "test", fetch });

    const result = await lob.submit(request({ from: US }));

    expect(result).toMatchObject({ providerOrderId: "psc_208e45e48d271294", status: "submitted", expectedDelivery: "2026-12-09" });
    expect(seen).toHaveLength(1);
    const { url, init, headers } = seen[0];
    expect(url).toBe("https://api.lob.com/v1/postcards");
    expect(init.method).toBe("POST");
    expect(headers.get("authorization")).toBe(`Basic ${Buffer.from(`${TEST_KEY}:`).toString("base64")}`);
    expect(headers.get("idempotency-key")).toBe("afterglow:hh_1:2026-W48:rcp_1");
    // fetch must set the multipart boundary itself
    expect(headers.get("content-type")).toBeNull();

    const form = init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get("to[name]")).toBe("Carol Bennett");
    expect(form.get("to[address_line1]")).toBe("1425 Seagrape Lane");
    expect(form.get("to[address_line2]")).toBe("Apt 3");
    expect(form.get("to[address_city]")).toBe("Sarasota");
    expect(form.get("to[address_state]")).toBe("FL");
    expect(form.get("to[address_zip]")).toBe("34236");
    expect(form.get("to[address_country]")).toBe("US");
    expect(form.get("from[address_country]")).toBe("US");
    expect(form.get("size")).toBe("4x6");
    expect(form.get("mail_type")).toBe("usps_first_class");
    expect(form.get("use_type")).toBe("operational");
    expect(form.get("description")).toBe("Afterglow 2026-W48 US");
    expect(form.get("metadata[week]")).toBe("2026-W48");

    const front = form.get("front") as File;
    const back = form.get("back") as File;
    expect(front.type).toBe("image/jpeg");
    expect(back.type).toBe("image/jpeg");
    expect(Buffer.from(await front.arrayBuffer()).toString()).toBe("FRONT-JPEG-BYTES");
    expect(Buffer.from(await back.arrayBuffer()).toString()).toBe("BACK-JPEG-BYTES");
  });

  it("sends no return address when there is none, and omits empty optional lines", async () => {
    const { seen, fetch } = stub(() => json({ id: "psc_1" }));
    const lob = new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "test", fetch });
    await lob.submit(request({ to: DK }));
    const form = seen[0].init.body as FormData;
    expect([...form.keys()].some((k) => k.startsWith("from["))).toBe(false);
    expect(form.has("to[address_line2]")).toBe(false);
    expect(form.has("to[address_state]")).toBe(false);
    expect(form.get("to[address_country]")).toBe("DK");
    expect(form.get("to[name]")).toBe("Inge og Søren Madsen");
  });

  it("keeps the recipient's name within Lob's 40-character limit", async () => {
    const { seen, fetch } = stub(() => json({ id: "psc_1" }));
    const lob = new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "test", fetch });
    await lob.submit(request({ to: { ...US, name: "Grandmother Carolina Bennett-Fitzgerald of Sarasota" } }));
    expect(String((seen[0].init.body as FormData).get("to[name]")).length).toBeLessThanOrEqual(40);
  });

  it("says plainly that a test-mode card is not mailed", async () => {
    const { fetch } = stub(() => json({ id: "psc_1" }));
    const result = await new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "test", fetch }).submit(request());
    expect(result.note).toMatch(/test mode/i);
    expect(result.note).toMatch(/nothing is printed or mailed/i);
  });
});

describe("when Lob says no, or cannot be reached", () => {
  const submitWith = async (reply: () => Response | Promise<Response>) => {
    const { fetch } = stub(reply);
    const lob = new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "test", fetch });
    return lob.submit(request()).then(
      () => null,
      (err: unknown) => err as ProviderError,
    );
  };

  it("treats 5xx and 429 as worth another try", async () => {
    for (const status of [500, 502, 503, 429]) {
      const err = await submitWith(() => json({ error: { message: "try later", status_code: status } }, status));
      expect(err).toBeInstanceOf(ProviderError);
      expect(err?.retryable).toBe(true);
    }
  });

  it("treats a 4xx as final and passes on Lob's own explanation", async () => {
    for (const status of [400, 401, 403, 404, 422]) {
      const err = await submitWith(() => json({ error: { message: "address_zip is invalid", status_code: status } }, status));
      expect(err).toBeInstanceOf(ProviderError);
      expect(err?.retryable).toBe(false);
      expect(err?.message).toContain("address_zip is invalid");
    }
  });

  it("treats a dropped connection as worth another try", async () => {
    const err = await submitWith(() => {
      throw new TypeError("fetch failed");
    });
    expect(err).toBeInstanceOf(ProviderError);
    expect(err?.retryable).toBe(true);
  });

  it("treats an unreadable gateway error as worth another try", async () => {
    const err = await submitWith(() => new Response("<html>Bad gateway</html>", { status: 502 }));
    expect(err?.retryable).toBe(true);
  });

  it("treats artwork Lob could not render as final", async () => {
    const err = await submitWith(() => json({ id: "psc_1", status: "failed", failure_reason: { message: "File is not 6.25x4.25 inches" } }));
    expect(err?.retryable).toBe(false);
    expect(err?.message).toContain("6.25x4.25");
  });

  it("never puts the API key in an error message", async () => {
    const err = await submitWith(() => json({ error: { message: "Your API key is invalid" } }, 401));
    expect(err?.message).not.toContain(TEST_KEY);
  });
});

describe("following a card", () => {
  const statusFor = async (body: unknown) => {
    const { seen, fetch } = stub(() => json(body));
    const lob = new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "test", fetch });
    const result = await lob.status("psc_abc");
    expect(seen[0].url).toBe("https://api.lob.com/v1/postcards/psc_abc");
    expect(seen[0].init.method ?? "GET").toBe("GET");
    return result;
  };

  it("maps Lob's tracking events to Afterglow's statuses, using the latest one", async () => {
    const events = (...names: string[]) => ({ id: "psc_abc", status: "rendered", tracking_events: names.map((name) => ({ name, type: "normal" })) });
    expect((await statusFor(events("Mailed"))).status).toBe("mailed");
    expect((await statusFor(events("Mailed", "In Transit"))).status).toBe("in_transit");
    expect((await statusFor(events("Mailed", "In Transit", "In Local Area"))).status).toBe("in_transit");
    expect((await statusFor(events("Mailed", "In Transit", "Processed for Delivery", "Delivered"))).status).toBe("delivered");
    expect((await statusFor(events("Mailed", "International Exit"))).status).toBe("in_transit");
    expect((await statusFor(events("Mailed", "Returned to Sender"))).status).toBe("needs_attention");
  });

  it("reports production states before anything has been scanned", async () => {
    expect((await statusFor({ id: "psc_abc", status: "processed", tracking_events: [] })).status).toBe("submitted");
    expect((await statusFor({ id: "psc_abc", status: "rendered", tracking_events: [], expected_delivery_date: "2026-12-10" }))).toMatchObject({ status: "in_production", expectedDelivery: "2026-12-10" });
  });

  it("reports a cancelled or failed card as such", async () => {
    expect((await statusFor({ id: "psc_abc", deleted: true })).status).toBe("cancelled");
    expect((await statusFor({ id: "psc_abc", status: "failed", failure_reason: { message: "bad PDF" } }))).toMatchObject({ status: "failed", note: "bad PDF" });
  });

  it("cancels with DELETE on the card", async () => {
    const { seen, fetch } = stub(() => json({ id: "psc_abc", deleted: true }));
    await new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "test", fetch }).cancel("psc_abc");
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("https://api.lob.com/v1/postcards/psc_abc");
    expect(seen[0].init.method).toBe("DELETE");
  });

  it("surfaces a refused cancellation instead of pretending it worked", async () => {
    const { fetch } = stub(() => json({ error: { message: "Postcard is too far along to cancel" } }, 422));
    await expect(new LobAdapter({ apiKey: TEST_KEY, allowLive: false, env: "test", fetch }).cancel("psc_abc")).rejects.toThrow(/too far along/);
  });
});
