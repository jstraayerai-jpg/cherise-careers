import { z } from "zod";
import type { Frequency, PostalAddress, Recipient } from "../../shared/types.ts";
import { FREQUENCIES } from "../../shared/types.ts";
import { validateAddress } from "../../shared/address.ts";
import type { Ctx } from "./context.ts";
import { badRequest, newId, notFound, now, parseJson } from "./util.ts";

export const RecipientInput = z.object({
  name: z.string().trim().min(1, "Give this person a name.").max(80),
  addressee: z.string().trim().max(80).optional(),
  relationship: z.string().trim().max(60).default(""),
  address: z.object({
    line1: z.string().trim().max(120),
    line2: z.string().trim().max(120).optional(),
    city: z.string().trim().max(80),
    region: z.string().trim().max(60).optional(),
    postalCode: z.string().trim().max(20),
    country: z.string().trim().length(2, "Choose a country.").transform((s) => s.toUpperCase()),
  }),
  language: z.enum(["en", "da", "pt"]).default("en"),
  frequency: z.enum(["weekly", "biweekly", "monthly"]).default("weekly"),
  tone: z.enum(["warm", "playful", "simple", "poetic"]).default("warm"),
  status: z.enum(["active", "paused"]).default("active"),
  format: z.string().trim().max(40).default("auto"),
  digitalEmail: z.string().trim().email("That email address doesn't look right.").nullable().optional().or(z.literal("").transform(() => null)),
  signoff: z.string().trim().max(80).nullable().optional(),
  greeting: z.string().trim().max(80).nullable().optional(),
  note: z.string().trim().max(400).nullable().optional(),
});
export type RecipientInput = z.infer<typeof RecipientInput>;

interface Row {
  id: string;
  name: string;
  addressee: string;
  relationship: string;
  address_json: string;
  language: Recipient["language"];
  frequency: Frequency;
  tone: Recipient["tone"];
  status: Recipient["status"];
  format: string;
  digital_email: string | null;
  signoff: string | null;
  greeting: string | null;
  note: string | null;
  created_at: string;
}

const toRecipient = (r: Row): Recipient => ({
  id: r.id,
  name: r.name,
  addressee: r.addressee,
  relationship: r.relationship,
  address: parseJson<PostalAddress>(r.address_json, { line1: "", city: "", postalCode: "", country: "US" }),
  language: r.language,
  frequency: r.frequency,
  tone: r.tone,
  status: r.status,
  format: r.format,
  digitalEmail: r.digital_email,
  signoff: r.signoff,
  greeting: r.greeting,
  note: r.note,
  createdAt: r.created_at,
});

export function lastSent(ctx: Ctx, recipientId: string): { at: string | null; count: number } {
  const row = ctx.db
    .prepare(
      `SELECT MAX(e.period_end) AS at, COUNT(*) AS n FROM postcards p JOIN editions e ON e.id = p.edition_id
       WHERE p.recipient_id = ? AND p.status IN ('approved','ordered')`,
    )
    .get(recipientId) as { at: string | null; n: number };
  return { at: row.at, count: row.n };
}

/** Is this recipient due a card for an edition ending at `periodEnd`? */
export function isDue(frequency: Frequency, lastSentAt: string | null, periodEnd: string): boolean {
  if (!lastSentAt) return true;
  const days = FREQUENCIES.find((f) => f.id === frequency)?.days ?? 7;
  // one day of slack so a Sunday run after a Sunday run always counts as a full interval
  return Date.parse(periodEnd) - Date.parse(lastSentAt) >= (days - 1) * 86400e3;
}

export function listRecipients(ctx: Ctx, householdId: string, opts: { withStats?: boolean } = {}): Recipient[] {
  const rows = ctx.db.prepare("SELECT * FROM recipients WHERE household_id = ? AND deleted_at IS NULL ORDER BY created_at ASC, rowid ASC").all(householdId) as Row[];
  return rows.map((row) => {
    const r = toRecipient(row);
    if (opts.withStats) {
      const sent = lastSent(ctx, r.id);
      const days = FREQUENCIES.find((f) => f.id === r.frequency)?.days ?? 7;
      r.stats = { sent: sent.count, lastSentAt: sent.at, nextDue: sent.at ? new Date(Date.parse(sent.at) + days * 86400e3).toISOString() : null };
    }
    return r;
  });
}

export function getRecipient(ctx: Ctx, householdId: string, id: string): Recipient {
  const row = ctx.db.prepare("SELECT * FROM recipients WHERE id = ? AND household_id = ? AND deleted_at IS NULL").get(id, householdId) as Row | undefined;
  if (!row) throw notFound("That recipient no longer exists.");
  return toRecipient(row);
}

function check(input: RecipientInput): void {
  const problems = validateAddress(input.address);
  if (problems.length) throw badRequest(problems[0], { fields: problems });
}

export function createRecipient(ctx: Ctx, householdId: string, raw: unknown): Recipient {
  const input = RecipientInput.parse(raw);
  check(input);
  const id = newId("rcp");
  ctx.db
    .prepare(
      `INSERT INTO recipients (id, household_id, name, addressee, relationship, address_json, language, frequency, tone, status, format, digital_email, signoff, greeting, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, householdId, input.name, input.addressee || input.name, input.relationship, JSON.stringify(input.address), input.language, input.frequency, input.tone, input.status, input.format, input.digitalEmail ?? null, input.signoff || null, input.greeting || null, input.note || null, now(), now());
  return getRecipient(ctx, householdId, id);
}

export function updateRecipient(ctx: Ctx, householdId: string, id: string, raw: unknown): Recipient {
  const current = getRecipient(ctx, householdId, id);
  const input = RecipientInput.parse({ ...current, ...(raw as object), address: { ...current.address, ...((raw as { address?: object }).address ?? {}) } });
  check(input);
  ctx.db
    .prepare(
      `UPDATE recipients SET name = ?, addressee = ?, relationship = ?, address_json = ?, language = ?, frequency = ?, tone = ?, status = ?, format = ?,
       digital_email = ?, signoff = ?, greeting = ?, note = ?, updated_at = ? WHERE id = ? AND household_id = ?`,
    )
    .run(input.name, input.addressee || input.name, input.relationship, JSON.stringify(input.address), input.language, input.frequency, input.tone, input.status, input.format, input.digitalEmail ?? null, input.signoff || null, input.greeting || null, input.note || null, now(), id, householdId);
  return getRecipient(ctx, householdId, id);
}

/** Recipients with history are archived rather than erased, so past cards keep their context. */
export function removeRecipient(ctx: Ctx, householdId: string, id: string): void {
  getRecipient(ctx, householdId, id);
  const has = ctx.db.prepare("SELECT 1 FROM postcards WHERE recipient_id = ? LIMIT 1").get(id);
  if (has) ctx.db.prepare("UPDATE recipients SET deleted_at = ?, status = 'paused', address_json = '{}' WHERE id = ?").run(now(), id);
  else ctx.db.prepare("DELETE FROM recipients WHERE id = ?").run(id);
}
