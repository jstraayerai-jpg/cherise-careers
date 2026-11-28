/**
 * The postcard renderer (no pixels yet — see raster.test.ts). The preview and the print
 * file come from the same plan, so a flaw here is a flaw on paper.
 */
import { describe, expect, it } from "vitest";
import type { Orientation, PaletteId, PhotoPlacement, PostcardDesign, Voice } from "../../shared/types.ts";
import { buildBackPlan, buildFrontPlan, placePhoto, planToSvg } from "../../shared/postcard/render.ts";
import { chooseTemplate, rankTemplates } from "../../shared/postcard/select.ts";
import { geometry, getSpec, PRINT_SPECS, rectPx } from "../../shared/postcard/specs.ts";
import { getTemplate, PALETTES, TEMPLATES } from "../../shared/postcard/templates.ts";
import { draw, fit, layout, measure, prepare, wrap, type FontKey, type TextStyle } from "../../shared/postcard/text.ts";
import { loadFonts } from "../src/postcards/fonts.ts";

const fonts = loadFonts();
const FONT_KEYS = Object.keys(fonts) as FontKey[];
const body: TextStyle = { font: "text", size: 40, color: "#000", leading: 1.3 };

const photo = (i: number, w = 4032, h = 3024): PhotoPlacement => ({ mediaId: `med_${i}`, width: w, height: h, focus: { x: 0.5, y: 0.45 }, zoom: 1 });

function design(over: Partial<PostcardDesign> = {}): PostcardDesign {
  return {
    templateId: "gallery",
    orientation: "landscape",
    palette: "ivory",
    voice: "serif",
    language: "da",
    photos: [photo(1), photo(2, 3024, 4032), photo(3)],
    text: {
      title: "Noah",
      kicker: "Uge 47",
      caption: "Ugen hvor han fandt gyngen",
      dateline: "16.–22. november 2026",
      greeting: "Kære Farmor og Farfar,",
      message: "Noah har opdaget gyngen på legepladsen og vil ikke ned igen. Vi spiste blåbærgrød i haven, og han sagde næsten »farmor«. Coração, mãe, pão — até já!",
      signoff: "Kærlig hilsen Noah",
    },
    seriesNumber: 12,
    ...over,
  };
}

/** Every x/y coordinate that appears in the path data of an SVG fragment. */
function pathBounds(svg: string): { minX: number; maxX: number; minY: number; maxY: number; count: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let count = 0;
  for (const d of svg.matchAll(/ d="([^"]+)"/g)) {
    const nums = d[1].match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      minX = Math.min(minX, nums[i]);
      maxX = Math.max(maxX, nums[i]);
      minY = Math.min(minY, nums[i + 1]);
      maxY = Math.max(maxY, nums[i + 1]);
      count++;
    }
  }
  return { minX, maxX, minY, maxY, count };
}

