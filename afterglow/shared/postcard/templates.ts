/**
 * The Afterglow stationery. A template is a pure function from card geometry to photo
 * windows, type and hairlines — so every design adapts to A6, 4×6 or any future size,
 * in landscape or portrait.
 */
import type { Orientation, PaletteId, PostcardText, Voice } from "../types.ts";
import type { Geo, Rect } from "./specs.ts";
import type { TextStyle } from "./text.ts";

export interface Palette {
  id: PaletteId;
  label: string;
  paper: string;
  ink: string;
  soft: string; // secondary text
  accent: string;
  rule: string;
}

export const PALETTES: Palette[] = [
  { id: "ivory", label: "Ivory", paper: "#F6F1E7", ink: "#2B2622", soft: "#7A6F63", accent: "#B5654A", rule: "#D9CFBF" },
  { id: "oat", label: "Oat", paper: "#EBE3D3", ink: "#2E2A25", soft: "#7B705F", accent: "#8A6F4E", rule: "#CFC4AE" },
  { id: "sage", label: "Sage", paper: "#E3E7DB", ink: "#2C362D", soft: "#66735F", accent: "#6B7F5E", rule: "#C5CDBB" },
  { id: "blush", label: "Blush", paper: "#F3E3DA", ink: "#3A2A26", soft: "#8A6A60", accent: "#B4634F", rule: "#E0C7BA" },
  { id: "sky", label: "Sky", paper: "#E2E8EA", ink: "#25313A", soft: "#647884", accent: "#55788A", rule: "#C4D0D5" },
  { id: "ink", label: "Ink", paper: "#24211F", ink: "#F3EDE2", soft: "#B7AC9C", accent: "#D9A66B", rule: "#4A443E" },
];

export function getPalette(id: PaletteId): Palette {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0];
}

export const VOICES: { id: Voice; label: string; hint: string }[] = [
  { id: "serif", label: "Editorial", hint: "Set in Garamond, like a small book" },
  { id: "typewriter", label: "Typewriter", hint: "A note typed at the kitchen table" },
  { id: "hand", label: "Handwritten", hint: "Loose and personal" },
];

export interface Slot extends Rect {
  shape: "rect" | "arch";
}

export interface TextItem {
  text: string;
  style: TextStyle;
  x: number;
  y: number;
  w: number;
  /** When set, the block is anchored to the bottom (or middle) of this height. */
  h?: number;
  valign?: "top" | "middle" | "bottom";
  maxLines?: number;
}

export interface Rule {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
}

export interface FrontLayout {
  paper: string;
  slots: Slot[];
  texts: TextItem[];
  rules: Rule[];
}

export interface TemplateDef {
  id: string;
  name: string;
  description: string;
  photos: 1 | 2 | 3;
  orientations: Orientation[];
  /** Does the front carry the caption? Used when choosing a design automatically. */
  showsCaption: boolean;
  layout(geo: Geo, text: PostcardText, palette: Palette): FrontLayout;
}

const kicker = (g: Geo, p: Palette, size = 5.6): TextStyle => ({
  font: "sans",
  size: g.pt(size),
  color: p.soft,
  tracking: 0.2,
  upper: true,
  leading: 1.5,
});

const full: TemplateDef = {
  id: "full",
  name: "Full bleed",
  description: "One photograph, edge to edge. Nothing else.",
  photos: 1,
  orientations: ["landscape", "portrait"],
  showsCaption: false,
  layout: (g, _t, p) => ({ paper: p.paper, slots: [{ x: 0, y: 0, w: g.W, h: g.H, shape: "rect" }], texts: [], rules: [] }),
};

const gallery: TemplateDef = {
  id: "gallery",
  name: "Gallery",
  description: "A matted print with a quiet caption beneath.",
  photos: 1,
  orientations: ["landscape", "portrait"],
  showsCaption: true,
  layout: (g, t, p) => {
    const m = g.inch(0.4);
    const band = g.inch(0.78);
    const slot: Slot = { x: g.trim.x + m, y: g.trim.y + m, w: g.trim.w - 2 * m, h: g.trim.h - m - band, shape: "rect" };
    const bandTop = slot.y + slot.h;
    const texts: TextItem[] = [];
    const hasCaption = !!t.caption.trim();
    const label = [t.kicker, t.dateline].filter(Boolean).join("  ·  ");
    if (hasCaption) {
      texts.push({
        text: t.caption,
        style: { font: "displayItalic", size: g.pt(12.5), color: p.ink, align: "center", leading: 1.15 },
        x: slot.x,
        y: bandTop + g.inch(0.16),
        w: slot.w,
        maxLines: 1,
      });
    }
    if (label) {
      texts.push({
        text: label,
        style: { ...kicker(g, p), align: "center" },
        x: slot.x,
        y: bandTop + (hasCaption ? g.inch(0.44) : g.inch(0.3)),
        w: slot.w,
        maxLines: 1,
      });
    }
    return { paper: p.paper, slots: [slot], texts, rules: [] };
  },
};

