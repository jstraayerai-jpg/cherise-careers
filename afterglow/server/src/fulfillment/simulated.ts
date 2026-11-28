/**
 * The simulated printer. Nothing leaves this machine and nothing is charged.
 * Every identifier it issues starts with SIM- and every order it touches is stored with
 * mode "simulated", so the interface can never present one as real post.
 */
import type { CostEstimate, OrderStatus } from "../../../shared/types.ts";
import { getSpec } from "../../../shared/postcard/specs.ts";
import { randomToken } from "../util.ts";
import type { FulfillmentAdapter, StatusResult, SubmitRequest, SubmitResult } from "./adapter.ts";

// Placeholder prices (US cents) so the cost screens have something to show. They are not quotes.
const PLACEHOLDER: Record<string, [number, number]> = { US: [62, 61], DK: [70, 180], PT: [70, 150] };

const TIMELINE: [number, OrderStatus, string][] = [
  [0, "submitted", "Simulated: accepted"],
  [20_000, "in_production", "Simulated: printing"],
  [60_000, "mailed", "Simulated: handed to the post"],
  [150_000, "in_transit", "Simulated: on its way"],
  [300_000, "delivered", "Simulated: delivered"],
];

export class SimulatedAdapter implements FulfillmentAdapter {
  id = "simulated";
  label = "Simulated printer";
  idempotent = true;
  private seen = new Map<string, string>();

  mode() {
    return "simulated" as const;
  }
  available() {
    return { ok: true, reason: null };
  }
  supports() {
    return { ok: true, reason: null };
  }
  specFor() {
    return getSpec("sim-a6");
  }
  quote(country: string): CostEstimate {
    const [print, postage] = PLACEHOLDER[country] ?? [70, 190];
    return {
      provider: this.id,
      mode: "simulated",
      currency: "USD",
      printCents: print,
      postageCents: postage,
      totalCents: print + postage,
      basis: "simulated",
      note: "Placeholder price. Nothing is printed, mailed or charged.",
      deliveryDays: null,
      printedIn: null,
    };
  }
  async submit(req: SubmitRequest): Promise<SubmitResult> {
    const existing = this.seen.get(req.idempotencyKey);
    const id = existing ?? `SIM-${randomToken(6).toUpperCase().replace(/[^A-Z0-9]/g, "X")}`;
    this.seen.set(req.idempotencyKey, id);
    return { providerOrderId: id, status: "submitted", expectedDelivery: null, note: "Simulated order — nothing was sent to a printer." };
  }
  async status(_id: string, submittedAt: string | null): Promise<StatusResult> {
    const elapsed = submittedAt ? Date.now() - Date.parse(submittedAt) : 0;
    let current = TIMELINE[0];
    for (const step of TIMELINE) if (elapsed >= step[0]) current = step;
    return { status: current[1], note: current[2] };
  }
  async cancel(): Promise<void> {
    /* nothing to cancel */
  }
}
