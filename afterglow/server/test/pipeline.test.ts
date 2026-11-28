/**
 * The weekly run. It must be safe to run twice, must never undo what a parent did, and
 * must keep each recipient's own rhythm.
 */
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { providerOverrides } from "../src/curation/curate.ts";
import { processMedia } from "../src/media/process.ts";
import { listNotices } from "../src/notify.ts";
import { approveEdition, replacePhoto, requestRun, runWeekly, skipEdition, weekKeyOf } from "../src/pipeline.ts";
import { getEdition, getPostcard, listEditions, saveDesign } from "../src/postcards/repo.ts";
import { updateSettings } from "../src/settings.ts";
import { addPhoto, DENMARK, drain, household, hoursAgo, makeCtx, makeJobsDue, orderRows, person, preparedWeek, useFakeStory, useFakeVision, WEEK_AT, type T } from "./helpers.ts";

const ZONE = "Europe/Lisbon";
const lisbon = (iso: string) => DateTime.fromISO(iso, { zone: ZONE });
const editionCount = (t: T) => (t.ctx.db.prepare("SELECT COUNT(*) AS n FROM editions").get() as { n: number }).n;
const cardCount = (t: T) => (t.ctx.db.prepare("SELECT COUNT(*) AS n FROM postcards").get() as { n: number }).n;

describe("one edition per week", () => {
  it("running the same week twice updates it instead of making another", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    const first = await preparedWeek(t, hh);

    const second = await runWeekly(t.ctx, hh, { at: WEEK_AT });

    expect(editionCount(t)).toBe(1);
    expect(cardCount(t)).toBe(2);
    expect(second.id).toBe(first.id);
    expect(second.postcards.map((c) => c.id).sort()).toEqual(first.postcards.map((c) => c.id).sort());
    expect(second.status).toBe("ready");
  });

  it("a run on Wednesday and the scheduled run on Sunday of the same ISO week share one edition, and the next Sunday starts a new one", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    await addPhoto(t, hh, { seed: 1, at: lisbon("2026-11-17T15:00").toJSDate() });
    await addPhoto(t, hh, { seed: 2, at: lisbon("2026-11-20T11:00").toJSDate() });
    await addPhoto(t, hh, { seed: 3, at: lisbon("2026-11-25T11:00").toJSDate() });

    const wednesday = await runWeekly(t.ctx, hh, { at: lisbon("2026-11-18T10:00").toUTC().toISO()! });
    expect(wednesday.weekKey).toBe("2026-W47");
    expect(wednesday.curation?.eligible).toBe(1);

    const sunday = await runWeekly(t.ctx, hh, { at: lisbon("2026-11-22T08:00").toUTC().toISO()! });
    expect(sunday.id).toBe(wednesday.id);
    expect(sunday.curation?.eligible).toBe(2); // Friday's photograph has joined
    expect(editionCount(t)).toBe(1);
    expect(cardCount(t)).toBe(1);

    const next = await runWeekly(t.ctx, hh, { at: lisbon("2026-11-29T08:00").toUTC().toISO()! });
    expect(next.weekKey).toBe("2026-W48");
    expect(next.id).not.toBe(sunday.id);
    expect(editionCount(t)).toBe(2);
    // last week's draft was not touched by this week's run
    expect(getEdition(t.ctx, hh, sunday.id).postcards[0].design.text.kicker).toBe("Week 47");
    expect(next.postcards[0].design.text.kicker).toBe("Week 48");
  });

  it("asking twice for the same week queues one job", () => {
    const t = makeCtx();
    const hh = household(t);
    const a = requestRun(t.ctx, hh, { at: WEEK_AT, reason: "you asked" });
    const b = requestRun(t.ctx, hh, { at: WEEK_AT, reason: "you asked again" });
    expect(b).toBe(a);
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE type = 'weekly.run'").get()).toEqual({ n: 1 });
  });
});