const column: TemplateDef = {
  id: "column",
  name: "Column",
  description: "The photograph runs off the edge; a narrow column of type sits beside it.",
  photos: 1,
  orientations: ["landscape", "portrait"],
  showsCaption: true,
  layout: (g, t, p) => {
    const texts: TextItem[] = [];
    if (!g.portrait) {
      const split = g.trim.x + g.trim.w * 0.63;
      const slot: Slot = { x: 0, y: 0, w: split, h: g.H, shape: "rect" };
      const cx = split + g.inch(0.26);
      const cw = g.trim.x + g.trim.w - g.inch(0.26) - cx;
      const top = g.trim.y + g.inch(0.32);
      if (t.kicker) texts.push({ text: t.kicker, style: kicker(g, p), x: cx, y: top, w: cw, maxLines: 1 });
      texts.push({
        text: t.title,
        style: { font: "display", size: g.pt(30), color: p.ink, leading: 1.0 },
        x: cx,
        y: top + g.inch(0.22),
        w: cw,
        maxLines: 2,
      });
      if (t.caption) {
        texts.push({
          text: t.caption,
          style: { font: "textItalic", size: g.pt(9.6), color: p.ink, leading: 1.32 },
          x: cx,
          y: top + g.inch(1.05),
          w: cw,
          maxLines: 6,
        });
      }
      if (t.dateline) {
        texts.push({
          text: t.dateline,
          style: kicker(g, p, 5.2),
          x: cx,
          y: g.trim.y,
          w: cw,
          h: g.trim.h - g.inch(0.3),
          valign: "bottom",
          maxLines: 2,
        });
      }
      return { paper: p.paper, slots: [slot], texts, rules: [] };
    }
    const split = g.trim.y + g.trim.h * 0.68;
    const slot: Slot = { x: 0, y: 0, w: g.W, h: split, shape: "rect" };
    const m = g.inch(0.34);
    const x = g.trim.x + m;
    const w = g.trim.w - 2 * m;
    const top = split + g.inch(0.24);
    if (t.kicker || t.dateline) {
      texts.push({ text: [t.kicker, t.dateline].filter(Boolean).join("  ·  "), style: kicker(g, p), x, y: top, w, maxLines: 1 });
    }
    texts.push({ text: t.title, style: { font: "display", size: g.pt(28), color: p.ink, leading: 1.0 }, x, y: top + g.inch(0.2), w, maxLines: 1 });
    if (t.caption) {
      texts.push({
        text: t.caption,
        style: { font: "textItalic", size: g.pt(9.6), color: p.ink, leading: 1.3 },
        x,
        y: top + g.inch(0.7),
        w,
        maxLines: 3,
      });
    }
    return { paper: p.paper, slots: [slot], texts, rules: [] };
  },
};

