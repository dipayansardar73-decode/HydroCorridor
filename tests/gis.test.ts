import { it, expect } from "vitest";
import {
  catchmentCells,
  rebuild,
  stationOnRoute,
  length,
  intersection,
  validateRoute,
} from "../web/src/gis";
import fs from "node:fs";
const b = JSON.parse(
  fs.readFileSync(
    new URL("../web/public/cases/training.json", import.meta.url),
    "utf8",
  ),
);
it("all nine cells inclusive", () => {
  expect(catchmentCells([4, 5, 5, 7, 8, 8, 7, 8, -1], 8).length).toBe(9);
});
it("route reversal and intersections", () => {
  const a: any = [
    [0, 0],
    [100, 0],
    [100, 100],
  ];
  expect(
    stationOnRoute([100, 50], a) + stationOnRoute([100, 50], [...a].reverse()),
  ).toBe(200);
  expect(length(a)).toBe(200);
  expect(intersection([0, 0], [10, 10], [0, 10], [10, 0])).toEqual([5, 5]);
  expect(() =>
    validateRoute([
      [0, 0],
      [0, 0],
    ]),
  ).toThrow();
});
it("worker terrain areas match Python outputs at same threshold", () => {
  const out = rebuild(b, b.threshold_m2);
  expect(out.candidates.length).toBe(b.candidates.length);
  for (const c of out.candidates) {
    const prior = b.candidates.find((x: any) => x.id === c.id);
    expect(prior).toBeDefined();
    expect(c.area_km2).toBeCloseTo(prior.area_km2, 12);
    expect(c.cells).toEqual(prior.cells);
    expect(c.snap_distance_m).toBeCloseTo(prior.snap_distance_m, 8);
  }
});
it("manual snap and empty candidates", () => {
  const none = rebuild(b, 1e12);
  expect(none.candidates.length).toBe(0);
  expect(() => rebuild(b, b.threshold_m2, b.alignment, [1e9, 1e9])).toThrow();
  expect(() => rebuild(b, 0)).toThrow();
});
it("public case matches Python delineation and polygon area", () => {
  const real = JSON.parse(
    fs.readFileSync(
      new URL("../web/public/cases/badami.json", import.meta.url),
      "utf8",
    ),
  );
  const out = rebuild(real, real.threshold_m2);
  expect(out.candidates.length).toBe(real.candidates.length);
  for (const c of out.candidates) {
    const expected = real.candidates.find((x: any) => x.id === c.id);
    expect(c.cells).toEqual(expected.cells);
    let area = 0;
    for (const polygon of (c.basin as any).coordinates)
      for (const ring of polygon) {
        let sum = 0;
        for (let i = 1; i < ring.length; i++)
          sum += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
        area -= sum / 2;
      }
    expect(area).toBeCloseTo(c.area_km2 * 1e6, 3);
  }
});
