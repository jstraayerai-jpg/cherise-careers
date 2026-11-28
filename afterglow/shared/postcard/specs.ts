/**
 * Print specifications. Everything is expressed in inches on the *landscape* card and
 * converted to pixels at the spec's DPI. A spec is owned by a fulfilment provider (or
 * is a generic size for printing yourself).
 *
 * `verified` records whether the numbers were checked against the provider's published
 * template — see docs/research/fulfillment-providers.md.
 */

export interface RectIn {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PrintSpec {
  id: string;
  label: string;
  provider: string; // adapter id that accepts this spec, or "self"
  size: string; // human label
  trimW: number;
  trimH: number;
  bleed: number;
  safe: number;
  dpi: number;
  /** Who puts the address and postage on the back. */
  addressing: "provider" | "afterglow";
  back: {
    /** Area we may typeset the message in (relative to the full-bleed canvas). */
    message: RectIn;
    /** Areas that must stay free of ink because the provider prints there. */
    zones: { kind: "address" | "postage" | "inkfree"; rect: RectIn }[];
  };
  fileFormat: "pdf" | "png" | "jpg";
  verified: boolean;
  source: string;
}

const MM = 1 / 25.4;

/** A6, the European postcard. Printed yourself or at a print shop; Afterglow typesets the address. */
const A6_SELF: PrintSpec = {
  id: "a6-self",
  label: "A6 · print it yourself",
  provider: "self",
  size: "148 × 105 mm",
  trimW: 148 * MM,
  trimH: 105 * MM,
  bleed: 3 * MM,
  safe: 5 * MM,
  dpi: 300,
  addressing: "afterglow",
  back: {
    message: { x: (3 + 7) * MM, y: (3 + 7) * MM, w: 66 * MM, h: (105 - 14) * MM },
    zones: [
      { kind: "postage", rect: { x: (3 + 148 - 7 - 22) * MM, y: (3 + 7) * MM, w: 22 * MM, h: 26 * MM } },
      { kind: "address", rect: { x: (3 + 82) * MM, y: (3 + 44) * MM, w: 59 * MM, h: 48 * MM } },
    ],
  },
  fileFormat: "pdf",
  verified: true,
  source: "ISO 216 A6 with a conventional 3 mm bleed",
};

const US_4X6_SELF: PrintSpec = {
  id: "us-4x6-self",
  label: "4 × 6 in · print it yourself",
  provider: "self",
  size: "6 × 4 in",
  trimW: 6,
  trimH: 4,
  bleed: 0.125,
  safe: 0.1875,
  dpi: 300,
  addressing: "afterglow",
  back: {
    message: { x: 0.125 + 0.28, y: 0.125 + 0.28, w: 2.68, h: 4 - 0.56 },
    zones: [
      { kind: "postage", rect: { x: 0.125 + 6 - 0.28 - 0.9, y: 0.125 + 0.28, w: 0.9, h: 1.05 } },
      { kind: "address", rect: { x: 0.125 + 3.3, y: 0.125 + 1.7, w: 2.42, h: 1.9 } },
    ],
  },
  fileFormat: "pdf",
  verified: true,
  source: "USPS First-Class postcard maximum (6 × 4.25 in) — 6 × 4 in card",
};

/**
 * Lob 4×6 postcard. Lob prints the address, barcode and postage inside an ink-free zone on the back.
 * Full-bleed artwork is 6.25 × 4.25 in (1875 × 1275 px at 300 dpi).
 */
const LOB_4X6: PrintSpec = {
  id: "lob-4x6",
  label: "4 × 6 in · Lob",
  provider: "lob",
  size: "6 × 4 in",
  trimW: 6,
  trimH: 4,
  bleed: 0.125,
  safe: 0.125,
  dpi: 300,
  addressing: "provider",
  back: {
    message: { x: 0.125 + 0.2, y: 0.125 + 0.2, w: 2.12, h: 4 - 0.4 },
    zones: [{ kind: "inkfree", rect: { x: 6.25 - 0.275 - 3.2835, y: 4.25 - 0.25 - 2.375, w: 3.2835, h: 2.375 } }],
  },
  fileFormat: "pdf",
  verified: false,
  source: "Lob 4x6 postcard template",
};

/** The built-in simulator prints nothing; it uses A6 so the whole flow can be exercised. */
const SIM_A6: PrintSpec = {
  ...A6_SELF,
  id: "sim-a6",
  label: "A6 · simulated printer",
  provider: "simulated",
  addressing: "provider",
  back: {
    message: A6_SELF.back.message,
    zones: [{ kind: "inkfree", rect: { x: (3 + 82) * MM, y: (3 + 38) * MM, w: 61 * MM, h: 60 * MM } }],
  },
  source: "Simulated — mirrors a typical provider-addressed A6 back",
};

export const PRINT_SPECS: PrintSpec[] = [SIM_A6, LOB_4X6, A6_SELF, US_4X6_SELF];

export function getSpec(id: string): PrintSpec {
  const spec = PRINT_SPECS.find((s) => s.id === id);
  if (!spec) throw new Error(`Unknown print spec: ${id}`);
  return spec;
}

export function registerSpec(spec: PrintSpec): void {
  const i = PRINT_SPECS.findIndex((s) => s.id === spec.id);
  if (i >= 0) PRINT_SPECS[i] = spec;
  else PRINT_SPECS.push(spec);
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Pixel geometry of one side of a card. Portrait swaps the axes of the front only. */
export interface Geo {
  W: number;
  H: number;
  u: number; // pixels per inch
  bleed: number;
  safe: number;
  trim: Rect;
  live: Rect; // trim inset by the safe margin
  portrait: boolean;
  pt: (points: number) => number;
  inch: (inches: number) => number;
}

export function geometry(spec: PrintSpec, portrait = false): Geo {
  const u = spec.dpi;
  // Keep trim and bleed fractional (⅛ in at 300 dpi is 37.5 px) and round only the outer
  // canvas, so the file is exactly the size a printer specifies — 1875 × 1275 for Lob.
  const tw = (portrait ? spec.trimH : spec.trimW) * u;
  const th = (portrait ? spec.trimW : spec.trimH) * u;
  const bleed = spec.bleed * u;
  const safe = spec.safe * u;
  const trim = { x: bleed, y: bleed, w: tw, h: th };
  return {
    W: Math.round(tw + 2 * bleed),
    H: Math.round(th + 2 * bleed),
    u,
    bleed,
    safe,
    trim,
    live: { x: trim.x + safe, y: trim.y + safe, w: tw - 2 * safe, h: th - 2 * safe },
    portrait,
    pt: (points) => (points / 72) * u,
    inch: (inches) => inches * u,
  };
}

export function rectPx(r: RectIn, u: number): Rect {
  return { x: r.x * u, y: r.y * u, w: r.w * u, h: r.h * u };
}
