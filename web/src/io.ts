import Papa from "papaparse";
import type { AnalysisInput } from "./engine";
import {
  defaults,
  defaultSediment,
  screening,
  num,
  sediment,
  normalDepth,
  criticalDepth,
  RELEASE,
} from "./engine";
import type { CaseBundle, Session, RecordState } from "./types";
import screeningCSV from "../../data/screening_cases.csv?raw";
export function benchmarks(): AnalysisInput[] {
  return parseScreening(screeningCSV, "synthetic");
}
const numberKeys = [
  "station_m",
  "catchment_km2",
  "runoff_coefficient",
  "rainfall_intensity_mm_h",
  "width_m",
  "depth_m",
  "side_slope_h_v",
  "manning_n",
  "energy_slope_m_m",
] as const;
export function parseRows(text: string): Record<string, string>[] {
  const result = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: "greedy",
  });
  if (result.errors.length || !result.data.length || result.data.length > 10000)
    throw new Error("CSV must have valid headers and 1–10,000 rows");
  return result.data;
}
export function parseScreening(
  text: string,
  dataClass = "user_supplied",
): AnalysisInput[] {
  const ids = new Set<string>();
  return parseRows(text).map((row) => {
    if (
      !/^[A-Za-z0-9_-]{1,80}$/.test(row.case_id || "") ||
      ids.has(row.case_id)
    )
      throw new Error("Nonempty unique case_id required");
    ids.add(row.case_id);
    const c = {
      ...defaults,
      ...row,
      data_class: dataClass,
    } as unknown as AnalysisInput;
    for (const k of numberKeys) {
      if (row[k] == null || row[k].trim() === "")
        throw new Error(`Missing ${k}`);
      c[k] = Number(row[k]);
      num(c[k], k);
    }
    for (const k of [
      "max_depth_m",
      "obstruction_width_m",
      "low_intensity",
      "high_intensity",
    ] as const)
      if (row[k] !== undefined && row[k] !== "") c[k] = Number(row[k]);
    screening(c);
    if (c.depth_m > c.max_depth_m) c.max_depth_m = c.depth_m;
    return c;
  });
}
export function validateBundle(value: unknown): CaseBundle {
  const b = value as CaseBundle;
  if (
    !b ||
    b.schema_version !== "1.0" ||
    !b.id ||
    !b.name ||
    !["synthetic", "public", "user_supplied"].includes(b.data_class) ||
    !b.grid ||
    !Array.isArray(b.sources) ||
    !Array.isArray(b.candidates) ||
    !Array.isArray(b.streams) ||
    !Array.isArray(b.log)
  )
    throw new Error("Invalid case bundle: expected HydroCorridor schema 1.0");
  if (!(b.crs === "LOCAL_METRE" || /^EPSG:\d+$/.test(b.crs)))
    throw new Error("Declared metric CRS required");
  if (
    b.crs !== "LOCAL_METRE" &&
    !/^EPSG:(326|327)(0[1-9]|[1-5][0-9]|60)$/.test(b.crs)
  )
    throw new Error(
      "Browser supports local metres or metre UTM EPSG:32601–32660 / 32701–32760; reproject other grids with the CLI",
    );
  const g = b.grid;
  num(g.dx, "dx", 0, true);
  num(g.dy, "dy", 0, true);
  num(g.x0, "origin x", -1e9);
  num(g.y0, "origin y", -1e9);
  if (
    !Number.isInteger(g.rows) ||
    !Number.isInteger(g.cols) ||
    Math.min(g.rows, g.cols) < 2 ||
    g.rows * g.cols > 250000
  )
    throw new Error("Grid must be 2D and ≤250000 cells");
  for (const k of [
    "elevation",
    "slope",
    "hillshade",
    "accumulation",
    "receiver",
    "conditioned",
    "correction",
  ] as const) {
    const a = g[k];
    if (
      !Array.isArray(a) ||
      a.length !== g.rows ||
      a.some(
        (row) =>
          !Array.isArray(row) ||
          row.length !== g.cols ||
          row.some(
            (v) => v !== null && (typeof v !== "number" || !Number.isFinite(v)),
          ),
      )
    )
      throw new Error(`Invalid ${k} raster`);
  }
  for (const row of g.receiver)
    for (const v of row)
      if (!Number.isInteger(v) || v < -1 || v >= g.rows * g.cols)
        throw new Error("Invalid receiver index");
  if (
    !Array.isArray(b.alignment) ||
    b.alignment.length < 2 ||
    b.alignment.some(
      (p) => p.length !== 2 || p.some((v) => !Number.isFinite(v)),
    )
  )
    throw new Error("Invalid alignment coordinates");
  const receiver = g.receiver.flat(),
    supplied = g.accumulation.flat(),
    elevation = g.elevation.flat();
  const incoming = new Int32Array(receiver.length),
    expected = new Int32Array(receiver.length);
  for (let i = 0; i < receiver.length; i++) {
    if (elevation[i] !== null) expected[i] = 1;
    else if (receiver[i] !== -1)
      throw new Error("NoData cell cannot have a receiver");
    if (receiver[i] >= 0) {
      if (elevation[receiver[i]] === null)
        throw new Error("Receiver enters NoData");
      incoming[receiver[i]]++;
    }
  }
  const queue: number[] = [];
  for (let i = 0; i < receiver.length; i++)
    if (expected[i] && incoming[i] === 0) queue.push(i);
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k],
      j = receiver[i];
    if (j >= 0) {
      expected[j] += expected[i];
      if (--incoming[j] === 0) queue.push(j);
    }
  }
  if (
    queue.length !== elevation.filter((v) => v !== null).length ||
    supplied.some((v, i) => v !== expected[i])
  )
    throw new Error(
      "Routing is cyclic or accumulation is inconsistent with inclusive cell counts",
    );
  const ids = new Set<string>();
  for (const c of b.candidates) {
    for (const p of [c.original_xy, c.outlet_xy])
      if (
        !Array.isArray(p) ||
        p.length !== 2 ||
        p.some((v) => !Number.isFinite(v))
      )
        throw new Error("Invalid candidate coordinates");
    num(c.station_m, "Computed station");
    num(c.snap_distance_m, "Snap distance");
    if (
      !Array.isArray(c.flags) ||
      c.flags.some((f) => typeof f !== "string") ||
      !Array.isArray(c.landcover) ||
      !c.basin
    )
      throw new Error("Invalid candidate metadata");
    if (!["Polygon", "MultiPolygon"].includes(c.basin.type))
      throw new Error("Basin must be a Polygon or MultiPolygon");
    const polygons =
      c.basin.type === "Polygon"
        ? [c.basin.coordinates]
        : c.basin.type === "MultiPolygon"
          ? c.basin.coordinates
          : [];
    for (const polygon of polygons)
      for (const ring of polygon) {
        if (
          ring.length < 4 ||
          ring.some(
            (p) => p.length < 2 || p.some((v) => !Number.isFinite(v)),
          ) ||
          ring[0][0] !== ring.at(-1)![0] ||
          ring[0][1] !== ring.at(-1)![1]
        )
          throw new Error("Invalid basin polygon ring");
      }
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(c.id) || ids.has(c.id))
      throw new Error("Duplicate candidate ID");
    ids.add(c.id);
    num(c.area_km2, "Basin area", 0, true);
    if (
      !Array.isArray(c.cells) ||
      c.cells.length !== new Set(c.cells).size ||
      c.cells.some((i) => !Number.isInteger(i) || i < 0 || i >= g.rows * g.cols)
    )
      throw new Error("Invalid basin cells");
    if (Math.abs(c.area_km2 - (c.cells.length * g.dx * g.dy) / 1e6) > 1e-8)
      throw new Error("Basin area does not match grid cells");
    if (!c.flags || !c.basin || !c.landcover)
      throw new Error("Incomplete candidate metadata");
  }
  return b;
}
export function makeSession(b: CaseBundle): Session {
  const records: Record<string, RecordState> = {};
  for (const c of b.candidates)
    records[c.id] = {
      analysis: {
        ...defaults,
        case_id: c.id,
        station_m: c.station_m,
        catchment_km2: c.area_km2,
        data_class: "derived",
      },
      sediment: { ...defaultSediment },
      observation: "",
    };
  const bench = benchmarks();
  for (const a of bench)
    records[a.case_id] = {
      analysis: a,
      sediment: { ...defaultSediment },
      observation: "",
    };
  return {
    version: "1.0",
    bundle: b,
    records,
    benchmarks: bench,
    selected: b.candidates[0]?.id || bench[0].case_id,
    rainfallSource:
      "Assumed scenario intensity; no approved IDF or return period",
    projectName: b.name,
  };
}
export function validateSession(v: unknown): Session {
  const s = v as Session;
  if (s.version !== "1.0" || !s.records || !s.benchmarks)
    throw new Error("Invalid session");
  validateBundle(s.bundle);
  if (!s.records[s.selected]) throw new Error("Selected record missing");
  for (const [key, r] of Object.entries(s.records)) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(key) || key !== r.analysis.case_id)
      throw new Error("Invalid record ID");
    analysisResult(r.analysis);
    sediment(r.sediment);
    if (typeof r.observation !== "string")
      throw new Error("Invalid observation");
  }
  return s;
}
export function download(
  name: string,
  content: string,
  mime = "application/json",
) {
  const a = document.createElement("a"),
    url = URL.createObjectURL(new Blob([content], { type: mime }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function csvText(rows: Record<string, unknown>[]) {
  // Prevent spreadsheet formula evaluation on untrusted imported text.
  return Papa.unparse(
    rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [
          k,
          typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v,
        ]),
      ),
    ),
  );
}
export function fmt(n: number | null | undefined, digits = 3) {
  return n == null || !Number.isFinite(n)
    ? "Not assessed"
    : n.toLocaleString("en-GB", {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      });
}
export function station(v: number) {
  return `${Math.floor(v / 1000)}+${(v % 1000).toFixed(1).padStart(5, "0")}`;
}
export function analysisResult(a: AnalysisInput) {
  num(a.low_intensity, "Low rainfall scenario");
  num(a.high_intensity, "High rainfall scenario");
  num(a.obstruction_width_m, "Obstruction width");
  const effective = a.width_m - a.obstruction_width_m;
  if (effective <= 0)
    throw new Error("Obstruction must be less than bottom width");
  if (a.depth_m > a.max_depth_m)
    throw new Error("Reference depth exceeds allowable depth");
  const result = screening({ ...a, width_m: effective });
  return {
    ...result,
    effective_width_m: effective,
    normal_depth_m: normalDepth(
      result.runoff_m3_s,
      a.section_type,
      effective,
      a.side_slope_h_v,
      a.manning_n,
      a.energy_slope_m_m,
      a.max_depth_m,
    ),
    critical_depth_m:
      a.section_type === "rectangular"
        ? criticalDepth(result.runoff_m3_s, effective)
        : null,
  };
}
export const limitations =
  "Preliminary screening only. Requires full hydraulic assessment. Steady uniform free-surface reference does not establish culvert capacity, headwater, overtopping, safety or design compliance. Unknown invert, crest, inlet losses, tailwater and datum require field survey. Rainfall/C inputs are assumptions unless evidenced. Nested basins must not be summed.";
