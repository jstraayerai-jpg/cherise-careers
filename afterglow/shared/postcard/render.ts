/**
 * Turns a postcard design into a render plan: a background, photo windows with exact
 * crops, and an overlay of outlined type. The browser turns the plan into an SVG for
 * live preview; the server composites the same plan at 300 dpi for print.
 */
import type { PhotoPlacement, PostalAddress, PostcardDesign } from "../types.ts";
import { formatAddress } from "../address.ts";
import { geometry, rectPx, type Geo, type PrintSpec, type Rect } from "./specs.ts";
import { getPalette, getTemplate, type Slot, type TextItem } from "./templates.ts";
import { draw, fit, layout, measure, type Block, type FontSet, type TextStyle } from "./text.ts";

export interface PlannedPhoto {
  mediaId: string;
  slot: Slot;
  /** Where the whole (uncropped) image lands on the canvas. */
  draw: Rect;
  /** The part of the upright source image that is visible, in source pixels. */
  src: { left: number; top: number; width: number; height: number };
  /** Size of the upright full-resolution source. */
  natural: { width: number; height: number };
  /** Source pixels per printed inch in this window — below ~200 a print looks soft. */
  ppi: number;
}

export interface RenderPlan {
  side: "front" | "back";
  width: number;
  height: number;
  dpi: number;
  trim: Rect;
  background: string;
  photos: PlannedPhoto[];
  overlay: string; // SVG markup above the photographs
  warnings: string[];
  /** Fronts designed in portrait are turned to fit the landscape sheet when printed. */
  rotateForPrint: boolean;
}

export const BACK_PAPER = "#FCFAF5";

export function placePhoto(slot: Rect, p: PhotoPlacement): { draw: Rect; src: PlannedPhoto["src"]; scale: number } {
  const zoom = Math.max(1, Math.min(4, p.zoom || 1));
  const scale = Math.max(slot.w / p.width, slot.h / p.height) * zoom;
  const dw = p.width * scale;
  const dh = p.height * scale;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const dx = clamp(slot.x + slot.w / 2 - p.focus.x * dw, slot.x + slot.w - dw, slot.x);
  const dy = clamp(slot.y + slot.h / 2 - p.focus.y * dh, slot.y + slot.h - dh, slot.y);
  const left = clamp((slot.x - dx) / scale, 0, p.width);
  const top = clamp((slot.y - dy) / scale, 0, p.height);
  return {
    draw: { x: dx, y: dy, w: dw, h: dh },
    src: { left, top, width: Math.min(p.width - left, slot.w / scale), height: Math.min(p.height - top, slot.h / scale) },
    scale,
  };
}

function drawItem(fonts: FontSet, item: TextItem, warnings: string[]): string {
  if (!item.text.trim()) return "";
  const block = layout(fonts, item.text, item.style, item.w, item.maxLines);
  if (block.truncated) warnings.push(`“${item.text.slice(0, 28)}…” was shortened to fit the design.`);
  let y = item.y;
  if (item.h != null && item.valign === "bottom") y = item.y + item.h - block.height;
  if (item.h != null && item.valign === "middle") y = item.y + (item.h - block.height) / 2;
  return draw(fonts, block, item.x, y, item.w);
}

export function buildFrontPlan(design: PostcardDesign, spec: PrintSpec, fonts: FontSet): RenderPlan {
  const portrait = design.orientation === "portrait";
  const g = geometry(spec, portrait);
  const template = getTemplate(design.templateId);
  const palette = getPalette(design.palette);
  const front = template.layout(g, design.text, palette);
  const warnings: string[] = [];
  const photos: PlannedPhoto[] = [];
  front.slots.forEach((slot, i) => {
    const placement = design.photos[i];
    if (!placement) {
      warnings.push(`This design needs ${front.slots.length} photographs.`);
      return;
    }
    const placed = placePhoto(slot, placement);
    const ppi = g.u / placed.scale;
    if (ppi < 150) warnings.push(`Photograph ${i + 1} is low resolution for this window (${Math.round(ppi)} ppi) and may print soft.`);
    photos.push({ mediaId: placement.mediaId, slot, draw: placed.draw, src: placed.src, natural: { width: placement.width, height: placement.height }, ppi });
  });
  const overlay = [
    ...front.rules.map((r) => `<line x1="${r.x1}" y1="${r.y1}" x2="${r.x2}" y2="${r.y2}" stroke="${r.color}" stroke-width="${r.width}"/>`),
    ...front.texts.map((t) => drawItem(fonts, t, warnings)),
  ].join("");
  return {
    side: "front",
    width: g.W,
    height: g.H,
    dpi: spec.dpi,
    trim: g.trim,
    background: front.paper,
    photos,
    overlay,
    warnings,
    rotateForPrint: portrait,
  };
}

