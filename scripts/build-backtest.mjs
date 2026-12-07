// Backtest: 2026 GBIF sightings vs. the model's score, by region and half-month → public/data/backtest.json
// Model scores use public/data/wx2026.json. The baseline is the plain seasonal calendar (how common
// each species is in that month historically). Correlations are Pearson, after scaling each
// species × region panel to its own maximum, so that busy regions don't dominate.
import { getJSON, readJSON, writeJSON, OUT, GID } from "./lib.mjs";
import MODEL from "../src/model.js";
import { SP } from "../src/species.js";

const YEAR = 2026, MIN_SIGHTINGS = 100;
const W = readJSON(`${OUT}/wx${YEAR}.json`);
const G = readJSON(`${OUT}/gbif.json`);
export const REGS = {"Götaland":["Blekinge","Gotland","Halland","Jönköping","Kalmar","Kronoberg","Östergötland","Skåne","Västra Götaland"],"Svealand":["Dalarna","Örebro","Södermanland","Stockholm","Uppsala","Värmland","Västmanland"],"Norrland":["Gävleborg","Jämtland","Norrbotten","Västerbotten","Västernorrland"]};

// half-months 1 Jul – 31 Oct
const iso = d => d.toISOString().slice(0, 10);
const idx = s => Math.round((new Date(s + "T12:00:00Z") - new Date(W.start + "T12:00:00Z")) / 864e5);
const FN = [];
for (let m = 6; m <= 9; m++) for (const [a, b] of [[1, 15], [16, new Date(Date.UTC(YEAR, m + 1, 0)).getUTCDate()]]) {
  const from = iso(new Date(Date.UTC(YEAR, m, a))), to = iso(new Date(Date.UTC(YEAR, m, b)));
  FN.push({ label: `${a} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][m]}`, from, to, a: idx(from), b: idx(to) });
}
const day = i => { const d = new Date(W.start + "T12:00:00"); d.setDate(d.getDate() + i); return d; };

// Same smoothing as MODEL.seasonAt, for any monthly curve (hjortron isn't in MODEL.season)
const seasonAt = (m, date) => {
  const mx = Math.max(...m), dm = date.getMonth(), f = (date.getDate() - 1) / 30;
  const a = m[dm] / mx, b = m[(dm + (f < .5 ? 11 : 1)) % 12] / mx, w = Math.abs(f - .5);
  return a * (1 - w) + b * w;
};
const gdd = (t, i) => { let g = 0; for (let k = 0; k <= i; k++) if (t[k] != null) g += Math.max(0, t[k] - 5); return g; };
const score = (id, c, i) => id === "hjortron" ? Math.round(100 * MODEL.ripe(gdd(W.temp[c], i))) : MODEL.score(id, W.rain[c], W.temp[c], i, day(i));

const pearson = (x, y) => {
  const n = x.length, mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n;
  let s = 0, sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { s += (x[i] - mx) * (y[i] - my); sx += (x[i] - mx) ** 2; sy += (y[i] - my) ** 2; }
  return sx && sy ? s / Math.sqrt(sx * sy) : null;
};
const scale = a => { const m = Math.max(...a) || 1; return a.map(v => v / m); };
const r2 = v => v == null ? null : Math.round(v * 100) / 100;

const name = gid => GID[gid.match(/^SWE\.(\d+)_1$/)?.[1]];
const out = { year: YEAR, fortnights: FN.map(({ label, from, to }) => ({ label, from, to })), regions: Object.keys(REGS), species: {} };
const pooled = { obs: [], model: [], season: [] };
for (const s of SP) {
  const obsByFn = [];
  for (const f of FN) {
    const q = new URLSearchParams({ country: "SE", taxonKey: s.key, eventDate: `${f.from},${f.to}`, limit: 0, facet: "gadmLevel1Gid", facetLimit: 30 });
    const d = await getJSON(`https://api.gbif.org/v1/occurrence/search?${q}`);
    const byCounty = {};
    for (const c of d.facets[0]?.counts ?? []) if (name(c.name)) byCounty[name(c.name)] = c.count;
    obsByFn.push(byCounty);
  }
  const curve = s.id === "hjortron" ? G.species.hjortron.month : MODEL.season[s.id];
  const panels = {}, sp = { obs: [], model: [], season: [] };
  let total = 0;
  for (const [g, cs] of Object.entries(REGS)) {
    const obs = obsByFn.map(o => cs.reduce((a, c) => a + (o[c] || 0), 0));
    const model = FN.map(({ a, b }) => {
      let t = 0, n = 0;
      for (const c of cs) for (let i = a; i <= b; i++) { const v = score(s.id, c, i); if (v != null) { t += v; n++; } }
      return n ? Math.round(t / n * 10) / 10 : 0;
    });
    const season = FN.map(({ a, b }) => { let t = 0; for (let i = a; i <= b; i++) t += seasonAt(curve, day(i)); return t / (b - a + 1); });
    panels[g] = { obs, model };
    total += obs.reduce((a, b) => a + b, 0);
    sp.obs.push(...scale(obs)); sp.model.push(...scale(model)); sp.season.push(...scale(season));
  }
  const enough = total >= MIN_SIGHTINGS;
  out.species[s.id] = { total, enough, panels, r: r2(pearson(sp.obs, sp.model)), rSeason: r2(pearson(sp.obs, sp.season)) };
  if (enough && s.id !== "hjortron") for (const k of ["obs", "model", "season"]) pooled[k].push(...sp[k]);
  console.log(`${s.id.padEnd(10)} ${String(total).padStart(5)} sightings  model r=${out.species[s.id].r}  calendar r=${out.species[s.id].rSeason}${enough ? "" : "  (too few)"}`);
}
out.mushrooms = { r: r2(pearson(pooled.obs, pooled.model)), rSeason: r2(pearson(pooled.obs, pooled.season)), n: Object.values(out.species).filter((v, i) => v.enough && SP[i].id !== "hjortron").length };
out.fetched = new Date().toISOString().slice(0, 10);
writeJSON(`${OUT}/backtest.json`, out);
console.log(`mushrooms pooled: model r=${out.mushrooms.r}, calendar r=${out.mushrooms.rSeason}`);
