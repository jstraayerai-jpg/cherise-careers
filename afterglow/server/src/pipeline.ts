/**
 * The weekly run: collect → curate → write → design → estimate → tell the parent.
 * Every step is idempotent. Running it twice for the same week updates the same edition
 * and never touches a card the parent has edited or approved.
 */
import { DateTime } from "luxon";
import type { Edition, FocusPoint, Language, Media, PaletteId, Postcard, PostcardDesign, Recipient, Settings, Voice } from "../../shared/types.ts";
import { FREQUENCIES } from "../../shared/types.ts";
import { ageLabel, dateRange, defaultGreeting, defaultSignoff, fallbackMessage, UNTRANSLATED_NOTE, weekLabel } from "../../shared/i18n.ts";
import { chooseTemplate, rankTemplates } from "../../shared/postcard/select.ts";
import { getSpec, PRINT_SPECS } from "../../shared/postcard/specs.ts";
import { getTemplate } from "../../shared/postcard/templates.ts";
import type { Ctx } from "./context.ts";
import { buildPool, resolveStory, selectForRecipient, summarise, type Candidate, type Pool } from "./curation/curate.ts";
import type { Story } from "./curation/provider.ts";
import { recordCost } from "./costs.ts";
import { createOrder } from "./fulfillment/orders.ts";
import { route } from "./fulfillment/registry.ts";
import { enqueue, PermanentError, registerHandler } from "./jobs/queue.ts";
import { processMedia } from "./media/process.ts";
import { getMedia } from "./media/repo.ts";
import { notify } from "./notify.ts";
import { checkDesign, editionPostcards, findEditionByWeek, getEdition, getPostcard, refreshEditionStatus, saveDesign, setEditionStatus, setPostcardStatus, upsertDraft } from "./postcards/repo.ts";
import { getRecipient, isDue, lastSent, listRecipients } from "./recipients.ts";
import { audit, getSettings, isDemoHousehold } from "./settings.ts";
import { errorMessage, HttpError, newId, now } from "./util.ts";

// ───────────────────────────── time ─────────────────────────────

export const weekKeyOf = (dt: DateTime) => `${dt.weekYear}-W${String(dt.weekNumber).padStart(2, "0")}`;

/** The most recent scheduled moment at or before `at`, in the household's own time zone. */
export function lastSlot(settings: Settings, at: DateTime): DateTime {
  const local = at.setZone(settings.household.timezone);
  let slot = local.set({ weekday: settings.schedule.weekday as 1 | 2 | 3 | 4 | 5 | 6 | 7, hour: settings.schedule.hour, minute: settings.schedule.minute, second: 0, millisecond: 0 });
  if (slot > local) slot = slot.minus({ weeks: 1 });
  return slot;
}

export const nextSlot = (settings: Settings, at: DateTime) => lastSlot(settings, at).plus({ weeks: 1 });

// ───────────────────────────── design ─────────────────────────────

function paletteFor(media: Media): PaletteId {
  const d = media.metrics?.dominant;
  if (!d) return "ivory";
  const r = d.r / 255;
  const g = d.g / 255;
  const b = d.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  if (sat < 0.16) return max < 0.35 ? "oat" : "ivory";
  let hue = 0;
  if (max === r) hue = ((g - b) / (max - min)) % 6;
  else if (max === g) hue = (b - r) / (max - min) + 2;
  else hue = (r - g) / (max - min) + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue >= 70 && hue < 170) return "sage";
  if (hue >= 170 && hue < 265) return "sky";
  if (hue < 25 || hue >= 320) return "blush";
  return hue < 45 ? "oat" : "ivory";
}

const focusOf = (m: Media): FocusPoint => m.analysis?.focus ?? m.metrics?.focus ?? { x: 0.5, y: 0.45 };

function subjectOf(ctx: Ctx, householdId: string): { name: string; birthDate: string | null } {
  const row = ctx.db.prepare("SELECT name, birth_date FROM subjects WHERE household_id = ? ORDER BY created_at ASC LIMIT 1").get(householdId) as { name: string; birth_date: string | null } | undefined;
  return row ? { name: row.name, birthDate: row.birth_date } : { name: getSettings(ctx, householdId).household.name, birthDate: null };
}

