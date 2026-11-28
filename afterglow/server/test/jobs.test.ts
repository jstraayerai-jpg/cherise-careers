/**
 * The durable queue and the clock. This is what lets Afterglow run unattended: work
 * survives a crash, retries sensibly, never runs twice, and a missed Sunday is caught up.
 */
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { backoffMs, enqueue, listJobs, PermanentError, recoverInterrupted, registerHandler, retryJob, startWorker } from "../src/jobs/queue.ts";
import { describeSchedule, tick } from "../src/jobs/scheduler.ts";
import { listNotices } from "../src/notify.ts";
import { lastSlot, nextSlot } from "../src/pipeline.ts";
import { listEditions } from "../src/postcards/repo.ts";
import { DEFAULT_SETTINGS, getSettings, updateSettings } from "../src/settings.ts";
import { addPhoto, drain, household, makeCtx, makeJobsDue, person, type T } from "./helpers.ts";

const ZONE = "Europe/Lisbon";
const utc = (iso: string) => DateTime.fromISO(iso, { zone: "utc" });
const lisbon = (iso: string) => DateTime.fromISO(iso, { zone: ZONE });
const jobRow = (t: T, id: string) => t.ctx.db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as Record<string, any>;
const weeklyJobs = (t: T) => t.ctx.db.prepare("SELECT * FROM jobs WHERE type = 'weekly.run' ORDER BY created_at").all() as Record<string, any>[];

let n = 0;
/** A fresh job type whose behaviour the test controls. */
function jobType(behaviour: (call: number, payload: Record<string, unknown>) => void | Promise<void>) {
  const type = `test.job.${++n}`;
  const calls: Record<string, unknown>[] = [];
  registerHandler<Record<string, unknown>>(type, async (_ctx, job) => {
    calls.push(job.payload);
    job.log(`attempt ${job.attempt}`);
    await behaviour(calls.length, job.payload);
  });
  return { type, calls };
}