describe("a re-run never undoes what the parent did", () => {
  it("keeps a message the parent edited, and replaces it only when asked to start over", async () => {
    const t = makeCtx();
    const hh = household(t);
    const grandma = person(t, hh);
    const farmor = person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    const edition = await preparedWeek(t, hh);
    const card = edition.postcards.find((c) => c.recipientId === grandma.id)!;
    const untouched = edition.postcards.find((c) => c.recipientId === farmor.id)!;

    saveDesign(t.ctx, hh, card.id, { ...card.design, text: { ...card.design.text, message: "My own words for Grandma." } });
    expect(getPostcard(t.ctx, hh, card.id).messageSource).toBe("edited");

    await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(getPostcard(t.ctx, hh, card.id).design.text.message).toBe("My own words for Grandma.");
    expect(getPostcard(t.ctx, hh, untouched.id).status).toBe("draft");

    await runWeekly(t.ctx, hh, { at: WEEK_AT, force: true });
    const after = getPostcard(t.ctx, hh, card.id);
    expect(after.design.text.message).not.toBe("My own words for Grandma.");
    expect(after.messageSource).toBe("template");
  });

  it("keeps a photograph the parent swapped in, when the week is prepared again without starting over", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    useFakeStory();
    person(t, hh);
    const best = await addPhoto(t, hh, { seed: 11, at: hoursAgo(20) });
    const preferred = await addPhoto(t, hh, { seed: 12, at: hoursAgo(44) });
    vision.script.set(best, { scores: { emotion: 9, story: 9, quality: 8, interaction: 7 } });
    vision.script.set(preferred, { scores: { emotion: 3, story: 3, quality: 6, interaction: 3 } });
    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    const card = edition.postcards[0];
    expect(card.design.photos.map((p) => p.mediaId)).toEqual([best]);

    replacePhoto(t.ctx, hh, card.id, 0, preferred); // "no — this one"
    await runWeekly(t.ctx, hh, { at: WEEK_AT }); // e.g. the job retried, or the week was prepared again

    expect(getPostcard(t.ctx, hh, card.id).design.photos.map((p) => p.mediaId)).toEqual([preferred]);
  });

  it("never rewrites a card that was approved or sent, even when starting over", async () => {
    const t = makeCtx();
    const hh = household(t);
    const grandma = person(t, hh);
    const farmor = person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, [grandma.id], "parent");
    await drain(t);
    const sent = getPostcard(t.ctx, hh, edition.postcards.find((c) => c.recipientId === grandma.id)!.id);
    expect(sent.status).toBe("ordered");

    await addPhoto(t, hh, { seed: 13, at: hoursAgo(5), favorite: true });
    const again = await runWeekly(t.ctx, hh, { at: WEEK_AT, force: true });

    const after = again.postcards.find((c) => c.recipientId === grandma.id)!;
    expect(after.status).toBe("ordered");
    expect(after.design).toEqual(sent.design);
    expect(after.version).toBe(sent.version);
    expect(again.postcards.find((c) => c.recipientId === farmor.id)!.status).toBe("draft");
    expect(orderRows(t)).toHaveLength(1);
  });
});