describe("text layout", () => {
  const sentence = "Noah har opdaget gyngen på legepladsen og vil ikke ned igen, så vi blev til solen gik ned.";

  it("wraps within the column without losing or reordering a single word", () => {
    for (const width of [220, 400, 700, 1500]) {
      const lines = wrap(fonts, sentence, body, width);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(measure(fonts, line, body)).toBeLessThanOrEqual(width + 0.01);
      expect(lines.join(" ")).toBe(sentence);
    }
    expect(wrap(fonts, sentence, body, 1e6)).toEqual([sentence]);
  });

  it("uses as much of each line as it can (no ragged early breaks)", () => {
    const width = 500;
    const lines = wrap(fonts, sentence, body, width);
    for (let i = 0; i < lines.length - 1; i++) {
      const nextWord = lines[i + 1].split(" ")[0];
      expect(measure(fonts, `${lines[i]} ${nextWord}`, body)).toBeGreaterThan(width);
    }
  });

  it("keeps the parent's own line breaks, including a blank line", () => {
    expect(wrap(fonts, "Dear Grandma,\n\nWe miss you.", body, 2000)).toEqual(["Dear Grandma,", "", "We miss you."]);
  });

  it("breaks a single over-long word rather than letting it run off the card", () => {
    const word = "Supercalifragilisticexpialidocious".repeat(2);
    const lines = wrap(fonts, word, body, 300);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(measure(fonts, line, body)).toBeLessThanOrEqual(300.01);
    expect(lines.join("")).toBe(word);
  });

  it("truncates to the allowed lines with an ellipsis that still fits", () => {
    const block = layout(fonts, sentence, body, 300, 2);
    expect(block.truncated).toBe(true);
    expect(block.lines).toHaveLength(2);
    expect(block.lines[1]).toMatch(/(…|\.\.\.)$/);
    expect(measure(fonts, block.lines[1], body)).toBeLessThanOrEqual(300.01);
    expect(block.height).toBeCloseTo(2 * 40 * 1.3, 5);
    expect(sentence.startsWith(block.lines[0])).toBe(true);
  });

  it("does not mark text as truncated when it fits", () => {
    const block = layout(fonts, "Noah", body, 300, 2);
    expect(block).toMatchObject({ truncated: false, lines: ["Noah"] });
  });

  it("shrinks text until it fits a box, and no further than needed", () => {
    const box = { w: 600, h: 260 };
    const block = fit(fonts, sentence, { ...body, size: 60 }, box, 20);
    expect(block.fits).toBe(true);
    expect(block.height).toBeLessThanOrEqual(box.h);
    expect(block.style.size).toBeLessThan(60);
    expect(block.style.size).toBeGreaterThanOrEqual(20);
    // one step larger would not have fitted
    const larger = layout(fonts, sentence, { ...body, size: block.style.size / 0.97 }, box.w);
    expect(larger.height).toBeGreaterThan(box.h);
    // text that already fits is left at its size
    expect(fit(fonts, "Noah", { ...body, size: 60 }, box, 20).style.size).toBe(60);
  });

  it("when even the smallest size cannot fit, cuts the text cleanly inside the box and says so", () => {
    const box = { w: 300, h: 90 };
    const block = fit(fonts, sentence.repeat(4), body, box, 30);
    expect(block.fits).toBe(false);
    expect(block.height).toBeLessThanOrEqual(box.h + 0.01);
    expect(block.truncated).toBe(true);
    for (const line of block.lines) expect(measure(fonts, line, block.style)).toBeLessThanOrEqual(300.01);
  });

  it("measures consistently: longer text is wider, size scales linearly, tracking adds between letters only", () => {
    for (const font of FONT_KEYS) {
      const s: TextStyle = { font, size: 40, color: "#000" };
      expect(measure(fonts, "", s)).toBe(0);
      expect(measure(fonts, "Noah", s)).toBeGreaterThan(0);
      expect(measure(fonts, "Noah og Farmor", s)).toBeGreaterThan(measure(fonts, "Noah og", s));
      expect(measure(fonts, "Noah", { ...s, size: 80 })).toBeCloseTo(2 * measure(fonts, "Noah", s), 5);
      expect(measure(fonts, "Noah", { ...s, tracking: 0.1 })).toBeCloseTo(measure(fonts, "Noah", s) + 3 * 0.1 * 40, 5);
    }
  });

  it("draws left, centred and right-aligned text where it was asked to", () => {
    const x = 100;
    const width = 1000;
    const text = "Kærlig hilsen Noah";
    for (const font of FONT_KEYS) {
      const style: TextStyle = { font, size: 48, color: "#123456" };
      const w = measure(fonts, text, style);
      const slack = 48 * 0.35; // side bearings and italic overhang
      const left = pathBounds(draw(fonts, layout(fonts, text, { ...style, align: "left" }, width), x, 200, width));
      const centre = pathBounds(draw(fonts, layout(fonts, text, { ...style, align: "center" }, width), x, 200, width));
      const right = pathBounds(draw(fonts, layout(fonts, text, { ...style, align: "right" }, width), x, 200, width));
      expect(left.count).toBeGreaterThan(50);
      expect(Math.abs(left.minX - x)).toBeLessThan(slack);
      expect(Math.abs(right.maxX - (x + width))).toBeLessThan(slack);
      expect(Math.abs((centre.minX + centre.maxX) / 2 - (x + width / 2))).toBeLessThan(slack);
      expect(Math.abs(left.maxX - left.minX - w)).toBeLessThan(slack * 2);
      // and vertically inside its line box
      expect(left.minY).toBeGreaterThan(200 - 48 * 0.2);
      expect(left.maxY).toBeLessThan(200 + 48 * 1.3 + 48 * 0.35);
    }
  });

  it("puts each line one line-height below the last", () => {
    const style: TextStyle = { font: "sans", size: 40, color: "#000", leading: 1.5 };
    const one = pathBounds(draw(fonts, layout(fonts, "HHHH", style, 2000), 0, 0, 2000));
    const two = pathBounds(draw(fonts, layout(fonts, "HHHH\nHHHH", style, 2000), 0, 0, 2000));
    expect(two.maxY - one.maxY).toBeCloseTo(60, 0);
    expect(two.minY).toBeCloseTo(one.minY, 0);
  });

  it("emits nothing for empty text and never an invalid number", () => {
    expect(draw(fonts, layout(fonts, "", body, 500), 0, 0, 500)).toBe("");
    for (const font of FONT_KEYS) {
      // positions with awkward fractions are where a path serialiser goes wrong
      for (const x of [0, 0.333, 232.2716, 1799.99, 1e-7]) {
        const svg = draw(fonts, layout(fonts, "The week he found the swing — fjæl, øl, çã 0123456789", { font, size: 47.7, color: "#000", align: "center" }, 1400.5), x, 50.125, 1400.5);
        expect(svg).not.toMatch(/NaN|undefined|Infinity/);
        expect(svg).toMatch(/^<path d="[MLQCZ0-9 .\-]+" fill="#000"\/>$/);
      }
    }
  });
});

