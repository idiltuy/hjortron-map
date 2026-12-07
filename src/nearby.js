// What's around a sighting, from the basemap's own OpenStreetMap vector tiles (zoom 14, where
// footpaths and forest tracks are included): distance to the nearest road, track or path, and
// whether the spot is on (or how far from) a mapped wetland. Reads the 3×3 tiles around the point.
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { WAYS as WAY_LIST } from "./util.js";

const Z = 14, MAX_M = 1000;
const WAYS = new Set(WAY_LIST);
const wayName = (cls, sub) => cls === "path" ? (sub === "cycleway" ? "cycle path" : "footpath") : cls === "track" ? "forest track" : "road";
const cache = new Map();

async function tile(template, x, y) {
  const url = template.replace("{z}", Z).replace("{x}", x).replace("{y}", y);
  if (!cache.has(url)) cache.set(url, fetch(url).then(r => r.ok ? r.arrayBuffer() : null).then(b => b && new VectorTile(new Pbf(new Uint8Array(b)))).catch(() => null));
  return cache.get(url);
}

// distance from point p to segment ab, all in local metres
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function inside(p, rings) { // even-odd over all rings handles holes
  let c = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}

// → { road: { m, kind } | null, wetland: { m } | null }  (m = 0 means on it; null means nothing within 1 km)
export async function nearby(template, [lon, lat]) {
  const n = 2 ** Z, rad = Math.PI / 180;
  const fx = (lon + 180) / 360 * n, fy = (1 - Math.log(Math.tan(lat * rad) + 1 / Math.cos(lat * rad)) / Math.PI) / 2 * n;
  const tx = Math.floor(fx), ty = Math.floor(fy), kx = 111320 * Math.cos(lat * rad), ky = 110540;
  let road = null, wet = null;
  const jobs = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) jobs.push(tile(template, tx + dx, ty + dy).then(vt => {
    if (!vt) return;
    const X = tx + dx, Y = ty + dy;
    for (const [name, layer] of [["transportation", vt.layers.transportation], ["landcover", vt.layers.landcover]]) {
      if (!layer) continue;
      const E = layer.extent;
      // tile coords → metres east/north of the sighting
      const m = ([gx, gy]) => {
        const lo = (X + gx / E) / n * 360 - 180, la = Math.atan(Math.sinh(Math.PI * (1 - 2 * (Y + gy / E) / n))) / rad;
        return [(lo - lon) * kx, (la - lat) * ky];
      };
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i), p = f.properties;
        if (name === "transportation" ? f.type !== 2 || !WAYS.has(p.class) : f.type !== 3 || p.class !== "wetland") continue;
        const parts = f.loadGeometry().map(r => r.map(pt => m([pt.x, pt.y])));
        if (name === "landcover" && inside([0, 0], parts)) { wet = { m: 0 }; continue; }
        for (const r of parts) for (let k = 1; k < r.length; k++) {
          const d = segDist([0, 0], r[k - 1], r[k]);
          if (name === "transportation" && d < (road?.m ?? MAX_M)) road = { m: d, kind: wayName(p.class, p.subclass) };
          if (name === "landcover" && d < (wet?.m ?? MAX_M)) wet = { m: d };
        }
      }
    }
  }));
  await Promise.all(jobs);
  return { road, wetland: wet };
}

const round = m => m < 100 ? Math.max(5, Math.round(m / 5) * 5) : Math.round(m / 50) * 50;
export const roadText = r => r ? `About ${round(r.m)} m from a ${r.kind}` : "Over 1 km from any mapped road or path";
export const wetText = w => w ? (w.m === 0 ? "On a mapped wetland" : `Nearest mapped wetland about ${round(w.m)} m away`) : "No mapped wetland within 1 km";
