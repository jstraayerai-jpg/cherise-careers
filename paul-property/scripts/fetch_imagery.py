"""Fetch real historical imagery around the target, same footprint and scale for every source.

- DGT orthophotos (WMS GetMap in EPSG:3763, 140 m x 140 m, 700 px = 0.2 m/px)
- Esri World Imagery Wayback: distinct releases at this tile (Esri tilemap method) + capture metadata
The official cadastral parcel AAA 001 792 884 (DGT) is drawn in red, the target in yellow.
Outputs: imagery/dgt/*.jpg, imagery/wayback/*.jpg, data/imagery_catalogue.json
"""
import io, json, math, os, sys, urllib.parse, urllib.request
from PIL import Image, ImageDraw
from pyproj import Transformer

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAT, LON = 38.9551944, -9.3802778
HALF = 70.0
to3763 = Transformer.from_crs(4326, 3763, always_xy=True).transform
cx, cy = to3763(LON, LAT)
BBOX = (cx - HALF, cy - HALF, cx + HALF, cy + HALF)
PX = 700
UA = {"User-Agent": "property-history-research/1.0 (one-off, low volume)"}

parcel = None
cad = json.load(open(os.path.join(R, "data/dgt/cadastro_bbox.json")))
rings = []
for f in cad["features"]:
    g = f["geometry"]; polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    for p in polys:
        rings.append((f["properties"]["label"], [to3763(x, y) for x, y in p[0]]))


def overlay(im, label):
    d = ImageDraw.Draw(im)
    s = im.width / (2 * HALF)
    P = lambda x, y: ((x - BBOX[0]) * s, (BBOX[3] - y) * s)
    for lab, ring in rings:
        w, col = (3, (255, 40, 30)) if lab == "AAA 001 792 884" else (1, (255, 220, 60))
        d.line([P(*q) for q in ring], fill=col, width=w)
    x, y = P(cx, cy); d.ellipse([x - 7, y - 7, x + 7, y + 7], outline=(255, 255, 0), width=2)
    d.rectangle([0, im.height - 22, im.width, im.height], fill=(0, 0, 0))
    d.text((6, im.height - 17), label, fill=(255, 255, 255))
    d.line([(im.width - 6 - 20 * s, im.height - 30), (im.width - 6, im.height - 30)], fill=(255, 255, 255), width=3)
    d.text((im.width - 6 - 20 * s, im.height - 44), "20 m", fill=(255, 255, 255))
    return im


def get(url, timeout=90):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read()


cat = []
os.makedirs(os.path.join(R, "imagery/dgt"), exist_ok=True)
os.makedirs(os.path.join(R, "imagery/wayback"), exist_ok=True)

C = "https://cartografia.dgterritorio.gov.pt/wms/"; O = "https://ortos.dgterritorio.gov.pt/wms/"
DGT = [("1995", C + "ortos1995", "Ortos1995-FalsaCor"), ("2004-06", C + "ortos2004-2006", "Ortos2004-2006-RGB"),
       ("2007", C + "ortos2007", "Ortos2007-RGB"), ("2010", C + "ortos2010", "Ortos2010-RGB"),
       ("2012", C + "ortos2012", "Ortos2012-RGB"), ("2015", C + "ortos2015", "Ortos2015-RGB"),
       ("2018", C + "ortos2018", "Ortos2018-RGB"), ("2023", O + "ortosat2023", "ortoSat2023-CorVerdadeira"),
       ("2025", O + "ortos2025", "Ortos2025-RGB")]
if "--skip-dgt" not in sys.argv:
    for yr, url, layer in DGT:
        q = dict(service="WMS", request="GetMap", version="1.3.0", layers=layer, styles="", crs="EPSG:3763",
                 bbox=",".join(f"{v:.2f}" for v in BBOX), width=PX, height=PX, format="image/jpeg")
        u = url + "?" + urllib.parse.urlencode(q)
        try:
            b = get(u)
            im = Image.open(io.BytesIO(b)).convert("RGB")
            ext = im.getextrema(); blank = all(lo == hi for lo, hi in ext)
            fn = f"imagery/dgt/dgt_{yr}.jpg"
            overlay(im, f"DGT orthophoto {yr} ({layer})").save(os.path.join(R, fn), quality=88)
            cat.append(dict(source="DGT", year=yr, layer=layer, url=u, file=fn, blank=blank))
            print("DGT", yr, "ok", "BLANK" if blank else "")
        except Exception as e:
            print("DGT", yr, "FAIL", str(e)[:120]); cat.append(dict(source="DGT", year=yr, layer=layer, url=u, error=str(e)[:200]))