describe("each recipient's own rhythm", () => {
  it("sends weekly, every two weeks and monthly cards at their intervals", async () => {
    const t = makeCtx();
    const hh = household(t);
    const weekly = person(t, hh, { name: "Weekly" });
    const biweekly = person(t, hh, { name: "Biweekly", frequency: "biweekly" });
    const monthly = person(t, hh, { name: "Monthly", frequency: "monthly" });
    const start = lisbon("2026-09-06T08:00"); // a Sunday
    const received: Record<string, number[]> = { [weekly.id]: [], [biweekly.id]: [], [monthly.id]: [] };

    for (let week = 0; week < 6; week++) {
      const at = start.plus({ weeks: week });
      await addPhoto(t, hh, { seed: 100 + week * 2, at: at.minus({ days: 2 }).toJSDate(), width: 640, height: 480 });
      await addPhoto(t, hh, { seed: 101 + week * 2, at: at.minus({ days: 4 }).toJSDate(), width: 480, height: 640 });
      const edition = await runWeekly(t.ctx, hh, { at: at.toUTC().toISO()! });
      for (const card of edition.postcards) received[card.recipientId].push(week);
      approveEdition(t.ctx, hh, edition.id, null, "parent");
    }

    expect(received[weekly.id]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(received[biweekly.id]).toEqual([0, 2, 4]);
    expect(received[monthly.id]).toEqual([0, 4]);
  });

  it("numbers each recipient's cards as a series and writes the week in their language", async () => {
    const t = makeCtx();
    const hh = household(t);
    const grandma = person(t, hh);
    const farmor = person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da", frequency: "biweekly" });
    const start = lisbon("2026-09-06T08:00");
    const series: Record<string, number[]> = { [grandma.id]: [], [farmor.id]: [] };
    for (let week = 0; week < 3; week++) {
      const at = start.plus({ weeks: week });
      await addPhoto(t, hh, { seed: 200 + week, at: at.minus({ days: 2 }).toJSDate(), width: 640, height: 480 });
      const edition = await runWeekly(t.ctx, hh, { at: at.toUTC().toISO()! });
      for (const card of edition.postcards) series[card.recipientId].push(card.design.seriesNumber);
      if (week === 0) {
        expect(edition.postcards.find((c) => c.recipientId === grandma.id)!.design.text.kicker).toBe("Week 36");
        expect(edition.postcards.find((c) => c.recipientId === farmor.id)!.design.text.kicker).toBe("Uge 36");
        // the card speaks for the seven days ending on the day it was prepared (Monday 31 August –
        // Sunday 6 September), not the eight dates the collection window touches
        expect(edition.postcards.find((c) => c.recipientId === grandma.id)!.design.text.dateline).toMatch(/^31 Aug – 6 Sept? 2026$/);
        expect(edition.postcards.find((c) => c.recipientId === farmor.id)!.design.text.dateline).toMatch(/^31\. aug\.? – 6\. sep\.? 2026$/);
      }
      approveEdition(t.ctx, hh, edition.id, null, "parent");
    }
    expect(series[grandma.id]).toEqual([1, 2, 3]);
    expect(series[farmor.id]).toEqual([1, 2]);
  });

  it("a card to a monthly recipient draws on the whole month, not just the last seven days", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    useFakeStory();
    const monthly = person(t, hh, { name: "Tia", frequency: "monthly" });
    const at = lisbon("2026-09-27T08:00");
    const threeWeeksAgo = await addPhoto(t, hh, { seed: 300, at: at.minus({ days: 20 }).toJSDate() });
    const thisWeek = await addPhoto(t, hh, { seed: 301, at: at.minus({ days: 2 }).toJSDate() });
    vision.script.set(threeWeeksAgo, { scores: { emotion: 10, story: 10, quality: 8, interaction: 8 } });
    vision.script.set(thisWeek, { scores: { emotion: 4, story: 4, quality: 7, interaction: 4 } });

    const edition = await runWeekly(t.ctx, hh, { at: at.toUTC().toISO()! });
    const card = edition.postcards.find((c) => c.recipientId === monthly.id)!;
    expect(card.design.photos[0].mediaId).toBe(threeWeeksAgo);
  });

  it("does not use a photograph from before the window for a weekly recipient", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const at = lisbon("2026-09-27T08:00");
    await addPhoto(t, hh, { seed: 310, at: at.minus({ days: 9 }).toJSDate(), favorite: true });
    const inWindow = await addPhoto(t, hh, { seed: 311, at: at.minus({ days: 3 }).toJSDate() });
    const afterRun = await addPhoto(t, hh, { seed: 312, at: at.plus({ hours: 5 }).toJSDate(), favorite: true });
    const edition = await runWeekly(t.ctx, hh, { at: at.toUTC().toISO()! });
    expect(edition.postcards[0].design.photos.map((p) => p.mediaId)).toEqual([inWindow]);
    expect(edition.curation?.ranked.map((r) => r.mediaId)).not.toContain(afterRun);
  });

  it("a paused recipient gets nothing; a skipped week does not count as sent", async () => {
    const t = makeCtx();
    const hh = household(t);
    const biweekly = person(t, hh, { name: "Biweekly", frequency: "biweekly" });
    const paused = person(t, hh, { name: "Paused", status: "paused" });
    const start = lisbon("2026-09-06T08:00");
    await addPhoto(t, hh, { seed: 320, at: start.minus({ days: 2 }).toJSDate() });
    await addPhoto(t, hh, { seed: 321, at: start.plus({ days: 5 }).toJSDate() });

    const first = await runWeekly(t.ctx, hh, { at: start.toUTC().toISO()! });
    expect(first.postcards.map((c) => c.recipientId)).toEqual([biweekly.id]);
    expect(first.postcards.some((c) => c.recipientId === paused.id)).toBe(false);
    const skipped = skipEdition(t.ctx, hh, first.id, "parent");
    expect(skipped.status).toBe("skipped");
    expect(skipped.postcards[0].status).toBe("skipped");
    expect(orderRows(t)).toHaveLength(0);

    // Nothing was sent, so they are still due the very next week.
    const second = await runWeekly(t.ctx, hh, { at: start.plus({ weeks: 1 }).toUTC().toISO()! });
    expect(second.postcards.map((c) => c.recipientId)).toEqual([biweekly.id]);
  });
});

