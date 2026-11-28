import { z } from "zod";
import type { CostEstimate, Curation, Edition, EditionStatus, Order, Postcard, PostcardDesign, PostcardStatus } from "../../../shared/types.ts";
import { weekLabel } from "../../../shared/i18n.ts";
import { buildBackPlan, buildFrontPlan, type RenderPlan } from "../../../shared/postcard/render.ts";
import { getSpec } from "../../../shared/postcard/specs.ts";
import { getTemplate, TEMPLATES } from "../../../shared/postcard/templates.ts";
import type { Ctx } from "../context.ts";
import { getAdapter } from "../fulfillment/registry.ts";
import { getRecipient } from "../recipients.ts";
import { badRequest, clamp, HttpError, newId, notFound, now, parseJson } from "../util.ts";

export const DesignInput = z.object({
  templateId: z.string(),
  orientation: z.enum(["landscape", "portrait"]),
  palette: z.enum(["ivory", "oat", "sage", "blush", "sky", "ink"]),
  voice: z.enum(["serif", "typewriter", "hand"]),
  language: z.enum(["en", "da", "pt"]),
  photos: z
    .array(z.object({ mediaId: z.string(), width: z.number().optional(), height: z.number().optional(), focus: z.object({ x: z.number(), y: z.number() }), zoom: z.number() }))
    .min(1)
    .max(3),
  text: z.object({
    title: z.string().max(40),
    kicker: z.string().max(40),
    caption: z.string().max(120),
    dateline: z.string().max(60),
    greeting: z.string().max(80),
    message: z.string().max(700, "That message is too long for a postcard."),
    signoff: z.string().max(80),
  }),
  seriesNumber: z.number().int().min(0).max(9999),
});

interface PostcardRow {
  id: string;
  edition_id: string;
  recipient_id: string;
  recipient_name: string;
  status: PostcardStatus;
  design_json: string;
  spec_id: string;
  provider: string;
  estimate_json: string | null;
  message_source: string;
  warnings_json: string;
  version: number;
  approved_at: string | null;
  edited_at: string | null;
}

interface OrderRow {
  id: string;
  postcard_id: string;
  recipient_id: string;
  recipient_name: string;
  provider: string;
  mode: Order["mode"];
  status: Order["status"];
  provider_order_id: string | null;
  total_cents: number;
  currency: string;
  submitted_at: string | null;
  expected_delivery: string | null;
  last_error: string | null;
  attempts: number;
  events_json: string;
  created_at: string;
  week_key?: string;
}

export const toOrder = (r: OrderRow): Order => ({
  id: r.id,
  postcardId: r.postcard_id,
  recipientId: r.recipient_id,
  recipientName: r.recipient_name,
  provider: r.provider,
  mode: r.mode,
  status: r.status,
  providerOrderId: r.provider_order_id,
  totalCents: r.total_cents,
  currency: r.currency,
  submittedAt: r.submitted_at,
  expectedDelivery: r.expected_delivery,
  lastError: r.last_error,
  attempts: r.attempts,
  events: parseJson<Order["events"]>(r.events_json, []),
  createdAt: r.created_at,
  weekKey: r.week_key,
});

const ORDER_SELECT = `SELECT o.*, r.name AS recipient_name, e.week_key FROM orders o JOIN recipients r ON r.id = o.recipient_id
  JOIN postcards p ON p.id = o.postcard_id JOIN editions e ON e.id = p.edition_id`;

export function listOrders(ctx: Ctx, householdId: string, limit = 60): Order[] {
  return (ctx.db.prepare(`${ORDER_SELECT} WHERE o.household_id = ? ORDER BY o.created_at DESC LIMIT ?`).all(householdId, limit) as OrderRow[]).map(toOrder);
}

export function getOrder(ctx: Ctx, householdId: string, id: string): Order {
  const row = ctx.db.prepare(`${ORDER_SELECT} WHERE o.id = ? AND o.household_id = ?`).get(id, householdId) as OrderRow | undefined;
  if (!row) throw notFound("That order no longer exists.");
  return toOrder(row);
}

