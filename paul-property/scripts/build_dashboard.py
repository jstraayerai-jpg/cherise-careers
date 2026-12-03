"""Assemble dashboard/index.html as one self-contained file (Leaflet, data and static images inlined)."""
import base64, csv, io, json, os, statistics
from collections import defaultdict
from PIL import Image

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(R, *a)

C = "https://cartografia.dgterritorio.gov.pt/wms/"
O = "https://ortos.dgterritorio.gov.pt/wms/"
DGT = [
    dict(year="1995", url=C + "ortos1995", layer="Ortos1995-FalsaCor", label="1 m, false colour (CNIG)", res="1 m"),
    dict(year="2004–06", url=C + "ortos2004-2006", layer="Ortos2004-2006-RGB", label="50 cm, Vexcel UltraCam flight", res="0.5 m"),
    dict(year="2007", url=C + "ortos2007", layer="Ortos2007-RGB", label="50 cm national flight", res="0.5 m"),
    dict(year="2010", url=C + "ortos2010", layer="Ortos2010-RGB", label="50 cm national flight", res="0.5 m"),
    dict(year="2012", url=C + "ortos2012", layer="Ortos2012-RGB", label="50 cm national flight", res="0.5 m"),
    dict(year="2015", url=C + "ortos2015", layer="Ortos2015-RGB", label="national flight", res="0.25–0.5 m"),
    dict(year="2018", url=C + "ortos2018", layer="Ortos2018-RGB", label="25 cm national flight", res="0.25 m"),
    dict(year="2023", url=O + "ortosat2023", layer="ortoSat2023-CorVerdadeira", label="OrtoSat 30 cm satellite mosaic", res="0.3 m"),
    dict(year="2025", url=O + "ortos2025", layer="Ortos2025-RGB", label="25 cm flight, Mar–Jul 2025", res="0.25 m"),
    dict(key="caop", overlay=True, url="https://geo2.dgterritorio.gov.pt/geoserver/caop_continente/wms", layer="cont_freguesias", label="Freguesia boundaries (CAOP, DGT)", year=""),
    dict(key="cad", overlay=True, url="https://snicws.dgterritorio.gov.pt/geoserver/inspire/ows", layer="cadastralparcel", label="Cadastral parcels (SNIC, DGT)", year=""),
    dict(key="maf", overlay=True, url="https://geo2.dgterritorio.gov.pt/geoserver/maf/wms", layer="MAF1951_1980", label="Agricultural & forest map 1951–80 (DGT)", year=""),
]


def img_uri(path, max_w=None, q=82):
    im = Image.open(path).convert("RGB")
    if max_w and im.width > max_w:
        im = im.resize((max_w, round(im.height * max_w / im.width)), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, "JPEG", quality=q)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()


g = defaultdict(list)
for r in csv.DictReader(open(P("data", "sentinel2_ndvi.csv"))):
    g[(int(r["date"][:4]), r["season"])].append((float(r["ndvi_target"]), float(r["ndvi_ring"])))
ndvi = [dict(year=y, season=s, target=round(statistics.mean(a for a, _ in v), 3), ring=round(statistics.mean(b for _, b in v), 3), n=len(v))
        for (y, s), v in sorted(g.items())]

t = open(P("dashboard", "template.html")).read()
rep = {
    "/*LEAFLET_CSS*/": open(P("dashboard", "vendor", "leaflet.css")).read(),
    "/*LEAFLET_JS*/": open(P("dashboard", "vendor", "leaflet.js")).read(),
    "/*WAYBACK*/": open(P("dashboard", "wayback_releases.json")).read(),
    "/*EVIDENCE*/": json.dumps(json.load(open(P("data", "evidence_log.json"))), ensure_ascii=False),
    "/*NDVI*/": json.dumps(ndvi),
    "/*DGT*/": json.dumps(DGT, ensure_ascii=False),
    "/*LETTERS*/": json.dumps(open(P("docs", "cartas_pt.md")).read(), ensure_ascii=False),
    "__OSM17__": img_uri(P("imagery", "osm", "osm_z17.png"), 900),
    "__OSM19__": img_uri(P("imagery", "osm", "osm_z19.png"), 900),
    "__S2STRIP__": img_uri(P("imagery", "sentinel2", "strip.png")),
    "__SHEETWEDGE__": img_uri(P("imagery", "sheet_wedge_timeline.jpg"), 1400, 80),
    "__SHEETDGT__": img_uri(P("imagery", "sheet_dgt.jpg"), 1400, 78),
    "__SHEETWB__": img_uri(P("imagery", "sheet_wayback.jpg"), 1400, 78),
}
for k, v in rep.items():
    assert t.count(k) == 1, k
    t = t.replace(k, v.replace("</script", "<\\/script"))
open(P("dashboard", "index.html"), "w").write(t)
json.dump(ndvi, open(P("data", "sentinel2_ndvi_seasonal.json"), "w"), indent=1)
print("index.html", round(len(t) / 1024), "KB")