describe("approving", () => {
  it("can approve one recipient and leave the other waiting", async () => {
    const t = makeCtx();
    const hh = household(t);
    const grandma = person(t, hh);
    const farmor = person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    const edition = await preparedWeek(t, hh);

    const result = approveEdition(t.ctx, hh, edition.id, [grandma.id], "parent");
    expect(result.approved).toBe(1);
    expect(result.edition.status).toBe("ready"); // still something to decide
    expect(result.edition.postcards.find((c) => c.recipientId === farmor.id)!.status).toBe("draft");
    expect(orderRows(t).map((o) => o.recipient_id)).toEqual([grandma.id]);

    skipEdition(t.ctx, hh, edition.id, "parent"); // skips only what is still undecided
    await drain(t);
    const after = getEdition(t.ctx, hh, edition.id);
    expect(after.postcards.find((c) => c.recipientId === grandma.id)!.status).toBe("ordered");
    expect(after.postcards.find((c) => c.recipientId === farmor.id)!.status).toBe("skipped");
    expect(after.status).toBe("sent");
    expect(orderRows(t)).toHaveLength(1);
  });

  it("nothing is sent without approval by default", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    await drain(t);
    expect(edition.postcards[0].status).toBe("draft");
    expect(orderRows(t)).toHaveLength(0);
  });
});

describe("automatic sending (opt-in)", () => {
  async function autoWeek(t: T, hh: string) {
    await addPhoto(t, hh, { seed: 400, at: hoursAgo(20), width: 2400, height: 1800 });
    await addPhoto(t, hh, { seed: 401, at: hoursAgo(44), width: 1800, height: 2400 });
    return runWeekly(t.ctx, hh, { at: WEEK_AT });
  }

  it("sends a clean card on its own, but holds back a card that carries a warning", async () => {
    const t = makeCtx(); // no Lob key: the Danish route will fall back with a warning
    const hh = household(t, { settings: { automation: { autoSend: true }, fulfillment: { routing: { DK: "lob" } } } });
    const grandma = person(t, hh);
    const farmor = person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });

    const edition = await autoWeek(t, hh);
    await drain(t);

    const after = getEdition(t.ctx, hh, edition.id);
    expect(after.postcards.find((c) => c.recipientId === grandma.id)!.warnings).toEqual([]);
    expect(after.postcards.find((c) => c.recipientId === grandma.id)!.status).toBe("ordered");
    expect(after.postcards.find((c) => c.recipientId === farmor.id)!.warnings.length).toBeGreaterThan(0);
    expect(after.postcards.find((c) => c.recipientId === farmor.id)!.status).toBe("draft");
    expect(orderRows(t).map((o) => o.recipient_id)).toEqual([grandma.id]);
  });

  it("does nothing while everything is paused, and never in the demonstration", async () => {
    const t = makeCtx();
    const paused = household(t, { settings: { automation: { autoSend: true, paused: true } } });
    person(t, paused);
    await autoWeek(t, paused);
    const demo = household(t, { demo: true, settings: { automation: { autoSend: true } } });
    person(t, demo);
    await autoWeek(t, demo);
    await drain(t);
    expect(orderRows(t)).toHaveLength(0);
  });
});

describe("weeks with nothing to send", () => {
  it("an empty week is marked empty and the parent is told once", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    await addPhoto(t, hh, { seed: 500, at: hoursAgo(20), sharing: "private" }); // in the archive, but not for sharing

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    await runWeekly(t.ctx, hh, { at: WEEK_AT });
    await runWeekly(t.ctx, hh, { at: WEEK_AT });

    expect(edition.status).toBe("empty");
    expect(edition.postcards).toEqual([]);
    expect(editionCount(t)).toBe(1);
    const notices = listNotices(t.ctx, hh);
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toMatch(/No postcard this week/);
    expect(orderRows(t)).toHaveLength(0);
  });

  it("with nobody to send to, says so instead of failing", async () => {
    const t = makeCtx();
    const hh = household(t);
    await addPhoto(t, hh, { seed: 501, at: hoursAgo(20) });
    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(edition.status).toBe("empty");
    expect(listNotices(t.ctx, hh).map((n) => n.title)).toEqual(["Add someone to send to"]);
  });

  it("recovers when photographs arrive later in the week", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    expect((await runWeekly(t.ctx, hh, { at: WEEK_AT })).status).toBe("empty");
    await addPhoto(t, hh, { seed: 502, at: hoursAgo(3) });
    const again = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(again.status).toBe("ready");
    expect(again.postcards).toHaveLength(1);
    expect(editionCount(t)).toBe(1);
  });
});

