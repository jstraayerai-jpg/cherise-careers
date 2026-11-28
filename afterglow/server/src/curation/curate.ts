/**
 * The curator. Decides which photographs are *meaningful*, not merely sharp, and can
 * say why. Works in three steps:
 *   1. look   — make sure every candidate has an analysis (cached; consent-gated);
 *   2. score  — combine feeling, story, novelty, the parent's own signals and quality;
 *   3. choose — pick a small set that complements itself rather than repeating one moment.
 */
import sharp from "sharp";
import type { Curation, Media, MediaAnalysis, SelectionReason, SensitiveFlag, Settings } from "../../../shared/types.ts";
import type { Ctx } from "../context.ts";
import { getSettings, isDemoHousehold } from "../settings.ts";
import { hammingDistance } from "../media/process.ts";
import { listMedia } from "../media/repo.ts";
import { recordCost } from "../costs.ts";
import { clamp, newId, now } from "../util.ts";
import { AnthropicStory, AnthropicVision } from "./anthropic.ts";
import { DemoStory } from "../demo/story.ts";
import { NO_USAGE, type StoryProvider, type VisionInput, type VisionProvider, type VisionResult } from "./provider.ts";

// ───────────────────────────── providers ─────────────────────────────

/** No network, no vision. Knows only what can be measured: sharpness, light, and what the parent told us. */
export class LocalVision implements VisionProvider {
  id = "local";
  model = "measurements-only";
  external = false;
  cacheKey = "local:v1";
  async analyze(photos: VisionInput[]): Promise<VisionResult> {
    const analyses = new Map<string, MediaAnalysis>();
    for (const p of photos) {
      const stats = await sharp(p.jpeg).stats();
      const quality = clamp((stats.sharpness / (stats.sharpness + 1.2)) * 10, 0, 10);
      analyses.set(p.id, {
        provider: this.id,
        model: this.model,
        description: "",
        tags: [],
        setting: "unclear",
        people: 0,
        expression: "not_visible",
        // Without vision nothing is known about feeling or story, so every photograph starts level.
        scores: { emotion: 5, story: 5, quality: Number(quality.toFixed(1)), interaction: 5 },
        possibleMilestone: null,
        sensitive: [],
        focus: null,
      });
    }
    return { analyses, declined: [], usage: NO_USAGE };
  }
}

/** The demonstration household's photographs are synthetic and arrive with hand-written fixtures. */
export class DemoVision extends LocalVision {
  override id = "demo";
  override model = "demo-fixtures";
  override cacheKey = "demo:v1";
}

export interface AiStatus {
  provider: "anthropic" | "local" | "demo";
  model: string;
  connected: boolean;
  /** Why the real provider is not in use, in the parent's terms. */
  reason: string | null;
}

export function aiStatus(ctx: Ctx, householdId: string, settings: Settings = getSettings(ctx, householdId)): AiStatus {
  if (isDemoHousehold(ctx, householdId)) return { provider: "demo", model: "demo-fixtures", connected: false, reason: "Demonstration data uses pre-written descriptions. No AI is called." };
  if (settings.ai.provider === "anthropic") {
    if (!ctx.config.anthropicApiKey) return { provider: "local", model: "measurements-only", connected: false, reason: "No ANTHROPIC_API_KEY is set on the server, so the local curator is used." };
    if (settings.ai.scope === "none") return { provider: "local", model: "measurements-only", connected: false, reason: "You have chosen not to send any photographs to an AI provider." };
    return { provider: "anthropic", model: ctx.config.aiAnalysisModel, connected: true, reason: null };
  }
  return { provider: "local", model: "measurements-only", connected: false, reason: ctx.config.anthropicApiKey ? "AI curation is switched off in Settings." : "No AI provider is connected. Photographs are ranked by your favourites, notes, variety and sharpness." };
}

/** Test seam: replace the providers without touching the pipeline. */
export const providerOverrides: { vision?: VisionProvider; story?: StoryProvider | null } = {};

export function resolveVision(ctx: Ctx, householdId: string): VisionProvider {
  if (providerOverrides.vision) return providerOverrides.vision;
  const status = aiStatus(ctx, householdId);
  if (status.provider === "demo") return new DemoVision();
  if (status.provider === "anthropic") return new AnthropicVision({ apiKey: ctx.config.anthropicApiKey!, model: ctx.config.aiAnalysisModel });
  return new LocalVision();
}

