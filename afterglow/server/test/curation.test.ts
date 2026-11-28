/**
 * The curator: meaning over sharpness, variety over repetition, the parent's own signals
 * over everything — and an honest account of how each choice was made.
 */
import { describe, expect, it } from "vitest";
import type { Media, MediaAnalysis } from "../../shared/types.ts";
import { assignMoments, buildPool, chooseSet, scoreMedia, selectForRecipient, type Candidate } from "../src/curation/curate.ts";
import { getMedia } from "../src/media/repo.ts";
import { approveEdition, runWeekly } from "../src/pipeline.ts";
import { addPhoto, analysis, DENMARK, drain, household, hoursAgo, makeCtx, person, useFakeStory, useFakeVision, WEEK_AT, type T } from "./helpers.ts";

const weekAgo = () => new Date(Date.parse(WEEK_AT) - 7 * 86400e3).toISOString();

describe("meaning over sharpness", () => {
  async function softAndSharp(t: T, hh: string, favourite: boolean) {
    const vision = useFakeVision();
    useFakeStory();
    person(t, hh);
    const soft = await addPhoto(t, hh, { seed: 1, blur: 3, favorite: favourite, at: hoursAgo(20) });
    const sharpOne = await addPhoto(t, hh, { seed: 2, at: hoursAgo(44) });
    vision.script.set(soft, { description: "A baby stands holding a sofa, mid-step.", expression: "joyful", scores: { emotion: 9, story: 9, quality: 3, interaction: 7 } });
    vision.script.set(sharpOne, { description: "An empty high chair in a kitchen.", expression: "not_visible", people: 0, scores: { emotion: 2, story: 2, quality: 9.5, interaction: 1 } });
    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    return { soft, sharpOne, edition };
  }

  it("a soft photograph full of feeling, which the parent loved, outranks a sharp empty one", async () => {
    const t = makeCtx();
    const hh = household(t);
    const { soft, sharpOne, edition } = await softAndSharp(t, hh, true);

    // the premise: it really is the technically worse picture
    expect(getMedia(t.ctx, hh, soft).metrics!.sharpness).toBeLessThan(getMedia(t.ctx, hh, sharpOne).metrics!.sharpness);

    const ranked = edition.curation!.ranked;
    expect(ranked.map((r) => r.mediaId)).toEqual([soft, sharpOne]);
    expect(edition.postcards[0].design.photos[0].mediaId).toBe(soft);
    expect(ranked[0].headline).toMatch(/favourite/i);
  });

  it("still outranks it without the favourite — feeling alone is enough", async () => {
    const t = makeCtx();
    const hh = household(t);
    const { soft, edition } = await softAndSharp(t, hh, false);
    expect(edition.curation!.ranked[0].mediaId).toBe(soft);
    expect(edition.postcards[0].design.photos[0].mediaId).toBe(soft);
  });

  it("does not pad the card with a photograph that is far weaker than the best one", async () => {
    const t = makeCtx();
    const hh = household(t);
    const { soft, edition } = await softAndSharp(t, hh, true);
    expect(edition.curation!.selected).toEqual([soft]);
    expect(edition.postcards[0].design.photos).toHaveLength(1);
  });

  it("technical quality counts for less than feeling or story", () => {
    const base: Media = {
      id: "m",
      kind: "photo",
      status: "ready",
      error: null,
      originalName: "x.jpg",
      mime: "image/jpeg",
      bytes: 1,
      width: 4000,
      height: 3000,
      durationMs: null,
      isLive: false,
      capturedAt: WEEK_AT,
      importedAt: WEEK_AT,
      source: "upload",
      contributor: null,
      sharing: "eligible",
      favorite: false,
      note: null,
      duplicateOf: null,
      duplicateCount: 0,
      metrics: { sharpness: 0.5, exposure: 0.5, contrast: 0.5, megapixels: 12, focus: { x: 0.5, y: 0.5 }, dominant: { r: 1, g: 1, b: 1 } },
      analysis: analysis(),
      heldReason: null,
      blockedRecipientIds: [],
      usedOn: 0,
    };
    const sc = { sent: [], milestonesByMedia: new Map<string, string>(), hashes: new Map<string, string | null>(), hasVision: true };
    const withScores = (scores: Partial<MediaAnalysis["scores"]>) => scoreMedia({ ...base, analysis: analysis({ scores: { emotion: 5, story: 5, quality: 5, interaction: 5, ...scores } }) }, sc).score;
    const flat = withScores({});
    // The same four-point improvement is worth more in feeling or story than in quality.
    expect(withScores({ emotion: 9 }) - flat).toBeGreaterThan((withScores({ quality: 9 }) - flat) * 2);
    expect(withScores({ story: 9 }) - flat).toBeGreaterThan((withScores({ quality: 9 }) - flat) * 2);
  });
});

