/**
 * Orders. The rules that protect against a double charge or a second card in the post:
 *
 *   1. One order row per (household, week, recipient) — enforced by a UNIQUE key, so a
 *      second approval, a retried job or a crashed process can never create another.
 *   2. The same key is sent to the provider as its idempotency key.
 *   3. If a submission's outcome is unknown and the provider cannot de-duplicate, the
 *      order stops at "needs attention" and a person decides.
 *   4. Real orders need parental consent, a monthly budget with room in it, automations
 *      not paused, and the server-level live-orders switch.
 */
import type { Order, OrderStatus } from "../../../shared/types.ts";
import type { Ctx } from "../context.ts";
import { convert, monthSpendCents, recordCost } from "../costs.ts";
import { enqueue, PermanentError, registerHandler } from "../jobs/queue.ts";
import { notify } from "../notify.ts";
import { getOrder, getPostcard, plansFor, refreshEditionStatus, setPostcardStatus } from "../postcards/repo.ts";
import { buildPdf, rasterize } from "../postcards/raster.ts";
import { getSpec } from "../../../shared/postcard/specs.ts";
import { getRecipient } from "../recipients.ts";
import { audit, getSettings } from "../settings.ts";
import { errorMessage, HttpError, newId, now, parseJson } from "../util.ts";
import { ProviderError } from "./adapter.ts";
import { getAdapter, route } from "./registry.ts";

const TERMINAL: OrderStatus[] = ["delivered", "cancelled", "failed"];