export function resolveStory(ctx: Ctx, householdId: string): StoryProvider | null {
  if (providerOverrides.story !== undefined) return providerOverrides.story;
  const status = aiStatus(ctx, householdId);
  if (status.provider === "anthropic") return new AnthropicStory({ apiKey: ctx.config.anthropicApiKey!, model: ctx.config.aiModel });
  if (status.provider === "demo") {
    const ref = ctx.db.prepare("SELECT source_ref FROM media WHERE id = ? AND source = 'demo'");
    return new DemoStory((mediaId) => (ref.get(mediaId) as { source_ref: string | null } | undefined)?.source_ref ?? null);
  }
  return null;
}

// ───────────────────────────── 1. look ─────────────────────────────

const SENSITIVE_WORDS: Record<SensitiveFlag, string> = {
  undressed: "your child may be undressed",
  bath: "it looks like bath time",
  medical: "it may show something medical",
  distress: "your child looks upset",
  other_children: "other people's children are recognisable",
  document: "a document or screen with personal details is visible",
  other: "it may be sensitive",
};

export interface LookResult {
  analysed: number;
  cached: number;
  held: number;
  costMicros: number;
  skippedByConsent: number;
}

/**
 * Ensure each photograph has an analysis from the active provider. Only thumbnails of
 * photographs the parent has marked eligible are ever sent to an external provider, and
 * each photograph is paid for at most once per prompt version.
 */
export async function look(ctx: Ctx, householdId: string, mediaIds: string[], provider: VisionProvider = resolveVision(ctx, householdId)): Promise<LookResult> {
  const settings = getSettings(ctx, householdId);
  const result: LookResult = { analysed: 0, cached: 0, held: 0, costMicros: 0, skippedByConsent: 0 };
  if (mediaIds.length === 0) return result;
  const marks = mediaIds.map(() => "?").join(",");
  const rows = ctx.db
    .prepare(
      `SELECT m.id, m.thumb_key, m.sharing, m.note,
        EXISTS (SELECT 1 FROM media_analysis a WHERE a.media_id = m.id AND a.cache_key = ?) AS has
       FROM media m WHERE m.household_id = ? AND m.id IN (${marks}) AND m.kind = 'photo' AND m.status = 'ready' AND m.deleted_at IS NULL`,
    )
    .all(provider.cacheKey, householdId, ...mediaIds) as { id: string; thumb_key: string | null; sharing: string; note: string | null; has: number }[];

  const inputs: VisionInput[] = [];
  for (const row of rows) {
    if (row.has) {
      result.cached++;
      continue;
    }
    if (!row.thumb_key) continue;
    if (provider.external && (settings.ai.scope !== "eligible" || row.sharing !== "eligible")) {
      result.skippedByConsent++;
      continue;
    }
    const px = clamp(settings.ai.thumbnailPx, 256, 1024);
    const jpeg = await sharp(await ctx.storage.get(row.thumb_key)).resize(px, px, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 76 }).toBuffer();
    inputs.push({ id: row.id, jpeg, note: row.note });
  }
  if (inputs.length === 0) return result;

  const out = await provider.analyze(inputs);
  const insert = ctx.db.prepare(
    "INSERT OR REPLACE INTO media_analysis (media_id, cache_key, provider, model, result_json, input_tokens, output_tokens, cost_micros, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const hold = ctx.db.prepare("UPDATE media SET sharing = 'held', held_reason = ? WHERE id = ? AND sharing = 'eligible'");
  const share = out.analyses.size || 1;
  ctx.db.transaction(() => {
    for (const [id, analysis] of out.analyses) {
      insert.run(id, provider.cacheKey, provider.id, analysis.model, JSON.stringify(analysis), Math.round(out.usage.inputTokens / share), Math.round(out.usage.outputTokens / share), Math.round(out.usage.costMicros / share), now());
      result.analysed++;
      if (analysis.sensitive.length > 0) {
        // The model's flag is a prompt for a person, never a verdict.
        const why = analysis.sensitive.map((f) => SENSITIVE_WORDS[f] ?? SENSITIVE_WORDS.other).join(" and ");
        if (hold.run(`Held for you to check: ${why}.`, id).changes) result.held++;
      }
    }
    for (const id of out.declined) {
      if (hold.run("Held for you to check: the AI provider declined to look at this photograph.", id).changes) result.held++;
    }
  })();
  if (out.usage.costMicros > 0) {
    recordCost(ctx, householdId, { category: "ai", amountMicros: out.usage.costMicros, currency: "USD", refType: "analysis", refId: newId("run"), detail: `${inputs.length} thumbnails · ${provider.model}` });
  }
  result.costMicros = out.usage.costMicros;
  return result;
}

// ───────────────────────────── 2. score ─────────────────────────────

