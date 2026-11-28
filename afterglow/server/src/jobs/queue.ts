/**
 * A small durable job queue on SQLite. Jobs survive restarts, retry with backoff, and
 * can be de-duplicated by key so "run the weekly job" is safe to ask for twice.
 */
import type { Job, JobStatus } from "../../../shared/types.ts";
import type { Ctx } from "../context.ts";
import { errorMessage, newId, notFound, now, parseJson, sleep } from "../util.ts";

export interface RunningJob<P = Record<string, unknown>> {
  id: string;
  householdId: string | null;
  type: string;
  payload: P;
  attempt: number;
  log: (message: string, level?: "info" | "warn" | "error") => void;
}

export type JobHandler = (ctx: Ctx, job: RunningJob<never>) => Promise<void>;

/** Thrown when retrying cannot help (bad input, a human decision is needed). */
export class PermanentError extends Error {}

const handlers = new Map<string, JobHandler>();
const failureHooks: ((ctx: Ctx, job: { id: string; householdId: string | null; type: string; label: string; error: string }) => void)[] = [];

export function registerHandler<P>(type: string, handler: (ctx: Ctx, job: RunningJob<P>) => Promise<void>): void {
  handlers.set(type, handler as unknown as JobHandler);
}

export function onJobFailed(hook: (typeof failureHooks)[number]): void {
  failureHooks.push(hook);
}

export interface EnqueueInput {
  householdId: string | null;
  type: string;
  label: string;
  payload?: Record<string, unknown>;
  dedupeKey?: string;
  /** If a finished job already holds the dedupe key, run it again instead of ignoring the request. */
  requeue?: boolean;
  runAt?: string;
  maxAttempts?: number;
}

export function enqueue(ctx: Ctx, input: EnqueueInput): { id: string; created: boolean } {
  const id = newId("job");
  const runAt = input.runAt ?? now();
  if (input.dedupeKey) {
    const existing = ctx.db.prepare("SELECT id, status FROM jobs WHERE dedupe_key = ?").get(input.dedupeKey) as { id: string; status: JobStatus } | undefined;
    if (existing) {
      if (input.requeue && existing.status !== "queued" && existing.status !== "running") {
        ctx.db
          .prepare("UPDATE jobs SET status = 'queued', attempts = 0, run_at = ?, last_error = NULL, payload_json = ?, started_at = NULL, finished_at = NULL, locked_until = NULL WHERE id = ?")
          .run(runAt, JSON.stringify(input.payload ?? {}), existing.id);
        appendEvent(ctx, existing.id, "Queued again", "info");
        return { id: existing.id, created: true };
      }
      return { id: existing.id, created: false };
    }
  }
  ctx.db
    .prepare("INSERT INTO jobs (id, household_id, type, label, payload_json, status, dedupe_key, max_attempts, run_at, created_at) VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?)")
    .run(id, input.householdId, input.type, input.label, JSON.stringify(input.payload ?? {}), input.dedupeKey ?? null, input.maxAttempts ?? 4, runAt, now());
  return { id, created: true };
}

function appendEvent(ctx: Ctx, jobId: string, message: string, level: "info" | "warn" | "error"): void {
  const row = ctx.db.prepare("SELECT events_json FROM jobs WHERE id = ?").get(jobId) as { events_json: string } | undefined;
  if (!row) return;
  const events = parseJson<Job["events"]>(row.events_json, []);
  events.push({ at: now(), level, message: message.slice(0, 400) });
  ctx.db.prepare("UPDATE jobs SET events_json = ? WHERE id = ?").run(JSON.stringify(events.slice(-40)), jobId);
}

