/**
 * An order's life after approval: cancelling, changing your mind, following delivery,
 * and how spend is counted month by month.
 */
import { describe, expect, it } from "vitest";
import { monthSpendCents } from "../src/costs.ts";
import { cancelOrder, enqueuePolls, pollOrder, retryOrder } from "../src/fulfillment/orders.ts";
import { listNotices } from "../src/notify.ts";
import { approveEdition } from "../src/pipeline.ts";
import { getPostcard, listOrders } from "../src/postcards/repo.ts";
import { drain, household, http, makeCtx, makeJobsDue, orderRows, permanent, person, preparedWeek, sessionCookie, useFakePrinter } from "./helpers.ts";

describe("cancelling", () => {
  it("cancels a card that has not been handed over, and nothing is sent afterwards", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    const [order] = orderRows(t);

    await cancelOrder(t.ctx, hh, order.id, "parent");
    await drain(t);

    expect(orderRows(t)[0].status).toBe("cancelled");
    expect(printer.submissions).toHaveLength(0);
  });

  it("asks the printer to cancel a card it has already accepted", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    const [order] = orderRows(t);

    const cancelled = await cancelOrder(t.ctx, hh, order.id, "parent");
    expect(cancelled.status).toBe("cancelled");
    expect(printer.cancelled).toEqual([order.provider_order_id]);
    expect(listOrders(t.ctx, hh)).toHaveLength(1);
  });

  it("refuses once the card is in the post", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    useFakePrinter(t, hh);
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    const [order] = orderRows(t);
    t.ctx.db.prepare("UPDATE orders SET status = 'mailed' WHERE id = ?").run(order.id);

    await expect(cancelOrder(t.ctx, hh, order.id, "parent")).rejects.toThrow(/no longer be cancelled/);
    expect(orderRows(t)[0].status).toBe("mailed");
  });
});

describe("a permanent provider failure through the job queue", () => {
  it("fails once and leaves a recoverable order", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    printer.failures.push(permanent("the artwork was rejected"));
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    makeJobsDue(t);
    await drain(t);

    expect(printer.submissions).toHaveLength(1);
    expect(orderRows(t)[0].status).toBe("failed");
    retryOrder(t.ctx, hh, orderRows(t)[0].id, "parent");
    await drain(t);
    expect(orderRows(t)[0].status).toBe("submitted");
    expect(orderRows(t)).toHaveLength(1);
  });
});