export const WEIGHTS = {
  emotion: 0.26,
  story: 0.2,
  novelty: 0.14,
  favorite: 0.12,
  quality: 0.1,
  interaction: 0.08,
  note: 0.06,
  milestone: 0.2, // a bonus on top: a first the parent confirmed outranks almost anything
} as const;

interface SentPhoto {
  mediaId: string;
  phash: string | null;
  tags: string[];
}

export interface ScoreContext {
  /** Photographs already mailed (to this recipient, or to anyone), most recent first. */
  sent: SentPhoto[];
  milestonesByMedia: Map<string, string>;
  hashes: Map<string, string | null>;
  hasVision: boolean;
}

const jaccard = (a: string[], b: string[]) => {
  if (a.length === 0 || b.length === 0) return 0;
  const set = new Set(a);
  const inter = b.filter((t) => set.has(t)).length;
  return inter / (a.length + b.length - inter);
};

export function scoreMedia(media: Media, sc: ScoreContext): SelectionReason {
  const a = media.analysis;
  const m = media.metrics;
  const emotion = (a?.scores.emotion ?? 5) / 10;
  const story = (a?.scores.story ?? 5) / 10;
  const interaction = (a?.scores.interaction ?? 5) / 10;
  const measured = m ? clamp(m.sharpness * 0.7 + (1 - Math.abs(m.exposure - 0.5) * 2) * 0.3, 0, 1) : 0.5;
  const quality = a && sc.hasVision ? ((a.scores.quality ?? 5) / 10) * 0.6 + measured * 0.4 : measured;

  // How unlike the cards already sent is this one?
  let similarity = 0;
  if (sc.sent.some((s) => s.mediaId === media.id)) similarity = 1;
  else {
    const hash = sc.hashes.get(media.id);
    sc.sent.slice(0, 12).forEach((s, i) => {
      const fade = 1 - i / 16; // older cards matter less
      const look = hash && s.phash ? clamp(1 - hammingDistance(hash, s.phash) / 24, 0, 1) : 0;
      const subject = jaccard(a?.tags ?? [], s.tags);
      similarity = Math.max(similarity, Math.max(look, subject * 0.8) * fade);
    });
  }
  const novelty = 1 - similarity;
  const milestone = sc.milestonesByMedia.get(media.id);

  const factors: SelectionReason["factors"] = [
    { key: "emotion", label: "Feeling", weight: WEIGHTS.emotion, value: emotion, contribution: WEIGHTS.emotion * emotion, detail: a?.expression && a.expression !== "not_visible" ? a.expression : undefined },
    { key: "story", label: "Tells the week", weight: WEIGHTS.story, value: story, contribution: WEIGHTS.story * story },
    { key: "novelty", label: "Different from recent cards", weight: WEIGHTS.novelty, value: novelty, contribution: WEIGHTS.novelty * novelty },
    { key: "favorite", label: "Your favourite", weight: WEIGHTS.favorite, value: media.favorite ? 1 : 0, contribution: media.favorite ? WEIGHTS.favorite : 0 },
    { key: "quality", label: "Sharpness and light", weight: WEIGHTS.quality, value: quality, contribution: WEIGHTS.quality * quality },
    { key: "interaction", label: "Connection", weight: WEIGHTS.interaction, value: interaction, contribution: WEIGHTS.interaction * interaction },
    { key: "note", label: "You wrote about it", weight: WEIGHTS.note, value: media.note ? 1 : 0, contribution: media.note ? WEIGHTS.note : 0 },
  ];
  if (milestone) factors.push({ key: "milestone", label: "A milestone you confirmed", weight: WEIGHTS.milestone, value: 1, contribution: WEIGHTS.milestone, detail: milestone });
  const score = factors.reduce((s, f) => s + f.contribution, 0);
  factors.sort((x, y) => y.contribution - x.contribution);
  return { mediaId: media.id, score: Number(score.toFixed(4)), headline: headline(media, factors, sc.hasVision, quality, sc.sent.length > 0), factors };
}