export interface BackContext {
  /** "print" keeps provider zones ink-free; "preview" shows roughly what will arrive. */
  mode: "preview" | "print";
  addressee?: string;
  address?: PostalAddress;
  providerLabel?: string;
}

const BODY: Record<PostcardDesign["voice"], { font: TextStyle["font"]; accent: TextStyle["font"]; max: number; min: number; leading: number }> = {
  serif: { font: "text", accent: "textItalic", max: 10.4, min: 7.4, leading: 1.36 },
  typewriter: { font: "mono", accent: "mono", max: 8.4, min: 6.4, leading: 1.42 },
  hand: { font: "hand", accent: "hand", max: 14.5, min: 10, leading: 1.14 },
};

export function buildBackPlan(design: PostcardDesign, spec: PrintSpec, fonts: FontSet, ctx: BackContext): RenderPlan {
  const g = geometry(spec, false);
  const palette = getPalette(design.palette === "ink" ? "ivory" : design.palette);
  const ink = palette.ink;
  const warnings: string[] = [];
  const parts: string[] = [];
  const msg = rectPx(spec.back.message, g.u);
  const t = design.text;

  // label along the top of the message column
  const label = [t.kicker, t.dateline].filter(Boolean).join("  ·  ");
  const labelStyle: TextStyle = { font: "sans", size: g.pt(5.2), color: palette.soft, tracking: 0.18, upper: true, leading: 1.5 };
  if (label) parts.push(draw(fonts, layout(fonts, label, labelStyle, msg.w, 2), msg.x, msg.y, msg.w));

  // imprint along the bottom
  const imprintH = g.inch(0.2);
  const markStyle: TextStyle = { font: "displayItalic", size: g.pt(9), color: palette.accent, leading: 1 };
  const markY = msg.y + msg.h - imprintH;
  parts.push(draw(fonts, layout(fonts, "afterglow", markStyle, msg.w, 1), msg.x, markY, msg.w));
  if (design.seriesNumber > 0) {
    const markW = measure(fonts, "afterglow", markStyle);
    const noStyle: TextStyle = { font: "sans", size: g.pt(4.6), color: palette.soft, tracking: 0.2, upper: true, leading: 1 };
    parts.push(draw(fonts, layout(fonts, `No. ${design.seriesNumber}`, noStyle, msg.w, 1), msg.x + markW + g.pt(7), markY + g.pt(3.4), msg.w));
  }

  // greeting · message · sign-off, shrunk together until they fit
  const voice = BODY[design.voice] ?? BODY.serif;
  const box = { x: msg.x, y: msg.y + g.inch(label ? 0.3 : 0.04), w: msg.w, h: 0 };
  box.h = markY - g.inch(0.12) - box.y;
  let size = voice.max;
  let blocks: { block: Block; gapAfter: number }[] = [];
  let fits = false;
  for (;;) {
    const px = g.pt(size);
    const body: TextStyle = { font: voice.font, size: px, color: ink, leading: voice.leading };
    const accent: TextStyle = { ...body, font: voice.accent };
    blocks = [];
    if (t.greeting.trim()) blocks.push({ block: layout(fonts, t.greeting, accent, box.w), gapAfter: px * 0.45 });
    blocks.push({ block: layout(fonts, t.message, body, box.w), gapAfter: px * 0.6 });
    if (t.signoff.trim()) blocks.push({ block: layout(fonts, t.signoff, accent, box.w), gapAfter: 0 });
    const total = blocks.reduce((sum, b, i) => sum + b.block.height + (i < blocks.length - 1 ? b.gapAfter : 0), 0);
    if (total <= box.h) {
      fits = true;
      break;
    }
    if (size <= voice.min) break;
    size = Math.max(voice.min, size * 0.965);
  }
  if (!fits) {
    warnings.push("The message is too long for this card — the end is cut off. Shorten it a little.");
    const px = g.pt(voice.min);
    const body: TextStyle = { font: voice.font, size: px, color: ink, leading: voice.leading };
    const messageIndex = t.greeting.trim() ? 1 : 0;
    const signH = t.signoff.trim() ? blocks[blocks.length - 1].block.height + px * 0.6 : 0;
    const greetH = messageIndex === 1 ? blocks[0].block.height + px * 0.45 : 0;
    const room = Math.max(px * 2, box.h - signH - greetH);
    blocks[messageIndex] = { block: fit(fonts, t.message, body, { w: box.w, h: room }, px), gapAfter: px * 0.6 };
  }
  let y = box.y;
  for (const { block, gapAfter } of blocks) {
    parts.push(draw(fonts, block, box.x, y, box.w));
    y += block.height + gapAfter;
  }

  // divider between the message and the address side
  const zoneLeft = Math.min(...spec.back.zones.map((z) => z.rect.x * g.u));
  const divX = (msg.x + msg.w + zoneLeft) / 2;
  parts.push(
    `<line x1="${divX.toFixed(1)}" y1="${(g.live.y + g.inch(0.12)).toFixed(1)}" x2="${divX.toFixed(1)}" y2="${(g.live.y + g.live.h - g.inch(0.12)).toFixed(1)}" stroke="${palette.rule}" stroke-width="${g.pt(0.5).toFixed(2)}"/>`,
  );

  const lines = ctx.addressee && ctx.address ? formatAddress(ctx.addressee, ctx.address) : [];
  for (const zone of spec.back.zones) {
    const r = rectPx(zone.rect, g.u);
    if (zone.kind === "inkfree") {
      // The provider prints address, barcode and postage here. It must carry no ink.
      parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="#FFFFFF"/>`);
      if (ctx.mode === "preview") {
        parts.push(
          `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="none" stroke="${palette.rule}" stroke-width="${g.pt(0.5)}" stroke-dasharray="${g.pt(2)} ${g.pt(2)}"/>`,
        );
        const stamp = { w: g.inch(0.62), h: g.inch(0.5) };
        const sx = r.x + r.w - stamp.w - g.inch(0.12);
        const sy = r.y + g.inch(0.12);
        parts.push(`<rect x="${sx}" y="${sy}" width="${stamp.w}" height="${stamp.h}" fill="none" stroke="#B9B2A6" stroke-width="${g.pt(0.5)}"/>`);
        const stampStyle: TextStyle = { font: "sans", size: g.pt(3.8), color: "#9A9287", tracking: 0.14, upper: true, align: "center", leading: 1.4 };
        parts.push(draw(fonts, layout(fonts, "Postage\npaid", stampStyle, stamp.w), sx, sy + stamp.h / 2 - g.pt(5.4), stamp.w));
        const addr: TextStyle = { font: "sans", size: g.pt(7.4), color: "#3A3632", leading: 1.4, upper: true, tracking: 0.03 };
        const block = layout(fonts, lines.join("\n"), addr, r.w - g.inch(0.4));
        parts.push(draw(fonts, block, r.x + g.inch(0.22), r.y + r.h - block.height - g.inch(0.3), r.w - g.inch(0.4)));
        const note: TextStyle = { font: "sans", size: g.pt(3.6), color: "#A39B8F", tracking: 0.12, upper: true, leading: 1.3 };
        parts.push(draw(fonts, layout(fonts, `Address and postage printed by ${ctx.providerLabel ?? "the printer"}`, note, r.w - stamp.w - g.inch(0.36), 2), r.x + g.inch(0.12), r.y + g.inch(0.12), r.w));
      }
    } else if (zone.kind === "postage") {
      parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="none" stroke="${palette.rule}" stroke-width="${g.pt(0.6)}"/>`);
      const s: TextStyle = { font: "sans", size: g.pt(4), color: palette.soft, tracking: 0.2, upper: true, align: "center", leading: 1.4 };
      parts.push(draw(fonts, layout(fonts, "Stamp", s, r.w), r.x, r.y + r.h / 2 - g.pt(2.8), r.w));
    } else {
      // Afterglow typesets the address on four hairlines.
      const rows = 4;
      const rowH = r.h / rows;
      const addr: TextStyle = { font: "text", size: g.pt(10), color: ink, leading: 1.1 };
      for (let i = 0; i < rows; i++) {
        const ly = r.y + (i + 1) * rowH;
        parts.push(`<line x1="${r.x}" y1="${ly}" x2="${r.x + r.w}" y2="${ly}" stroke="${palette.rule}" stroke-width="${g.pt(0.5)}"/>`);
        // long addresses share the last line
        const text = i < rows - 1 ? lines[i] : lines.slice(rows - 1).join(", ");
        if (text) {
          const block = fit(fonts, text, addr, { w: r.w, h: addr.size * 1.2 }, g.pt(6.5));
          parts.push(draw(fonts, block, r.x, ly - block.lineHeight - g.pt(1.5), r.w));
        }
      }
    }
  }

  return {
    side: "back",
    width: g.W,
    height: g.H,
    dpi: spec.dpi,
    trim: g.trim,
    background: BACK_PAPER,
    photos: [],
    overlay: parts.join(""),
    warnings,
    rotateForPrint: false,
  };
}

