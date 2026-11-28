/**
 * What gets written on the card. The rule is "never invent": the writer may be handed
 * only what is visibly in the chosen photographs, the parent's own words and milestones
 * the parent confirmed — and with no writer, the card says only what the parent said.
 */
import { describe, expect, it } from "vitest";
import { fallbackMessage } from "../../shared/i18n.ts";
import { updateMedia } from "../src/media/repo.ts";
import { rewrite, runWeekly } from "../src/pipeline.ts";
import { addPhoto, DENMARK, household, hoursAgo, makeCtx, person, useFakeStory, useFakeVision, WEEK_AT } from "./helpers.ts";
import { providerOverrides } from "../src/curation/curate.ts";

describe("with no AI writer connected", () => {
  it("the message is the fixed opener plus the parent's own notes — nothing from the photographs", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision(); // something has *looked*, but nothing may *write*
    providerOverrides.story = null;
    person(t, hh, { tone: "warm" });
    const a = await addPhoto(t, hh, { seed: 1, at: hoursAgo(20), note: "He stood up holding the sofa" });
    const b = await addPhoto(t, hh, { seed: 2, at: hoursAgo(44) });
    vision.script.set(a, { description: "A baby in a zebra-striped romper grips a mustard sofa.", scores: { emotion: 8, story: 8, quality: 7, interaction: 6 } });
    vision.script.set(b, { description: "A baby pats a labrador on a terracotta patio.", scores: { emotion: 8, story: 8, quality: 7, interaction: 6 } });

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    const card = edition.postcards[0];
    const message = card.design.text.message;

    expect(card.messageSource).toBe("template");
    expect(message).toContain("He stood up holding the sofa.");
    expect(message).not.toMatch(/zebra|romper|mustard|labrador|terracotta|patio/i);
    // Take the parent's words away and only the generic opener is left.
    const opener = message.replace("He stood up holding the sofa.", "").trim();
    expect(fallbackMessage("en", "warm", "Noah", [], 2).startsWith(opener)).toBe(true);
    // and no caption is made up for the front
    expect(card.design.text.caption).toBe("");
  });

  it("includes the week note the parent wrote, word for word", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    await addPhoto(t, hh, { seed: 3, at: hoursAgo(20) });
    const first = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    t.ctx.db.prepare("UPDATE editions SET week_note = ? WHERE id = ?").run("Avó came to stay and taught him to clap.", first.id);

    const again = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(again.postcards[0].design.text.message).toContain("Avó came to stay and taught him to clap.");
  });

  it("says the same quiet thing about any photographs when the parent wrote nothing", async () => {
    const messageFor = async (seed: number) => {
      const t = makeCtx();
      const hh = household(t);
      person(t, hh);
      await addPhoto(t, hh, { seed, at: hoursAgo(20) });
      return (await runWeekly(t.ctx, hh, { at: WEEK_AT })).postcards[0].design.text.message;
    };
    const one = await messageFor(4);
    const other = await messageFor(5);
    expect(one).toBe(other);
    expect(one).toContain("Noah");
    expect(one.split(/\s+/).length).toBeLessThan(25);
  });

  it("warns that a note was not translated for a Danish card, and still prints the parent's words unchanged", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    await addPhoto(t, hh, { seed: 6, at: hoursAgo(20), note: "First time at the sea." });
    const card = (await runWeekly(t.ctx, hh, { at: WEEK_AT })).postcards[0];
    expect(card.design.text.message).toContain("First time at the sea.");
    expect(card.design.text.message).toMatch(/Noahs uge/); // Danish opener
    expect(card.warnings.join(" ")).toMatch(/not translated/);
    expect(card.design.text.greeting).toBe("Kære Farmor,");
  });

  it("asking for a rewrite changes nothing and explains why", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    await addPhoto(t, hh, { seed: 7, at: hoursAgo(20) });
    const card = (await runWeekly(t.ctx, hh, { at: WEEK_AT })).postcards[0];
    const result = await rewrite(t.ctx, hh, card.id);
    expect(result.changed).toBe(false);
    expect(result.note).toMatch(/No AI writer is connected/);
    expect(result.postcard.design.text.message).toBe(card.design.text.message);
  });
});

