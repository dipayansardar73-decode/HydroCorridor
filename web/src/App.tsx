import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  lazy,
  Suspense,
} from "react";
import type { ChangeEvent, ReactNode } from "react";
import MapView from "./MapView";
import Chart from "./Chart";
import {
  defaults,
  defaultSediment,
  conveyance,
  rational,
  weighted,
  sediment,
  rainfallRate,
  RELEASE,
} from "./engine";
import type { AnalysisInput, SedimentInput } from "./engine";
import type { CaseBundle, Session, XY } from "./types";
import {
  makeSession,
  validateBundle,
  validateSession,
  analysisResult,
  parseRows,
  parseScreening,
  download,
  csvText,
  fmt,
  station,
  limitations,
  reportData,
  reportHTML,
} from "./io";
import { readSession, saveSession } from "./storage";
import { parseAlignment } from "./alignments";
const Terrain3D = lazy(() => import("./Terrain3D"));
const pages = [
  "Project setup",
  "GIS workspace",
  "Catchment analysis",
  "Hydraulic analysis",
  "Sediment analysis",
  "Investigation register",
  "Technical report",
];
const subtitles = [
  "Data, coverage and provenance",
  "Terrain routing and drainage candidates",
  "Runoff scenarios and contributing area",
  "Steady uniform free-surface reference",
  "Noncohesive particle mobility scenarios",
  "Investigation queue and field notes",
  "Traceable calculation sheets and exports",
];
function Panel({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>{title}</h2>
        {aside}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}
function Field({
  label,
  value,
  onChange,
  step = "any",
  min = 0,
  max,
  readOnly = false,
  hint,
}: {
  label: string;
  value: number | null;
  onChange?: (v: number) => void;
  step?: string;
  min?: number;
  max?: number;
  readOnly?: boolean;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        aria-label={label}
        value={value === null || !Number.isFinite(value) ? "" : value}
        onChange={(e) =>
          onChange?.(e.target.value === "" ? NaN : Number(e.target.value))
        }
        step={step}
        min={min}
        max={max}
        readOnly={readOnly}
      />
      {hint && <small>{hint}</small>}
    </label>
  );
}
function Table({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <table className="calculation-table">
      <tbody>
        {rows.map(([a, b]) => (
          <tr key={a}>
            <th scope="row">{a}</th>
            <td>{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function Flags({ flags }: { flags: string[] }) {
  return (
    <ul className="flags">
      {flags.map((f) => (
        <li key={f}>{f.replaceAll("_", " ")}</li>
      ))}
    </ul>
  );
}
function SectionDiagram({ a }: { a: AnalysisInput }) {
  const b = a.width_m - a.obstruction_width_m,
    y = a.depth_m,
    z = a.section_type === "trapezoidal" ? a.side_slope_h_v : 0,
    h = a.max_depth_m;
  if (![b, y, z, h].every(Number.isFinite) || b <= 0 || h <= 0)
    return <p>Valid geometry is required to draw this section.</p>;
  const top = b + 2 * z * h,
    scale = Math.min(430 / top, 190 / h),
    cx = 300,
    bottom = 245,
    left = cx - (b * scale) / 2,
    right = cx + (b * scale) / 2;
  const points = `${left - z * h * scale},${bottom - h * scale} ${left},${bottom} ${right},${bottom} ${right + z * h * scale},${bottom - h * scale}`;
  const water = `${left - z * y * scale},${bottom - y * scale} ${left},${bottom} ${right},${bottom} ${right + z * y * scale},${bottom - y * scale}`;
  return (
    <svg
      viewBox="0 0 600 310"
      className="section-diagram"
      role="img"
      aria-label={`True-dimension ${a.section_type} section, effective bottom width ${b} m, reference depth ${y} m`}
    >
      <defs>
        <pattern id="grid" width="25" height="25" patternUnits="userSpaceOnUse">
          <path d="M25 0H0V25" fill="none" stroke="#e7e9e3" />
        </pattern>
      </defs>
      <rect x="25" y="20" width="550" height="265" fill="url(#grid)" />
      <polygon points={water} fill="#b3cbd1" />
      <polyline points={points} fill="none" stroke="#6d746c" strokeWidth="7" />
      <line
        x1={left - z * y * scale}
        y1={bottom - y * scale}
        x2={right + z * y * scale}
        y2={bottom - y * scale}
        stroke="#527b85"
        strokeWidth="2"
      />
      <line x1={left} y1="270" x2={right} y2="270" stroke="#30372e" />
      <path d={`M${left} 263v14 M${right} 263v14`} stroke="#30372e" />
      <text x={cx} y="299" textAnchor="middle">
        b effective = {fmt(b, 2)} m
      </text>
      <text x="35" y="35">
        Open free surface · SI dimensions
      </text>
      <text x="420" y="65">
        y = {fmt(y, 2)} m
      </text>
    </svg>
  );
}
export default function App() {
  const [session, setSession] = useState<Session | null>(null),
    [page, setPage] = useState(0),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState("Loading local workspace"),
    [compact, setCompact] = useState(false),
    [view3D, setView3D] = useState(false),
    [threshold, setThreshold] = useState(18000),
    [sourceCRS, setSourceCRS] = useState("EPSG:4326"),
    [pickOutlet, setPickOutlet] = useState(false),
    [search, setSearch] = useState(""),
    [sort, setSort] = useState("station"),
    [rainMode, setRainMode] = useState("historical");
  const worker = useRef<Worker | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const old = await readSession();
        const s = old
          ? validateSession(old)
          : makeSession(
              validateBundle(
                await (
                  await fetch(`${import.meta.env.BASE_URL}cases/training.json`)
                ).json(),
              ),
            );
        if (!cancelled) {
          setSession(s);
          setThreshold(s.bundle.threshold_m2);
          setSaved("Saved on this device");
        }
      } catch {
        try {
          const s = makeSession(
            validateBundle(
              await (
                await fetch(`${import.meta.env.BASE_URL}cases/training.json`)
              ).json(),
            ),
          );
          if (!cancelled) {
            setSession(s);
            setSaved("New local workspace");
          }
        } catch (e) {
          setError(String(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    setSaved("Saving…");
    const timer = setTimeout(() => {
      try {
        validateSession(session);
        saveSession(session)
          .then(() => setSaved("Saved on this device"))
          .catch(() => setSaved("Storage unavailable — export your session"));
      } catch {
        setSaved("Invalid inputs — not saved");
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [session]);
  useEffect(() => () => worker.current?.terminate(), []);
  const select = useCallback(
    (id: string) => setSession((s) => (s ? { ...s, selected: id } : s)),
    [],
  );
  const rainRows = session?.rainfallRecords || [],
    inventory = session?.inventory || [];
  const rec = session?.records[session.selected],
    a = rec?.analysis,
    candidate = session?.bundle.candidates.find(
      (c) => c.id === session.selected,
    );
  const calc = useMemo(() => {
    try {
      return a
        ? { value: analysisResult(a), error: "" }
        : { value: null, error: "" };
    } catch (e) {
      return { value: null, error: (e as Error).message };
    }
  }, [a]);
  const sedCalc = useMemo(() => {
    try {
      return rec
        ? { value: sediment(rec.sediment), error: "" }
        : { value: null, error: "" };
    } catch (e) {
      return { value: null, error: (e as Error).message };
    }
  }, [rec?.sediment]);
  const updateA = useCallback(
    (key: keyof AnalysisInput, value: unknown) =>
      setSession((s) =>
        s
          ? {
              ...s,
              records: {
                ...s.records,
                [s.selected]: {
                  ...s.records[s.selected],
                  analysis: { ...s.records[s.selected].analysis, [key]: value },
                },
              },
            }
          : s,
      ),
    [],
  );
  const updateS = useCallback(
    (key: keyof SedimentInput, value: unknown) =>
      setSession((s) =>
        s
          ? {
              ...s,
              records: {
                ...s.records,
                [s.selected]: {
                  ...s.records[s.selected],
                  sediment: { ...s.records[s.selected].sediment, [key]: value },
                },
              },
            }
          : s,
      ),
    [],
  );
  async function loadCase(name: string) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}cases/${name}.json`);
      if (!r.ok) throw new Error("Case file unavailable");
      const b = validateBundle(await r.json());
      setSession(makeSession(b));
      setThreshold(b.threshold_m2);
      setMessage(`Loaded ${b.name}`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  function processGIS(alignment?: XY[], outlet?: XY) {
    if (!session) return;
    setBusy(true);
    setError("");
    setMessage("");
    worker.current?.terminate();
    const w = new Worker(new URL("./gis.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.current = w;
    w.onmessage = (e) => {
      setBusy(false);
      w.terminate();
      if (!e.data.ok) {
        setError(e.data.error);
        return;
      }
      const b = validateBundle(e.data.bundle);
      if (alignment) {
        b.data_class =
          b.data_class === "synthetic" ? "synthetic" : "user_supplied";
        b.sources = [
          ...b.sources,
          {
            id: "user-alignment-" + Date.now(),
            data_class: "user_supplied",
            uri: "Imported browser alignment; coordinates retained in case bundle",
            license: "User must confirm rights",
            acquired_at: new Date().toISOString(),
            crs: b.crs,
          },
        ];
        b.log.push(
          "Alignment replaced by user upload; candidate stationing recomputed from zero. No official survey calibration.",
        );
      }
      setSession((s) => {
        if (!s) return s;
        const fresh = makeSession(b);
        for (const c of b.candidates)
          if (s.records[c.id])
            fresh.records[c.id] = {
              ...s.records[c.id],
              analysis: {
                ...s.records[c.id].analysis,
                catchment_km2: c.area_km2,
                station_m: c.station_m,
              },
            };
        for (const bench of s.benchmarks)
          fresh.records[bench.case_id] = s.records[bench.case_id];
        return {
          ...s,
          bundle: b,
          records: fresh.records,
          selected: fresh.records[s.selected] ? s.selected : fresh.selected,
        };
      });
      setMessage(
        "GIS candidates and catchments recomputed from the processing grid",
      );
    };
    w.onerror = (e) => {
      setBusy(false);
      setError(e.message);
      w.terminate();
    };
    w.postMessage({ bundle: session.bundle, threshold, alignment, outlet });
  }
  async function readFile(e: ChangeEvent<HTMLInputElement>, kind: string) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setMessage("");
    try {
      if (file.size > 25_000_000)
        throw new Error(
          "File exceeds 25 MB browser limit; clip rasters with the Python CLI",
        );
      const text = await file.text();
      if (kind === "bundle") {
        const v = JSON.parse(text);
        const s = v.version
          ? validateSession(v)
          : makeSession(validateBundle(v));
        setSession(s);
        setThreshold(s.bundle.threshold_m2);
        setMessage(
          "Imported case/session; derived data and evidence labels retained",
        );
      }
      if (kind === "screening") {
        const cases = parseScreening(text);
        if (
          cases.some((c) =>
            session?.bundle.candidates.some((x) => x.id === c.case_id),
          )
        )
          throw new Error(
            "Analytical case ID collides with a terrain candidate",
          );
        setSession((s) => {
          if (!s) return s;
          const records = { ...s.records };
          for (const c of cases)
            records[c.case_id] = {
              analysis: c,
              sediment: { ...defaultSediment },
              observation: "",
            };
          return {
            ...s,
            records,
            benchmarks: [
              ...s.benchmarks.filter(
                (b) => !cases.some((c) => c.case_id === b.case_id),
              ),
              ...cases,
            ],
            selected: cases[0].case_id,
          };
        });
        setMessage(
          `Imported ${cases.length} analytical records; these are separate from GIS basins`,
        );
      }
      if (kind === "alignment") {
        if (!session) throw new Error("Load a terrain case first");
        const route = parseAlignment(
          text,
          file.name.split(".").at(-1)!.toLowerCase(),
          sourceCRS,
          session.bundle.crs,
        );
        const g = session.bundle.grid;
        if (
          !route.some(
            ([x, y]) =>
              x >= g.x0 &&
              x <= g.x0 + g.cols * g.dx &&
              y <= g.y0 &&
              y >= g.y0 - g.rows * g.dy,
          )
        )
          throw new Error(
            "Route does not intersect the loaded terrain coverage",
          );
        processGIS(route);
      }
      if (kind === "rainfall") {
        const rows = parseRows(text);
        for (const r of rows) {
          if (rainMode === "design") {
            const duration = Number(r.duration_minutes),
              tc = Number(r.time_of_concentration_minutes);
            if (
              !r.source?.trim() ||
              !Number.isFinite(Number(r.return_period_years)) ||
              Number(r.return_period_years) <= 0
            )
              throw new Error("Design IDF needs source and return period");
            if (
              !Number.isFinite(duration) ||
              !Number.isFinite(tc) ||
              duration <= 0 ||
              tc <= 0 ||
              Math.abs(duration - tc) > 1e-6
            )
              throw new Error(
                "Design duration must equal supplied time of concentration",
              );
            if (!r.intensity_mm_h?.trim())
              throw new Error("Missing design intensity");
            r.intensity_mm_h = String(
              rainfallRate(Number(r.intensity_mm_h), "mm/h"),
            );
          } else {
            if (!r.value?.trim()) throw new Error("Missing rainfall value");
            if (
              !r.timestamp_utc?.endsWith("Z") ||
              !Number.isFinite(Date.parse(r.timestamp_utc)) ||
              !r.source?.trim()
            )
              throw new Error(
                "Historical rows require valid timestamp_utc ending Z and a source",
              );
            r.intensity_mm_h = String(
              rainfallRate(
                Number(r.value),
                r.unit,
                Number(r.interval_minutes),
                r.scale ? Number(r.scale) : 1,
              ),
            );
          }
        }
        setSession((s) => (s ? { ...s, rainfallRecords: rows } : s));
        setMessage(`Parsed ${rows.length} rainfall rows with explicit units`);
      }
      if (kind === "inventory") {
        const rows = parseRows(text);
        const ids = new Set<string>();
        for (const r of rows) {
          if (!r.structure_id?.trim() || ids.has(r.structure_id))
            throw new Error("Unique structure_id required");
          ids.add(r.structure_id);
          for (const k of [
            "width_m",
            "height_m",
            "diameter_m",
            "length_m",
            "manning_n",
            "energy_slope_m_m",
          ])
            if (
              r[k]?.trim() &&
              (!Number.isFinite(Number(r[k])) || Number(r[k]) <= 0)
            )
              throw new Error(`Invalid inventory ${k}`);
        }
        setSession((s) => (s ? { ...s, inventory: rows } : s));
        setMessage(
          `Loaded ${rows.length} inventory records. Blank dimensions remain unknown.`,
        );
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!session || !rec || !a)
    return (
      <main className="loading">
        <h1>HydroCorridor</h1>
        <p>{error || "Opening the local engineering workspace…"}</p>
      </main>
    );
  const b = session.bundle,
    result = calc.value,
    sed = rec.sediment,
    sr = sedCalc.value;
  const rainSeries = [
    {
      name: "Rainfall scenario",
      data: [a.low_intensity, a.rainfall_intensity_mm_h, a.high_intensity].map(
        (i) => [
          i,
          Number.isFinite(i) &&
          i >= 0 &&
          a.catchment_km2 > 0 &&
          a.runoff_coefficient >= 0 &&
          a.runoff_coefficient <= 1
            ? rational(a.runoff_coefficient, i, a.catchment_km2)
            : 0,
        ],
      ),
    },
  ];
  const qCurve = result
    ? [
        {
          name: "Uniform reference",
          data: Array.from({ length: 41 }, (_, j) => {
            const y = (j * a.max_depth_m) / 40;
            return [
              y,
              conveyance(
                a.section_type,
                result.effective_width_m,
                y,
                a.side_slope_h_v,
                a.manning_n,
                a.energy_slope_m_m,
              ).reference_flow_m3_s,
            ];
          }),
        },
        {
          name: "Runoff demand",
          data: [
            [0, result.runoff_m3_s],
            [a.max_depth_m, result.runoff_m3_s],
          ],
          color: "#9a7138",
        },
      ]
    : [];
  const register = b.candidates
    .filter((c) =>
      `${c.id} ${station(c.station_m)} ${c.flags.join(" ")} ${session.records[c.id]?.observation}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    )
    .map((c) => {
      let ratio: number | null = null;
      try {
        ratio = analysisResult(
          session.records[c.id].analysis,
        ).demand_reference_ratio;
      } catch {}
      return { ...c, ratio };
    })
    .sort((x, y) =>
      sort === "ratio"
        ? (y.ratio ?? -1) - (x.ratio ?? -1)
        : x.station_m - y.station_m,
    );
  function exportRegister() {
    download(
      "investigation-register.csv",
      csvText(
        register.map((c) => ({
          id: c.id,
          station_m: c.station_m,
          stationing_source: b.stationing,
          catchment_km2: c.area_km2,
          demand_reference_ratio: c.ratio,
          flags: c.flags.join("; "),
          observations: session!.records[c.id]?.observation || "",
          source: b.data_class,
          scenario_assumptions:
            "Compare only equivalent rainfall, runoff coefficient and section assumptions",
        })),
      ),
      "text/csv",
    );
  }
  function exportGeoJSON() {
    const features = b.candidates.map((c) => ({
      type: "Feature",
      geometry: c.basin,
      properties: {
        id: c.id,
        area_km2: c.area_km2,
        station_m: c.station_m,
        flags: c.flags,
      },
    }));
    download(
      "basins.projected.geojson",
      JSON.stringify(
        {
          type: "FeatureCollection",
          crs: { type: "name", properties: { name: b.crs } },
          features,
          coordinate_note:
            "Projected metre coordinates; not RFC7946 WGS84. Use Python WGS84 export for web GIS.",
        },
        null,
        2,
      ),
    );
  }
  const currentMap = (
    <MapView
      bundle={b}
      selected={session.selected}
      onSelect={select}
      full={page === 1}
      onPick={
        pickOutlet
          ? (p) => {
              setPickOutlet(false);
              processGIS(undefined, p);
            }
          : undefined
      }
    />
  );
  return (
    <div className={`app ${compact ? "compact" : ""}`}>
      <header className="app-header">
        <div className="wordmark">
          <span className="logo-mark">H</span>
          <div>
            <strong>HydroCorridor</strong>
            <small>InfraLens · civil infrastructure research</small>
          </div>
        </div>
        <div className="header-meta">
          <span>Engineering workstation</span>
          <span className="release">{RELEASE}</span>
          <button
            onClick={() =>
              download("hydrocorridor-session.json", JSON.stringify(session))
            }
          >
            Save project
          </button>
        </div>
      </header>
      <div className="app-shell">
        <aside className="sidebar">
          <div className="sidebar-label">WORKSPACES</div>
          <nav aria-label="Engineering workspaces">
            {pages.map((p, i) => (
              <button
                key={p}
                aria-current={page === i ? "page" : undefined}
                className={page === i ? "active" : ""}
                onClick={() => setPage(i)}
              >
                <span className="nav-index">
                  {String(i + 1).padStart(2, "0")}
                </span>
                {p}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <strong>Screening release</strong>
            <p>
              Independent research prototype.
              <br />
              No NHAI affiliation or design approval.
            </p>
            <label>
              <input
                type="checkbox"
                checked={compact}
                onChange={(e) => setCompact(e.target.checked)}
              />{" "}
              Compact engineering view
            </label>
          </div>
        </aside>
        <main className="main">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                DRAINAGE STUDY /{" "}
                {b.data_class === "synthetic"
                  ? "TRAINING DATA"
                  : "PUBLIC / USER DATA"}
              </div>
              <h1>{pages[page]}</h1>
              <p>{subtitles[page]}</p>
            </div>
            <div className="project-select">
              <label>
                Active calculation record
                <select
                  value={session.selected}
                  onChange={(e) => select(e.target.value)}
                >
                  {b.candidates.length > 0 && (
                    <optgroup label="DEM-derived drainage candidates">
                      {b.candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.id} · {station(c.station_m)} m
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Separate analytical cases (no map basin)">
                    {session.benchmarks.map((c) => (
                      <option key={c.case_id} value={c.case_id}>
                        {c.case_id} · {c.data_class}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
              <span className="muted">
                Computed stationing from 0+000 · {saved}
              </span>
            </div>
          </div>
          <div className="provenance-banner">
            <strong>
              {b.data_class === "synthetic"
                ? "SYNTHETIC TRAINING CASE"
                : b.data_class === "public"
                  ? "PUBLIC STUDY DATA"
                  : "USER-SUPPLIED DATA"}
            </strong>
            <span>
              {b.name}.{" "}
              {b.data_class === "synthetic"
                ? "Artificial local terrain; no real site coordinates."
                : "No verified project alignment or as-built inventory."}{" "}
              Rainfall, section and material scenarios require evidence.
            </span>
          </div>
          {message && (
            <div className="notice success" role="status">
              {message}
              <button
                aria-label="Dismiss message"
                onClick={() => setMessage("")}
              >
                ×
              </button>
            </div>
          )}
          {error && (
            <div className="notice error" role="alert">
              {error}
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                ×
              </button>
            </div>
          )}
          {busy && (
            <div className="notice" role="status">
              Processing data…
            </div>
          )}
          {page === 0 && (
            <>
              <div className="two-columns">
                <Panel title="Study and input files">
                  <label className="field">
                    Project title
                    <input
                      value={session.projectName}
                      onChange={(e) =>
                        setSession({ ...session, projectName: e.target.value })
                      }
                    />
                  </label>
                  <div className="actions">
                    <button
                      disabled={busy}
                      onClick={() => loadCase("training")}
                    >
                      Load synthetic training case
                    </button>
                    <button disabled={busy} onClick={() => loadCase("badami")}>
                      Load public Badami study
                    </button>
                  </div>
                  <p className="help">
                    The public road is sourced from OpenStreetMap. It is not a
                    verified alignment for NH-748A Package 3, 4 or 5.
                  </p>
                  <div className="import-grid">
                    <label className="upload">
                      Portable case / saved project
                      <input
                        aria-label="Import portable case or project"
                        type="file"
                        accept=".json"
                        onChange={(e) => readFile(e, "bundle")}
                      />
                      <small>
                        Processed JSON from Python pipeline; up to 25 MB
                      </small>
                    </label>
                    <label className="upload">
                      Analytical screening cases
                      <input
                        aria-label="Import screening CSV"
                        type="file"
                        accept=".csv"
                        onChange={(e) => readFile(e, "screening")}
                      />
                      <small>CSV schema provided with the repository</small>
                    </label>
                  </div>
                  <label className="field">
                    Alignment source CRS
                    <select
                      value={sourceCRS}
                      onChange={(e) => setSourceCRS(e.target.value)}
                    >
                      <option>EPSG:4326</option>
                      <option>EPSG:32643</option>
                      <option>LOCAL_METRE</option>
                    </select>
                  </label>
                  <label className="upload">
                    Import highway / study alignment
                    <input
                      aria-label="Import alignment"
                      type="file"
                      accept=".geojson,.json,.kml,.gpx,.csv"
                      disabled={busy}
                      onChange={(e) => readFile(e, "alignment")}
                    />
                    <small>
                      Ordered line or connected MultiLineString; CSV x,y.
                      Recomputes crossings against the loaded terrain.
                    </small>
                  </label>
                  <details>
                    <summary>Import a new DEM or land-cover raster</summary>
                    <p>
                      Process locally with the Python CLI, then import its{" "}
                      <code>case.json</code> above. Raw GeoTIFF analysis is kept
                      outside the browser.
                    </p>
                    <pre>
                      python -m hydrocorridor.cli --dem terrain.tif --alignment
                      road.geojson --alignment-crs EPSG:4326 --target-crs
                      EPSG:32643 --threshold-m2 18000 --out study
                    </pre>
                    <p>
                      Add <code>--landcover landcover.tif</code> for
                      nearest-neighbour categorical processing. Supply the
                      actual vertical datum. See README for setup and flags.
                    </p>
                  </details>
                </Panel>
                <Panel title="Terrain coverage and route">
                  {currentMap}
                  <Table
                    rows={[
                      ["Route length", `${fmt(b.route_length_m, 1)} m`],
                      [
                        "Terrain grid",
                        `${b.grid.cols} × ${b.grid.rows}; ${b.grid.dx} × ${b.grid.dy} m`,
                      ],
                      ["Coordinate reference", b.crs],
                      ["Vertical datum", b.vertical_datum],
                      ["Derived candidates", String(b.candidates.length)],
                      ["Stationing", b.stationing],
                    ]}
                  />
                </Panel>
              </div>
              <Panel title="Data-source register">
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Dataset</th>
                        <th>Evidence</th>
                        <th>Version / resolution</th>
                        <th>License and source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {b.sources.map((s) => (
                        <tr key={s.id}>
                          <td>{s.id}</td>
                          <td>{s.data_class}</td>
                          <td>
                            {String(s.version || "See source manifest")}
                            <br />
                            {String(
                              s.resolution_m
                                ? `${s.resolution_m} m`
                                : s.original_resolution
                                  ? `${s.original_resolution} ° native`
                                  : "",
                            )}
                          </td>
                          <td>
                            {s.license}
                            <br />
                            {/^https:\/\//.test(s.uri) ? (
                              <a href={s.uri} target="_blank" rel="noreferrer">
                                View original source
                              </a>
                            ) : (
                              s.uri
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
              <Panel title="Structure inventory">
                <label className="upload">
                  Import inventory CSV
                  <input
                    aria-label="Import inventory CSV"
                    type="file"
                    accept=".csv"
                    onChange={(e) => readFile(e, "inventory")}
                  />
                  <small>
                    structure_id plus measured geometry, location, date, source
                    and datum; missing values remain unknown.
                  </small>
                </label>
                {inventory.length ? (
                  <>
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>ID</th>
                            <th>Width / height (m)</th>
                            <th>Datum / survey</th>
                            <th>Source</th>
                          </tr>
                        </thead>
                        <tbody>
                          {inventory.map((r) => (
                            <tr key={r.structure_id}>
                              <td>{r.structure_id}</td>
                              <td>
                                {r.width_m || "unknown"} /{" "}
                                {r.height_m || "unknown"}
                              </td>
                              <td>
                                {r.vertical_datum || "unknown"} /{" "}
                                {r.survey_date || "unknown"}
                              </td>
                              <td>{r.source || "unavailable"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <button
                      onClick={() =>
                        download(
                          "inventory.csv",
                          csvText(inventory),
                          "text/csv",
                        )
                      }
                    >
                      Export inventory
                    </button>
                  </>
                ) : (
                  <p>
                    No surveyed inventory loaded. Candidate crossings are not
                    confirmed culverts. Input dimensions in the hydraulic
                    workspace are explicit screening assumptions.
                  </p>
                )}
              </Panel>
            </>
          )}
          {page === 1 && (
            <>
              <div className="gis-layout">
                <div>
                  {view3D ? (
                    <Panel title="Terrain surface">
                      <Suspense fallback={<p>Loading terrain renderer…</p>}>
                        <Terrain3D bundle={b} />
                      </Suspense>
                    </Panel>
                  ) : (
                    currentMap
                  )}
                  <div className="actions">
                    <button onClick={() => setView3D(!view3D)}>
                      {view3D
                        ? "Show 2D GIS map"
                        : "Show interactive 3D terrain"}
                    </button>
                    <button onClick={exportGeoJSON}>
                      Export basin GeoJSON
                    </button>
                  </div>
                </div>
                <div>
                  <Panel title="Drainage extraction">
                    <Field
                      label="Contributing-area threshold (m²)"
                      value={threshold}
                      onChange={setThreshold}
                      min={1}
                    />
                    <button disabled={busy} onClick={() => processGIS()}>
                      Recompute candidates
                    </button>
                    <p className="help">
                      Uses the existing conditioned D8 grid. Lower thresholds
                      identify more drainage paths. Adjacent detections within
                      1.5 pixel diagonals are deduplicated.
                    </p>
                    <button
                      disabled={busy || view3D}
                      onClick={() => {
                        setPickOutlet(!pickOutlet);
                        setMessage(
                          "Click the 2D map near a stream cell to add an outlet. The snapped location and distance will be recorded.",
                        );
                      }}
                    >
                      {pickOutlet
                        ? "Cancel outlet selection"
                        : "Add / correct outlet on map"}
                    </button>
                    <p className="help">
                      A manual outlet is a new delineation. Existing basins
                      remain available for comparison; overlapping basins are
                      flagged.
                    </p>
                  </Panel>
                  <Panel title="Selected catchment">
                    {candidate ? (
                      <>
                        <Table
                          rows={[
                            ["Candidate", candidate.id],
                            [
                              "Computed station",
                              `${station(candidate.station_m)} m`,
                            ],
                            [
                              "Contributing area",
                              `${fmt(candidate.area_km2, 4)} km²`,
                            ],
                            [
                              "Snap distance",
                              `${fmt(candidate.snap_distance_m, 2)} m`,
                            ],
                            [
                              "Original x, y",
                              candidate.original_xy
                                .map((v) => fmt(v, 2))
                                .join(", "),
                            ],
                            [
                              "Outlet x, y",
                              candidate.outlet_xy
                                .map((v) => fmt(v, 2))
                                .join(", "),
                            ],
                            ["Flow path", `${fmt(candidate.flow_path_m, 1)} m`],
                          ]}
                        />
                        <Flags flags={candidate.flags} />
                      </>
                    ) : (
                      <p>
                        This analytical record has no GIS basin. Select a
                        DEM-derived candidate.
                      </p>
                    )}
                  </Panel>
                </div>
              </div>
              <Panel title="GIS processing log">
                <ol className="processing-log">
                  {b.log.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ol>
              </Panel>
            </>
          )}
          {page === 2 && (
            <>
              <div className="two-columns">
                <Panel
                  title="Rainfall–runoff inputs"
                  aside={<span className="tag">Rational Method</span>}
                >
                  <div className="form-grid">
                    <Field
                      label="Catchment area A (km²)"
                      value={a.catchment_km2}
                      readOnly={!!candidate}
                      onChange={(v) => updateA("catchment_km2", v)}
                      hint={
                        candidate
                          ? "Derived from inclusive raster cell area"
                          : "Analytical input; no map basin"
                      }
                    />
                    <Field
                      label="Runoff coefficient C (–)"
                      value={a.runoff_coefficient}
                      max={1}
                      onChange={(v) => updateA("runoff_coefficient", v)}
                      hint="Explicit scenario assumption unless evidenced"
                    />
                    <Field
                      label="Base rainfall intensity (mm/h)"
                      value={a.rainfall_intensity_mm_h}
                      onChange={(v) => updateA("rainfall_intensity_mm_h", v)}
                    />
                    <Field
                      label="Low intensity scenario (mm/h)"
                      value={a.low_intensity}
                      onChange={(v) => updateA("low_intensity", v)}
                    />
                    <Field
                      label="High intensity scenario (mm/h)"
                      value={a.high_intensity}
                      onChange={(v) => updateA("high_intensity", v)}
                    />
                  </div>
                  <label className="field">
                    Rainfall evidence / scenario description
                    <input
                      value={session.rainfallSource}
                      onChange={(e) =>
                        setSession({
                          ...session,
                          rainfallSource: e.target.value,
                        })
                      }
                    />
                  </label>
                  <div className="equation">Q = 0.278 × C × i × A</div>
                  {result ? (
                    <>
                      <Table
                        rows={[
                          [
                            "Substitution",
                            `0.278 × ${a.runoff_coefficient} × ${a.rainfall_intensity_mm_h} × ${a.catchment_km2}`,
                          ],
                          [
                            "Estimated peak discharge Q",
                            <strong data-testid="runoff-value">
                              {fmt(result.runoff_m3_s, 6)} m³/s
                            </strong>,
                          ],
                          [
                            "Evidence",
                            candidate
                              ? "Area derived; C and rainfall assumed / user supplied"
                              : a.data_class,
                          ],
                          ["Rainfall source", session.rainfallSource],
                        ]}
                      />
                    </>
                  ) : (
                    <p className="input-error" role="alert">
                      {calc.error}
                    </p>
                  )}
                  <p className="help">
                    Uniform intensity and simultaneous catchment contribution
                    are assumed. This is peak flow, not a hydrograph. Scenario
                    intensities have no assigned return period. For design
                    rainfall, duration must match supplied time of concentration
                    and the applicable approved IDF source.
                  </p>
                </Panel>
                <Panel title="Scenario comparison">
                  <Chart
                    series={rainSeries}
                    xLabel="Rainfall intensity (mm/h)"
                    yLabel="Q (m³/s)"
                  />
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Scenario</th>
                          <th>Intensity (mm/h)</th>
                          <th>Peak Q (m³/s)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          ["Low", a.low_intensity],
                          ["Base", a.rainfall_intensity_mm_h],
                          ["High", a.high_intensity],
                        ].map(([label, i], j) => (
                          <tr key={j}>
                            <td>{label}</td>
                            <td>{String(i)}</td>
                            <td>
                              {result &&
                              Number.isFinite(Number(i)) &&
                              Number(i) >= 0
                                ? fmt(
                                    rational(
                                      a.runoff_coefficient,
                                      Number(i),
                                      a.catchment_km2,
                                    ),
                                    6,
                                  )
                                : "Invalid input"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              </div>
              <Panel title="Catchment characteristics and land cover">
                {candidate ? (
                  <>
                    <Table
                      rows={[
                        [
                          "Elevation range",
                          `${fmt(candidate.elevation_min_m, 2)}–${fmt(candidate.elevation_max_m, 2)} m`,
                        ],
                        [
                          "Mean terrain slope",
                          `${fmt(candidate.slope_mean_deg, 2)}°`,
                        ],
                        [
                          "Longest routed path",
                          `${fmt(candidate.flow_path_m, 1)} m`,
                        ],
                        [
                          "Nested / overlapping basins",
                          candidate.nested_with.join(", ") || "None detected",
                        ],
                      ]}
                    />
                    <Flags flags={candidate.flags} />
                    {candidate.landcover.length ? (
                      <>
                        <table>
                          <thead>
                            <tr>
                              <th>Class</th>
                              <th>Area (km²)</th>
                              <th>Proportion</th>
                              <th>Scenario C (–)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {candidate.landcover.map((l, i) => (
                              <tr key={l.code}>
                                <td>
                                  {l.code} · {l.label}
                                </td>
                                <td>{fmt(l.area_km2, 5)}</td>
                                <td>
                                  {fmt(
                                    (l.area_km2 / candidate.area_km2) * 100,
                                    1,
                                  )}
                                  %
                                </td>
                                <td>
                                  <input
                                    aria-label={`${l.label} runoff coefficient`}
                                    type="number"
                                    min={0}
                                    max={1}
                                    step="any"
                                    value={l.coefficient ?? ""}
                                    onChange={(e) => {
                                      const value =
                                        e.target.value === ""
                                          ? null
                                          : Number(e.target.value);
                                      setSession({
                                        ...session,
                                        bundle: {
                                          ...b,
                                          candidates: b.candidates.map((c) =>
                                            c.id === candidate.id
                                              ? {
                                                  ...c,
                                                  landcover: c.landcover.map(
                                                    (x, j) =>
                                                      j === i
                                                        ? {
                                                            ...x,
                                                            coefficient: value,
                                                            coefficient_basis:
                                                              "user-entered scenario assumption",
                                                          }
                                                        : x,
                                                  ),
                                                }
                                              : c,
                                          ),
                                        },
                                      });
                                    }}
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <button
                          onClick={() => {
                            try {
                              if (
                                candidate.landcover.some(
                                  (l) => l.code === 0 || l.coefficient === null,
                                )
                              )
                                throw new Error(
                                  "Complete every class coefficient; unresolved land-cover cells require investigation",
                                );
                              const C = weighted(
                                candidate.landcover.map((l) => l.area_km2),
                                candidate.landcover.map((l) => l.coefficient!),
                              );
                              updateA("runoff_coefficient", C);
                              setMessage(
                                `Applied area-weighted scenario C = ${fmt(C, 6)}; class-to-coefficient choices are user assumptions`,
                              );
                            } catch (e) {
                              setError((e as Error).message);
                            }
                          }}
                        >
                          Apply weighted coefficient
                        </button>
                      </>
                    ) : (
                      <p>
                        Land cover is unavailable for this artificial grid. The
                        supplied weighted-C benchmark is 0.06 km² × 0.8 + 0.04
                        km² × 0.3, divided by 0.10 km² = 0.60. This benchmark is
                        separate from terrain.
                      </p>
                    )}
                  </>
                ) : (
                  <p>
                    Analytical verification record. Its input area is not a
                    delineated watershed.
                  </p>
                )}
              </Panel>
              <Panel title="Rainfall / IDF import">
                <label className="field">
                  Data interpretation
                  <select
                    value={rainMode}
                    onChange={(e) => {
                      setRainMode(e.target.value);
                      setSession((s) =>
                        s ? { ...s, rainfallRecords: [] } : s,
                      );
                    }}
                  >
                    <option value="historical">
                      Historical estimate / measured event
                    </option>
                    <option value="design">User-supplied design IDF row</option>
                  </select>
                </label>
                <label className="upload">
                  Import rainfall CSV
                  <input
                    aria-label="Import rainfall CSV"
                    type="file"
                    accept=".csv"
                    onChange={(e) => readFile(e, "rainfall")}
                  />
                  <small>
                    {rainMode === "historical"
                      ? "timestamp_utc,value,unit,interval_minutes,scale,source"
                      : "return_period_years,duration_minutes,time_of_concentration_minutes,intensity_mm_h,source"}
                  </small>
                </label>
                {rainRows.length > 0 && (
                  <table>
                    <thead>
                      <tr>
                        <th>Event / duration</th>
                        <th>Intensity</th>
                        <th>Evidence</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rainRows.map((r, i) => (
                        <tr key={i}>
                          <td>
                            {r.timestamp_utc ||
                              `${r.return_period_years} yr; ${r.duration_minutes} min`}
                          </td>
                          <td>{fmt(Number(r.intensity_mm_h))} mm/h</td>
                          <td>{r.source}</td>
                          <td>
                            <button
                              onClick={() => {
                                updateA(
                                  "rainfall_intensity_mm_h",
                                  Number(r.intensity_mm_h),
                                );
                                setSession((s) =>
                                  s
                                    ? {
                                        ...s,
                                        rainfallSource:
                                          rainMode === "historical"
                                            ? `Historical event ${r.timestamp_utc}; ${r.source}; not approved IDF`
                                            : `User-supplied design IDF: ${r.return_period_years} yr, duration=Tc=${r.duration_minutes} min; ${r.source}; approval not independently verified`,
                                      }
                                    : s,
                                );
                              }}
                            >
                              Use intensity
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
            </>
          )}
          {page === 3 && (
            <>
              <div className="two-columns">
                <Panel title="Section and flow assumptions">
                  <label className="field">
                    Free-surface section
                    <select
                      value={a.section_type}
                      onChange={(e) => updateA("section_type", e.target.value)}
                    >
                      <option value="rectangular">
                        Rectangular open channel
                      </option>
                      <option value="trapezoidal">
                        Trapezoidal open channel
                      </option>
                    </select>
                  </label>
                  <div className="form-grid">
                    <Field
                      label="Bottom width b (m)"
                      value={a.width_m}
                      onChange={(v) => updateA("width_m", v)}
                    />
                    <Field
                      label="Reference water depth y (m)"
                      value={a.depth_m}
                      onChange={(v) => updateA("depth_m", v)}
                    />
                    {a.section_type === "trapezoidal" && (
                      <Field
                        label="Side slope z (H:V)"
                        value={a.side_slope_h_v}
                        onChange={(v) => updateA("side_slope_h_v", v)}
                      />
                    )}
                    <Field
                      label="Manning roughness n (s/m⅓)"
                      value={a.manning_n}
                      onChange={(v) => updateA("manning_n", v)}
                    />
                    <Field
                      label="Energy slope Sf (m/m)"
                      value={a.energy_slope_m_m}
                      onChange={(v) => updateA("energy_slope_m_m", v)}
                    />
                    <Field
                      label="Allowable model depth (m)"
                      value={a.max_depth_m}
                      onChange={(v) => updateA("max_depth_m", v)}
                    />
                    <Field
                      label="Assumed width obstruction (m)"
                      value={a.obstruction_width_m}
                      onChange={(v) => updateA("obstruction_width_m", v)}
                      hint="Recomputes effective bottom width, A and P"
                    />
                  </div>
                  <p className="help">
                    Geometry, roughness, slope and obstruction are user scenario
                    assumptions. Width obstruction represents an idealised
                    prismatic narrowing; it is not a validated debris-blockage
                    model.
                  </p>
                  <div className="equation">Qref = (1/n) A R⅔ √Sf</div>
                  {calc.error && (
                    <p className="input-error" role="alert">
                      {calc.error}
                    </p>
                  )}
                </Panel>
                <Panel title="Cross-section geometry">
                  <SectionDiagram a={a} />
                  {result && (
                    <Table
                      rows={[
                        ["Flow area A", `${fmt(result.flow_area_m2, 6)} m²`],
                        [
                          "Wetted perimeter P",
                          `${fmt(result.wetted_perimeter_m, 6)} m`,
                        ],
                        ["Top width T", `${fmt(result.top_width_m, 6)} m`],
                        [
                          "Hydraulic radius A/P",
                          `${fmt(result.hydraulic_radius_m, 6)} m`,
                        ],
                      ]}
                    />
                  )}
                </Panel>
              </div>
              <div className="two-columns">
                <Panel title="Calculated reference and demand">
                  {result ? (
                    <>
                      <Table
                        rows={[
                          ["Demand Q", `${fmt(result.runoff_m3_s, 6)} m³/s`],
                          [
                            "Uniform-flow reference",
                            <strong data-testid="reference-value">
                              {fmt(result.reference_flow_m3_s, 6)} m³/s
                            </strong>,
                          ],
                          [
                            "Mean reference velocity",
                            `${fmt(result.reference_velocity_m_s, 6)} m/s`,
                          ],
                          ["Froude number", fmt(result.froude_reference, 6)],
                          [
                            "Demand / reference",
                            <strong data-testid="ratio-value">
                              {fmt(result.demand_reference_ratio, 6)}
                            </strong>,
                          ],
                          [
                            "Normal depth for demand",
                            result.normal_depth_m === null
                              ? "Outside supported depth range"
                              : `${fmt(result.normal_depth_m, 6)} m`,
                          ],
                          [
                            "Critical depth (rectangle only)",
                            result.critical_depth_m === null
                              ? "Not implemented for trapezoid"
                              : `${fmt(result.critical_depth_m, 6)} m`,
                          ],
                        ]}
                      />
                      <div className="notice">
                        {result.demand_reference_ratio === null
                          ? "Not assessed — zero uniform-flow reference."
                          : result.demand_reference_ratio > 1
                            ? "Demand exceeds the specified reference."
                            : "Within the specified screening reference only."}{" "}
                        Requires full hydraulic assessment.
                      </div>
                    </>
                  ) : (
                    <p>Correct the inputs to calculate.</p>
                  )}
                  <p className="help">
                    The ratio is not a safety factor. A value below 1 does not
                    prove adequacy; above 1 does not predict failure. Inlet
                    geometry, tailwater, invert/crest survey and vertical datum
                    are unverified.
                  </p>
                </Panel>
                <Panel title="Discharge–depth curve">
                  {result && (
                    <Chart
                      series={qCurve}
                      xLabel="Water depth (m)"
                      yLabel="Q (m³/s)"
                    />
                  )}
                  <button
                    disabled
                    title="Independent published headwater benchmarks have not passed"
                  >
                    Advanced HDS-5 — unavailable
                  </button>
                  <p className="help">
                    No inlet/outlet-control headwater, pressurised solution,
                    overtopping or culvert rating is released.
                  </p>
                </Panel>
              </div>
            </>
          )}
          {page === 4 && (
            <>
              <div className="two-columns">
                <Panel title="Sediment and hydraulic evidence">
                  <label className="field">
                    Material applicability
                    <select
                      value={sed.material_type}
                      onChange={(e) => updateS("material_type", e.target.value)}
                    >
                      <option value="unknown">
                        Unknown — field data required
                      </option>
                      <option value="cohesive">
                        Cohesive — not applicable
                      </option>
                      <option value="noncohesive">Noncohesive scenario</option>
                    </select>
                  </label>
                  <button
                    onClick={() => {
                      setSession({
                        ...session,
                        records: {
                          ...session.records,
                          [session.selected]: {
                            ...rec,
                            sediment: {
                              material_type: "noncohesive",
                              d50_mm: 20,
                              grain_density_kg_m3: 2650,
                              water_density_kg_m3: 1000,
                              radius_m: 0.5,
                              energy_slope_m_m: 0.002,
                              theta_critical: 0.045,
                              threshold_basis:
                                "SED-01 synthetic verification threshold only; not an approved site criterion",
                            },
                          },
                        },
                      });
                      setMessage(
                        "Loaded synthetic SED-01 scenario, separate from site measurements",
                      );
                    }}
                  >
                    Load synthetic SED-01 benchmark
                  </button>
                  <div className="form-grid">
                    <Field
                      label="Median grain size d50 (mm)"
                      value={sed.d50_mm}
                      onChange={(v) => updateS("d50_mm", v)}
                    />
                    <Field
                      label="Grain density (kg/m³)"
                      value={sed.grain_density_kg_m3}
                      onChange={(v) => updateS("grain_density_kg_m3", v)}
                    />
                    <Field
                      label="Water density (kg/m³)"
                      value={sed.water_density_kg_m3}
                      onChange={(v) => updateS("water_density_kg_m3", v)}
                    />
                    <Field
                      label="Scenario hydraulic radius R (m)"
                      value={sed.radius_m}
                      onChange={(v) => updateS("radius_m", v)}
                    />
                    <Field
                      label="Scenario energy slope (m/m)"
                      value={sed.energy_slope_m_m}
                      onChange={(v) => updateS("energy_slope_m_m", v)}
                    />
                    <Field
                      label="Critical Shields θc (–)"
                      value={sed.theta_critical}
                      onChange={(v) => updateS("theta_critical", v)}
                    />
                  </div>
                  <label className="field">
                    Threshold method / explicit assumption
                    <textarea
                      value={sed.threshold_basis}
                      onChange={(e) =>
                        updateS("threshold_basis", e.target.value)
                      }
                    />
                  </label>
                  <p className="help">
                    Independent downstream uniform-flow scenario. These inputs
                    are not inferred from the barrel velocity or a general soil
                    class.
                  </p>
                </Panel>
                <Panel title="Bed shear and Shields calculation">
                  <div className="equation">
                    τ = ρw g R Sf
                    <br />θ = τ / [(ρs − ρw) g d50]
                  </div>
                  {sedCalc.error ? (
                    <p className="input-error" role="alert">
                      {sedCalc.error}
                    </p>
                  ) : sr?.status === "not_applicable" ? (
                    <div className="notice">
                      Not assessed — field data required. Cohesive and unknown
                      materials are outside this model.
                    </div>
                  ) : (
                    sr && (
                      <>
                        <Table
                          rows={[
                            [
                              "d50 in SI",
                              `${fmt((sed.d50_mm || 0) / 1000, 6)} m`,
                            ],
                            [
                              "Average shear τ",
                              <strong data-testid="shear-value">
                                {fmt(sr.average_shear_pa, 6)} Pa
                              </strong>,
                            ],
                            [
                              "Critical shear τc",
                              `${fmt(sr.critical_shear_pa, 6)} Pa`,
                            ],
                            ["Shields parameter θ", fmt(sr.shields, 8)],
                            ["θ / θc", fmt(sr.threshold_ratio, 6)],
                          ]}
                        />
                        <Chart
                          series={[
                            {
                              name: "Grain-size sensitivity",
                              data: [5, 10, 20, 40, 80].map((d) => [
                                d,
                                sediment({ ...sed, d50_mm: d })
                                  .threshold_ratio!,
                              ]),
                            },
                          ]}
                          xLabel="Scenario d50 (mm)"
                          yLabel="θ / θc (–)"
                          height={230}
                        />
                        <Chart
                          series={[
                            {
                              name: "Slope sensitivity",
                              data: [0.001, 0.002, 0.004, 0.008].map((s) => [
                                s,
                                sediment({ ...sed, energy_slope_m_m: s })
                                  .threshold_ratio!,
                              ]),
                            },
                          ]}
                          xLabel="Energy slope (m/m)"
                          yLabel="θ / θc (–)"
                          height={230}
                        />
                      </>
                    )
                  )}
                  <p className="help">
                    Average shear may differ from grain skin friction. No scour
                    depth, erosion rate, riprap sizing or bank stability is
                    calculated. Further assessment: FHWA HEC-14 / HEC-20 /
                    HEC-18 as applicable.
                  </p>
                  <button onClick={() => setPage(5)}>
                    Open field investigation checklist
                  </button>
                </Panel>
              </div>
            </>
          )}
          {page === 5 && (
            <>
              <Panel
                title="Drainage investigation queue"
                aside={
                  <span className="tag">
                    {b.candidates.length} computed candidates
                  </span>
                }
              >
                <div className="register-tools">
                  <label>
                    Filter records
                    <input
                      aria-label="Filter investigation register"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="ID, station, flag or observation"
                    />
                  </label>
                  <label>
                    Sort
                    <select
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      <option value="station">Computed station</option>
                      <option value="ratio">Demand/reference ratio</option>
                    </select>
                  </label>
                  <button onClick={exportRegister}>Export register CSV</button>
                  <button onClick={exportGeoJSON}>Export basin GeoJSON</button>
                </div>
                <p className="help">
                  Compare ratios only when rainfall, runoff coefficients and
                  section assumptions are equivalent. Missing evidence and
                  incomplete upstream terrain are separate flags. This queue is
                  not an official hazard ranking.
                </p>
                <div className="table-scroll">
                  <table className="register">
                    <thead>
                      <tr>
                        <th>Candidate</th>
                        <th>Station (m)</th>
                        <th>Area (km²)</th>
                        <th>Demand/reference</th>
                        <th>Investigation flags</th>
                      </tr>
                    </thead>
                    <tbody>
                      {register.map((c) => (
                        <tr
                          key={c.id}
                          className={
                            session.selected === c.id ? "selected-row" : ""
                          }
                        >
                          <td>
                            <button onClick={() => select(c.id)}>{c.id}</button>
                          </td>
                          <td>{station(c.station_m)}</td>
                          <td>{fmt(c.area_km2, 4)}</td>
                          <td>{fmt(c.ratio, 4)}</td>
                          <td>
                            {c.flags
                              .map((f) => f.replaceAll("_", " "))
                              .join("; ")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!register.length && (
                    <p>
                      No matching candidates. Adjust the filter or recompute GIS
                      extraction.
                    </p>
                  )}
                </div>
              </Panel>
              <div className="two-columns">
                <Panel title={`Investigation notes · ${session.selected}`}>
                  <label className="field">
                    Field observations, source and survey date
                    <textarea
                      rows={7}
                      value={rec.observation}
                      onChange={(e) =>
                        setSession({
                          ...session,
                          records: {
                            ...session.records,
                            [session.selected]: {
                              ...rec,
                              observation: e.target.value,
                            },
                          },
                        })
                      }
                      placeholder="No site observations have been supplied."
                    />
                  </label>
                  <p className="help">
                    User notes are evidence only as supplied; they are not
                    independently verified.
                  </p>
                </Panel>
                <Panel title="Field information required">
                  <ul className="checklist">
                    <li>
                      Confirm actual structure location and alignment
                      stationing.
                    </li>
                    <li>
                      Survey invert, crest, cross-section and vertical datum.
                    </li>
                    <li>
                      Record inlet configuration, tailwater and downstream
                      controls.
                    </li>
                    <li>
                      Inspect debris, obstruction, roughness and maintenance
                      condition.
                    </li>
                    <li>
                      Obtain approved rainfall / IDF and justify runoff
                      methodology.
                    </li>
                    <li>
                      Measure grain-size distribution and assess cohesive
                      material.
                    </li>
                    <li>
                      Resolve DEM boundary, NoData and nested catchment flags.
                    </li>
                    <li>
                      Commission full hydraulic assessment before design
                      decisions.
                    </li>
                  </ul>
                </Panel>
              </div>
            </>
          )}
          {page === 6 && (
            <>
              <div className="actions report-actions">
                <button
                  onClick={() =>
                    download(
                      "hydrocorridor-report.html",
                      reportHTML(session),
                      "text/html",
                    )
                  }
                >
                  Download printable HTML / PDF
                </button>
                <button
                  onClick={() =>
                    download(
                      "hydrocorridor-report.json",
                      JSON.stringify(reportData(session), null, 2),
                    )
                  }
                >
                  Download report JSON
                </button>
                <button
                  onClick={() =>
                    download(
                      "screening-results.csv",
                      csvText(
                        Object.values(session.records).map((r) => {
                          try {
                            return {
                              ...r.analysis,
                              ...analysisResult(r.analysis),
                            };
                          } catch {
                            return {
                              ...r.analysis,
                              status: "invalid input — not assessed",
                            };
                          }
                        }),
                      ),
                      "text/csv",
                    )
                  }
                >
                  Download results CSV
                </button>
                <button onClick={() => window.print()}>
                  Print current sheet
                </button>
              </div>
              <Panel
                title="Engineering calculation sheet"
                aside={<span className="tag">{RELEASE}</span>}
              >
                <Table
                  rows={[
                    ["Study", session.projectName],
                    ["Source case / run ID", b.id],
                    ["Record", session.selected],
                    [
                      "Evidence",
                      candidate
                        ? "Terrain-derived area; remaining inputs are assumptions / user supplied"
                        : a.data_class,
                    ],
                    ["Station source", b.stationing],
                    ["Rainfall evidence", session.rainfallSource],
                    [
                      "Coordinate / vertical datum",
                      `${b.crs}; ${b.vertical_datum}`,
                    ],
                  ]}
                />
                <div className="notice">{limitations}</div>
                <h3>Inputs and units</h3>
                <Table
                  rows={Object.entries(a).map(([k, v]) => [k, String(v)])}
                />
                <h3>Intermediate computations</h3>
                {result ? (
                  <Table
                    rows={Object.entries(result).map(([k, v]) => [
                      k,
                      v === null
                        ? "Outside model range / not assessed"
                        : fmt(v, 8),
                    ])}
                  />
                ) : (
                  <p role="alert">{calc.error}</p>
                )}
                <h3>Equations</h3>
                <div className="equation">
                  Q = 0.278 C i A; R = A/P
                  <br />
                  Qref = (1/n) A R⅔ √Sf; V = Qref/A
                  <br />
                  Fr = V/√(g A/T); τ = ρw g R Sf
                  <br />θ = τ / [(ρs − ρw) g d50]; g = 9.81 m/s²
                </div>
                <h3>Method references</h3>
                <p>
                  FHWA HEC-22, fourth edition (2024): §4.2.2, equations 4.1–4.2;
                  §6.1.4, equation 6.5; §6.2.2, equations 6.7–6.9. USACE HEC-RAS
                  6.1 sediment reference: Noncohesive Sediments, equation (1).
                  Detailed source editions and verification are in the
                  repository.
                </p>
                <p>
                  Numerical fixture agreement verifies implementation for tested
                  cases. It does not validate field accuracy. Advanced HDS-5
                  headwater analysis: NOT VALIDATED / UNAVAILABLE.
                </p>
                <p>
                  HTML/JSON exports contain all records, source register,
                  processing log, assumptions and methods. Open the downloaded
                  HTML and choose Print / Save as PDF for a complete report.
                </p>
              </Panel>
            </>
          )}
          <footer className="app-footer">
            <span>
              Preliminary engineering screening · SI units · source-traceable
              calculations
            </span>
            <span>Independent prototype · no design certification</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
