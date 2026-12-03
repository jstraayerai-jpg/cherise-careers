# Paúl (Mafra) property investigation — research report

**Target:** 38.9551944, −9.3802778 (WGS84) · ETRS89/PT-TM06 (EPSG:3763) M −108 107.7, P −78 425.6 · UTM 29N 29SMD
**Location:** Rua das Ladeiras, lugar de Paul (Paúl), freguesia de Mafra, concelho de Mafra, 2640-565
**Prepared:** 3 Dec 2026 · Dashboard: `paul-property/dashboard/index.html` (open in an ordinary browser)

Labels used: **[V]** verified fact · **[O]** observation from data retrieved here · **[I]** inference · **[S]** speculation · **[U]** unknown.

---

## 0. How this research was done, and its limits

- The research container's network policy blocked almost every Portuguese government host (DGT, SNIC, GeoMafra, BUPi, SIPA, DigitArq, Arquivo.pt), Esri imagery and OSM's APIs. A request to allow 20 named hosts was rejected by the environments service. Web *search* worked; web *page fetching* did not.
- **Retrieved and analysed directly:** OpenStreetMap renders; 59 cloud-free Copernicus Sentinel-2 L2A scenes, 2017–2026 (AWS Open Data); the Esri World Imagery Wayback catalogue (199 releases).
- **Built for your browser, which is not behind that proxy:** the dashboard loads DGT orthophotos (1995→2025), all Esri Wayback releases, the DGT cadastre, freguesia (CAOP), land-use regime (CRUS), REN/RAN, the Fototeca photo index and GeoMafra PDM services live, at the target. I could not run those calls myself, so their **results are not in this report**. Run them and the open items below can be closed.
- **Your satellite screenshot and video never reached this session.** Phase 3 is therefore a checklist, not an analysis (§3).
- No owner was searched for or named. No request was sent to any authority. Nothing was bought.

---

## 1. Phase 1: Geospatial identification

| Item | Finding | Label |
|---|---|---|
| Location | East edge of Rua das Ladeiras (an unpaved lane), ~10 m south of its junction with Caminho das Soldadas. OSM's "Paúl" place label sits on the point. | [O] OSM |
| Surroundings | Residential area across the lane (W/SW); two windmills ~350 m N near Caminho do Paúl / Rua do Vale Formoso; Ribeiro do Brejo ~250 m SE; Ribeira da Vidigueira and the A21 motorway further S/SW; Sobreiro village ~700 m W. | [O] OSM |
| Freguesia | Mafra (not Ericeira), by postcode 2640-565. | [V] medium-high; confirm with CAOP (dashboard button) |
| Name trap | A second Rua das Ladeiras exists at Charneca, Venda do Pinheiro (2665-506). | [V] |
| Cadastral regime | **Mafra has had the Cadastro Geométrico da Propriedade Rústica since 1 Jan 1944**, the first concelho converted. Rustic parcels are identified by **secção + parcel number (= artigo rústico)**. BUPi's georeferencing (RGG) does not apply here. | [V] high (AT Ofício-circulado 40125/2024; Lei 65/2019) |
| Parcel number, boundaries, area | **[U]** Not obtainable from this environment. Dashboard §3 "Fetch official parcels (DGT)" draws the parcel containing the point and computes its area; otherwise use the SNIC viewer. A boundary tracer is included for a field estimate. | [U] |
| Independent or part of a neighbour's? | **[U]** Test: does the cadastral parcel follow the stone retaining walls, and does it share a secção/artigo with the house across the lane? | [U] |

---

## 2. Phase 2: Historical imagery

### 2.1 Available sources (exact service addresses in `scripts/build_dashboard.py`)

