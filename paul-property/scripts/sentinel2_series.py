"""Sentinel-2 L2A (Copernicus, via the public AWS 'sentinel-cogs' bucket) time series
for the Paúl (Mafra) property.

For each year, summer (Jun-Aug) and spring (Mar-May) scenes on MGRS tile 29SMD are listed
straight from S3 (no STAC API needed), each scene's own STAC item JSON gives cloud cover and
processing baseline, and only a small window around the target is read (HTTP range requests
on the Cloud-Optimised GeoTIFFs).

Outputs:
  data/sentinel2_ndvi.csv          one row per usable scene
  imagery/sentinel2/TCI_<date>.png  true-colour 600 m x 600 m crop, one clear scene per year

Resolution is 10 m/pixel: the property occupies only a handful of pixels. This series
can show vegetation trends (clearing vs. overgrowth), never individual structures.
"""
import csv, json, os, re, sys, urllib.request
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from pyproj import Transformer
from PIL import Image

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".tif")
os.environ.setdefault("CURL_CA_BUNDLE", "/root/.ccr/ca-bundle.crt")

BASE = "https://s3.us-west-2.amazonaws.com/sentinel-cogs"
LAT, LON = 38.9551944, -9.3802778
OUT = sys.argv[1] if len(sys.argv) > 1 else "."
x, y = Transformer.from_crs(4326, 32629, always_xy=True).transform(LON, LAT)


def ls(prefix):
    xml = urllib.request.urlopen(f"{BASE}/?list-type=2&delimiter=/&prefix={prefix}", timeout=60).read().decode()
    return re.findall(r"<Prefix>([^<]*/)</Prefix>", xml)[1:]


def read(scene, band, half):
    with rasterio.open(f"/vsicurl/{BASE}/{scene}{band}.tif") as ds:
        w = from_bounds(x - half, y - half, x + half, y + half, ds.transform)
        return ds.read(1, window=w, boundless=True, fill_value=0).astype("float32")


rows, thumbs = [], {}
os.makedirs(f"{OUT}/imagery/sentinel2", exist_ok=True)
for year in range(2016, 2027):
    for season, months in (("spring", (3, 4, 5)), ("summer", (6, 7, 8))):
        scenes = []
        for m in months:
            try:
                scenes += ls(f"sentinel-s2-l2a-cogs/29/S/MD/{year}/{m}/")
            except Exception as e:
                print("list fail", year, m, e)
        meta = []
        for s in scenes:
            name = s.rstrip("/").split("/")[-1]
            try:
                item = json.load(urllib.request.urlopen(f"{BASE}/{s}{name}.json", timeout=60))
            except Exception:
                continue
            p = item["properties"]
            meta.append((p.get("eo:cloud_cover", 100), s, name, p))
        meta.sort(key=lambda t: t[0])
        used = 0
        for cc, s, name, p in meta:
            if used >= 3 or cc > 40:
                break
            try:
                scl = read(s, "SCL", 200)  # 20 m band
                # keep vegetation(4), bare soil(5); reject cloud/shadow/etc. in the window centre
                c = scl[scl.shape[0] // 2 - 2: scl.shape[0] // 2 + 3, scl.shape[1] // 2 - 2: scl.shape[1] // 2 + 3]
                if not np.isin(c, [4, 5]).all():
                    continue
                red, nir = read(s, "B04", 200), read(s, "B08", 200)
            except Exception as e:
                print("read fail", name, e)
                continue
            base = float(p.get("s2:processing_baseline", "0") or 0)
            if base >= 4.0 and not p.get("earthsearch:boa_offset_applied", False):
                red, nir = red - 1000, nir - 1000
            ndvi = (nir - red) / np.maximum(nir + red, 1)
            cy, cx = ndvi.shape[0] // 2, ndvi.shape[1] // 2
            core = ndvi[cy - 1: cy + 2, cx - 1: cx + 2]          # ~30 m x 30 m on the target
            yy, xx = np.mgrid[: ndvi.shape[0], : ndvi.shape[1]]
            d = np.hypot(yy - cy, xx - cx) * 10
            ring = ndvi[(d >= 60) & (d <= 200)]                   # 60-200 m surroundings
            date = p["datetime"][:10]
            rows.append(dict(date=date, season=season, scene=name, cloud_cover=round(cc, 2),
                             baseline=base, ndvi_target=round(float(core.mean()), 4),
                             ndvi_ring=round(float(ring.mean()), 4)))
            print(rows[-1])
            used += 1
            if season == "summer" and year not in thumbs:
                tci = []
                with rasterio.open(f"/vsicurl/{BASE}/{s}TCI.tif") as ds:
                    w = from_bounds(x - 300, y - 300, x + 300, y + 300, ds.transform)
                    tci = ds.read(window=w, boundless=True)
                img = Image.fromarray(np.moveaxis(tci, 0, -1)).resize((240, 240), Image.NEAREST)
                img.save(f"{OUT}/imagery/sentinel2/TCI_{date}.png")
                thumbs[year] = date

with open(f"{OUT}/data/sentinel2_ndvi.csv", "w", newline="") as f:
    wr = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    wr.writeheader(); wr.writerows(rows)
print("thumbs", thumbs)
