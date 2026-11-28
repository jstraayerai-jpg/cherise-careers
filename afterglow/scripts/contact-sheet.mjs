// Developer tool: tile a folder of JPEGs into one image for a quick look.
//   node scripts/contact-sheet.mjs <dir> <out.jpg> [nameFilter] [columns]
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const [dir, out, filter = "", columns = "4"] = process.argv.slice(2);
const files = fs.readdirSync(dir).filter((f) => /\.(jpe?g|png)$/.test(f) && f.includes(filter)).sort();
const cell = 420;
const pad = 24;
const cols = Number(columns);
const rows = Math.ceil(files.length / cols);
const layers = [];
for (let i = 0; i < files.length; i++) {
  const img = await sharp(path.join(dir, files[i])).resize(cell, cell, { fit: "inside" }).toBuffer({ resolveWithObject: true });
  layers.push({
    input: img.data,
    left: pad + (i % cols) * (cell + pad) + Math.round((cell - img.info.width) / 2),
    top: pad + Math.floor(i / cols) * (cell + pad) + Math.round((cell - img.info.height) / 2),
  });
}
await sharp({ create: { width: pad + cols * (cell + pad), height: pad + rows * (cell + pad), channels: 3, background: "#8d8a86" } })
  .composite(layers)
  .jpeg({ quality: 88 })
  .toFile(out);
console.log(`${files.length} images → ${out}`);