function addEvent(ctx: Ctx, orderId: string, status: string, note?: string): void {
  const row = ctx.db.prepare("SELECT events_json FROM orders WHERE id = ?").get(orderId) as { events_json: string };
  const events = parseJson<Order["events"]>(row.events_json, []);
  const last = events[events.length - 1];
  if (last && last.status === status && last.note === note) return;
  events.push({ at: now(), status, ...(note ? { note } : {}) });
  ctx.db.prepare("UPDATE orders SET events_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(events.slice(-30)), now(), orderId);
}

function setStatus(ctx: Ctx, orderId: string, status: OrderStatus, note?: string, error: string | null = null): void {
  ctx.db.prepare("UPDATE orders SET status = ?, last_error = ?, updated_at = ? WHERE id = ?").run(status, error, now(), orderId);
  addEvent(ctx, orderId, status, note);
}

/** Why a card may not be sent right now, in words a parent can act on. Null means it may. */
export function sendBlocker(ctx: Ctx, householdId: string, mode: Order["mode"], estimateCents: number, currency: string): string | null {
  const settings = getSettings(ctx, householdId);
  if (settings.automation.paused) return "Everything is paused. Resume automations to send post.";
  if (mode === "simulated") return null;
  if (!settings.consent.parentalConsentAt) return "Confirm parental consent in Settings before any photograph is sent to a printer.";
  if (mode === "live") {
    const spent = monthSpendCents(ctx, householdId);
    const add = Math.round(convert(estimateCents, currency, settings.automation.budgetCurrency, settings.display.fx));
    if (spent + add > settings.automation.monthlyBudgetCents) {
      return `This would pass your monthly limit (${(settings.automation.monthlyBudgetCents / 100).toFixed(2)} ${settings.automation.budgetCurrency}). Raise the limit in Settings or wait until next month.`;
    }
  }
  return null;
}

/**
 * Record the intention to send one approved card. Calling this twice returns the same
 * order — it never creates a second.
 */
export function createOrder(ctx: Ctx, householdId: string, postcardId: string, actor: string): Order {
  const card = getPostcard(ctx, householdId, postcardId);
  if (card.status !== "approved" && card.status !== "ordered") throw new HttpError(409, "Approve this card before sending it.", "not_approved");
  const edition = ctx.db.prepare("SELECT week_key FROM editions WHERE id = ?").get(card.editionId) as { week_key: string };
  const key = `afterglow:${householdId}:${edition.week_key}:${card.recipientId}`;
  const existing = ctx.db.prepare("SELECT id, status FROM orders WHERE idempotency_key = ?").get(key) as { id: string; status: OrderStatus } | undefined;
  const adapter = getAdapter(ctx, card.provider);
  const est = card.estimate ?? adapter.quote(getRecipient(ctx, householdId, card.recipientId).address.country);
  const blocker = sendBlocker(ctx, householdId, adapter.mode(), est.totalCents, est.currency);

  if (existing) {
    // Still one order per person per week — but a cancelled one (the parent reopened the
    // card, fixed something and approved again) must go out, not sit there looking approved.
    if (existing.status !== "cancelled") return getOrder(ctx, householdId, existing.id);
    ctx.db
      .prepare(
        `UPDATE orders SET status = ?, provider = ?, mode = ?, provider_order_id = NULL, submitted_at = NULL, expected_delivery = NULL,
         print_cents = ?, postage_cents = ?, total_cents = ?, currency = ?, last_error = ?, updated_at = ? WHERE id = ?`,
      )
      .run(blocker ? "needs_attention" : "pending", adapter.id, adapter.mode(), est.printCents, est.postageCents, est.totalCents, est.currency, blocker, now(), existing.id);
    addEvent(ctx, existing.id, blocker ? "needs_attention" : "pending", blocker ?? `Approved again by ${actor}`);
    if (!blocker) enqueue(ctx, { householdId, type: "order.submit", label: `Send postcard to ${card.recipientName}`, payload: { orderId: existing.id }, dedupeKey: `order.submit:${existing.id}`, requeue: true, maxAttempts: 5 });
    audit(ctx, householdId, actor, "order.reapproved", `${adapter.id}/${adapter.mode()} ${edition.week_key} → ${card.recipientName}`);
    return getOrder(ctx, householdId, existing.id);
  }
  const id = newId("ord");
  ctx.db
    .prepare(
      `INSERT INTO orders (id, household_id, postcard_id, recipient_id, provider, mode, idempotency_key, status, print_cents, postage_cents, total_cents, currency, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, householdId, postcardId, card.recipientId, adapter.id, adapter.mode(), key, blocker ? "needs_attention" : "pending", est.printCents, est.postageCents, est.totalCents, est.currency, now(), now());
  addEvent(ctx, id, blocker ? "needs_attention" : "pending", blocker ?? `Approved by ${actor}`);
  if (blocker) ctx.db.prepare("UPDATE orders SET last_error = ? WHERE id = ?").run(blocker, id);
  else enqueue(ctx, { householdId, type: "order.submit", label: `Send postcard to ${card.recipientName}`, payload: { orderId: id }, dedupeKey: `order.submit:${id}`, maxAttempts: 5 });
  audit(ctx, householdId, actor, "order.created", `${adapter.id}/${adapter.mode()} ${edition.week_key} → ${card.recipientName}`);
  return getOrder(ctx, householdId, id);
}

/** Renders the final artwork once and keeps it — the archived card is exactly what was sent. */
export async function archiveArtwork(ctx: Ctx, householdId: string, postcardId: string): Promise<{ front: Buffer; back: Buffer }> {
  const card = getPostcard(ctx, householdId, postcardId);
  const row = ctx.db.prepare("SELECT front_key, back_key, version FROM postcards WHERE id = ?").get(postcardId) as { front_key: string | null; back_key: string | null; version: number };
  const base = `h/${householdId}/postcards/${postcardId}/v${row.version}`;
  if (row.front_key === `${base}/front.jpg` && row.back_key && (await ctx.storage.exists(row.front_key))) {
    return { front: await ctx.storage.get(row.front_key), back: await ctx.storage.get(row.back_key) };
  }
  const plans = plansFor(ctx, householdId, card, "print");
  const front = await rasterize(ctx, householdId, plans.front, { forPrint: true });
  const back = await rasterize(ctx, householdId, plans.back, { forPrint: true });
  const spec = getSpec(card.specId);
  const pdf = await buildPdf(front, back, { width: plans.back.width, height: plans.back.height, dpi: spec.dpi, bleedPx: spec.bleed * spec.dpi }, `Afterglow postcard ${postcardId}`);
  await ctx.storage.put(`${base}/front.jpg`, front);
  await ctx.storage.put(`${base}/back.jpg`, back);
  await ctx.storage.put(`${base}/card.pdf`, pdf);
  ctx.db.prepare("UPDATE postcards SET front_key = ?, back_key = ?, pdf_key = ? WHERE id = ?").run(`${base}/front.jpg`, `${base}/back.jpg`, `${base}/card.pdf`, postcardId);
  return { front, back };
}

function providerKey(ctx: Ctx, orderId: string, base: string): string {
  const row = ctx.db.prepare("SELECT events_json FROM orders WHERE id = ?").get(orderId) as { events_json: string };
  const cancellations = parseJson<Order["events"]>(row.events_json, []).filter((e) => e.status === "cancelled").length;
  return cancellations ? `${base}:r${cancellations}` : base;
}

interface OrderRow {
  id: string;
  household_id: string;
  postcard_id: string;
  recipient_id: string;
  provider: string;
  mode: Order["mode"];
  idempotency_key: string;
  status: OrderStatus;
  provider_order_id: string | null;
  print_cents: number;
  postage_cents: number;
  total_cents: number;
  currency: string;
  submitted_at: string | null;
}

export async function submitOrder(ctx: Ctx, orderId: string, log: (m: string, level?: "info" | "warn" | "error") => void = () => {}): Promise<void> {
  const order = ctx.db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as OrderRow | undefined;
  if (!order) throw new PermanentError("Order not found");
  if (order.status !== "pending" && order.status !== "submitting") return; // already handled — never send twice
  const hh = order.household_id;
  const adapter = getAdapter(ctx, order.provider);

  if (order.status === "submitting" && !adapter.idempotent) {
    const msg = "A previous attempt may or may not have reached the printer. Check the provider's dashboard before sending again.";
    setStatus(ctx, orderId, "needs_attention", msg, msg);
    throw new PermanentError(msg);
  }
  // This order is already counted in the month's spend (it is pending), so add nothing for it here.
  const blocker = sendBlocker(ctx, hh, order.mode, 0, order.currency);
  if (blocker) {
    setStatus(ctx, orderId, "needs_attention", blocker, blocker);
    await notify(ctx, hh, { level: "warn", title: "A postcard is waiting on you", body: blocker, link: "/automation", dedupeKey: `order.blocked:${orderId}`, event: "order.blocked", data: { orderId } });
    throw new PermanentError(blocker);
  }
  if (adapter.mode() !== order.mode) {
    const msg = `The ${adapter.label} connection changed from ${order.mode} to ${adapter.mode()} since this card was approved. Approve it again to confirm.`;
    setStatus(ctx, orderId, "needs_attention", msg, msg);
    throw new PermanentError(msg);
  }

  ctx.db.prepare("UPDATE orders SET status = 'submitting', attempts = attempts + 1, updated_at = ? WHERE id = ?").run(now(), orderId);
  const card = getPostcard(ctx, hh, order.postcard_id);
  const recipient = getRecipient(ctx, hh, order.recipient_id);
  const artwork = await archiveArtwork(ctx, hh, order.postcard_id);
  const week = (ctx.db.prepare("SELECT week_key FROM editions WHERE id = ?").get(card.editionId) as { week_key: string }).week_key;
  try {
    const result = await adapter.submit({
      // A card cancelled at the printer and approved again is a new request to the provider
      // (its old key now names a cancelled card), so each cancellation starts a new key.
      idempotencyKey: providerKey(ctx, orderId, order.idempotency_key),
      description: `Afterglow ${week} ${recipient.address.country}`,
      to: { name: recipient.addressee, address: recipient.address },
      from: route(ctx, hh, recipient.address.country).returnAddress,
      front: artwork.front,
      back: artwork.back,
      spec: getSpec(card.specId),
      metadata: { week, order: orderId },
    });
    ctx.db
      .prepare("UPDATE orders SET status = ?, provider_order_id = ?, expected_delivery = ?, submitted_at = ?, last_error = NULL, updated_at = ? WHERE id = ?")
      .run(result.status, result.providerOrderId, result.expectedDelivery, now(), now(), orderId);
    addEvent(ctx, orderId, result.status, result.note);
    setPostcardStatus(ctx, hh, order.postcard_id, "ordered");
    const simulated = order.mode !== "live";
    if (order.print_cents) recordCost(ctx, hh, { category: "print", amountMicros: order.print_cents * 1e4, currency: order.currency, simulated, refType: "order", refId: orderId });
    if (order.postage_cents) recordCost(ctx, hh, { category: "postage", amountMicros: order.postage_cents * 1e4, currency: order.currency, simulated, refType: "order", refId: orderId });
    log(`${adapter.label} accepted the card (${result.providerOrderId})`);
    refreshEditionStatus(ctx, card.editionId);
  } catch (err) {
    const message = errorMessage(err);
    if (err instanceof ProviderError && !err.retryable) {
      setStatus(ctx, orderId, "failed", message, message);
      await notify(ctx, hh, { level: "error", title: `The postcard to ${recipient.name} was not sent`, body: message, link: "/automation", dedupeKey: `order.failed:${orderId}`, event: "order.failed", data: { orderId } });
      throw new PermanentError(message);
    }
    // Leave it in "submitting": the next attempt reuses the same idempotency key.
    ctx.db.prepare("UPDATE orders SET last_error = ?, updated_at = ? WHERE id = ?").run(message.slice(0, 500), now(), orderId);
    throw err;
  }
}

export async function pollOrder(ctx: Ctx, orderId: string): Promise<void> {
  const order = ctx.db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as OrderRow | undefined;
  if (!order?.provider_order_id || TERMINAL.includes(order.status) || order.status === "pending" || order.status === "submitting") return;
  const adapter = getAdapter(ctx, order.provider);
  const result = await adapter.status(order.provider_order_id, order.submitted_at);
  if (result.status !== order.status) {
    ctx.db.prepare("UPDATE orders SET status = ?, expected_delivery = COALESCE(?, expected_delivery), updated_at = ? WHERE id = ?").run(result.status, result.expectedDelivery ?? null, now(), orderId);
    addEvent(ctx, orderId, result.status, result.note);
    if (result.status === "delivered" && order.mode === "live") {
      const who = (ctx.db.prepare("SELECT name FROM recipients WHERE id = ?").get(order.recipient_id) as { name: string }).name;
      await notify(ctx, order.household_id, { level: "success", title: `Delivered to ${who}`, body: "This week's postcard has arrived.", link: "/timeline", dedupeKey: `order.delivered:${orderId}`, event: "order.delivered", data: { orderId } });
    }
  }
}

/** Ask for status on every card still in the post. Called by the scheduler. */
export function enqueuePolls(ctx: Ctx, bucket: string): number {
  const open = ctx.db
    .prepare("SELECT id, household_id, mode FROM orders WHERE provider_order_id IS NOT NULL AND status IN ('submitted','in_production','mailed','in_transit')")
    .all() as { id: string; household_id: string; mode: string }[];
  for (const o of open) {
    if (o.mode === "simulated") {
      // No network involved: advance the simulation in place rather than filling the job list.
      void pollOrder(ctx, o.id).catch((err) => ctx.log.warn(`simulated order ${o.id}: ${errorMessage(err)}`));
    } else {
      enqueue(ctx, { householdId: o.household_id, type: "order.poll", label: "Check delivery status", payload: { orderId: o.id }, dedupeKey: `order.poll:${o.id}:${bucket}`, maxAttempts: 2 });
    }
  }
  return open.length;
}

export function retryOrder(ctx: Ctx, householdId: string, orderId: string, actor: string, confirmUnknown = false): Order {
  const order = getOrder(ctx, householdId, orderId);
  if (order.status !== "failed" && order.status !== "needs_attention") throw new HttpError(409, "This order does not need a retry.", "not_retryable");
  const adapter = getAdapter(ctx, order.provider);
  if (order.attempts > 0 && order.status === "needs_attention" && !adapter.idempotent && !confirmUnknown) {
    throw new HttpError(409, "We don't know whether the printer received the first attempt. Confirm you have checked before sending again.", "confirm_required");
  }
  ctx.db.prepare("UPDATE orders SET status = 'pending', mode = ?, last_error = NULL, updated_at = ? WHERE id = ?").run(adapter.mode(), now(), orderId);
  addEvent(ctx, orderId, "pending", `Retried by ${actor}`);
  enqueue(ctx, { householdId, type: "order.submit", label: `Send postcard to ${order.recipientName}`, payload: { orderId }, dedupeKey: `order.submit:${orderId}`, requeue: true, maxAttempts: 5 });
  return getOrder(ctx, householdId, orderId);
}

export async function cancelOrder(ctx: Ctx, householdId: string, orderId: string, actor: string): Promise<Order> {
  const order = getOrder(ctx, householdId, orderId);
  if (["pending", "needs_attention", "failed"].includes(order.status)) {
    setStatus(ctx, orderId, "cancelled", `Cancelled by ${actor}`);
  } else if (order.status === "submitted" && order.providerOrderId) {
    try {
      await getAdapter(ctx, order.provider).cancel(order.providerOrderId);
      setStatus(ctx, orderId, "cancelled", `Cancelled at the printer by ${actor}`);
    } catch (err) {
      throw new HttpError(409, `The printer would not cancel this card: ${errorMessage(err)}`, "cancel_refused");
    }
  } else {
    throw new HttpError(409, "This card is already in production or in the post and can no longer be cancelled.", "too_late");
  }
  // The card itself returns to "approved" so nothing is silently re-sent.
  ctx.db.prepare("UPDATE postcards SET status = 'approved', updated_at = ? WHERE id = ? AND status = 'ordered'").run(now(), order.postcardId);
  return getOrder(ctx, householdId, orderId);
}

/** When the pause is lifted or consent is given, orders that were waiting on it go out. */
export function releaseHeldOrders(ctx: Ctx, householdId: string, actor: string): number {
  const held = ctx.db.prepare("SELECT id, mode, total_cents, currency FROM orders WHERE household_id = ? AND status = 'needs_attention' AND attempts = 0").all(householdId) as { id: string; mode: Order["mode"]; total_cents: number; currency: string }[];
  let released = 0;
  for (const o of held) {
    if (sendBlocker(ctx, householdId, o.mode, o.total_cents, o.currency)) continue;
    retryOrder(ctx, householdId, o.id, actor);
    released++;
  }
  return released;
}

export function registerOrderJobs(): void {
  registerHandler<{ orderId: string }>("order.submit", async (ctx, job) => submitOrder(ctx, job.payload.orderId, job.log));
  registerHandler<{ orderId: string }>("order.poll", async (ctx, job) => pollOrder(ctx, job.payload.orderId));
}