describe("the parent's own signals", () => {
  it("a milestone the parent confirmed wins over a slightly better-scoring photograph", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    useFakeStory();
    person(t, hh);
    const steps = await addPhoto(t, hh, { seed: 11, at: hoursAgo(20) });
    const nicer = await addPhoto(t, hh, { seed: 12, at: hoursAgo(44) });
    vision.script.set(steps, { scores: { emotion: 6, story: 6, quality: 5, interaction: 5 } });
    vision.script.set(nicer, { scores: { emotion: 7.5, story: 7, quality: 8, interaction: 6 } });
    t.ctx.db
      .prepare("INSERT INTO milestones (id, household_id, title, date, media_id, source, confirmed, created_at) VALUES ('ms_1', ?, 'First steps', ?, ?, 'user', 1, ?)")
      .run(hh, hoursAgo(20).toISOString().slice(0, 10), steps, new Date().toISOString());

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    const top = edition.curation!.ranked[0];
    expect(top.mediaId).toBe(steps);
    expect(top.factors.find((f) => f.key === "milestone")).toMatchObject({ detail: "First steps" });
    expect(top.headline).toMatch(/First steps/);
    expect(edition.postcards[0].design.photos[0].mediaId).toBe(steps);
  });

  it("an unconfirmed guess — the parent's or the AI's — earns nothing", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    useFakeStory();
    person(t, hh);
    const guess = await addPhoto(t, hh, { seed: 13, at: hoursAgo(20) });
    const nicer = await addPhoto(t, hh, { seed: 14, at: hoursAgo(44) });
    vision.script.set(guess, { possibleMilestone: "First steps?", scores: { emotion: 6, story: 6, quality: 5, interaction: 5 } });
    vision.script.set(nicer, { scores: { emotion: 7.5, story: 7, quality: 8, interaction: 6 } });
    t.ctx.db
      .prepare("INSERT INTO milestones (id, household_id, title, date, media_id, source, confirmed, created_at) VALUES ('ms_2', ?, 'First steps', ?, ?, 'suggested', 0, ?)")
      .run(hh, hoursAgo(20).toISOString().slice(0, 10), guess, new Date().toISOString());

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(edition.curation!.ranked[0].mediaId).toBe(nicer);
    const reason = edition.curation!.ranked.find((r) => r.mediaId === guess)!;
    expect(reason.factors.some((f) => f.key === "milestone")).toBe(false);
    expect(reason.headline).not.toMatch(/First steps/);
  });

  it("a favourite and a note each lift a photograph over an otherwise identical one", async () => {
    const t = makeCtx();
    const hh = household(t);
    useFakeVision();
    useFakeStory();
    person(t, hh);
    const plain = await addPhoto(t, hh, { seed: 15, at: hoursAgo(20) });
    const noted = await addPhoto(t, hh, { seed: 16, at: hoursAgo(44), note: "He laughed at the dog for ten minutes." });
    const loved = await addPhoto(t, hh, { seed: 17, at: hoursAgo(68), favorite: true });

    const pool = await buildPool(t.ctx, hh, weekAgo(), WEEK_AT);
    const score = (id: string) => pool.candidates.find((c) => c.media.id === id)!.reason.score;
    expect(score(loved)).toBeGreaterThan(score(noted));
    expect(score(noted)).toBeGreaterThan(score(plain));
    expect(pool.candidates.find((c) => c.media.id === noted)!.reason.headline).toMatch(/you wrote a note/i);
  });
});