describe("retrying", () => {
  it("retries a failing job with growing waits and then succeeds", async () => {
    const t = makeCtx();
    const hh = household(t);
    const flaky = jobType((call) => {
      if (call < 3) throw new Error(`boom ${call}`);
    });
    const { id } = enqueue(t.ctx, { householdId: hh, type: flaky.type, label: "Flaky work" });

    await drain(t);
    let row = jobRow(t, id);
    expect(row).toMatchObject({ status: "queued", attempts: 1, last_error: "boom 1" });
    const firstWait = Date.parse(row.run_at) - Date.now();
    expect(firstWait).toBeGreaterThan(20_000);
    expect(firstWait).toBeLessThan(40_000);
    expect(await drain(t)).toBe(0); // not due yet: it really waits

    makeJobsDue(t);
    await drain(t);
    row = jobRow(t, id);
    expect(row).toMatchObject({ status: "queued", attempts: 2, last_error: "boom 2" });
    expect(Date.parse(row.run_at) - Date.now()).toBeGreaterThan(firstWait * 2);

    makeJobsDue(t);
    await drain(t);
    row = jobRow(t, id);
    expect(row).toMatchObject({ status: "succeeded", attempts: 3, last_error: null });
    expect(row.finished_at).toBeTruthy();
    expect(flaky.calls).toHaveLength(3);
    expect(listNotices(t.ctx, hh)).toEqual([]); // a recovered hiccup is not the parent's problem
  });

  it("waits longer each time, but never more than an hour", () => {
    const waits = [1, 2, 3, 4, 5, 6, 12].map(backoffMs);
    for (let i = 1; i < waits.length; i++) expect(waits[i]).toBeGreaterThanOrEqual(waits[i - 1]);
    expect(waits[0]).toBeGreaterThanOrEqual(10_000);
    expect(Math.max(...waits)).toBe(3_600_000);
  });

  it("gives up after its attempts are spent, and tells the parent in plain words with a way to retry", async () => {
    const t = makeCtx();
    const hh = household(t);
    const hopeless = jobType(() => {
      throw new Error("the disk is full");
    });
    const { id } = enqueue(t.ctx, { householdId: hh, type: hopeless.type, label: "Prepare the week", maxAttempts: 2 });
    await drain(t);
    makeJobsDue(t);
    await drain(t);
    makeJobsDue(t);
    await drain(t);

    expect(jobRow(t, id)).toMatchObject({ status: "failed", attempts: 2, last_error: "the disk is full" });
    expect(hopeless.calls).toHaveLength(2);
    const notices = listNotices(t.ctx, hh);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ level: "error", link: "/automation" });
    expect(notices[0].title).toContain("Prepare the week");
    expect(notices[0].body).toContain("the disk is full");

    const retried = retryJob(t.ctx, hh, id);
    expect(retried).toMatchObject({ status: "queued", attempts: 0 });
  });

  it("fails at once, without retrying, when retrying cannot help", async () => {
    const t = makeCtx();
    const hh = household(t);
    const pointless = jobType(() => {
      throw new PermanentError("this needs a person");
    });
    const { id } = enqueue(t.ctx, { householdId: hh, type: pointless.type, label: "Pointless" });
    await drain(t);
    makeJobsDue(t);
    await drain(t);
    expect(jobRow(t, id)).toMatchObject({ status: "failed", attempts: 1 });
    expect(pointless.calls).toHaveLength(1);
  });

  it("fails a job nobody knows how to run instead of looping on it", async () => {
    const t = makeCtx();
    const hh = household(t);
    const { id } = enqueue(t.ctx, { householdId: hh, type: "no.such.job", label: "Mystery" });
    await drain(t);
    expect(jobRow(t, id).status).toBe("failed");
  });

  it("keeps a readable history of what happened", async () => {
    const t = makeCtx();
    const hh = household(t);
    const flaky = jobType((call) => {
      if (call === 1) throw new Error("first try failed");
    });
    const { id } = enqueue(t.ctx, { householdId: hh, type: flaky.type, label: "Work" });
    await drain(t);
    makeJobsDue(t);
    await drain(t);
    const job = listJobs(t.ctx, hh).find((j) => j.id === id)!;
    const text = job.events.map((e) => `${e.level}:${e.message}`).join("\n");
    expect(text).toMatch(/info:attempt 1/);
    expect(text).toMatch(/warn:first try failed/);
    expect(text).toMatch(/info:attempt 2/);
  });

  it("one household cannot retry another's job", async () => {
    const t = makeCtx();
    const mine = household(t);
    const theirs = household(t, { name: "Theirs" });
    const failing = jobType(() => {
      throw new PermanentError("no");
    });
    const { id } = enqueue(t.ctx, { householdId: theirs, type: failing.type, label: "Theirs" });
    await drain(t);
    expect(() => retryJob(t.ctx, mine, id)).toThrow();
    expect(jobRow(t, id).status).toBe("failed");
    expect(listJobs(t.ctx, mine)).toEqual([]);
  });
});

describe("never running the same thing twice", () => {
  it("a second request with the same key is the same job", async () => {
    const t = makeCtx();
    const hh = household(t);
    const once = jobType(() => {});
    const a = enqueue(t.ctx, { householdId: hh, type: once.type, label: "Once", dedupeKey: "k:1" });
    const b = enqueue(t.ctx, { householdId: hh, type: once.type, label: "Once", dedupeKey: "k:1" });
    const c = enqueue(t.ctx, { householdId: hh, type: once.type, label: "Once", dedupeKey: "k:1", requeue: true }); // still queued: nothing to requeue
    expect(a.created).toBe(true);
    expect(b).toEqual({ id: a.id, created: false });
    expect(c.id).toBe(a.id);
    await drain(t);
    expect(once.calls).toHaveLength(1);

    // once finished, the key still guards it…
    expect(enqueue(t.ctx, { householdId: hh, type: once.type, label: "Once", dedupeKey: "k:1" }).created).toBe(false);
    await drain(t);
    expect(once.calls).toHaveLength(1);
    // …unless the caller explicitly asks for it to run again
    enqueue(t.ctx, { householdId: hh, type: once.type, label: "Once", dedupeKey: "k:1", requeue: true, payload: { again: true } });
    await drain(t);
    expect(once.calls).toEqual([{}, { again: true }]);
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM jobs").get()).toEqual({ n: 1 });
  });

  it("does not start work scheduled for later, and runs due work oldest first", async () => {
    const t = makeCtx();
    const hh = household(t);
    const order: string[] = [];
    const typed = jobType((_c, payload) => void order.push(String(payload.name)));
    const past = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    enqueue(t.ctx, { householdId: hh, type: typed.type, label: "b", payload: { name: "second" }, runAt: past(5) });
    enqueue(t.ctx, { householdId: hh, type: typed.type, label: "a", payload: { name: "first" }, runAt: past(10) });
    enqueue(t.ctx, { householdId: hh, type: typed.type, label: "c", payload: { name: "later" }, runAt: new Date(Date.now() + 3600e3).toISOString() });
    expect(await drain(t)).toBe(2);
    expect(order).toEqual(["first", "second"]);
  });
});

