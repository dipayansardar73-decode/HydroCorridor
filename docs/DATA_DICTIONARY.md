# Portable data and import schemas

`case.json` is version 1.0, documented in `case.schema.json`. All engineering geometry/areas are in metre projected coordinates, except explicitly identified WGS84 exports. A local synthetic grid is `LOCAL_METRE`, never a real CRS. Grid origin x0,y0 is upper left; dx/dy are positive metre pixel dimensions; row indices increase southward.

| Field | Meaning |
|---|---|
| id / engine_version | Stable case hash and release identifier |
| data_class | synthetic / public / user_supplied for input context; outputs are derived |
| sources[] | Dataset ID, URI, version, license, acquisition time, SHA-256, original resolution and metadata where available |
| created_at | Processing UTC timestamp |
| vertical_datum | Explicit supplied datum or unknown; not silently resolved |
| grid.elevation | Raw elevation, metres; JSON null means NoData |
| grid.conditioned / correction | Filled elevation and change in metres |
| grid.receiver | Flattened destination index, row*cols+col; -1 terminal/outside drainage |
| grid.accumulation | Inclusive contributing cells; zero at NoData |
| grid.slope / hillshade | Degrees / qualitative illumination in [0,1] |
| alignment | Ordered projected [x,y] pairs |
| stationing / station_m | Computed geometry distance starting at 0+000, never official chainage |
| candidates[].id | C- plus zero-padded outlet raster cell; stable across scenario changes |
| area_km2 / cells | Inclusive contributing cell count × dx × dy / 1e6 |
| basin | Projected Polygon or MultiPolygon; not RFC 7946 geographic coordinates |
| original_xy / outlet_xy / snap_distance_m | Candidate intersection and nearest stream-cell outlet provenance |
| source_ids | Original stream intersection IDs retained during grouping |
| nested_with / flags | Shared upstream cells, boundary/NoData, missing/partial class coverage |
| landcover[].area_km2 | Categorical nearest-neighbour area on the DEM analysis grid |
| coefficient | null until a user assumption is entered; not inferred from land cover |

A saved `Session` also contains per-record analysis and sediment input values, notes, imported inventory/rainfall records, selected ID and project name. IndexedDB stores it on this browser/device; JSON export is the portable backup. No data are sent to a server. Imported analytical case IDs cannot replace raster-derived candidate IDs.

## CSV

- Alignment: ordered `x,y`, declared CRS required. CLI accepts connected multipart GeoJSON, single KML coordinates sequence, GPX track/route, CSV. Browser supports one ordered connected line; disconnected paths are rejected.
- Screening: use the original `data/screening_cases.csv` headers. SI units are encoded in column names. `case_id` must be a unique 1–80 character alphanumeric, hyphen or underscore identifier. Imported rows are user supplied, even if their values resemble fixtures.
- Sediment fixture: `data/sediment_cases.csv`; UI manual editing supports the same physical properties. The cohort of unknown/cohesive materials does not receive a Shields result.
- Historical rainfall: `timestamp_utc,value,unit,interval_minutes,scale,source`. Unit mm or mm/h only, UTC timestamp ending Z. Scale must be positive; accumulation requires positive minutes. No default product scale is asserted.
- Design IDF: `return_period_years,duration_minutes,time_of_concentration_minutes,intensity_mm_h,source`. Duration must equal supplied Tc. Source/return period are user claims; no code compliance is implied.
- Inventory: `structure_id,x,y,crs,station_m,station_source,type,width_m,height_m,diameter_m,barrels,length_m,inlet_invert_m,outlet_invert_m,road_crest_m,tailwater_m,vertical_datum,manning_n,energy_slope_m_m,inlet_configuration,condition,survey_date,source,uncertainty,notes`. All dimensions can be blank/unknown. Import displays and exports these records without assigning them to DEM candidates or silently applying missing geometry.

Original fixture areas/chainages are independent analytical inputs; they do not calibrate the synthetic terrain or any real highway route. CSV exports neutralise spreadsheet formula prefixes in untrusted text. Report HTML escapes user strings.

Python runs include a SHA-256-derived run ID. Browser GIS recomputations retain the source case ID and produce a deterministic `HCW-` run fingerprint from the threshold, route and manual outlet inputs, plus a UTC timestamp; this fingerprint is for traceability, not a cryptographic signature. Reports include it and every actual calculation input, and have a separate timestamped report ID.
