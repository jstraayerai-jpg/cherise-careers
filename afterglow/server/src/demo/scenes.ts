/**
 * The demonstration household's "photographs".
 *
 * They are drawn, not taken: flat cut-paper illustrations rendered from SVG at seed
 * time, so the whole product can be explored without a single real picture of a child.
 * Each scene also carries the analysis a careful person would have written for it, a
 * sentence about the moment in every supported language, and a caption — fixtures that
 * stand in for an AI provider in demonstration mode. No network, no assets, no fonts.
 */
import sharp from "sharp";
import type { Language, MediaAnalysis, Sharing } from "../../../shared/types.ts";

export interface DemoScene {
  /** Stable slug; stored as the media row's source_ref. */
  id: string;
  /** How long before "now" the photograph was taken. Fractions are fine. */
  daysAgo: number;
  /** Local hour of day it was taken (0–23.99). */
  hour: number;
  orientation: "portrait" | "landscape";
  /** The parent's own note, on some photographs. */
  note: string | null;
  favorite: boolean;
  sharing: Sharing;
  heldReason?: string;
  /** Set on a near-duplicate: the id of the scene it is a burst frame of. */
  burstOf?: string;
  /** Hand-written, as if a careful person had described the picture. */
  analysis: Omit<MediaAnalysis, "provider" | "model">;
  /** One sentence about this moment, usable inside a card message, per language. */
  lines: Record<Language, string>;
  /** A front-of-card caption (≤ 7 words) for a card led by this scene. */
  caption: Record<Language, string>;
}

// ───────────────────────────── drawing kit ─────────────────────────────

const C = {
  ivory: "#F4ECDF",
  cream: "#EBDFC9",
  sand: "#E3CFAA",
  wheat: "#D8BD8B",
  ochre: "#D0A04A",
  mustard: "#C28E2E",
  lemon: "#E4C452",
  orange: "#D98A3D",
  rust: "#C4702E",
  terracotta: "#B8624A",
  clay: "#CC8163",
  rose: "#E2B4A6",
  blush: "#EDCBBA",
  sage: "#A3B093",
  olive: "#7C8B63",
  moss: "#566548",
  forest: "#3F4F3C",
  mist: "#C9D6D8",
  dusty: "#93ABB6",
  blue: "#6C8A99",
  deep: "#3F5968",
  night: "#27353F",
  ink: "#2B2725",
  cocoa: "#5A4538",
  wood: "#A97C50",
  walnut: "#7A5638",
  white: "#FBF7EF",
  skin: "#EBC7A9",
  skin2: "#D6A680",
  hair: "#6B4F3A",
} as const;

type Pt = [number, number];

interface Kit {
  W: number;
  H: number;
  /** Deterministic random number in [0, 1), seeded by the picture's id. */
  r: () => number;
  defs: string[];
  uid: () => string;
}

const n = (v: number) => (Math.round(v * 10) / 10).toString();

export function demoSeed(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth closed (or open) curve through the given points — the scissors. */
function smooth(pts: Pt[], closed = true, k = 1 / 6): string {
  const len = pts.length;
  const at = (i: number): Pt => (closed ? pts[(i + len) % len] : pts[Math.max(0, Math.min(len - 1, i))]);
  let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 0; i < (closed ? len : len - 1); i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    d += `C${n(p1[0] + (p2[0] - p0[0]) * k)} ${n(p1[1] + (p2[1] - p0[1]) * k)} ${n(p2[0] - (p3[0] - p1[0]) * k)} ${n(p2[1] - (p3[1] - p1[1]) * k)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

const rect = (x: number, y: number, w: number, h: number, fill: string, rx = 0, extra = "") =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"${rx ? ` rx="${n(rx)}"` : ""}${extra}/>`;
const circ = (cx: number, cy: number, r: number, fill: string, extra = "") => `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}"${extra}/>`;
const ell = (cx: number, cy: number, rx: number, ry: number, fill: string, rot = 0, extra = "") =>
  `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}"${rot ? ` transform="rotate(${n(rot)} ${n(cx)} ${n(cy)})"` : ""}${extra}/>`;
const path = (d: string, fill: string, extra = "") => `<path d="${d}" fill="${fill}"${extra}/>`;
const blob = (pts: Pt[], fill: string, extra = "") => path(smooth(pts), fill, extra);
/** A thick round-ended stroke: arms, stems, ropes, rails. */
const stroke = (pts: Pt[], color: string, w: number, curved = false, extra = "") =>
  `<path d="${curved ? smooth(pts, false) : `M${pts.map((p) => `${n(p[0])} ${n(p[1])}`).join("L")}`}" fill="none" stroke="${color}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
const group = (content: string, transform: string, extra = "") => `<g transform="${transform}"${extra}>${content}</g>`;
const faint = (content: string, opacity: number) => `<g opacity="${opacity}">${content}</g>`;

/**
 * Lift a shape off the page with a paper shadow: the same shapes, inked and nudged,
 * laid underneath. (Two offset copies read as a soft edge without any blur filter,
 * which keeps a full set rendering in seconds.)
 */
function lift(content: string, strong = false): string {
  const shade = content
    .replace(/ (?:fill-|stroke-)?opacity="[^"]*"/g, "")
    .replace(/fill="(?!none)[^"]*"/g, `fill="${C.ink}"`)
    .replace(/stroke="(?!none)[^"]*"/g, `stroke="${C.ink}"`);
  const k = strong ? 1.7 : 1;
  return `<g opacity="0.07" transform="translate(${n(2 * k)} ${n(2.9 * k)})">${shade}</g><g opacity="0.12" transform="translate(${n(0.9 * k)} ${n(1.3 * k)})">${shade}</g>${content}`;
}

/** Ground, hills, water: everything below a wandering top edge. */
function land(k: Kit, pts: Pt[], fill: string): string {
  return path(`${smooth(pts, false)}L${k.W + 20} ${k.H + 20}L-20 ${k.H + 20}Z`, fill);
}

function stripes(k: Kit, a: string, b: string, w = 6, angle = 0): string {
  const id = k.uid();
  k.defs.push(
    `<pattern id="${id}" width="${2 * w}" height="${2 * w}" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})"><rect width="${2 * w}" height="${2 * w}" fill="${a}"/><rect width="${w}" height="${2 * w}" fill="${b}"/></pattern>`,
  );
  return `url(#${id})`;
}

function dots(k: Kit, bg: string, dot: string, step = 10, r = 1.6): string {
  const id = k.uid();
  k.defs.push(
    `<pattern id="${id}" width="${step}" height="${step}" patternUnits="userSpaceOnUse"><rect width="${step}" height="${step}" fill="${bg}"/><circle cx="${step / 4}" cy="${step / 4}" r="${r}" fill="${dot}"/><circle cx="${(step * 3) / 4}" cy="${(step * 3) / 4}" r="${r}" fill="${dot}"/></pattern>`,
  );
  return `url(#${id})`;
}

function checks(k: Kit, a: string, b: string, s = 12, angle = 0): string {
  const id = k.uid();
  k.defs.push(
    `<pattern id="${id}" width="${2 * s}" height="${2 * s}" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})"><rect width="${2 * s}" height="${2 * s}" fill="${a}"/><rect width="${s}" height="${s}" fill="${b}"/><rect x="${s}" y="${s}" width="${s}" height="${s}" fill="${b}"/></pattern>`,
  );
  return `url(#${id})`;
}

/** A simple painted wall tile, repeated. */
function tiles(k: Kit, bg: string, fg: string, s = 26): string {
  const id = k.uid();
  const h = s / 2;
  k.defs.push(
    `<pattern id="${id}" width="${s}" height="${s}" patternUnits="userSpaceOnUse"><rect width="${s}" height="${s}" fill="${bg}"/>` +
      `<circle cx="0" cy="0" r="${h * 0.62}" fill="${fg}"/><circle cx="${s}" cy="0" r="${h * 0.62}" fill="${fg}"/><circle cx="0" cy="${s}" r="${h * 0.62}" fill="${fg}"/><circle cx="${s}" cy="${s}" r="${h * 0.62}" fill="${fg}"/>` +
      `<path d="M${h} ${h * 0.45}L${h * 1.55} ${h}L${h} ${h * 1.55}L${h * 0.45} ${h}Z" fill="${fg}"/><rect width="${s}" height="${s}" fill="none" stroke="${fg}" stroke-opacity=".35" stroke-width=".6"/></pattern>`,
  );
  return `url(#${id})`;
}

function clip(k: Kit, d: string, content: string): string {
  const id = k.uid();
  k.defs.push(`<clipPath id="${id}"><path d="${d}"/></clipPath>`);
  return `<g clip-path="url(#${id})">${content}</g>`;
}

/** Scattered flecks: sand, grass, bubbles, fallen leaves. */
function flecks(k: Kit, count: number, area: [number, number, number, number], color: string, rMin: number, rMax: number, opacity = 1): string {
  let out = "";
  for (let i = 0; i < count; i++) {
    out += `<circle cx="${n(area[0] + k.r() * area[2])}" cy="${n(area[1] + k.r() * area[3])}" r="${n(rMin + k.r() * (rMax - rMin))}"/>`;
  }
  return `<g fill="${color}" opacity="${opacity}">${out}</g>`;
}

/** Fallen or hanging leaves: little turned ellipses in a few colours. */
function leaves(k: Kit, count: number, area: [number, number, number, number], colors: string[], rx = 5, ry = 2.4): string {
  let out = "";
  for (let i = 0; i < count; i++) {
    out += ell(area[0] + k.r() * area[2], area[1] + k.r() * area[3], rx * (0.7 + k.r() * 0.6), ry * (0.7 + k.r() * 0.6), colors[Math.floor(k.r() * colors.length)], k.r() * 180);
  }
  return out;
}

type Pose = "sit" | "sitBack" | "sitSide" | "crawl" | "tummy" | "lie" | "stand";
type Face = "none" | "smile" | "sleep" | "oh" | "frown";
type Hat = { kind: "beanie" | "sun"; color: string; trim?: string };

interface Figure {
  x: number;
  y: number;
  s?: number;
  pose: Pose;
  suit: string;
  /** Sleeves and legs, when they differ from the body. */
  limbs?: string;
  socks?: string;
  hair?: string;
  flip?: boolean;
  rot?: number;
  /** Deliberately almost nothing: two dots and a curve at most. */
  face?: Face;
  hat?: Hat;
  bib?: string;
}

const R = 11.5; // head radius in figure units

/** A head: a paper circle, a scrap of hair, and at most two dots and a curve. */
function headShapes(hx: number, hy: number, facing: "front" | "back" | "right", o: { face?: Face; hat?: Hat; hair?: string }): string {
  const hair = o.hair ?? C.hair;
  const skin = C.skin;
  const dot = (x: number, y: number) => circ(x, y, 1.15, C.ink);
  let g = circ(hx, hy, R, skin);
  if (facing === "front") {
    g += circ(hx - R + 0.2, hy + 1, 2.4, skin) + circ(hx + R - 0.2, hy + 1, 2.4, skin);
    if (!o.hat) g += path(`M${n(hx - 10.4)} ${n(hy - 5)}A${R} ${R} 0 0 1 ${n(hx + 10.4)} ${n(hy - 5)}Q${n(hx + 5)} ${n(hy - 9.5)} ${n(hx)} ${n(hy - 8)}Q${n(hx - 6)} ${n(hy - 9.5)} ${n(hx - 10.4)} ${n(hy - 5)}Z`, hair);
  } else if (facing === "back") {
    g += circ(hx - R + 0.2, hy + 1.5, 2.4, skin) + circ(hx + R - 0.2, hy + 1.5, 2.4, skin);
    g += path(`M${n(hx - R)} ${n(hy)}A${R} ${R} 0 0 1 ${n(hx + R)} ${n(hy)}Q${n(hx + 9)} ${n(hy + 8.5)} ${n(hx)} ${n(hy + 9)}Q${n(hx - 9)} ${n(hy + 8.5)} ${n(hx - R)} ${n(hy)}Z`, hair);
  } else {
    g += circ(hx + R - 0.6, hy + 1.4, 1.7, skin);
    if (!o.hat) g += path(`M${n(hx - 11.2)} ${n(hy + 2.5)}A${R} ${R} 0 0 1 ${n(hx + 5.5)} ${n(hy - 10.2)}Q${n(hx - 0.5)} ${n(hy - 8)} ${n(hx - 4)} ${n(hy - 3.5)}Q${n(hx - 7.5)} ${n(hy + 0.5)} ${n(hx - 11.2)} ${n(hy + 2.5)}Z`, hair);
    g += circ(hx - 3, hy + 1.5, 2.3, C.skin2, ' opacity=".55"');
  }
  if (o.hat?.kind === "beanie") {
    g += path(`M${n(hx - R - 0.6)} ${n(hy - 1.5)}A${n(R + 0.6)} ${n(R + 1.6)} 0 0 1 ${n(hx + R + 0.6)} ${n(hy - 1.5)}Z`, o.hat.color);
    g += rect(hx - R - 1.2, hy - 4.2, 2 * R + 2.4, 4.6, o.hat.trim ?? o.hat.color, 2.2) + circ(hx, hy - R - 2.6, 3.4, o.hat.trim ?? o.hat.color);
  } else if (o.hat?.kind === "sun") {
    g += ell(hx, hy - 5.5, R + 9, 4.4, o.hat.color) + path(`M${n(hx - R + 1)} ${n(hy - 5.5)}A${n(R - 1)} ${n(R + 1)} 0 0 1 ${n(hx + R - 1)} ${n(hy - 5.5)}Z`, o.hat.color);
    if (o.hat.trim) g += rect(hx - R + 1, hy - 8.4, 2 * R - 2, 2.6, o.hat.trim);
  }
  const face = o.face ?? "none";
  if (facing === "front" && face !== "none") {
    if (face === "sleep") g += stroke([[hx - 6, hy + 1], [hx - 4, hy + 2.2], [hx - 2, hy + 1]], C.ink, 0.9, true) + stroke([[hx + 2, hy + 1], [hx + 4, hy + 2.2], [hx + 6, hy + 1]], C.ink, 0.9, true);
    else g += dot(hx - 4, hy + 1) + dot(hx + 4, hy + 1);
    if (face === "oh") g += circ(hx, hy + 5.8, 1.6, C.ink);
    else if (face === "frown") g += stroke([[hx - 2.8, hy + 6.6], [hx, hy + 5.2], [hx + 2.8, hy + 6.6]], C.ink, 0.9, true);
    else g += stroke([[hx - 2.8, hy + 5], [hx, hy + 6.6], [hx + 2.8, hy + 5]], C.ink, 0.9, true);
  } else if (facing === "right" && face !== "none") {
    g += face === "sleep" ? stroke([[hx + 3.5, hy], [hx + 5.5, hy + 1.2], [hx + 7.5, hy]], C.ink, 0.9, true) : dot(hx + 6, hy);
    g += stroke([[hx + 5.5, hy + 5.2], [hx + 7.6, hy + 6.2], [hx + 9.4, hy + 4.8]], C.ink, 0.9, true);
  }
  return g;
}

