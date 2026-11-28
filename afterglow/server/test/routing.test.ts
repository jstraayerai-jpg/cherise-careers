/**
 * Which printer handles which card. The simulator may step in for a real printer, but
 * never silently: the reason has to reach the parent on the card itself.
 */
import { describe, expect, it } from "vitest";
import { fulfillmentStatus, route } from "../src/fulfillment/registry.ts";
import { approveEdition } from "../src/pipeline.ts";
import { getPostcard, saveDesign } from "../src/postcards/repo.ts";
import { updateSettings } from "../src/settings.ts";
import { DENMARK, drain, household, makeCtx, orderRows, person, preparedWeek } from "./helpers.ts";

const TEST_KEY = "test_0000000000000000000000000000fake";
const US_RETURN = { name: "Carol Bennett", address: { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" } };

describe("routing by country", () => {
  it("uses the simulator by default, with nothing to explain", () => {
    const t = makeCtx({ lobApiKey: TEST_KEY });
    const hh = household(t);
    const r = route(t.ctx, hh, "US");
    expect(r.adapter.id).toBe("simulated");
    expect(r.fallbackReason).toBeNull();
  });

  it("uses Lob for a country routed to it when a key is configured", () => {
    const t = makeCtx({ lobApiKey: TEST_KEY });
    const hh = household(t, { settings: { fulfillment: { routing: { US: "lob" } } } });
    expect(route(t.ctx, hh, "US")).toMatchObject({ fallbackReason: null });
    expect(route(t.ctx, hh, "US").adapter.id).toBe("lob");
    expect(route(t.ctx, hh, "DK").adapter.id).toBe("simulated"); // not routed → default
  });

  it("the demonstration household always gets the simulator, whatever its routing says", async () => {
    const t = makeCtx({ lobApiKey: TEST_KEY });
    const hh = household(t, { demo: true, consent: true, settings: { fulfillment: { routing: { US: "lob", default: "lob" }, returnAddress: US_RETURN } } });
    person(t, hh);
    person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });

    expect(route(t.ctx, hh, "US").adapter.id).toBe("simulated");
    expect(route(t.ctx, hh, "DK").adapter.id).toBe("simulated");

    const edition = await preparedWeek(t, hh);
    expect(edition.postcards.map((c) => c.provider)).toEqual(["simulated", "simulated"]);
    approveEdition(t.ctx, hh, edition.id, null, "demo");
    await drain(t);
    expect(orderRows(t).every((o) => o.mode === "simulated")).toBe(true);
    expect(t.calls).toHaveLength(0); // nothing reached Lob
  });
});

describe("falling back to the simulator, with a reason", () => {
  it("says so when the chosen printer is not configured on the server", async () => {
    const t = makeCtx(); // no Lob key
    const hh = household(t, { settings: { fulfillment: { routing: { US: "lob" } } } });
    person(t, hh);

    const r = route(t.ctx, hh, "US");
    expect(r.adapter.id).toBe("simulated");
    expect(r.fallbackReason).toMatch(/not configured/);
    expect(r.fallbackReason).toMatch(/simulated/);

    const edition = await preparedWeek(t, hh);
    const card = edition.postcards[0];
    expect(card.provider).toBe("simulated");
    expect(card.estimate?.mode).toBe("simulated");
    expect(card.warnings.join(" ")).toMatch(/not configured/);
  });

  it("says so when the key is not usable", () => {
    const t = makeCtx({ lobApiKey: "sk-not-a-lob-key" });
    const hh = household(t, { settings: { fulfillment: { routing: { US: "lob" } } } });
    const r = route(t.ctx, hh, "US");
    expect(r.adapter.id).toBe("simulated");
    expect(r.fallbackReason).toMatch(/test_ or live_/);
  });

  it("says so when Lob cannot mail abroad for want of a US return address", async () => {
    const t = makeCtx({ lobApiKey: TEST_KEY });
    const hh = household(t, { consent: true, settings: { fulfillment: { routing: { DK: "lob" } } } });
    person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });

    const edition = await preparedWeek(t, hh);
    const card = edition.postcards[0];
    expect(card.provider).toBe("simulated");
    expect(card.warnings.join(" ")).toMatch(/return address/i);
  });

  it("keeps that warning on the card after the parent edits it", async () => {
    const t = makeCtx();
    const hh = household(t, { settings: { fulfillment: { routing: { US: "lob" } } } });
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    const card = edition.postcards[0];

    saveDesign(t.ctx, hh, card.id, { ...card.design, text: { ...card.design.text, message: "A message the parent typed." } });
    expect(getPostcard(t.ctx, hh, card.id).warnings.join(" ")).toMatch(/not configured/);
  });

  it("routes abroad through Lob once a US return address is set, and sends it as the sender", async () => {
    const t = makeCtx({ lobApiKey: TEST_KEY });
    const hh = household(t, { consent: true, settings: { fulfillment: { routing: { DK: "lob" }, returnAddress: US_RETURN } } });
    person(t, hh, { name: "Farmor", addressee: "Inge og Søren Madsen", address: DENMARK, language: "da" });
    t.respond("api.lob.com", () => new Response(JSON.stringify({ id: "psc_dk", status: "processed" }), { status: 200 }));

    const edition = await preparedWeek(t, hh);
    const card = edition.postcards[0];
    expect(card.provider).toBe("lob");
    expect(card.specId).toBe("lob-4x6");
    expect(card.estimate).toMatchObject({ provider: "lob", mode: "test", currency: "USD" });
    expect(card.warnings.join(" ")).not.toMatch(/simulated/);

    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);
    const form = t.calls[0].body as FormData;
    expect(form.get("to[address_country]")).toBe("DK");
    expect(form.get("to[name]")).toBe("Inge og Søren Madsen");
    expect(form.get("from[address_country]")).toBe("US");
    expect(form.get("from[address_zip]")).toBe("34236");
  });
});

describe("what the parent is told about printers", () => {
  it("lists the simulator and, when no key is set, Lob as not connected", () => {
    const t = makeCtx();
    const hh = household(t);
    const status = fulfillmentStatus(t.ctx, hh);
    expect(status.providers.find((p) => p.id === "simulated")).toMatchObject({ mode: "simulated", ok: true });
    expect(status.providers.find((p) => p.id === "lob")).toMatchObject({ configured: false, ok: false });
    expect(status.liveOrdersAllowed).toBe(false);
  });

  it("reports a connected Lob test key as test mode, never as live", () => {
    const t = makeCtx({ lobApiKey: TEST_KEY });
    const hh = household(t);
    expect(fulfillmentStatus(t.ctx, hh).providers.find((p) => p.id === "lob")).toMatchObject({ mode: "test", configured: true, ok: true });
  });

  it("changing the routing changes the next card, not one already drafted for another printer", async () => {
    const t = makeCtx({ lobApiKey: TEST_KEY });
    const hh = household(t, { consent: true });
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    expect(edition.postcards[0].provider).toBe("simulated");
    updateSettings(t.ctx, hh, { fulfillment: { routing: { US: "lob" } } });
    // The drafted card still says what it will actually be sent with.
    expect(getPostcard(t.ctx, hh, edition.postcards[0].id).provider).toBe("simulated");
    expect(getPostcard(t.ctx, hh, edition.postcards[0].id).estimate?.mode).toBe("simulated");
  });
});
