/**
 * Composites a render plan into pixels. The same plan the browser previews is drawn
 * here at 300 dpi from the full-resolution masters, with all metadata left behind.
 */
import sharp, { type OverlayOptions } from "sharp";
import { PDFDocument } from "pdf-lib";
import { slotMaskSvg, type RenderPlan } from "../../../shared/postcard/render.ts";
import type { Ctx } from "../context.ts";
import { mediaFile } from "../media/repo.ts";

export interface RasterOptions {
  /** 1 = the spec's native resolution (print). Smaller values make quick previews. */
  scale?: number;
  format?: "jpeg" | "png";
  /** Turn portrait fronts to the landscape sheet and read the print masters. */
  forPrint?: boolean;
  /** Draw a "not for print" mark across the image (simulated proofs). */
  watermark?: string | null;
}

export async function rasterize(ctx: Ctx, householdId: string, plan: RenderPlan, opts: RasterOptions = {}): Promise<Buffer> {
  const scale = opts.scale ?? 1;
  const W = Math.round(plan.width * scale);
  const H = Math.round(plan.height * scale);
  const layers: OverlayOptions[] = [];

  for (const photo of plan.photos) {
    const variant = opts.forPrint || scale > 0.6 ? "print" : "display";
    const file = mediaFile(ctx, householdId, photo.mediaId, variant);
    const source = sharp(await ctx.storage.get(file.key), { failOn: "none" }).rotate();
    const meta = await source.clone().toBuffer({ resolveWithObject: true });
    // The plan's crop is in full-resolution pixels; the display variant is smaller.
    const k = meta.info.width / photo.natural.width;
    const left = Math.max(0, Math.min(meta.info.width - 1, Math.round(photo.src.left * k)));
    const top = Math.max(0, Math.min(meta.info.height - 1, Math.round(photo.src.top * k)));
    const width = Math.max(1, Math.min(meta.info.width - left, Math.round(photo.src.width * k)));
    const height = Math.max(1, Math.min(meta.info.height - top, Math.round(photo.src.height * k)));
    const x = Math.round(photo.slot.x * scale);
    const y = Math.round(photo.slot.y * scale);
    const w = Math.max(1, Math.min(W - x, Math.round((photo.slot.x + photo.slot.w) * scale) - x));
    const h = Math.max(1, Math.min(H - y, Math.round((photo.slot.y + photo.slot.h) * scale) - y));
    let tile = sharp(meta.data).extract({ left, top, width, height }).resize(w, h, { fit: "fill", kernel: "lanczos3" });
    if (photo.slot.shape !== "rect") {
      const mask = await sharp(Buffer.from(slotMaskSvg({ ...photo.slot, w, h }))).resize(w, h, { fit: "fill" }).png().toBuffer();
      tile = sharp(await tile.ensureAlpha().png().toBuffer()).composite([{ input: mask, blend: "dest-in" }]);
    }
    layers.push({ input: await tile.png().toBuffer(), left: x, top: y });
  }

  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${plan.width} ${plan.height}">${plan.overlay}</svg>`;
  layers.push({ input: Buffer.from(overlay), left: 0, top: 0 });
  if (opts.watermark) {
    const size = Math.round(H * 0.09);
    const mark = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g transform="rotate(-24 ${W / 2} ${H / 2})"><text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="${size}" fill="#B5654A" fill-opacity="0.55" letter-spacing="${size * 0.12}">${opts.watermark}</text></g></svg>`;
    layers.push({ input: Buffer.from(mark), left: 0, top: 0 });
  }

  let image = sharp({ create: { width: W, height: H, channels: 3, background: plan.background } }).composite(layers);
  if (opts.forPrint && plan.rotateForPrint) image = sharp(await image.png().toBuffer()).rotate(270);
  const density = Math.round(plan.dpi * scale);
  return opts.format === "png"
    ? image.png().withMetadata({ density }).toBuffer()
    : image.jpeg({ quality: 93, chromaSubsampling: "4:4:4", mozjpeg: true }).withMetadata({ density }).toBuffer();
}

/** A two-page, print-ready PDF at the exact trim size with bleed and trim boxes set. */
export async function buildPdf(front: Buffer, back: Buffer, plan: { width: number; height: number; dpi: number; bleedPx: number }, title: string): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setCreator("Afterglow");
  pdf.setProducer("Afterglow");
  const w = (plan.width / plan.dpi) * 72;
  const h = (plan.height / plan.dpi) * 72;
  const bleed = (plan.bleedPx / plan.dpi) * 72;
  for (const side of [front, back]) {
    const page = pdf.addPage([w, h]);
    page.drawImage(await pdf.embedJpg(side), { x: 0, y: 0, width: w, height: h });
    page.setBleedBox(0, 0, w, h);
    page.setTrimBox(bleed, bleed, w - 2 * bleed, h - 2 * bleed);
  }
  return Buffer.from(await pdf.save());
}
