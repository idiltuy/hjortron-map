// What's around a sighting:
// - distance to the nearest road, track or path, from the basemap's OpenStreetMap vector tiles at
//   zoom 14 (the only zoom where footpaths and forest tracks are included), 3×3 tiles around the point;
// - whether it's on a wetland, or how far the nearest open wetland is, from the NMD wetland raster
//   (public/data/wetlands.pmtiles, zoom 12, ~20 m pixels), 3×3 tiles around the point.
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { WAYS as WAY_LIST } from "./util.js";

const MAX_M = 1000, RAD = Math.PI / 180;
const WAYS = new Set(WAY_LIST);
const wayName = (cls, sub) => cls === "path" ? (sub === "cycleway" ? "cycle path" : "footpath") : cls === "track" ? "forest track" : "road";
const tileXY = (lon, lat, z) => { const n = 2 ** z; return [(lon + 180) / 360 * n, (1 - Math.log(Math.tan(lat * RAD) + 1 / Math.cos(lat * RAD)) / Math.PI) / 2 * n]; };
const cache = new Map();
const once = (key, f) => { if (!cache.has(key)) cache.set(key, f().catch(() => null)); return cache.get(key); };

// distance from point p to segment ab, all in local metres
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

async function nearestWay(template, lon, lat) {
  const Z = 14, n = 2 ** Z, [fx, fy] = tileXY(lon, lat, Z), tx = Math.floor(fx), ty = Math.floor(fy);
  const kx = 111320 * Math.cos(lat * RAD), ky = 110540;
  let best = null;
  const jobs = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const X = tx + dx, Y = ty + dy, url = template.replace("{z}", Z).replace("{x}", X).replace("{y}", Y);
    jobs.push(once(url, () => fetch(url).then(r => r.ok ? r.arrayBuffer() : null).then(b => b && new VectorTile(new Pbf(new Uint8Array(b))))).then(vt => {
      const layer = vt?.layers.transportation;
      if (!layer) return;
      const E = layer.extent;
      const m = (gx, gy) => {
        const lo = (X + gx / E) / n * 360 - 180, la = Math.atan(Math.sinh(Math.PI * (1 - 2 * (Y + gy / E) / n))) / RAD;
        return [(lo - lon) * kx, (la - lat) * ky];
      };
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i), p = f.properties;
        if (f.type !== 2 || !WAYS.has(p.class)) continue;
        for (const r of f.loadGeometry()) for (let k = 1; k < r.length; k++) {
          const d = segDist([0, 0], m(r[k - 1].x, r[k - 1].y), m(r[k].x, r[k].y));
          if (d < (best?.m ?? MAX_M)) best = { m: d, kind: wayName(p.class, p.subclass) };
        }
      }
    }));
  }
  await Promise.all(jobs);
  return best;
}

// NMD wetland raster: alpha ≥ 200 is open wetland, lower alpha is forest on wetland, 0 is neither
async function wetland(archive, lon, lat) {
  const Z = 12, S = 256, [fx, fy] = tileXY(lon, lat, Z), tx = Math.floor(fx), ty = Math.floor(fy);
  const cv = Object.assign(document.createElement("canvas"), { width: 3 * S, height: 3 * S }), ctx = cv.getContext("2d", { willReadFrequently: true });
  await Promise.all([-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => once(`wet/${tx + dx}/${ty + dy}`,
    () => archive.getZxy(Z, tx + dx, ty + dy).then(t => t?.data ? createImageBitmap(new Blob([t.data])) : null))
    .then(img => img && ctx.drawImage(img, (dx + 1) * S, (dy + 1) * S)))));
  const px = Math.floor((fx - tx + 1) * S), py = Math.floor((fy - ty + 1) * S), a = ctx.getImageData(0, 0, 3 * S, 3 * S).data;
  const alpha = (x, y) => a[(y * 3 * S + x) * 4 + 3];
  const here = alpha(px, py);
  if (here >= 200) return { m: 0, kind: "open" };
  const mpp = 40075016.686 * Math.cos(lat * RAD) / (2 ** Z * S), R = Math.ceil(MAX_M / mpp);
  let best = Infinity;
  for (let y = Math.max(0, py - R); y <= Math.min(3 * S - 1, py + R); y++)
    for (let x = Math.max(0, px - R); x <= Math.min(3 * S - 1, px + R); x++)
      if (alpha(x, y) >= 200) best = Math.min(best, Math.hypot(x - px, y - py));
  return { m: best * mpp <= MAX_M ? best * mpp : null, kind: here > 0 ? "wooded" : null };
}

// → { road: { m, kind } | null, wetland: { m, kind } | null }
export async function nearby(template, [lon, lat], wetArchive) {
  const [road, wet] = await Promise.all([template ? nearestWay(template, lon, lat) : null, wetArchive ? wetland(wetArchive, lon, lat) : null]);
  return { road, wetland: wet };
}

const round = m => m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50;
export const roadText = r => r ? `About ${round(r.m)} m from a ${r.kind}` : "Over 1 km from any mapped road or path";
export const wetText = w => !w ? "" : w.m === 0 ? "On open wetland"
  : (w.kind === "wooded" ? "On wooded wetland. " : "") + (w.m != null ? `Nearest open wetland about ${round(w.m)} m away` : "No open wetland within 1 km");