interface JobRow {
  id: string;
  household_id: string | null;
  type: string;
  label: string;
  payload_json: string;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  run_at: string;
  last_error: string | null;
  events_json: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

const LEASE_MS = 10 * 60_000;

function claim(ctx: Ctx): JobRow | null {
  const t = now();
  return ctx.db.transaction(() => {
    const row = ctx.db.prepare("SELECT * FROM jobs WHERE status = 'queued' AND run_at <= ? ORDER BY run_at ASC, created_at ASC LIMIT 1").get(t) as JobRow | undefined;
    if (!row) return null;
    ctx.db
      .prepare("UPDATE jobs SET status = 'running', attempts = attempts + 1, started_at = ?, locked_until = ? WHERE id = ? AND status = 'queued'")
      .run(t, new Date(Date.now() + LEASE_MS).toISOString(), row.id);
    return { ...row, attempts: row.attempts + 1 };
  })();
}

export function backoffMs(attempt: number): number {
  return Math.min(3600_000, 30_000 * 4 ** (attempt - 1));
}

async function execute(ctx: Ctx, row: JobRow): Promise<void> {
  const handler = handlers.get(row.type);
  const log: RunningJob["log"] = (message, level = "info") => appendEvent(ctx, row.id, message, level);
  try {
    if (!handler) throw new PermanentError(`No handler for job type ${row.type}`);
    await handler(ctx, { id: row.id, householdId: row.household_id, type: row.type, payload: parseJson(row.payload_json, {}) as never, attempt: row.attempts, log });
    ctx.db.prepare("UPDATE jobs SET status = 'succeeded', finished_at = ?, locked_until = NULL, last_error = NULL WHERE id = ?").run(now(), row.id);
  } catch (err) {
    const message = errorMessage(err);
    const final = err instanceof PermanentError || row.attempts >= row.max_attempts;
    if (final) {
      log(message, "error");
      ctx.db.prepare("UPDATE jobs SET status = 'failed', finished_at = ?, locked_until = NULL, last_error = ? WHERE id = ?").run(now(), message.slice(0, 500), row.id);
      ctx.log.error(`job ${row.type} failed: ${message}`);
      for (const hook of failureHooks) {
        try {
          hook(ctx, { id: row.id, householdId: row.household_id, type: row.type, label: row.label, error: message });
        } catch {
          /* a failing hook must not take the worker down */
        }
      }
    } else {
      const wait = backoffMs(row.attempts);
      log(`${message} — will try again in ${Math.round(wait / 1000)}s`, "warn");
      ctx.db
        .prepare("UPDATE jobs SET status = 'queued', run_at = ?, locked_until = NULL, last_error = ? WHERE id = ?")
        .run(new Date(Date.now() + wait).toISOString(), message.slice(0, 500), row.id);
    }
  }
}

/** Jobs left "running" by a crash or a deploy go back on the queue. */
export function recoverInterrupted(ctx: Ctx): number {
  const res = ctx.db.prepare("UPDATE jobs SET status = 'queued', locked_until = NULL, run_at = ? WHERE status = 'running' AND (locked_until IS NULL OR locked_until < ?)").run(now(), now());
  return res.changes;
}

/** Run everything that is due right now, then return. Used by tests and by "run now". */
export async function drain(ctx: Ctx, limit = 200): Promise<number> {
  let n = 0;
  for (; n < limit; n++) {
    const row = claim(ctx);
    if (!row) break;
    await execute(ctx, row);
  }
  return n;
}

export interface Worker {
  stop(): Promise<void>;
  wake(): void;
}

export function startWorker(ctx: Ctx, opts: { concurrency?: number; pollMs?: number } = {}): Worker {
  const concurrency = opts.concurrency ?? 2;
  const pollMs = opts.pollMs ?? 1500;
  let stopped = false;
  let wakeUp: (() => void) | null = null;
  // On start every running job is an orphan from a previous process.
  ctx.db.prepare("UPDATE jobs SET status = 'queued', locked_until = NULL WHERE status = 'running'").run();

  const loop = async () => {
    while (!stopped) {
      let row: JobRow | null = null;
      try {
        row = claim(ctx);
      } catch (err) {
        ctx.log.error(`queue claim failed: ${errorMessage(err)}`);
      }
      if (row) {
        await execute(ctx, row);
        continue;
      }
      await Promise.race([sleep(pollMs), new Promise<void>((r) => (wakeUp = r))]);
    }
  };
  const loops = Array.from({ length: concurrency }, loop);
  return {
    wake: () => wakeUp?.(),
    stop: async () => {
      stopped = true;
      wakeUp?.();
      await Promise.all(loops);
    },
  };
}

const toJob = (r: JobRow): Job => ({
  id: r.id,
  type: r.type,
  label: r.label,
  status: r.status,
  attempts: r.attempts,
  maxAttempts: r.max_attempts,
  runAt: r.run_at,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  lastError: r.last_error,
  createdAt: r.created_at,
  events: parseJson<Job["events"]>(r.events_json, []),
});

export function listJobs(ctx: Ctx, householdId: string, opts: { limit?: number; types?: string[]; quiet?: boolean } = {}): Job[] {
  // "quiet" leaves out routine jobs that finished without incident, so what remains is worth reading.
  const types = (opts.types?.length ? `AND type IN (${opts.types.map(() => "?").join(",")})` : "") + (opts.quiet ? " AND NOT (status = 'succeeded' AND type IN ('order.poll', 'media.process'))" : "");
  const rows = ctx.db
    .prepare(`SELECT * FROM jobs WHERE household_id = ? ${types} ORDER BY CASE status WHEN 'failed' THEN 0 WHEN 'running' THEN 1 WHEN 'queued' THEN 2 ELSE 3 END, created_at DESC LIMIT ?`)
    .all(householdId, ...(opts.types ?? []), opts.limit ?? 40) as JobRow[];
  return rows.map(toJob);
}

export function retryJob(ctx: Ctx, householdId: string, id: string): Job {
  const row = ctx.db.prepare("SELECT * FROM jobs WHERE id = ? AND household_id = ?").get(id, householdId) as JobRow | undefined;
  if (!row) throw notFound("That job no longer exists.");
  if (row.status === "failed" || row.status === "cancelled") {
    ctx.db.prepare("UPDATE jobs SET status = 'queued', attempts = 0, run_at = ?, last_error = NULL, finished_at = NULL WHERE id = ?").run(now(), id);
    appendEvent(ctx, id, "Retried by you", "info");
  }
  return toJob(ctx.db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow);
}

export function pendingCount(ctx: Ctx, householdId: string, type?: string): number {
  const extra = type ? "AND type = ?" : "";
  return (ctx.db.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE household_id = ? AND status IN ('queued','running') ${extra}`).get(...(type ? [householdId, type] : [householdId])) as { n: number }).n;
}
