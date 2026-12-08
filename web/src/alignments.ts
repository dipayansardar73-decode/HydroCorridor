import proj4 from "proj4";
import { parseRows } from "./io";
import { validateRoute } from "./gis";
import type { XY } from "./types";
function define(code: string) {
  const match = code.match(/^EPSG:(326|327)(\d\d)$/);
  if (match)
    proj4.defs(
      code,
      `+proj=utm +zone=${Number(match[2])} ${match[1] === "327" ? "+south" : ""} +datum=WGS84 +units=m +no_defs`,
    );
}
export function parseAlignment(
  text: string,
  ext: string,
  source: string,
  target: string,
): XY[] {
  let coords: XY[] = [];
  if (ext === "csv")
    coords = parseRows(text).map((r) => {
      if (
        r.x?.trim() === "" ||
        r.y?.trim() === "" ||
        r.x == null ||
        r.y == null
      )
        throw new Error("CSV requires ordered x,y coordinates");
      return [Number(r.x), Number(r.y)];
    });
  else if (ext === "geojson" || ext === "json") {
    const obj = JSON.parse(text);
    const features =
      obj.type === "FeatureCollection"
        ? obj.features
        : [obj.type === "Feature" ? obj : { geometry: obj }];
    if (features.length !== 1)
      throw new Error(
        "Browser import requires one ordered connected route; use Python CLI for merged multi-feature lines",
      );
    const g = features[0].geometry;
    if (g.type === "LineString")
      coords = g.coordinates.map((p: number[]) => p.slice(0, 2));
    else if (g.type === "MultiLineString") {
      coords = [];
      for (const part of g.coordinates) {
        if (!coords.length) coords = part.map((p: number[]) => p.slice(0, 2));
        else {
          const last = coords.at(-1)!;
          if (last[0] !== part[0][0] || last[1] !== part[0][1])
            throw new Error("Disconnected or unordered MultiLineString");
          coords.push(...part.slice(1).map((p: number[]) => p.slice(0, 2)));
        }
      }
    } else
      throw new Error(
        "Alignment must be a LineString or connected MultiLineString",
      );
  } else if (ext === "kml" || ext === "gpx") {
    if (/<!DOCTYPE|<!ENTITY/i.test(text))
      throw new Error("XML entities prohibited");
    const xml = new DOMParser().parseFromString(text, "text/xml");
    if (xml.querySelector("parsererror")) throw new Error("Invalid XML");
    if (source !== "EPSG:4326") throw new Error("KML/GPX require EPSG:4326");
    if (ext === "kml") {
      const e = xml.getElementsByTagNameNS("*", "coordinates");
      if (e.length !== 1)
        throw new Error("One KML coordinate sequence required");
      coords = e[0]
        .textContent!.trim()
        .split(/\s+/)
        .map((t) => t.split(",").slice(0, 2).map(Number) as XY);
    } else
      coords = [
        ...xml.getElementsByTagNameNS("*", "trkpt"),
        ...xml.getElementsByTagNameNS("*", "rtept"),
      ].map((e) => [
        Number(e.getAttribute("lon")),
        Number(e.getAttribute("lat")),
      ]);
  } else throw new Error("Supported alignment: GeoJSON, KML, GPX, ordered CSV");
  validateRoute(coords);
  if (
    source === "EPSG:4326" &&
    coords.some(([x, y]) => Math.abs(x) > 180 || Math.abs(y) > 90)
  )
    throw new Error("Invalid longitude/latitude");
  if ((source === "LOCAL_METRE") !== (target === "LOCAL_METRE"))
    throw new Error(
      "Synthetic local terrain has no geographic transform. Load a georeferenced DEM case first.",
    );
  if (source !== target) {
    define(source);
    define(target);
    coords = coords.map((p) => proj4(source, target, p) as XY);
  }
  validateRoute(coords);
  return coords;
}
