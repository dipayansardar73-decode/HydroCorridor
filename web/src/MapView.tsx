import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { CaseBundle, XY } from "./types";
import { fmt, station } from "./io";
export function rasterImage(b: CaseBundle, mode: string) {
  const g = b.grid,
    canvas = document.createElement("canvas");
  canvas.width = g.cols;
  canvas.height = g.rows;
  const ctx = canvas.getContext("2d")!,
    img = ctx.createImageData(g.cols, g.rows),
    a =
      mode === "slope"
        ? g.slope
        : mode === "hillshade"
          ? g.hillshade
          : mode === "correction"
            ? g.correction
            : mode === "landcover"
              ? g.landcover || g.elevation
              : g.elevation;
  let min = Infinity,
    max = -Infinity;
  for (const row of a)
    for (const v of row)
      if (v !== null) {
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
  const lc: Record<number, number[]> = {
    0: [230, 230, 230],
    10: [102, 130, 92],
    20: [170, 177, 122],
    30: [189, 196, 147],
    40: [215, 203, 151],
    50: [162, 153, 146],
    60: [208, 203, 188],
    80: [134, 169, 180],
    90: [155, 183, 161],
  };
  for (let r = 0; r < g.rows; r++)
    for (let c = 0; c < g.cols; c++) {
      const v = a[r][c],
        i = (r * g.cols + c) * 4,
        t = v === null ? 0 : (v - min) / (max - min || 1),
        shade = g.hillshade[r][c] ?? 0.6;
      let colour: number[];
      if (mode === "landcover" && g.landcover)
        colour = lc[v!] || [200, 200, 200];
      else if (mode === "hillshade") colour = Array(3).fill(70 + 180 * t);
      else if (mode === "slope")
        colour = [236 - 118 * t, 235 - 138 * t, 222 - 138 * t];
      else if (mode === "correction")
        colour = [238, 238 - 135 * t, 230 - 145 * t];
      else
        colour = [
          (198 - 36 * t) * (0.6 + 0.55 * shade),
          (205 - 45 * t) * (0.6 + 0.55 * shade),
          (177 - 43 * t) * (0.6 + 0.55 * shade),
        ];
      img.data.set(
        [
          ...colour.map((x) => Math.max(0, Math.min(255, Math.round(x)))),
          v === null ? 0 : 255,
        ],
        i,
      );
    }
  ctx.putImageData(img, 0, 0);
  return { url: canvas.toDataURL("image/png"), min, max };
}
export default function MapView({
  bundle: b,
  selected,
  onSelect,
  onPick,
  full = false,
}: {
  bundle: CaseBundle;
  selected: string;
  onSelect: (id: string) => void;
  onPick?: (p: XY) => void;
  full?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    group = useRef<L.LayerGroup | null>(null);
  const [mode, setMode] = useState("elevation"),
    [streams, setStreams] = useState(true),
    [basins, setBasins] = useState(true),
    [showRoute, setShowRoute] = useState(true),
    [showOriginal, setShowOriginal] = useState(true);
  const image = useMemo(() => rasterImage(b, mode), [b.grid, mode]);
  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, {
      crs: L.CRS.Simple,
      minZoom: -8,
      maxZoom: 4,
      zoomSnap: 0.25,
      preferCanvas: true,
    });
    map.current = m;
    L.control.scale({ imperial: false, maxWidth: 160 }).addTo(m);
    group.current = L.layerGroup().addTo(m);
    m.attributionControl.setPrefix(false);
    m.attributionControl.addAttribution(
      "HydroCorridor · projected engineering grid · offline",
    );
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(el.current);
    return () => {
      resize.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const g = b.grid;
    m.fitBounds(
      [
        [g.y0 - g.rows * g.dy, g.x0],
        [g.y0, g.x0 + g.cols * g.dx],
      ],
      { padding: [24, 24] },
    );
  }, [b.id]);
  useEffect(() => {
    const m = map.current,
      layer = group.current;
    if (!m || !layer) return;
    layer.clearLayers();
    const g = b.grid;
    const ll = ([x, y]: number[]): L.LatLngExpression => [y, x];
    L.imageOverlay(
      image.url,
      [
        [g.y0 - g.rows * g.dy, g.x0],
        [g.y0, g.x0 + g.cols * g.dx],
      ],
      { interactive: false },
    ).addTo(layer);
    L.rectangle(
      [
        [g.y0 - g.rows * g.dy, g.x0],
        [g.y0, g.x0 + g.cols * g.dx],
      ],
      { color: "#667260", weight: 1, fill: false, dashArray: "5 4" },
    ).addTo(layer);
    if (basins)
      for (const c of b.candidates) {
        if (c.id !== selected) continue;
        L.geoJSON(c.basin, {
          coordsToLatLng: (coords) => L.latLng(coords[1], coords[0]),
          style: {
            color: "#665d2f",
            weight: 2,
            fillColor: "#ddd38f",
            fillOpacity: 0.38,
          },
        }).addTo(layer);
      }
    if (streams)
      L.polyline(
        b.streams.map((s) => s.coordinates.map(ll)),
        { color: "#4d7382", weight: 1.5, opacity: 0.7 },
      ).addTo(layer);
    if (showRoute)
      L.polyline(b.alignment.map(ll), { color: "#333b32", weight: 4 }).addTo(
        layer,
      );
    b.candidates.forEach((c, i) => {
      const active = c.id === selected;
      const marker = L.circleMarker(ll(c.outlet_xy), {
        radius: active ? 8 : 5,
        color: active ? "#262c22" : "#f9faf7",
        weight: 2,
        fillColor: active ? "#b27e2d" : "#465741",
        fillOpacity: 1,
      }).addTo(layer);
      marker.bindTooltip(
        `${c.id} · ${station(c.station_m)} m · ${fmt(c.area_km2, 4)} km²`,
      );
      marker.on("click", () => onSelect(c.id));
      if (active && showOriginal) {
        L.circleMarker(ll(c.original_xy), {
          radius: 4,
          color: "#934b39",
          weight: 2,
          fillOpacity: 0,
        })
          .bindTooltip("Original intersection")
          .addTo(layer);
        L.polyline([ll(c.original_xy), ll(c.outlet_xy)], {
          color: "#934b39",
          weight: 1,
          dashArray: "4 3",
        }).addTo(layer);
      }
    });
  }, [b, selected, image, streams, basins, showRoute, showOriginal, onSelect]);
  useEffect(() => {
    const m = map.current;
    if (!m || !onPick) return;
    const handler = (e: L.LeafletMouseEvent) =>
      onPick([e.latlng.lng, e.latlng.lat]);
    m.on("click", handler);
    return () => {
      m.off("click", handler);
    };
  }, [onPick]);
  return (
    <div className={`map-panel ${full ? "large" : ""}`}>
      <div className="map-toolbar">
        <label>
          Raster{" "}
          <select
            aria-label="Raster layer"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="elevation">Elevation + relief</option>
            <option value="hillshade">Hillshade</option>
            <option value="slope">Slope</option>
            <option value="correction">Elevation correction</option>
            {b.grid.landcover && <option value="landcover">Land cover</option>}
          </select>
        </label>
        <button
          onClick={() => {
            const g = b.grid;
            map.current?.fitBounds([
              [g.y0 - g.rows * g.dy, g.x0],
              [g.y0, g.x0 + g.cols * g.dx],
            ]);
          }}
        >
          Fit extent
        </button>
        <button
          disabled={!b.candidates.some((c) => c.id === selected)}
          onClick={() => {
            const c = b.candidates.find((c) => c.id === selected);
            if (!c) return;
            let r0 = Infinity,
              r1 = -Infinity,
              c0 = Infinity,
              c1 = -Infinity;
            for (const i of c.cells) {
              const r = Math.floor(i / b.grid.cols),
                cc = i % b.grid.cols;
              r0 = Math.min(r0, r);
              r1 = Math.max(r1, r);
              c0 = Math.min(c0, cc);
              c1 = Math.max(c1, cc);
            }
            const g = b.grid;
            map.current?.fitBounds(
              [
                [g.y0 - (r1 + 1) * g.dy, g.x0 + c0 * g.dx],
                [g.y0 - r0 * g.dy, g.x0 + (c1 + 1) * g.dx],
              ],
              { padding: [35, 35] },
            );
          }}
        >
          Fit selected basin
        </button>
        <span className="north">N ↑</span>
      </div>
      <div
        ref={el}
        className="map-canvas"
        role="region"
        aria-label="Interactive projected terrain and drainage map"
      />
      <div className="map-layers">
        <label>
          <input
            type="checkbox"
            checked={streams}
            onChange={(e) => setStreams(e.target.checked)}
          />
          Drainage
        </label>
        <label>
          <input
            type="checkbox"
            checked={basins}
            onChange={(e) => setBasins(e.target.checked)}
          />
          Selected basin
        </label>
        <label>
          <input
            type="checkbox"
            checked={showRoute}
            onChange={(e) => setShowRoute(e.target.checked)}
          />
          Alignment
        </label>
        <label>
          <input
            type="checkbox"
            checked={showOriginal}
            onChange={(e) => setShowOriginal(e.target.checked)}
          />
          Snap record
        </label>
      </div>
      <div className="map-legend">
        <span className="ramp" />
        {mode === "landcover"
          ? "ESA class codes"
          : `${fmt(image.min, 1)} – ${fmt(image.max, 1)} ${mode === "slope" ? "°" : mode === "hillshade" ? "relative light" : "m"}`}
        <span>
          Cell: {b.grid.dx} × {b.grid.dy} m
        </span>
        <span>
          {b.crs === "LOCAL_METRE"
            ? "Local synthetic grid · no basemap"
            : b.crs}
        </span>
      </div>
      <details className="map-attribution">
        <summary>Sources and licenses</summary>
        {b.sources.map((s) => (
          <p key={s.id}>
            {s.id}: {s.license}
          </p>
        ))}
      </details>
    </div>
  );
}