describe("variety", () => {
  it("spreads the card across different moments of the week when it can", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    useFakeStory();
    person(t, hh);
    // one busy afternoon: four strong photographs within ten minutes…
    const afternoon = hoursAgo(30).getTime();
    for (let i = 0; i < 4; i++) {
      const id = await addPhoto(t, hh, { seed: 20 + i, at: new Date(afternoon + i * 3 * 60_000) });
      vision.script.set(id, { scores: { emotion: 8, story: 8, quality: 7, interaction: 6 } });
    }
    // …and two slightly weaker ones from other days
    const tuesday = await addPhoto(t, hh, { seed: 30, at: hoursAgo(80) });
    const thursday = await addPhoto(t, hh, { seed: 31, at: hoursAgo(120) });
    vision.script.set(tuesday, { scores: { emotion: 7, story: 7.5, quality: 7, interaction: 6 } });
    vision.script.set(thursday, { scores: { emotion: 7.5, story: 7, quality: 7, interaction: 6 } });

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    const chosen = edition.curation!.selected;
    expect(chosen).toHaveLength(3);
    expect(chosen).toContain(tuesday);
    expect(chosen).toContain(thursday);
    const times = chosen.map((id) => Date.parse(getMedia(t.ctx, hh, id).capturedAt)).sort((a, b) => a - b);
    expect(times[1] - times[0]).toBeGreaterThan(45 * 60_000);
    expect(times[2] - times[1]).toBeGreaterThan(45 * 60_000);
    expect(edition.curation!.summary).toMatch(/3 different moments/);
  });

  it("treats photographs within 45 minutes as one moment and later ones as another", () => {
    const base = Date.parse("2026-11-20T10:00:00Z");
    const at = (min: number) => new Date(base + min * 60_000).toISOString();
    const moments = assignMoments([
      { id: "a", capturedAt: at(0) },
      { id: "b", capturedAt: at(44) },
      { id: "c", capturedAt: at(88) }, // 44 minutes after b: still the same unbroken moment
      { id: "d", capturedAt: at(134) }, // 46 minutes after c: a new one
    ]);
    expect(moments.get("a")).toBe(moments.get("b"));
    expect(moments.get("b")).toBe(moments.get("c"));
    expect(moments.get("d")).not.toBe(moments.get("c"));
  });

  it("never picks more than asked for, never the same photograph twice, and copes with one or none", () => {
    const candidate = (id: string, score: number, moment: number): Candidate => ({ media: { id, analysis: analysis({ tags: [id] }) } as Media, reason: { mediaId: id, score, headline: "", factors: [] }, moment });
    const many = Array.from({ length: 12 }, (_, i) => candidate(`m${i}`, 0.9 - i * 0.01, i));
    const picked = chooseSet(many, new Map(), 3);
    expect(picked).toHaveLength(3);
    expect(new Set(picked.map((p) => p.media.id)).size).toBe(3);
    expect(picked[0].media.id).toBe("m0"); // the strongest always leads
    expect(chooseSet(many, new Map(), 1)).toHaveLength(1);
    expect(chooseSet([candidate("only", 0.4, 1)], new Map(), 3).map((p) => p.media.id)).toEqual(["only"]);
    expect(chooseSet([], new Map(), 3)).toEqual([]);
  });
});

describe("not sending the same photograph twice", () => {
  it("does not choose, for a recipient, a photograph they have already been sent — but may for someone else", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    useFakeStory();
    const grandma = person(t, hh);
    const farmor = person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = await addPhoto(t, hh, { seed: 40 + i, at: hoursAgo(20 + i * 24) });
      vision.script.set(id, { tags: [`subject${i}`], scores: { emotion: 9 - i, story: 9 - i, quality: 7, interaction: 6 } });
      ids.push(id);
    }
    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    approveEdition(t.ctx, hh, edition.id, [grandma.id], "parent"); // only grandma's card goes out
    await drain(t);
    const sentToGrandma = edition.postcards.find((c) => c.recipientId === grandma.id)!.design.photos.map((p) => p.mediaId);
    expect(sentToGrandma).toContain(ids[0]);

    const pool = await buildPool(t.ctx, hh, weekAgo(), WEEK_AT);
    const nextForGrandma = selectForRecipient(t.ctx, hh, pool, grandma.id, weekAgo()).map((c) => c.media.id);
    const nextForFarmor = selectForRecipient(t.ctx, hh, pool, farmor.id, weekAgo()).map((c) => c.media.id);

    expect(nextForGrandma.length).toBeGreaterThan(0);
    for (const id of sentToGrandma) expect(nextForGrandma).not.toContain(id);
    expect(nextForFarmor).toContain(ids[0]); // Farmor has not seen it yet
  });

  it("prefers something new over a near-repeat of last week's card", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    useFakeStory();
    person(t, hh);
    const lastWeekAt = new Date(Date.parse(WEEK_AT) - 7 * 86400e3);
    const same = { tags: ["highchair", "spoon"], scores: { emotion: 7, story: 7, quality: 7, interaction: 6 } };

    const sent = await addPhoto(t, hh, { seed: 50, at: new Date(lastWeekAt.getTime() - 30 * 3600e3) });
    vision.script.set(sent, same);
    const first = await runWeekly(t.ctx, hh, { at: lastWeekAt.toISOString() });
    approveEdition(t.ctx, hh, first.id, null, "parent");
    await drain(t);

    // this week: the same scene again (same framing, same subject) and one genuinely new picture
    const repeat = await addPhoto(t, hh, { seed: 50, brightness: 1.04, at: hoursAgo(30) });
    const fresh = await addPhoto(t, hh, { seed: 51, at: hoursAgo(54) });
    vision.script.set(repeat, same);
    vision.script.set(fresh, { ...same, tags: ["beach", "bucket"] });

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    const ranked = edition.curation!.ranked;
    expect(ranked[0].mediaId).toBe(fresh);
    const novelty = (id: string) => ranked.find((r) => r.mediaId === id)!.factors.find((f) => f.key === "novelty")!.value;
    expect(novelty(fresh)).toBeGreaterThan(novelty(repeat) + 0.3);
    expect(edition.postcards[0].design.photos[0].mediaId).toBe(fresh);
  });
});

