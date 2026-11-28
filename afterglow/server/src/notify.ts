/**
 * Telling the parent something happened: always in the app, and optionally to Slack,
 * an ntfy topic (phone push) or a signed webhook for a personal assistant.
 * Outbound messages carry no photographs and no addresses — only a title and a link.
 */
import type { Notice } from "../../shared/types.ts";
import type { Ctx } from "./context.ts";
import { getSettings, isDemoHousehold } from "./settings.ts";
import { errorMessage, hmac, newId, now } from "./util.ts";

export interface NoticeInput {
  level: Notice["level"];
  title: string;
  body: string;
  link?: string | null;
  /** One notice per key, however many times the job runs. */
  dedupeKey?: string;
  /** Event name for webhook consumers, e.g. "edition.ready". */
  event?: string;
  data?: Record<string, unknown>;
  silent?: boolean;
}

export async function notify(ctx: Ctx, householdId: string, n: NoticeInput): Promise<void> {
  const res = ctx.db
    .prepare("INSERT OR IGNORE INTO notices (id, household_id, level, title, body, link, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(newId("ntc"), householdId, n.level, n.title, n.body, n.link ?? null, n.dedupeKey ?? null, now());
  if (res.changes === 0 || n.silent || isDemoHousehold(ctx, householdId)) return;

  const { notifications } = getSettings(ctx, householdId);
  const url = n.link ? `${ctx.config.baseUrl}${n.link}` : ctx.config.baseUrl;
  const sends: Promise<unknown>[] = [];
  const post = (target: string, init: RequestInit) =>
    ctx.fetch(target, { ...init, signal: AbortSignal.timeout(8000) }).then((r) => {
      if (!r.ok) throw new Error(`${new URL(target).host} answered ${r.status}`);
    });

  if (notifications.slackWebhookUrl) {
    sends.push(post(notifications.slackWebhookUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `*${n.title}*\n${n.body}\n<${url}|Open Afterglow>` }) }));
  }
  if (notifications.ntfyTopicUrl) {
    sends.push(post(notifications.ntfyTopicUrl, { method: "POST", headers: { Title: asciiHeader(n.title), Click: url, Tags: n.level === "error" ? "warning" : "sunrise" }, body: n.body }));
  }
  if (notifications.webhookUrl) {
    const body = JSON.stringify({ event: n.event ?? "notice", level: n.level, title: n.title, body: n.body, url, data: n.data ?? {}, at: now() });
    // Signed with the household id as key material so a receiver can verify the sender; see docs/API.md.
    sends.push(post(notifications.webhookUrl, { method: "POST", headers: { "content-type": "application/json", "x-afterglow-signature": hmac(webhookSecret(ctx, householdId), body) }, body }));
  }
  for (const r of await Promise.allSettled(sends)) {
    if (r.status === "rejected") ctx.log.warn(`notification not delivered: ${errorMessage(r.reason)}`);
  }
}

const asciiHeader = (s: string) => s.replace(/[^\x20-\x7e]/g, "").slice(0, 120) || "Afterglow";

export function webhookSecret(ctx: Ctx, householdId: string): string {
  const row = ctx.db.prepare("SELECT created_at FROM households WHERE id = ?").get(householdId) as { created_at: string };
  return hmac(`${householdId}:${row.created_at}`, "afterglow-webhook");
}

export function listNotices(ctx: Ctx, householdId: string, limit = 30): Notice[] {
  return ctx.db
    .prepare("SELECT id, level, title, body, link, read_at AS readAt, created_at AS createdAt FROM notices WHERE household_id = ? ORDER BY created_at DESC LIMIT ?")
    .all(householdId, limit) as Notice[];
}

export function markNoticesRead(ctx: Ctx, householdId: string, ids?: string[]): void {
  if (ids?.length) {
    ctx.db.prepare(`UPDATE notices SET read_at = ? WHERE household_id = ? AND read_at IS NULL AND id IN (${ids.map(() => "?").join(",")})`).run(now(), householdId, ...ids);
  } else {
    ctx.db.prepare("UPDATE notices SET read_at = ? WHERE household_id = ? AND read_at IS NULL").run(now(), householdId);
  }
}
