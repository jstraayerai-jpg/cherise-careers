/**
 * The guards around sending: spending limit, parental consent, the emergency pause, a
 * changed printer connection, cancellation and providers that cannot de-duplicate.
 */
import { describe, expect, it } from "vitest";
import { monthSpendCents } from "../src/costs.ts";
import { cancelOrder, releaseHeldOrders, retryOrder } from "../src/fulfillment/orders.ts";
import { approveEdition } from "../src/pipeline.ts";
import { listOrders } from "../src/postcards/repo.ts";
import { getSettings, updateSettings } from "../src/settings.ts";
import { drain, household, makeCtx, makeJobsDue, orderRows, permanent, person, preparedWeek, retryable, useFakePrinter } from "./helpers.ts";

describe("a provider that cannot de-duplicate", () => {
  it("stops for a human when the first attempt's outcome is unknown", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    printer.idempotent = false;
    printer.failures.push(retryable("connection reset"));
    const edition = await preparedWeek(t, hh);

    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    expect(orderRows(t)[0].status).toBe("submitting");
    makeJobsDue(t);
    await drain(t);

    const [order] = orderRows(t);
    expect(order.status).toBe("needs_attention");
    expect(printer.submissions).toHaveLength(1); // not sent blind a second time

    // Sending again needs an explicit "I have checked".
    expect(() => retryOrder(t.ctx, hh, order.id, "parent")).toThrow(/don't know whether the printer received/);
    expect(printer.submissions).toHaveLength(1);
    retryOrder(t.ctx, hh, order.id, "parent", true);
    await drain(t);
    expect(printer.submissions).toHaveLength(2);
    expect(orderRows(t)).toHaveLength(1);
    expect(orderRows(t)[0].status).toBe("submitted");
  });
});

describe("the monthly spending limit", () => {
  it("blocks a real order that would pass the limit, and sends nothing", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    printer.currentMode = "live";
    printer.cents = 200; // USD → 184 EUR cents at the default rate
    updateSettings(t.ctx, hh, { automation: { monthlyBudgetCents: 100, budgetCurrency: "EUR" } });
    const edition = await preparedWeek(t, hh);

    const result = approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);

    const [order] = orderRows(t);
    expect(order.mode).toBe("live");
    expect(order.status).toBe("needs_attention");
    expect(order.last_error).toMatch(/monthly limit/);
    expect(result.problems[0]?.message).toMatch(/monthly limit/);
    expect(printer.submissions).toHaveLength(0);
    expect(monthSpendCents(t.ctx, hh)).toBeLessThanOrEqual(184); // and never more than the one card, even counted pessimistically
  });

  it("sends a real order that fits within the limit", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    printer.currentMode = "live";
    printer.cents = 200; // 184 EUR cents; the limit below has room for one card but not for two
    updateSettings(t.ctx, hh, { automation: { monthlyBudgetCents: 300, budgetCurrency: "EUR" } });
    const edition = await preparedWeek(t, hh);

    const result = approveEdition(t.ctx, hh, edition.id, null, "parent");
    expect(result.problems).toEqual([]);
    await drain(t);

    const [order] = orderRows(t);
    expect(order.last_error).toBeNull();
    expect(order.status).toBe("submitted");
    expect(printer.submissions).toHaveLength(1);
    expect(monthSpendCents(t.ctx, hh)).toBe(184);
  });

  it("lets the first card through and holds the second when only one fits", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    person(t, hh, { name: "Aunt June", addressee: "June Bennett" });
    const printer = useFakePrinter(t, hh);
    printer.currentMode = "live";
    printer.cents = 200;
    updateSettings(t.ctx, hh, { automation: { monthlyBudgetCents: 300, budgetCurrency: "EUR" } });
    const edition = await preparedWeek(t, hh);

    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);

    const statuses = orderRows(t).map((o) => o.status).sort();
    expect(statuses).toEqual(["needs_attention", "submitted"]);
    expect(printer.submissions).toHaveLength(1);
  });

  it("does not count simulated or test orders as money spent", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);

    expect(orderRows(t)[0].status).toBe("submitted");
    expect(monthSpendCents(t.ctx, hh)).toBe(0);
    const costs = t.ctx.db.prepare("SELECT simulated FROM cost_events WHERE household_id = ? AND category IN ('print','postage')").all(hh) as { simulated: number }[];
    expect(costs.length).toBeGreaterThan(0);
    expect(costs.every((c) => c.simulated === 1)).toBe(true);
  });
});