function headline(media: Media, factors: SelectionReason["factors"], hasVision: boolean, quality: number, hasHistory: boolean): string {
  const bits: string[] = [];
  const get = (key: string) => factors.find((f) => f.key === key);
  const ms = get("milestone");
  if (ms?.detail) bits.push(`a milestone you confirmed (${ms.detail})`);
  if (media.favorite) bits.push("you marked it as a favourite");
  if (hasVision) {
    const e = get("emotion");
    if (e && e.value >= 0.7) bits.push(e.detail === "joyful" ? "a joyful expression" : e.detail === "calm" || e.detail === "sleepy" ? "a quiet, tender moment" : e.detail === "curious" ? "a look of real curiosity" : "it carries a lot of feeling");
    const s = get("story");
    if (s && s.value >= 0.7) bits.push("it says something about the week");
    const i = get("interaction");
    if (i && i.value >= 0.75) bits.push("there is real connection in the frame");
  }
  if (media.note) bits.push("you wrote a note about it");
  const n = get("novelty");
  if (hasHistory && n && n.value >= 0.85 && bits.length < 3) bits.push("it is unlike recent cards");
  if (bits.length === 0) bits.push(quality >= 0.6 ? "it is sharp and well lit" : "it is the best available this week");
  let text = bits.slice(0, 3).join(", ");
  text = text.charAt(0).toUpperCase() + text.slice(1);
  if (hasVision && quality < 0.4 && bits.length > 0) text += " — chosen even though it is a little soft";
  return `${text}.`;
}

// ───────────────────────────── 3. choose ─────────────────────────────

const MOMENT_GAP_MS = 45 * 60_000;

/** Photographs taken close together are one moment; a card should show more than one. */
export function assignMoments(items: { id: string; capturedAt: string }[]): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  const out = new Map<string, number>();
  let moment = 0;
  let last = -Infinity;
  for (const item of sorted) {
    const t = Date.parse(item.capturedAt);
    if (t - last > MOMENT_GAP_MS) moment++;
    out.set(item.id, moment);
    last = t;
  }
  return out;
}

export interface Candidate {
  media: Media;
  reason: SelectionReason;
  moment: number;
}

/**
 * Greedy maximal-marginal-relevance: take the strongest photograph, then repeatedly take
 * the one that adds the most that the card does not already have.
 */
export function chooseSet(candidates: Candidate[], hashes: Map<string, string | null>, max = 3): Candidate[] {
  if (candidates.length === 0) return [];
  const ranked = [...candidates].sort((a, b) => b.reason.score - a.reason.score);
  const top = ranked[0].reason.score;
  const picked: Candidate[] = [ranked[0]];
  while (picked.length < max) {
    let best: Candidate | null = null;
    let bestValue = -Infinity;
    for (const c of ranked) {
      if (picked.includes(c)) continue;
      if (c.reason.score < top * 0.62) continue; // not strong enough to share the card
      let sim = 0;
      for (const p of picked) {
        const sameMoment = p.moment === c.moment ? 1 : 0;
        const subject = jaccard(p.media.analysis?.tags ?? [], c.media.analysis?.tags ?? []);
        const ha = hashes.get(p.media.id);
        const hb = hashes.get(c.media.id);
        const look = ha && hb ? clamp(1 - hammingDistance(ha, hb) / 24, 0, 1) : 0;
        sim = Math.max(sim, sameMoment * 0.5 + subject * 0.3 + look * 0.2);
      }
      const value = c.reason.score - 0.3 * sim;
      if (value > bestValue) {
        bestValue = value;
        best = c;
      }
    }
    // Stop when the next photograph mostly repeats what is already on the card.
    if (!best || bestValue < top * 0.5) break;
    picked.push(best);
  }
  return picked;
}

export interface Pool {
  candidates: Candidate[];
  hashes: Map<string, string | null>;
  considered: number;
  skippedDuplicates: number;
  held: number;
  hasVision: boolean;
  provider: VisionProvider;
}

function sentPhotos(ctx: Ctx, householdId: string, recipientId?: string): SentPhoto[] {
  const rows = ctx.db
    .prepare(
      `SELECT pm.media_id AS mediaId, m.phash, (SELECT result_json FROM media_analysis a WHERE a.media_id = m.id ORDER BY a.created_at DESC LIMIT 1) AS analysis
       FROM postcard_media pm JOIN postcards p ON p.id = pm.postcard_id JOIN editions e ON e.id = p.edition_id JOIN media m ON m.id = pm.media_id
       WHERE p.household_id = ? AND p.status IN ('approved','ordered') ${recipientId ? "AND p.recipient_id = ?" : ""}
       ORDER BY e.period_end DESC LIMIT 40`,
    )
    .all(...(recipientId ? [householdId, recipientId] : [householdId])) as { mediaId: string; phash: string | null; analysis: string | null }[];
  return rows.map((r) => ({ mediaId: r.mediaId, phash: r.phash, tags: r.analysis ? ((JSON.parse(r.analysis) as MediaAnalysis).tags ?? []) : [] }));
}