describe("changing your mind after approving", () => {
  it("approve, reopen to fix something, approve again: the card is still sent — exactly once, with the fix", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    const edition = await preparedWeek(t, hh);
    const card = edition.postcards[0];
    const me = (await http(t)).as(sessionCookie(t, hh));

    expect((await me.post(`/api/editions/${edition.id}/approve`, {})).json.approved).toBe(1);
    // …before the printer has it, the parent spots a typo and reopens the card
    expect((await me.post(`/api/postcards/${card.id}/status`, { status: "draft" })).status).toBe(200);
    expect((await me.put(`/api/postcards/${card.id}/design`, { ...card.design, text: { ...card.design.text, message: "Fixed the typo." } })).status).toBe(200);
    const again = await me.post(`/api/editions/${edition.id}/approve`, {});
    expect(again.json).toMatchObject({ approved: 1, problems: [] });
    await drain(t);

    // An approved card with nothing on its way would be a silent failure.
    expect(printer.submissions).toHaveLength(1);
    const live = orderRows(t).filter((o) => o.status !== "cancelled");
    expect(live).toHaveLength(1);
    expect(live[0].status).toBe("submitted");
    expect(getPostcard(t.ctx, hh, card.id).status).toBe("ordered");
    expect(getPostcard(t.ctx, hh, card.id).design.text.message).toBe("Fixed the typo.");
  });

  it("a card reopened while its order was held by the pause is sent after resuming and re-approving", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    const card = edition.postcards[0];
    const me = (await http(t)).as(sessionCookie(t, hh));

    await me.post("/api/automation/pause", { paused: true });
    await me.post(`/api/editions/${edition.id}/approve`, {});
    expect(orderRows(t)[0].status).toBe("needs_attention");
    await me.post(`/api/postcards/${card.id}/status`, { status: "draft" });
    await me.post("/api/automation/pause", { paused: false });
    await me.post(`/api/editions/${edition.id}/approve`, {});
    await drain(t);

    const live = orderRows(t).filter((o) => o.status !== "cancelled");
    expect(live).toHaveLength(1);
    expect(live[0].status).toBe("submitted");
    expect(getPostcard(t.ctx, hh, card.id).status).toBe("ordered");
  });

  it("skipping a card and bringing it back leaves it ready to approve, with no order made", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    const card = edition.postcards[0];
    const me = (await http(t)).as(sessionCookie(t, hh));
    expect((await me.post(`/api/postcards/${card.id}/status`, { status: "skipped" })).json.postcard.status).toBe("skipped");
    expect((await me.get(`/api/editions/${edition.id}`)).json.edition.status).toBe("skipped");
    expect((await me.post(`/api/postcards/${card.id}/status`, { status: "draft" })).json.postcard.status).toBe("draft");
    expect((await me.get(`/api/editions/${edition.id}`)).json.edition.status).toBe("ready");
    expect(orderRows(t)).toHaveLength(0);
    await me.post(`/api/editions/${edition.id}/approve`, {});
    await drain(t);
    expect(orderRows(t).map((o) => o.status)).toEqual(["submitted"]);
  });
});

describe("following a card after it is sent", () => {
  it("records each new status once, however often it is asked", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    useFakePrinter(t, hh); // always answers "in_transit"
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    const [order] = orderRows(t);

    await pollOrder(t.ctx, order.id);
    await pollOrder(t.ctx, order.id);
    await pollOrder(t.ctx, order.id);

    const after = orderRows(t)[0];
    expect(after.status).toBe("in_transit");
    const events = JSON.parse(after.events_json) as { status: string }[];
    expect(events.filter((e) => e.status === "in_transit")).toHaveLength(1);
    expect(events.map((e) => e.status)).toEqual(["pending", "submitted", "in_transit"]);
  });

  it("asks a real provider at most once per period, and tells the parent once when a real card arrives", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    printer.currentMode = "live";
    printer.status = async () => ({ status: "delivered" });
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);

    expect(enqueuePolls(t.ctx, "2026-11-28-1")).toBe(1);
    enqueuePolls(t.ctx, "2026-11-28-1");
    expect(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE type = 'order.poll'").get()).toEqual({ n: 1 });
    await drain(t);
    await pollOrder(t.ctx, orderRows(t)[0].id);

    expect(orderRows(t)[0].status).toBe("delivered");
    const delivered = listNotices(t.ctx, hh).filter((n) => /Delivered to Grandma/.test(n.title));
    expect(delivered).toHaveLength(1);
    // a delivered card is finished: it is not polled again
    expect(enqueuePolls(t.ctx, "2026-11-28-2")).toBe(0);
  });
});

describe("the spending limit is per calendar month", () => {
  it("does not count last month's cards against this month", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    printer.currentMode = "live";
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    expect(monthSpendCents(t.ctx, hh)).toBe(184);

    const lastMonth = new Date();
    lastMonth.setUTCDate(1);
    lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);
    t.ctx.db.prepare("UPDATE orders SET created_at = ?").run(lastMonth.toISOString());
    expect(monthSpendCents(t.ctx, hh)).toBe(0);
    // and it was this month's spend when looked at from back then
    expect(monthSpendCents(t.ctx, hh, lastMonth)).toBe(184);
  });

  it("does not count a card that failed or was cancelled", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    printer.currentMode = "live";
    printer.failures.push(permanent());
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    expect(orderRows(t)[0].status).toBe("failed");
    expect(monthSpendCents(t.ctx, hh)).toBe(0);
  });
});