/** A head on its own, at any size — for close crops and for children held in arms. */
function head(o: { x: number; y: number; r: number; facing?: "front" | "back" | "right"; face?: Face; hat?: Hat; hair?: string; rot?: number; flip?: boolean }): string {
  const s = o.r / R;
  return group(headShapes(0, 0, o.facing ?? "front", o), `translate(${n(o.x)} ${n(o.y)}) rotate(${o.rot ?? 0}) scale(${n(o.flip ? -s : s)} ${n(s)})`);
}

/** The child: a round head and soft paper shapes. Never a likeness. */
function baby(o: Figure): string {
  const suit = o.suit;
  const limb = o.limbs ?? suit;
  const sock = o.socks ?? C.skin;
  const skin = C.skin;
  let g = "";
  let at: Pt = [0, -43];
  let facing: "front" | "back" | "right" = "front";
  switch (o.pose) {
    case "sit":
    case "sitBack": {
      g += ell(-12, -5, 11, 6, limb, -18) + ell(12, -5, 11, 6, limb, 18) + circ(-22, -2.4, 4.2, sock) + circ(22, -2.4, 4.2, sock);
      g += blob([[-12, -4], [-13, -20], [-8, -31], [0, -33], [8, -31], [13, -20], [12, -4], [0, -1]], suit);
      g += ell(-14.5, -19, 4.6, 10, limb, 18) + ell(14.5, -19, 4.6, 10, limb, -18) + circ(-17.5, -10, 3.4, skin) + circ(17.5, -10, 3.4, skin);
      facing = o.pose === "sit" ? "front" : "back";
      break;
    }
    case "sitSide": {
      g += ell(10, -5, 12, 5.5, limb, -6);
      g += blob([[-11, -3], [-13, -17], [-8, -29], [2, -32], [9, -26], [11, -14], [9, -3], [0, -1]], suit);
      g += ell(13, -4.5, 13, 5.8, limb, 4) + circ(26, -3.6, 4.2, sock);
      g += ell(11, -19, 10, 4.4, limb, -12) + circ(21, -21, 3.4, skin);
      at = [3, -42];
      facing = "right";
      break;
    }
    case "crawl": {
      g += ell(17, -9, 4.2, 9, limb, 8) + ell(-9, -6, 6, 8.5, limb, 12);
      g += ell(0, -17, 18, 10.5, suit, -7);
      g += ell(-13, -8, 6.5, 9.5, limb, 18) + ell(-20, -3, 8.5, 4.2, limb) + circ(-28, -3.2, 3.8, sock);
      g += ell(12, -9, 4.6, 9.5, limb, -4) + circ(12.6, -0.6, 3.5, skin);
      at = [23, -27];
      facing = "right";
      break;
    }
    case "tummy": {
      g += ell(-22, -5.5, 10, 4.6, limb, -6) + circ(-32, -8.2, 3.8, sock);
      g += ell(-2, -8, 19, 8, suit, -4);
      g += ell(15, -3.8, 9.5, 3.6, limb) + circ(25, -3.6, 3.4, skin);
      at = [20, -21];
      facing = "right";
      break;
    }
    case "lie": {
      g += ell(-8, 22, 5.5, 11, limb, 14) + ell(8, 22, 5.5, 11, limb, -14) + circ(-11.5, 33, 4, sock) + circ(11.5, 33, 4, sock);
      g += ell(-17, -8, 10, 4.6, limb, 28) + ell(17, -8, 10, 4.6, limb, -28) + circ(-26, -13, 3.4, skin) + circ(26, -13, 3.4, skin);
      g += blob([[-12, 14], [-13, -2], [-8, -13], [0, -15], [8, -13], [13, -2], [12, 14], [0, 18]], suit);
      at = [0, -25];
      break;
    }
    case "stand": {
      g += ell(6, -9.5, 4.6, 10, limb, -10) + ell(8.5, -0.8, 5, 2.6, sock);
      g += ell(-3, -9.5, 4.8, 10, limb, 8) + ell(-3.5, -0.8, 5, 2.6, sock);
      g += blob([[-9, -16], [-10, -30], [-5, -40], [4, -41], [10, -33], [10, -18], [1, -13]], suit);
      g += ell(13, -34, 10, 4.2, limb, -28) + circ(22, -39, 3.4, skin);
      at = [3, -52];
      facing = "right";
      break;
    }
  }
  if (o.bib) g += path(`M${n(at[0] - 8)} ${n(at[1] + 9)}A8 9 0 0 0 ${n(at[0] + 8)} ${n(at[1] + 9)}Z`, o.bib);
  g += headShapes(at[0], at[1], facing, o);
  const s = o.s ?? 1;
  return lift(group(g, `translate(${n(o.x)} ${n(o.y)}) rotate(${o.rot ?? 0}) scale(${o.flip ? -s : s} ${s})`));
}

/** A grown-up's arm reaching into the frame: sleeve and hand. */
function arm(pts: Pt[], w: number, sleeve: string, skin: string = C.skin2): string {
  const end = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const len = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1;
  const hand: Pt = [end[0] + ((end[0] - prev[0]) / len) * w * 0.42, end[1] + ((end[1] - prev[1]) / len) * w * 0.42];
  return lift(stroke(pts, sleeve, w, true) + circ(hand[0], hand[1], w * 0.5, skin));
}

/** A grown-up seen from behind, feet at (x, y). Usually cropped by the frame. */
function grownUp(o: { x: number; y: number; s: number; coat: string; legs: string; hair: string; bun?: boolean; long?: boolean }): string {
  let g = rect(-10.5, -50, 9.5, 52, o.legs, 4) + rect(1, -50, 9.5, 52, o.legs, 4);
  g += ell(-18.5, -78, 5.2, 23, o.coat, 5) + ell(18.5, -78, 5.2, 23, o.coat, -5);
  g += blob([[-15, -47], [-17, -84], [-11, -104], [0, -108], [11, -104], [17, -84], [15, -47], [0, -44]], o.coat);
  g += rect(-4, -114, 8, 9, C.skin2) + circ(0, -120, 11.5, C.skin2) + circ(0, -121.6, 11.9, o.hair);
  if (o.bun) g += circ(0, -134, 5.4, o.hair);
  if (o.long) g += blob([[-12, -122], [-13, -104], [-6, -96], [6, -96], [13, -104], [12, -122]], o.hair);
  return lift(group(g, `translate(${n(o.x)} ${n(o.y)}) scale(${o.s})`));
}

/** A child carried on the hip, seen from behind, with the grown-up's arm around them. */
function onHip(o: { x: number; y: number; s: number; suit: string; limbs: string; sock: string; hat?: Hat; face?: Face; facing?: "back" | "front"; armColor: string; flip?: boolean }): string {
  let c = blob([[-20, 14], [-24, -12], [-14, -30], [4, -30], [14, -12], [12, 16], [-4, 22]], o.suit) + ell(-25, 22, 8, 15, o.limbs, 14) + circ(-29, 38, 6, o.sock);
  c += head({ x: -4, y: -46, r: 18, facing: o.facing ?? "back", hat: o.hat, face: o.face });
  const a = stroke([[18, 10], [0, 26], [-20, 18]], o.armColor, 16, true) + circ(-25, 16, 7.6, C.skin2);
  return group(lift(c) + lift(a), `translate(${n(o.x)} ${n(o.y)}) scale(${o.flip ? -o.s : o.s} ${o.s})`);
}

function dog(o: { x: number; y: number; s: number; coat: string; ear: string; flip?: boolean }): string {
  let g = stroke([[-28, -10], [-37, -15], [-41, -24]], o.coat, 4.4, true);
  g += ell(-18, -4.5, 10.5, 5.2, o.coat) + ell(0, -9.5, 30, 10.5, o.coat) + ell(25, -2.6, 10.5, 3.3, o.coat);
  g += circ(30, -14, 10.8, o.coat) + ell(39.5, -10.5, 6.8, 5, C.cream) + circ(45, -11.6, 1.9, C.ink) + circ(33, -16.4, 1.15, C.ink);
  g += ell(24, -16, 5, 9.6, o.ear, 24);
  return lift(group(g, `translate(${n(o.x)} ${n(o.y)}) scale(${o.flip ? -o.s : o.s} ${o.s})`));
}

function pigeon(x: number, y: number, s: number, body: string, flip = false): string {
  const g = stroke([[-2, 0], [-2, 6]], C.terracotta, 1.2) + stroke([[3, 0], [3, 6]], C.terracotta, 1.2) + path("M-9 -6L-22 -2L-10 -1Z", C.deep) + ell(0, -6, 11, 7, body, -8) + circ(9, -13, 4.8, C.deep) + path("M13 -14L18.5 -12.6L13 -11.4Z", C.ochre) + ell(-2, -6.5, 6.5, 3.6, C.mist, -14);
  return lift(group(g, `translate(${n(x)} ${n(y)}) scale(${flip ? -s : s} ${s})`));
}

/** A potted plant with a handful of paper leaves. */
function plant(k: Kit, x: number, y: number, s: number, pot: string, leaf: string, count = 7): string {
  let g = "";
  for (let i = 0; i < count; i++) {
    const a = -150 + (i * 120) / (count - 1) + (k.r() - 0.5) * 12;
    const len = 26 + k.r() * 16;
    const rad = (a * Math.PI) / 180;
    const tx = Math.cos(rad) * len;
    const ty = Math.sin(rad) * len - 20;
    g += stroke([[0, -18], [tx * 0.5, ty * 0.6 - 6], [tx, ty]], leaf, 1.6, true);
    g += ell(tx, ty, 11, 5, leaf, a);
  }
  g += path("M-11 -20L11 -20L8.5 0L-8.5 0Z", pot) + rect(-12.5, -23, 25, 5, pot, 1.5);
  return lift(group(g, `translate(${n(x)} ${n(y)}) scale(${s})`));
}

function tree(x: number, y: number, s: number, trunk: string, crown: string, crown2?: string): string {
  let g = rect(-4, -62, 8, 64, trunk, 2);
  g += blob([[-34, -70], [-30, -100], [-8, -118], [18, -112], [36, -90], [30, -66], [4, -56], [-20, -58]], crown);
  if (crown2) g += blob([[-6, -84], [6, -104], [26, -98], [28, -78], [10, -68]], crown2);
  return lift(group(g, `translate(${n(x)} ${n(y)}) scale(${s})`));
}

function cloud(x: number, y: number, s: number, fill: string): string {
  return group(ell(0, 0, 26, 9, fill) + ell(-12, -6, 13, 9, fill) + ell(8, -9, 16, 11, fill), `translate(${n(x)} ${n(y)}) scale(${s})`);
}

function windowPane(x: number, y: number, w: number, h: number, frame: string, glass: string, cols = 2, rows = 2, inner = ""): string {
  let g = rect(x - 5, y - 5, w + 10, h + 10, frame, 2) + rect(x, y, w, h, glass) + inner;
  for (let i = 1; i < cols; i++) g += rect(x + (w * i) / cols - 1.6, y, 3.2, h, frame);
  for (let i = 1; i < rows; i++) g += rect(x, y + (h * i) / rows - 1.6, w, 3.2, frame);
  g += rect(x - 9, y + h + 4, w + 18, 5, frame, 1.5);
  return g;
}

/** Waves as loose pale strokes across a band of water. */
function waves(k: Kit, y0: number, y1: number, color: string, rows = 4, opacity = 0.7): string {
  let g = "";
  for (let i = 0; i < rows; i++) {
    const y = y0 + ((y1 - y0) * (i + 0.5)) / rows;
    let x = -20 + k.r() * 60;
    while (x < k.W) {
      const len = 30 + k.r() * 50;
      g += stroke([[x, y], [x + len * 0.33, y - 2.2], [x + len * 0.66, y + 1.6], [x + len, y - 0.6]], color, 1.3 + i * 0.35, true);
      x += len + 26 + k.r() * 60;
    }
  }
  return faint(g, opacity);
}

function planks(y0: number, y1: number, w: number, color: string, step = 20): string {
  let g = "";
  for (let y = y0 + step; y < y1; y += step) g += rect(0, y, w, 1.2, color);
  return faint(g, 0.45);
}

/** A heap of round fruit, a few rows deep. */
function pile(k: Kit, x: number, y: number, cols: number, rows: number, r: number, fill: string): string {
  let g = "";
  for (let row = 0; row < rows; row++) {
    for (let c = 0; c < cols - (row % 2); c++) {
      g += circ(x + r + c * r * 1.92 + (row % 2) * r * 0.96 + (k.r() - 0.5) * 2, y - row * r * 1.5 + (k.r() - 0.5) * 1.6, r, fill);
    }
  }
  return g;
}

// ───────────────────────────── the pictures ─────────────────────────────

type Painter = (k: Kit) => string;