/** Everything that could go on a card for the window, analysed and scored against what has been sent to anyone. */
export async function buildPool(ctx: Ctx, householdId: string, windowStart: string, windowEnd: string): Promise<Pool> {
  const provider = resolveVision(ctx, householdId);
  const all = listMedia(ctx, householdId, { from: windowStart, to: windowEnd, kind: "photo", status: "ready", includeDuplicates: true, limit: 500 }).items;
  const eligibleIds = all.filter((m) => m.sharing === "eligible" && !m.duplicateOf).map((m) => m.id);
  await look(ctx, householdId, eligibleIds, provider);

  // Re-read: looking may have placed some on hold.
  const fresh = listMedia(ctx, householdId, { from: windowStart, to: windowEnd, kind: "photo", status: "ready", includeDuplicates: true, limit: 500 }).items;
  const eligible = fresh.filter((m) => m.sharing === "eligible" && !m.duplicateOf);
  const hashes = new Map<string, string | null>();
  if (fresh.length) {
    for (const r of ctx.db.prepare(`SELECT id, phash FROM media WHERE id IN (${fresh.map(() => "?").join(",")})`).all(...fresh.map((m) => m.id)) as { id: string; phash: string | null }[]) {
      hashes.set(r.id, r.phash);
    }
  }
  const milestonesByMedia = new Map<string, string>();
  for (const r of ctx.db.prepare("SELECT media_id, title FROM milestones WHERE household_id = ? AND confirmed = 1 AND media_id IS NOT NULL").all(householdId) as { media_id: string; title: string }[]) {
    milestonesByMedia.set(r.media_id, r.title);
  }
  const hasVision = provider.id !== "local";
  const sc: ScoreContext = { sent: sentPhotos(ctx, householdId), milestonesByMedia, hashes, hasVision };
  const moments = assignMoments(eligible);
  const candidates = eligible.map((media) => ({ media, reason: scoreMedia(media, sc), moment: moments.get(media.id) ?? 0 }));
  candidates.sort((a, b) => b.reason.score - a.reason.score);
  return {
    candidates,
    hashes,
    considered: fresh.length,
    skippedDuplicates: fresh.filter((m) => m.duplicateOf && m.sharing === "eligible").length,
    held: fresh.filter((m) => m.sharing === "held").length,
    hasVision,
    provider,
  };
}

/** The set for one recipient: honours per-recipient blocks, their own window and what they have already received. */
export function selectForRecipient(ctx: Ctx, householdId: string, pool: Pool, recipientId: string, windowStart: string, max = 3): Candidate[] {
  const sent = sentPhotos(ctx, householdId, recipientId);
  const already = new Set(sent.map((s) => s.mediaId));
  const milestonesByMedia = new Map<string, string>();
  for (const c of pool.candidates) {
    const ms = c.reason.factors.find((f) => f.key === "milestone");
    if (ms?.detail) milestonesByMedia.set(c.media.id, ms.detail);
  }
  const sc: ScoreContext = { sent, milestonesByMedia, hashes: pool.hashes, hasVision: pool.hasVision };
  const mine = pool.candidates
    .filter((c) => c.media.capturedAt >= windowStart && !c.media.blockedRecipientIds.includes(recipientId) && !already.has(c.media.id))
    .map((c) => ({ ...c, reason: scoreMedia(c.media, sc) }));
  return chooseSet(mine, pool.hashes, max);
}

export function summarise(pool: Pool, selected: Candidate[], windowStart: string, windowEnd: string): Curation {
  const notes: string[] = [];
  if (!pool.hasVision) notes.push("No AI looked at these photographs. They were ranked by your favourites, your notes, variety and sharpness.");
  if (pool.held > 0) notes.push(`${pool.held} photograph${pool.held === 1 ? " is" : "s are"} held for you to check before ${pool.held === 1 ? "it" : "they"} can be shared.`);
  if (pool.skippedDuplicates > 0) notes.push(`${pool.skippedDuplicates} near-duplicate${pool.skippedDuplicates === 1 ? " was" : "s were"} set aside.`);
  const moments = new Set(selected.map((s) => s.moment)).size;
  const summary =
    selected.length === 0
      ? "There were no photographs eligible for sharing in this period."
      : `Chose ${selected.length} of ${pool.candidates.length} shareable photograph${pool.candidates.length === 1 ? "" : "s"}${selected.length > 1 ? (moments > 1 ? `, from ${moments} different moments` : ", all from the same moment") : ""}.`;
  return {
    provider: pool.provider.id,
    model: pool.provider.model,
    windowStart,
    windowEnd,
    considered: pool.considered,
    eligible: pool.candidates.length,
    skippedDuplicates: pool.skippedDuplicates,
    held: pool.held,
    ranked: pool.candidates.map((c) => c.reason),
    selected: selected.map((s) => s.media.id),
    summary,
    notes,
  };
}
