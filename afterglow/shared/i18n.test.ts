import { describe, expect, it } from "vitest";
import { ageLabel, dateRange, defaultGreeting, defaultSignoff, fallbackMessage, monthLabel, weekLabel } from "./i18n.ts";
import type { Language, Tone } from "./types.ts";

const ZONE = "Europe/Lisbon";
const LANGS: Language[] = ["en", "da", "pt"];
const TONES: Tone[] = ["warm", "playful", "simple", "poetic"];

describe("dateRange — the date line printed on a card", () => {
  it("collapses a range inside one month, in each language", () => {
    expect(dateRange("en", "2026-11-16T08:00:00Z", "2026-11-22T20:00:00Z", ZONE)).toBe("16–22 November 2026");
    expect(dateRange("pt", "2026-11-16T08:00:00Z", "2026-11-22T20:00:00Z", ZONE)).toBe("16–22 de novembro de 2026");
  });

  it("writes a Danish range the Danish way, with the ordinal point on both days", () => {
    // Danish dates are ordinals: "den 16.–22. november", never "16–22. november".
    expect(dateRange("da", "2026-11-16T08:00:00Z", "2026-11-22T20:00:00Z", ZONE)).toBe("16.–22. november 2026");
  });

  it("names both months when a week crosses a month boundary", () => {
    expect(dateRange("en", "2026-10-27T08:00:00Z", "2026-11-02T08:00:00Z", ZONE)).toBe("27 Oct – 2 Nov 2026");
    expect(dateRange("da", "2026-10-27T08:00:00Z", "2026-11-02T08:00:00Z", ZONE)).toMatch(/27\. okt\.? – 2\. nov\.? 2026/);
  });

  it("names the months in Portuguese too, rather than falling back to digits and slashes", () => {
    const text = dateRange("pt", "2026-10-27T08:00:00Z", "2026-11-02T08:00:00Z", ZONE);
    expect(text).not.toMatch(/\//);
    expect(text).toMatch(/out/i);
    expect(text).toMatch(/nov/i);
    expect(text).toMatch(/2026/);
  });

  it("carries the year of the end date across New Year", () => {
    expect(dateRange("en", "2026-12-28T08:00:00Z", "2027-01-03T08:00:00Z", ZONE)).toBe("28 Dec – 3 Jan 2027");
  });

  it("prints a single date when start and end are the same day", () => {
    expect(dateRange("en", "2026-11-22T08:00:00Z", "2026-11-22T20:00:00Z", ZONE)).toBe("22 November 2026");
  });

  it("uses the household's time zone, not UTC, to decide which day it is", () => {
    // 23:30 UTC on the 21st is already the 22nd in Copenhagen but still the 21st in Lisbon.
    expect(dateRange("en", "2026-11-16T12:00:00Z", "2026-11-21T23:30:00Z", "Europe/Copenhagen")).toBe("16–22 November 2026");
    expect(dateRange("en", "2026-11-16T12:00:00Z", "2026-11-21T23:30:00Z", ZONE)).toBe("16–21 November 2026");
  });
});

describe("labels", () => {
  it("names the week and the month in the recipient's language", () => {
    expect(weekLabel("en", 47)).toBe("Week 47");
    expect(weekLabel("da", 47)).toBe("Uge 47");
    expect(weekLabel("pt", 47)).toBe("Semana 47");
    expect(monthLabel("en", "2026-11-22T08:00:00Z", ZONE)).toBe("November 2026");
    expect(monthLabel("da", "2026-11-22T08:00:00Z", ZONE)).toBe("November 2026");
    expect(monthLabel("pt", "2026-11-22T08:00:00Z", ZONE)).toBe("Novembro de 2026");
  });

  it("greets and signs off with the names it was given", () => {
    for (const lang of LANGS) {
      expect(defaultGreeting(lang, "Farmor")).toContain("Farmor");
      for (const tone of TONES) expect(defaultSignoff(lang, tone, "Noah")).toContain("Noah");
    }
    expect(defaultGreeting("da", "Farmor og Farfar")).toBe("Kære Farmor og Farfar,");
  });
});

describe("ageLabel — only ever derived from a birthday the parent entered", () => {
  it("counts whole months for a baby", () => {
    expect(ageLabel("en", "2026-02-17", "2026-11-28T00:00:00Z")).toBe("9 months old");
    expect(ageLabel("da", "2026-02-17", "2026-11-28T00:00:00Z")).toBe("9 måneder gammel");
    expect(ageLabel("pt", "2026-02-17", "2026-11-28T00:00:00Z")).toBe("9 meses");
  });

  it("does not round a month up before the day has come", () => {
    expect(ageLabel("en", "2026-02-17", "2026-11-16T00:00:00Z")).toBe("8 months old");
    expect(ageLabel("en", "2026-02-17", "2026-11-17T12:00:00Z")).toBe("9 months old");
  });

  it("uses weeks for a newborn, singular months at one, and years from two", () => {
    expect(ageLabel("en", "2026-11-10", "2026-11-28T00:00:00Z")).toBe("2 weeks old");
    expect(ageLabel("en", "2026-10-28", "2026-11-28T00:00:00Z")).toBe("1 month old");
    expect(ageLabel("da", "2026-10-28", "2026-11-28T00:00:00Z")).toBe("1 måned gammel");
    expect(ageLabel("en", "2024-01-05", "2026-11-28T00:00:00Z")).toBe("2 years old");
  });

  it("says nothing when there is no birthday, a bad one, or the date is before the birth", () => {
    expect(ageLabel("en", null, "2026-11-28T00:00:00Z")).toBeNull();
    expect(ageLabel("en", "not a date", "2026-11-28T00:00:00Z")).toBeNull();
    expect(ageLabel("en", "2027-01-01", "2026-11-28T00:00:00Z")).toBeNull();
  });
});

describe("fallbackMessage — the card when no AI is connected", () => {
  const notes = ["He stood up holding the sofa", "Avó's garden."];

  it("repeats the parent's notes word for word and adds nothing else to them", () => {
    for (const lang of LANGS) {
      for (const tone of TONES) {
        const bare = fallbackMessage(lang, tone, "Noah", [], 2);
        const noted = fallbackMessage(lang, tone, "Noah", notes, 2);
        // The notes close the message exactly as written (a full stop is added if missing).
        expect(noted.endsWith("He stood up holding the sofa. Avó's garden.")).toBe(true);
        // Everything before them is the same fixed opener the note-less card starts with.
        const opener = noted.slice(0, noted.length - "He stood up holding the sofa. Avó's garden.".length).trim();
        expect(opener.length).toBeGreaterThan(8);
        expect(bare.startsWith(opener)).toBe(true);
      }
    }
  });

  it("is identical for different photographs when the parent wrote nothing — it cannot know what they show", () => {
    for (const lang of LANGS) {
      expect(fallbackMessage(lang, "warm", "Noah", [], 3)).toBe(fallbackMessage(lang, "warm", "Noah", ["", "   "], 3));
    }
  });

  it("never mentions a first, a place or an event on its own", () => {
    const invented = /\b(first|første|primeir|beach|strand|praia|birthday|fødselsdag|anivers|steps|skridt|passos|tooth|tand|dente)/i;
    for (const lang of LANGS) for (const tone of TONES) for (const n of [1, 3]) expect(fallbackMessage(lang, tone, "Noah", [], n)).not.toMatch(invented);
  });

  it("uses the child's name it was given and no other", () => {
    for (const lang of LANGS) {
      const text = fallbackMessage(lang, "warm", "Astrid", [], 1);
      expect(text).toContain("Astrid");
      expect(text).not.toContain("Noah");
    }
  });

  it("collapses stray whitespace in a note but keeps its words and punctuation", () => {
    expect(fallbackMessage("en", "simple", "Noah", ["  First   time at the sea!  "], 1)).toBe("This week with Noah. First time at the sea!");
  });
});