const arch: TemplateDef = {
  id: "arch",
  name: "Arch",
  description: "A single photograph in an arched window, with the name set large.",
  photos: 1,
  orientations: ["landscape", "portrait"],
  showsCaption: true,
  layout: (g, t, p) => {
    const texts: TextItem[] = [];
    if (!g.portrait) {
      const h = g.trim.h - g.inch(0.7);
      const w = h * 0.78;
      const slot: Slot = { x: g.trim.x + g.inch(0.5), y: g.trim.y + g.inch(0.35), w, h, shape: "arch" };
      const cx = slot.x + w + g.inch(0.42);
      const cw = g.trim.x + g.trim.w - g.inch(0.4) - cx;
      const blockTop = g.trim.y + g.trim.h * 0.3;
      if (t.kicker) texts.push({ text: t.kicker, style: kicker(g, p), x: cx, y: blockTop, w: cw, maxLines: 1 });
      texts.push({
        text: t.title,
        style: { font: "displayItalic", size: g.pt(34), color: p.ink, leading: 1.0 },
        x: cx,
        y: blockTop + g.inch(0.22),
        w: cw,
        maxLines: 1,
      });
      if (t.caption) {
        texts.push({
          text: t.caption,
          style: { font: "text", size: g.pt(9.4), color: p.ink, leading: 1.34 },
          x: cx,
          y: blockTop + g.inch(0.86),
          w: cw,
          maxLines: 4,
        });
      }
      if (t.dateline) {
        texts.push({ text: t.dateline, style: kicker(g, p, 5.2), x: cx, y: g.trim.y, w: cw, h: g.trim.h - g.inch(0.4), valign: "bottom", maxLines: 1 });
      }
      return { paper: p.paper, slots: [slot], texts, rules: [] };
    }
    const w = g.trim.w - g.inch(1.0);
    const h = g.trim.h - g.inch(1.75);
    const slot: Slot = { x: g.trim.x + g.inch(0.5), y: g.trim.y + g.inch(0.42), w, h, shape: "arch" };
    const top = slot.y + h + g.inch(0.2);
    texts.push({
      text: t.title,
      style: { font: "displayItalic", size: g.pt(28), color: p.ink, align: "center", leading: 1.0 },
      x: slot.x,
      y: top,
      w,
      maxLines: 1,
    });
    const sub = t.caption || [t.kicker, t.dateline].filter(Boolean).join("  ·  ");
    if (sub) {
      texts.push({
        text: sub,
        style: t.caption ? { font: "text", size: g.pt(9), color: p.soft, align: "center", leading: 1.3 } : { ...kicker(g, p), align: "center" },
        x: slot.x - g.inch(0.2),
        y: top + g.inch(0.5),
        w: w + g.inch(0.4),
        maxLines: 2,
      });
    }
    return { paper: p.paper, slots: [slot], texts, rules: [] };
  },
};

const duo: TemplateDef = {
  id: "duo",
  name: "Diptych",
  description: "Two photographs given equal weight.",
  photos: 2,
  orientations: ["landscape", "portrait"],
  showsCaption: true,
  layout: (g, t, p) => {
    const m = g.inch(0.3);
    const gut = g.inch(0.09);
    const band = g.inch(0.6);
    const x = g.trim.x + m;
    const y = g.trim.y + m;
    const w = g.trim.w - 2 * m;
    const h = g.trim.h - m - band;
    const slots: Slot[] = g.portrait
      ? [
          { x, y, w, h: (h - gut) / 2, shape: "rect" },
          { x, y: y + (h + gut) / 2, w, h: (h - gut) / 2, shape: "rect" },
        ]
      : [
          { x, y, w: (w - gut) / 2, h, shape: "rect" },
          { x: x + (w + gut) / 2, y, w: (w - gut) / 2, h, shape: "rect" },
        ];
    const texts: TextItem[] = [];
    const baseY = y + h + g.inch(0.17);
    if (t.caption) {
      texts.push({ text: t.caption, style: { font: "displayItalic", size: g.pt(11.5), color: p.ink, leading: 1.15 }, x, y: baseY, w: w * 0.68, maxLines: 1 });
    }
    const label = [t.kicker, t.dateline].filter(Boolean).join("  ·  ");
    if (label) {
      texts.push({
        text: t.caption ? t.kicker || t.dateline : label,
        style: { ...kicker(g, p, 5.2), align: t.caption ? "right" : "center" },
        x: t.caption ? x + w * 0.68 : x,
        y: baseY + g.inch(0.05),
        w: t.caption ? w * 0.32 : w,
        maxLines: 1,
      });
    }
    return { paper: p.paper, slots, texts, rules: [] };
  },
};

