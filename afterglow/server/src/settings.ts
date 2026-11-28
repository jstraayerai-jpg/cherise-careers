import type { Settings } from "../../shared/types.ts";
import type { Ctx } from "./context.ts";
import { notFound, parseJson, newId, now } from "./util.ts";

export const DEFAULT_SETTINGS: Settings = {
  household: { name: "Our family", timezone: "Europe/Lisbon" },
  schedule: { weekday: 7, hour: 8, minute: 0 },
  automation: { paused: false, autoSend: false, monthlyBudgetCents: 4000, budgetCurrency: "EUR" },
  consent: { parentalConsentAt: null, parentalConsentBy: null },
  ai: { provider: "local", scope: "eligible", thumbnailPx: 512 },
  privacy: {
    keepLocation: false,
    // Photographs you add to the Afterglow album are the explicit "may be shared" gesture.
    // Anything uploaded by hand stays private until you say otherwise.
    defaultSharing: { upload: "private", companion: "eligible", shortcut: "eligible", api: "private", demo: "eligible" },
  },
  fulfillment: { routing: { default: "simulated" }, returnAddress: null },
  notifications: { slackWebhookUrl: null, webhookUrl: null, ntfyTopicUrl: null },
  // Approximate conversion to the display currency. Edit in Settings; nothing is fetched live.
  display: { currency: "EUR", fx: { EUR: 1, USD: 0.92, GBP: 1.17, DKK: 0.134, AUD: 0.6 } },
};

/**
 * Deep merge where `undefined` means "leave alone" and `null` means "clear".
 * The distinction matters: withdrawing consent and removing a webhook are both a null.
 */
function merge<T>(base: T, patch: unknown): T {
  if (patch === undefined) return base;
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch as T;
  if (base == null || typeof base !== "object" || Array.isArray(base)) return patch as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    out[k] = merge((base as Record<string, unknown>)[k], v);
  }
  return out as T;
}

export function getSettings(ctx: Ctx, householdId: string): Settings {
  const row = ctx.db.prepare("SELECT name, settings_json FROM households WHERE id = ?").get(householdId) as { name: string; settings_json: string } | undefined;
  if (!row) throw notFound("Household not found");
  const settings = merge(DEFAULT_SETTINGS, parseJson(row.settings_json, {}));
  settings.household.name = row.name;
  return settings;
}

export function updateSettings(ctx: Ctx, householdId: string, patch: unknown): Settings {
  const next = merge(getSettings(ctx, householdId), patch);
  ctx.db.prepare("UPDATE households SET settings_json = ?, name = ? WHERE id = ?").run(JSON.stringify(next), next.household.name, householdId);
  return next;
}

export function createHousehold(ctx: Ctx, name: string, isDemo = false, patch: unknown = {}): string {
  const id = newId("hh");
  const settings = merge(merge(DEFAULT_SETTINGS, { household: { name } }), patch);
  ctx.db.prepare("INSERT INTO households (id, name, is_demo, settings_json, created_at) VALUES (?, ?, ?, ?, ?)").run(id, name, isDemo ? 1 : 0, JSON.stringify(settings), now());
  return id;
}

export function isDemoHousehold(ctx: Ctx, householdId: string): boolean {
  const row = ctx.db.prepare("SELECT is_demo FROM households WHERE id = ?").get(householdId) as { is_demo: number } | undefined;
  return !!row?.is_demo;
}

/** Secrets never leave the server: webhook URLs are reduced to "configured" for the client. */
export function redactSettings(s: Settings): Settings {
  const mask = (v: string | null) => (v ? `${v.slice(0, 24)}…` : null);
  return { ...s, notifications: { slackWebhookUrl: mask(s.notifications.slackWebhookUrl), webhookUrl: mask(s.notifications.webhookUrl), ntfyTopicUrl: mask(s.notifications.ntfyTopicUrl) } };
}

export function audit(ctx: Ctx, householdId: string, actor: string, action: string, detail?: string): void {
  ctx.db.prepare("INSERT INTO audit_log (id, household_id, at, actor, action, detail) VALUES (?, ?, ?, ?, ?, ?)").run(newId("aud"), householdId, now(), actor, action, detail ?? null);
}