| Year | Source | Resolution | Status |
|---|---|---|---|
| 1945–2002 | DGT Arquivo de Fotografia Aérea (~500k frames; 1947 RAF, 1958 USAF "voo americano"); index WFS `geo2.dgterritorio.gov.pt/geoserver/fototeca/wfs` | photo scale | Dashboard lists frames covering the point; scans must be ordered from DGT |
| 1951–80 | DGT agricultural & forest map MAF1951_1980 (WMS) | map | Dashboard overlay |
| 1995 | DGT/CNIG orthophoto (false colour only) | 1 m | Dashboard |
| 2004–06, 2007, 2010, 2012 | DGT national orthophotos | 0.5 m | Dashboard |
| 2015, 2018 | DGT orthophotos | 0.25–0.5 m | Dashboard |
| 2021 | DGT Ortos2021 | 0.25 m | **Does not cover Mafra** (north of 39.57° only) |
| 2023 | DGT OrtoSat (satellite) | 0.3 m | Dashboard |
| 2025 | DGT Ortos2025 (flown Mar–Jul) | 0.25 m | Dashboard |
| 2014→2026 | Esri World Imagery Wayback, 199 releases | ~0.3–0.6 m | Dashboard finds the *distinct* captures at this tile (Esri's own tilemap method) and reads capture date, provider, resolution and accuracy |
| 2017→2026 | Copernicus Sentinel-2 L2A | 10 m | **Retrieved here** (`data/sentinel2_ndvi.csv`, `imagery/sentinel2/`) |

### 2.2 What the retrieved Sentinel-2 data shows [O]

Method: for each spring (Mar–May) and summer (Jun–Aug), up to three scenes with ≤ 40 % cloud and a clear scene-classification mask at the target; NDVI on the 3×3-pixel (~30 m) window centred on the target, against a 60–200 m ring. Script: `scripts/sentinel2_series.py`.

| Summer | Target NDVI | Ring NDVI | Δ |
|---|---|---|---|
| 2017 | 0.348 | 0.502 | −0.154 |
| 2018 | 0.315 | 0.462 | −0.147 |
| 2019 | 0.374 | 0.477 | −0.103 |
| 2020 | 0.426 | 0.497 | −0.071 |
| 2021 | 0.414 | 0.534 | −0.119 |
| 2022 | 0.371 | 0.460 | −0.089 |
| 2023 | 0.386 | 0.494 | −0.107 |
| 2024 | 0.499 | 0.553 | −0.054 |
| 2025 | 0.525 | 0.562 | −0.036 |
| 2026 | 0.393 | 0.536 | **−0.143** |

- [O] In summer the target is browner than its surroundings. The gap narrowed from 2019 to 2025, then reopened sharply in summer 2026, while spring values stayed level with the ring.
- [I] Consistent with summer-green woody growth (brambles, shrubs, canopy) gradually taking over a formerly open or tended plot, i.e. ongoing abandonment, followed by **cutting or clearing between Aug 2025 and Jun 2026** (e.g. fuel-management clearance). Drought or mixing with the road pixel are alternative explanations.
- [O] A large patch ~80–120 m SW turned bright between Aug 2017 and Aug 2018 and stayed so, most likely the neighbouring development OSM maps as residential. It does not involve the target.
- Limitation: 10 m pixels cannot show the fountain, building or columns.

### 2.3 Questions the imagery must answer (run the dashboard)
First appearance of the building and circular feature; whether the columns carried a roof (a solid roof is visible from above, a trellis is not); old paths and garden beds; links to neighbouring buildings; when the canopy closed. **[U] until run.**

---

## 3. Phase 3: Architectural forensics (pending your media)

`scripts/extract_frames.sh video.mp4` extracts frames every 2 s, scene-change keyframes, a contact sheet and the video metadata (creation time, embedded GPS). What each feature can prove:

| Feature | Diagnostic | What would decide it |
|---|---|---|
| Circular basin + central stone mound | ~1–2 m diameter: filled well; 2–5 m: ornamental fountain or rockery; 6–12 m and flat-paved: eira (threshing floor) | Diameter; pipe or spout in the mound; render; a capped shaft |
| Small building with pots and pans | Cookware means it was used for cooking. Roof tile type, brick, wiring (cloth cable vs PVC) and joinery date it | Hearth, chimney, sink, dated packaging |
| Metal columns | Galvanised tube is typically 1960s or later; eyes or wires suggest a vine trellis (latada); cleats or brackets suggest a roof | Spacing, top fittings, vine stumps |
| Archway with tiled roof | Rustic-revival garden or estate entrance, common 1950s–1990s | Azulejo or name plate, gate hinges |
| Rectangular concrete tank | 20th-century irrigation reservoir | Inlet direction (well, spring, mains), overflow |
| Palms | Ornamental palms were planted widely 1960s–2000s; red palm weevil killed many Canary palms after ~2007 | Species, height (≈0.3–0.5 m a year), dead crowns |
| Retaining walls | Dry-stone suggests older agricultural terracing; mortared suggests a garden build | Construction joints |

---

## 4. Competing hypotheses (ranked; weights are judgement, 0–100)

| # | Hypothesis | Weight | For | Against | Decisive test |
|---|---|---|---|---|---|
| 1 | Private family leisure garden / weekend plot (quinta de recreio) with an outdoor cooking area | 70 | Ornamental fountain, arch, palms, pergola columns, cookware; a common saloio-belt pattern | Undocumented; tank and olives also suit farming | Imagery shows tended paths and beds, then overgrowth; video shows hearth and seating |
| 2 | Farm support plot with a leisure layer | 60 | Tank, olives, terraces; "paul" = wet ground, good for wells | Ornament exceeds farm need | Pre-1995 photos show a farm well or eira; tank inlet |
| 3 | Garden of a larger neighbouring property | 40 | Residential area across the lane; arch as an entrance | A lane separates them | Cadastre: same or different parcel |
| 4 | Former well or eira turned ornamental | 35 | A stone ring with a central heap of stones is what a filled well looks like | May be purpose-built | Diameter; 1947/1958 photos |
| 5 | Picnic / event venue / informal tasca | 15 | Cooking gear, gathering space | No licence, listing or press trace (E13); one small building | Câmara licence files; local memory |
| 6 | Plant nursery | 10 | Palms could be old stock | No trace; rows absent (to verify) | Rows or pots in imagery |
| 7 | Devotional garden | 8 | Circular feature could be a grotto | No niche or cross reported | Video |
| 8 | Pottery-related property | 5 | Sobreiro pottery centre 700 m away | No kiln reported; "pots and pans" = cookware; no olaria recorded in Paúl | Kiln, ash, waste sherds |

---

## 5. Phase 4: Local history

- [V] **Paul/Paúl**: lugar in the freguesia de Mafra (2640-565), with Caminho do Paul, Caminho das Soldadas, Rua Vale de Linhares (probably your "Vale de Linha"), Rua do Vale Formoso, Caminho da Giralda, Caminho Vinha das Pedras, Rua das Pereirinhas. INE: "Paúl (Paúl de Cima)", concelho de Mafra, 68 residents (2021) [medium: another Paúl near Azueira exists]. No "Paúl de Baixo" was found in Mafra.
- [V] *Paul* = marsh or waterlogged ground (medieval usage for flooded land). [I] Fits a valley with a high water table, good for wells and irrigated vegetable plots, in the saloio belt that supplied Lisbon.
- [V] **Sobreiro pottery**: José Franco (1920–2009), from a family of potters, revived his grandfather's workshop at 17; from the 1960s he built the Aldeia Típica (workshops, mills, bakery, figures) on the EN116. Later workshops were founded by his former workers (e.g. Olaria Norberto Batalha, 1984).
- [V] Leads: *Boletim Cultural da CM Mafra* (1999 pottery issue; 2022–23 ceramics article); "Carta de Património Municipal" in the 2023 PDM; the 2021 monograph on Murgeira/Cachouça/Barreiralva as a model.
- **Negative results** (searched in PT/EN with spelling variants): no business, restaurant, tasca, picnic park, event ground, nursery, chapel, festa, olaria or kiln on Rua das Ladeiras or in Paúl; no SIPA or DigitArq entry; no real-estate listing for this street. Absence of evidence only: small family places rarely leave a web trace.

---

## 6. Phase 5: Ownership — the lawful route

| Register | What it holds | Public? |
|---|---|---|
| Cadastro (DGT) | Parcel geometry; secção + number | Yes (viewer; certified extracts, about €5–10, unverified) |
| Matriz (AT / Finanças) | Artigo, tax value, taxpayer | **No**: sigilo fiscal (LGT art. 64; Constitutional Court Ac. 426/2024) |
| Registo Predial (Conservatória) | Descrição, **registered owner**, charges, seizures | **Yes**, to anyone, by artigo or descrição number |

**Steps:**
1. Confirm the freguesia (dashboard CAOP query).
2. Get secção + artigo from the DGT viewer (dashboard §3) or by asking DGT (letter 1).
3. Order the **Informação Predial Simplificada** online (≈ €1, Portaria 272/2023) with "freguesia de Mafra, artigo rústico N, secção X". A **Certidão Permanente** (≈ €15, valid 6 months) if you need a certified copy. Any Conservatória can serve this; Mafra's is at the Palácio da Justiça (confirm the address on irn.justica.gov.pt).
4. If the parcel is not described: certidão de prédio não descrito.
5. Câmara (Lei 26/2016): building or licence files at the location, personal data redacted (letter 3).
6. Check e-leiloes.pt and AT "Venda de bens" for a judicial or tax sale.
7. If the plot is a fire risk, a fuel-management complaint (DL 82/2021) gets the owner notified by the authorities. You won't learn the name, but it triggers action.
8. Do not ask Finanças for the owner. A solicitador or lawyer can seek a court order if a purchase or dispute arises.

**Missing information:** only the secção/artigo. Everything after that is a public, paid lookup.

---

## 7. Phase 6: Planning and potential

- [V] PDM: revision Aviso 6614/2015, amended by Aviso 5280/2023 (Regulamento republished); 2nd revision started (Aviso 3108/2024). REN of Mafra: Portaria 292/2015.
- [U] **This point's class is unknown.** Dashboard §10 queries GeoMafra `PDM_2023/*` and DGT CRUS, REN, RAN and COS2023 at the point.
- [V/medium] Indicative rules from the 2023 Regulamento, via secondary sources (verify in the text):
  - espaço agrícola de produção: new dwelling only on ≥ 40,000 m², ≤ 300 m²;
  - complementar: ≥ 20,000 m²;
  - áreas de edificação dispersa and aglomerados rurais: arts. 38–42, smaller minimums (2,000–5,000 m² cited);
  - legally existing buildings: reconstruction and alteration with limited extension.
- [V] RAN: non-farm uses only by exception (DL 73/2009 art. 22) with a binding DRAP LVT opinion. REN: only Anexo II uses (DL 166/2008), by comunicação prévia to CCDR-LVT.
- [V/medium] Existing structures: pre-RGEU buildings (before 7 Aug 1951) can get a municipal exemption certificate; otherwise licence or legalização (RJUE art. 102.º-A). DL 10/2024 (Simplex) and DL 108/2026 (in force 1 Oct 2026) changed procedures: check with the Câmara.
- [I] Heritage: the Real Edifício de Mafra UNESCO buffer is ~5 km away, almost certainly not applicable (confirm on the Planta de Condicionantes).
- **Potential [I]:** physically, the fountain, tank, arch and hut are repairable at low cost. Legally, on a small rustic plot expect garden or agricultural use plus rehabilitation of what *legally* exists. A new dwelling is unlikely unless it is in edificação dispersa or an aglomerado rural. A *Pedido de Informação Prévia* (Mafra form AT-04) gives a binding answer.

---

## 8. Answers to the four questions

1. **What was it?** [I] Most probably a private leisure garden or weekend plot, quite possibly reusing a farm water point (well or tank). There is no evidence it was ever a business.
2. **When built and abandoned?** [U/I] Construction is undated: the 1958 photos and the 1995–2012 DGT orthophotos will bracket it. Abandonment: Sentinel-2 suggests woody overgrowth increasing 2019–2025 and clearing in 2025/26. Earlier decline will show in the Wayback/DGT series.
3. **Who owns it?** [U] Not public by name. Route: DGT cadastre (secção/artigo), then a €1 Informação Predial Simplificada.
4. **Potential?** [U/I] Depends on PDM class and RAN/REN (one click in the dashboard). Most likely rehabilitation and garden/agricultural use, not new housing.

---

## 9. Outstanding questions
1. Secção/artigo and parcel area; separate from the house across the lane?
2. Registered in the Registo Predial, and since when?
3. First appearance of the structures: before 1958, 1958–95, or after 1995?
4. Circular feature: well, eira or fountain (diameter)?
5. Did the columns carry a roof or a vine trellis?
6. Who cleared vegetation in 2025/26, if anyone?
7. PDM class, REN, RAN at the point.
8. Any Câmara licensing file?
9. Neighbours' and the Junta's memory.

## 10. Recommended next actions (nothing has been sent)
1. Send the screenshot and video for Phase 3.
2. Open the dashboard in a normal browser and run its five buttons. Screenshot the results.
3. Note secção/artigo; order the €1 Informação Predial Simplificada.
4. Measure the basin and the tank; photograph column tops, roof tiles and wiring.
5. Send letters 1 (DGT: cadastre and Fototeca frames) and 3 (Câmara: files and PDM extract), in `docs/cartas_pt.md`.
6. Talk to the Junta and long-time neighbours (letter 5).
7. Only then, a Pedido de Informação Prévia if you are weighing a use.

## 11. Evidence log
See `data/evidence_log.json` (18 entries: claim, source, URL, date, confidence, support, contradiction, uncertainty), also rendered in dashboard §13.

## 12. Files
```
paul-property/
  dashboard/index.html        self-contained dashboard (built by scripts/build_dashboard.py)
  dashboard/template.html     source
  docs/REPORT.md              this report
  docs/cartas_pt.md           five draft letters in Portuguese (unsent)
  data/evidence_log.json      evidence log
  data/sentinel2_ndvi.csv     59 scenes; data/sentinel2_ndvi_seasonal.json
  data/waybackconfig.json     Esri Wayback catalogue (199 releases)
  imagery/osm/                OSM context renders (ODbL)
  imagery/sentinel2/          yearly true-colour crops 2017–2026 + strip
  scripts/                    sentinel2_series.py, build_dashboard.py, extract_frames.sh
```

## 13. Sources (primary first)
- AT Ofício-circulado 40125/2024: https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/instrucoes_administrativas/Documents/Oficio_circulado_40125_2024.pdf
- Lei 65/2019: https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/diplomas_legislativos/Documents/Lei_65_2019.pdf
- TC Acórdão 426/2024: https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/outros_diplomas/Documents/Acordao_extrato_426_2024.pdf
- Registo predial certificates: https://www.gov.pt/servicos/pedir-uma-certidao-de-registo-predial · unregistered: https://www.gov.pt/servicos/pedir-uma-certidao-de-registo-predial-para-um-predio-nao-descrito
- CGPR consultation: https://www.gov.pt/servicos/consultar-o-cadastro-geometrico-da-propriedade-rustica · viewer https://snic.dgterritorio.gov.pt/visualizadorCadastro
- PDM Mafra: Aviso 6614/2015 https://diariodarepublica.pt/dr/detalhe/aviso/6614-2015-67477808 · Aviso 5280/2023 https://diariodarepublica.pt/dr/detalhe/aviso/5280-2023-208531926 · Regulamento https://www.cm-mafra.pt/cmmafra/uploads/writer_file/document/6284/pdmmafra_2023_regulamento.pdf · Aviso 3108/2024 https://diariodarepublica.pt/dr/detalhe/aviso/3108-2024-840601243 · REN Portaria 292/2015 https://diariodarepublica.pt/dr/detalhe/portaria/292-2015-70325355
- DL 10/2024: https://diariodarepublica.pt/dr/detalhe/decreto-lei/10-2024-836222484 · DL 108/2026: https://diariodarepublica.pt/dr/detalhe/decreto-lei/108-2026-1128002421
- REN conditions (CCDR-LVT): https://www.ccdr-lvt.pt/wp-content/uploads/2022/04/Condicoes-Requisitos-para-Realizacao-Acoes-REN.pdf · RAN opinion: https://www.gov.pt/servicos/pedir-parecer-para-utilizacao-nao-agricola-de-solos-de-ran
- Mafra urban operations / forms: https://www.cm-mafra.pt/p/operacoes_urbanisticas · RMEU https://www.cm-mafra.pt/cmmafra/uploads/writer_file/document/777/rmeu.pdf
- UNESCO Mafra buffer: https://whc.unesco.org/en/list/1573/maps · Aviso 19647/2020 https://diariodarepublica.pt/dr/detalhe/aviso/19647-2020-150109633
- DGT Portugal Visto do Céu manual: https://www.dgterritorio.gov.pt/sites/default/files/documentos-publicos/Manual_utilizacao_Portugal_Visto_Ceu_PT_EN.pdf · price list https://www.dgterritorio.gov.pt/sites/default/files/ficheiros-loja/Precario_DGT_2025.pdf
- DGT OGC API configuration (collections cadastro, freguesias, crus, srup_ren_areal, srup_ran; CORS on): github.com/dgterritorio/OGCAPI, `pygeoapi/docker.config.yml`
- Esri Wayback: config https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json · method github.com/Esri/wayback-core (`change-detector`, `metadata`)
- Copernicus Sentinel-2 L2A COGs: https://registry.opendata.aws/sentinel-2-l2a-cogs/
- Postal and locality: https://codigopostal.ciberforma.pt/codigo-postal/rua-ladeiras/mafra/2640-565/ · https://www.codigo-postal.pt/2665-506/ · https://citypopulation.de/en/portugal/lisboa/mafra/021927__paúl/
- José Franco: https://en.wikipedia.org/wiki/Jos%C3%A9_Franco_(artist) · https://www.timeout.pt/lisboa/pt/museus/aldeia-museu-jose-franco · https://www.dn.pt/arquivo/diario-de-noticias/1864-estes-porquinhos-nao-sao-de-comer-mas-vao-fazer-nos-ricos-10489840.html
- Boletim Cultural CM Mafra (ceramics): https://repositorio.ulisboa.pt/entities/publication/6593fcdf-2899-4705-83ab-e2cfb65f0004
- Junta / Loja do Cidadão Mafra: https://www.gov.pt/locais-de-atendimento/loja-de-cidadao-de-mafra
- OpenStreetMap © contributors, ODbL.