const pair: TemplateDef = {
  id: "pair",
  name: "Offset pair",
  description: "One photograph large, a second set small beside the caption.",
  photos: 2,
  orientations: ["landscape", "portrait"],
  showsCaption: true,
  layout: (g, t, p) => {
    const texts: TextItem[] = [];
    if (!g.portrait) {
      const split = g.trim.x + g.trim.w * 0.58;
      const big: Slot = { x: 0, y: 0, w: split, h: g.H, shape: "rect" };
      const sx = split + g.inch(0.28);
      const sw = g.trim.x + g.trim.w - g.inch(0.3) - sx;
      const small: Slot = { x: sx, y: g.trim.y + g.inch(0.32), w: sw, h: Math.min(sw * 1.12, g.trim.h * 0.56), shape: "rect" };
      const top = small.y + small.h + g.inch(0.16);
      if (t.caption) {
        texts.push({ text: t.caption, style: { font: "textItalic", size: g.pt(9.2), color: p.ink, leading: 1.3 }, x: sx, y: top, w: sw, maxLines: 3 });
      }
      const label = [t.kicker, t.dateline].filter(Boolean).join(" · ");
      if (label) {
        texts.push({ text: label, style: kicker(g, p, 5), x: sx, y: g.trim.y, w: sw, h: g.trim.h - g.inch(0.28), valign: "bottom", maxLines: 2 });
      }
      return { paper: p.paper, slots: [big, small], texts, rules: [] };
    }
    const split = g.trim.y + g.trim.h * 0.6;
    const big: Slot = { x: 0, y: 0, w: g.W, h: split, shape: "rect" };
    const m = g.inch(0.3);
    const sh = g.trim.y + g.trim.h - m - (split + g.inch(0.24));
    const small: Slot = { x: g.trim.x + m, y: split + g.inch(0.24), w: sh * 0.86, h: sh, shape: "rect" };
    const cx = small.x + small.w + g.inch(0.24);
    const cw = g.trim.x + g.trim.w - m - cx;
    if (t.kicker) texts.push({ text: t.kicker, style: kicker(g, p, 5.2), x: cx, y: small.y + g.inch(0.02), w: cw, maxLines: 1 });
    if (t.caption) {
      texts.push({ text: t.caption, style: { font: "textItalic", size: g.pt(9.2), color: p.ink, leading: 1.3 }, x: cx, y: small.y + g.inch(0.24), w: cw, maxLines: 5 });
    }
    if (t.dateline) texts.push({ text: t.dateline, style: kicker(g, p, 5), x: cx, y: small.y, w: cw, h: small.h, valign: "bottom", maxLines: 2 });
    return { paper: p.paper, slots: [big, small], texts, rules: [] };
  },
};

const trio: TemplateDef = {
  id: "trio",
  name: "Triptych",
  description: "One large photograph and two details, edge to edge.",
  photos: 3,
  orientations: ["landscape", "portrait"],
  showsCaption: false,
  layout: (g, _t, p) => {
    const gut = g.inch(0.07);
    if (!g.portrait) {
      const x1 = g.trim.x + g.trim.w * 0.6 - gut / 2;
      return {
        paper: p.paper,
        slots: [
          { x: 0, y: 0, w: x1, h: g.H, shape: "rect" },
          { x: x1 + gut, y: 0, w: g.W - x1 - gut, h: (g.H - gut) / 2, shape: "rect" },
          { x: x1 + gut, y: (g.H + gut) / 2, w: g.W - x1 - gut, h: (g.H - gut) / 2, shape: "rect" },
        ],
        texts: [],
        rules: [],
      };
    }
    const y1 = g.trim.y + g.trim.h * 0.6 - gut / 2;
    return {
      paper: p.paper,
      slots: [
        { x: 0, y: 0, w: g.W, h: y1, shape: "rect" },
        { x: 0, y: y1 + gut, w: (g.W - gut) / 2, h: g.H - y1 - gut, shape: "rect" },
        { x: (g.W + gut) / 2, y: y1 + gut, w: (g.W - gut) / 2, h: g.H - y1 - gut, shape: "rect" },
      ],
      texts: [],
      rules: [],
    };
  },
};

const strip: TemplateDef = {
  id: "strip",
  name: "Contact sheet",
  description: "Three frames in a row, like a strip from the darkroom.",
  photos: 3,
  orientations: ["landscape", "portrait"],
  showsCaption: true,
  layout: (g, t, p) => {
    const m = g.inch(0.3);
    const gut = g.inch(0.085);
    const band = g.inch(0.62);
    const x = g.trim.x + m;
    const y = g.trim.y + m;
    const w = g.trim.w - 2 * m;
    const h = g.trim.h - m - band;
    const slots: Slot[] = [0, 1, 2].map((i) =>
      g.portrait
        ? { x, y: y + (i * (h + gut)) / 3, w, h: (h - 2 * gut) / 3, shape: "rect" as const }
        : { x: x + (i * (w + gut)) / 3, y, w: (w - 2 * gut) / 3, h, shape: "rect" as const },
    );
    const texts: TextItem[] = [];
    const baseY = y + h + g.inch(0.18);
    if (t.kicker) texts.push({ text: t.kicker, style: kicker(g, p, 5.2), x, y: baseY + g.inch(0.04), w: w * 0.3, maxLines: 1 });
    if (t.caption) {
      texts.push({ text: t.caption, style: { font: "displayItalic", size: g.pt(11), color: p.ink, align: "center", leading: 1.15 }, x: x + w * 0.2, y: baseY, w: w * 0.6, maxLines: 1 });
    }
    if (t.dateline) texts.push({ text: t.dateline, style: { ...kicker(g, p, 5.2), align: "right" }, x: x + w * 0.7, y: baseY + g.inch(0.04), w: w * 0.3, maxLines: 1 });
    return { paper: p.paper, slots, texts, rules: [] };
  },
};