function previousDesigns(ctx: Ctx, recipientId: string, excludeEditionId: string): PostcardDesign[] {
  const rows = ctx.db
    .prepare(
      `SELECT p.design_json FROM postcards p JOIN editions e ON e.id = p.edition_id
       WHERE p.recipient_id = ? AND p.edition_id != ? AND p.status IN ('approved','ordered') ORDER BY e.period_end DESC LIMIT 2`,
    )
    .all(recipientId, excludeEditionId) as { design_json: string }[];
  return rows.map((r) => JSON.parse(r.design_json) as PostcardDesign);
}

function specFor(ctx: Ctx, householdId: string, recipient: Recipient) {
  const r = route(ctx, householdId, recipient.address.country);
  const preferred = recipient.format !== "auto" ? PRINT_SPECS.find((s) => s.id === recipient.format && s.provider === r.adapter.id) : undefined;
  return { route: r, spec: preferred ?? r.adapter.specFor(recipient.address.country) };
}

interface ComposeInput {
  edition: { id: string; weekKey: string; periodStart: string; periodEnd: string; weekNote: string | null };
  recipient: Recipient;
  photos: Media[];
  caption: string;
  message: string;
  messageSource: string;
  extraWarnings: string[];
}

function compose(ctx: Ctx, householdId: string, input: ComposeInput): Postcard {
  const { recipient, edition } = input;
  const settings = getSettings(ctx, householdId);
  const { route: r, spec } = specFor(ctx, householdId, recipient);
  const subject = subjectOf(ctx, householdId);
  const previous = previousDesigns(ctx, recipient.id, edition.id);
  const choice = chooseTemplate(
    input.photos.map((p) => ({ width: p.width, height: p.height })),
    spec,
    { avoid: previous.map((d) => d.templateId), hasCaption: !!input.caption, seed: `${edition.id}:${recipient.id}` },
  );
  const ordered = choice.order.map((i) => input.photos[i]);
  const lang = recipient.language;
  const week = Number(edition.weekKey.split("-W")[1]);
  const design: PostcardDesign = {
    templateId: choice.templateId,
    orientation: choice.orientation,
    palette: paletteFor(ordered[0]),
    // Keep the voice the parent last chose for this person.
    voice: (previous[0]?.voice as Voice | undefined) ?? "serif",
    language: lang,
    photos: ordered.map((m) => ({ mediaId: m.id, width: m.width, height: m.height, focus: focusOf(m), zoom: 1 })),
    text: {
      title: subject.name,
      kicker: weekLabel(lang, week),
      caption: input.caption,
      dateline: dateRange(lang, edition.periodStart, new Date(Date.parse(edition.periodEnd) - 1).toISOString(), settings.household.timezone),
      greeting: recipient.greeting || defaultGreeting(lang, recipient.name),
      message: input.message,
      signoff: recipient.signoff || defaultSignoff(lang, recipient.tone, subject.name),
    },
    seriesNumber: lastSent(ctx, recipient.id).count + 1,
  };
  const warnings = [...input.extraWarnings];
  if (r.fallbackReason) warnings.push(r.fallbackReason);
  return upsertDraft(ctx, householdId, {
    editionId: edition.id,
    recipientId: recipient.id,
    design: checkDesign(ctx, householdId, recipient.id, design),
    specId: spec.id,
    provider: r.adapter.id,
    estimate: r.adapter.quote(recipient.address.country),
    messageSource: input.messageSource,
    extraWarnings: warnings,
  });
}

// ───────────────────────────── story ─────────────────────────────

interface Written {
  caption: Record<Language, string>;
  messages: Record<string, string>;
  source: string;
  warnings: Record<string, string[]>;
}