const PAINTERS: Record<string, { o: "p" | "l"; paint: Painter; blur?: number }> = {
  // Late-autumn beach, seen from behind: a small bundled figure facing a big sea.
  "sea-first": {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.mist) + rect(0, 96, 300, 60, "#D6DEDC") + circ(214, 92, 30, C.ivory, ' opacity=".9"');
      g += rect(0, 150, 300, 96, C.blue) + rect(0, 150, 300, 22, C.deep, 0, ' opacity=".55"') + waves(k, 176, 240, C.ivory, 4, 0.6);
      g += land(k, [[-20, 246], [40, 238], [110, 247], [190, 236], [260, 246], [320, 240]], C.ivory);
      g += land(k, [[-20, 258], [60, 250], [140, 262], [230, 250], [320, 258]], C.sand);
      g += flecks(k, 150, [0, 262, 300, 138], C.wheat, 0.6, 1.8, 0.9) + flecks(k, 40, [0, 270, 300, 130], C.walnut, 0.4, 1, 0.35);
      for (let i = 0; i < 6; i++) g += ell(246 - i * 19, 392 - i * 9, 4.6, 2.6, C.wheat, -28 + (i % 2) * 20);
      g += baby({ x: 118, y: 338, s: 1.75, pose: "sitBack", suit: C.ochre, limbs: C.mustard, socks: C.cocoa, hat: { kind: "beanie", color: C.terracotta, trim: C.clay } });
      return g;
    },
  },

  // At the water's edge in a grown-up's arms, both looking out.
  "sea-held": {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, "#D3DDDD") + rect(0, 0, 400, 44, C.mist);
      g += rect(0, 92, 400, 150, C.dusty) + rect(0, 92, 400, 30, C.blue) + waves(k, 126, 232, C.white, 5, 0.75);
      g += land(k, [[-20, 236], [70, 228], [170, 240], [280, 226], [420, 238]], C.ivory) + land(k, [[-20, 250], [100, 242], [240, 254], [420, 244]], C.wheat);
      g += flecks(k, 70, [0, 252, 400, 48], C.sand, 0.6, 1.6, 0.9);
      g += stroke([[60, 52], [70, 46], [80, 52]], C.deep, 1.6, true) + stroke([[98, 34], [106, 29], [114, 34]], C.deep, 1.4, true) + stroke([[36, 30], [42, 26], [48, 30]], C.deep, 1.2, true);
      g += grownUp({ x: 268, y: 372, s: 1.78, coat: C.forest, legs: C.night, hair: C.cocoa, bun: true });
      g += onHip({ x: 222, y: 196, s: 1, suit: C.ochre, limbs: C.mustard, sock: C.cocoa, hat: { kind: "beanie", color: C.terracotta, trim: C.clay }, armColor: C.forest });
      return g;
    },
  },

  // Upright beside the sofa, nobody holding on — and the photograph is soft.
  "sofa-stand": {
    o: "p",
    blur: 8,
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.blush) + rect(0, 300, 300, 100, C.wheat) + planks(300, 400, 300, C.wood) + rect(0, 294, 300, 7, C.ivory);
      g += lift(rect(36, 62, 62, 80, C.ivory, 1.5) + rect(43, 69, 48, 66, C.rose) + circ(67, 96, 14, C.terracotta) + rect(43, 112, 48, 23, C.sage));
      g += lift(rect(232, 56, 3, 130, C.ink) + path("M210 56L258 56L248 22L220 22Z", C.ochre));
      g += lift(rect(132, 196, 200, 104, C.sage, 16) + rect(118, 236, 44, 84, C.olive, 14) + rect(150, 252, 180, 58, C.olive, 10)) + lift(rect(190, 214, 70, 46, stripes(k, C.ivory, C.terracotta, 5, 90), 8));
      g += rect(140, 318, 12, 12, C.walnut) + lift(rect(40, 356, 22, 22, C.ochre, 2) + rect(58, 344, 20, 20, C.dusty, 2));
      g += baby({ x: 96, y: 350, s: 2.05, pose: "stand", suit: stripes(k, C.ivory, C.deep, 2.2, 90), limbs: C.deep, socks: C.ivory, face: "smile" });
      return g;
    },
  },

  // Breakfast in the high chair: bowl, banana, a bib that has seen things.
  breakfast: {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, C.ivory) + rect(0, 0, 400, 132, tiles(k, C.white, C.dusty, 30)) + rect(0, 130, 400, 5, C.dusty);
      g += lift(windowPane(26, 20, 96, 84, C.white, "#F2DFA6", 2, 2));
      g += lift(rect(306, 62, 76, 5, C.walnut, 2) + rect(316, 40, 15, 22, C.terracotta, 2) + rect(337, 30, 13, 32, C.sage, 2) + circ(366, 51, 10, C.ochre));
      g += lift(rect(132, 92, 150, 190, C.cream, 26));
      // the child, close
      let c = blob([[150, 300], [152, 226], [178, 196], [236, 196], [262, 226], [264, 300]], C.sage) + ell(150, 250, 14, 34, C.sage, 16) + ell(264, 250, 14, 34, C.sage, -16);
      c += path("M176 198A31 40 0 0 0 238 198Z", C.terracotta) + head({ x: 207, y: 154, r: 43, face: "smile" });
      g += lift(c);
      g += lift(rect(84, 258, 252, 60, C.white, 22));
      g += lift(ell(150, 264, 40, 14, C.dusty) + ell(150, 259, 33, 9.5, C.ochre));
      g += lift(stroke([[250, 270], [292, 256], [314, 262]], C.lemon, 11, true) + circ(315, 262, 3, C.walnut) + circ(249, 270, 2.4, C.walnut));
      g += flecks(k, 10, [100, 270, 220, 22], C.ochre, 1.6, 3.6, 0.9) + circ(190, 206, 3.2, C.ochre) + circ(222, 214, 2.4, C.ochre);
      g += lift(circ(276, 214, 9, C.skin) + stroke([[278, 208], [296, 176]], C.white, 4.4) + ell(299, 170, 8, 5.4, C.white, -58));
      return g;
    },
  },

  // Nose to nose with the dog on the living-room rug.
  "dog-rug": {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.sage) + rect(0, 262, 300, 138, C.wheat) + planks(262, 400, 300, C.wood, 22) + rect(0, 256, 300, 7, C.ivory);
      g += lift(rect(182, 44, 78, 100, C.ivory, 1.5) + rect(190, 52, 62, 84, C.cream) + blob([[200, 124], [208, 92], [222, 76], [238, 96], [244, 124]], C.terracotta) + circ(232, 68, 8, C.ochre));
      g += plant(k, 52, 262, 1.5, C.terracotta, C.forest, 8);
      g += lift(ell(150, 338, 168, 46, C.terracotta) + ell(150, 338, 148, 37, C.ivory) + ell(150, 338, 138, 32, C.clay));
      g += dog({ x: 214, y: 344, s: 1.5, coat: C.ochre, ear: C.walnut, flip: true });
      g += baby({ x: 84, y: 346, s: 1.7, pose: "tummy", suit: C.ivory, limbs: C.dusty, socks: C.dusty, face: "smile" });
      return g;
    },
  },

  // Rain on the glass; watching it from the window seat.
  "rain-window": {
    o: "p",
    paint: (k) => {
      let view = rect(22, 150, 256, 124, C.dusty);
      view += path("M22 214L60 186L96 210L132 176L176 206L214 182L278 216L278 274L22 274Z", C.blue) + path("M22 238L70 220L120 240L170 218L226 236L278 222L278 274L22 274Z", C.deep);
      view += rect(84, 166, 10, 30, C.deep) + rect(196, 160, 12, 34, C.deep);
      let rain = "";
      for (let i = 0; i < 46; i++) {
        const x = 24 + k.r() * 250;
        const y = 24 + k.r() * 230;
        const len = 8 + k.r() * 16;
        rain += `<path d="M${n(x)} ${n(y)}l${n(-len * 0.22)} ${n(len)}"/>`;
      }
      let g = rect(0, 0, 300, 400, C.deep) + lift(windowPane(22, 18, 256, 256, C.ivory, C.mist, 2, 2, view)) + `<g stroke="${C.white}" stroke-width="1.3" stroke-linecap="round" opacity=".75" fill="none">${rain}</g>`;
      g += lift(blob([[250, -10], [310, -10], [310, 330], [272, 322], [262, 210], [270, 100]], C.rose)) + rect(0, 300, 300, 100, C.ivory) + rect(0, 296, 300, 8, C.cream);
      g += lift(rect(182, 300, 96, 26, stripes(k, C.ochre, C.cream, 5, 90), 9));
      g += baby({ x: 112, y: 372, s: 2.2, pose: "sitBack", suit: C.mustard, limbs: C.ochre, socks: C.ivory });
      return g;
    },
  },

  // Bath time (held for the parent to check).
  bath: {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, checks(k, C.white, C.mist, 20)) + rect(0, 214, 400, 86, C.dusty);
      g += lift(rect(308, 0, 62, 132, C.rose, 3) + rect(308, 96, 62, 8, C.clay));
      g += lift(rect(36, 150, 328, 122, C.white, 46)) + rect(54, 162, 292, 60, C.mist, 30);
      g += lift(ell(176, 210, 30, 16, C.skin) + head({ x: 176, y: 174, r: 26, face: "smile" }));
      for (let i = 0; i < 26; i++) g += circ(70 + k.r() * 262, 196 + k.r() * 26, 7 + k.r() * 11, C.white, ` opacity="${n(0.82 + k.r() * 0.18)}"`);
      g += lift(ell(286, 194, 17, 12, C.ochre) + circ(298, 180, 9.5, C.ochre) + path("M306 180L316 183L306 186Z", C.terracotta) + circ(300, 178, 1.3, C.ink));
      g += rect(36, 222, 328, 50, C.white, 24) + flecks(k, 14, [60, 60, 240, 80], C.white, 2, 5, 0.8);
      return g;
    },
  },

  // The last book of the day, by lamplight.
  bedtime: {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, C.night) + circ(86, 84, 96, C.deep, ' opacity=".55"') + circ(86, 84, 58, C.ochre, ' opacity=".35"');
      g += lift(rect(82, 96, 4, 80, C.ink) + path("M56 96L116 96L104 54L68 54Z", C.ochre) + rect(60, 172, 48, 8, C.walnut, 2));
      g += lift(windowPane(286, 26, 74, 92, C.deep, "#1E2A33", 2, 2, circ(338, 52, 11, C.cream))) + flecks(k, 9, [290, 30, 66, 84], C.cream, 0.6, 1.2, 0.8);
      g += lift(rect(-10, 178, 420, 132, C.cream, 10)) + rect(-10, 214, 420, 100, dots(k, C.terracotta, C.clay, 14, 2));
      g += lift(rect(250, 150, 130, 60, C.ivory, 22));
      g += lift(blob([[116, 302], [114, 258], [128, 232], [150, 228], [172, 232], [186, 258], [184, 302]], C.sage) + head({ x: 150, y: 210, r: 25, facing: "back" }));
      g += lift(path("M196 196L262 180L330 196L330 262L262 248L196 262Z", C.ivory) + rect(260.6, 180, 2.8, 68, C.wheat));
      g += circ(232, 216, 11, C.ochre) + path("M286 232L304 204L322 232Z", C.terracotta) + rect(280, 232, 44, 3, C.sage) + stroke([[206, 240], [226, 236], [250, 240]], C.dusty, 2, true);
      g += arm([[392, 288], [350, 262], [330, 240]], 20, C.rose) + arm([[230, 310], [206, 276], [198, 252]], 20, C.rose);
      return g;
    },
  },

  // Saturday market: oranges within reach.
  market: {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, C.cream) + rect(0, 0, 400, 50, stripes(k, C.terracotta, C.ivory, 16));
      for (let i = 0; i < 14; i++) g += circ(i * 32, 50, 16, i % 2 ? C.ivory : C.terracotta);
      g += rect(0, 170, 400, 130, C.wheat);
      g += lift(rect(40, 92, 70, 34, C.ivory, 2) + rect(73, 126, 4, 46, C.walnut) + stroke([[52, 104], [98, 104]], C.terracotta, 3) + stroke([[52, 114], [84, 114]], C.ink, 2));
      g += lift(pile(k, 20, 198, 7, 3, 10, C.orange) + rect(12, 198, 146, 96, C.wood, 3) + rect(12, 224, 146, 5, C.walnut) + rect(12, 258, 146, 5, C.walnut));
      g += lift(pile(k, 166, 216, 5, 3, 9, C.lemon) + rect(160, 216, 100, 82, C.wood, 3) + rect(160, 240, 100, 5, C.walnut) + rect(160, 270, 100, 5, C.walnut));
      g += leaves(k, 6, [26, 168, 120, 16], [C.moss, C.olive], 7, 3);
      g += lift(blob([[236, 330], [232, 130], [262, 30], [330, -20], [420, -10], [420, 330]], C.deep));
      g += lift(ell(290, 252, 11, 22, C.ochre, 12) + ell(352, 252, 11, 22, C.ochre, -12) + circ(286, 274, 8, C.ivory) + circ(356, 274, 8, C.ivory));
      g += lift(rect(270, 96, 104, 150, C.sage, 26) + stroke([[284, 104], [300, -10]], C.olive, 13) + stroke([[360, 104], [374, -10]], C.olive, 13));
      g += lift(head({ x: 322, y: 100, r: 30, face: "smile" }));
      g += lift(stroke([[284, 156], [252, 180], [228, 186]], C.ochre, 14, true) + circ(222, 187, 7.4, C.skin)) + lift(circ(210, 184, 11, C.orange));
      return g;
    },
  },

  // Building a tower: four blocks so far.
  blocks: {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.dusty) + rect(0, 214, 300, 186, C.ivory) + rect(0, 208, 300, 8, C.white);
      g += lift(rect(150, 96, 124, 5, C.walnut, 2) + rect(160, 62, 11, 34, C.terracotta, 1) + rect(173, 54, 10, 42, C.ochre, 1) + rect(185, 66, 13, 30, C.ivory, 1) + rect(200, 58, 10, 38, C.sage, 1) + circ(246, 80, 15, C.rose));
      g += lift(rect(36, 46, 64, 84, C.ivory, 1.5) + rect(43, 53, 50, 70, C.blush) + path("M52 110Q68 62 84 110Z", C.deep));
      g += lift(rect(14, 270, 272, 112, dots(k, C.cream, C.rose, 16, 2.2), 14));
      const B = (x: number, y: number, c: string, s = 27) => rect(x, y, s, s, c, 3);
      g += lift(B(192, 309, C.terracotta) + B(189, 282, C.ochre) + B(194, 255, C.sage) + B(190, 228, C.deep));
      g += lift(B(238, 336, C.ochre, 24)) + lift(path("M34 362L50 334L66 362Z", C.sage)) + lift(circ(250, 300, 11, C.terracotta));
      g += baby({ x: 108, y: 344, s: 2.3, pose: "sitSide", suit: C.clay, limbs: C.terracotta, socks: C.ivory, face: "smile" });
      return g;
    },
  },

  // A walk under the last of the leaves.
  stroller: {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, C.mist) + land(k, [[-20, 152], [80, 134], [200, 148], [320, 130], [420, 144]], C.sage);
      g += tree(54, 216, 1.3, C.walnut, C.terracotta, C.clay) + tree(346, 210, 1.5, C.cocoa, C.ochre, C.mustard) + tree(206, 186, 0.8, C.walnut, C.clay);
      g += land(k, [[-20, 214], [100, 206], [240, 216], [420, 204]], C.wheat) + land(k, [[-20, 250], [140, 240], [300, 252], [420, 242]], C.sand);
      g += leaves(k, 46, [0, 216, 400, 84], [C.terracotta, C.ochre, C.rust, C.clay], 5.5, 2.8) + leaves(k, 12, [0, 30, 400, 150], [C.terracotta, C.ochre, C.rust], 5, 2.6);
      let s = circ(150, 262, 18, C.ink) + circ(150, 262, 7, C.cream) + circ(236, 262, 18, C.ink) + circ(236, 262, 7, C.cream);
      s += stroke([[150, 262], [180, 226]], C.ink, 3.4) + stroke([[236, 262], [208, 226]], C.ink, 3.4) + stroke([[246, 208], [274, 168], [292, 166]], C.ink, 3.6, true);
      s += head({ x: 214, y: 182, r: 17, facing: "right", face: "smile", hat: { kind: "beanie", color: C.ochre, trim: C.mustard } });
      s += path("M138 228L250 228L240 196Q194 186 144 196Z", C.deep) + path("M144 200A54 54 0 0 1 198 146L198 200Z", C.night) + rect(196, 190, 48, 14, C.rose, 6);
      g += lift(s) + arm([[414, 148], [336, 156], [300, 165]], 17, C.terracotta);
      return g;
    },
  },

  // Under the lemon tree in a grandparent's garden.
  "lemon-tree": {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.white) + rect(0, 0, 300, 34, C.terracotta);
      for (let i = 0; i < 13; i++) g += circ(i * 25, 34, 12.5, C.clay);
      g += lift(rect(194, 92, 74, 100, C.deep, 2) + rect(200, 98, 29, 88, C.blue) + rect(233, 98, 29, 88, C.blue));
      for (let i = 0; i < 7; i++) g += rect(203, 106 + i * 12, 23, 2, C.deep) + rect(236, 106 + i * 12, 23, 2, C.deep);
      g += rect(0, 250, 300, 150, C.sage) + land(k, [[-20, 266], [80, 256], [180, 268], [320, 258]], C.olive) + flecks(k, 90, [0, 268, 300, 132], C.moss, 0.8, 1.8, 0.7) + flecks(k, 26, [0, 272, 300, 128], C.lemon, 1, 2, 0.8);
      let t = stroke([[30, 300], [40, 222], [66, 156], [58, 96]], C.walnut, 9, true) + stroke([[60, 172], [108, 136], [150, 126]], C.walnut, 5, true) + stroke([[56, 124], [22, 96]], C.walnut, 4, true);
      t += leaves(k, 34, [-12, 44, 186, 126], [C.olive, C.moss, C.forest, C.moss], 14, 6.4);
      for (const [x, y] of [[36, 150], [84, 116], [122, 162], [150, 108], [14, 108], [96, 70], [60, 190]] as Pt[]) t += ell(x, y, 8, 10, C.lemon, 18);
      g += lift(t) + lift(path("M222 270L262 270L256 312L228 312Z", C.terracotta) + rect(219, 264, 46, 8, C.clay, 2)) + leaves(k, 7, [224, 238, 36, 30], [C.forest, C.moss], 9, 4);
      g += baby({ x: 146, y: 356, s: 2.15, pose: "sit", suit: C.ivory, limbs: stripes(k, C.ivory, C.terracotta, 2.4), face: "smile" }) + lift(ell(146, 330, 9.5, 12, C.lemon, 22));
      return g;
    },
  },

  // Helping with the watering.
  "watering-can": {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, C.white) + rect(0, 0, 400, 26, C.terracotta);
      for (let i = 0; i < 17; i++) g += circ(i * 25, 26, 12.5, C.clay);
      g += rect(0, 104, 400, 26, C.moss) + rect(0, 124, 400, 176, C.olive) + land(k, [[-20, 196], [120, 184], [260, 200], [420, 188]], C.sage);
      for (let i = 0; i < 12; i++) {
        const x = 14 + i * 34 + k.r() * 10;
        const h = 22 + k.r() * 26;
        g += stroke([[x, 116], [x + 2, 116 - h]], C.forest, 2) + circ(x + 2, 114 - h, 6 + k.r() * 2.5, [C.rose, C.ochre, C.terracotta, C.ivory][i % 4]);
      }
      g += flecks(k, 110, [0, 132, 400, 168], C.moss, 0.8, 1.9, 0.6);
      let can = stroke([[292, 138], [252, 110], [240, 106]], C.dusty, 8.5, true) + circ(237, 105, 7.5, C.blue) + stroke([[344, 108], [368, 126], [344, 148]], C.blue, 5.5, true) + rect(288, 100, 58, 54, C.dusty, 7) + rect(288, 110, 58, 6, C.blue);
      g += lift(can);
      for (let i = 0; i < 13; i++) g += circ(230 - i * 3.6 - k.r() * 7, 112 + i * i * 0.72 + k.r() * 4, 1.5 + k.r() * 1.3, C.mist);
      g += arm([[414, 34], [380, 72], [356, 104]], 21, C.rose);
      g += baby({ x: 122, y: 246, s: 2.35, pose: "crawl", suit: C.ochre, limbs: C.mustard, socks: C.ivory, face: "smile" });
      return g;
    },
  },

  // On the doorstep with this year's pumpkin.
  pumpkin: {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.blush) + rect(0, 312, 300, 88, C.ivory) + rect(0, 306, 300, 8, C.cream) + rect(0, 352, 300, 3, C.cream);
      g += lift(rect(22, 34, 132, 274, C.cream, 3) + rect(32, 44, 112, 264, C.forest, 2) + rect(44, 58, 88, 96, C.moss, 2) + rect(44, 170, 88, 122, C.moss, 2) + circ(130, 182, 4.4, C.ochre));
      g += lift(rect(186, 74, 54, 54, tiles(k, C.white, C.blue, 27))) + lift(rect(34, 314, 108, 12, C.wheat, 3));
      let p = ell(206, 300, 66, 50, C.orange) + ell(176, 300, 30, 48, C.rust, 0, ' opacity=".5"') + ell(238, 300, 28, 47, C.rust, 0, ' opacity=".5"') + ell(206, 300, 20, 50, C.rust, 0, ' opacity=".35"');
      p += path("M199 254Q198 236 212 232L216 240Q208 244 211 255Z", C.moss);
      g += lift(p) + leaves(k, 7, [150, 356, 140, 34], [C.terracotta, C.ochre, C.rust], 7, 3.4);
      g += baby({ x: 96, y: 364, s: 2.05, pose: "sit", suit: C.deep, limbs: C.blue, socks: C.ivory, face: "smile", hat: { kind: "beanie", color: C.sage, trim: C.olive } });
      return g;
    },
  },

  // The baby swing, at the top of its arc.
  swing: {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.dusty) + cloud(66, 118, 1.5, C.ivory) + cloud(236, 300, 1.0, C.mist);
      g += land(k, [[-20, 344], [80, 332], [180, 346], [320, 334]], C.olive) + land(k, [[-20, 364], [120, 354], [240, 368], [320, 358]], C.sage);
      g += tree(44, 372, 1.15, C.walnut, C.moss, C.forest) + lift(rect(-10, 18, 320, 11, C.walnut, 3));
      let s = stroke([[124, 28], [124, 252]], C.ivory, 2.6) + stroke([[180, 28], [180, 252]], C.ivory, 2.6);
      s += ell(132, 302, 9, 17, C.ochre, 14) + ell(172, 302, 9, 17, C.ochre, -14) + circ(128, 320, 6.4, C.ivory) + circ(176, 320, 6.4, C.ivory);
      s += blob([[124, 284], [126, 246], [152, 234], [178, 246], [180, 284]], C.ochre) + stroke([[130, 250], [123, 216]], C.mustard, 9) + stroke([[174, 250], [181, 216]], C.mustard, 9) + circ(123, 212, 5.6, C.skin) + circ(181, 212, 5.6, C.skin);
      s += head({ x: 152, y: 212, r: 22, face: "smile" }) + rect(112, 260, 80, 34, C.terracotta, 12) + rect(112, 260, 80, 8, C.clay, 4);
      g += group(lift(s, true), "rotate(-15 152 24)");
      return g;
    },
  },

  // Held up high in front of a tiled wall.
  "tiles-lift": {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, tiles(k, C.white, C.blue, 30));
      g += baby({ x: 150, y: 168, s: 2.7, pose: "lie", suit: C.terracotta, limbs: C.clay, socks: C.ivory, face: "smile" });
      g += lift(stroke([[74, 368], [96, 286], [116, 214]], C.mustard, 30, true) + circ(119, 202, 14, C.skin2)) + lift(stroke([[226, 368], [204, 286], [184, 214]], C.mustard, 30, true) + circ(181, 202, 14, C.skin2));
      g += lift(blob([[30, 430], [44, 366], [96, 338], [204, 338], [256, 366], [270, 430]], C.mustard), true);
      g += lift(rect(138, 318, 24, 26, C.skin2) + circ(150, 304, 34, C.skin2) + circ(150, 300, 35, C.cocoa) + circ(150, 262, 15, C.cocoa));
      return g;
    },
  },

  // Soap bubbles in the courtyard.
  bubbles: {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.ivory) + rect(0, 286, 300, 114, checks(k, C.clay, C.terracotta, 22)) + rect(0, 280, 300, 8, C.cream);
      g += lift(rect(190, 62, 96, 222, C.cream, 3) + rect(198, 70, 80, 214, C.deep, 2) + rect(208, 82, 60, 84, C.blue, 2) + rect(208, 178, 60, 94, C.blue, 2) + circ(210, 186, 3.4, C.ochre));
      g += plant(k, 44, 286, 1.7, C.terracotta, C.moss, 8);
      for (let i = 0; i < 13; i++) {
        const x = 26 + k.r() * 210;
        const y = 34 + k.r() * 210;
        const r = 7 + k.r() * 15;
        g += `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${C.mist}" fill-opacity=".45" stroke="${C.dusty}" stroke-width="1.3"/>` + stroke([[x - r * 0.5, y - r * 0.2], [x - r * 0.3, y - r * 0.5]], C.white, 1.6, true);
      }
      g += arm([[324, 310], [276, 262], [246, 232]], 19, C.terracotta) + lift(stroke([[244, 226], [226, 200]], C.walnut, 2.6) + `<circle cx="220" cy="190" r="11" fill="none" stroke="${C.walnut}" stroke-width="2.6"/>`);
      g += baby({ x: 108, y: 366, s: 2.25, pose: "sitSide", suit: C.sage, limbs: C.olive, socks: C.ivory, face: "smile" });
      return g;
    },
  },

  // A small hand and a custard tart.
  cafe: {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, checks(k, C.cream, C.clay, 30, 45)) + lift(circ(150, 198, 140, C.white), true);
      g += faint(stroke([[64, 130], [104, 156], [128, 148], [166, 176]], C.mist, 1.6, true) + stroke([[170, 300], [204, 282], [234, 294]], C.mist, 1.6, true) + stroke([[60, 268], [86, 258]], C.mist, 1.4, true), 0.9);
      g += lift(circ(122, 218, 50, C.dusty) + circ(122, 218, 40, C.white)) + lift(circ(122, 218, 26, C.wheat) + circ(122, 218, 20, C.lemon)) + flecks(k, 9, [109, 205, 26, 26], C.walnut, 1.5, 3.2, 0.75);
      g += lift(circ(206, 136, 35, C.dusty) + ell(240, 136, 9, 7, C.white) + circ(206, 136, 25.5, C.white) + circ(206, 136, 19, C.cocoa)) + lift(stroke([[176, 262], [206, 250]], C.wheat, 3.6) + ell(210, 248, 7.4, 4.8, C.wheat, -22));
      g += lift(group(rect(-30, -22, 60, 44, C.sage, 2) + rect(-30, -22, 60, 7, C.olive), "translate(216 300) rotate(18)")) + flecks(k, 12, [70, 250, 110, 50], C.wheat, 0.9, 2, 0.9);
      g += lift(stroke([[10, 430], [42, 336], [76, 276]], C.ochre, 29, true) + circ(82, 264, 14.5, C.skin) + circ(95, 258, 5.4, C.skin) + circ(93, 271, 5.4, C.skin));
      g += arm([[330, 56], [272, 92], [240, 118]], 30, C.deep);
      return g;
    },
  },

  // Evening on the balcony, laundry out, roofs below.
  balcony: {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.blush) + rect(0, 130, 300, 70, C.rose, 0, ' opacity=".7"') + circ(78, 150, 27, C.ivory) + rect(0, 196, 300, 30, C.dusty) + land(k, [[-20, 196], [60, 186], [150, 194], [240, 184], [320, 192]], C.blue) + rect(0, 214, 300, 40, C.dusty);
      const house = (x: number, y: number, w: number, h: number, roof: string) => rect(x, y, w, h, C.white) + path(`M${x - 4} ${y}L${x + w / 2} ${y - h * 0.42}L${x + w + 4} ${y}Z`, roof) + rect(x + w * 0.18, y + h * 0.3, w * 0.2, h * 0.3, C.deep) + rect(x + w * 0.6, y + h * 0.3, w * 0.2, h * 0.3, C.deep);
      g += house(-8, 252, 70, 70, C.terracotta) + house(70, 240, 60, 90, C.clay) + house(136, 256, 78, 70, C.terracotta) + house(220, 244, 90, 86, C.rust);
      g += house(-20, 296, 86, 70, C.clay) + house(74, 304, 74, 60, C.terracotta) + house(154, 298, 70, 70, C.rust) + house(230, 306, 80, 60, C.clay);
      g += stroke([[-10, 50], [150, 70], [310, 46]], C.ink, 1.2, true);
      g += lift(path("M34 54L74 58L72 100L60 100L60 78L48 77L46 99L34 98Z", C.ochre)) + lift(rect(96, 64, 32, 44, stripes(k, C.ivory, C.deep, 3, 90), 2)) + lift(path("M150 70L170 69L170 96Q170 106 160 106L150 106Z", C.sage)) + lift(rect(196, 66, 26, 50, C.ivory, 2)) + lift(path("M244 60L262 58L262 82Q262 90 254 90L244 90Z", C.terracotta));
      g += rect(0, 332, 300, 6, C.ink);
      for (let x = 10; x < 300; x += 24) g += rect(x, 338, 3, 62, C.ink);
      g += grownUp({ x: 200, y: 500, s: 2.05, coat: C.terracotta, legs: C.night, hair: C.cocoa, long: true });
      g += onHip({ x: 150, y: 298, s: 1.14, suit: C.ivory, limbs: C.sage, sock: C.ivory, armColor: C.terracotta });
      return g;
    },
  },

  // Crawling, properly, down the hall.
  "crawl-hall": {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, C.ivory) + rect(0, 200, 400, 100, C.wheat) + planks(200, 300, 400, C.wood, 22) + rect(0, 194, 400, 8, C.white);
      g += lift(rect(24, 28, 96, 170, C.white, 2) + rect(32, 36, 80, 162, C.rose, 2) + rect(42, 48, 60, 62, C.blush, 2) + rect(42, 122, 60, 64, C.blush, 2) + circ(102, 120, 3.6, C.ochre));
      g += lift(rect(168, 58, 150, 6, C.walnut, 2)) + lift(blob([[188, 64], [184, 130], [204, 150], [224, 130], [220, 64]], C.deep)) + lift(blob([[252, 64], [246, 104], [262, 124], [280, 104], [274, 64]], C.ochre) + stroke([[256, 64], [262, 46], [270, 64]], C.ochre, 3, true)) + circ(300, 61, 4, C.ink);
      g += lift(rect(336, 124, 54, 70, C.wood, 3) + rect(342, 132, 42, 26, C.walnut, 2)) + plant(k, 362, 124, 1.0, C.terracotta, C.forest, 6);
      g += lift(rect(22, 226, 356, 56, stripes(k, C.deep, C.ivory, 10), 6)) + lift(ell(134, 204, 15, 6, C.cocoa) + ell(160, 207, 15, 6, C.cocoa));
      g += lift(circ(318, 246, 15, C.terracotta) + stroke([[304, 246], [318, 240], [332, 246]], C.ivory, 3, true));
      g += baby({ x: 176, y: 268, s: 2.5, pose: "crawl", suit: C.mustard, limbs: C.ochre, socks: C.ivory, face: "smile" });
      return g;
    },
  },

  // A warm day at the beach, in the shade.
  umbrella: {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, C.mist) + circ(336, 44, 22, C.ivory) + rect(0, 90, 400, 60, C.blue) + rect(0, 90, 400, 14, C.deep, 0, ' opacity=".5"') + waves(k, 106, 146, C.white, 2, 0.7) + path("M90 96L106 96L98 78Z", C.ivory);
      g += land(k, [[-20, 150], [100, 144], [240, 152], [420, 146]], C.ivory) + land(k, [[-20, 160], [120, 154], [280, 164], [420, 156]], C.sand) + flecks(k, 150, [0, 164, 400, 136], C.wheat, 0.7, 1.9, 0.9);
      g += ell(214, 254, 150, 30, C.wheat, 0, ' opacity=".8"');
      g += lift(path("M104 226L330 226L352 282L82 282Z", stripes(k, C.ivory, C.dusty, 8, 90)));
      g += lift(stroke([[158, 262], [182, 96]], C.walnut, 4) + path("M66 110A118 70 0 0 1 300 96Z", stripes(k, C.terracotta, C.ivory, 15, 6)));
      g += lift(rect(112, 196, 50, 42, C.sage, 7) + stroke([[124, 198], [136, 180], [150, 198]], C.olive, 3.4, true));
      g += lift(path("M286 236L322 236L316 272L292 272Z", C.ochre) + rect(283, 231, 42, 7, C.mustard, 3)) + lift(stroke([[334, 266], [352, 240]], C.terracotta, 3.6) + ell(332, 270, 6, 8, C.terracotta, 30));
      g += baby({ x: 228, y: 272, s: 1.85, pose: "sit", suit: C.rose, limbs: C.rose, face: "smile", hat: { kind: "sun", color: C.ivory, trim: C.terracotta } });
      return g;
    },
  },

  // Very serious work with a bucket.
  bucket: {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.sand) + rect(0, 0, 300, 58, C.blue) + waves(k, 14, 52, C.white, 2, 0.7) + land(k, [[-20, 60], [70, 52], [160, 64], [250, 54], [320, 62]], C.ivory) + land(k, [[-20, 74], [90, 66], [200, 78], [320, 68]], C.sand);
      g += flecks(k, 220, [0, 78, 300, 322], C.wheat, 0.7, 2.1, 0.9) + flecks(k, 40, [0, 90, 300, 310], C.walnut, 0.4, 1.1, 0.3);
      g += lift(blob([[186, 372], [206, 340], [244, 334], [282, 350], [296, 376]], C.wheat)) + lift(ell(52, 148, 9, 6, C.ivory, 30)) + lift(ell(248, 176, 7, 5, C.rose, -20));
      g += lift(stroke([[206, 262], [229, 238], [252, 262]], C.clay, 3.4, true) + path("M196 268L262 268L254 338L204 338Z", C.terracotta) + rect(192, 262, 74, 10, C.clay, 4));
      g += lift(stroke([[70, 372], [40, 330]], C.ochre, 5) + ell(34, 322, 9, 12, C.ochre, -32));
      g += baby({ x: 112, y: 352, s: 3.3, pose: "sitSide", suit: C.rose, limbs: C.rose, face: "smile", hat: { kind: "sun", color: C.ivory, trim: C.terracotta } });
      return g;
    },
  },

  // Asleep in the carrier, mid-walk.
  "carrier-nap": {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.sage) + blob([[-20, 150], [30, 60], [90, 30], [120, 90], [80, 170]], C.olive) + blob([[210, 140], [230, 40], [290, 20], [330, 100], [300, 180]], C.moss) + leaves(k, 10, [0, 0, 300, 90], [C.forest, C.olive], 12, 5);
      g += lift(ell(150, 14, 46, 40, C.skin2) + rect(124, 34, 52, 50, C.skin2, 16)) + lift(blob([[60, -10], [44, 60], [58, 126], [86, 80], [96, 20]], C.cocoa) + blob([[240, -10], [256, 60], [244, 126], [214, 80], [204, 20]], C.cocoa));
      g += lift(blob([[-30, 420], [-16, 160], [36, 100], [110, 74], [190, 74], [264, 100], [316, 160], [330, 420]], C.terracotta));
      g += lift(ell(86, 356, 17, 32, C.ivory, 14) + ell(214, 356, 17, 32, C.ivory, -14) + circ(80, 386, 12, C.ochre) + circ(220, 386, 12, C.ochre));
      g += lift(stroke([[92, 170], [64, 76]], C.night, 18) + stroke([[208, 170], [236, 76]], C.night, 18) + rect(68, 156, 164, 202, C.deep, 38));
      g += lift(head({ x: 152, y: 160, r: 45, face: "sleep", rot: 14, hat: { kind: "beanie", color: C.ivory, trim: C.cream } })) + lift(circ(104, 208, 11, C.skin));
      g += arm([[330, 316], [262, 330], [214, 306]], 36, C.terracotta);
      return g;
    },
  },

  // A blanket in the park, seen from above.
  picnic: {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.olive) + flecks(k, 170, [0, 0, 300, 400], C.moss, 0.8, 2, 0.6) + flecks(k, 26, [0, 0, 300, 400], C.ivory, 1.2, 2.2, 0.9) + leaves(k, 9, [0, 0, 300, 400], [C.ochre, C.terracotta], 7, 3.2);
      g += lift(group(rect(-122, -160, 244, 320, checks(k, C.ivory, C.terracotta, 27), 4), "translate(150 204) rotate(-6)"), true);
      g += lift(rect(176, 62, 78, 58, C.wood, 9) + stroke([[184, 80], [246, 80]], C.walnut, 2) + stroke([[184, 96], [246, 96]], C.walnut, 2) + rect(192, 54, 46, 20, C.ivory, 4));
      g += lift(circ(212, 308, 28, C.white) + circ(202, 302, 9, C.orange) + circ(220, 300, 9, C.orange) + circ(212, 316, 9, C.lemon)) + lift(group(rect(-24, -32, 48, 64, C.deep, 3) + rect(-18, -24, 36, 6, C.ivory), "translate(74 322) rotate(-16)"));
      g += lift(circ(66, 100, 15, C.dusty) + circ(66, 100, 10, C.cocoa));
      g += baby({ x: 132, y: 208, s: 2.3, pose: "lie", rot: -12, suit: C.dusty, limbs: C.blue, socks: C.ivory, face: "smile" });
      g += arm([[330, 96], [268, 132], [214, 160]], 24, C.mustard) + lift(circ(198, 166, 10, C.ochre) + `<circle cx="198" cy="166" r="5" fill="none" stroke="${C.ivory}" stroke-width="2"/>`);
      return g;
    },
  },

  // Meeting the baby in the mirror.
  mirror: {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.wheat) + rect(0, 316, 300, 84, C.ivory) + rect(0, 310, 300, 8, C.white);
      const frame = "M84 322L84 126A66 66 0 0 1 216 126L216 322Z";
      const glass = "M94 316L94 126A56 56 0 0 1 206 126L206 316Z";
      g += lift(path(frame, C.walnut), true) + path(glass, C.mist);
      g += clip(k, glass, rect(84, 262, 140, 60, C.cream) + baby({ x: 152, y: 318, s: 1.9, pose: "sit", suit: C.sage, limbs: C.olive, socks: C.ivory, face: "smile" }) + path("M94 70L134 70L104 316L94 316Z", C.white, ' opacity=".35"'));
      g += plant(k, 258, 316, 1.35, C.terracotta, C.forest, 7) + lift(rect(18, 60, 46, 60, C.ivory, 1.5) + rect(24, 66, 34, 48, C.rose) + circ(41, 90, 9, C.deep));
      g += baby({ x: 142, y: 404, s: 2.7, pose: "sitBack", suit: C.sage, limbs: C.olive, socks: C.ivory });
      return g;
    },
  },

  // Nap time with the bear.
  teddy: {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, stripes(k, C.white, C.mist, 12, 90)) + rect(0, 0, 400, 34, C.walnut) + rect(0, 34, 400, 6, C.cocoa, 0, ' opacity=".3"');
      g += lift(rect(22, 54, 196, 118, C.ivory, 30), true);
      g += baby({ x: 176, y: 152, s: 2.4, pose: "lie", rot: -84, suit: C.ochre, limbs: C.mustard, socks: C.ivory, face: "sleep" });
      let t = ell(-13, 20, 7, 11, C.cocoa, 18) + ell(13, 20, 7, 11, C.cocoa, -18) + ell(-17, -2, 9, 5, C.cocoa, 24) + ell(17, -2, 9, 5, C.cocoa, -24) + ell(0, 6, 14, 17, C.walnut) + circ(-9, -23, 5, C.cocoa) + circ(9, -23, 5, C.cocoa) + circ(0, -15, 11.5, C.walnut) + ell(0, -11.5, 5.4, 4.2, C.cream) + circ(0, -13, 1.5, C.ink);
      g += lift(group(t, "translate(250 110) rotate(64) scale(1.9)"));
      g += lift(blob([[196, 320], [186, 232], [214, 196], [300, 184], [420, 196], [420, 320]], C.dusty), true) + stroke([[214, 200], [300, 190], [410, 202]], C.blue, 2.4, true);
      return g;
    },
  },

  // The paddling pool on the terrace.
  pool: {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, checks(k, C.clay, C.terracotta, 25)) + rect(0, 0, 400, 66, C.white) + rect(0, 62, 400, 6, C.cream);
      g += plant(k, 48, 70, 1.3, C.deep, C.forest, 7) + plant(k, 356, 70, 1.5, C.ochre, C.moss, 8);
      g += lift(ell(200, 192, 158, 88, C.white), true) + ell(200, 188, 140, 72, C.dusty) + ell(200, 192, 124, 58, C.mist, 0, ' opacity=".55"');
      g += faint(stroke([[110, 180], [136, 174], [160, 181]], C.white, 2.2, true) + stroke([[236, 232], [262, 226], [288, 233]], C.white, 2.2, true) + stroke([[250, 160], [270, 156], [292, 162]], C.white, 2, true), 0.9);
      g += lift(circ(290, 186, 17, C.terracotta) + stroke([[274, 186], [290, 179], [306, 186]], C.ivory, 3.2, true));
      g += baby({ x: 184, y: 226, s: 2.1, pose: "sit", suit: C.sage, limbs: C.olive, face: "smile", hat: { kind: "sun", color: C.ochre, trim: C.mustard } });
      g += ell(184, 226, 60, 12, C.dusty) + flecks(k, 16, [110, 176, 150, 44], C.white, 1.6, 4, 0.95);
      g += lift(group(rect(-36, -22, 72, 44, stripes(k, C.ivory, C.deep, 6), 3), "translate(66 262) rotate(-12)"));
      return g;
    },
  },

  // A sun hat several sizes too large.
  "sun-hat": {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.sage);
      g += blob([[-30, 60], [40, 10], [110, 50], [70, 150], [-10, 170]], C.olive) + blob([[220, -20], [310, 20], [320, 140], [250, 120], [210, 50]], C.moss) + blob([[230, 250], [310, 220], [330, 340], [260, 330]], C.olive) + blob([[-30, 260], [40, 240], [60, 330], [-20, 350]], C.forest);
      g += stroke([[-10, 150], [50, 80], [100, 46]], C.moss, 2.4, true) + stroke([[230, 110], [270, 60], [310, 30]], C.forest, 2.4, true);
      g += lift(blob([[30, 430], [44, 344], [96, 304], [204, 304], [256, 344], [270, 430]], stripes(k, C.ivory, C.rose, 6)));
      g += lift(head({ x: 150, y: 246, r: 74, face: "smile", hat: { kind: "sun", color: C.ochre, trim: C.terracotta } }), true);
      g += lift(ell(52, 286, 20, 40, C.ivory, -24) + circ(40, 250, 17, C.skin));
      return g;
    },
  },

  // The pigeons in the square.
  pigeons: {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, C.lemon) + rect(0, 0, 400, 14, C.ochre);
      for (let i = 0; i < 5; i++) g += path(`M${14 + i * 82} 112L${14 + i * 82} 62A26 26 0 0 1 ${66 + i * 82} 62L${66 + i * 82} 112Z`, C.cocoa) + rect(20 + i * 82, 20, 40, 5, C.white);
      g += rect(0, 108, 400, 192, dots(k, C.cream, C.sand, 18, 3.4)) + rect(0, 104, 400, 8, C.white);
      g += lift(ell(338, 168, 96, 30, C.mist) + ell(338, 162, 96, 28, C.white) + ell(338, 162, 78, 20, C.dusty) + rect(328, 104, 20, 58, C.white, 4) + ell(338, 104, 26, 9, C.white));
      g += pigeon(206, 206, 1.5, C.dusty) + pigeon(262, 236, 1.7, C.blue, true) + pigeon(238, 176, 1.2, C.mist) + pigeon(300, 262, 1.9, C.dusty) + pigeon(56, 188, 1.3, C.blue, true) + pigeon(176, 268, 1.6, C.mist, true);
      g += lift(group(path("M-20 -4Q-6 -18 0 -4Q6 -18 20 -4Q8 -6 0 4Q-8 -6 -20 -4Z", C.deep), "translate(124 60) scale(1.5)")) + flecks(k, 18, [150, 190, 150, 80], C.walnut, 0.8, 1.6, 0.7);
      g += baby({ x: 98, y: 262, s: 2.3, pose: "sitSide", suit: C.terracotta, limbs: C.clay, socks: C.cocoa, face: "smile", hat: { kind: "beanie", color: C.deep, trim: C.blue } });
      return g;
    },
  },

  // A first spoonful of something orange.
  "first-spoon": {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.dusty) + lift(circ(238, 62, 28, C.ivory) + stroke([[238, 62], [238, 44]], C.ink, 2) + stroke([[238, 62], [250, 68]], C.ink, 2));
      g += lift(rect(44, 132, 212, 290, C.cream, 34));
      let c = blob([[66, 420], [70, 300], [104, 262], [196, 262], [230, 300], [234, 420]], C.sage) + ell(72, 340, 17, 44, C.sage, 14) + ell(228, 330, 17, 44, C.sage, -30) + circ(252, 296, 13, C.skin);
      c += path("M100 262A50 66 0 0 0 200 262Z", C.ivory) + head({ x: 150, y: 198, r: 60, face: "oh" });
      g += lift(c) + flecks(k, 8, [112, 270, 76, 40], C.orange, 1.8, 4.2, 0.95) + circ(182, 228, 4, C.orange);
      g += lift(rect(-10, 352, 320, 70, C.white, 26)) + lift(ell(84, 362, 40, 14, C.blue) + ell(84, 357, 33, 9.5, C.orange)) + flecks(k, 9, [130, 360, 150, 26], C.orange, 1.6, 4, 0.95);
      g += arm([[340, 196], [290, 214], [252, 226]], 27, C.rose) + lift(stroke([[244, 226], [206, 228]], C.white, 5) + ell(197, 229, 12, 8, C.orange, -6));
      return g;
    },
  },

  // Tummy time under the play gym.
  "tummy-time": {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, C.ivory) + rect(0, 96, 400, 4, C.cream) + rect(0, 170, 400, 130, C.wheat) + planks(170, 300, 400, C.wood, 24) + rect(0, 164, 400, 8, C.white);
      g += lift(windowPane(292, 16, 84, 66, C.white, C.mist, 2, 1)) + lift(rect(24, 22, 60, 58, C.cream, 1.5) + circ(54, 51, 16, C.terracotta) + circ(54, 51, 8, C.ochre));
      g += lift(rect(22, 196, 356, 92, stripes(k, C.ivory, C.ochre, 11, 90), 12), true);
      let gym = stroke([[84, 280], [140, 70]], C.wood, 6.5) + stroke([[196, 280], [140, 70]], C.wood, 6.5) + stroke([[236, 280], [292, 70]], C.wood, 6.5) + stroke([[348, 280], [292, 70]], C.wood, 6.5) + stroke([[132, 76], [300, 76]], C.wood, 6.5);
      gym += stroke([[176, 78], [176, 126]], C.ink, 1.2) + circ(176, 136, 11, C.terracotta) + stroke([[216, 78], [216, 146]], C.ink, 1.2) + path("M204 158L216 144L228 158L216 172Z", C.sage) + stroke([[256, 78], [256, 118]], C.ink, 1.2) + `<circle cx="256" cy="130" r="11" fill="none" stroke="${C.ochre}" stroke-width="4.5"/>`;
      g += lift(gym);
      g += baby({ x: 168, y: 270, s: 2.75, pose: "tummy", suit: C.dusty, limbs: C.deep, socks: C.ivory, face: "smile" });
      g += lift(`<circle cx="286" cy="254" r="13" fill="none" stroke="${C.wood}" stroke-width="6"/>`) + lift(circ(324, 268, 9, C.terracotta) + stroke([[324, 268], [344, 256]], C.terracotta, 4));
      return g;
    },
  },

  // First light, in a grown-up's arms by the window.
  "window-light": {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, "#F0E0C0") + rect(0, 328, 300, 72, C.wheat) + planks(328, 400, 300, C.wood) + rect(0, 322, 300, 8, C.ivory);
      g += lift(windowPane(22, 34, 124, 240, C.white, "#F7E7AE", 2, 3)) + path("M22 328L150 328L236 400L46 400Z", "#F7E7AE", ' opacity=".6"');
      g += lift(blob([[150, 20], [182, 20], [186, 150], [176, 290], [152, 284], [160, 150]], C.ivory)) + plant(k, 264, 328, 1.3, C.terracotta, C.forest, 8);
      g += grownUp({ x: 186, y: 462, s: 2.1, coat: C.rose, legs: C.cocoa, hair: C.cocoa, long: true });
      g += lift(blob([[202, 300], [198, 248], [212, 228], [244, 228], [254, 250], [248, 302]], C.ivory) + head({ x: 230, y: 208, r: 23, face: "sleep", rot: -10 }));
      g += lift(stroke([[232, 286], [230, 306], [204, 302]], C.rose, 21, true) + circ(197, 300, 9.5, C.skin2));
      return g;
    },
  },

  // Asleep in the cot (kept private).
  "cot-sleep": {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.deep) + lift(rect(34, 30, 232, 340, C.wood, 12), true) + rect(48, 44, 204, 312, C.ivory, 6);
      for (let x = 60; x < 250; x += 20) g += rect(x, 30, 5, 14, C.walnut) + rect(x, 356, 5, 14, C.walnut);
      g += baby({ x: 148, y: 150, s: 2.45, pose: "lie", rot: 8, suit: C.ochre, limbs: C.mustard, socks: C.ivory, face: "sleep" });
      g += lift(rect(48, 204, 204, 152, dots(k, C.dusty, C.mist, 14, 2.2), 6)) + rect(48, 204, 204, 14, C.mist);
      g += lift(ell(214, 96, 9, 13, C.rose) + circ(214, 78, 7.5, C.rose) + ell(209, 66, 2.6, 8, C.rose, -10) + ell(219, 66, 2.6, 8, C.rose, 10));
      g += rect(0, 0, 300, 400, C.night, 0, ' opacity=".46"') + path("M150 0L250 0L170 400L40 400Z", C.cream, ' opacity=".1"');
      return g;
    },
  },

  // The living room at the end of the day (kept private).
  "messy-room": {
    o: "l",
    paint: (k) => {
      let g = rect(0, 0, 400, 300, C.blush) + rect(0, 150, 400, 150, C.wheat) + planks(150, 300, 400, C.wood, 22) + rect(0, 144, 400, 8, C.ivory);
      g += lift(rect(-30, 70, 150, 110, C.sage, 16) + rect(-30, 120, 170, 62, C.olive, 12)) + lift(rect(286, 20, 70, 86, C.ivory, 1.5) + rect(293, 27, 56, 72, C.cream) + circ(321, 56, 14, C.deep));
      g += lift(group(ell(0, 0, 40, 26, C.wood) + ell(8, 0, 26, 18, C.walnut), "translate(310 176) rotate(-14)"));
      const B = (x: number, y: number, c: string, rot: number) => lift(group(rect(-12, -12, 24, 24, c, 3), `translate(${x} ${y}) rotate(${rot})`));
      g += B(150, 200, C.terracotta, 14) + B(196, 236, C.ochre, -22) + B(118, 262, C.deep, 38) + B(250, 206, C.sage, 8) + B(352, 244, C.dusty, -30);
      g += lift(`<circle cx="226" cy="268" r="14" fill="none" stroke="${C.terracotta}" stroke-width="6"/>`) + lift(`<circle cx="82" cy="222" r="11" fill="none" stroke="${C.ochre}" stroke-width="5"/>`) + lift(circ(284, 262, 16, C.deep) + stroke([[270, 262], [284, 255], [298, 262]], C.ivory, 3, true));
      g += lift(group(path("M-34 -20L0 -26L34 -20L34 20L0 14L-34 20Z", C.ivory) + rect(-1.4, -26, 2.8, 40, C.wheat) + circ(-17, -4, 6, C.ochre) + rect(8, -10, 18, 3, C.sage), "translate(44 266) rotate(-10)"));
      g += lift(blob([[166, 282], [176, 268], [196, 270], [204, 282], [190, 290]], C.ivory)) + lift(rect(318, 276, 44, 16, C.terracotta, 6) + circ(328, 294, 6, C.ink) + circ(352, 294, 6, C.ink));
      g += lift(stroke([[236, 172], [262, 166]], C.ochre, 3.4)) + lift(stroke([[214, 180], [238, 190]], C.deep, 3.4)) + lift(stroke([[136, 170], [150, 158]], C.terracotta, 3.4));
      return g;
    },
  },

  // Not enjoying the car seat (kept private).
  "car-seat": {
    o: "p",
    paint: (k) => {
      let g = rect(0, 0, 300, 400, C.night) + lift(rect(178, 22, 150, 110, C.mist, 22)) + clip(k, "M178 22h122v110h-122z", ell(210, 124, 40, 30, C.olive) + ell(274, 116, 44, 40, C.moss) + rect(178, 118, 150, 20, C.sage));
      g += stroke([[40, -10], [120, 140]], C.cocoa, 12);
      g += lift(blob([[30, 420], [26, 190], [64, 96], [150, 64], [236, 96], [274, 190], [270, 420]], C.ink), true) + blob([[58, 420], [56, 200], [88, 122], [150, 100], [212, 122], [244, 200], [242, 420]], C.deep);
      let c = blob([[84, 420], [86, 300], [112, 262], [188, 262], [214, 300], [216, 420]], dots(k, C.ivory, C.rose, 12, 2)) + ell(76, 290, 15, 38, C.ivory, 36) + ell(224, 290, 15, 38, C.ivory, -36) + circ(54, 262, 12, C.skin) + circ(246, 262, 12, C.skin);
      c += head({ x: 150, y: 204, r: 50, face: "frown" });
      g += lift(c) + lift(stroke([[112, 264], [138, 356]], C.terracotta, 11) + stroke([[188, 264], [162, 356]], C.terracotta, 11) + rect(118, 292, 64, 15, C.ink, 5) + rect(130, 348, 40, 26, C.ink, 6));
      g += circ(128, 222, 3.4, C.mist) + circ(172, 224, 3, C.mist);
      return g;
    },
  },
};