describe("surviving a crash", () => {
  it("puts a job that was mid-run when the process died back on the queue", async () => {
    const t = makeCtx();
    const hh = household(t);
    const work = jobType(() => {});
    const { id } = enqueue(t.ctx, { householdId: hh, type: work.type, label: "Interrupted" });
    // simulate a worker that claimed it and then vanished ten minutes past its lease
    t.ctx.db.prepare("UPDATE jobs SET status = 'running', attempts = 1, started_at = ?, locked_until = ? WHERE id = ?").run(new Date(Date.now() - 20 * 60_000).toISOString(), new Date(Date.now() - 10 * 60_000).toISOString(), id);
    expect(await drain(t)).toBe(0); // a running job is not claimed twice

    expect(recoverInterrupted(t.ctx)).toBe(1);
    await drain(t);
    expect(jobRow(t, id).status).toBe("succeeded");
    expect(work.calls).toHaveLength(1);
  });

  it("leaves alone a job another worker is still legitimately running", () => {
    const t = makeCtx();
    const hh = household(t);
    const { id } = enqueue(t.ctx, { householdId: hh, type: jobType(() => {}).type, label: "Busy" });
    t.ctx.db.prepare("UPDATE jobs SET status = 'running', locked_until = ? WHERE id = ?").run(new Date(Date.now() + 5 * 60_000).toISOString(), id);
    expect(recoverInterrupted(t.ctx)).toBe(0);
    expect(jobRow(t, id).status).toBe("running");
  });

  it("a starting worker adopts orphans from the previous process and can be stopped cleanly", async () => {
    const t = makeCtx();
    const hh = household(t);
    const work = jobType(() => {});
    const orphan = enqueue(t.ctx, { householdId: hh, type: work.type, label: "Orphan" });
    t.ctx.db.prepare("UPDATE jobs SET status = 'running', locked_until = ? WHERE id = ?").run(new Date(Date.now() + 5 * 60_000).toISOString(), orphan.id);
    const fresh = enqueue(t.ctx, { householdId: hh, type: work.type, label: "Fresh" });

    const worker = startWorker(t.ctx, { concurrency: 2, pollMs: 15 });
    for (let i = 0; i < 200 && (jobRow(t, orphan.id).status !== "succeeded" || jobRow(t, fresh.id).status !== "succeeded"); i++) await new Promise((r) => setTimeout(r, 10));
    await worker.stop();

    expect(jobRow(t, orphan.id).status).toBe("succeeded");
    expect(jobRow(t, fresh.id).status).toBe("succeeded");
    expect(work.calls).toHaveLength(2); // each exactly once, even with two workers
  });
});