async function write(ctx: Ctx, householdId: string, edition: ComposeInput["edition"], recipients: Recipient[], photos: Media[]): Promise<Written> {
  const settings = getSettings(ctx, householdId);
  const subject = subjectOf(ctx, householdId);
  const zone = settings.household.timezone;
  const week = Number(edition.weekKey.split("-W")[1]);
  const milestones = (
    ctx.db.prepare("SELECT title FROM milestones WHERE household_id = ? AND confirmed = 1 AND date >= ? AND date < ?").all(householdId, edition.periodStart.slice(0, 10), edition.periodEnd.slice(0, 10)) as { title: string }[]
  ).map((m) => m.title);
  const warnings: Record<string, string[]> = {};
  const provider = resolveStory(ctx, householdId);
  if (provider) {
    try {
      const { story, usage } = await provider.write({
        child: subject.name,
        age: ageLabel("en", subject.birthDate, edition.periodEnd),
        weekLabel: weekLabel("en", week),
        photos: photos.map((p) => ({ id: p.id, description: p.analysis?.description ?? "", note: p.note, day: DateTime.fromISO(p.capturedAt, { zone }).toFormat("cccc") })),
        weekNote: edition.weekNote,
        milestones,
        recipients: recipients.map((r) => ({
          id: r.id,
          name: r.name,
          relationship: r.relationship,
          language: r.language,
          tone: r.tone,
          greeting: r.greeting || defaultGreeting(r.language, r.name),
          signoff: r.signoff || defaultSignoff(r.language, r.tone, subject.name),
        })),
      });
      if (usage.costMicros > 0) recordCost(ctx, householdId, { category: "ai", amountMicros: usage.costMicros, currency: "USD", refType: "story", refId: edition.id, detail: `messages · ${provider.model}` });
      if (recipients.every((r) => story.messages[r.id])) return { ...(story as Story), source: provider.id === "demo" ? "demo" : `ai:${provider.model}`, warnings };
    } catch (err) {
      ctx.log.warn(`story provider failed, using the plain template: ${errorMessage(err)}`);
      for (const r of recipients) warnings[r.id] = ["The AI writer was unavailable, so this message uses the plain template."];
    }
  }
  // No AI: restate only what the parent wrote.
  const notes = [edition.weekNote, ...photos.map((p) => p.note)].filter((n): n is string => !!n?.trim());
  const messages: Record<string, string> = {};
  for (const r of recipients) {
    messages[r.id] = fallbackMessage(r.language, r.tone, subject.name, notes, photos.length);
    if (notes.length && UNTRANSLATED_NOTE[r.language]) warnings[r.id] = [...(warnings[r.id] ?? []), UNTRANSLATED_NOTE[r.language]];
  }
  return { caption: { en: "", da: "", pt: "" }, messages, source: "template", warnings };
}

// ───────────────────────────── the run ─────────────────────────────

export interface RunOptions {
  /** ISO instant the period ends at. Defaults to now. */
  at?: string;
  /** Overwrite drafts the parent has edited (they asked to start over). */
  force?: boolean;
  log?: (message: string, level?: "info" | "warn" | "error") => void;
}