/** The pictures that exist, for checks and contact sheets. */
export function demoPictures(): { id: string; orientation: "portrait" | "landscape" }[] {
  return Object.entries(PAINTERS).map(([id, p]) => ({ id, orientation: p.o === "p" ? "portrait" : "landscape" }));
}

// ───────────────────────────── rendering ─────────────────────────────

const UNIT = 5; // one drawing unit is five pixels
const GRAIN = 512;
let grainTile: Promise<Buffer> | null = null;

/** Fine film grain, generated once from a fixed seed and tiled over every picture. */
function grain(): Promise<Buffer> {
  if (!grainTile) {
    const random = demoSeed("afterglow-grain");
    const data = Buffer.alloc(GRAIN * GRAIN);
    for (let i = 0; i < data.length; i++) data[i] = Math.round(128 + (random() + random() + random() - 1.5) * 15);
    grainTile = sharp(data, { raw: { width: GRAIN, height: GRAIN, channels: 1 } }).toColourspace("srgb").png().toBuffer();
  }
  return grainTile;
}

function pictureFor(scene: Pick<DemoScene, "id" | "burstOf">) {
  const key = scene.burstOf ?? scene.id;
  const entry = PAINTERS[key];
  if (!entry) throw new Error(`No demonstration picture is defined for "${key}"`);
  return { key, entry };
}