const weekly: TemplateDef = {
  id: "weekly",
  name: "The week",
  description: "The week number set large, with three photographs from it.",
  photos: 3,
  orientations: ["landscape", "portrait"],
  showsCaption: true,
  layout: (g, t, p) => {
    const m = g.inch(0.3);
    const gut = g.inch(0.08);
    const texts: TextItem[] = [];
    const number = (t.kicker.match(/\d+/) ?? [""])[0];
    const word = t.kicker.replace(/\d+/g, "").trim();
    if (!g.portrait) {
      const colW = g.inch(1.5);
      const cx = g.trim.x + m;
      const px = cx + colW + g.inch(0.18);
      const pw = g.trim.x + g.trim.w - m - px;
      const py = g.trim.y + m;
      const ph = g.trim.h - 2 * m;
      const bigH = ph * 0.6;
      const slots: Slot[] = [
        { x: px, y: py, w: pw, h: bigH, shape: "rect" },
        { x: px, y: py + bigH + gut, w: (pw - gut) / 2, h: ph - bigH - gut, shape: "rect" },
        { x: px + (pw + gut) / 2, y: py + bigH + gut, w: (pw - gut) / 2, h: ph - bigH - gut, shape: "rect" },
      ];
      if (word) texts.push({ text: word, style: kicker(g, p), x: cx, y: py, w: colW, maxLines: 1 });
      if (number) texts.push({ text: number, style: { font: "display", size: g.pt(58), color: p.ink, leading: 0.95 }, x: cx - g.pt(2), y: py + g.inch(0.14), w: colW, maxLines: 1 });
      texts.push({ text: t.title, style: { font: "displayItalic", size: g.pt(15), color: p.accent, leading: 1.1 }, x: cx, y: py + g.inch(number ? 1.08 : 0.25), w: colW, maxLines: 1 });
      if (t.caption) {
        texts.push({ text: t.caption, style: { font: "text", size: g.pt(8.4), color: p.ink, leading: 1.32 }, x: cx, y: py + g.inch(number ? 1.42 : 0.6), w: colW - g.inch(0.06), maxLines: 7 });
      }
      if (t.dateline) texts.push({ text: t.dateline, style: kicker(g, p, 5), x: cx, y: py, w: colW, h: ph, valign: "bottom", maxLines: 2 });
      return { paper: p.paper, slots, texts, rules: [] };
    }
    const x = g.trim.x + m;
    const w = g.trim.w - 2 * m;
    const head = g.inch(0.95);
    const py = g.trim.y + m + head;
    const ph = g.trim.y + g.trim.h - m - py;
    const bigH = ph * 0.6;
    const slots: Slot[] = [
      { x, y: py, w, h: bigH, shape: "rect" },
      { x, y: py + bigH + gut, w: (w - gut) / 2, h: ph - bigH - gut, shape: "rect" },
      { x: x + (w + gut) / 2, y: py + bigH + gut, w: (w - gut) / 2, h: ph - bigH - gut, shape: "rect" },
    ];
    if (number) texts.push({ text: number, style: { font: "display", size: g.pt(46), color: p.ink, leading: 0.95 }, x: x - g.pt(2), y: g.trim.y + m - g.inch(0.08), w: g.inch(1.3), maxLines: 1 });
    const tx = x + (number ? g.inch(1.1) : 0);
    const tw = w - (number ? g.inch(1.1) : 0);
    if (word || t.dateline) {
      texts.push({ text: [word, t.dateline].filter(Boolean).join("  ·  "), style: kicker(g, p, 5.2), x: tx, y: g.trim.y + m + g.inch(0.04), w: tw, maxLines: 1 });
    }
    texts.push({ text: t.title, style: { font: "displayItalic", size: g.pt(15), color: p.accent, leading: 1.1 }, x: tx, y: g.trim.y + m + g.inch(0.22), w: tw, maxLines: 1 });
    if (t.caption) texts.push({ text: t.caption, style: { font: "text", size: g.pt(8.2), color: p.ink, leading: 1.25 }, x: tx, y: g.trim.y + m + g.inch(0.5), w: tw, maxLines: 2 });
    return { paper: p.paper, slots, texts, rules: [] };
  },
};

export const TEMPLATES: TemplateDef[] = [full, gallery, column, arch, duo, pair, trio, strip, weekly];

export function getTemplate(id: string): TemplateDef {
  return TEMPLATES.find((t) => t.id === id) ?? gallery;
}
