/**
 * Chooses a design so the parent doesn't have to: the template, orientation and photo
 * order that keep the most of each photograph, with a nudge towards variety.
 */
import type { Orientation, PostcardText } from "../types.ts";
import { geometry, type PrintSpec } from "./specs.ts";
import { PALETTES, TEMPLATES, type TemplateDef } from "./templates.ts";

export interface TemplateChoice {
  templateId: string;
  orientation: Orientation;
  /** order[i] is the index of the photo that goes in window i. */
  order: number[];
  score: number;
  retained: number; // 0..1, share of the photographs' area that stays visible
  reason: string;
}

const EMPTY_TEXT: PostcardText = { title: "", kicker: "", caption: "", dateline: "", greeting: "", message: "", signoff: "" };

function permutations(n: number): number[][] {
  if (n === 1) return [[0]];
  if (n === 2) return [[0, 1], [1, 0]];
  return [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
}

export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rankTemplates(
  photos: { width: number; height: number }[],
  spec: PrintSpec,
  opts: { avoid?: string[]; hasCaption?: boolean; seed?: string; only?: string } = {},
): TemplateChoice[] {
  const n = photos.length;
  const random = seededRandom(opts.seed ?? "afterglow");
  const out: TemplateChoice[] = [];
  const pool: TemplateDef[] = TEMPLATES.filter((t) => t.photos === n && (!opts.only || t.id === opts.only));
  for (const template of pool) {
    const jitter = random() * 0.035;
    for (const orientation of template.orientations) {
      const geo = geometry(spec, orientation === "portrait");
      const front = template.layout(geo, EMPTY_TEXT, PALETTES[0]);
      const areas = front.slots.map((s) => s.w * s.h);
      const totalArea = areas.reduce((a, b) => a + b, 0);
      for (const order of permutations(n)) {
        let retained = 0;
        front.slots.forEach((slot, i) => {
          const photo = photos[order[i]];
          const slotAR = slot.w / slot.h;
          const photoAR = photo.width / photo.height;
          retained += Math.min(slotAR / photoAR, photoAR / slotAR) * (areas[i] / totalArea);
        });
        let score = retained + jitter;
        if (order[0] === 0) score += 0.05; // the strongest photograph gets the largest window
        if (template.showsCaption && opts.hasCaption) score += 0.04;
        if (opts.avoid?.[0] === template.id) score -= 0.14;
        else if (opts.avoid?.[1] === template.id) score -= 0.06;
        out.push({
          templateId: template.id,
          orientation,
          order,
          score,
          retained,
          reason: `${template.name}, ${orientation}: keeps ${Math.round(retained * 100)}% of the photographs in frame`,
        });
      }
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export function chooseTemplate(
  photos: { width: number; height: number }[],
  spec: PrintSpec,
  opts: { avoid?: string[]; hasCaption?: boolean; seed?: string; only?: string } = {},
): TemplateChoice {
  const ranked = rankTemplates(photos, spec, opts);
  if (ranked.length === 0) throw new Error(`No template takes ${photos.length} photographs`);
  const last = opts.avoid?.[0];
  if (last && ranked[0].templateId === last) {
    // Variety is part of the pleasure of a weekly card: repeat last week's design only when
    // nothing else would keep at least three quarters of the photographs in frame.
    const other = ranked.find((r) => r.templateId !== last && r.retained >= 0.75);
    if (other) return other;
  }
  return ranked[0];
}
