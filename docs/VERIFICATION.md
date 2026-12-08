# Verification report — HC-1.0.0

Verification date: 8 December 2026 (Asia/Kolkata). This is implementation verification for a preliminary research prototype, not engineering certification or field validation.

## Acceptance evidence

| Gate | Result | Evidence |
|---|---|---|
| A: pure engineering / GIS engine | Passed | 52 Python tests; 32 browser TypeScript/unit tests; shared supplied fixtures |
| B: functional interface and reports | Passed | 14 Chrome end-to-end tests; live calculation edits, imports, GIS worker, local persistence, report consistency, offline core and mobile fit |
| C: public study data | Processed with explicit limitations | Actual Copernicus/WorldCover crops and OSM SH14 route; topology/area checks and visual map review; boundary/NoData flags retained |
| D: advanced HDS-5 hydraulics | Not released | No headwater coefficients/procedure implemented; published headwater examples and HY-8 not benchmarked |
| E: production build and actual UI | Passed | Vite production output, local launch and all 14 browser tests against http://127.0.0.1:4173; actual screenshots and static bundle prepared |

## Numerical fixtures

`verification-results.json` and `.csv` contain expected/computed values and tolerances for **36** supplied result fields/statuses. Three independent 45-digit Decimal computations reproduce the analytical runoff/conveyance cases without invoking production functions. Python and TypeScript test the same original fixtures. Relative tolerance in the supplied fixtures is 1e-6; direct equation checks generally agree to floating-point precision.

| Case | Quantity | Expected | Computed (rounded) |
|---|---|---:|---:|
| SYN-01 | Peak runoff (m³/s) | 0.556 | 0.556 |
| SYN-01 | Uniform reference (m³/s) | 5.939324787602263 | 5.939324787602262 |
| SYN-02 | Peak runoff (m³/s) | 10.842 | 10.842 |
| SYN-02 | Uniform reference (m³/s) | 1.9394670385298236 | 1.939467038529824 |
| SYN-03 | Uniform reference (m³/s) | 1.6565117047526636 | 1.6565117047526636 |
| WEIGHTED-C | C (–) / peak runoff (m³/s) | 0.6 / 0.834 | 0.6 / 0.834 |
| SED-01 | Average bed shear (Pa) | 9.81 | 9.81 |
| SED-02 | Average bed shear (Pa) | 24.525 | 24.525 |
| SED-03 | Cohesive applicability | not_applicable | not_applicable |
| D8-3X3 | Inclusive cells / area (m²) | 9 / 8100 | 9 / 8100 |

Normal-depth inversion is checked for rectangle/trapezoid, outside-domain demand and zero flow. Rectangular critical-depth calculation is checked by recovering Fr=1. Tests reject missing/nonfinite data, C out of range, incompatible units, zero/negative roughness, invalid slope, zero d50, insufficient density difference and missing threshold basis. A zero reference flow is explicitly “not assessed,” never “within reference.”

GIS tests exercise flats, depression filling/preservation, distance-corrected diagonal routing, inclusive accumulation, cycle/area-conservation invariants, NoData/boundary flags, repeated intersections, route reversal, disconnected/repeated geometries, KML/GPX/CSV parsing, invalid CRS and projected polygon/cell area agreement. Shared Python/TypeScript watershed comparison covers the artificial training grid and the actual public case.

## Actual public study checks

The Badami grid has 47,397 valid cells out of 47,730, at 900 m² per cell. The processed public route is approximately 2,519.4 m, sourced from actual OSM way 1276231305 (Ramadurga Road / SH14). Candidate areas are 0.0792, 0.0387 and 0.8838 km². Independent forward tracing of each valid cell agrees with reverse-graph basin extraction, and polygon area agrees with counted cell area for all three candidates.

Two basins reach the analysis boundary. Some WorldCover coverage is missing. These flags remain explicit; weighted-C calculation is blocked if unknown class cells remain. The public DEM/source authenticity and computation topology are verified; a surveyed watershed boundary, higher-resolution DTM and actual culvert geometry are **not** verified. GRASS/r.watershed and HY-8 were not installed/run, so forward/reverse agreement is not an independent established-GIS benchmark.

## Browser evidence

The automated suite checks: SYN-01 live results; rainfall and width edits; invalid C/n recovery; SED-01/02 shear and cohesive non-applicability; public case import and worker recomputation; complete class weighted C; saved JSON export/import; IndexedDB reload; report engine agreement; malformed files; supplied screening CSV; alignment import/coverage failure; rainfall accumulation scale conversion; investigation filtering/CSV export; offline core; desktop/mobile layout; 3D canvas; inventory persistence; invalid IDF duration; zero-reference interpretation; and printable HTML export.

Screenshots in `docs/screenshots` were captured from the actual running software. The public 2D/3D rendering was also inspected in the in-app browser. `example-calculation-report.html` was exported by the app, not hand-authored output.

## Build and environment notes

Node 22.20.0, Python 3.13, Chrome on macOS ARM64 were used. Direct dependencies and full lockfiles are retained. Dependency audit after patching reported zero known vulnerabilities.

Non-blocking build note: ECharts and optional Three.js produce comparatively large chunks. Three.js is lazy loaded. Rasterio/Affine emit pending deprecation warnings in current dependency versions; all assertions pass. There is no performance/field-accuracy claim beyond the bounded inputs and tests documented here.

## Reproduce

```sh
npm ci
npm test
npm run build
PYTHONPATH=engine .venv/bin/python -m pytest -q
PYTHONPATH=engine .venv/bin/python scripts/verify_release.py
npm run dev
# another terminal, installed Chrome available:
npm run test:e2e
```

The CLI roundtrip was also executed against `data/samples/training_dem.tif` and the ordered local alignment CSV and produced 12 valid candidates. Raw GIS artefacts are retained under `data/processed`.
