import type { AnalysisInput, SedimentInput } from "./engine";
export type XY = [number, number];
export interface Candidate {
  id: string;
  station_m: number;
  original_xy: XY;
  outlet_xy: XY;
  outlet_cell: number;
  snap_distance_m: number;
  snap_source: string;
  source_ids: string[];
  cells: number[];
  area_km2: number;
  basin: GeoJSON.Geometry;
  flags: string[];
  nested_with: string[];
  landcover: {
    code: number;
    label: string;
    area_km2: number;
    coefficient: number | null;
    coefficient_basis: string;
  }[];
  elevation_min_m: number;
  elevation_max_m: number;
  slope_mean_deg: number;
  flow_path_m: number;
}
export interface Source {
  id: string;
  data_class: string;
  uri: string;
  license: string;
  [key: string]: unknown;
}
export interface Grid {
  rows: number;
  cols: number;
  dx: number;
  dy: number;
  x0: number;
  y0: number;
  elevation: (number | null)[][];
  slope: (number | null)[][];
  hillshade: (number | null)[][];
  accumulation: number[][];
  receiver: number[][];
  correction: number[][];
  conditioned: number[][];
  landcover?: number[][];
}
export interface CaseBundle {
  schema_version: "1.0";
  engine_version: string;
  id: string;
  run_id?: string;
  name: string;
  data_class: string;
  crs: string;
  vertical_datum: string;
  created_at: string;
  sources: Source[];
  grid: Grid;
  alignment: XY[];
  route_length_m: number;
  candidates: Candidate[];
  streams: { id: string; coordinates: XY[]; cell: number; area_m2: number }[];
  threshold_m2: number;
  stationing: string;
  log: string[];
}
export interface RecordState {
  analysis: AnalysisInput;
  sediment: SedimentInput;
  observation: string;
}
export interface Session {
  version: "1.0";
  bundle: CaseBundle;
  records: Record<string, RecordState>;
  benchmarks: AnalysisInput[];
  selected: string;
  rainfallSource: string;
  projectName: string;
  inventory?: Record<string, string>[];
  rainfallRecords?: Record<string, string>[];
}
