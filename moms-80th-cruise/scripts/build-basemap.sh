#!/usr/bin/env bash
# Builds the offline Mediterranean basemap (land + country borders) from Natural Earth 1:10m
# (public domain, via the world-atlas npm package). Used as a fallback beneath online map tiles.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=src/data/geo
mkdir -p "$OUT"
npx mapshaper node_modules/world-atlas/countries-10m.json \
  -clip bbox=-10,27,40,48.5 \
  -simplify 60% keep-shapes \
  -o "$OUT/med-countries.json" format=topojson quantization=1e5
ls -la "$OUT"