function slotPath(s: Slot): string {
  if (s.shape === "arch") {
    const r = s.w / 2;
    return `M${s.x} ${s.y + s.h}L${s.x} ${s.y + r}A${r} ${r} 0 0 1 ${s.x + s.w} ${s.y + r}L${s.x + s.w} ${s.y + s.h}Z`;
  }
  return `M${s.x} ${s.y}h${s.w}v${s.h}h${-s.w}Z`;
}

export function slotMaskSvg(s: Slot): string {
  const local: Slot = { ...s, x: 0, y: 0 };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(s.w)}" height="${Math.round(s.h)}"><path d="${slotPath(local)}" fill="#fff"/></svg>`;
}

export interface SvgOptions {
  href: (mediaId: string) => string;
  /** "trim" shows the card as it will be cut; "bleed" shows the whole print canvas. */
  crop?: "trim" | "bleed";
  guides?: boolean;
  idPrefix?: string;
  /** Leave the photographs out (the server composites them separately). */
  omitPhotos?: boolean;
  transparent?: boolean;
}

export function planToSvg(plan: RenderPlan, opts: SvgOptions): string {
  const id = opts.idPrefix ?? "p";
  const t = plan.trim;
  const viewBox = opts.crop === "bleed" ? `0 0 ${plan.width} ${plan.height}` : `${t.x} ${t.y} ${t.w} ${t.h}`;
  const size = opts.crop === "bleed" ? `width="${plan.width}" height="${plan.height}"` : "";
  const defs: string[] = [];
  const images: string[] = [];
  if (!opts.omitPhotos) {
    plan.photos.forEach((p, i) => {
      defs.push(`<clipPath id="${id}c${i}"><path d="${slotPath(p.slot)}"/></clipPath>`);
      images.push(
        `<image href="${opts.href(p.mediaId)}" x="${p.draw.x.toFixed(2)}" y="${p.draw.y.toFixed(2)}" width="${p.draw.w.toFixed(2)}" height="${p.draw.h.toFixed(2)}" preserveAspectRatio="none" clip-path="url(#${id}c${i})"/>`,
      );
    });
  }
  const guides = opts.guides
    ? `<rect x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" fill="none" stroke="#E0457B" stroke-width="2" stroke-dasharray="10 8"/>`
    : "";
  const bg = opts.transparent ? "" : `<rect x="0" y="0" width="${plan.width}" height="${plan.height}" fill="${plan.background}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" ${size} preserveAspectRatio="xMidYMid meet"><defs>${defs.join("")}</defs>${bg}${images.join("")}${plan.overlay}${guides}</svg>`;
}

export type { Geo };
