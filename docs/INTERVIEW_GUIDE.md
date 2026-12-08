# Interview guide — describe the actual release

“I built HydroCorridor, an independent research workstation for preliminary highway drainage investigation. It converts a road alignment and elevation raster into candidate crossings and upstream catchments, then links those results to transparent rainfall–runoff, open-channel conveyance and sediment-mobility scenarios. The practical problem is identifying where field data and full hydraulic assessment should be prioritised.”

The Python pipeline checks/project-reprojects raster inputs, fills uncertain depressions, routes D8 flow and counts inclusive upstream contributing cells. It extracts stream/route intersections, records snapping and flags incomplete/overlapping basins. React/TypeScript uses pure, fixture-tested engineering functions for interactive scenario edits, with Leaflet projected maps, ECharts plots and a Three.js terrain view. A worker handles browser GIS recomputation. IndexedDB and portable JSON retain local study data; reports include inputs and assumptions.

Demonstrate these workflows rather than just showing a dashboard:

1. Select SYN-01: show 0.556 m³/s runoff, 5.939325 m³/s free-surface reference and how rainfall/width change the outputs.
2. Load the public Badami road case: explain its actual OSM/Copernicus/WorldCover sources, inspect one basin, show snap and boundary flags, change extraction threshold. Explain why OSM SH14 is not an official NH-748A alignment.
3. Load SED-01: show 9.81 Pa and Shields threshold ratio, switch to cohesive material and explain “not assessed.” Add an investigation note and export a source-traceable calculation report.

Validation: shared supplied golden fixtures run in Python and TypeScript, high-precision independent recomputation, synthetic terrain invariants and browser integration tests. Refer to the release verification report for exact counts. Do not describe passing formulas as field-validated engineering accuracy.

Technical tradeoffs: the static app has no backend or paid API; a Python CLI preprocesses raw rasters. The custom D8 method is auditable but not independently validated against GRASS. The public case is modest, with incomplete boundary basins explicitly flagged. Advanced headwater/overtopping was gated out because HDS-5/HY-8 benchmarks are incomplete.

Truthful CV entry:

“Developed HydroCorridor, an open-source research prototype connecting Python terrain/catchment processing with an interactive React engineering workstation. Implemented and tested Rational Method runoff, Manning free-surface references, normal-depth solving and noncohesive Shields scenarios; integrated attributed public DEM/land-cover/road data, uncertainty flags and reproducible reports.”

Individual contribution: explain the code and methods you personally understand and reviewed. If discussing AI-assisted development, say that implementation was developed with Codex and distinguish software testing from your own engineering review. Do not claim professional certification, official adoption, field inspection or advanced culvert design.
