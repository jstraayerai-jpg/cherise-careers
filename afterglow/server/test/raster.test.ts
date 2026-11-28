/**
 * Pixels and paper. What is sent to a printer must be exactly the size the printer
 * specifies, show the crop the parent approved, and leave the printer's address zone
 * free of ink.
 */
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { PhotoPlacement, PostcardDesign } from "../../shared/types.ts";
import { buildBackPlan, buildFrontPlan } from "../../shared/postcard/render.ts";
import { getSpec, rectPx } from "../../shared/postcard/specs.ts";
import { getPalette } from "../../shared/postcard/templates.ts";
import { archiveArtwork } from "../src/fulfillment/orders.ts";
import { approveEdition } from "../src/pipeline.ts";
import { buildPdf, rasterize } from "../src/postcards/raster.ts";
import { addPhoto, drain, household, http, makeCtx, person, preparedWeek, sessionCookie, type T } from "./helpers.ts";

const svgJpeg = (w: number, h: number, inner: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${inner}</svg>`)).jpeg({ quality: 95 }).toBuffer();

/** Left half red, right half blue, a green band along the top. */
const flag = (w: number, h: number) => svgJpeg(w, h, `<rect width="${w / 2}" height="${h}" fill="#d01010"/><rect x="${w / 2}" width="${w / 2}" height="${h}" fill="#1020d0"/><rect width="${w}" height="${h * 0.15}" fill="#10b020"/>`);

async function pixels(buf: Buffer) {
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => {
    const i = (Math.round(y) * info.width + Math.round(x)) * 3;
    return [data[i], data[i + 1], data[i + 2]] as [number, number, number];
  };
  return { at, width: info.width, height: info.height, data };
}
const isRed = ([r, g, b]: number[]) => r > 150 && g < 90 && b < 90;
const isBlue = ([r, g, b]: number[]) => b > 150 && r < 90 && g < 90;
const isGreen = ([r, g, b]: number[]) => g > 120 && r < 90 && b < 90;

function design(photos: PhotoPlacement[], over: Partial<PostcardDesign> = {}): PostcardDesign {
  return {
    templateId: "full",
    orientation: "landscape",
    palette: "ivory",
    voice: "serif",
    language: "en",
    photos,
    text: { title: "Noah", kicker: "Week 47", caption: "The week he found the swing", dateline: "16–22 November 2026", greeting: "Dear Grandma,", message: "Noah found the swing this week and would not get off it. We stayed until the sun went down.", signoff: "With love, Noah" },
    seriesNumber: 3,
    ...over,
  };
}

async function onePhoto(t: T, hh: string, buffer: Buffer, focus = { x: 0.5, y: 0.5 }, zoom = 1): Promise<PhotoPlacement> {
  const id = await addPhoto(t, hh, { buffer });
  const meta = await sharp(buffer).metadata();
  return { mediaId: id, width: meta.width!, height: meta.height!, focus, zoom };
}

describe("print files are exactly the size the printer asks for", () => {
  it("Lob 4×6: 1875 × 1275 px at 300 dpi, front and back", async () => {
    const t = makeCtx();
    const hh = household(t);
    const spec = getSpec("lob-4x6");
    const d = design([await onePhoto(t, hh, await flag(2400, 1600))]);

    const front = await rasterize(t.ctx, hh, buildFrontPlan(d, spec, t.ctx.fonts), { forPrint: true });
    const back = await rasterize(t.ctx, hh, buildBackPlan(d, spec, t.ctx.fonts, { mode: "print" }), { forPrint: true });
    for (const side of [front, back]) {
      const meta = await sharp(side).metadata();
      expect(meta.format).toBe("jpeg");
      expect([meta.width, meta.height]).toEqual([1875, 1275]);
      expect(meta.density).toBe(300);
      expect(meta.chromaSubsampling).toBe("4:4:4"); // small type stays crisp
    }
  });

  it("a portrait front is turned to the landscape sheet for print, but previews upright", async () => {
    const t = makeCtx();
    const hh = household(t);
    const spec = getSpec("lob-4x6");
    const d = design([await onePhoto(t, hh, await flag(1600, 2400))], { orientation: "portrait" });
    const plan = buildFrontPlan(d, spec, t.ctx.fonts);

    const print = await sharp(await rasterize(t.ctx, hh, plan, { forPrint: true })).metadata();
    expect([print.width, print.height]).toEqual([1875, 1275]);

    const preview = await rasterize(t.ctx, hh, plan, { scale: 0.4 });
    const meta = await sharp(preview).metadata();
    expect([meta.width, meta.height]).toEqual([510, 750]);
    // upright: green band along the top, red on the left
    const px = await pixels(preview);
    expect(isGreen(px.at(255, 30))).toBe(true);
    expect(isRed(px.at(120, 400))).toBe(true);
    expect(isBlue(px.at(390, 400))).toBe(true);
  });

  it("A6: 154 × 111 mm with bleed, 1819 × 1311 px", async () => {
    const t = makeCtx();
    const hh = household(t);
    const d = design([await onePhoto(t, hh, await flag(2400, 1600))]);
    for (const id of ["a6-self", "sim-a6"]) {
      const meta = await sharp(await rasterize(t.ctx, hh, buildFrontPlan(d, getSpec(id), t.ctx.fonts), { forPrint: true })).metadata();
      expect([meta.width, meta.height], id).toEqual([1819, 1311]);
      expect(meta.density, id).toBe(300);
    }
  });

  it("the PDF has two pages at trim-plus-bleed size, with the trim box inset by the bleed", async () => {
    const t = makeCtx();
    const hh = household(t);
    const spec = getSpec("lob-4x6");
    const d = design([await onePhoto(t, hh, await flag(2400, 1600))]);
    const front = await rasterize(t.ctx, hh, buildFrontPlan(d, spec, t.ctx.fonts), { forPrint: true });
    const back = await rasterize(t.ctx, hh, buildBackPlan(d, spec, t.ctx.fonts, { mode: "print" }), { forPrint: true });

    const pdf = await PDFDocument.load(await buildPdf(front, back, { width: 1875, height: 1275, dpi: 300, bleedPx: 37.5 }, "test card"));
    expect(pdf.getPageCount()).toBe(2);
    for (const page of pdf.getPages()) {
      expect(page.getWidth()).toBeCloseTo(450, 3); // 6.25 in
      expect(page.getHeight()).toBeCloseTo(306, 3); // 4.25 in
      const trim = page.getTrimBox();
      expect([trim.x, trim.y, trim.width, trim.height].map((v) => Math.round(v * 100) / 100)).toEqual([9, 9, 432, 288]); // 6 × 4 in, ⅛ in in from each edge
      const bleed = page.getBleedBox();
      expect([bleed.x, bleed.y, Math.round(bleed.width), Math.round(bleed.height)]).toEqual([0, 0, 450, 306]);
    }
    expect(pdf.getTitle()).toBe("test card");
  });
});

describe("the printer's ink-free zone", () => {
  it("is pure white in the Lob print file, while the rest of the back carries the message", async () => {
    const t = makeCtx();
    const hh = household(t);
    const spec = getSpec("lob-4x6");
    const d = design([await onePhoto(t, hh, await flag(1200, 800))]);
    const plan = buildBackPlan(d, spec, t.ctx.fonts, { mode: "print", addressee: "Carol Bennett", address: { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" } });
    const px = await pixels(await rasterize(t.ctx, hh, plan, { forPrint: true }));

    const zone = rectPx(spec.back.zones[0].rect, spec.dpi);
    // the documented rectangle: 3.2835 × 2.375 in, 0.275 in from the right, 0.25 in from the bottom
    expect(zone.w / 300).toBeCloseTo(3.2835, 4);
    expect(zone.h / 300).toBeCloseTo(2.375, 4);
    expect((1875 - (zone.x + zone.w)) / 300).toBeCloseTo(0.275, 3);
    expect((1275 - (zone.y + zone.h)) / 300).toBeCloseTo(0.25, 3);

    let nonWhite = 0;
    let sampled = 0;
    for (let y = Math.ceil(zone.y) + 2; y < zone.y + zone.h - 2; y += 3) {
      for (let x = Math.ceil(zone.x) + 2; x < zone.x + zone.w - 2; x += 3) {
        const [r, g, b] = px.at(x, y);
        sampled++;
        if (r < 254 || g < 254 || b < 254) nonWhite++;
      }
    }
    expect(sampled).toBeGreaterThan(50_000);
    expect(nonWhite).toBe(0);

    // The message column, by contrast, has ink in it — the file is not simply blank.
    const msg = rectPx(spec.back.message, spec.dpi);
    let ink = 0;
    for (let y = msg.y; y < msg.y + msg.h; y += 2) for (let x = msg.x; x < msg.x + msg.w; x += 2) if (px.at(x, y)[0] < 110) ink++;
    expect(ink).toBeGreaterThan(500);
  });

  it("shows the address in the on-screen preview of the same card", async () => {
    const t = makeCtx();
    const hh = household(t);
    const spec = getSpec("lob-4x6");
    const d = design([await onePhoto(t, hh, await flag(1200, 800))]);
    const plan = buildBackPlan(d, spec, t.ctx.fonts, { mode: "preview", addressee: "Carol Bennett", address: { line1: "1425 Seagrape Lane", city: "Sarasota", region: "FL", postalCode: "34236", country: "US" }, providerLabel: "Lob" });
    const px = await pixels(await rasterize(t.ctx, hh, plan, { scale: 1 }));
    const zone = rectPx(spec.back.zones[0].rect, spec.dpi);
    let ink = 0;
    for (let y = zone.y; y < zone.y + zone.h; y += 2) for (let x = zone.x; x < zone.x + zone.w; x += 2) if (px.at(x, y)[0] < 110) ink++;
    expect(ink).toBeGreaterThan(300);
  });
});

describe("what you approve is what is printed", () => {
  it("draws the photograph the right way round, edge to edge", async () => {
    const t = makeCtx();
    const hh = household(t);
    const d = design([await onePhoto(t, hh, await flag(2400, 1600))]);
    const px = await pixels(await rasterize(t.ctx, hh, buildFrontPlan(d, getSpec("lob-4x6"), t.ctx.fonts), { forPrint: true }));
    expect(isRed(px.at(300, 700))).toBe(true);
    expect(isBlue(px.at(1500, 700))).toBe(true);
    expect(isGreen(px.at(900, 40))).toBe(true);
    // full bleed: colour right into the corners, no paper showing
    expect(isGreen(px.at(2, 2))).toBe(true);
    expect(isBlue(px.at(1872, 1272))).toBe(true);
  });

  it("crops around the chosen focus — identically in the quick preview and in the print file", async () => {
    const t = makeCtx();
    const hh = household(t);
    // a wide photograph whose only red thing is at the far right
    const wide = await svgJpeg(3000, 1000, `<rect width="3000" height="1000" fill="#e8e0d0"/><rect x="2600" y="250" width="300" height="500" fill="#d01010"/>`);
    const id = await addPhoto(t, hh, { buffer: wide });
    const spec = getSpec("lob-4x6");
    const at = (fx: number) => design([{ mediaId: id, width: 3000, height: 1000, focus: { x: fx, y: 0.5 }, zoom: 1 }], { orientation: "portrait" });

    for (const opts of [{ forPrint: true }, { scale: 0.3 }]) {
      const right = await pixels(await rasterize(t.ctx, hh, buildFrontPlan(at(0.92), spec, t.ctx.fonts), { ...opts, forPrint: false, scale: "scale" in opts ? opts.scale : 1 }));
      const left = await pixels(await rasterize(t.ctx, hh, buildFrontPlan(at(0.08), spec, t.ctx.fonts), { ...opts, forPrint: false, scale: "scale" in opts ? opts.scale : 1 }));
      const centre = (p: Awaited<ReturnType<typeof pixels>>) => p.at(p.width / 2, p.height / 2);
      expect(isRed(centre(right)), JSON.stringify(opts)).toBe(true);
      expect(isRed(centre(left)), JSON.stringify(opts)).toBe(false);
    }
  });

  it("zooming in enlarges the subject by the amount asked for", async () => {
    const t = makeCtx();
    const hh = household(t);
    const dot = await svgJpeg(2400, 1600, `<rect width="2400" height="1600" fill="#e8e0d0"/><rect x="1080" y="680" width="240" height="240" fill="#d01010"/>`);
    const id = await addPhoto(t, hh, { buffer: dot });
    const spec = getSpec("lob-4x6");
    const redArea = async (zoom: number) => {
      const px = await pixels(await rasterize(t.ctx, hh, buildFrontPlan(design([{ mediaId: id, width: 2400, height: 1600, focus: { x: 0.5, y: 0.5 }, zoom }]), spec, t.ctx.fonts), { scale: 0.4 }));
      let n = 0;
      for (let i = 0; i < px.data.length; i += 3) if (isRed([px.data[i], px.data[i + 1], px.data[i + 2]])) n++;
      return n;
    };
    const one = await redArea(1);
    const two = await redArea(2);
    expect(one).toBeGreaterThan(500);
    expect(two / one).toBeGreaterThan(3.6);
    expect(two / one).toBeLessThan(4.4);
  });

  it("an arched window shows paper outside the arch and the photograph inside it", async () => {
    const t = makeCtx();
    const hh = household(t);
    const spec = getSpec("lob-4x6");
    const d = design([await onePhoto(t, hh, await svgJpeg(1500, 2000, `<rect width="1500" height="2000" fill="#1020d0"/>`))], { templateId: "arch", palette: "sage" });
    const plan = buildFrontPlan(d, spec, t.ctx.fonts);
    const px = await pixels(await rasterize(t.ctx, hh, plan, { forPrint: true }));
    const slot = plan.photos[0].slot;
    const paper = getPalette("sage").paper;
    const want = [parseInt(paper.slice(1, 3), 16), parseInt(paper.slice(3, 5), 16), parseInt(paper.slice(5, 7), 16)];
    const corner = px.at(slot.x + 6, slot.y + 6); // inside the window's box, outside the curve
    for (let i = 0; i < 3; i++) expect(Math.abs(corner[i] - want[i])).toBeLessThan(6);
    expect(isBlue(px.at(slot.x + slot.w / 2, slot.y + slot.h / 2))).toBe(true);
    expect(isBlue(px.at(slot.x + slot.w / 2, slot.y + 6))).toBe(true); // the crown of the arch
    expect(isBlue(px.at(slot.x + 6, slot.y + slot.h - 6))).toBe(true); // square at the foot
  });

  it("can stamp a proof so it cannot be mistaken for a final file", async () => {
    const t = makeCtx();
    const hh = household(t);
    const d = design([await onePhoto(t, hh, await flag(1200, 800))]);
    const plan = buildFrontPlan(d, getSpec("sim-a6"), t.ctx.fonts);
    const clean = await rasterize(t.ctx, hh, plan, { scale: 0.3 });
    const marked = await rasterize(t.ctx, hh, plan, { scale: 0.3, watermark: "SIMULATED" });
    expect(Buffer.compare(clean, marked)).not.toBe(0);
  });
});

describe("the archived card is the card that was sent", () => {
  it("keeps the exact artwork and PDF of an order, and does not re-render it later", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    approveEdition(t.ctx, hh, edition.id, null, "parent");
    await drain(t);

    const card = t.ctx.db.prepare("SELECT id, front_key, back_key, pdf_key FROM postcards").get() as { id: string; front_key: string; back_key: string; pdf_key: string };
    const front = await t.ctx.storage.get(card.front_key);
    expect([(await sharp(front).metadata()).width, (await sharp(front).metadata()).height]).toEqual([1819, 1311]);
    expect((await PDFDocument.load(await t.ctx.storage.get(card.pdf_key))).getPageCount()).toBe(2);

    const again = await archiveArtwork(t.ctx, hh, card.id);
    expect(Buffer.compare(again.front, front)).toBe(0);
    expect(Buffer.compare(again.back, await t.ctx.storage.get(card.back_key))).toBe(0);
  });
});

describe("downloading print files", () => {
  it("serves the card's own format, and a print-it-yourself format with the address typeset", async () => {
    const t = makeCtx();
    const hh = household(t);
    person(t, hh);
    const edition = await preparedWeek(t, hh);
    const card = edition.postcards[0];
    const me = (await http(t)).as(sessionCookie(t, hh));

    const pdf = await me.get(`/api/postcards/${card.id}/export?kind=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(String(pdf.headers["content-disposition"])).toMatch(/^attachment; filename="afterglow-grandma-.*sim-a6\.pdf"$/);
    expect((await PDFDocument.load(pdf.raw)).getPageCount()).toBe(2);

    const front = await me.get(`/api/postcards/${card.id}/export?kind=front`);
    expect(front.headers["content-type"]).toBe("image/jpeg");
    expect([(await sharp(front.raw).metadata()).width, (await sharp(front.raw).metadata()).height]).toEqual([1819, 1311]);

    const self = await me.get(`/api/postcards/${card.id}/export?kind=back&spec=us-4x6-self`);
    expect(self.status).toBe(200);
    const meta = await sharp(self.raw).metadata();
    expect([meta.width, meta.height]).toEqual([1875, 1275]);
    // the self-print back carries the address: there is ink where the address block sits
    const spec = getSpec("us-4x6-self");
    const zone = rectPx(spec.back.zones.find((z) => z.kind === "address")!.rect, spec.dpi);
    const px = await pixels(self.raw);
    let ink = 0;
    for (let y = zone.y; y < zone.y + zone.h; y += 2) for (let x = zone.x; x < zone.x + zone.w; x += 2) if (px.at(x, y)[0] < 110) ink++;
    expect(ink).toBeGreaterThan(300);

    expect((await me.get(`/api/postcards/${card.id}/export?kind=pdf&spec=no-such-format`)).status).toBe(400);
    expect((await me.get(`/api/postcards/${card.id}/export?kind=gif`)).status).toBe(400);
  });
});