function svgFor(scene: DemoScene, shift: Pt): { svg: string; width: number; height: number; blur: number } {
  const { key, entry } = pictureFor(scene);
  const W = entry.o === "p" ? 300 : 400;
  const H = entry.o === "p" ? 400 : 300;
  let counter = 0;
  const kit: Kit = { W, H, r: demoSeed(key), defs: [], uid: () => `p${counter++}` };
  const body = entry.paint(kit);
  const defs = `<radialGradient id="vig" cx="50%" cy="48%" r="72%"><stop offset="0.6" stop-color="${C.ink}" stop-opacity="0"/><stop offset="1" stop-color="${C.ink}" stop-opacity="0.2"/></radialGradient>${kit.defs.join("")}`;
  // A burst frame is the same picture with the camera nudged a hair.
  const view = shift[0] || shift[1] ? `<g transform="translate(${n(shift[0])} ${n(shift[1])})">${body}</g>` : body;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * UNIT}" height="${H * UNIT}" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs><rect width="${W}" height="${H}" fill="${C.cream}"/>${view}<rect width="${W}" height="${H}" fill="url(#vig)"/></svg>`;
  return { svg, width: W * UNIT, height: H * UNIT, blur: entry.blur ?? 0 };
}

/**
 * Draw one scene as a JPEG: 1500×2000 (portrait) or 2000×1500 (landscape).
 * The same scene always produces the same bytes.
 */