export function reportData(s: Session) {
  return {
    report_id: `HC-${s.bundle.id}-${Date.now()}`,
    created_at: new Date().toISOString(),
    validation_release: RELEASE,
    project: s.projectName,
    case_id: s.bundle.id,
    gis_run_id: s.bundle.run_id || s.bundle.id,
    stationing: s.bundle.stationing,
    crs: s.bundle.crs,
    inventory: s.inventory || [],
    rainfall_records: s.rainfallRecords || [],
    vertical_datum: s.bundle.vertical_datum,
    data_class: s.bundle.data_class,
    rainfall_source: s.rainfallSource,
    sources: s.bundle.sources,
    limitations,
    gis_processing_log: s.bundle.log,
    gis_candidates: s.bundle.candidates.map(
      ({ cells, basin, ...metadata }) => metadata,
    ),
    records: Object.values(s.records).map((r) => {
      try {
        return {
          ...r,
          result: analysisResult(r.analysis),
          sediment_result: sediment(r.sediment),
        };
      } catch (e) {
        return { ...r, error: String(e) };
      }
    }),
    equations: {
      runoff: "Q=0.278 C i A (mm/h, km², m³/s)",
      geometry:
        "Rectangle A=by P=b+2y T=b; trapezoid A=y(b+zy) P=b+2y√(1+z²) T=b+2zy",
      conveyance: "R=A/P; Q=A R^(2/3) √Sf/n; V=Q/A; Fr=V/√(gA/T)",
      normal_depth:
        "90-iteration bracketed bisection on [0,allowable depth]; outside domain returns null",
      critical_depth: "Rectangle yc=(Q²/(g b²))^(1/3)",
      sediment:
        "τ=ρw g R Sf; θ=τ/[(ρs−ρw) g d50]; τc=θc(ρs−ρw)g d50; g=9.81 m/s²",
    },
    references: [
      {
        title:
          "FHWA HEC-22 fourth edition (2024), Chapter 4.2.2 and Chapter 6 open-channel flow; international methodological context",
        url: "https://www.fhwa.dot.gov/engineering/hydraulics/pubs/hif24006.pdf",
      },
      {
        title:
          "USACE HEC-RAS 6.1 sediment technical reference, Critical Thresholds, noncohesive equation (1)",
        url: "https://www.hec.usace.army.mil/confluence/rasdocs/d2sd/ras2dsedtr/6.1/model-description/critical-thresholds-for-transport-and-erosion",
      },
      {
        title:
          "RichDEM Priority-Flood original algorithm reference; own implementation, not a GRASS match",
        url: "https://richdem.readthedocs.io/en/latest/cpp_api.html",
      },
    ],
    advanced_hydraulics:
      "NOT VALIDATED / UNAVAILABLE — no HDS-5 headwater benchmarks passed",
  };
}
function esc(v: unknown): string {
  return String(v ?? "unknown").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
}
export function reportHTML(s: Session) {
  const d = reportData(s);
  const sections = d.records
    .map(
      (r) =>
        `<section><h2>${esc(r.analysis.case_id)} · ${station(r.analysis.station_m)} m</h2><p>Input evidence: ${esc(r.analysis.data_class)}; ${esc(r.observation || "No field observations recorded")}</p><h3>Inputs and units</h3>${objTable(r.analysis)}<h3>Intermediate results and outputs</h3>${objTable("result" in r ? r.result : { error: r.error })}<h3>Sediment inputs (SI except d50 in mm)</h3>${objTable(r.sediment)}<h3>Sediment result</h3>${objTable("sediment_result" in r ? r.sediment_result : { status: "not assessed" })}</section>`,
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(d.report_id)}</title><style>body{font:14px Arial;color:#202520;max-width:960px;margin:30px auto;line-height:1.5}h1,h2{font-family:Georgia}table{border-collapse:collapse;width:100%;margin-bottom:18px}td,th{border:1px solid #bbb;padding:5px 9px;text-align:left}tr:nth-child(even){background:#f4f5f3}section{break-before:page}.notice{border:2px solid #816d37;padding:12px}button{padding:10px}@media print{button{display:none}body{margin:0}tr{break-inside:avoid}}</style></head><body><button onclick="window.print()">Print / Save as PDF</button><h1>HydroCorridor — calculation report</h1><p>${esc(d.project)}</p>${objTable({ report_id: d.report_id, created_at: d.created_at, release: d.validation_release, gis_run_id: d.gis_run_id, data_class: d.data_class, crs: d.crs, vertical_datum: d.vertical_datum, stationing: d.stationing, rainfall: d.rainfall_source })}<p class="notice">${esc(limitations)}</p><h2>Methodology and equations</h2>${objTable(d.equations)}<h2>Source register</h2>${d.sources.map((x) => objTable(x)).join("")}<h2>GIS candidate provenance and flags</h2>${s.bundle.candidates.map(({ cells, basin, ...metadata }) => objTable(metadata)).join("")}<h2>User inventory</h2>${(s.inventory || []).map((x) => objTable(x)).join("") || "<p>No measured inventory supplied</p>"}<h2>Rainfall import records</h2>${(s.rainfallRecords || []).map((x) => objTable(x)).join("") || "<p>No measured or historical rainfall supplied</p>"}<h2>GIS processing log</h2><ol>${d.gis_processing_log.map((x) => `<li>${esc(x)}</li>`).join("")}</ol><h2>References consulted</h2><ul>${d.references.map((x) => `<li>${esc(x.title)} — ${esc(x.url)}</li>`).join("")}</ul><p>${esc(d.advanced_hydraulics)}</p>${sections}</body></html>`;
}
function objTable(o: unknown) {
  return `<table><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody>${Object.entries(
    (o || {}) as object,
  )
    .map(
      ([k, v]) =>
        `<tr><td>${esc(k)}</td><td>${esc(typeof v === "object" ? JSON.stringify(v) : v)}</td></tr>`,
    )
    .join("")}</tbody></table>`;
}