describe("when the run cannot finish", () => {
  it("waits for photographs that are still being prepared instead of going ahead without them", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    await addPhoto(t, hh, { seed: 600, at: hoursAgo(20) });
    const pending = await addPhoto(t, hh, { seed: 601, at: hoursAgo(10), favorite: true, unprocessed: true });

    await expect(runWeekly(t.ctx, hh, { at: WEEK_AT })).rejects.toThrow(/still being prepared/);
    expect(cardCount(t)).toBe(0);

    // as a job, that is a retry, not a failure
    requestRun(t.ctx, hh, { at: WEEK_AT, reason: "test" });
    await drain(t);
    const job = t.ctx.db.prepare("SELECT status, attempts, last_error FROM jobs WHERE type = 'weekly.run'").get() as { status: string; attempts: number; last_error: string };
    expect(job).toMatchObject({ status: "queued", attempts: 1 });
    expect(job.last_error).toMatch(/still being prepared/);

    await processMedia(t.ctx, pending);
    makeJobsDue(t);
    await drain(t);
    const edition = listEditions(t.ctx, hh)[0];
    expect(edition.status).toBe("ready");
    expect(edition.error).toBeNull();
    expect(edition.postcards[0].design.photos.map((p) => p.mediaId)).toContain(pending);
  });

  it("records why it stopped, sends nothing, and clears the error once a later run succeeds", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    await addPhoto(t, hh, { seed: 610, at: hoursAgo(20) });
    providerOverrides.vision = {
      id: "broken",
      model: "broken-1",
      external: true,
      cacheKey: "broken:v1",
      analyze: async () => {
        throw new Error("the vision provider is down");
      },
    };

    await expect(runWeekly(t.ctx, hh, { at: WEEK_AT })).rejects.toThrow(/vision provider is down/);
    const failed = listEditions(t.ctx, hh)[0];
    expect(failed.status).toBe("failed");
    expect(failed.error).toMatch(/vision provider is down/);
    expect(failed.postcards).toEqual([]);
    expect(orderRows(t)).toHaveLength(0);

    providerOverrides.vision = undefined;
    const recovered = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(recovered.id).toBe(failed.id);
    expect(recovered.status).toBe("ready");
    expect(recovered.error).toBeNull();
  });
});

describe("the notification when a week is ready", () => {
  it("is sent once per edition, to the configured webhook, signed, and without photographs or addresses", async () => {
    const t = makeCtx();
    const hh = household(t);
    updateSettings(t.ctx, hh, { notifications: { webhookUrl: "https://assistant.example/hooks/afterglow" } });
    person(t, hh);
    const bodies: string[] = [];
    t.respond("assistant.example", (call) => {
      bodies.push(String(call.body));
      return new Response("ok");
    });

    const edition = await preparedWeek(t, hh);
    await runWeekly(t.ctx, hh, { at: WEEK_AT });

    expect(bodies).toHaveLength(1);
    const payload = JSON.parse(bodies[0]);
    expect(payload).toMatchObject({ event: "edition.ready", data: { editionId: edition.id, weekKey: weekKeyOf(DateTime.fromISO(WEEK_AT).setZone(ZONE)), postcards: 1 } });
    expect(payload.url).toBe("http://localhost:5173/review");
    expect(t.calls[0].headers.get("x-afterglow-signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(bodies[0]).not.toMatch(/Seagrape|Sarasota|34236|Carol Bennett/);
    expect(bodies[0]).not.toMatch(/med_[0-9a-z]+/);
  });

  it("a webhook that is down does not fail the week", async () => {
    const t = makeCtx();
    const hh = household(t);
    updateSettings(t.ctx, hh, { notifications: { slackWebhookUrl: "https://hooks.slack.com/services/T0/B0/x" } });
    person(t, hh);
    t.respond("hooks.slack.com", () => new Response("no", { status: 500 }));
    const edition = await preparedWeek(t, hh);
    expect(edition.status).toBe("ready");
    expect(listNotices(t.ctx, hh)).toHaveLength(1);
  });
});