describe("characters", () => {
  const danish = "Kærlig hilsen fra Åse & Søren – blåbærgrød på øen. ÆØÅ æøå";
  const portuguese = "Olá avó! Coração, mãe, pão, ações, ótimo, às três, você, lingüiça? É Á Ã Õ Ç ú í ê ô à";
  const punctuation = "“citação” ‘ok’ — fim… 1½ € £ 20° · • ’ »farmor« !?;:()";

  it("keeps every Danish and Portuguese letter in every typeface", () => {
    for (const font of FONT_KEYS) {
      expect(prepare(fonts[font], danish), font).toBe(danish);
      expect(prepare(fonts[font], portuguese), font).toBe(portuguese);
    }
  });

  it("keeps typographic punctuation, or replaces it with plain equivalents — never drops it silently", () => {
    for (const font of FONT_KEYS) {
      const out = prepare(fonts[font], punctuation);
      expect(out.length, font).toBeGreaterThanOrEqual(punctuation.length);
    }
  });

  it("upper-cases Danish letters correctly for small-caps labels", () => {
    expect(prepare(fonts.sans, "uge 47 · blåbærgrød på øen", true)).toBe("UGE 47 · BLÅBÆRGRØD PÅ ØEN");
  });

  it("drops emoji and scripts the fonts cannot draw, and substitutes what it sensibly can — no missing-glyph boxes", () => {
    const hostile = "Noah 🎉 loves 中文 № 5 ś ž ő 👶🏽 ‍ ok";
    for (const font of FONT_KEYS) {
      const out = prepare(fonts[font], hostile);
      for (const ch of out) {
        if (ch === " " || ch === "\n") continue;
        expect(fonts[font].charToGlyph(ch).index, `${font} would draw a box for ${JSON.stringify(ch)}`).not.toBe(0);
      }
      expect(out).toContain("Noah");
      expect(out).toContain("ok");
      expect(out).toContain("No. 5");
      expect(out).not.toMatch(/🎉|中|文|👶/u);
    }
  });

  it("a message made only of unsupported characters lays out as nothing rather than crashing", () => {
    const block = layout(fonts, "🎉🎉🎉", body, 500);
    expect(draw(fonts, block, 0, 0, 500)).toBe("");
  });
});

