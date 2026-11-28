import { DateTime } from "luxon";
import { FREQUENCIES } from "../../shared/types.ts";
import type { Ctx } from "./context.ts";
import { getSettings, isDemoHousehold } from "./settings.ts";
import { listRecipients } from "./recipients.ts";
import { newId, now } from "./util.ts";

export interface CostInput {
  category: "ai" | "print" | "postage";
  amountMicros: number;
  currency: string;
  simulated?: boolean;
  refType?: string;
  refId?: string;
  detail?: string;
}

export function recordCost(ctx: Ctx, householdId: string, c: CostInput): void {
  ctx.db
    .prepare("INSERT INTO cost_events (id, household_id, at, category, amount_micros, currency, simulated, ref_type, ref_id, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(newId("cst"), householdId, now(), c.category, Math.round(c.amountMicros), c.currency, c.simulated ? 1 : 0, c.refType ?? null, c.refId ?? null, c.detail ?? null);
}

export function convert(amount: number, from: string, to: string, fx: Record<string, number>): number {
  if (from === to) return amount;
  const a = fx[from];
  const b = fx[to];
  if (!a || !b) return amount; // unknown currency: show it unconverted rather than invent a rate
  return (amount * a) / b;
}

/** Real money committed to print and postage this calendar month, in the budget currency (cents). */
export function monthSpendCents(ctx: Ctx, householdId: string, at = new Date()): number {
  const settings = getSettings(ctx, householdId);
  const start = DateTime.fromJSDate(at, { zone: settings.household.timezone }).startOf("month").toUTC().toISO()!;
  const rows = ctx.db
    .prepare(
      // Only orders that are going out or have gone out. One that is waiting on you has cost nothing yet.
      `SELECT total_cents, currency FROM orders WHERE household_id = ? AND mode = 'live' AND created_at >= ?
       AND status NOT IN ('cancelled','failed','needs_attention')`,
    )
    .all(householdId, start) as { total_cents: number; currency: string }[];
  return Math.round(rows.reduce((sum, r) => sum + convert(r.total_cents, r.currency, settings.automation.budgetCurrency, settings.display.fx), 0));
}

// Storage is priced like typical S3-compatible object storage; on your own disk it is effectively free.
const STORAGE_EUR_PER_GB_MONTH = 0.015;

export async function costSummary(ctx: Ctx, householdId: string) {
  const settings = getSettings(ctx, householdId);
  const { currency, fx } = settings.display;
  const zone = settings.household.timezone;
  const demo = isDemoHousehold(ctx, householdId);
  const monthStart = DateTime.now().setZone(zone).startOf("month");
  const events = ctx.db
    .prepare("SELECT at, category, amount_micros, currency, simulated FROM cost_events WHERE household_id = ? AND at >= ? ORDER BY at ASC")
    .all(householdId, monthStart.minus({ months: 11 }).toUTC().toISO()) as { at: string; category: "ai" | "print" | "postage"; amount_micros: number; currency: string; simulated: number }[];

  const months: { key: string; label: string; ai: number; print: number; postage: number; simulated: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const m = monthStart.minus({ months: i });
    months.push({ key: m.toFormat("yyyy-MM"), label: m.toFormat("LLL"), ai: 0, print: 0, postage: 0, simulated: 0 });
  }
  for (const e of events) {
    const key = DateTime.fromISO(e.at, { zone }).toFormat("yyyy-MM");
    const month = months.find((m) => m.key === key);
    if (!month) continue;
    const value = convert(e.amount_micros / 1e6, e.currency, currency, fx);
    if (e.simulated) month.simulated += value;
    else month[e.category] += value;
  }

  const bytes = await ctx.storage.usage(`h/${householdId}`);
  const storageMonthly = convert((bytes / 1e9) * STORAGE_EUR_PER_GB_MONTH, "EUR", currency, fx);

  // What each recipient costs at their current frequency, from the most recent real or estimated price.
  const recipients = listRecipients(ctx, householdId).map((r) => {
    const last = ctx.db
      .prepare("SELECT estimate_json FROM postcards WHERE recipient_id = ? AND estimate_json IS NOT NULL ORDER BY created_at DESC LIMIT 1")
      .get(r.id) as { estimate_json: string } | undefined;
    const est = last ? (JSON.parse(last.estimate_json) as { totalCents: number; currency: string; provider: string; mode: string; basis: string }) : null;
    const perCard = est ? convert(est.totalCents / 100, est.currency, currency, fx) : null;
    const perYear = FREQUENCIES.find((f) => f.id === r.frequency)?.perYear ?? 52;
    const spent = ctx.db
      .prepare("SELECT COALESCE(SUM(total_cents),0) AS cents, COUNT(*) AS n, MAX(currency) AS currency FROM orders WHERE recipient_id = ? AND mode = 'live' AND status NOT IN ('cancelled','failed')")
      .get(r.id) as { cents: number; n: number; currency: string | null };
    return {
      id: r.id,
      name: r.name,
      country: r.address.country,
      frequency: r.frequency,
      status: r.status,
      perCard,
      perYear,
      annual: perCard != null && r.status === "active" ? perCard * perYear : null,
      provider: est?.provider ?? null,
      basis: est?.basis ?? null,
      simulated: est?.mode === "simulated",
      sentLive: spent.n,
      spentLive: convert(spent.cents / 100, spent.currency ?? currency, currency, fx),
    };
  });

  const thisMonth = months[months.length - 1];
  const aiLast3 = months.slice(-3).reduce((s, m) => s + m.ai, 0) / 3;
  const annualPostcards = recipients.reduce((s, r) => s + (r.annual ?? 0), 0);
  return {
    currency,
    demo,
    months,
    thisMonth: { ai: thisMonth.ai, print: thisMonth.print, postage: thisMonth.postage, storage: storageMonthly, total: thisMonth.ai + thisMonth.print + thisMonth.postage + storageMonthly, simulated: thisMonth.simulated },
    storage: { bytes, monthly: storageMonthly, note: "Estimated at typical object-storage rates. On your own disk this is already paid for." },
    recipients,
    projection: { postcards: annualPostcards, ai: aiLast3 * 12, storage: storageMonthly * 12, total: annualPostcards + aiLast3 * 12 + storageMonthly * 12 },
    budget: { monthlyCents: settings.automation.monthlyBudgetCents, currency: settings.automation.budgetCurrency, spentCents: monthSpendCents(ctx, householdId) },
    fxNote: `Converted to ${currency} at the rates in Settings (not live).`,
  };
}