function toPostcard(ctx: Ctx, r: PostcardRow): Postcard {
  const order = ctx.db.prepare(`${ORDER_SELECT} WHERE o.postcard_id = ? ORDER BY o.created_at DESC LIMIT 1`).get(r.id) as OrderRow | undefined;
  return {
    id: r.id,
    editionId: r.edition_id,
    recipientId: r.recipient_id,
    recipientName: r.recipient_name,
    status: r.status,
    design: parseJson<PostcardDesign>(r.design_json, null as never),
    specId: r.spec_id,
    provider: r.provider,
    estimate: parseJson<CostEstimate | null>(r.estimate_json, null),
    version: r.version,
    approvedAt: r.approved_at,
    messageSource: r.message_source,
    edited: !!r.edited_at || r.message_source === "edited",
    warnings: parseJson<string[]>(r.warnings_json, []),
    order: order ? toOrder(order) : null,
  };
}

const POSTCARD_SELECT = "SELECT p.*, r.name AS recipient_name FROM postcards p JOIN recipients r ON r.id = p.recipient_id";

export function getPostcard(ctx: Ctx, householdId: string, id: string): Postcard {
  const row = ctx.db.prepare(`${POSTCARD_SELECT} WHERE p.id = ? AND p.household_id = ?`).get(id, householdId) as PostcardRow | undefined;
  if (!row) throw notFound("That postcard no longer exists.");
  return toPostcard(ctx, row);
}

export function editionPostcards(ctx: Ctx, householdId: string, editionId: string): Postcard[] {
  const rows = ctx.db.prepare(`${POSTCARD_SELECT} WHERE p.edition_id = ? AND p.household_id = ? ORDER BY r.created_at ASC, r.rowid ASC`).all(editionId, householdId) as PostcardRow[];
  return rows.map((r) => toPostcard(ctx, r));
}