export async function renderDemoScene(scene: DemoScene): Promise<Buffer> {
  const { svg, width, height, blur } = svgFor(scene, scene.burstOf ? [1.0, -0.6] : [0, 0]);

  // Paper: slow, low-contrast mottling, different for every picture (a burst frame shares its original's sheet).
  const random = demoSeed(`${scene.burstOf ?? scene.id}:paper`);
  const mw = Math.round(width / 50);
  const mh = Math.round(height / 50);
  const mottle = Buffer.alloc(mw * mh);
  for (let i = 0; i < mottle.length; i++) mottle[i] = Math.round(128 + (random() - 0.5) * 34);
  const paper = await sharp(mottle, { raw: { width: mw, height: mh, channels: 1 } }).resize(width, height, { kernel: "cubic" }).toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });

  let image = sharp(Buffer.from(svg)).resize(width, height, { fit: "fill" }).removeAlpha();
  if (blur) image = image.blur(blur);
  return image
    .composite([
      { input: paper.data, raw: { width: paper.info.width, height: paper.info.height, channels: paper.info.channels }, blend: "soft-light" },
      { input: await grain(), blend: "overlay", tile: true },
    ])
    .jpeg({ quality: 88 })
    .toBuffer();
}

// ───────────────────────────── the scenes ─────────────────────────────

