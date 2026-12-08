import { describe, it, expect } from "vitest";
import fs from "node:fs";
import Papa from "papaparse";
import {
  screening,
  sediment,
  weighted,
  rational,
  conveyance,
  normalDepth,
  criticalDepth,
  rainfallRate,
} from "../web/src/engine";
const root = new URL("../", import.meta.url);
const fixtures = JSON.parse(
  fs.readFileSync(new URL("data/validation_cases.json", root), "utf8"),
).tests;
function csv(name: string) {
  return Papa.parse(fs.readFileSync(new URL("data/" + name, root), "utf8"), {
    header: true,
    dynamicTyping: true,
    skipEmptyLines: true,
  }).data as any[];
}
const cases = csv("screening_cases.csv"),
  sed = csv("sediment_cases.csv");
describe("Supplied independent golden fixtures", () => {
  for (const f of fixtures.filter((f: any) => /^(SYN-|SED-)/.test(f.id)))
    it(f.id, () => {
      const actual: any = f.id.startsWith("SYN")
        ? screening(cases.find((c) => c.case_id === f.id))
        : sediment(sed.find((c) => c.case_id === f.id));
      if (f.expected_status) {
        expect(actual.status).toBe(f.expected_status);
        expect(actual.shields).toBeNull();
      }
      for (const [k, v] of Object.entries(f.expected || {}))
        expect(actual[k]).toBeCloseTo(v as number, 9);
    });
});
it("weighted C and Rational Method", () => {
  expect(weighted([0.06, 0.04], [0.8, 0.3])).toBeCloseTo(0.6, 12);
  expect(rational(0.6, 50, 0.1)).toBeCloseTo(0.834, 12);
});
for (const v of [NaN, Infinity, -1, null, undefined, "1", true])
  it(`reject invalid ${String(v)}`, () => {
    expect(() => rational(v as any, 40, 0.1)).toThrow();
  });
it("ranges and units", () => {
  expect(() => rational(1.2, 40, 0.1)).toThrow();
  expect(() => rational(0.5, -1, 0.1)).toThrow();
  expect(() => rational(0.5, 40, 0)).toThrow();
  expect(() => rational(0.5, 40, 0.1, "m2")).toThrow();
  expect(() => weighted([], [])).toThrow();
  expect(() => weighted([0], [0.5])).toThrow();
  expect(() => conveyance("rectangular", 2, 1, 0, 0, 0.005)).toThrow();
  expect(() => conveyance("rectangular", 2, 1, 0, 0.015, 0)).toThrow();
});
for (const shape of ["rectangular", "trapezoidal"] as const)
  it(`${shape} normal depth inverse and unsupported demand`, () => {
    const q = conveyance(shape, 2, 0.6, 1.5, 0.02, 0.003).reference_flow_m3_s;
    expect(normalDepth(q, shape, 2, 1.5, 0.02, 0.003, 2)).toBeCloseTo(0.6, 10);
    expect(normalDepth(1e6, shape, 2, 1.5, 0.02, 0.003, 2)).toBeNull();
    expect(normalDepth(0, shape, 2, 1.5, 0.02, 0.003, 2)).toBe(0);
  });
it("critical Fr=1, no-flow", () => {
  const y = criticalDepth(4, 2);
  expect(4 / (2 * y) / Math.sqrt(9.81 * y)).toBeCloseTo(1, 12);
  expect(
    conveyance("rectangular", 2, 0, 0, 0.015, 0.005).froude_reference,
  ).toBe(0);
});
for (const changes of [
  { d50_mm: 0 },
  { grain_density_kg_m3: 900 },
  { theta_critical: null },
  { threshold_basis: "" },
  { radius_m: 0 },
])
  it(`invalid sediment ${JSON.stringify(changes)}`, () =>
    expect(() => sediment({ ...sed[0], ...changes })).toThrow());
it("rainfall dimensional conversion", () => {
  expect(rainfallRate(100, "mm", 30, 0.1)).toBe(20);
  expect(() => rainfallRate(100, "mm", 0)).toThrow();
  expect(() => rainfallRate(10, "in/h")).toThrow();
});
