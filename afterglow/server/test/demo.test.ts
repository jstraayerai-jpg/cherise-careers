/**
 * The demonstration household, end to end: the real pipeline run over nine synthetic
 * weeks. One seeding (it is the slowest thing in the suite), many assertions.
 */
import { expect, it } from "vitest";
import { ensureDemo } from "../src/demo/seed.ts";
import { tick } from "../src/jobs/scheduler.ts";
import { listMedia } from "../src/media/repo.ts";
import { listEditions } from "../src/postcards/repo.ts";
import { listRecipients } from "../src/recipients.ts";
import { getSettings } from "../src/settings.ts";
import { getTemplate } from "../../shared/postcard/templates.ts";
import { household, http, makeCtx, sessionCookie } from "./helpers.ts";

it("seeds a complete, clearly synthetic household without touching an AI, a printer or the network", { timeout: 90_000 }, async () => {
  // Keys are present on this instance on purpose: the demonstration must ignore them.
  const t = makeCtx({ anthropicApiKey: "sk-ant-api03-not-a-real-key", lobApiKey: "test_0000000000000000000000000000fake" });
  const real = household(t, { name: "A real family" });

  const demo = await ensureDemo(t.ctx);
  expect(await ensureDemo(t.ctx)).toBe(demo); // opening it again does not seed again

  // ── it is its own household, flagged as a demonstration ──
  expect(demo).not.toBe(real);
  expect(t.ctx.db.prepare("SELECT is_demo FROM households WHERE id = ?").get(demo)).toEqual({ is_demo: 1 });
  expect(listMedia(t.ctx, real, { includeDuplicates: true }).total).toBe(0);

  // ── nothing left the process ──
  expect(t.calls).toEqual([]);

  // ── memories: a few dozen, with every privacy state represented ──
  const media = listMedia(t.ctx, demo, { includeDuplicates: true, limit: 500 }).items;
  expect(media.length).toBeGreaterThanOrEqual(24);
  expect(media.every((m) => m.status === "ready" && m.source === "demo")).toBe(true);
  const held = media.filter((m) => m.sharing === "held");
  const priv = media.filter((m) => m.sharing === "private");
  expect(held.length).toBeGreaterThanOrEqual(1);
  expect(held.every((m) => !!m.heldReason)).toBe(true);
  expect(priv.length).toBeGreaterThanOrEqual(1);
  expect(media.some((m) => m.duplicateOf)).toBe(true); // a burst was set aside
  expect(media.every((m) => m.analysis?.provider === "demo")).toBe(true);

  // ── recipients: invented people in three countries and languages ──
  const recipients = listRecipients(t.ctx, demo);
  expect(new Set(recipients.map((r) => r.address.country))).toEqual(new Set(["US", "DK", "PT"]));
  expect(new Set(recipients.map((r) => r.language))).toEqual(new Set(["en", "da", "pt"]));

  // ── history: eight weeks sent, this week waiting for review ──
  const editions = listEditions(t.ctx, demo);
  expect(editions).toHaveLength(9);
  expect(editions[0].status).toBe("ready");
  expect(editions.slice(1).every((e) => e.status === "sent")).toBe(true);
  expect(new Set(editions.map((e) => e.weekKey)).size).toBe(9);
  expect(editions[0].postcards.length).toBeGreaterThanOrEqual(2);
  expect(editions[0].postcards.every((c) => c.status === "draft")).toBe(true);
  expect(editions[0].curation!.selected.length).toBeGreaterThanOrEqual(1);

  // ── every card obeys the rules the real product obeys ──
  const shareable = new Set(media.filter((m) => m.sharing === "eligible").map((m) => m.id));
  const byRecipient = new Map<string, number>();
  for (const edition of editions) {
    for (const card of edition.postcards) {
      byRecipient.set(card.recipientId, (byRecipient.get(card.recipientId) ?? 0) + 1);
      const needed = getTemplate(card.design.templateId).photos;
      expect(card.design.photos.length).toBeGreaterThanOrEqual(needed);
      for (const p of card.design.photos.slice(0, needed)) expect(shareable.has(p.mediaId), `${edition.weekKey}: a held, private or set-aside photograph is on a card`).toBe(true);
      expect(card.provider).toBe("simulated");
      expect(card.estimate?.mode).toBe("simulated");
      expect(card.design.text.message.trim().length).toBeGreaterThan(20);
      expect(card.design.text.title).toBe("Noah");
      expect(card.messageSource).toBe("demo");
      expect(card.warnings.filter((w) => /too long|needs \d photographs/.test(w))).toEqual([]);
    }
  }
  // weekly recipients have a card every week; the monthly one only every fourth
  const weekly = recipients.filter((r) => r.frequency === "weekly");
  const monthly = recipients.filter((r) => r.frequency === "monthly");
  expect(weekly.length).toBeGreaterThanOrEqual(2);
  for (const r of weekly) expect(byRecipient.get(r.id)).toBe(9);
  for (const r of monthly) expect(byRecipient.get(r.id)).toBe(3);

  // each card speaks its recipient's language
  const danish = recipients.find((r) => r.language === "da")!;
  const danishCard = editions[0].postcards.find((c) => c.recipientId === danish.id)!;
  expect(danishCard.design.text.kicker).toMatch(/^Uge \d+$/);
  expect(danishCard.design.language).toBe("da");

  // a recipient is not sent the same photograph twice across the weeks
  for (const r of weekly) {
    const sent = editions.slice(1).flatMap((e) => e.postcards.filter((c) => c.recipientId === r.id).flatMap((c) => c.design.photos.slice(0, getTemplate(c.design.templateId).photos).map((p) => p.mediaId)));
    expect(new Set(sent).size, `${r.name} was sent a photograph twice`).toBe(sent.length);
  }

  // ── orders: all simulated, all unmistakably so, one per card ──
  const orders = t.ctx.db.prepare("SELECT o.mode, o.status, o.provider, o.provider_order_id, o.idempotency_key FROM orders o WHERE o.household_id = ?").all(demo) as Record<string, string>[];
  const sentCards = editions.slice(1).reduce((n, e) => n + e.postcards.length, 0);
  expect(orders).toHaveLength(sentCards);
  expect(orders.every((o) => o.mode === "simulated" && o.provider === "simulated" && o.provider_order_id.startsWith("SIM-"))).toBe(true);
  expect(new Set(orders.map((o) => o.idempotency_key)).size).toBe(orders.length);
  expect(orders.some((o) => o.status === "delivered")).toBe(true);
  const costs = t.ctx.db.prepare("SELECT COUNT(*) AS n, SUM(simulated) AS simulated FROM cost_events WHERE household_id = ?").get(demo) as { n: number; simulated: number };
  expect(costs.n).toBeGreaterThan(0);
  expect(costs.simulated).toBe(costs.n); // not one cent of it is presented as real

  // ── milestones: at least one confirmed, and an AI "possible first" still only a question ──
  const me = (await http(t)).as(sessionCookie(t, demo));
  const milestones = (await me.get("/api/milestones")).json;
  expect(milestones.milestones.length).toBeGreaterThanOrEqual(1);
  expect(milestones.suggestions.every((s: { question: string }) => s.question.trim().endsWith("?"))).toBe(true);

  // ── the app describes it honestly ──
  const profile = (await me.get("/api/me")).json;
  expect(profile.household.isDemo).toBe(true);
  expect(profile.ai).toMatchObject({ provider: "demo", connected: false });
  expect(profile.fulfillment.demo).toBe(true);
  const overview = (await me.get("/api/overview")).json;
  expect(overview.stage).toBe("Approve");
  expect(overview.counts.realPostcards).toBe(0);
  expect(overview.counts.memories).toBe(media.filter((m) => !m.duplicateOf).length + media.filter((m) => m.duplicateOf).length);
  expect((await me.get("/api/costs")).json).toMatchObject({ demo: true, thisMonth: { print: 0, postage: 0 }, budget: { spentCents: 0 } });

  // ── and it stays out of the real machinery ──
  expect(getSettings(t.ctx, demo).consent.parentalConsentAt).toBeNull();
  const before = t.ctx.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE household_id = ? AND type = 'weekly.run'").get(demo) as { n: number };
  tick(t.ctx);
  expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE household_id = ? AND type = 'weekly.run'").get(demo)).toEqual(before);
  // approving the demonstration's week sends nothing anywhere
  const approved = await me.post(`/api/editions/${editions[0].id}/approve`, {});
  expect(approved.json.problems).toEqual([]);
  expect(t.calls).toEqual([]);
});
