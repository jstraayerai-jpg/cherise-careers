import type { Ctx } from "../context.ts";
import { getSettings, isDemoHousehold } from "../settings.ts";
import type { FulfillmentAdapter, Party } from "./adapter.ts";
import { LobAdapter } from "./lob.ts";
import { SimulatedAdapter } from "./simulated.ts";

const cache = new WeakMap<Ctx, FulfillmentAdapter[]>();

export function adapters(ctx: Ctx): FulfillmentAdapter[] {
  let list = cache.get(ctx);
  if (!list) {
    list = [new SimulatedAdapter()];
    if (ctx.config.lobApiKey) {
      list.push(new LobAdapter({ apiKey: ctx.config.lobApiKey, allowLive: ctx.config.allowLiveOrders, env: ctx.config.env, fetch: (...args) => ctx.fetch(...args) }));
    }
    cache.set(ctx, list);
  }
  return list;
}

export function getAdapter(ctx: Ctx, id: string): FulfillmentAdapter {
  const adapter = adapters(ctx).find((a) => a.id === id);
  if (!adapter) throw new Error(`The ${id} printer is no longer configured on this server.`);
  return adapter;
}

export interface Route {
  adapter: FulfillmentAdapter;
  /** Set when the preferred provider could not be used and the simulator stepped in. */
  fallbackReason: string | null;
  returnAddress: Party | null;
}

/** Which provider handles a card to this country — and, if not the one you chose, why. */
export function route(ctx: Ctx, householdId: string, country: string): Route {
  const all = adapters(ctx);
  const simulated = all[0];
  const settings = getSettings(ctx, householdId);
  const returnAddress = settings.fulfillment.returnAddress;
  if (isDemoHousehold(ctx, householdId)) return { adapter: simulated, fallbackReason: null, returnAddress };
  const wanted = settings.fulfillment.routing[country] ?? settings.fulfillment.routing.default ?? "simulated";
  if (wanted === "simulated") return { adapter: simulated, fallbackReason: null, returnAddress };
  const adapter = all.find((a) => a.id === wanted);
  if (!adapter) return { adapter: simulated, fallbackReason: `${wanted} is selected for ${country} but is not configured on the server, so this card is simulated.`, returnAddress };
  const up = adapter.available();
  if (!up.ok) return { adapter: simulated, fallbackReason: `${up.reason} This card is simulated.`, returnAddress };
  const can = adapter.supports(country, returnAddress);
  if (!can.ok) return { adapter: simulated, fallbackReason: `${can.reason} This card is simulated.`, returnAddress };
  return { adapter, fallbackReason: null, returnAddress };
}

export function fulfillmentStatus(ctx: Ctx, householdId: string) {
  const settings = getSettings(ctx, householdId);
  const demo = isDemoHousehold(ctx, householdId);
  return {
    demo,
    liveOrdersAllowed: ctx.config.allowLiveOrders,
    routing: settings.fulfillment.routing,
    returnAddress: settings.fulfillment.returnAddress,
    providers: [
      ...adapters(ctx).map((a) => ({ id: a.id, label: a.label, mode: a.mode(), configured: true, ...a.available(), kind: a.id === "simulated" ? "simulated" : "real" })),
      ...(ctx.config.lobApiKey ? [] : [{ id: "lob", label: "Lob", mode: "test" as const, configured: false, ok: false, reason: "Add LOB_API_KEY to the server's environment to connect Lob.", kind: "real" }]),
    ],
    planned: [
      { id: "printone", label: "Print.one (Netherlands)", note: "Researched for Denmark and Portugal; adapter not built yet." },
      { id: "echtpost", label: "EchtPost (Germany)", note: "Researched as a fallback; front image only." },
    ],
  };
}