describe("the weekly moment, in the household's own time", () => {
  const settings = { ...DEFAULT_SETTINGS, household: { name: "x", timezone: ZONE }, schedule: { weekday: 7, hour: 8, minute: 0 } };
  const iso = (dt: DateTime) => dt.toUTC().toISO();

  it("is Sunday 08:00 Lisbon time in winter (08:00 UTC)", () => {
    const at = lisbon("2026-11-25T14:00");
    expect(iso(lastSlot(settings, at))).toBe("2026-11-22T08:00:00.000Z");
    expect(iso(nextSlot(settings, at))).toBe("2026-11-29T08:00:00.000Z");
  });

  it("stays at 08:00 on the wall clock when the clocks go forward in March", () => {
    // Lisbon moves to summer time on Sunday 29 March 2026 at 01:00 UTC.
    const before = utc("2026-03-28T12:00:00Z");
    expect(iso(lastSlot(settings, before))).toBe("2026-03-22T08:00:00.000Z");
    expect(iso(nextSlot(settings, before))).toBe("2026-03-29T07:00:00.000Z"); // 08:00 WEST
    expect(iso(lastSlot(settings, utc("2026-03-29T06:59:59Z")))).toBe("2026-03-22T08:00:00.000Z");
    expect(iso(lastSlot(settings, utc("2026-03-29T07:00:00Z")))).toBe("2026-03-29T07:00:00.000Z");
    expect(iso(nextSlot(settings, utc("2026-03-29T07:00:00Z")))).toBe("2026-04-05T07:00:00.000Z");
  });

  it("stays at 08:00 on the wall clock when the clocks go back in October", () => {
    // Back to winter time on Sunday 25 October 2026 at 01:00 UTC.
    const before = utc("2026-10-20T00:00:00Z");
    expect(iso(lastSlot(settings, before))).toBe("2026-10-18T07:00:00.000Z");
    expect(iso(nextSlot(settings, before))).toBe("2026-10-25T08:00:00.000Z");
    expect(iso(nextSlot(settings, utc("2026-10-25T09:00:00Z")))).toBe("2026-11-01T08:00:00.000Z");
  });

  it("on Monday just after midnight, the last slot is yesterday — not six days from now", () => {
    expect(iso(lastSlot(settings, lisbon("2026-11-23T00:30")))).toBe("2026-11-22T08:00:00.000Z");
    expect(iso(nextSlot(settings, lisbon("2026-11-23T00:30")))).toBe("2026-11-29T08:00:00.000Z");
  });

  it("honours another weekday, time and time zone", () => {
    const friday = { ...settings, household: { name: "x", timezone: "America/New_York" }, schedule: { weekday: 5, hour: 18, minute: 30 } };
    // Wednesday 25 Nov 2026 in New York (UTC-5): last slot Friday 20 Nov 18:30 EST = 23:30 UTC
    expect(iso(lastSlot(friday, utc("2026-11-25T15:00:00Z")))).toBe("2026-11-20T23:30:00.000Z");
    expect(iso(nextSlot(friday, utc("2026-11-25T15:00:00Z")))).toBe("2026-11-27T23:30:00.000Z");
  });

  it("the last slot is never in the future and the next one is always exactly one week of wall-clock time later", () => {
    for (let h = 0; h < 24 * 21; h += 5) {
      const at = utc("2026-03-15T00:00:00Z").plus({ hours: h });
      const last = lastSlot(settings, at);
      const next = nextSlot(settings, at);
      expect(last.toMillis()).toBeLessThanOrEqual(at.toMillis());
      expect(next.toMillis()).toBeGreaterThan(at.toMillis());
      expect(last.setZone(ZONE).toFormat("c HH:mm")).toBe("7 08:00");
      expect(next.setZone(ZONE).toFormat("c HH:mm")).toBe("7 08:00");
    }
  });
});

