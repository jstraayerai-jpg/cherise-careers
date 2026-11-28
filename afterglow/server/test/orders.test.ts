/**
 * Money and duplicates. A bug here prints a second card, charges twice, or sends a
 * child's photograph to a printer without consent — so these are the strictest tests.
 */
import { describe, expect, it } from "vitest";
import { createOrder, retryOrder, submitOrder } from "../src/fulfillment/orders.ts";
import { enqueue } from "../src/jobs/queue.ts";
import { listNotices } from "../src/notify.ts";
import { approveEdition, runWeekly } from "../src/pipeline.ts";
import { getEdition } from "../src/postcards/repo.ts";
import { DENMARK, drain, household, makeCtx, makeJobsDue, orderRows, person, preparedWeek, useFakePrinter, WEEK_AT as AT } from "./helpers.ts";

const lobOk = (id = "psc_test_1") => new Response(JSON.stringify({ id, status: "processed", expected_delivery_date: "2026-12-09" }), { status: 200, headers: { "content-type": "application/json" } });

describe("one card per recipient per week", () => {
  it("creates exactly one order for each recipient and sends each once", async () => {
    const t = makeCtx();
    const hh = household(t);
    const grandma = person(t, hh);
    const farmor = person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    const edition = await preparedWeek(t, hh);

    const result = approveEdition(t.ctx, hh, edition.id, null, "parent");
    expect(result.approved).toBe(2);
    expect(result.problems).toEqual([]);
    await drain(t);

    const orders = orderRows(t);
    expect(orders).toHaveLength(2);
    expect(new Set(orders.map((o) => o.recipient_id))).toEqual(new Set([grandma.id, farmor.id]));
    expect(orders.every((o) => o.status === "submitted" && o.mode === "simulated")).toBe(true);
    // Simulated orders must be unmistakable.
    expect(orders.every((o) => String(o.provider_order_id).startsWith("SIM-"))).toBe(true);
    expect(getEdition(t.ctx, hh, edition.id).status).toBe("sent");
    expect(getEdition(t.ctx, hh, edition.id).postcards.every((c) => c.status === "ordered")).toBe(true);
  });

  it("does not create a second order when the week is approved again", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);

    approveEdition(t.ctx, hh, edition.id, null, "parent");
    approveEdition(t.ctx, hh, edition.id, null, "parent"); // a double tap, before anything was sent
    await drain(t);
    approveEdition(t.ctx, hh, edition.id, null, "parent"); // and once more afterwards
    await drain(t);

    expect(orderRows(t)).toHaveLength(1);
  });

  it("returns the same order when asked to create it twice, with a stable key naming household, week and recipient", async () => {
    const t = makeCtx();
    const hh = household(t);
    const grandma = person(t, hh);
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");

    const cardId = edition.postcards[0].id;
    const first = createOrder(t.ctx, hh, cardId, "parent");
    const second = createOrder(t.ctx, hh, cardId, "parent");
    expect(second.id).toBe(first.id);

    const [row] = orderRows(t);
    expect(row.idempotency_key).toBe(`afterglow:${hh}:${edition.weekKey}:${grandma.id}`);
  });

  it("calls the printer once however many times submission is attempted", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    const edition = await preparedWeek(t, hh);

    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    expect(printer.submissions).toHaveLength(1);

    const [order] = orderRows(t);
    await submitOrder(t.ctx, order.id);
    await submitOrder(t.ctx, order.id);
    // the same job delivered again, as after a crash-and-recover
    enqueue(t.ctx, { householdId: hh, type: "order.submit", label: "again", payload: { orderId: order.id }, dedupeKey: `order.submit:${order.id}`, requeue: true });
    await drain(t);

    expect(printer.submissions).toHaveLength(1);
    expect(orderRows(t)).toHaveLength(1);
  });

  it("re-running the week after it was sent orders nothing new", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);

    await runWeekly(t.ctx, hh, { at: AT });
    await drain(t);
    expect(orderRows(t)).toHaveLength(1);
    expect(printer.submissions).toHaveLength(1);
    expect(getEdition(t.ctx, hh, edition.id).status).toBe("sent");
  });

  it("a forced re-run of a week that was already sent orders nothing and leaves it marked as sent", async () => {
    const t = makeCtx();
    const hh = household(t, { consent: true });
    person(t, hh);
    const printer = useFakePrinter(t, hh);
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);

    await runWeekly(t.ctx, hh, { at: AT, force: true });
    await drain(t);

    expect(orderRows(t)).toHaveLength(1);
    expect(printer.submissions).toHaveLength(1);
    const after = getEdition(t.ctx, hh, edition.id);
    expect(after.postcards.map((c) => c.status)).toEqual(["ordered"]);
    // The week went out. It must not now read as "nothing to send".
    expect(after.status).toBe("sent");
  });
});

