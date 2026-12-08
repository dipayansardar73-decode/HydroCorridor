import { it, expect } from "vitest";
import fs from "node:fs";
import {
  validateBundle,
  makeSession,
  validateSession,
  analysisResult,
  reportData,
  reportHTML,
  csvText,
  parseScreening,
} from "../web/src/io";
const b = JSON.parse(
  fs.readFileSync(
    new URL("../web/public/cases/training.json", import.meta.url),
    "utf8",
  ),
);
it("portable consistency, cycles and degrees rejected", () => {
  expect(validateBundle(b)).toBe(b);
  const wrong = structuredClone(b);
  wrong.grid.accumulation[0][0] = 999;
  expect(() => validateBundle(wrong)).toThrow("accumulation");
  expect(() => validateBundle({ ...b, crs: "EPSG:4326" })).toThrow();
  const wrongArea = structuredClone(b);
  wrongArea.candidates[0].area_km2 = 999;
  expect(() => validateBundle(wrongArea)).toThrow("area");
});
it("session and report use identical computations", () => {
  const s = makeSession(b);
  expect(validateSession(s)).toBe(s);
  const r = reportData(s).records.find((r) => r.analysis.case_id === "SYN-01")!;
  expect("result" in r && r.result?.runoff_m3_s).toBeCloseTo(0.556, 12);
  s.projectName = "<script>alert(1)</script>";
  expect(reportHTML(s)).not.toContain("<script>");
  expect(csvText([{ note: "=cmd()" }])).toContain("'=cmd()");
  expect(() => parseScreening("case_id,catchment_km2\nx,0.1")).toThrow();
});
it("low/high scenario inputs are validated, narrowing recomputes geometry", () => {
  const a = makeSession(b).records["SYN-01"].analysis;
  expect(() => analysisResult({ ...a, low_intensity: NaN })).toThrow();
  expect(() => analysisResult({ ...a, obstruction_width_m: 2 })).toThrow();
  expect(analysisResult({ ...a, obstruction_width_m: 1 }).flow_area_m2).toBe(1);
});
