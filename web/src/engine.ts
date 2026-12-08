export const RELEASE = "HC-1.0.0";
export const G = 9.81;
export function num(v: unknown, name: string, min = 0, strict = false): number {
  if (
    typeof v !== "number" ||
    !Number.isFinite(v) ||
    v < min ||
    (strict && v === min)
  )
    throw new Error(
      `${name} must be a finite number ${strict ? ">" : ">="} ${min}`,
    );
  return v;
}
export function rational(
  C: number,
  i: number,
  a: number,
  areaUnit = "km2",
  rainUnit = "mm/h",
) {
  if (areaUnit !== "km2" || rainUnit !== "mm/h")
    throw new Error("Rational Method requires km2 and mm/h");
  num(C, "C");
  if (C > 1) throw new Error("C must be ≤ 1");
  return 0.278 * C * num(i, "Rainfall") * num(a, "Area", 0, true);
}
export function weighted(areas: number[], coeff: number[]) {
  if (!areas.length || areas.length !== coeff.length)
    throw new Error("Matching nonempty areas and coefficients required");
  const total = areas.reduce((s, a) => s + num(a, "Class area"), 0);
  num(total, "Total area", 0, true);
  return (
    areas.reduce((s, a, j) => {
      num(coeff[j], "Class C");
      if (coeff[j] > 1) throw new Error("Class C must be ≤ 1");
      return s + a * coeff[j];
    }, 0) / total
  );
}
export type Shape = "rectangular" | "trapezoidal";
export function geometry(shape: Shape, b: number, y: number, z = 0) {
  num(b, "Bottom width", 0, true);
  num(y, "Depth");
  num(z, "Side slope");
  if (!["rectangular", "trapezoidal"].includes(shape))
    throw new Error("Unsupported section shape");
  z = shape === "rectangular" ? 0 : z;
  const A = y * (b + z * y),
    P = b + 2 * y * Math.sqrt(1 + z * z),
    T = b + 2 * z * y;
  return {
    flow_area_m2: A,
    wetted_perimeter_m: P,
    top_width_m: T,
    hydraulic_radius_m: A / P,
  };
}
export function conveyance(
  shape: Shape,
  b: number,
  y: number,
  z: number,
  n: number,
  slope: number,
) {
  num(n, "Manning n", 0, true);
  num(slope, "Energy slope", 0, true);
  const v = geometry(shape, b, y, z),
    A = v.flow_area_m2;
  const Q = (A * Math.pow(v.hydraulic_radius_m, 2 / 3) * Math.sqrt(slope)) / n,
    V = A ? Q / A : 0;
  return {
    ...v,
    reference_flow_m3_s: Q,
    reference_velocity_m_s: V,
    froude_reference: A ? V / Math.sqrt((G * A) / v.top_width_m) : 0,
  };
}
export function normalDepth(
  q: number,
  s: Shape,
  b: number,
  z: number,
  n: number,
  slope: number,
  max: number,
): number | null {
  num(q, "Demand");
  num(max, "Allowable depth", 0, true);
  const upper = conveyance(s, b, max, z, n, slope).reference_flow_m3_s;
  if (!q) return 0;
  if (q > upper) return null;
  let lo = 0,
    hi = max;
  for (let j = 0; j < 90; j++) {
    const m = (lo + hi) / 2;
    if (conveyance(s, b, m, z, n, slope).reference_flow_m3_s < q) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
export function criticalDepth(q: number, b: number) {
  return Math.cbrt(num(q, "Demand") ** 2 / (G * num(b, "Width", 0, true) ** 2));
}
export interface AnalysisInput {
  case_id: string;
  data_class: string;
  station_m: number;
  catchment_km2: number;
  runoff_coefficient: number;
  rainfall_intensity_mm_h: number;
  section_type: Shape;
  width_m: number;
  depth_m: number;
  side_slope_h_v: number;
  manning_n: number;
  energy_slope_m_m: number;
  max_depth_m: number;
  obstruction_width_m: number;
  low_intensity: number;
  high_intensity: number;
  notes: string;
}
export function screening(
  c: Pick<
    AnalysisInput,
    | "catchment_km2"
    | "runoff_coefficient"
    | "rainfall_intensity_mm_h"
    | "section_type"
    | "width_m"
    | "depth_m"
    | "side_slope_h_v"
    | "manning_n"
    | "energy_slope_m_m"
  >,
) {
  const q = rational(
    c.runoff_coefficient,
    c.rainfall_intensity_mm_h,
    c.catchment_km2,
  );
  const out = conveyance(
    c.section_type,
    c.width_m,
    c.depth_m,
    c.side_slope_h_v,
    c.manning_n,
    c.energy_slope_m_m,
  );
  return {
    runoff_m3_s: q,
    ...out,
    demand_reference_ratio: out.reference_flow_m3_s
      ? q / out.reference_flow_m3_s
      : null,
  };
}
export interface SedimentInput {
  material_type: string;
  d50_mm: number | null;
  grain_density_kg_m3: number;
  water_density_kg_m3: number;
  radius_m: number;
  energy_slope_m_m: number;
  theta_critical: number | null;
  threshold_basis: string;
}
export function sediment(c: SedimentInput) {
  if (c.material_type !== "noncohesive")
    return {
      status: "not_applicable",
      shields: null,
      average_shear_pa: null,
      critical_shear_pa: null,
      threshold_ratio: null,
    };
  const d = num(c.d50_mm, "d50 in mm", 0, true) / 1000,
    rw = num(c.water_density_kg_m3, "Water density", 0, true),
    rs = num(c.grain_density_kg_m3, "Grain density", 0, true);
  if (rs <= rw) throw new Error("Grain density must exceed water density");
  const R = num(c.radius_m, "Hydraulic radius", 0, true),
    s = num(c.energy_slope_m_m, "Energy slope"),
    tc = num(c.theta_critical, "Critical Shields", 0, true);
  if (!c.threshold_basis.trim())
    throw new Error("Threshold method or explicit scenario basis required");
  const tau = rw * G * R * s,
    den = (rs - rw) * G * d;
  return {
    status: "assessed_scenario",
    average_shear_pa: tau,
    critical_shear_pa: tc * den,
    shields: tau / den,
    threshold_ratio: tau / den / tc,
  };
}
export function rainfallRate(
  v: number,
  unit: string,
  duration?: number,
  scale = 1,
) {
  const value = num(v, "Rainfall") * num(scale, "Scale", 0, true);
  if (unit === "mm/h") return value;
  if (unit === "mm")
    return (value * 60) / num(duration, "Interval minutes", 0, true);
  throw new Error("Rainfall units must be mm or mm/h");
}
export const defaults: Omit<
  AnalysisInput,
  "case_id" | "station_m" | "catchment_km2" | "data_class"
> = {
  runoff_coefficient: 0.5,
  rainfall_intensity_mm_h: 40,
  section_type: "rectangular",
  width_m: 2,
  depth_m: 1,
  side_slope_h_v: 0,
  manning_n: 0.015,
  energy_slope_m_m: 0.005,
  max_depth_m: 2,
  obstruction_width_m: 0,
  low_intensity: 20,
  high_intensity: 80,
  notes: "",
};
export const defaultSediment: SedimentInput = {
  material_type: "unknown",
  d50_mm: null,
  grain_density_kg_m3: 2650,
  water_density_kg_m3: 1000,
  radius_m: 0.5,
  energy_slope_m_m: 0.002,
  theta_critical: null,
  threshold_basis: "",
};
