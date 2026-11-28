/**
 * Text is laid out with real font metrics and emitted as outlines, so the browser preview
 * and the 300 dpi print file are the same shapes — no font needs to exist on the printer
 * or the server at raster time.
 */
import type { Font, Glyph } from "opentype.js";

export type FontKey = "display" | "displayItalic" | "text" | "textItalic" | "sans" | "sansBold" | "mono" | "hand";
export type FontSet = Record<FontKey, Font>;

/** File inside the matching @fontsource package. Latin subset covers English, Danish and Portuguese. */
export const FONT_FILES: Record<FontKey, { pkg: string; file: string }> = {
  display: { pkg: "@fontsource/cormorant-garamond", file: "cormorant-garamond-latin-500-normal.woff" },
  displayItalic: { pkg: "@fontsource/cormorant-garamond", file: "cormorant-garamond-latin-500-italic.woff" },
  text: { pkg: "@fontsource/eb-garamond", file: "eb-garamond-latin-400-normal.woff" },
  textItalic: { pkg: "@fontsource/eb-garamond", file: "eb-garamond-latin-400-italic.woff" },
  sans: { pkg: "@fontsource/hanken-grotesk", file: "hanken-grotesk-latin-500-normal.woff" },
  sansBold: { pkg: "@fontsource/hanken-grotesk", file: "hanken-grotesk-latin-600-normal.woff" },
  mono: { pkg: "@fontsource/courier-prime", file: "courier-prime-latin-400-normal.woff" },
  hand: { pkg: "@fontsource/caveat", file: "caveat-latin-500-normal.woff" },
};

export interface TextStyle {
  font: FontKey;
  size: number; // px on the print canvas
  color: string;
  tracking?: number; // em
  leading?: number; // multiple of size
  align?: "left" | "center" | "right";
  upper?: boolean;
  opacity?: number;
}

// Letters the card typefaces lack and that Unicode cannot decompose: keep a name readable
// ("Michał" → "Michal") rather than silently dropping a letter.
const REPLACEMENTS: Record<string, string> = {
  "№": "No.",
  "…": "...",
  "\u00a0": " ",
  "\u2009": " ",
  "\u202f": " ",
  ł: "l", Ł: "L", đ: "d", Đ: "D", ħ: "h", Ħ: "H", ı: "i", ŀ: "l", ŋ: "n", Ŋ: "N", ŧ: "t", Ŧ: "T", ĸ: "k", ſ: "s", ƒ: "f",
  "‘": "'", "’": "'", "‚": ",", "“": '"', "”": '"', "„": '"', "–": "-", "—": "-", "‑": "-", "′": "'", "″": '"',
};

/** Replace characters the font cannot draw, so nothing renders as a missing-glyph box. */
export function prepare(font: Font, raw: string, upper = false): string {
  const text = upper ? raw.toLocaleUpperCase() : raw;
  let out = "";
  for (const ch of text) {
    if (ch === "\n") {
      out += ch;
      continue;
    }
    if (hasGlyph(font, ch)) {
      out += ch;
      continue;
    }
    const mapped = REPLACEMENTS[ch];
    if (mapped && [...mapped].every((c) => hasGlyph(font, c))) {
      out += mapped;
      continue;
    }
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (base && base !== ch && [...base].every((c) => hasGlyph(font, c))) out += base;
    // otherwise drop it (emoji and scripts outside the font)
  }
  return out;
}

function hasGlyph(font: Font, ch: string): boolean {
  if (ch === " ") return true;
  const glyph = font.charToGlyph(ch);
  return !!glyph && glyph.index !== 0;
}

/**
 * Glyph positions for one line. This deliberately skips opentype.js's substitution
 * engine (it throws on lookup types some fonts use) and applies only pair kerning,
 * which is all these designs need.
 */
function run(font: Font, text: string, size: number, tracking: number): { glyph: Glyph; x: number }[] {
  const scale = size / font.unitsPerEm;
  const out: { glyph: Glyph; x: number }[] = [];
  let x = 0;
  let previous: Glyph | null = null;
  for (const ch of text) {
    const glyph = font.charToGlyph(ch);
    if (previous) {
      try {
        x += font.getKerningValue(previous, glyph) * scale;
      } catch {
        /* a font without usable kerning data simply sets unkerned */
      }
    }
    out.push({ glyph, x });
    x += (glyph.advanceWidth ?? 0) * scale + tracking * size;
    previous = glyph;
  }
  return out;
}

