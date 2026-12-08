import type { CaseBundle, Candidate, XY } from "./types";
export function length(route: XY[]) {
  return route
    .slice(1)
    .reduce(
      (s, p, i) => s + Math.hypot(p[0] - route[i][0], p[1] - route[i][1]),
      0,
    );
}
export function intersection(a: XY, b: XY, c: XY, d: XY): XY | null {
  const rx = b[0] - a[0],
    ry = b[1] - a[1],
    sx = d[0] - c[0],
    sy = d[1] - c[1],
    den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-10) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den,
    u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1
    ? [a[0] + t * rx, a[1] + t * ry]
    : null;
}
export function stationOnRoute(p: XY, route: XY[]) {
  let best = Infinity,
    station = 0,
    offset = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1],
      b = route[i],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy),
      t = Math.max(
        0,
        Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (l * l)),
      ),
      dist = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    if (dist < best) {
      best = dist;
      station = offset + t * l;
    }
    offset += l;
  }
  return station;
}
export function validateRoute(route: XY[]) {
  if (
    route.length < 2 ||
    route.length > 20000 ||
    route.some((p) => p.length !== 2 || p.some((v) => !Number.isFinite(v)))
  )
    throw new Error("Route requires 2–20000 finite coordinate pairs");
  for (let i = 1; i < route.length; i++) {
    if (
      Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]) <
      1e-8
    )
      throw new Error("Repeated route vertex");
    for (let j = i + 2; j < route.length; j++)
      if (intersection(route[i - 1], route[i], route[j - 1], route[j]))
        throw new Error("Self-intersecting route is unsupported");
  }
}
export function catchmentCells(receiver: number[], outlet: number) {
  const up: number[][] = Array.from({ length: receiver.length }, () => []);
  receiver.forEach((j, i) => {
    if (j >= 0) up[j].push(i);
  });
  const todo = [outlet],
    found = new Set<number>(todo);
  for (let k = 0; k < todo.length; k++)
    for (const i of up[todo[k]]) {
      if (found.has(i)) throw new Error("Routing cycle in imported grid");
      found.add(i);
      todo.push(i);
    }
  return [...found].sort((a, b) => a - b);
}
export function rebuild(
  b: CaseBundle,
  threshold: number,
  route = b.alignment,
  manual?: XY,
): CaseBundle {
  if (!Number.isFinite(threshold) || threshold <= 0)
    throw new Error("Threshold must be positive m²");
  validateRoute(route);
  const g = b.grid,
    rec = g.receiver.flat(),
    acc = g.accumulation.flat(),
    elev = g.elevation.flat(),
    slope = g.slope.flat();
  const xy = (i: number): XY => [
    g.x0 + ((i % g.cols) + 0.5) * g.dx,
    g.y0 - (Math.floor(i / g.cols) + 0.5) * g.dy,
  ];
  const streams: CaseBundle["streams"] = [],
    raw: { original: XY; id: string; station: number }[] = [];
  const streamCells: number[] = [];
  rec.forEach((j, i) => {
    if (acc[i] * g.dx * g.dy >= threshold) {
      streamCells.push(i);
      if (j >= 0) {
        const a = xy(i),
          bb = xy(j);
        streams.push({
          id: `S-${i}`,
          cell: i,
          coordinates: [a, bb],
          area_m2: acc[i] * g.dx * g.dy,
        });
        for (let k = 1; k < route.length; k++) {
          const p = intersection(a, bb, route[k - 1], route[k]);
          if (p)
            raw.push({
              original: p,
              id: `X-${i}`,
              station: stationOnRoute(p, route),
            });
        }
      }
    }
  });
  const tol = 1.5 * Math.hypot(g.dx, g.dy),
    groups: (typeof raw)[] = [];
  raw.sort((a, b) => a.station - b.station || a.id.localeCompare(b.id));
  for (const p of raw) {
    const group = groups.find(
      (g) =>
        Math.hypot(
          g[0].original[0] - p.original[0],
          g[0].original[1] - p.original[1],
        ) <= tol,
    );
    if (group) group.push(p);
    else groups.push([p]);
  }
  if (manual)
    groups.push([
      {
        original: manual,
        id: "MANUAL",
        station: stationOnRoute(manual, route),
      },
    ]);
  const candidates: Candidate[] = [],
    used = new Set<number>();
  for (const group of groups) {
    let best = Infinity,
      outlet = -1;
    for (const i of streamCells) {
      const p = xy(i),
        d = Math.hypot(
          p[0] - group[0].original[0],
          p[1] - group[0].original[1],
        );
      if (d < best) {
        best = d;
        outlet = i;
      }
    }
    if (outlet < 0 || best > tol) {
      if (group[0].id === "MANUAL")
        throw new Error(
          `No stream cell within ${tol.toFixed(1)} m of requested outlet`,
        );
      continue;
    }
    if (used.has(outlet)) continue;
    used.add(outlet);
    const cells = catchmentCells(rec, outlet),
      set = new Set(cells),
      flags: string[] = [];
    if (
      cells.some((i) => {
        const r = Math.floor(i / g.cols),
          c = i % g.cols;
        return r === 0 || r === g.rows - 1 || c === 0 || c === g.cols - 1;
      })
    )
      flags.push("incomplete_upstream_boundary");
    if (
      cells.some((i) => {
        const r = Math.floor(i / g.cols),
          c = i % g.cols;
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr,
              cc = c + dc;
            if (
              rr >= 0 &&
              rr < g.rows &&
              cc >= 0 &&
              cc < g.cols &&
              g.elevation[rr][cc] === null
            )
              return true;
          }
        return false;
      })
    )
      flags.push("incomplete_upstream_nodata");
    const maskBasin: GeoJSON.MultiPolygon = {
      type: "MultiPolygon",
      coordinates: [],
    };
    // Polygonise four-connected raster components; directed boundary edges keep the basin to the right.
    const edges = new Map<string, { end: string; start: XY; finish: XY }[]>();
    function edge(a: XY, bb: XY) {
      const k = a.join(",");
      const list = edges.get(k) || [];
      list.push({ end: bb.join(","), start: a, finish: bb });
      edges.set(k, list);
    }
    for (const i of cells) {
      const r = Math.floor(i / g.cols),
        c = i % g.cols;
      if (r === 0 || !set.has(i - g.cols)) edge([c, r], [c + 1, r]);
      if (c === g.cols - 1 || !set.has(i + 1)) edge([c + 1, r], [c + 1, r + 1]);
      if (r === g.rows - 1 || !set.has(i + g.cols))
        edge([c + 1, r + 1], [c, r + 1]);
      if (c === 0 || !set.has(i - 1)) edge([c, r + 1], [c, r]);
    }
    const rings: XY[][] = [];
    while (edges.size) {
      const start = edges.keys().next().value!;
      let cur = start,
        previous: XY | null = null;
      const ring: XY[] = [];
      let count = 0;
      do {
        const choices = edges.get(cur);
        if (!choices?.length) throw new Error("Invalid basin boundary");
        let index = 0;
        if (previous && choices.length > 1) {
          const [cx, cy] = cur.split(",").map(Number),
            vx = cx - previous[0],
            vy = cy - previous[1];
          let bestTurn = -Infinity;
          choices.forEach((e, j) => {
            const wx = e.finish[0] - cx,
              wy = e.finish[1] - cy,
              turn = Math.atan2(vx * wy - vy * wx, vx * wx + vy * wy);
            if (turn > bestTurn) {
              bestTurn = turn;
              index = j;
            }
          });
        }
        const e = choices.splice(index, 1)[0];
        if (!choices.length) edges.delete(cur);
        ring.push(e.start);
        previous = e.start;
        cur = e.end;
        if (++count > cells.length * 8)
          throw new Error("Boundary tracing limit");
      } while (cur !== start);
      ring.push(ring[0]);
      rings.push(ring.map(([c, r]) => [g.x0 + c * g.dx, g.y0 - r * g.dy]));
    }
    const signed = (r: XY[]) =>
      r.slice(1).reduce((s, p, i) => s + r[i][0] * p[1] - p[0] * r[i][1], 0) /
      2;
    const inside = (p: XY, r: XY[]) => {
      let yes = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const a = r[i],
          bb = r[j];
        if (
          a[1] > p[1] !== bb[1] > p[1] &&
          p[0] < ((bb[0] - a[0]) * (p[1] - a[1])) / (bb[1] - a[1]) + a[0]
        )
          yes = !yes;
      }
      return yes;
    };
    for (const r of rings.filter((r) => signed(r) < 0))
      maskBasin.coordinates.push([r]);
    for (const hole of rings.filter((r) => signed(r) > 0)) {
      const outer = maskBasin.coordinates.find((p) =>
        inside(hole[0], p[0] as XY[]),
      );
      if (outer) outer.push(hole);
    }
    let min = Infinity,
      max = -Infinity,
      sum = 0,
      path = 0;
    const dist = new Map<number, number>([[outlet, 0]]);
    for (const i of cells) {
      min = Math.min(min, elev[i]!);
      max = Math.max(max, elev[i]!);
      sum += slope[i] || 0;
      const chain: number[] = [];
      let cur = i;
      while (!dist.has(cur) && set.has(cur)) {
        chain.push(cur);
        cur = rec[cur];
      }
      let d = dist.get(cur) || 0;
      for (const a of chain.reverse()) {
        const p = xy(a),
          q = xy(rec[a]);
        d += Math.hypot(p[0] - q[0], p[1] - q[1]);
        dist.set(a, d);
        path = Math.max(path, d);
      }
    }
    const lc = new Map<number, number>();
    if (g.landcover)
      for (const i of cells) {
        const code = g.landcover[Math.floor(i / g.cols)][i % g.cols];
        lc.set(code, (lc.get(code) || 0) + 1);
      }
    else flags.push("landcover_unavailable");
    if (lc.has(0)) flags.push("landcover_partial_coverage");
    const labels: Record<number, string> = {
      0: "Unavailable",
      10: "Tree cover",
      20: "Shrubland",
      30: "Grassland",
      40: "Cropland",
      50: "Built-up",
      60: "Bare / sparse",
      80: "Water",
      90: "Wetland",
    };
    candidates.push({
      id: `C-${String(outlet).padStart(6, "0")}`,
      station_m: group[0].station,
      original_xy: group[0].original,
      outlet_xy: xy(outlet),
      outlet_cell: outlet,
      snap_distance_m: best,
      snap_source: "nearest threshold stream cell",
      source_ids: group.map((x) => x.id),
      cells,
      area_km2: (cells.length * g.dx * g.dy) / 1e6,
      basin: maskBasin,
      flags,
      nested_with: [],
      landcover: [...lc].map(([code, n]) => ({
        code,
        label: labels[code] || `Class ${code}`,
        area_km2: (n * g.dx * g.dy) / 1e6,
        coefficient: null,
        coefficient_basis: "user assumption required",
      })),
      elevation_min_m: min,
      elevation_max_m: max,
      slope_mean_deg: sum / cells.length,
      flow_path_m: path,
    });
  }
  for (const a of candidates) {
    const cells = new Set(a.cells);
    a.nested_with = candidates
      .filter((bb) => bb.id !== a.id && bb.cells.some((i) => cells.has(i)))
      .map((bb) => bb.id);
    if (a.nested_with.length)
      a.flags.push("overlapping_or_nested_basins_do_not_sum");
  }
  const fingerprint = JSON.stringify([b.id, threshold, route, manual || null]);
  let hash = 2166136261;
  for (let i = 0; i < fingerprint.length; i++)
    hash = Math.imul(hash ^ fingerprint.charCodeAt(i), 16777619);
  return {
    ...b,
    run_id: `HCW-${(hash >>> 0).toString(16)}`,
    created_at: new Date().toISOString(),
    alignment: route,
    route_length_m: length(route),
    candidates,
    streams,
    threshold_m2: threshold,
    log: [
      ...b.log,
      `Browser worker: threshold ${threshold} m²; ${candidates.length} recomputed crossings; inclusive upstream cell tracing; original routing grid unchanged`,
    ],
    id: b.id,
  };
}
