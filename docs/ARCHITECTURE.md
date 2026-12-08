# System architecture
Release: HC-1.0.0. Static browser UI plus independently executable local Python GIS engine. No hosted backend or paid service required.

```mermaid
flowchart LR
 A[GeoTIFF / ASC terrain] --> B[Python import and CRS validation]
 C[GeoJSON / KML / GPX / CSV alignment] --> B
 D[Optional categorical land cover] --> B
 B --> E[Priority flood / D8 / accumulation]
 E --> F[Stream intersections / snapping / upstream tracing]
 F --> G[GeoTIFF + projected GeoJSON + versioned case JSON]
 G --> H[React offline engineering workstation]
 I[Rainfall / inventory CSV] --> H
 H --> J[Pure TypeScript SI engine]
 J --> K[Tables / maps / diagrams / scenarios]
 K --> L[HTML print / JSON / CSV / GeoJSON]
 M[Shared supplied golden fixtures] --> J
 M --> N[Pure Python SI engine]
```

The browser consumes precomputed GIS artefacts and performs live SI scenario calculations. The Python CLI is the reproducible raw-raster processing path. Advanced HDS-5 analysis remains unavailable until independent validation gates pass.

Schema: `docs/case.schema.json`. Calculation records stay independent of GIS candidates: supplied SYN-01..03 benchmark catchment areas are analytical inputs, never assigned to invented basins. Terrain-derived candidate area is read directly from counted raster cells. Route station starts at zero and is never official chainage. Sources and assumptions travel with exported cases.