const L = (en: string, da: string, pt: string): Record<Language, string> => ({ en, da, pt });

type Analysis = DemoScene["analysis"];

interface Facts {
  /** One plain sentence of what is visibly there. No names, no places, no guesses. */
  sees: string;
  tags: string[];
  setting: Analysis["setting"];
  people: number;
  expression: Analysis["expression"];
  /** emotion, story, quality, interaction — each 0 to 10. */
  scores: [number, number, number, number];
  /** Where the subject is, as fractions of width and height. */
  focus: Pt;
  milestone?: string;
  sensitive?: Analysis["sensitive"];
}

type Extra = Partial<Pick<DemoScene, "note" | "favorite" | "sharing" | "heldReason">>;

function scene(id: string, daysAgo: number, hour: number, facts: Facts, lines: Record<Language, string>, caption: Record<Language, string>, extra: Extra = {}): DemoScene {
  const picture = PAINTERS[id];
  if (!picture) throw new Error(`No demonstration picture is defined for "${id}"`);
  return {
    id,
    daysAgo,
    hour,
    orientation: picture.o === "p" ? "portrait" : "landscape",
    note: extra.note ?? null,
    favorite: extra.favorite ?? false,
    sharing: extra.sharing ?? "eligible",
    ...(extra.heldReason ? { heldReason: extra.heldReason } : {}),
    analysis: {
      description: facts.sees,
      tags: facts.tags,
      setting: facts.setting,
      people: facts.people,
      expression: facts.expression,
      scores: { emotion: facts.scores[0], story: facts.scores[1], quality: facts.scores[2], interaction: facts.scores[3] },
      possibleMilestone: facts.milestone ?? null,
      sensitive: facts.sensitive ?? [],
      focus: { x: facts.focus[0], y: facts.focus[1] },
    },
    lines,
    caption,
  };
}

/** A second frame of the same moment, a couple of seconds later and a touch less sharp. */
function burst(of: DemoScene, seconds: number): DemoScene {
  return {
    ...of,
    id: `${of.id}-2`,
    burstOf: of.id,
    daysAgo: of.daysAgo - seconds / 86400,
    hour: of.hour + seconds / 3600,
    note: null,
    favorite: false,
    analysis: { ...of.analysis, scores: { ...of.analysis.scores, quality: Math.round((of.analysis.scores.quality - 0.8) * 10) / 10, emotion: Math.round((of.analysis.scores.emotion - 0.4) * 10) / 10 } },
  };
}

const dogRug = scene(
  "dog-rug",
  2.3,
  14.1,
  { sees: "A baby lies on their tummy on a round rug, nose to nose with a dog that is lying down.", tags: ["dog", "rug", "tummy", "together", "indoors"], setting: "indoor", people: 1, expression: "joyful", scores: [9, 8, 8, 9.5], focus: [0.48, 0.79] },
  L(
    "He and the dog lay nose to nose on the rug, very pleased with each other.",
    "Han og hunden lå næse mod næse på tæppet og var vældig tilfredse med hinanden.",
    "Ele e o cão ficaram nariz com nariz no tapete, muito satisfeitos um com o outro.",
  ),
  L("Nose to nose", "Næse mod næse", "Nariz com nariz"),
  { favorite: true },
);

const swing = scene(
  "swing",
  26.3,
  10.8,
  { sees: "A smiling baby sits in a toddler swing at the top of its arc against a blue sky.", tags: ["swing", "playground", "sky", "smiling", "park"], setting: "outdoor", people: 1, expression: "joyful", scores: [9, 7, 8, 3], focus: [0.67, 0.51] },
  L("On the swing he smiled all the way up and all the way back down.", "På gyngen smilede han hele vejen op og hele vejen ned igen.", "No baloiço, sorriu na subida toda e na descida também."),
  L("On the swing", "På gyngen", "No baloiço"),
);

/**
 * Nine weeks of a family's camera roll, newest first. Every seven-day window holds at
 * least three shareable pictures; the most recent holds seven.
 */