describe("with an AI writer", () => {
  it("hands it only the chosen photographs' descriptions, the parent's notes and confirmed milestones", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    const story = useFakeStory();
    const grandma = person(t, hh);
    const chosen = await addPhoto(t, hh, { seed: 11, at: hoursAgo(20), note: "Avó's garden" });
    const weak = await addPhoto(t, hh, { seed: 12, at: hoursAgo(44), note: "NOTE-ON-A-PHOTO-THAT-WAS-NOT-CHOSEN" });
    const priv = await addPhoto(t, hh, { seed: 13, at: hoursAgo(50), sharing: "private", note: "NOTE-ON-A-PRIVATE-PHOTO" });
    vision.script.set(chosen, { description: "A baby sits on grass beside a watering can.", possibleMilestone: "First time on grass?", scores: { emotion: 9, story: 9, quality: 8, interaction: 6 } });
    vision.script.set(weak, { description: "DESCRIPTION-OF-THE-WEAK-ONE", scores: { emotion: 1, story: 1, quality: 2, interaction: 1 } });
    const ms = t.ctx.db.prepare("INSERT INTO milestones (id, household_id, title, date, media_id, source, confirmed, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)");
    const day = hoursAgo(30).toISOString().slice(0, 10);
    ms.run("ms_a", hh, "Sat up unaided", day, "user", 1, WEEK_AT);
    ms.run("ms_b", hh, "UNCONFIRMED-GUESS", day, "suggested", 0, WEEK_AT);
    ms.run("ms_c", hh, "A-MILESTONE-FROM-LAST-SPRING", "2026-04-02", "user", 1, WEEK_AT);
    void priv;

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(edition.postcards[0].design.photos.map((p) => p.mediaId)).toEqual([chosen]);

    expect(story.calls).toHaveLength(1);
    const input = story.calls[0];
    expect(input.photos).toEqual([expect.objectContaining({ id: chosen, description: "A baby sits on grass beside a watering can.", note: "Avó's garden" })]);
    expect(input.milestones).toEqual(["Sat up unaided"]);
    expect(input.child).toBe("Noah");
    expect(input.recipients).toEqual([expect.objectContaining({ id: grandma.id, language: "en", tone: "warm", name: "Grandma" })]);

    const everything = JSON.stringify(input);
    expect(everything).not.toContain("NOTE-ON-A-PHOTO-THAT-WAS-NOT-CHOSEN");
    expect(everything).not.toContain("DESCRIPTION-OF-THE-WEAK-ONE");
    expect(everything).not.toContain("NOTE-ON-A-PRIVATE-PHOTO");
    expect(everything).not.toContain("UNCONFIRMED-GUESS");
    expect(everything).not.toContain("A-MILESTONE-FROM-LAST-SPRING");
    // the AI's own guess at a milestone is a question for the parent, not a fact for the writer
    expect(everything).not.toContain("First time on grass");
    // and nothing about where the recipient lives
    expect(everything).not.toMatch(/Seagrape|Sarasota|34236/);
  });

  it("uses its words, records what they cost, and labels the card as AI-written", async () => {
    const t = makeCtx();
    const hh = household(t);
    useFakeVision();
    useFakeStory();
    const grandma = person(t, hh);
    const farmor = person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    await addPhoto(t, hh, { seed: 14, at: hoursAgo(20) });

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    const card = (id: string) => edition.postcards.find((c) => c.recipientId === id)!;
    expect(card(grandma.id).design.text.message).toBe("WRITTEN for Grandma in en about 1 photograph(s).");
    expect(card(farmor.id).design.text.message).toBe("WRITTEN for Farmor in da about 1 photograph(s).");
    expect(card(grandma.id).design.text.caption).toBe("A good week");
    expect(card(farmor.id).design.text.caption).toBe("En god uge");
    expect(card(grandma.id).messageSource).toBe("ai:fake-writer-1");
    expect(t.ctx.db.prepare("SELECT amount_micros, currency FROM cost_events WHERE household_id = ? AND ref_type = 'story'").all(hh)).toEqual([{ amount_micros: 6000, currency: "USD" }]);
  });

  it("writes once for recipients who get the same photographs", async () => {
    const t = makeCtx();
    const hh = household(t);
    useFakeVision();
    const story = useFakeStory();
    person(t, hh);
    person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    person(t, hh, { name: "Tia Marta", addressee: "Marta Reis", address: { line1: "Rua das Flores 18", city: "Lisboa", postalCode: "1200-195", country: "PT" }, language: "pt" });
    await addPhoto(t, hh, { seed: 15, at: hoursAgo(20) });
    await addPhoto(t, hh, { seed: 16, at: hoursAgo(44) });

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(edition.postcards).toHaveLength(3);
    expect(story.calls).toHaveLength(1);
    expect(story.calls[0].recipients.map((r) => r.language).sort()).toEqual(["da", "en", "pt"]);
  });

  it("writes separately when a recipient's photographs differ, each from its own photographs only", async () => {
    const t = makeCtx();
    const hh = household(t);
    const vision = useFakeVision();
    const story = useFakeStory();
    const grandma = person(t, hh);
    const farmor = person(t, hh, { name: "Farmor", addressee: "Inge Madsen", address: DENMARK, language: "da" });
    const withGrandma = await addPhoto(t, hh, { seed: 17, at: hoursAgo(20) });
    const garden = await addPhoto(t, hh, { seed: 18, at: hoursAgo(44) });
    vision.script.set(withGrandma, { description: "A woman holds a baby on a porch swing.", scores: { emotion: 10, story: 10, quality: 8, interaction: 10 } });
    vision.script.set(garden, { description: "A baby crawls across a lawn.", scores: { emotion: 6, story: 6, quality: 7, interaction: 4 } });
    updateMedia(t.ctx, hh, withGrandma, { blockedRecipientIds: [farmor.id] });

    await runWeekly(t.ctx, hh, { at: WEEK_AT });

    expect(story.calls).toHaveLength(2);
    const callFor = (id: string) => story.calls.find((c) => c.recipients.some((r) => r.id === id))!;
    expect(callFor(grandma.id).recipients).toHaveLength(1);
    expect(callFor(farmor.id).recipients).toHaveLength(1);
    expect(callFor(farmor.id).photos.map((p) => p.id)).toEqual([garden]);
    // Farmor's writer is never told about the photograph Farmor will not see
    expect(JSON.stringify(callFor(farmor.id))).not.toMatch(/porch swing/);
    expect(callFor(grandma.id).photos.map((p) => p.id)).toContain(withGrandma);
  });

  it("falls back to the plain template, with a warning, when the writer fails", async () => {
    const t = makeCtx();
    const hh = household(t);
    useFakeVision();
    const story = useFakeStory();
    story.fail = true;
    person(t, hh);
    await addPhoto(t, hh, { seed: 19, at: hoursAgo(20), note: "A quiet week at home." });

    const edition = await runWeekly(t.ctx, hh, { at: WEEK_AT });
    expect(edition.status).toBe("ready"); // the week is not lost because a provider was down
    const card = edition.postcards[0];
    expect(card.messageSource).toBe("template");
    expect(card.design.text.message).toContain("A quiet week at home.");
    expect(card.warnings.join(" ")).toMatch(/AI writer was unavailable/);
  });

  it("never prints an empty message when the writer forgets a recipient", async () => {
    const t = makeCtx();
    const hh = household(t);
    useFakeVision();
    providerOverrides.story = {
      id: "fake",
      model: "forgetful",
      write: async () => ({ story: { caption: { en: "", da: "", pt: "" }, messages: {} }, usage: { inputTokens: 1, outputTokens: 1, costMicros: 1 } }),
    };
    person(t, hh);
    await addPhoto(t, hh, { seed: 20, at: hoursAgo(20) });
    const card = (await runWeekly(t.ctx, hh, { at: WEEK_AT })).postcards[0];
    expect(card.design.text.message.trim().length).toBeGreaterThan(10);
    expect(card.messageSource).toBe("template");
  });

  it("a rewrite replaces the message and keeps the parent's other edits", async () => {
    const t = makeCtx();
    const hh = household(t);
    useFakeVision();
    const story = useFakeStory();
    person(t, hh);
    await addPhoto(t, hh, { seed: 21, at: hoursAgo(20) });
    const card = (await runWeekly(t.ctx, hh, { at: WEEK_AT })).postcards[0];
    story.write = async (input) => ({ story: { caption: { en: "Second try", da: "", pt: "" }, messages: { [input.recipients[0].id]: "A second, different message." } }, usage: { inputTokens: 1, outputTokens: 1, costMicros: 1 } });

    const result = await rewrite(t.ctx, hh, card.id);
    expect(result.changed).toBe(true);
    expect(result.postcard.design.text.message).toBe("A second, different message.");
    expect(result.postcard.design.text.signoff).toBe(card.design.text.signoff);
    expect(result.postcard.design.photos).toEqual(card.design.photos);
    expect(result.postcard.messageSource).toBe("ai:fake-writer-1");
  });
});
