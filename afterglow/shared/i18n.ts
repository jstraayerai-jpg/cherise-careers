/**
 * The words Afterglow puts on a card when no AI is connected, in every supported
 * language. These templates only ever restate facts the parent supplied (a note, a
 * caption they wrote) — they never describe what is in a photograph.
 */
import type { Language, Tone } from "./types.ts";

const LOCALE: Record<Language, string> = { en: "en-GB", da: "da-DK", pt: "pt-PT" };

export function weekLabel(lang: Language, week: number): string {
  return { en: `Week ${week}`, da: `Uge ${week}`, pt: `Semana ${week}` }[lang];
}

/** "17–23 November 2026", "27 Oct – 2 Nov 2026" — written the way each language writes dates. */
export function dateRange(lang: Language, startIso: string, endIso: string, timeZone: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const part = (d: Date, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE[lang], { timeZone, ...opts }).format(d);
  // Danish days are ordinals and carry a point: "16.–22. november".
  const day = (d: Date) => `${part(d, { day: "numeric" }).replace(/\D/g, "")}${lang === "da" ? "." : ""}`;
  const year = part(end, { year: "numeric" }).replace(/\D/g, "");
  const key = (d: Date) => `${part(d, { year: "numeric" })}-${part(d, { month: "numeric" })}`;
  const long = (d: Date) => (lang === "pt" ? `de ${part(d, { month: "long" })} de` : part(d, { month: "long" }));
  if (key(start) === key(end)) {
    if (day(start) === day(end)) return `${day(end)} ${long(end)} ${year}`;
    return `${day(start)}–${day(end)} ${long(end)} ${year}`;
  }
  return `${day(start)} ${part(start, { month: "short" })} – ${day(end)} ${part(end, { month: "short" })} ${year}`;
}

/**
 * The seven calendar days a card speaks for: the day it was prepared and the six before.
 * (The collection window itself runs from run time to run time, which touches eight dates.)
 */
export function cardDates(periodEndIso: string): [string, string] {
  return [new Date(Date.parse(periodEndIso) - 6 * 86400e3).toISOString(), periodEndIso];
}

export function monthLabel(lang: Language, iso: string, timeZone: string): string {
  const s = new Intl.DateTimeFormat(LOCALE[lang], { timeZone, month: "long", year: "numeric" }).format(new Date(iso));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Age in plain words, from a birth date. Only ever derived from a date the parent entered. */
export function ageLabel(lang: Language, birthIso: string | null, atIso: string): string | null {
  if (!birthIso) return null;
  const birth = new Date(birthIso);
  const at = new Date(atIso);
  if (Number.isNaN(birth.getTime()) || at < birth) return null;
  let months = (at.getUTCFullYear() - birth.getUTCFullYear()) * 12 + (at.getUTCMonth() - birth.getUTCMonth());
  if (at.getUTCDate() < birth.getUTCDate()) months -= 1;
  if (months < 1) {
    const weeks = Math.max(1, Math.floor((at.getTime() - birth.getTime()) / (7 * 86400e3)));
    return { en: `${weeks} week${weeks === 1 ? "" : "s"} old`, da: `${weeks} ${weeks === 1 ? "uge" : "uger"} gammel`, pt: `${weeks} semana${weeks === 1 ? "" : "s"}` }[lang];
  }
  if (months < 24) {
    return { en: `${months} month${months === 1 ? "" : "s"} old`, da: `${months} ${months === 1 ? "måned" : "måneder"} gammel`, pt: `${months} ${months === 1 ? "mês" : "meses"}` }[lang];
  }
  const years = Math.floor(months / 12);
  return { en: `${years} years old`, da: `${years} år gammel`, pt: `${years} anos` }[lang];
}

export function defaultGreeting(lang: Language, name: string): string {
  return { en: `Dear ${name},`, da: `Kære ${name},`, pt: `Olá ${name},` }[lang];
}

export function defaultSignoff(lang: Language, tone: Tone, child: string): string {
  const table: Record<Language, Record<Tone, string>> = {
    en: { warm: `With love, ${child}`, playful: `Big squishy hugs, ${child}`, simple: `Love, ${child}`, poetic: `Yours, ${child}` },
    da: { warm: `Kærlig hilsen ${child}`, playful: `Kæmpe krammere fra ${child}`, simple: `Knus fra ${child}`, poetic: `De kærligste hilsner, ${child}` },
    pt: { warm: `Com muito amor, ${child}`, playful: `Beijinhos e abraços do ${child}`, simple: `Beijinhos, ${child}`, poetic: `Com carinho, ${child}` },
  };
  return table[lang][tone];
}

/**
 * A message built only from what the parent wrote. `notes` are their own words
 * (a week note, notes on photographs). With no notes the card says very little — on purpose.
 */
export function fallbackMessage(lang: Language, tone: Tone, child: string, notes: string[], photoCount: number): string {
  const said = notes.map((n) => n.trim().replace(/\s+/g, " ")).filter(Boolean);
  const opener: Record<Language, Record<Tone, string>> = {
    en: {
      warm: `A few moments from ${child}'s week, saved for you.`,
      playful: `Fresh from ${child}'s very busy week!`,
      simple: `This week with ${child}.`,
      poetic: `One more week of ${child}, kept before it slipped by.`,
    },
    da: {
      warm: `Et par øjeblikke fra ${child}s uge – gemt til jer.`,
      playful: `Friske nyheder fra ${child}s travle uge!`,
      simple: `Ugen der gik med ${child}.`,
      poetic: `Endnu en uge med ${child}, gemt før den forsvandt.`,
    },
    pt: {
      warm: `Alguns momentos da semana do ${child}, guardados para vocês.`,
      playful: `Novidades fresquinhas da semana do ${child}!`,
      simple: `Esta semana com o ${child}.`,
      poetic: `Mais uma semana do ${child}, guardada antes que passasse.`,
    },
  };
  const closer: Record<Language, string> = {
    en: photoCount > 1 ? "We picked these for you." : "We picked this one for you.",
    da: photoCount > 1 ? "Vi har valgt dem her til jer." : "Vi har valgt det her til jer.",
    pt: photoCount > 1 ? "Escolhemos estas para vocês." : "Escolhemos esta para vocês.",
  };
  const body = said.length ? said.map((s) => (/[.!?…]$/.test(s) ? s : `${s}.`)).join(" ") : closer[lang];
  return `${opener[lang][tone]} ${body}`;
}

export const UNTRANSLATED_NOTE: Record<Language, string> = {
  en: "",
  da: "Your note is in your own words and was not translated — connect an AI provider for a Danish message.",
  pt: "Your note is in your own words and was not translated — connect an AI provider for a Portuguese message.",
};