describe("parental consent", () => {
  it("is not needed for a simulated card, which never leaves this machine", async () => {
    const t = makeCtx();
    const hh = household(t); // no consent
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    expect(orderRows(t)[0].status).toBe("submitted");
    expect(t.calls).toHaveLength(0);
  });

  it.each(["test", "live"] as const)("blocks a %s-mode order until consent is given, then sends it once", async (mode) => {
    const t = makeCtx();
    const hh = household(t); // no consent
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    printer.currentMode = mode;
    const edition = await preparedWeek(t, hh);

    const result = approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    expect(orderRows(t)[0].status).toBe("needs_attention");
    expect(orderRows(t)[0].last_error).toMatch(/consent/i);
    expect(result.problems[0]?.message).toMatch(/consent/i);
    expect(printer.submissions).toHaveLength(0); // no photograph reached a printer

    updateSettings(t.ctx, hh, { consent: { parentalConsentAt: new Date().toISOString(), parentalConsentBy: "parent" } });
    expect(releaseHeldOrders(t.ctx, hh, "parent")).toBe(1);
    await drain(t);
    expect(orderRows(t)).toHaveLength(1);
    expect(orderRows(t)[0].status).toBe("submitted");
    expect(printer.submissions).toHaveLength(1);
  });

  it("is checked again at the moment of sending, in case it was withdrawn after approval", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    // Withdraw consent the way POST /api/settings/consent {granted:false} does.
    updateSettings(t.ctx, hh, { consent: { parentalConsentAt: null, parentalConsentBy: null } });
    await drain(t);
    expect(printer.submissions).toHaveLength(0);
    expect(orderRows(t)[0].status).toBe("needs_attention");
    expect(getSettings(t.ctx, hh).consent.parentalConsentAt).toBeNull();
  });
});

describe("the emergency pause", () => {
  it("holds a card approved while paused, and resuming releases it exactly once", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    updateSettings(t.ctx, hh, { automation: { paused: true } });

    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    let [order] = orderRows(t);
    expect(order.status).toBe("needs_attention");
    expect(order.last_error).toMatch(/paused/i);
    expect(order.provider_order_id).toBeNull();

    updateSettings(t.ctx, hh, { automation: { paused: false } });
    expect(releaseHeldOrders(t.ctx, hh, "parent")).toBe(1);
    expect(releaseHeldOrders(t.ctx, hh, "parent")).toBe(0);
    await drain(t);
    [order] = orderRows(t);
    expect(orderRows(t)).toHaveLength(1);
    expect(order.status).toBe("submitted");
  });

  it("stops a card that was approved but not yet handed over when the pause is pressed", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    const edition = await preparedWeek(t, hh);

    approveEdition(t.ctx, hh, edition.id, null, "parent"); // queued for the printer…
    updateSettings(t.ctx, hh, { automation: { paused: true } }); // …and then the parent hits pause
    await drain(t);

    expect(printer.submissions).toHaveLength(0);
    expect(orderRows(t)[0].status).toBe("needs_attention");
  });
});

describe("a printer connection that changes under an approved card", () => {
  it("does not turn a test order into real post without a fresh approval", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    const edition = await preparedWeek(t, hh);

    approveEdition(t.ctx, hh, edition.id, null, "parent");
    expect(orderRows(t)[0].mode).toBe("test");
    printer.currentMode = "live"; // someone swapped the key between approval and submission
    await drain(t);

    const [order] = orderRows(t);
    expect(printer.submissions).toHaveLength(0);
    expect(order.status).toBe("needs_attention");
    expect(order.last_error).toMatch(/test to live/);
  });
});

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