export const DEMO_SCENES: DemoScene[] = [
  // ── this week ──
  scene(
    "bedtime",
    0.45,
    19.6,
    { sees: "A small child seen from behind leans toward an open picture book held by an adult's hands, in a dim room lit by a lamp.", tags: ["book", "bedtime", "lamp", "reading", "night"], setting: "indoor", people: 2, expression: "not_visible", scores: [7.5, 7, 6.5, 8.5], focus: [0.47, 0.72] },
    L(
      "Bedtime, lamplight and a picture book — he leaned right in to see.",
      "Sengetid, lampelys og en billedbog – han lænede sig helt ind for at se.",
      "Hora de dormir, a luz do candeeiro e um livro de imagens — ele inclinou-se todo para ver.",
    ),
    L("A book before bed", "En bog før sengetid", "Um livro antes de dormir"),
  ),
  scene(
    "bath",
    1.1,
    18.9,
    { sees: "A baby sits in a bathtub full of foam with a rubber duck floating nearby.", tags: ["bath", "bubbles", "duck", "water"], setting: "indoor", people: 1, expression: "joyful", scores: [8, 6, 7.5, 3], focus: [0.44, 0.6], sensitive: ["bath"] },
    L("Bath time, with a great deal of foam and one yellow duck.", "Badetid med masser af skum og én gul and.", "Hora do banho, com muita espuma e um pato amarelo."),
    L("Bath time", "Badetid", "Hora do banho"),
    { sharing: "held", heldReason: "Held for you to check: it looks like bath time." },
  ),
  scene(
    "rain-window",
    1.6,
    10.4,
    { sees: "A small child seen from behind sits at a large window, looking out at rain falling over rooftops.", tags: ["rain", "window", "rooftops", "watching", "indoors"], setting: "indoor", people: 1, expression: "not_visible", scores: [7, 7, 7.5, 2.5], focus: [0.37, 0.7] },
    L("It rained, and he sat at the window and watched it come down.", "Det regnede, og han sad ved vinduet og fulgte dråberne.", "Choveu, e ele ficou à janela a ver a chuva cair."),
    L("Watching the rain", "Regnvejr set indefra", "A ver a chuva"),
  ),
  dogRug,
  burst(dogRug, 2.5),
  scene(
    "breakfast",
    3.4,
    8.5,
    { sees: "A smiling baby in a high chair wears a bib, with a bowl, a banana and a spoon in front of them.", tags: ["breakfast", "highchair", "bib", "banana", "kitchen"], setting: "indoor", people: 1, expression: "joyful", scores: [7.5, 6.5, 8.5, 4], focus: [0.52, 0.52] },
    L("Breakfast went well: some of it even stayed in the bowl.", "Morgenmaden gik fint – noget af den blev endda i skålen.", "O pequeno-almoço correu bem: parte dele até ficou na taça."),
    L("Breakfast, mostly eaten", "Morgenmad, næsten spist op", "Pequeno-almoço, quase todo comido"),
  ),
  scene(
    "sofa-stand",
    4.6,
    18.2,
    {
      sees: "A baby stands upright beside a sofa with one hand on it and nobody holding them; the picture is slightly blurred.",
      tags: ["standing", "sofa", "upright", "indoors", "blurry"],
      setting: "indoor",
      people: 1,
      expression: "joyful",
      scores: [9.5, 9.5, 3.5, 4],
      focus: [0.34, 0.62],
      milestone: "First steps?",
    },
    L(
      "He pulled himself up at the sofa and stood there for a whole second.",
      "Han trak sig op ved sofaen og blev stående et helt sekund.",
      "Pôs-se de pé agarrado ao sofá e aguentou um segundo inteiro.",
    ),
    L("Standing, for one whole second", "Oppe at stå i et helt sekund", "De pé, um segundo inteiro"),
    { favorite: true, note: "He stood up holding the sofa for a whole second." },
  ),
  scene(
    "sea-held",
    6.196,
    16.396,
    { sees: "An adult seen from behind holds a small child on their hip at the water's edge, both facing the waves.", tags: ["beach", "sea", "waves", "held", "together"], setting: "outdoor", people: 2, expression: "not_visible", scores: [8, 7.5, 8, 8.5], focus: [0.61, 0.52] },
    L("Then he watched the waves from up in our arms.", "Bagefter kiggede han på bølgerne oppe fra armen.", "Depois ficou a ver as ondas ao colo."),
    L("Watching the waves together", "Vi ser på bølgerne sammen", "A ver as ondas juntos"),
  ),
  scene(
    "sea-first",
    6.2,
    16.3,
    { sees: "A small child in a knitted hat and coat sits on the sand with their back to the camera, facing the sea.", tags: ["beach", "sea", "sand", "hat", "waves"], setting: "outdoor", people: 1, expression: "not_visible", scores: [8.5, 9, 8.5, 2], focus: [0.39, 0.67] },
    L(
      "His first time at the sea — he sat down on the sand and was not at all sure about it.",
      "Første gang ved havet – han satte sig i sandet og var slet ikke sikker på, hvad han syntes.",
      "A primeira vez dele no mar — sentou-se na areia e não ficou nada convencido.",
    ),
    L("First time at the sea", "Første gang ved havet", "A primeira vez no mar"),
    { favorite: true, note: "First time at the sea. He was not sure." },
  ),

  // ── one week back ──
  scene(
    "stroller",
    8.3,
    11.2,
    { sees: "A baby in a knitted hat sits in a pram on a path covered in fallen leaves, with an adult's hand on the handle.", tags: ["pram", "leaves", "autumn", "park", "walk"], setting: "outdoor", people: 2, expression: "joyful", scores: [6.5, 6.5, 8, 4], focus: [0.51, 0.65] },
    L(
      "A walk through the fallen leaves, with a fine view of it all from the pram.",
      "En gåtur gennem de nedfaldne blade, med fin udsigt til det hele fra barnevognen.",
      "Um passeio pelas folhas caídas, com boa vista de tudo a partir do carrinho.",
    ),
    L("A walk in the leaves", "En tur i efterårsbladene", "Um passeio pelas folhas"),
  ),
  scene(
    "blocks",
    10.2,
    16.0,
    { sees: "A baby sits on a dotted rug reaching toward a tower of four wooden blocks.", tags: ["blocks", "tower", "rug", "playing", "toys"], setting: "indoor", people: 1, expression: "joyful", scores: [7, 7.5, 8, 5], focus: [0.45, 0.64] },
    L("The tower reached four blocks, and he reached for it.", "Tårnet nåede fire klodser, og han rakte straks ud efter det.", "A torre chegou aos quatro blocos, e ele esticou logo a mão para ela."),
    L("Four blocks high", "Fire klodser højt", "Quatro blocos de altura"),
  ),
  scene(
    "cot-sleep",
    11.4,
    21.3,
    { sees: "A baby sleeps on their back in a cot in a dim room, arms up, with a soft toy beside them.", tags: ["sleeping", "cot", "night", "blanket"], setting: "indoor", people: 1, expression: "sleepy", scores: [7, 4, 4.5, 1], focus: [0.5, 0.33] },
    L("Fast asleep with both arms up.", "Sover tungt med begge arme over hovedet.", "A dormir profundamente, de braços para cima."),
    L("Fast asleep", "Sover tungt", "A dormir profundamente"),
    { sharing: "private" },
  ),
  scene(
    "market",
    12.6,
    10.3,
    { sees: "A baby in a carrier on an adult's chest reaches toward crates of oranges and lemons at a market stall.", tags: ["market", "oranges", "carrier", "fruit", "reaching"], setting: "outdoor", people: 2, expression: "joyful", scores: [7.5, 8.5, 8, 6], focus: [0.76, 0.38] },
    L("At the Saturday market he wanted every single orange.", "På lørdagsmarkedet ville han have hver eneste appelsin.", "No mercado de sábado, ele queria todas as laranjas."),
    L("Oranges at the market", "Appelsiner på markedet", "Laranjas no mercado"),
    { note: "Saturday market. He wanted every orange." },
  ),

  // ── two weeks back ──
  scene(
    "pumpkin",
    16.4,
    12.0,
    { sees: "A baby in a knitted hat sits on a doorstep beside a large pumpkin.", tags: ["pumpkin", "doorstep", "autumn", "hat", "door"], setting: "outdoor", people: 1, expression: "joyful", scores: [7, 7, 8.5, 3], focus: [0.42, 0.72] },
    L("The pumpkin on the doorstep is nearly as big as he is.", "Græskarret på trappen er næsten lige så stort som ham.", "A abóbora à porta é quase do tamanho dele."),
    L("A very large pumpkin", "Et meget stort græskar", "Uma abóbora enorme"),
  ),
  scene(
    "watering-can",
    19.495,
    15.62,
    { sees: "A baby crawls across a lawn toward a watering can that an adult's hand is pouring beside a flower bed.", tags: ["garden", "crawling", "watering", "flowers", "grass"], setting: "outdoor", people: 2, expression: "joyful", scores: [7.5, 7.5, 8, 7], focus: [0.44, 0.63] },
    L("He crawled straight over to help with the watering.", "Han kravlede direkte hen for at hjælpe med at vande.", "Foi logo a gatinhar para ajudar a regar."),
    L("Helping in the garden", "Hjælper til i haven", "A ajudar no jardim"),
  ),
  scene(
    "lemon-tree",
    19.5,
    15.5,
    { sees: "A baby sits on the grass under a lemon tree, holding a lemon in both hands.", tags: ["lemon", "garden", "tree", "grass", "sitting"], setting: "outdoor", people: 1, expression: "joyful", scores: [8.5, 8.5, 9, 4], focus: [0.49, 0.67] },
    L(
      "In Avó's garden he sat under the lemon tree with a lemon of his own.",
      "I haven hos Avó sad han under citrontræet med sin helt egen citron.",
      "No jardim da Avó, sentou-se debaixo do limoeiro com um limão só para ele.",
    ),
    L("Under the lemon tree", "Under citrontræet", "Debaixo do limoeiro"),
    { favorite: true, note: "Avó's garden" },
  ),

  // ── three weeks back ──
  scene(
    "bubbles",
    22.2,
    17.1,
    { sees: "A baby sits on a tiled courtyard floor among soap bubbles, with an adult's hand holding a bubble wand.", tags: ["bubbles", "courtyard", "playing", "door", "plant"], setting: "outdoor", people: 2, expression: "joyful", scores: [8, 6.5, 8, 6.5], focus: [0.38, 0.68] },
    L("Soap bubbles in the courtyard, and a lot of looking up.", "Sæbebobler i gården – og en hel masse kiggen opad.", "Bolas de sabão no pátio, e muito olhar para cima."),
    L("Soap bubbles", "Sæbebobler", "Bolas de sabão"),
  ),
  scene(
    "tiles-lift",
    24.5,
    16.8,
    { sees: "A smiling baby is held up high by an adult seen from behind, in front of a wall of blue patterned tiles.", tags: ["tiles", "lifted", "wall", "playing", "smiling"], setting: "outdoor", people: 2, expression: "joyful", scores: [9, 6.5, 8.5, 9], focus: [0.5, 0.36] },
    L(
      "Up in the air in front of the blue tiles, arms out like a small aeroplane.",
      "Højt til vejrs foran de blå kakler, med armene ud som en lille flyver.",
      "Lá no alto, em frente aos azulejos azuis, de braços abertos como um aviãozinho.",
    ),
    L("Up in the air", "Højt til vejrs", "Lá no alto"),
  ),
  swing,
  burst(swing, 3),

  // ── four weeks back ──
  scene(
    "crawl-hall",
    29.4,
    8.2,
    { sees: "A baby crawls along a striped rug in a hallway toward a ball.", tags: ["crawling", "hallway", "rug", "ball", "home"], setting: "indoor", people: 1, expression: "joyful", scores: [7.5, 8.5, 8, 2.5], focus: [0.52, 0.7] },
    L("He is crawling properly now, and nothing in the hall is safe.", "Nu kravler han rigtigt, og intet i gangen kan vide sig sikkert.", "Já gatinha a sério, e nada no corredor está a salvo."),
    L("Crawling, properly", "Nu kravler han rigtigt", "Já gatinha a sério"),
    { note: "Crawling properly now. Nothing is safe." },
  ),
  scene(
    "messy-room",
    30.5,
    20.1,
    { sees: "Toys, blocks and an open book lie scattered across a living-room floor; nobody is in the picture.", tags: ["toys", "blocks", "floor", "mess", "indoors"], setting: "indoor", people: 0, expression: "not_visible", scores: [3, 4.5, 7, 0], focus: [0.5, 0.72] },
    L("The living room, after he had finished with it.", "Stuen, efter han var færdig med den.", "A sala, depois de ele ter acabado com ela."),
    L("After playtime", "Efter legen", "Depois da brincadeira"),
    { sharing: "private" },
  ),
  scene(
    "balcony",
    31.2,
    17.9,
    { sees: "An adult seen from behind holds a small child on a balcony hung with laundry, looking over rooftops toward water and a low sun.", tags: ["balcony", "rooftops", "laundry", "evening", "held"], setting: "outdoor", people: 2, expression: "not_visible", scores: [8, 7.5, 8.5, 8], focus: [0.57, 0.63] },
    L(
      "On the balcony, between the laundry and the rooftops, watching the sun get low.",
      "På altanen, mellem vasketøjet og tagene, mens solen stod lavt.",
      "Na varanda, entre a roupa estendida e os telhados, a ver o sol descer.",
    ),
    L("Evening on the balcony", "Aften på altanen", "Fim de tarde na varanda"),
  ),
  scene(
    "cafe",
    33.4,
    10.9,
    { sees: "A small hand reaches across a café table toward a custard tart on a plate, beside a cup of coffee held by an adult's hand.", tags: ["cafe", "pastry", "table", "coffee", "reaching"], setting: "unclear", people: 2, expression: "not_visible", scores: [7, 8.5, 8.5, 5.5], focus: [0.38, 0.58] },
    L("He has discovered pastéis de nata, and we are in trouble.", "Han har opdaget pastéis de nata, og nu er vi på den.", "Descobriu os pastéis de nata, e agora estamos tramados."),
    L("The custard tart discovery", "Opdagelsen af pastel de nata", "A descoberta do pastel de nata"),
    { note: "He has discovered pastéis de nata. We are in trouble." },
  ),

  // ── five weeks back ──
  scene(
    "carrier-nap",
    37.5,
    14.2,
    { sees: "A baby in a knitted hat sleeps in a carrier on an adult's chest, outdoors among trees.", tags: ["sleeping", "carrier", "walk", "hat", "close"], setting: "outdoor", people: 2, expression: "sleepy", scores: [8.5, 6.5, 8.5, 8.5], focus: [0.5, 0.4] },
    L("Asleep in the carrier, out under the trees.", "Faldet i søvn i bæreselen, ude under træerne.", "A dormir no marsúpio, lá fora debaixo das árvores."),
    L("Asleep in the carrier", "Sover i bæreselen", "A dormir no marsúpio"),
  ),
  scene(
    "bucket",
    40.294,
    11.644,
    { sees: "A baby in a sun hat sits on the sand reaching toward a red bucket, with a small spade beside them.", tags: ["beach", "sand", "bucket", "sunhat", "digging"], setting: "outdoor", people: 1, expression: "joyful", scores: [7.5, 7, 9, 3], focus: [0.45, 0.6] },
    L("Then came some very serious work with the bucket.", "Og så var der noget meget alvorligt arbejde med spanden.", "Depois veio um trabalho muito sério com o balde."),
    L("Bucket, spade, concentration", "Spand, skovl og koncentration", "Balde, pá e concentração"),
  ),
  scene(
    "umbrella",
    40.3,
    11.5,
    { sees: "A baby in a sun hat sits on a striped blanket in the shade of a beach umbrella, with a bucket and spade nearby and the sea behind.", tags: ["beach", "umbrella", "sunhat", "bucket", "sea"], setting: "outdoor", people: 1, expression: "joyful", scores: [7.5, 8, 9, 2.5], focus: [0.56, 0.63] },
    L(
      "A warm day at the beach, in the shade of the big striped umbrella.",
      "En varm dag på stranden, i skyggen af den store stribede parasol.",
      "Um dia quente na praia, à sombra do grande chapéu-de-sol às riscas.",
    ),
    L("A day at the beach", "En dag på stranden", "Um dia de praia"),
    { favorite: true },
  ),

  // ── six weeks back ──
  scene(
    "teddy",
    43.2,
    13.4,
    { sees: "A baby sleeps on a bed with one arm stretched toward a teddy bear, under a blue blanket.", tags: ["sleeping", "teddy", "bed", "nap", "blanket"], setting: "indoor", people: 1, expression: "sleepy", scores: [8, 6, 8, 5], focus: [0.42, 0.47] },
    L("Nap time, with the bear within reach.", "Middagslur med bamsen inden for rækkevidde.", "Hora da sesta, com o urso mesmo ao lado."),
    L("A nap with the bear", "En lur med bamsen", "Uma sesta com o urso"),
  ),
  scene(
    "car-seat",
    44.1,
    15.5,
    { sees: "A baby strapped into a car seat frowns with both arms raised and tears on their cheeks.", tags: ["carseat", "car", "upset", "tears"], setting: "indoor", people: 1, expression: "upset", scores: [6, 4, 6.5, 1], focus: [0.5, 0.52] },
    L("He was not a fan of the car seat that day.", "Den dag var han ikke begejstret for autostolen.", "Nesse dia, não achou graça nenhuma à cadeirinha do carro."),
    L("Not a fan", "Ikke begejstret", "Nada convencido"),
    { sharing: "private" },
  ),
  scene(
    "mirror",
    45.3,
    9.4,
    { sees: "A baby seen from behind sits in front of a tall mirror, smiling at their own reflection.", tags: ["mirror", "reflection", "smiling", "indoors", "plant"], setting: "indoor", people: 1, expression: "joyful", scores: [8.5, 7.5, 8.5, 6], focus: [0.49, 0.66] },
    L(
      "He met the baby in the mirror and they got on very well.",
      "Han mødte babyen i spejlet, og de kom rigtig godt ud af det med hinanden.",
      "Conheceu o bebé do espelho e deram-se muito bem.",
    ),
    L("The baby in the mirror", "Babyen i spejlet", "O bebé do espelho"),
  ),
  scene(
    "picnic",
    47.6,
    13.0,
    { sees: "A baby lies on their back on a checked picnic blanket on the grass, reaching toward a rattle held by an adult's hand, with a basket and a plate of fruit nearby.", tags: ["picnic", "blanket", "park", "rattle", "grass"], setting: "outdoor", people: 2, expression: "joyful", scores: [8, 7.5, 8.5, 8], focus: [0.43, 0.46] },
    L(
      "A picnic in the park, flat on his back on the blanket with everything in reach.",
      "Picnic i parken – fladt på ryggen på tæppet med alt inden for rækkevidde.",
      "Um piquenique no parque, de barriga para cima na manta e com tudo à mão.",
    ),
    L("Picnic in the park", "Picnic i parken", "Piquenique no parque"),
  ),

  // ── seven weeks back ──
  scene(
    "pigeons",
    50.3,
    10.3,
    { sees: "A baby in a knitted hat sits on the paving of a square, pointing toward a group of pigeons near a fountain.", tags: ["pigeons", "square", "fountain", "birds", "pointing"], setting: "outdoor", people: 1, expression: "joyful", scores: [7.5, 8, 8, 6], focus: [0.3, 0.6] },
    L(
      "In the square he sat down among the pigeons and pointed them out to us.",
      "På pladsen satte han sig midt blandt duerne og pegede dem ud for os.",
      "Na praça, sentou-se no meio dos pombos e foi-nos apontando cada um.",
    ),
    L("The pigeons in the square", "Duerne på pladsen", "Os pombos da praça"),
  ),
  scene(
    "sun-hat",
    52.4,
    11.0,
    { sees: "A close view of a smiling baby wearing a wide-brimmed straw hat, one hand raised beside it, with large leaves behind.", tags: ["sunhat", "close", "smiling", "garden", "leaves"], setting: "outdoor", people: 1, expression: "joyful", scores: [9, 6, 9.5, 4], focus: [0.5, 0.6] },
    L(
      "The sun hat is several sizes too big, and he wears it anyway.",
      "Solhatten er flere numre for stor, men den skal på alligevel.",
      "O chapéu de sol fica-lhe vários números acima, mas ele usa-o na mesma.",
    ),
    L("The very big hat", "Den alt for store hat", "O chapéu enorme"),
    { favorite: true },
  ),
  scene(
    "pool",
    54.5,
    16.2,
    { sees: "A baby in a sun hat and swimsuit sits in a small paddling pool on a tiled terrace, with a ball floating beside them.", tags: ["pool", "water", "splashing", "terrace", "sunhat"], setting: "outdoor", people: 1, expression: "joyful", scores: [8.5, 7.5, 8.5, 3], focus: [0.47, 0.55] },
    L(
      "The little pool on the terrace turned out to be a very good idea.",
      "Det lille soppebassin på terrassen viste sig at være en rigtig god idé.",
      "A piscina pequenina no terraço foi mesmo uma ótima ideia.",
    ),
    L("Pool day on the terrace", "Soppebassin på terrassen", "Dia de piscina no terraço"),
    { note: "The terrace pool was a very good idea." },
  ),

  // ── eight weeks back ──
  scene(
    "window-light",
    57.3,
    6.7,
    { sees: "An adult seen from behind stands by a bright window holding a sleeping baby against their shoulder.", tags: ["window", "light", "sleeping", "held", "quiet"], setting: "indoor", people: 2, expression: "sleepy", scores: [9, 6.5, 7.5, 9], focus: [0.7, 0.53] },
    L(
      "Twenty to seven in the morning, and both of us still half asleep at the window.",
      "Tyve minutter i syv om morgenen, og vi var begge to stadig halvt i søvne ved vinduet.",
      "Vinte para as sete da manhã, e nós os dois ainda meio a dormir à janela.",
    ),
    L("First light", "Det første lys", "A primeira luz"),
    { note: "6.40 am. We were both still half asleep." },
  ),
  scene(
    "tummy-time",
    59.2,
    9.1,
    { sees: "A baby lies on their tummy on a striped mat under a wooden play gym, reaching toward a wooden ring.", tags: ["tummy", "playmat", "gym", "reaching", "toys"], setting: "indoor", people: 1, expression: "joyful", scores: [7, 7, 8, 3], focus: [0.5, 0.75] },
    L(
      "Tummy time under the play gym, with one ring just out of reach.",
      "Mavetid under legestativet, med en ring lige uden for rækkevidde.",
      "De barriga para baixo no ginásio de atividades, com uma argola mesmo fora de alcance.",
    ),
    L("Tummy time", "Mavetid", "De barriga para baixo"),
  ),
  scene(
    "first-spoon",
    61.6,
    12.3,
    {
      sees: "A baby in a high chair, mouth open and bib spattered with orange, as an adult's hand brings a spoonful of orange purée.",
      tags: ["spoon", "highchair", "eating", "bib", "puree"],
      setting: "indoor",
      people: 2,
      expression: "curious",
      scores: [8.5, 9, 8.5, 8],
      focus: [0.5, 0.5],
      milestone: "First taste of solid food?",
    },
    L(
      "Sweet potato, by the spoonful — most of it ended up on the bib.",
      "Sød kartoffel, én skefuld ad gangen – det meste endte på hagesmækken.",
      "Batata-doce, colher a colher — a maior parte acabou no babete.",
    ),
    L("Sweet potato, everywhere", "Sød kartoffel overalt", "Batata-doce por todo o lado"),
    { note: "Sweet potato. Most of it ended up on the bib." },
  ),
];