describe("honest explanations", () => {
  it("says plainly when no AI looked, and claims nothing about what the photographs show", async () => {
    const t = makeCtx(); // no AI key, no fake provider: the local curator
    const hh = household(t);
    person(t, hh);
    await addPhoto(t, hh, { seed: 60, at: hoursAgo(20), favorite: true });
    await addPhoto(t, hh, { seed: 61, at: hoursAgo(44) });

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    const c = edition.curation!;
    expect(c.provider).toBe("local");
    expect(c.notes.join(" ")).toMatch(/No AI looked/);
    for (const r of c.ranked) {
      expect(r.headline).not.toMatch(/joyful|expression|feeling|connection|curiosity|tender|says something about/i);
    }
    expect(c.ranked[0].headline).toMatch(/favourite/i);
    // nothing was described, so nothing can be searched or printed as if it had been
    for (const id of c.selected) expect(getMedia(t.ctx, hh, id).analysis?.description ?? "").toBe("");
    expect(t.calls).toHaveLength(0);
  });

  it("lists the factors behind each choice, strongest first, and they add up to the score", async () => {
    const t = makeCtx();
    const hh = household(t);
    useFakeVision();
    useFakeStory();
    person(t, hh);
    await addPhoto(t, hh, { seed: 62, at: hoursAgo(20), favorite: true, note: "A note." });
    await addPhoto(t, hh, { seed: 63, at: hoursAgo(44) });
    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    for (const r of edition.curation!.ranked) {
      const contributions = r.factors.map((f) => f.contribution);
      expect(contributions).toEqual([...contributions].sort((a, b) => b - a));
      expect(contributions.reduce((a, b) => a + b, 0)).toBeCloseTo(r.score, 3);
      for (const f of r.factors) {
        expect(f.value).toBeGreaterThanOrEqual(0);
        expect(f.value).toBeLessThanOrEqual(1);
        expect(f.label.length).toBeGreaterThan(2);
      }
    }
    // ranked best first
    const scores = edition.curation!.ranked.map((r) => r.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });
});

describe("paying for each look only once", () => {
  it("does not send a photograph to the provider again on a second run", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    useFakeStory();
    person(t, hh);
    const a = await addPhoto(t, hh, { seed: 70, at: hoursAgo(20) });
    const b = await addPhoto(t, hh, { seed: 71, at: hoursAgo(44) });

    await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(vision.seen.map((p) => p.id).sort()).toEqual([a, b].sort());
    const aiCosts = () => t.ctx.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount_micros), 0) AS micros FROM cost_events WHERE household_id = ? AND category = 'ai' AND ref_type = 'analysis'").get(hh) as { n: number; micros: number };
    expect(aiCosts()).toEqual({ n: 1, micros: 4000 });

    await runWeekly(t.ctx, hh, { at: WEEK_AT, force: true });
    await buildPool(t.ctx, hh, weekAgo(), WEEK_AT);
    expect(vision.seen).toHaveLength(2); // zero new looks
    expect(aiCosts()).toEqual({ n: 1, micros: 4000 });

    const c = await addPhoto(t, hh, { seed: 72, at: hoursAgo(60) });
    await runWeekly(t.ctx, hh, { at: WEEK_AT, force: true });
    expect(vision.seen.slice(2).map((p) => p.id)).toEqual([c]); // only the new one
    expect(aiCosts()).toEqual({ n: 2, micros: 6000 });
  });
});