interface EditionRow {
  id: string;
  week_key: string;
  period_start: string;
  period_end: string;
  status: EditionStatus;
  week_note: string | null;
  curation_json: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

function toEdition(ctx: Ctx, householdId: string, r: EditionRow, withPostcards = true): Edition {
  return {
    id: r.id,
    weekKey: r.week_key,
    label: weekLabel("en", Number(r.week_key.split("-W")[1])),
    periodStart: r.period_start,
    periodEnd: r.period_end,
    status: r.status,
    weekNote: r.week_note,
    curation: parseJson<Curation | null>(r.curation_json, null),
    postcards: withPostcards ? editionPostcards(ctx, householdId, r.id) : [],
    error: r.error,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function getEdition(ctx: Ctx, householdId: string, id: string): Edition {
  const row = ctx.db.prepare("SELECT * FROM editions WHERE id = ? AND household_id = ?").get(id, householdId) as EditionRow | undefined;
  if (!row) throw notFound("That week no longer exists.");
  return toEdition(ctx, householdId, row);
}

export function findEditionByWeek(ctx: Ctx, householdId: string, weekKey: string): Edition | null {
  const row = ctx.db.prepare("SELECT * FROM editions WHERE week_key = ? AND household_id = ?").get(weekKey, householdId) as EditionRow | undefined;
  return row ? toEdition(ctx, householdId, row) : null;
}

export function listEditions(ctx: Ctx, householdId: string, limit = 60): Edition[] {
  const rows = ctx.db.prepare("SELECT * FROM editions WHERE household_id = ? ORDER BY period_end DESC LIMIT ?").all(householdId, limit) as EditionRow[];
  return rows.map((r) => toEdition(ctx, householdId, r));
}

/** The edition the parent should look at: one waiting for review if there is one, otherwise the latest. */
export function currentEdition(ctx: Ctx, householdId: string): Edition | null {
  const row =
    (ctx.db.prepare("SELECT * FROM editions WHERE household_id = ? AND status = 'ready' ORDER BY period_end DESC LIMIT 1").get(householdId) as EditionRow | undefined) ??
    (ctx.db.prepare("SELECT * FROM editions WHERE household_id = ? ORDER BY period_end DESC LIMIT 1").get(householdId) as EditionRow | undefined);
  return row ? toEdition(ctx, householdId, row) : null;
}

export function setEditionStatus(ctx: Ctx, editionId: string, status: EditionStatus, error: string | null = null): void {
  ctx.db.prepare("UPDATE editions SET status = ?, error = ?, updated_at = ? WHERE id = ?").run(status, error, now(), editionId);
}

/** An edition is done when every card in it has been decided. */
export function refreshEditionStatus(ctx: Ctx, editionId: string): EditionStatus {
  const cards = ctx.db.prepare("SELECT status FROM postcards WHERE edition_id = ?").all(editionId) as { status: PostcardStatus }[];
  const current = (ctx.db.prepare("SELECT status FROM editions WHERE id = ?").get(editionId) as { status: EditionStatus }).status;
  if (cards.length === 0 || ["collecting", "curating", "failed", "empty"].includes(current)) return current;
  let next: EditionStatus = "ready";
  if (cards.every((c) => c.status === "skipped")) next = "skipped";
  else if (cards.every((c) => c.status === "ordered" || c.status === "skipped")) next = "sent";
  else if (cards.every((c) => c.status !== "draft")) next = "approved";
  if (next !== current) setEditionStatus(ctx, editionId, next);
  return next;
}

/** Normalises a design against the archive: real dimensions, only photographs that may be shared with this person. */
export function checkDesign(ctx: Ctx, householdId: string, recipientId: string, raw: unknown): PostcardDesign {
  const input = DesignInput.parse(raw);
  const template = TEMPLATES.find((t) => t.id === input.templateId);
  if (!template) throw badRequest("That design no longer exists.");
  if (!template.orientations.includes(input.orientation)) throw badRequest("That design does not come in this orientation.");
  if (input.photos.length < template.photos) throw badRequest(`This design needs ${template.photos} photographs.`);
  const photos = input.photos.slice(0, template.photos).map((p) => {
    const row = ctx.db
      .prepare(
        `SELECT m.width, m.height, m.sharing, m.kind, m.status,
          EXISTS (SELECT 1 FROM media_blocks b WHERE b.media_id = m.id AND b.recipient_id = ?) AS blocked
         FROM media m WHERE m.id = ? AND m.household_id = ? AND m.deleted_at IS NULL`,
      )
      .get(recipientId, p.mediaId, householdId) as { width: number; height: number; sharing: string; kind: string; status: string; blocked: number } | undefined;
    if (!row || row.kind !== "photo" || row.status !== "ready") throw badRequest("One of those photographs is no longer available.");
    if (row.sharing !== "eligible") throw new HttpError(403, row.sharing === "held" ? "That photograph is on hold. Check it in the Inbox before it goes on a card." : "That photograph is private. Mark it as shareable first.", "not_shareable");
    if (row.blocked) throw new HttpError(403, "You chose not to share that photograph with this person.", "blocked_for_recipient");
    return { mediaId: p.mediaId, width: row.width, height: row.height, focus: { x: clamp(p.focus.x, 0, 1), y: clamp(p.focus.y, 0, 1) }, zoom: clamp(p.zoom, 1, 4) };
  });
  return { ...input, photos, text: { ...input.text, message: input.text.message.trim() } };
}

export function plansFor(ctx: Ctx, householdId: string, card: Pick<Postcard, "design" | "specId" | "recipientId" | "provider">, mode: "preview" | "print"): { front: RenderPlan; back: RenderPlan } {
  const spec = getSpec(card.specId);
  const recipient = getRecipient(ctx, householdId, card.recipientId);
  let providerLabel = card.provider;
  try {
    providerLabel = getAdapter(ctx, card.provider).label;
  } catch {
    /* provider removed since the card was made */
  }
  return {
    front: buildFrontPlan(card.design, spec, ctx.fonts),
    back: buildBackPlan(card.design, spec, ctx.fonts, { mode, addressee: recipient.addressee, address: recipient.address, providerLabel }),
  };
}

export interface PostcardWrite {
  editionId: string;
  recipientId: string;
  design: PostcardDesign;
  specId: string;
  provider: string;
  estimate: CostEstimate | null;
  messageSource: string;
  extraWarnings?: string[];
}

function syncMedia(ctx: Ctx, postcardId: string, design: PostcardDesign): void {
  ctx.db.prepare("DELETE FROM postcard_media WHERE postcard_id = ?").run(postcardId);
  const ins = ctx.db.prepare("INSERT INTO postcard_media (postcard_id, media_id, slot) VALUES (?, ?, ?)");
  const needed = getTemplate(design.templateId).photos;
  design.photos.slice(0, needed).forEach((p, i) => ins.run(postcardId, p.mediaId, i));
}

/** Create or replace the draft for one recipient in one edition. Never touches a card that has been approved. */
export function upsertDraft(ctx: Ctx, householdId: string, w: PostcardWrite): Postcard {
  const existing = ctx.db.prepare("SELECT id, status FROM postcards WHERE edition_id = ? AND recipient_id = ?").get(w.editionId, w.recipientId) as { id: string; status: PostcardStatus } | undefined;
  if (existing && existing.status !== "draft") return getPostcard(ctx, householdId, existing.id);
  const id = existing?.id ?? newId("pc");
  const plans = plansFor(ctx, householdId, { design: w.design, specId: w.specId, recipientId: w.recipientId, provider: w.provider }, "preview");
  const warnings = [...new Set([...(w.extraWarnings ?? []), ...plans.front.warnings, ...plans.back.warnings])];
  ctx.db.transaction(() => {
    if (existing) {
      ctx.db
        .prepare("UPDATE postcards SET design_json = ?, spec_id = ?, provider = ?, estimate_json = ?, message_source = ?, warnings_json = ?, edited_at = NULL, version = version + 1, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(w.design), w.specId, w.provider, JSON.stringify(w.estimate), w.messageSource, JSON.stringify(warnings), now(), id);
    } else {
      ctx.db
        .prepare(
          `INSERT INTO postcards (id, household_id, edition_id, recipient_id, status, design_json, spec_id, provider, estimate_json, message_source, warnings_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, householdId, w.editionId, w.recipientId, JSON.stringify(w.design), w.specId, w.provider, JSON.stringify(w.estimate), w.messageSource, JSON.stringify(warnings), now(), now());
    }
    syncMedia(ctx, id, w.design);
  })();
  return getPostcard(ctx, householdId, id);
}

/** A parent's edit in the studio or the review. */
export function saveDesign(ctx: Ctx, householdId: string, id: string, raw: unknown): Postcard {
  const card = getPostcard(ctx, householdId, id);
  if (card.status === "ordered") throw new HttpError(409, "This card has already gone to the printer and can no longer be changed.", "already_ordered");
  if (card.status === "approved") throw new HttpError(409, "This card is approved. Reopen it to make changes.", "approved");
  const design = checkDesign(ctx, householdId, card.recipientId, raw);
  const messageChanged = design.text.message !== card.design.text.message;
  const plans = plansFor(ctx, householdId, { ...card, design }, "preview");
  const kept = card.warnings.filter((w) => /simulated|printer|return address/i.test(w));
  const warnings = [...new Set([...kept, ...plans.front.warnings, ...plans.back.warnings])];
  ctx.db.transaction(() => {
    ctx.db
      .prepare("UPDATE postcards SET design_json = ?, warnings_json = ?, message_source = ?, status = 'draft', edited_at = ?, version = version + 1, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(design), JSON.stringify(warnings), messageChanged ? "edited" : card.messageSource, now(), now(), id);
    syncMedia(ctx, id, design);
  })();
  return getPostcard(ctx, householdId, id);
}

export function setPostcardStatus(ctx: Ctx, householdId: string, id: string, status: PostcardStatus, actor: string | null = null): Postcard {
  const card = getPostcard(ctx, householdId, id);
  if (card.status === "ordered" && status !== "ordered") throw new HttpError(409, "This card has already gone to the printer.", "already_ordered");
  ctx.db
    .prepare("UPDATE postcards SET status = ?, approved_at = ?, approved_by = ?, updated_at = ? WHERE id = ?")
    .run(status, status === "approved" || status === "ordered" ? (card.approvedAt ?? now()) : null, status === "approved" ? actor : null, now(), id);
  refreshEditionStatus(ctx, card.editionId);
  return getPostcard(ctx, householdId, id);
}