describe("every design, in every orientation, paper and language", () => {
  const orientations: Orientation[] = ["landscape", "portrait"];
  const captions = ["", "Ugen hvor han fandt gyngen", "A caption that is far too long to fit on one line of any sensible postcard design, by anyone's standard"];

  it("produces a clean front: no invalid numbers, the right number of windows, valid path data", () => {
    let plans = 0;
    for (const spec of PRINT_SPECS) {
      for (const template of TEMPLATES) {
        for (const orientation of orientations) {
          if (!template.orientations.includes(orientation)) continue;
          for (const palette of PALETTES) {
            for (const caption of captions) {
              const d = design({ templateId: template.id, orientation, palette: palette.id as PaletteId, text: { ...design().text, caption } });
              const plan = buildFrontPlan(d, spec, fonts);
              const where = `${spec.id}/${template.id}/${orientation}/${palette.id}`;
              const svg = planToSvg(plan, { href: (id) => `/m/${id}`, crop: "bleed" });
              expect(svg, where).not.toMatch(/NaN|undefined|Infinity/);
              expect(plan.photos, where).toHaveLength(template.photos);
              for (const d2 of svg.matchAll(/ d="([^"]*)"/g)) expect(d2[1], where).toMatch(/^[MLQCZAhvz0-9 .\-]+$/);
              const g = geometry(spec, orientation === "portrait");
              expect([plan.width, plan.height], where).toEqual([g.W, g.H]);
              expect(plan.rotateForPrint, where).toBe(orientation === "portrait");
              plans++;
            }
          }
        }
      }
    }
    expect(plans).toBeGreaterThan(400);
  });

  it("keeps every photo window on the canvas and all type inside the trim", () => {
    for (const spec of PRINT_SPECS) {
      for (const template of TEMPLATES) {
        for (const orientation of template.orientations) {
          const plan = buildFrontPlan(design({ templateId: template.id, orientation }), spec, fonts);
          const where = `${spec.id}/${template.id}/${orientation}`;
          for (const p of plan.photos) {
            expect(p.slot.x, where).toBeGreaterThanOrEqual(-0.5);
            expect(p.slot.y, where).toBeGreaterThanOrEqual(-0.5);
            expect(p.slot.x + p.slot.w, where).toBeLessThanOrEqual(plan.width + 0.5);
            expect(p.slot.y + p.slot.h, where).toBeLessThanOrEqual(plan.height + 0.5);
            expect(p.slot.w, where).toBeGreaterThan(plan.width * 0.12);
            expect(p.slot.h, where).toBeGreaterThan(plan.height * 0.12);
          }
          const text = pathBounds(plan.overlay);
          if (text.count === 0) continue;
          // Type that crossed the trim line would be cut off by the guillotine.
          expect(text.minX, where).toBeGreaterThanOrEqual(plan.trim.x);
          expect(text.maxX, where).toBeLessThanOrEqual(plan.trim.x + plan.trim.w);
          expect(text.minY, where).toBeGreaterThanOrEqual(plan.trim.y);
          expect(text.maxY, where).toBeLessThanOrEqual(plan.trim.y + plan.trim.h);
        }
      }
    }
  });

  it("windows of a design never overlap each other", () => {
    for (const template of TEMPLATES.filter((t) => t.photos > 1)) {
      for (const orientation of template.orientations) {
        const { photos } = buildFrontPlan(design({ templateId: template.id, orientation }), getSpec("lob-4x6"), fonts);
        for (let i = 0; i < photos.length; i++) {
          for (let j = i + 1; j < photos.length; j++) {
            const a = photos[i].slot;
            const b = photos[j].slot;
            const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
            const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
            expect(overlapX > 0.5 && overlapY > 0.5, `${template.id}/${orientation} windows ${i} and ${j}`).toBe(false);
          }
        }
      }
    }
  });

  it("produces a clean back in every voice, with the message inside its column", () => {
    const voices: Voice[] = ["serif", "typewriter", "hand"];
    const address = { line1: "Birkevej 12", city: "Aarhus C", postalCode: "8000", country: "DK" };
    for (const spec of PRINT_SPECS) {
      for (const voice of voices) {
        for (const mode of ["preview", "print"] as const) {
          const plan = buildBackPlan(design({ voice }), spec, fonts, { mode, addressee: "Inge og Søren Madsen", address, providerLabel: "Lob" });
          const where = `${spec.id}/${voice}/${mode}`;
          expect(plan.overlay, where).not.toMatch(/NaN|undefined|Infinity/);
          expect(plan.warnings, where).toEqual([]);
          expect([plan.width, plan.height], where).toEqual([geometry(spec).W, geometry(spec).H]);
          expect(plan.photos, where).toEqual([]);
          expect(plan.rotateForPrint, where).toBe(false);
        }
      }
    }
  });
});

