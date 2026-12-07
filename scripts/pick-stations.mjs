// Picks SMHI stations for each county and writes data/stations.json for review.
// For each county and parameter it keeps a ranked list of active stations: those inside the
// county first (nearest its centroid), then the nearest outside it. The weather script uses the
// first one and fills gaps from the next ones in order. Edit the file by hand to override.
//   parameter 5 = daily precipitation (mm, 06–06), parameter 2 = daily mean air temperature (°C)
import fs from "node:fs";
import { getJSON, readJSON, haversine, OUT } from "./lib.mjs";
import { fileURLToPath } from "node:url";

const SMHI = "https://opendata-download-metobs.smhi.se/api/version/1.0";
const KEEP = 4;
const counties = readJSON(`${OUT}/counties.geojson`).features;

const rings = g => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);
const inside = ([x, y], geom) => rings(geom).some(poly => {
  let c = false;
  for (const ring of poly.slice(0, 1))
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
  return c;
});
// area-weighted centroid of the largest polygon (good enough for ranking stations)
const centroid = geom => {
  const poly = rings(geom).map(p => p[0]).sort((a, b) => b.length - a.length)[0];
  let A = 0, cx = 0, cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    A += f; cx += (poly[j][0] + poly[i][0]) * f; cy += (poly[j][1] + poly[i][1]) * f;
  }
  return [+(cx / (3 * A)).toFixed(3), +(cy / (3 * A)).toFixed(3)];
};

// Stations that are flagged active and have reported in the last 10 days
async function usable(param) {
  const all = (await getJSON(`${SMHI}/parameter/${param}.json`)).station;
  return all.filter(s => s.active && Date.now() - s.updated < 10 * 864e5)
    .map(s => ({ id: s.id, name: s.name, ll: [s.longitude, s.latitude] }));
}

const out = { note: "Ranked SMHI stations per county. First is primary; the rest fill gaps in order.", counties: {} };
const params = { rain: 5, temp: 2 };
const lists = { rain: await usable(5), temp: await usable(2) };
for (const f of counties) {
  const name = f.properties.name, c = centroid(f.geometry);
  out.counties[name] = { centroid: c };
  for (const [k, list] of Object.entries(lists)) {
    const ranked = list
      .map(s => ({ ...s, km: Math.round(haversine(c, s.ll)), in: inside(s.ll, f.geometry) }))
      .sort((a, b) => b.in - a.in || a.km - b.km)
      .slice(0, KEEP);
    out.counties[name][k] = ranked.map(({ id, name, ll, km, in: i }) => ({ id, name, ll, km, inCounty: i }));
  }
}
out.params = params;
const file = fileURLToPath(new URL("../data/stations.json", import.meta.url));
fs.writeFileSync(file, JSON.stringify(out, null, 1));
for (const [n, c] of Object.entries(out.counties))
  console.log(n.padEnd(16), "rain:", c.rain[0].name, `(${c.rain[0].km} km)`, "| temp:", c.temp[0].name, `(${c.temp[0].km} km)`, c.temp[0].inCounty ? "" : "⚠ outside county");
