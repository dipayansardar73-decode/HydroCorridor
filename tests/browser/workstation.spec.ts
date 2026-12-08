import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
const root = process.cwd();
async function open(page: any) {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Project setup", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Saved on this device", { exact: false }),
  ).toBeVisible();
}
async function workspace(page: any, name: string) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name: new RegExp(name) })
    .click();
}
async function benchmark(page: any) {
  await page.getByLabel("Active calculation record").selectOption("SYN-01");
}
test("golden equations in interface, rainfall and geometry recalculate", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page);
  await benchmark(page);
  await workspace(page, "Catchment analysis");
  await expect(page.getByTestId("runoff-value")).toHaveText("0.556000 m³/s");
  await page
    .getByLabel("Base rainfall intensity (mm/h)", { exact: true })
    .fill("80");
  await expect(page.getByTestId("runoff-value")).toHaveText("1.112000 m³/s");
  await workspace(page, "Hydraulic analysis");
  await expect(page.getByTestId("reference-value")).toHaveText("5.939325 m³/s");
  await page.getByLabel("Bottom width b (m)", { exact: true }).fill("1");
  await expect(page.getByTestId("reference-value")).not.toHaveText(
    "5.939325 m³/s",
  );
  expect(errors).toEqual([]);
});
test("invalid engineering inputs show errors and recover", async ({ page }) => {
  await open(page);
  await benchmark(page);
  await workspace(page, "Catchment analysis");
  await page
    .getByLabel("Runoff coefficient C (–)", { exact: true })
    .fill("1.2");
  await expect(page.getByRole("alert")).toContainText("C must be");
  await page
    .getByLabel("Runoff coefficient C (–)", { exact: true })
    .fill("0.5");
  await workspace(page, "Hydraulic analysis");
  await page.getByLabel("Manning roughness n (s/m⅓)").fill("0");
  await expect(page.getByRole("alert")).toContainText("Manning");
  await page.getByLabel("Manning roughness n (s/m⅓)").fill("0.015");
  await expect(page.getByTestId("reference-value")).toBeVisible();
});
test("sediment golden and cohesive applicability", async ({ page }) => {
  await open(page);
  await workspace(page, "Sediment analysis");
  await expect(
    page.getByText("Not assessed — field data required.", { exact: false }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Load synthetic SED-01 benchmark" })
    .click();
  await expect(page.getByTestId("shear-value")).toHaveText("9.810000 Pa");
  await page
    .getByLabel("Scenario energy slope (m/m)", { exact: true })
    .fill("0.005");
  await expect(page.getByTestId("shear-value")).toHaveText("24.525000 Pa");
  await page.getByLabel("Material applicability").selectOption("cohesive");
  await expect(page.getByTestId("shear-value")).toHaveCount(0);
});
test("public data loads, GIS computes, land-cover weighted coefficients", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Load public Badami study" }).click();
  await expect(
    page.getByText("PUBLIC STUDY DATA", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "EPSG:32643", exact: true }),
  ).toBeVisible();
  await workspace(page, "GIS workspace");
  await page.getByLabel("Contributing-area threshold (m²)").fill("18000");
  await page
    .getByRole("button", { name: "Recompute candidates", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "recomputed" }),
  ).toBeVisible();
  await page.getByLabel("Active calculation record").selectOption("C-029935");
  await workspace(page, "Catchment analysis");
  const c = page.locator('input[aria-label$="runoff coefficient"]');
  expect(await c.count()).toBeGreaterThan(0);
  for (let i = 0; i < (await c.count()); i++) await c.nth(i).fill("0.6");
  await page
    .getByRole("button", { name: "Apply weighted coefficient" })
    .click();
  expect(
    Number(
      await page
        .getByLabel("Runoff coefficient C (–)", { exact: true })
        .inputValue(),
    ),
  ).toBeCloseTo(0.6, 12);
});
test("session export/import and persistence roundtrip, report matches engine", async ({
  page,
}) => {
  await open(page);
  await benchmark(page);
  await workspace(page, "Catchment analysis");
  await page
    .getByLabel("Base rainfall intensity (mm/h)", { exact: true })
    .fill("55");
  await expect(
    page.getByText("Saved on this device", { exact: false }),
  ).toBeVisible();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const dl = await pending;
  const file = await dl.path();
  const saved = JSON.parse(fs.readFileSync(file!, "utf8"));
  expect(saved.records["SYN-01"].analysis.rainfall_intensity_mm_h).toBe(55);
  await page.reload();
  await workspace(page, "Catchment analysis");
  await expect(
    page.getByLabel("Base rainfall intensity (mm/h)", { exact: true }),
  ).toHaveValue("55");
  await workspace(page, "Technical report");
  const reportPending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download report JSON" }).click();
  const report = JSON.parse(
    fs.readFileSync((await (await reportPending).path())!, "utf8"),
  );
  const r = report.records.find((r: any) => r.analysis.case_id === "SYN-01");
  expect(r.result.runoff_m3_s).toBeCloseTo(0.7645, 10);
  expect(report.validation_release).toBe("HC-1.0.0");
  await workspace(page, "Project setup");
  await page.getByLabel("Import portable case or project").setInputFiles(file!);
  await expect(page.getByRole("status")).toContainText("Imported case/session");
});
test("malformed uploads rejected and supplied screening CSV imports", async ({
  page,
}) => {
  await open(page);
  await page
    .getByLabel("Import portable case or project")
    .setInputFiles({
      name: "bad.json",
      mimeType: "application/json",
      buffer: Buffer.from("{}"),
    });
  await expect(page.getByRole("alert")).toBeVisible();
  await page
    .getByLabel("Import screening CSV")
    .setInputFiles(path.join(root, "data/screening_cases.csv"));
  await expect(page.getByRole("status")).toContainText("Imported 3");
  await workspace(page, "Catchment analysis");
  await expect(page.getByTestId("runoff-value")).toHaveText("0.556000 m³/s");
});
test("alignment import recomputes and non-intersecting file rejected", async ({
  page,
}) => {
  await open(page);
  await page.getByLabel("Alignment source CRS").selectOption("LOCAL_METRE");
  await page
    .getByLabel("Import alignment", { exact: true })
    .setInputFiles(path.join(root, "data/samples/alignment.csv"));
  await expect(
    page.getByRole("status").filter({ hasText: "recomputed" }),
  ).toBeVisible();
  await page
    .getByLabel("Import alignment", { exact: true })
    .setInputFiles({
      name: "outside.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("x,y\n100000,100000\n100100,100100"),
    });
  await expect(page.getByRole("alert")).toContainText("coverage");
});
test("historical rainfall import converts scale and time units", async ({
  page,
}) => {
  await open(page);
  await benchmark(page);
  await workspace(page, "Catchment analysis");
  await page
    .getByLabel("Import rainfall CSV")
    .setInputFiles({
      name: "rain.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "timestamp_utc,value,unit,interval_minutes,scale,source\n2020-01-01T00:00:00Z,100,mm,30,0.1,Synthetic unit test",
      ),
    });
  await page
    .getByRole("button", { name: "Use intensity", exact: true })
    .click();
  await expect(
    page.getByLabel("Base rainfall intensity (mm/h)", { exact: true }),
  ).toHaveValue("20");
  await expect(page.getByTestId("runoff-value")).toHaveText("0.278000 m³/s");
});
test("investigation note, filtering and CSV export", async ({ page }) => {
  await open(page);
  await workspace(page, "Investigation register");
  await page
    .getByLabel("Field observations, source and survey date")
    .fill("Training note; no field survey");
  await page.getByLabel("Filter investigation register").fill("Training note");
  await expect(page.locator(".register tbody tr")).toHaveCount(1);
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export register CSV" }).click();
  const text = fs.readFileSync((await (await pending).path())!, "utf8");
  expect(text).toContain("Training note");
});
test("offline core and all workspaces render without page errors", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page);
  await context.setOffline(true);
  for (const name of [
    "GIS workspace",
    "Catchment analysis",
    "Hydraulic analysis",
    "Sediment analysis",
    "Investigation register",
    "Technical report",
    "Project setup",
  ]) {
    await workspace(page, name);
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  expect(errors).toEqual([]);
});
test("desktop screenshots and mobile fit", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  await page.screenshot({
    path: "docs/screenshots/01-project-setup.png",
    fullPage: true,
  });
  await workspace(page, "GIS workspace");
  await page.screenshot({
    path: "docs/screenshots/02-gis-training.png",
    fullPage: true,
  });
  await benchmark(page);
  await workspace(page, "Hydraulic analysis");
  await page.screenshot({
    path: "docs/screenshots/03-hydraulics.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await workspace(page, "Catchment analysis");
  await expect(
    page.getByLabel("Base rainfall intensity (mm/h)", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "docs/screenshots/04-mobile.png",
    fullPage: true,
  });
});
test("public map screenshot and 3D render", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  await page.getByRole("button", { name: "Load public Badami study" }).click();
  await expect(
    page.getByText("PUBLIC STUDY DATA", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Active calculation record").selectOption("C-029935");
  await workspace(page, "GIS workspace");
  await page.screenshot({
    path: "docs/screenshots/05-public-gis.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Show interactive 3D terrain" })
    .click();
  await expect(page.locator(".terrain3d canvas")).toBeVisible();
  await page.screenshot({
    path: "docs/screenshots/06-public-terrain3d.png",
    fullPage: true,
  });
});
test("inventory survives reload and design IDF rejects inconsistent duration", async ({
  page,
}) => {
  await open(page);
  await page
    .getByLabel("Import inventory CSV")
    .setInputFiles({
      name: "inventory.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "structure_id,width_m,height_m,vertical_datum,source\nTEST-01,2,,unknown,Synthetic import test",
      ),
    });
  await expect(
    page.getByRole("cell", { name: "2 / unknown", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Saved on this device", { exact: false }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("cell", { name: "2 / unknown", exact: true }),
  ).toBeVisible();
  await workspace(page, "Catchment analysis");
  await page.getByLabel("Data interpretation").selectOption("design");
  await page
    .getByLabel("Import rainfall CSV")
    .setInputFiles({
      name: "idf.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "return_period_years,duration_minutes,time_of_concentration_minutes,intensity_mm_h,source\n10,30,60,40,Synthetic invalid test",
      ),
    });
  await expect(page.getByRole("alert")).toContainText("duration");
});
test("zero-depth reference is not classified as within reference and report HTML exports", async ({
  page,
}) => {
  await open(page);
  await benchmark(page);
  await workspace(page, "Hydraulic analysis");
  await page
    .getByLabel("Reference water depth y (m)", { exact: true })
    .fill("0");
  await expect(
    page.getByText("Not assessed — zero uniform-flow reference.", {
      exact: false,
    }),
  ).toBeVisible();
  await page
    .getByLabel("Reference water depth y (m)", { exact: true })
    .fill("1");
  await workspace(page, "Technical report");
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download printable HTML / PDF" })
    .click();
  const dl = await pending;
  const html = fs.readFileSync((await dl.path())!, "utf8");
  expect(html).toContain("0.556");
  expect(html).toContain("GIS candidate provenance and flags");
  fs.writeFileSync("docs/example-calculation-report.html", html);
});
