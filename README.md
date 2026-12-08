# HydroCorridor

**[Explore the live demonstration](https://dipayansardar73-decode.github.io/HydroCorridor/)** · [Public study report](https://dipayansardar73-decode.github.io/HydroCorridor/reports/public-study-report.html) · [Verification report](docs/VERIFICATION.md)

**GIS-based highway drainage, hydrological analysis and hydraulic screening toolkit for civil infrastructure.**

HydroCorridor is an independent, open-source research prototype that connects terrain-derived drainage candidates with transparent rainfall–runoff, open-channel conveyance and sediment-mobility calculations. It provides an engineering workstation for inspecting input data, comparing assumptions and documenting locations that need further investigation.

**Author:** Dipayan Sardar

**Affiliation:** Department of Civil Engineering, Jadavpur University, India

> **Scope:** preliminary engineering screening. HydroCorridor is not an NHAI-approved, institutionally certified or construction-ready design application. It does not establish culvert design capacity, predict flood inundation or replace field survey and professionally responsible hydraulic assessment. The affiliation identifies the author; it does not imply institutional endorsement.

## The engineering problem

Highway cross-drainage investigations require several kinds of information to be interpreted together: topography, contributing drainage area, rainfall assumptions, runoff characteristics, structure geometry and downstream conditions. In early studies, incomplete data and unrecorded assumptions can make numerical outputs difficult to reproduce or assess.

HydroCorridor addresses this workflow by keeping GIS-derived evidence, user inputs, synthetic verification cases and engineering assumptions visible. Its purpose is to help students, researchers and engineers investigate drainage crossings and understand the limits of a preliminary calculation—not to issue an automated design approval or a safety classification.

## Objectives

- Derive candidate drainage crossings and contributing catchments from a supplied alignment and terrain grid.
- Make hydrological, hydraulic and sediment scenario calculations inspectable and reproducible.
- Flag incomplete terrain coverage, missing evidence and overlapping catchments.
- Support comparison, investigation notes and source-traceable reporting.
- Provide an accessible browser demonstration while retaining an independently executable local GIS pipeline.

## Engineering features

| Workspace | Implemented capability |
|---|---|
| Project setup | Bundled synthetic/public cases; portable project JSON; alignment, screening, rainfall/IDF and inventory imports; source register |
| GIS workspace | Offline projected terrain map, slope/hillshade/correction layers, D8 drainage, candidate selection, catchment outlines, recorded outlet snapping and interactive 3D terrain |
| Catchment analysis | Rational Method, area-weighted runoff coefficient, rainfall scenarios, terrain statistics and land-cover proportions |
| Hydraulic analysis | Rectangular/trapezoidal free-surface geometry, Manning conveyance reference, velocity/Froude number, bracketed normal-depth solve and rectangular critical depth |
| Sediment analysis | Uniform-flow average bed shear, Shields parameter and threshold sensitivity for explicitly defined noncohesive scenarios; unknown/cohesive material is not assessed |
| Investigation register | Candidate filtering/sorting, boundary and data-quality flags, locally stored notes, CSV and projected GeoJSON exports |
| Technical report | Inputs, equations, intermediate results, assumptions, sources and limitations; printable HTML, JSON and CSV exports |

The browser can re-extract crossings and delineate basins on an existing processed routing grid using a Web Worker. **Conditioning and processing a new raw DEM require the local Python CLI.** Inventory records preserve unknown fields and are not automatically matched to terrain candidates.

## Application screenshots

These images were captured from the working application.

![Public Badami GIS study](docs/screenshots/05-public-gis.png)

![Hydraulic calculation workspace](docs/screenshots/03-hydraulics.png)

Additional views: [project setup](docs/screenshots/01-project-setup.png), [synthetic GIS case](docs/screenshots/02-gis-training.png), [mobile layout](docs/screenshots/04-mobile.png) and [3D public terrain](docs/screenshots/06-public-terrain3d.png).

## Architecture and processing workflow

```mermaid
flowchart TD
    DEM["Elevation raster: GeoTIFF / ASC"] --> GIS["Local Python GIS pipeline"]
    ROAD["Ordered study alignment"] --> GIS
    LC["Optional categorical land cover"] --> GIS
    GIS --> CHECK["CRS / NoData / metric grid checks"]
    CHECK --> ROUTE["Priority-flood conditioning / D8 routing / inclusive accumulation"]
    ROUTE --> BASIN["Stream intersections / outlet snapping / upstream tracing"]
    BASIN --> OUTPUT["GeoTIFF / GeoJSON / portable case JSON / provenance"]
    OUTPUT --> WEB["Static React workstation"]
    INPUT["Rainfall / coefficients / section / sediment assumptions"] --> MATH["Pure TypeScript calculation functions"]
    WEB --> MATH
    MATH --> VIEW["Maps / sections / engineering plots / investigation register"]
    VIEW --> REPORT["Printable HTML / JSON / CSV reports"]
    FIXTURE["Shared synthetic golden fixtures"] --> MATH
    FIXTURE --> PY["Pure Python calculation functions"]
```

The public demonstration contains preprocessed GIS artefacts and browser-side calculations. It has no application backend, paid service, remote tile dependency or required user account. Local browser storage uses IndexedDB; exported JSON provides a portable backup.

## Engineering equations

Calculations use SI units and $g=9.81\ \mathrm{m/s^2}$. The same golden fixtures exercise the Python and TypeScript implementations. [Methods](docs/METHODS.md) and the [source register](docs/SOURCES.json) identify the equations and reference sections consulted.

### Rainfall–runoff

$$
Q=0.278\,C\,i\,A
$$

| Variable | Definition | Unit |
|---|---|---|
| $Q$ | Estimated peak runoff discharge | m³/s |
| $C$ | Runoff coefficient, $0\leq C\leq1$ | dimensionless |
| $i$ | Scenario rainfall intensity | mm/h |
| $A$ | Contributing catchment area | km² |

The rounded conversion factor **0.278** is deliberately retained to match the supplied fixtures; exact dimensional conversion uses $1/3.6$. The result is peak discharge, not a hydrograph or runoff volume. Rational Method assumptions include uniform intensity and simultaneous catchment contribution. Applicability must be justified for the study catchment.

For areas with multiple explicitly assigned runoff coefficients:

$$
C_w=\frac{\sum_j C_j A_j}{\sum_j A_j}
$$

Land-cover class alone does not determine $C_j$. Coefficients require evidence or a stated scenario assumption. Incomplete land-cover coverage blocks application of the weighted coefficient.

Historical accumulated rainfall is converted to intensity by:

$$
i=\frac{P\,s\,60}{\Delta t}
$$

Here $P$ is the supplied accumulated value, $s$ its declared scale factor, and $\Delta t$ the interval in minutes; the scaled accumulation must be in millimetres. Product metadata must be checked. Design IDF import requires a source, return period, duration and supplied time of concentration, with duration equal to that time of concentration. User-provided approval claims are not independently certified.

### Free-surface hydraulic reference

For a rectangular section:

$$
A_f=by,\qquad P_w=b+2y,\qquad T=b
$$

For a symmetric trapezoidal section:

$$
A_f=y(b+zy),\qquad P_w=b+2y\sqrt{1+z^2},\qquad T=b+2zy
$$

$$
R=\frac{A_f}{P_w},\qquad Q_{ref}=\frac{1}{n}A_f R^{2/3}\sqrt{S_f}
$$

$$
V=\frac{Q_{ref}}{A_f},\qquad Fr=\frac{V}{\sqrt{gA_f/T}}
$$

| Variable | Definition | Unit |
|---|---|---|
| $b$, $y$ | Bottom width and free-surface water depth | m |
| $z$ | Symmetric side slope, horizontal:vertical | dimensionless |
| $A_f$ | Flow area | m² |
| $P_w$, $T$, $R$ | Wetted perimeter, top width and hydraulic radius | m |
| $n$ | Manning roughness coefficient | s/m⅓ |
| $S_f$ | Assumed energy gradient | m/m |
| $Q_{ref}$ | Steady uniform free-surface reference discharge | m³/s |
| $V$, $Fr$ | Mean reference velocity and Froude number | m/s; dimensionless |

Normal depth is found by bracketed bisection within the specified allowable model depth. Demand outside that range is explicitly flagged. Zero demand is handled separately. Rectangular critical depth is:

$$
y_c=\left(\frac{Q^2}{g b^2}\right)^{1/3}
$$

The demand/reference ratio is **not a safety factor**. A value below one does not establish adequacy, and a value above one does not predict failure. Width obstruction is an idealised effective-geometry sensitivity scenario with area/perimeter recomputed, not a validated debris-blockage model.

### Noncohesive sediment scenarios

$$
\tau=\rho_w g R S_f
$$

$$
\theta=\frac{\tau}{(\rho_s-\rho_w)g d_{50}},\qquad \tau_c=\theta_c(\rho_s-\rho_w)g d_{50}
$$

| Variable | Definition | Unit |
|---|---|---|
| $\tau$, $\tau_c$ | Average bed shear and critical shear | Pa |
| $\rho_w$, $\rho_s$ | Water and grain density, with $\rho_s>\rho_w$ | kg/m³ |
| $d_{50}$ | Median particle size, converted from input mm to SI | m |
| $\theta$, $\theta_c$ | Shields parameter and explicitly supplied critical threshold | dimensionless |

These equations apply to justified steady uniform noncohesive scenarios. Average boundary shear is not necessarily grain skin friction. No universal critical Shields value is presented as approved, and unknown/cohesive material is not assessed. No scour depth, erosion rate or protection sizing is calculated.

## GIS and terrain methodology

1. Validate the raster, declared CRS, NoData and pixel geometry. Reproject into a suitable metre-based grid; never calculate contributing area in degrees.
2. Retain the raw terrain. Compute gradient-based slope and hillshade. Elevation uses bilinear reprojection; categorical land cover uses nearest-neighbour resampling.
3. Apply documented priority-flood spill filling, retaining changed-cell masks and elevation differences. An aligned mask can preserve known real depressions. No hypothetical culvert is burned into the DEM.
4. Route D8 flow by distance-corrected downhill gradient. Flat cells follow earlier flood parents. Check acyclic topology and area conservation; accumulation includes the destination cell.
5. Extract stream cells using a metric contributing-area threshold. Intersect stream segments with the alignment and group adjacent detections within 1.5 pixel diagonals, retaining source IDs.
6. Record original intersections, snapped stream-cell outlets and snap distances. Trace upstream cells and polygonise the contributing basin.
7. Flag raster boundary/NoData contact, missing land cover and nested or overlapping basins. Do not sum overlapping basins as independent catchments.
8. Export GeoTIFFs, explicitly projected GeoJSON, WGS84 GeoJSON for georeferenced cases, a processing log and a versioned portable case.

Stationing is computed distance along the supplied route starting at **0+000**. It is not official project chainage. The original priority-flood/D8 implementation has deterministic tests but has not been independently benchmarked against a GRASS watershed result. See [architecture](docs/ARCHITECTURE.md), [data dictionary](docs/DATA_DICTIONARY.md) and [limitations](docs/LIMITATIONS.md).

## Badami, Karnataka public-data case study

The bundled public study combines a small Badami-area terrain crop, land-cover classification and an actual OpenStreetMap segment of **Ramadurga Road / SH14**, [way 1276231305](https://www.openstreetmap.org/way/1276231305). It is **not a verified NH-748A Package 3/4/5 or NH-150A alignment**. The national-highway projects provide motivation, not survey calibration or an asset inventory.

- Projected analysis CRS: **EPSG:32643**; 30 m cells, 215 × 222 grid.
- Valid elevation cells: **47,397** of 47,730.
- Computed study-route length: approximately **2,519.4 m**.
- Three computed drainage candidates: **0.0792, 0.0387 and 0.8838 km²** of contributing area.
- Two candidate basins reach the analysis boundary and therefore have incomplete upstream coverage. Some land-cover cells are unavailable.

These are computed study outputs, not surveyed catchments or confirmed culverts. Forward/reverse routing consistency and polygon/cell area checks passed; independent field watershed validation has not been performed. The [manifest](data/public/manifest.json) records acquisition times, discovered source assets, checksums, crop bounds and resolution.

## Datasets, sources and licenses

| Dataset | Resolution / role | Provenance and terms |
|---|---|---|
| Copernicus DEM GLO-30 public release | Approximately 30 m DSM; cropped and projected to the analysis grid | [AWS source](https://registry.opendata.aws/copernicus-dem/), [DOI](https://doi.org/10.5270/ESA-c5d3d65); Copernicus DEM free licence with required attribution. Source WGS84 horizontal coordinates and EGM2008 heights. A DSM includes surface features; it is not a surveyed culvert/crest model. |
| ESA WorldCover 2021 v200 | Approximately 10 m categorical source; nearest-neighbour resampled to the DEM grid | [Access](https://esa-worldcover.org/en/data-access), [DOI](https://doi.org/10.5281/zenodo.7254221); CC BY 4.0. Class age/classification uncertainty remains. |
| OpenStreetMap | Public SH14 road geometry; not survey-grade official project geometry | © OpenStreetMap contributors; [ODbL](https://www.openstreetmap.org/copyright). Selected road geometry and provenance retained. |
| Synthetic analytical fixtures | Hand-checkable runoff, channel, sediment and 3 × 3 D8 benchmarks | Clearly labelled numerical verification data, not field observations; see [data README](data/README.md). |
| Synthetic valley terrain | Artificial 30 m local-metre grid for offline training | Reproducible generator in `scripts/generate_training.py`; no geographic location or real highway chainages. |

Required notices and modification details are retained in [dataset attribution](data/public/ATTRIBUTION.md). The original software's MIT licence does not replace these third-party terms.

**Rainfall access:** NASA IMERG Final data and approved IMD/local IDF data are not bundled. Authenticated data access and a site-specific approved source were not supplied. Rainfall examples are explicit synthetic/scenario inputs. CSV import supports declared accumulation/rate, scale and time interval; no satellite image is treated as a rain gauge or approved IDF.

## Technology stack

- **Browser:** React, TypeScript, Vite and conventional CSS.
- **Visualisation:** Leaflet projected maps, ECharts technical plots, Three.js terrain display.
- **GIS and numerical engine:** Python, NumPy, SciPy, Rasterio/GDAL, Shapely and PyProj.
- **Data and persistence:** CSV/GeoJSON/GeoTIFF, versioned case JSON and browser IndexedDB.
- **Verification:** pytest, Vitest and Playwright/Chrome.
- **Hosting:** static GitHub Pages deployment through GitHub Actions; no runtime server or paid API.

## Installation and local execution

### Browser application

Use Node.js 22.12 or later and npm:

```sh
git clone https://github.com/dipayansardar73-decode/HydroCorridor.git
cd HydroCorridor
npm ci
npm run dev
```

Open the URL printed by Vite. For a production build:

```sh
npm run build
npm run preview
```

The build is written to `web/dist`. GitHub Actions sets `VITE_BASE_PATH=/HydroCorridor/` for the repository Pages URL. Local builds default to relative assets. The public app loads bundled JSON via the configured base URL and does not call localhost.

### Local Python terrain pipeline

Python 3.13 was used for release verification. From the repository root:

```sh
python3.13 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.lock.txt
```

Example raw terrain import:

```sh
PYTHONPATH=engine .venv/bin/python -m hydrocorridor.cli \
  --dem terrain.tif --alignment road.geojson \
  --alignment-crs EPSG:4326 --target-crs EPSG:32643 \
  --threshold-m2 18000 --landcover landcover.tif \
  --vertical-datum 'actual supplied datum' --out work/study
```

Import `work/study/case.json` in Project setup. The CLI supports GeoJSON, KML, GPX or ordered CSV alignments. Optional arguments support a preserved-depression mask and manual outlets. Use an appropriate upstream AOI; large inputs must be clipped. Limits are documented in the [data dictionary](docs/DATA_DICTIONARY.md).

To reproduce the included synthetic import:

```sh
PYTHONPATH=engine .venv/bin/python -m hydrocorridor.cli \
  --dem data/samples/training_dem.tif \
  --alignment data/samples/alignment.csv --alignment-crs LOCAL_METRE \
  --local-synthetic --threshold-m2 18000 --out work/training-import
```

The synthetic grid has no Earth location. To repeat the bounded public acquisition, use `PYTHONPATH=engine .venv/bin/python scripts/acquire_public.py`; network access and source availability are required. The existing bundled public case does not require reacquisition.

## Automated testing and verification

The engineering release was checked with **52 Python tests**, **32 TypeScript/unit tests** and **14 browser integration tests**. The public deployment has a separate [deployment verification record](docs/DEPLOYMENT.md). Counts describe software checks, not an engineering accuracy percentage.

| Verification case | Expected result |
|---|---|
| Rational Method: C=0.5, i=40 mm/h, A=0.1 km² | 0.556 m³/s |
| Rectangular free-surface reference: b=2 m, y=1 m, n=0.015, Sf=0.005 | 5.939325 m³/s (rounded) |
| Weighted C: 0.06 km² at 0.8 and 0.04 km² at 0.3 | 0.6 |
| Noncohesive SED-01 uniform-flow scenario | Average shear 9.81 Pa |
| Synthetic 3 × 3 D8 grid, 30 m cells | 9 inclusive cells; 8,100 m² |

Tests also cover normal-depth inversion, critical-depth behaviour, zero flow, missing/invalid/nonfinite values, incompatible units, sediment applicability, flat/sink routing, boundary/NoData flags, route reversal, repeated crossings, CRS validation, imports, report consistency, persistence and responsive layout. Three independent high-precision Decimal cases and 36 expected/computed fixture comparisons are recorded in [verification results](docs/verification-results.json).

```sh
npm test
PYTHONPATH=engine .venv/bin/python -m pytest -q
PYTHONPATH=engine .venv/bin/python scripts/verify_release.py
npm run build
# Start the app or production preview in a separate terminal, then:
npm run test:e2e
```

Browser tests use locally installed Chrome. Set `HC_TEST_BASE_URL` to test another running address. GitHub Actions runs the numerical tests and production build; the Python verification workflow checks the local pipeline independently.

## Engineering assumptions and limitations

- **Not a design approval:** no NHAI affiliation, Indian contract/code compliance claim or construction recommendation.
- **No advanced culvert headwater release:** HDS-5 inlet/outlet control, backwater, pressurised flow, overtopping and HY-8 agreement are unavailable until independently benchmarked.
- **Terrain limitations:** satellite DSM, uncertain depression corrections, resolution-sensitive D8 routing and incomplete boundary basins require review. No surveyed invert, crest, tailwater or culvert inventory is inferred.
- **Hydrology limitations:** no validated time-of-concentration implementation or approved local IDF is supplied. Scenario intensity has no assigned design return period.
- **Sediment limitations:** noncohesive uniform-flow scenarios only; no site-specific scour, erosion rate or protection design.
- **Data integrity:** public inputs, uploaded data, derived outputs and synthetic fixtures remain distinct. Missing evidence is not silently replaced with a measurement.
- **Runtime limits:** new raw raster processing requires local Python. The static site supports bundled/preprocessed data, compatible imports and browser calculations. The 3D mesh is sampled for display and does not improve source accuracy.

See the complete [limitation statement](docs/LIMITATIONS.md).

## Future development roadmap

The following are proposed work, not released capabilities:

- Independent GRASS watershed comparisons and surveyed catchment checks.
- Larger upstream terrain coverage and additional documented public study areas.
- Authenticated, metadata-aware rainfall ingestion and validated site-specific hydrological methods.
- Surveyed structure/inventory matching with consistent vertical datums.
- Advanced culvert analysis only after published HDS-5 examples and independent HY-8 benchmarking.
- Broader accessibility, cross-browser and larger-corridor performance verification.

## Author and licence

**Dipayan Sardar**
Department of Civil Engineering, Jadavpur University, India

Original code is released under the [MIT License](LICENSE). Third-party packages, public datasets and supplied materials retain their own licences and attribution requirements. Development used AI-assisted coding; engineering interpretation and field validation remain separate responsibilities.