describe("the scheduler tick", () => {
  it("queues exactly one run for the week, however often it ticks", () => {
    const t = makeCtx();
    const hh = household(t);
    expect(tick(t.ctx, lisbon("2026-11-22T08:01")).runs).toBe(1);
    expect(tick(t.ctx, lisbon("2026-11-22T08:02")).runs).toBe(0);
    expect(tick(t.ctx, lisbon("2026-11-22T19:00")).runs).toBe(0);
    const jobs = weeklyJobs(t);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].household_id).toBe(hh);
    expect(JSON.parse(jobs[0].payload_json).at).toBe("2026-11-22T08:00:00.000Z");
  });

  it("the queued run prepares the week ending at the scheduled moment, then is not queued again", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    await addPhoto(t, hh, { seed: 1, at: lisbon("2026-11-20T10:00").toJSDate() });
    await addPhoto(t, hh, { seed: 2, at: lisbon("2026-11-22T12:00").toJSDate(), favorite: true }); // taken after the slot: next week's

    tick(t.ctx, lisbon("2026-11-22T08:01"));
    makeJobsDue(t);
    await drain(t);

    const editions = listEditions(t.ctx, hh);
    expect(editions).toHaveLength(1);
    expect(editions[0]).toMatchObject({ weekKey: "2026-W47", status: "ready", periodEnd: "2026-11-22T08:00:00.000Z" });
    expect(editions[0].postcards[0].design.photos).toHaveLength(1);
    expect(tick(t.ctx, lisbon("2026-11-23T09:00")).runs).toBe(0);
    expect(weeklyJobs(t)).toHaveLength(1);
  });

  it("catches up after the server was off on Sunday morning", () => {
    const t = makeCtx();
    household(t);
    expect(tick(t.ctx, lisbon("2026-11-25T14:00")).runs).toBe(1); // back on Wednesday
    const [job] = weeklyJobs(t);
    expect(JSON.parse(job.payload_json).at).toBe("2026-11-22T08:00:00.000Z"); // last Sunday's week, not "now"
    expect(job.label).toMatch(/catching up/);
  });

  it("after a long outage runs the most recent week once — it does not replay every missed Sunday", () => {
    const t = makeCtx();
    household(t);
    tick(t.ctx, lisbon("2026-11-01T08:01"));
    expect(weeklyJobs(t)).toHaveLength(1);
    // three weeks of darkness, then:
    tick(t.ctx, lisbon("2026-11-24T10:00"));
    tick(t.ctx, lisbon("2026-11-24T10:01"));
    const jobs = weeklyJobs(t);
    expect(jobs).toHaveLength(2);
    expect(JSON.parse(jobs[1].payload_json).at).toBe("2026-11-22T08:00:00.000Z");
  });

  it("does nothing while everything is paused, and resumes afterwards", () => {
    const t = makeCtx();
    const hh = household(t);
    updateSettings(t.ctx, hh, { automation: { paused: true } });
    expect(tick(t.ctx, lisbon("2026-11-22T08:01")).runs).toBe(0);
    expect(weeklyJobs(t)).toHaveLength(0);
    updateSettings(t.ctx, hh, { automation: { paused: false } });
    expect(tick(t.ctx, lisbon("2026-11-22T10:00")).runs).toBe(1);
  });

  it("never schedules the demonstration household", () => {
    const t = makeCtx();
    household(t, { demo: true });
    const real = household(t, { name: "Real" });
    expect(tick(t.ctx, lisbon("2026-11-22T08:01")).runs).toBe(1);
    expect(weeklyJobs(t).map((j) => j.household_id)).toEqual([real]);
  });

  it("runs each household at its own local time", () => {
    const t = makeCtx();
    const lisbonFamily = household(t, { name: "Lisbon" });
    const newYork = household(t, { name: "New York", settings: { household: { timezone: "America/New_York" } } });
    // Sunday 09:00 in Lisbon is 04:00 in New York: only Lisbon is due.
    tick(t.ctx, utc("2026-11-22T09:00:00Z"));
    expect(weeklyJobs(t).map((j) => j.household_id)).toEqual([lisbonFamily]);
    // 13:05 UTC is 08:05 in New York.
    tick(t.ctx, utc("2026-11-22T13:05:00Z"));
    expect(weeklyJobs(t).map((j) => j.household_id)).toEqual([lisbonFamily, newYork]);
    expect(JSON.parse(weeklyJobs(t)[1].payload_json).at).toBe("2026-11-22T13:00:00.000Z");
  });

  it("gives a photograph stranded in 'processing' another go, but leaves fresh uploads to the worker", async () => {
    const t = makeCtx();
    const hh = household(t);
    const stranded = await addPhoto(t, hh, { seed: 3, unprocessed: true });
    const fresh = await addPhoto(t, hh, { seed: 4, unprocessed: true });
    t.ctx.db.prepare("UPDATE media SET imported_at = ? WHERE id = ?").run(new Date(Date.now() - 30 * 60_000).toISOString(), stranded);

    tick(t.ctx);
    const queued = (t.ctx.db.prepare("SELECT payload_json FROM jobs WHERE type = 'media.process'").all() as { payload_json: string }[]).map((j) => JSON.parse(j.payload_json).mediaId);
    expect(queued).toEqual([stranded]);
    makeJobsDue(t);
    await drain(t);
    expect(t.ctx.db.prepare("SELECT status FROM media WHERE id = ?").get(stranded)).toEqual({ status: "ready" });
    expect(t.ctx.db.prepare("SELECT status FROM media WHERE id = ?").get(fresh)).toEqual({ status: "processing" });
  });

  it("tells the parent when the next run is, and whether it is paused", () => {
    const t = makeCtx();
    const hh = household(t);
    updateSettings(t.ctx, hh, { schedule: { weekday: 6, hour: 7, minute: 30 } });
    const s = describeSchedule(t.ctx, hh, lisbon("2026-11-25T12:00"));
    expect(s).toMatchObject({ timezone: ZONE, weekday: 6, hour: 7, minute: 30, paused: false, nextRunAt: "2026-11-28T07:30:00.000Z" });
    expect(s.nextLabel).toMatch(/Saturday 28 November, 07:30/);
    updateSettings(t.ctx, hh, { automation: { paused: true } });
    expect(describeSchedule(t.ctx, hh).paused).toBe(true);
    expect(getSettings(t.ctx, hh).schedule).toEqual({ weekday: 6, hour: 7, minute: 30 });
  });
});