describe("the back of the card", () => {
  const lob = getSpec("lob-4x6");
  const a6 = getSpec("a6-self");
  const carol = { addressee: "Carol Bennett", address: { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" } };
  const inge = { addressee: "Inge og Søren Madsen", address: { line1: "Birkevej 12", city: "Aarhus C", postalCode: "8000", country: "DK" } };

  it("the print file for a provider-addressed card contains no address at all — the printer adds it", () => {
    const forCarol = buildBackPlan(design(), lob, fonts, { mode: "print", ...carol });
    const forInge = buildBackPlan(design(), lob, fonts, { mode: "print", ...inge });
    const forNobody = buildBackPlan(design(), lob, fonts, { mode: "print" });
    expect(forCarol.overlay).toBe(forInge.overlay);
    expect(forCarol.overlay).toBe(forNobody.overlay);
  });

  it("the on-screen preview does show the address, so the parent can check it", () => {
    const forCarol = buildBackPlan(design(), lob, fonts, { mode: "preview", ...carol });
    const forInge = buildBackPlan(design(), lob, fonts, { mode: "preview", ...inge });
    expect(forCarol.overlay).not.toBe(forInge.overlay);
    expect(forCarol.overlay.length).toBeGreaterThan(buildBackPlan(design(), lob, fonts, { mode: "print", ...carol }).overlay.length);
  });

  it("keeps the message, label and imprint out of the printer's ink-free zone", () => {
    const zone = rectPx(lob.back.zones[0].rect, lob.dpi);
    // Remove the white zone rectangle itself, then look at where the outlined type sits.
    const plan = buildBackPlan(design({ text: { ...design().text, message: design().text.message.repeat(3) } }), lob, fonts, { mode: "print" });
    const type = pathBounds(plan.overlay);
    expect(type.count).toBeGreaterThan(100);
    expect(type.maxX).toBeLessThan(zone.x);
    expect(type.minX).toBeGreaterThanOrEqual(plan.trim.x);
    expect(type.minY).toBeGreaterThanOrEqual(plan.trim.y);
    expect(type.maxY).toBeLessThanOrEqual(plan.trim.y + plan.trim.h);
  });

  it("a card you print yourself carries the typeset address in print mode", () => {
    const forCarol = buildBackPlan(design(), a6, fonts, { mode: "print", ...carol });
    const forInge = buildBackPlan(design(), a6, fonts, { mode: "print", ...inge });
    expect(forCarol.overlay).not.toBe(forInge.overlay);
    const blank = buildBackPlan(design(), a6, fonts, { mode: "print" });
    expect(pathBounds(forCarol.overlay).count).toBeGreaterThan(pathBounds(blank.overlay).count + 100);
  });

  it("shrinks a longer message to fit, and only warns when it truly cannot", () => {
    const short = buildBackPlan(design({ text: { ...design().text, message: "Vi savner jer." } }), lob, fonts, { mode: "print" });
    const medium = buildBackPlan(design({ text: { ...design().text, message: "Noah har opdaget gyngen. ".repeat(9) } }), lob, fonts, { mode: "print" });
    const absurd = buildBackPlan(design({ text: { ...design().text, message: "Noah har opdaget gyngen og vil ikke ned igen. ".repeat(40) } }), lob, fonts, { mode: "print" });
    expect(short.warnings).toEqual([]);
    expect(medium.warnings).toEqual([]);
    expect(absurd.warnings.join(" ")).toMatch(/too long/);
    expect(absurd.overlay).not.toMatch(/NaN|undefined/);
    // even then nothing spills below the card or into the address side
    const zone = rectPx(lob.back.zones[0].rect, lob.dpi);
    const type = pathBounds(absurd.overlay);
    expect(type.maxY).toBeLessThanOrEqual(absurd.trim.y + absurd.trim.h);
    expect(type.maxX).toBeLessThan(zone.x);
  });

  it("works without a greeting or a sign-off", () => {
    const plan = buildBackPlan(design({ text: { ...design().text, greeting: "", signoff: "", kicker: "", dateline: "" } }), lob, fonts, { mode: "print" });
    expect(plan.warnings).toEqual([]);
    expect(plan.overlay).not.toMatch(/NaN|undefined/);
  });
});

describe("placing a photograph in its window", () => {
  // deterministic pseudo-random cases
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  it("always covers the window completely and never reads outside the photograph", () => {
    const eps = 1e-6;
    for (let i = 0; i < 4000; i++) {
      const slot = { x: rand() * 500 - 50, y: rand() * 500 - 50, w: 20 + rand() * 1800, h: 20 + rand() * 1800 };
      const extreme = i % 5 === 0;
      const p: PhotoPlacement = {
        mediaId: "m",
        width: Math.round(extreme ? 200 + rand() * 12000 : 3000 + rand() * 2000),
        height: Math.round(extreme ? 100 + rand() * 300 : 2000 + rand() * 2000),
        focus: { x: i % 7 === 0 ? [0, 1][i % 2] : rand(), y: i % 11 === 0 ? [0, 1][i % 2] : rand() },
        zoom: i % 3 === 0 ? 1 : 1 + rand() * 3,
      };
      if (i % 13 === 0) [p.width, p.height] = [p.height, p.width];
      const { draw: d, src } = placePhoto(slot, p);
      // covers the window
      expect(d.x).toBeLessThanOrEqual(slot.x + eps);
      expect(d.y).toBeLessThanOrEqual(slot.y + eps);
      expect(d.x + d.w).toBeGreaterThanOrEqual(slot.x + slot.w - eps);
      expect(d.y + d.h).toBeGreaterThanOrEqual(slot.y + slot.h - eps);
      // undistorted
      expect(d.w / d.h).toBeCloseTo(p.width / p.height, 6);
      // the visible part lies inside the photograph and has the window's shape
      expect(src.left).toBeGreaterThanOrEqual(-eps);
      expect(src.top).toBeGreaterThanOrEqual(-eps);
      expect(src.left + src.width).toBeLessThanOrEqual(p.width + 1e-3);
      expect(src.top + src.height).toBeLessThanOrEqual(p.height + 1e-3);
      expect(src.width / src.height).toBeCloseTo(slot.w / slot.h, 3);
    }
  });

  it("copes with nonsense input (zero or huge zoom, focus outside the picture)", () => {
    const slot = { x: 0, y: 0, w: 600, h: 400 };
    for (const [zoom, fx, fy] of [[0, 0.5, 0.5], [-3, 0.5, 0.5], [999, 0.5, 0.5], [1, -5, 9], [NaN, 0.5, 0.5]] as const) {
      const { draw: d } = placePhoto(slot, { mediaId: "m", width: 3000, height: 2000, focus: { x: fx, y: fy }, zoom });
      expect(Number.isFinite(d.x) && Number.isFinite(d.y) && Number.isFinite(d.w) && Number.isFinite(d.h)).toBe(true);
      expect(d.x).toBeLessThanOrEqual(0);
      expect(d.x + d.w).toBeGreaterThanOrEqual(600 - 1e-6);
      expect(d.y + d.h).toBeGreaterThanOrEqual(400 - 1e-6);
    }
  });

  it("keeps the chosen focus as close to the middle of the window as the photograph allows", () => {
    const slot = { x: 0, y: 0, w: 400, h: 400 };
    const wide: PhotoPlacement = { mediaId: "m", width: 3000, height: 1000, focus: { x: 0.5, y: 0.5 }, zoom: 1 };
    const centre = (fx: number) => {
      const { src } = placePhoto(slot, { ...wide, focus: { x: fx, y: 0.5 } });
      return (src.left + src.width / 2) / wide.width;
    };
    expect(centre(0.5)).toBeCloseTo(0.5, 3);
    expect(centre(0.3)).toBeCloseTo(0.3, 3);
    expect(centre(0.0)).toBeCloseTo(1 / 6, 3); // as far left as it can go
    expect(centre(1.0)).toBeCloseTo(5 / 6, 3);
  });

  it("warns when a photograph is too small to print sharply, and not otherwise", () => {
    const big = buildFrontPlan(design({ templateId: "full", photos: [photo(1, 4032, 3024)] }), getSpec("lob-4x6"), fonts);
    const tiny = buildFrontPlan(design({ templateId: "full", photos: [photo(1, 640, 480)] }), getSpec("lob-4x6"), fonts);
    expect(big.warnings).toEqual([]);
    expect(big.photos[0].ppi).toBeGreaterThan(300);
    expect(tiny.warnings.join(" ")).toMatch(/low resolution/);
    expect(tiny.photos[0].ppi).toBeLessThan(150);
  });

  it("says so when a design is missing a photograph instead of drawing an empty window silently", () => {
    const plan = buildFrontPlan(design({ templateId: "trio", photos: [photo(1)] }), getSpec("lob-4x6"), fonts);
    expect(plan.photos).toHaveLength(1);
    expect(plan.warnings.join(" ")).toMatch(/needs 3 photographs/);
  });
});

describe("choosing a design automatically", () => {
  const spec = getSpec("lob-4x6");
  const portrait = { width: 3024, height: 4032 };
  const landscape = { width: 4032, height: 3024 };

  it("picks a design made for the number of photographs it was given", () => {
    for (const set of [[landscape], [portrait], [portrait, landscape], [landscape, landscape], [portrait, portrait, landscape], [landscape, landscape, landscape]]) {
      const choice = chooseTemplate(set, spec, { seed: "s" });
      const template = getTemplate(choice.templateId);
      expect(template.id).toBe(choice.templateId); // a real template, not the fallback
      expect(template.photos).toBe(set.length);
      expect(template.orientations).toContain(choice.orientation);
      expect([...choice.order].sort()).toEqual(set.map((_, i) => i));
    }
  });

  it("refuses a number of photographs no design takes", () => {
    expect(() => chooseTemplate([], spec)).toThrow();
    expect(() => chooseTemplate([landscape, landscape, landscape, landscape], spec)).toThrow();
  });

  it("is deterministic for the same card, so a preview never changes under the parent", () => {
    const a = chooseTemplate([portrait, landscape], spec, { seed: "edition:recipient" });
    const b = chooseTemplate([portrait, landscape], spec, { seed: "edition:recipient" });
    expect(a).toEqual(b);
  });

  it("never crops much of a single photograph away: a portrait gets a tall window, a landscape a wide one", () => {
    for (const seed of ["a", "b", "c", "d", "e"]) {
      for (const shot of [portrait, landscape]) {
        const choice = chooseTemplate([shot], spec, { seed });
        expect(choice.retained, `${shot === portrait ? "portrait" : "landscape"} → ${choice.templateId}/${choice.orientation}`).toBeGreaterThan(0.85);
        // and the window really has the photograph's shape
        const front = buildFrontPlan(design({ templateId: choice.templateId, orientation: choice.orientation, photos: [photo(1, shot.width, shot.height)] }), spec, fonts);
        const slot = front.photos[0].slot;
        expect(slot.w > slot.h).toBe(shot.width > shot.height);
      }
    }
  });

  it("does not repeat last week's design when another design would keep at least three quarters of the photographs", () => {
    const repeats: string[] = [];
    for (const set of [[landscape], [portrait], [portrait, landscape], [landscape, portrait], [portrait, portrait], [landscape, landscape], [portrait, portrait, landscape], [landscape, landscape, portrait], [portrait, portrait, portrait], [landscape, landscape, landscape]]) {
      for (const seed of ["w1", "w2", "w3", "w4"]) {
        const last = chooseTemplate(set, spec, { seed, hasCaption: true });
        const reasonable = rankTemplates(set, spec, { seed, hasCaption: true }).filter((r) => r.templateId !== last.templateId && r.retained >= 0.75);
        if (reasonable.length === 0) continue; // nothing else would do the photographs justice
        const next = chooseTemplate(set, spec, { seed, hasCaption: true, avoid: [last.templateId] });
        if (next.templateId === last.templateId) {
          repeats.push(`${set.map((p) => (p === portrait ? "portrait" : "landscape")).join("+")} (${seed}): ${last.templateId} again, though ${reasonable[0].templateId} keeps ${Math.round(reasonable[0].retained * 100)}%`);
        }
      }
    }
    expect(repeats).toEqual([]);
  });

  it("prefers the arrangement that keeps more of each photograph in frame", () => {
    const ranked = rankTemplates([portrait, landscape, portrait], spec, { seed: "x" });
    for (const r of ranked) {
      expect(r.retained).toBeGreaterThan(0);
      expect(r.retained).toBeLessThanOrEqual(1);
    }
    // the winner keeps at least as much as the median candidate
    const sorted = ranked.map((r) => r.retained).sort((a, b) => a - b);
    expect(ranked[0].retained).toBeGreaterThanOrEqual(sorted[Math.floor(sorted.length / 2)]);
  });

  it("can be limited to one design, to re-fit photographs when the parent picks it by hand", () => {
    const only = rankTemplates([portrait, landscape, landscape], spec, { only: "weekly" });
    expect(only.length).toBeGreaterThan(0);
    expect(only.every((r) => r.templateId === "weekly")).toBe(true);
  });
});