describe("the idempotency key reaches the printer", () => {
  it("sends the order's key as Lob's Idempotency-Key header", async () => {
    const t = makeCtx({ lobApiKey: "test_0000000000000000000000000000fake" });
    const hh = household(t, { consent: true, settings: { fulfillment: { routing: { US: "lob" } } } });
    person(t, hh);
    t.respond("api.lob.com", () => lobOk());
    const edition = await preparedWeek(t, hh);
    expect(edition.postcards[0].provider).toBe("lob");

    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);

    const [order] = orderRows(t);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].url).toBe("https://api.lob.com/v1/postcards");
    expect(t.calls[0].headers.get("idempotency-key")).toBe(order.idempotency_key);
    expect(order.status).toBe("submitted");
    expect(order.mode).toBe("test");
    expect(order.provider_order_id).toBe("psc_test_1");
    expect(order.expected_delivery).toBe("2026-12-09");
  });

  it("after a server error the order waits in 'submitting' and the retry reuses the same key", async () => {
    const t = makeCtx({ lobApiKey: "test_0000000000000000000000000000fake" });
    const hh = household(t, { consent: true, settings: { fulfillment: { routing: { US: "lob" } } } });
    person(t, hh);
    let attempt = 0;
    t.respond("api.lob.com", () => (++attempt === 1 ? new Response(JSON.stringify({ error: { message: "Internal error", status_code: 500 } }), { status: 500 }) : lobOk("psc_after_retry")));
    const edition = await preparedWeek(t, hh);

    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    let [order] = orderRows(t);
    expect(order.status).toBe("submitting");
    expect(order.provider_order_id).toBeNull();
    // the job is waiting for its backoff, not failed
    const job = t.ctx.db.prepare("SELECT status, run_at FROM jobs WHERE type = 'order.submit'").get() as { status: string; run_at: string };
    expect(job.status).toBe("queued");
    expect(Date.parse(job.run_at)).toBeGreaterThan(Date.now() + 5_000);

    makeJobsDue(t);
    await drain(t);
    [order] = orderRows(t);
    expect(order.status).toBe("submitted");
    expect(order.provider_order_id).toBe("psc_after_retry");
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1].headers.get("idempotency-key")).toBe(t.calls[0].headers.get("idempotency-key"));
    expect(t.calls[0].headers.get("idempotency-key")).toBe(order.idempotency_key);
    expect(orderRows(t)).toHaveLength(1);
  });

  it("a network failure is retried the same way", async () => {
    const t = makeCtx({ lobApiKey: "test_0000000000000000000000000000fake" });
    const hh = household(t, { consent: true, settings: { fulfillment: { routing: { US: "lob" } } } });
    person(t, hh);
    let attempt = 0;
    t.respond("api.lob.com", () => {
      if (++attempt === 1) throw new TypeError("fetch failed");
      return lobOk();
    });
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    expect(orderRows(t)[0].status).toBe("submitting");

    makeJobsDue(t);
    await drain(t);
    expect(orderRows(t)[0].status).toBe("submitted");
    expect(t.calls[1].headers.get("idempotency-key")).toBe(t.calls[0].headers.get("idempotency-key"));
  });

  it("a rejection (4xx) fails the order for good, tells the parent, and is not retried on its own", async () => {
    const t = makeCtx({ lobApiKey: "test_0000000000000000000000000000fake" });
    const hh = household(t, { consent: true, settings: { fulfillment: { routing: { US: "lob" } } } });
    const grandma = person(t, hh);
    t.respond("api.lob.com", () => new Response(JSON.stringify({ error: { message: "address_zip is invalid", status_code: 422 } }), { status: 422 }));
    const edition = await preparedWeek(t, hh);

    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    makeJobsDue(t);
    await drain(t);

    const [order] = orderRows(t);
    expect(order.status).toBe("failed");
    expect(order.last_error).toContain("address_zip is invalid");
    expect(t.calls).toHaveLength(1);
    const notices = listNotices(t.ctx, hh).filter((n) => n.level === "error");
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toContain(grandma.name);
    expect(notices[0].body).toContain("address_zip is invalid");
    // The card is not marked as sent.
    expect(getEdition(t.ctx, hh, edition.id).postcards[0].status).toBe("approved");
  });

  it("retrying a failed order by hand reuses its key rather than creating another order", async () => {
    const t = makeCtx({ lobApiKey: "test_0000000000000000000000000000fake" });
    const hh = household(t, { consent: true, settings: { fulfillment: { routing: { US: "lob" } } } });
    person(t, hh);
    let attempt = 0;
    t.respond("api.lob.com", () => (++attempt === 1 ? new Response(JSON.stringify({ error: { message: "bad artwork" } }), { status: 422 }) : lobOk()));
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    const failed = orderRows(t)[0];
    expect(failed.status).toBe("failed");

    retryOrder(t.ctx, hh, failed.id, "parent");
    await drain(t);

    const rows = orderRows(t);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("submitted");
    expect(t.calls[1].headers.get("idempotency-key")).toBe(failed.idempotency_key);
  });
});