interface Command {
  type: string;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

/**
 * Serialise outline commands ourselves. opentype.js's own serialiser "optimises" paths
 * and can emit NaN at some coordinates, which silently truncates the SVG when printed.
 */
function pathData(commands: Command[]): string {
  const n = (v: number | undefined) => (Math.round((v ?? 0) * 10) / 10).toString();
  let out = "";
  let px = NaN;
  let py = NaN;
  for (const c of commands) {
    if (c.type === "Z") {
      out += "Z";
      continue;
    }
    if (![c.x, c.y, c.x1, c.y1, c.x2, c.y2].every((v) => v === undefined || Number.isFinite(v))) continue;
    if (c.type === "M") out += `M${n(c.x)} ${n(c.y)}`;
    else if (c.type === "L") {
      if (c.x === px && c.y === py) continue; // zero-length segment
      out += `L${n(c.x)} ${n(c.y)}`;
    } else if (c.type === "Q") out += `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`;
    else if (c.type === "C") out += `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
    px = c.x ?? px;
    py = c.y ?? py;
  }
  return out;
}

export function measure(fonts: FontSet, text: string, style: TextStyle): number {
  if (!text) return 0;
  const font = fonts[style.font];
  const tracking = style.tracking ?? 0;
  const glyphs = run(font, text, style.size, tracking);
  const last = glyphs[glyphs.length - 1];
  // letter-spacing follows every glyph except the last one
  return Math.max(0, last.x + ((last.glyph.advanceWidth ?? 0) * style.size) / font.unitsPerEm);
}

export function wrap(fonts: FontSet, raw: string, style: TextStyle, maxWidth: number): string[] {
  const font = fonts[style.font];
  const lines: string[] = [];
  for (const paragraph of prepare(font, raw, style.upper).split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(fonts, candidate, style) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (measure(fonts, word, style) <= maxWidth) {
        line = word;
        continue;
      }
      // a single word wider than the column: break it by characters
      let chunk = "";
      for (const ch of word) {
        if (chunk && measure(fonts, chunk + ch, style) > maxWidth) {
          lines.push(chunk);
          chunk = ch;
        } else chunk += ch;
      }
      line = chunk;
    }
    lines.push(line);
  }
  return lines;
}

export interface Block {
  lines: string[];
  lineHeight: number;
  height: number;
  truncated: boolean;
  style: TextStyle;
}

export function layout(fonts: FontSet, text: string, style: TextStyle, width: number, maxLines?: number): Block {
  let lines = wrap(fonts, text, style, width);
  let truncated = false;
  if (maxLines && lines.length > maxLines) {
    truncated = true;
    lines = lines.slice(0, maxLines);
    let last = lines[maxLines - 1].replace(/[\s.,;:!?–—-]+$/, "");
    while (last && measure(fonts, `${last}…`, style) > width) last = last.slice(0, -1).trimEnd();
    lines[maxLines - 1] = prepare(fonts[style.font], `${last}…`);
  }
  const lineHeight = style.size * (style.leading ?? 1.3);
  return { lines, lineHeight, height: lines.length * lineHeight, truncated, style };
}

/** Shrink text until it fits a box. Returns the block at the largest size that fits (or the smallest tried). */
export function fit(
  fonts: FontSet,
  text: string,
  style: TextStyle,
  box: { w: number; h: number },
  minSize: number,
  step = 0.97,
): Block & { fits: boolean } {
  let size = style.size;
  for (;;) {
    const block = layout(fonts, text, { ...style, size }, box.w);
    if (block.height <= box.h) return { ...block, fits: true };
    if (size <= minSize) {
      const maxLines = Math.max(1, Math.floor(box.h / block.lineHeight));
      return { ...layout(fonts, text, { ...style, size }, box.w, maxLines), fits: false };
    }
    size = Math.max(minSize, size * step);
  }
}

/** Emit a laid-out block as SVG path outlines. `y` is the top of the first line box. */
export function draw(fonts: FontSet, block: Block, x: number, y: number, width: number): string {
  const { style } = block;
  const font = fonts[style.font];
  const scale = style.size / font.unitsPerEm;
  const ascent = font.ascender * scale;
  const descent = -font.descender * scale;
  const tracking = style.tracking ?? 0;
  const parts: string[] = [];
  block.lines.forEach((line, i) => {
    if (!line) return;
    const lineWidth = measure(fonts, line, style);
    const align = style.align ?? "left";
    const lx = align === "center" ? x + (width - lineWidth) / 2 : align === "right" ? x + width - lineWidth : x;
    const baseline = y + i * block.lineHeight + (block.lineHeight - (ascent + descent)) / 2 + ascent;
    for (const { glyph, x: gx } of run(font, line, style.size, tracking)) {
      const d = pathData(glyph.getPath(lx + gx, baseline, style.size).commands);
      if (d) parts.push(d);
    }
  });
  if (parts.length === 0) return "";
  const opacity = style.opacity != null && style.opacity < 1 ? ` fill-opacity="${style.opacity}"` : "";
  return `<path d="${parts.join("")}" fill="${style.color}"${opacity}/>`;
}
