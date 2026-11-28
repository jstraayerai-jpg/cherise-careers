/**
 * The clock. Once a minute it asks, for every household: has the weekly moment passed
 * without a run? If the server was off on Sunday morning, the run happens when it comes
 * back — late is fine, twice is impossible (the job is keyed by week).
 */
import { DateTime } from "luxon";
import type { Ctx } from "../context.ts";
import { enqueuePolls } from "../fulfillment/orders.ts";
import { lastSlot, nextSlot, requestRun, weekKeyOf } from "../pipeline.ts";
import { getSettings } from "../settings.ts";
import { errorMessage } from "../util.ts";
import { enqueue, recoverInterrupted } from "./queue.ts";

const CATCH_UP_DAYS = 6;

export function tick(ctx: Ctx, at: DateTime = DateTime.now()): { runs: number } {
  let runs = 0;
  const households = ctx.db.prepare("SELECT id FROM households WHERE is_demo = 0").all() as { id: string }[];
  for (const { id } of households) {
    try {
      const settings = getSettings(ctx, id);
      if (settings.automation.paused) continue;
      const slot = lastSlot(settings, at);
      if (at.diff(slot, "days").days > CATCH_UP_DAYS) continue;
      const weekKey = weekKeyOf(slot);
      const done = ctx.db.prepare("SELECT 1 FROM editions WHERE household_id = ? AND week_key = ?").get(id, weekKey);
      const queued = ctx.db.prepare("SELECT 1 FROM jobs WHERE dedupe_key = ?").get(`weekly:${id}:${weekKey}`);
      if (done || queued) continue;
      requestRun(ctx, id, { at: slot.toUTC().toISO()!, reason: at.diff(slot, "minutes").minutes > 5 ? "catching up" : "scheduled" });
      runs++;
    } catch (err) {
      ctx.log.error(`scheduler: household ${id}: ${errorMessage(err)}`);
    }
  }
  // Photographs stranded in "processing" by a crash get another go.
  const stuck = ctx.db
    .prepare("SELECT id, household_id FROM media WHERE status = 'processing' AND deleted_at IS NULL AND imported_at < ?")
    .all(at.minus({ minutes: 10 }).toUTC().toISO()) as { id: string; household_id: string }[];
  for (const m of stuck) enqueue(ctx, { householdId: m.household_id, type: "media.process", label: "Prepare photograph", payload: { mediaId: m.id }, dedupeKey: `media.process:${m.id}`, requeue: true });
  recoverInterrupted(ctx);
  // Housekeeping: finished routine jobs are not history anyone needs.
  ctx.db.prepare("DELETE FROM jobs WHERE status = 'succeeded' AND finished_at < ? AND type IN ('order.poll', 'media.process')").run(at.minus({ days: 2 }).toUTC().toISO());
  ctx.db.prepare("DELETE FROM jobs WHERE status IN ('succeeded', 'cancelled') AND finished_at < ?").run(at.minus({ days: 90 }).toUTC().toISO());
  ctx.db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(at.toUTC().toISO());
  // Real providers are asked four times a day; the simulator advances every tick.
  enqueuePolls(ctx, `${at.toUTC().toFormat("yyyy-MM-dd")}-${Math.floor(at.toUTC().hour / 6)}`);
  return { runs };
}

export function describeSchedule(ctx: Ctx, householdId: string, at: DateTime = DateTime.now()) {
  const settings = getSettings(ctx, householdId);
  const next = nextSlot(settings, at);
  const last = lastSlot(settings, at);
  return {
    timezone: settings.household.timezone,
    weekday: settings.schedule.weekday,
    hour: settings.schedule.hour,
    minute: settings.schedule.minute,
    paused: settings.automation.paused,
    nextRunAt: next.toUTC().toISO()!,
    lastSlotAt: last.toUTC().toISO()!,
    nextLabel: next.toFormat("cccc d LLLL, HH:mm"),
  };
}

export function startScheduler(ctx: Ctx, intervalMs = 60_000): { stop(): void } {
  const run = () => {
    try {
      tick(ctx);
    } catch (err) {
      ctx.log.error(`scheduler tick failed: ${errorMessage(err)}`);
    }
  };
  const first = setTimeout(run, 3_000);
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