export async function runWeekly(ctx: Ctx, householdId: string, opts: RunOptions = {}): Promise<Edition> {
  const log = opts.log ?? (() => {});
  const settings = getSettings(ctx, householdId);
  const zone = settings.household.timezone;
  const end = (opts.at ? DateTime.fromISO(opts.at) : DateTime.now()).setZone(zone);
  const weekKey = weekKeyOf(end);
  const periodEnd = end.toUTC().toISO()!;
  const periodStart = end.minus({ days: 7 }).toUTC().toISO()!;

  let edition = findEditionByWeek(ctx, householdId, weekKey);
  if (edition && ["approved", "sent", "skipped"].includes(edition.status) && !opts.force) {
    log(`${weekKey} is already ${edition.status}; nothing to do`);
    return edition;
  }
  if (!edition) {
    ctx.db
      .prepare("INSERT INTO editions (id, household_id, week_key, period_start, period_end, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'collecting', ?, ?)")
      .run(newId("ed"), householdId, weekKey, periodStart, periodEnd, now(), now());
  } else {
    ctx.db.prepare("UPDATE editions SET period_start = ?, period_end = ?, status = 'collecting', error = NULL, updated_at = ? WHERE id = ?").run(periodStart, periodEnd, now(), edition.id);
  }
  edition = findEditionByWeek(ctx, householdId, weekKey)!;
  const editionId = edition.id;

  try {
    // Collect: wait for anything still being prepared.
    const busy = ctx.db.prepare("SELECT COUNT(*) AS n FROM media WHERE household_id = ? AND status = 'processing' AND deleted_at IS NULL").get(householdId) as { n: number };
    if (busy.n > 0) throw new Error(`${busy.n} photograph${busy.n === 1 ? " is" : "s are"} still being prepared`);

    const recipients = listRecipients(ctx, householdId).filter((r) => r.status === "active");
    const due = recipients
      .map((r) => ({ recipient: r, sent: lastSent(ctx, r.id) }))
      .filter(({ recipient, sent }) => {
        const existing = edition!.postcards.find((p) => p.recipientId === recipient.id);
        return existing ? existing.status === "draft" : isDue(recipient.frequency, sent.at, periodEnd);
      });
    if (due.length === 0 && edition.postcards.length > 0) {
      // Every card this week has already been decided (sent, approved or skipped). Running
      // the week again changes nothing; put its status back to what the cards say.
      setEditionStatus(ctx, editionId, "ready");
      refreshEditionStatus(ctx, editionId);
      log(`${weekKey}: every card is already decided; nothing to do`);
      return getEdition(ctx, householdId, editionId);
    }
    if (due.length === 0) {
      setEditionStatus(ctx, editionId, "empty");
      ctx.db.prepare("UPDATE editions SET curation_json = NULL WHERE id = ?").run(editionId);
      log(recipients.length === 0 ? "No recipients yet" : "Nobody is due a card this week");
      if (recipients.length === 0) await notify(ctx, householdId, { level: "info", title: "Add someone to send to", body: "Afterglow is ready, but there is nobody to send a postcard to yet.", link: "/recipients", dedupeKey: "no-recipients" });
      return getEdition(ctx, householdId, editionId);
    }

    // Curate.
    setEditionStatus(ctx, editionId, "curating");
    const windows = new Map<string, string>();
    for (const { recipient, sent } of due) {
      const days = FREQUENCIES.find((f) => f.id === recipient.frequency)?.days ?? 7;
      const earliest = end.minus({ days }).toUTC().toISO()!;
      windows.set(recipient.id, sent.at && sent.at > earliest && sent.at < periodStart ? sent.at : earliest);
    }
    const poolStart = [...windows.values()].sort()[0];
    const pool: Pool = await buildPool(ctx, householdId, poolStart, periodEnd);
    log(`Looked at ${pool.considered} photographs; ${pool.candidates.length} may be shared`);

    const selections = new Map<string, Candidate[]>();
    for (const { recipient } of due) selections.set(recipient.id, selectForRecipient(ctx, householdId, pool, recipient.id, windows.get(recipient.id)!));
    const general = [...selections.values()].sort((a, b) => b.length - a.length)[0] ?? [];
    ctx.db.prepare("UPDATE editions SET curation_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(summarise(pool, general, poolStart, periodEnd)), now(), editionId);

    const withPhotos = due.filter(({ recipient }) => (selections.get(recipient.id)?.length ?? 0) > 0);
    if (withPhotos.length === 0) {
      setEditionStatus(ctx, editionId, "empty");
      await notify(ctx, householdId, {
        level: "info",
        title: "No postcard this week",
        body: "There were no new photographs marked for sharing, so nothing will be sent. Add a few to your Afterglow album and run the week again.",
        link: "/inbox",
        dedupeKey: `edition.empty:${editionId}`,
        event: "edition.empty",
      });
      return getEdition(ctx, householdId, editionId);
    }

    // Write: one story per distinct set of photographs, so every card says only what its own photographs support.
    const groups = new Map<string, { photos: Media[]; recipients: Recipient[] }>();
    for (const { recipient } of withPhotos) {
      const chosen = selections.get(recipient.id)!.map((c) => c.media);
      const key = chosen.map((m) => m.id).sort().join(",");
      const g = groups.get(key) ?? { photos: chosen, recipients: [] };
      g.recipients.push(recipient);
      groups.set(key, g);
    }
    const meta = { id: editionId, weekKey, periodStart, periodEnd, weekNote: edition.weekNote };
    let made = 0;
    for (const group of groups.values()) {
      const fresh = group.recipients.filter((r) => {
        const existing = edition!.postcards.find((p) => p.recipientId === r.id);
        return !existing || opts.force || !existing.edited;
      });
      if (fresh.length === 0) continue;
      const written = await write(ctx, householdId, meta, fresh, group.photos);
      for (const recipient of fresh) {
        compose(ctx, householdId, {
          edition: meta,
          recipient,
          photos: group.photos,
          caption: written.caption[recipient.language] ?? "",
          message: written.messages[recipient.id],
          messageSource: written.source,
          extraWarnings: written.warnings[recipient.id] ?? [],
        });
        made++;
      }
    }
    setEditionStatus(ctx, editionId, "ready");
    const cards = editionPostcards(ctx, householdId, editionId);
    log(`Prepared ${made} postcard${made === 1 ? "" : "s"}`);

    const total = cards.filter((c) => c.status === "draft").reduce((s, c) => s + (c.estimate?.totalCents ?? 0), 0);
    const currency = cards[0]?.estimate?.currency ?? "USD";
    await notify(ctx, householdId, {
      level: "success",
      title: `${weekLabel("en", end.weekNumber)}'s postcards are ready`,
      body: `${cards.length} postcard${cards.length === 1 ? "" : "s"} for ${cards.map((c) => c.recipientName).join(" and ")} · about ${(total / 100).toFixed(2)} ${currency}. A look takes half a minute.`,
      link: "/review",
      dedupeKey: `edition.ready:${editionId}`,
      event: "edition.ready",
      data: { editionId, weekKey, postcards: cards.length, estimateCents: total, currency },
    });

    // Fully automatic sending is opt-in, and only for cards with nothing to question.
    if (settings.automation.autoSend && !settings.automation.paused && !isDemoHousehold(ctx, householdId)) {
      const clean = cards.filter((c) => c.status === "draft" && c.warnings.length === 0).map((c) => c.recipientId);
      if (clean.length) {
        approveEdition(ctx, householdId, editionId, clean, "automation");
        log(`Sent ${clean.length} card(s) automatically`);
      }
    }
    return getEdition(ctx, householdId, editionId);
  } catch (err) {
    setEditionStatus(ctx, editionId, "failed", errorMessage(err).slice(0, 400));
    throw err;
  }
}

// ───────────────────────────── the parent's decisions ─────────────────────────────

export interface ApprovalResult {
  edition: Edition;
  approved: number;
  problems: { recipientName: string; message: string }[];
}

export function approveEdition(ctx: Ctx, householdId: string, editionId: string, recipientIds: string[] | null, actor: string): ApprovalResult {
  const edition = getEdition(ctx, householdId, editionId);
  const problems: ApprovalResult["problems"] = [];
  let approved = 0;
  for (const card of edition.postcards) {
    if (recipientIds && !recipientIds.includes(card.recipientId)) continue;
    if (card.status !== "draft" && card.status !== "approved") continue;
    try {
      // Re-check at the last moment: a photograph may have been made private since the card was drafted.
      checkDesign(ctx, householdId, card.recipientId, card.design);
      setPostcardStatus(ctx, householdId, card.id, "approved", actor);
      const order = createOrder(ctx, householdId, card.id, actor);
      if (order.status === "needs_attention" && order.lastError) problems.push({ recipientName: card.recipientName, message: order.lastError });
      approved++;
    } catch (err) {
      problems.push({ recipientName: card.recipientName, message: errorMessage(err) });
    }
  }
  refreshEditionStatus(ctx, editionId);
  audit(ctx, householdId, actor, "edition.approved", `${edition.weekKey}: ${approved} card(s)`);
  return { edition: getEdition(ctx, householdId, editionId), approved, problems };
}

export function skipEdition(ctx: Ctx, householdId: string, editionId: string, actor: string): Edition {
  const edition = getEdition(ctx, householdId, editionId);
  for (const card of edition.postcards) if (card.status === "draft" || (card.status === "approved" && !card.order)) setPostcardStatus(ctx, householdId, card.id, "skipped");
  if (edition.postcards.length === 0) setEditionStatus(ctx, editionId, "skipped");
  refreshEditionStatus(ctx, editionId);
  audit(ctx, householdId, actor, "edition.skipped", edition.weekKey);
  return getEdition(ctx, householdId, editionId);
}

/** Put a different photograph in one window of a card, cropped around its own subject. */
export function replacePhoto(ctx: Ctx, householdId: string, postcardId: string, slot: number, mediaId: string): Postcard {
  const card = getPostcard(ctx, householdId, postcardId);
  const media = getMedia(ctx, householdId, mediaId);
  const photos = [...card.design.photos];
  if (slot < 0 || slot >= photos.length) throw new HttpError(400, "That card has no such photograph.", "bad_slot");
  const swapWith = photos.findIndex((p) => p.mediaId === mediaId);
  if (swapWith >= 0 && swapWith !== slot) photos[swapWith] = photos[slot];
  photos[slot] = { mediaId, width: media.width, height: media.height, focus: focusOf(media), zoom: 1 };
  return saveDesign(ctx, householdId, postcardId, { ...card.design, photos });
}

/** A different layout for the same photographs — the next best fit that is not the current one. */
export function reshuffle(ctx: Ctx, householdId: string, postcardId: string): Postcard {
  const card = getPostcard(ctx, householdId, postcardId);
  const needed = getTemplate(card.design.templateId).photos;
  const photos = card.design.photos.slice(0, needed);
  const ranked = rankTemplates(photos, getSpec(card.specId), { hasCaption: !!card.design.text.caption, seed: `${card.id}:${card.version}` });
  const next = ranked.find((c) => c.templateId !== card.design.templateId) ?? ranked[0];
  return saveDesign(ctx, householdId, postcardId, { ...card.design, templateId: next.templateId, orientation: next.orientation, photos: next.order.map((i) => photos[i]) });
}

/** Ask the writer for a new message for one card. Without an AI provider the template is all there is. */
export async function rewrite(ctx: Ctx, householdId: string, postcardId: string): Promise<{ postcard: Postcard; changed: boolean; note: string | null }> {
  const card = getPostcard(ctx, householdId, postcardId);
  const edition = getEdition(ctx, householdId, card.editionId);
  const recipient = getRecipient(ctx, householdId, card.recipientId);
  const needed = getTemplate(card.design.templateId).photos;
  const photos = card.design.photos.slice(0, needed).map((p) => getMedia(ctx, householdId, p.mediaId));
  const written = await write(ctx, householdId, edition, [recipient], photos);
  const message = written.messages[recipient.id];
  const caption = written.caption[recipient.language] || card.design.text.caption;
  if (message === card.design.text.message) {
    return { postcard: card, changed: false, note: written.source === "template" ? "No AI writer is connected, so the message comes from a fixed template. Edit it by hand, or add a note about the week." : null };
  }
  saveDesign(ctx, householdId, postcardId, { ...card.design, text: { ...card.design.text, message, caption } });
  ctx.db.prepare("UPDATE postcards SET message_source = ? WHERE id = ?").run(written.source, postcardId);
  return { postcard: getPostcard(ctx, householdId, postcardId), changed: true, note: null };
}

export function requestRun(ctx: Ctx, householdId: string, opts: { at?: string; force?: boolean; reason: string }): string {
  const settings = getSettings(ctx, householdId);
  const end = (opts.at ? DateTime.fromISO(opts.at) : DateTime.now()).setZone(settings.household.timezone);
  const weekKey = weekKeyOf(end);
  return enqueue(ctx, {
    householdId,
    type: "weekly.run",
    label: `Prepare ${weekLabel("en", end.weekNumber)} (${opts.reason})`,
    payload: { at: end.toUTC().toISO(), force: !!opts.force },
    dedupeKey: `weekly:${householdId}:${weekKey}`,
    requeue: true,
    maxAttempts: 5,
  }).id;
}

export function registerPipelineJobs(): void {
  registerHandler<{ at?: string; force?: boolean }>("weekly.run", async (ctx, job) => {
    if (!job.householdId) throw new PermanentError("weekly.run needs a household");
    await runWeekly(ctx, job.householdId, { at: job.payload.at, force: job.payload.force, log: job.log });
  });
  registerHandler<{ mediaId: string }>("media.process", async (ctx, job) => processMedia(ctx, job.payload.mediaId));
}
