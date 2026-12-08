# Public deployment verification

**Status: verified on 8 December 2026.**

- Repository: https://github.com/dipayansardar73-decode/HydroCorridor
- Live application: https://dipayansardar73-decode.github.io/HydroCorridor/
- Synthetic example calculation report: https://dipayansardar73-decode.github.io/HydroCorridor/reports/example-calculation-report.html
- Public-study report exported during verification: https://dipayansardar73-decode.github.io/HydroCorridor/reports/public-study-report.html

## Deployment evidence

The first published application commit was `b2c49dc256306bba36f65aad779cf12b67ba3fef`. The [GitHub Pages deployment](https://github.com/dipayansardar73-decode/HydroCorridor/actions/runs/48121207055) and [independent engineering verification workflow](https://github.com/dipayansardar73-decode/HydroCorridor/actions/runs/48121207424) both completed successfully. Follow-up documentation and evidence updates do not change engineering functions or the interface.

The site was opened as a signed-out visitor in the in-app browser. No login, API key or local installation was used. The production base path is `/HydroCorridor/`; HTML, bundled data, worker code and the optional 3D module were loaded from the public HTTPS host.

| Public check | Observed result |
|---|---|
| Initial application load | Project setup and synthetic training case opened successfully |
| Public Badami case | Loaded actual Copernicus/WorldCover/OSM case; three candidates; EPSG:32643 |
| GIS visualisation | Terrain, route, drainage, selected basin, snap records and flags rendered |
| GIS Web Worker | Recomputed three crossings and catchments at the 18,000 m² threshold |
| Rational Method, SYN-01 | C=0.5, i=40 mm/h, A=0.1 km² → **0.556000 m³/s** |
| Rainfall sensitivity | Changing intensity to 80 mm/h → **1.112000 m³/s**, then restored |
| Hydraulic reference, SYN-01 | b=2 m, y=1 m, n=0.015, Sf=0.005 → **5.939325 m³/s** |
| Section sensitivity | Changing width to 1 m → **2.266277 m³/s**, then restored |
| Navigation | All seven workspaces opened; unknown sediment correctly remained unassessed |
| Optional 3D | Public lazy-loaded terrain module rendered with explicit exaggeration controls |
| Report downloads | HTML and JSON downloaded from the live app; exported values independently checked |
| Public report endpoint | Standalone example HTML returned successfully |
| Browser console | No captured error or warning entries during these interactions |

`public-export-report.json` and `.html` in [deployment evidence](deployment/) are actual exports from the public application. The SYN-01 values in the downloaded JSON agree with 0.556 m³/s runoff and 5.9393247876 m³/s uniform-flow reference to floating-point precision. `public-gis.jpg` is a screenshot of the public application, not the local preview.

The original engineering release has 52 passing Python tests, 32 passing TypeScript/unit tests and 14 browser integration tests. The publication checkout reran the Python/TypeScript tests and production build; GitHub-hosted CI also passed. Public browser verification is a focused deployment check, not a new field-accuracy claim or an assertion that every possible input was tested remotely.

## Public functionality and local requirements

Anyone with the link and a modern browser can explore the bundled cases, change calculation assumptions, view maps/3D and download reports. The hosted application does not depend on a localhost server. Browser-compatible data import and local IndexedDB storage remain available.

New raw DEM conditioning/reprojection requires the local Python CLI. Approved rainfall, surveyed structure geometry, independent watershed validation and advanced HDS-5/HY-8 benchmarks remain outside this release. See [engineering limitations](LIMITATIONS.md).

## Repository hygiene

The publication snapshot excludes dependency folders, caches, build output, implementation prompts and machine-specific paths. An unrelated broad OSM acquisition excerpt was excluded; the selected attributed road geometry and required public raster derivatives are retained. The initial GitHub history was preserved and no force push was used. Original code is MIT-licensed to Dipayan Sardar; dataset attributions remain separate. Secret-pattern and absolute-user-path scans found no matches in the publication files.