# ---- Esri Wayback ----
rel = json.load(open(os.path.join(R, "dashboard/wayback_releases.json")))
ids = [r["id"] for r in rel]; byid = {r["id"]: r for r in rel}
Z = 19
n = 2 ** Z
fx = (LON + 180) / 360 * n; fy = (1 - math.asinh(math.tan(math.radians(LAT))) / math.pi) / 2 * n
col, row = int(fx), int(fy)
distinct = []
i = 0
while i < len(ids):
    t = json.loads(get(f"https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tilemap/{ids[i]}/{Z}/{row}/{col}"))
    if not t.get("data") or not t["data"][0]:
        break
    sel = int(t["select"][0]) if t.get("select") and t["select"][0] else ids[i]
    if sel not in distinct:
        distinct.append(sel)
    i = ids.index(sel) + 1 if sel in ids else i + 1
print("wayback distinct releases:", len(distinct))

# metres per pixel at Z in web mercator at this latitude
mpp = 156543.03392 * math.cos(math.radians(LAT)) / n
half_px = HALF / mpp
for rid in distinct:
    r = byid[rid]
    meta = {}
    try:
        g = json.dumps({"spatialReference": {"wkid": 4326}, "x": LON, "y": LAT})
        mq = (f"{r['meta']}/{min(23 - Z, 13)}/query?f=json&where=1%3D1&geometry={urllib.parse.quote(g)}&geometryType=esriGeometryPoint"
              "&spatialRel=esriSpatialRelIntersects&returnGeometry=false&outFields=SRC_DATE2,NICE_DESC,SRC_DESC,SAMP_RES,SRC_ACC")
        fs = json.loads(get(mq)).get("features", [])
        if fs:
            a = fs[0]["attributes"]
            from datetime import datetime, timezone
            meta = dict(capture=datetime.fromtimestamp(a["SRC_DATE2"] / 1000, timezone.utc).strftime("%Y-%m-%d") if a.get("SRC_DATE2") else None,
                        provider=a.get("NICE_DESC"), sensor=a.get("SRC_DESC"), res_m=a.get("SAMP_RES"), acc_m=a.get("SRC_ACC"))
    except Exception as e:
        meta = dict(error=str(e)[:120])
    big = Image.new("RGB", (256 * 3, 256 * 3))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            u = f"https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/{rid}/{Z}/{row + dy}/{col + dx}"
            try:
                big.paste(Image.open(io.BytesIO(get(u))).convert("RGB"), ((dx + 1) * 256, (dy + 1) * 256))
            except Exception:
                pass
    px, py = (fx - col + 1) * 256, (fy - row + 1) * 256
    crop = big.crop((round(px - half_px), round(py - half_px), round(px + half_px), round(py + half_px))).resize((PX, PX), Image.LANCZOS)
    # web-mercator crop vs PT-TM06 overlay: <0.5 m distortion over 140 m here (same centre, conformal), acceptable for annotation
    lab = f"Esri Wayback release {r['date']} | captured {meta.get('capture')} | {meta.get('provider') or ''} {meta.get('res_m') or ''} m"
    fn = f"imagery/wayback/wb_{meta.get('capture') or r['date']}_{rid}.jpg"
    overlay(crop, lab).save(os.path.join(R, fn), quality=88)
    cat.append(dict(source="Esri Wayback", release=r["date"], release_id=rid, file=fn, **meta))
    print("WB", r["date"], meta)

json.dump(cat, open(os.path.join(R, "data/imagery_catalogue.json"), "w"), indent=1, ensure_ascii=False)
