import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import opentype from "opentype.js";
import { FONT_FILES, type FontKey, type FontSet } from "../../../shared/postcard/text.ts";

let cached: FontSet | null = null;

export function fontPath(key: FontKey): string {
  const { pkg, file } = FONT_FILES[key];
  const require = createRequire(path.join(process.cwd(), "package.json"));
  const pkgJson = require.resolve(`${pkg}/package.json`);
  return path.join(path.dirname(pkgJson), "files", file);
}

/** The postcard typefaces, parsed once. Outlines are drawn from these on both server and client. */
export function loadFonts(): FontSet {
  if (cached) return cached;
  const set = {} as FontSet;
  for (const key of Object.keys(FONT_FILES) as FontKey[]) {
    const buf = fs.readFileSync(fontPath(key));
    set[key] = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  }
  cached = set;
  return set;
}
