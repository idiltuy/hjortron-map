// Daily county weather for the growth forecast.
//
//   node scripts/fetch-weather.mjs              live season → public/data/wx-live.json + wx-outlook.json
//   node scripts/fetch-weather.mjs --season 2026  a finished season (1 Jun–31 Oct) → public/data/wx2026.json
//   node scripts/fetch-weather.mjs --date 2026-09-20  pretend it's that day (local testing of live mode;
//                                                     the MET outlook is real but relabelled to those dates)
//
// Observations: SMHI metobs, parameter 5 (daily rain, mm) and 2 (daily mean temp, °C), for the
// ranked stations in data/stations.json. Days come from "latest-months" (about 4 months back), and
// older days from the quality-controlled "corrected-archive". Each county uses its first station;
// days it is missing are filled from the next nearest station in the list.
// Live mode merges into the existing wx-live.json so the season since 1 June survives even after
// it drops out of SMHI's latest-months window.
//
// Outlook: MET Norway Locationforecast 2.0 (compact) at each county's primary rain station, summed
// to 7 local days. MET requires an identifying User-Agent: set MET_USER_AGENT.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { getJSON, readJSON, writeJSON, OUT, UA } from "./lib.mjs";

const SMHI = "https://opendata-download-metobs.smhi.se/api/version/1.0";
const ST = readJSON(fileURLToPath(new URL("../data/stations.json", import.meta.url)));
const PARAM = { rain: 5, temp: 2 };
const argSeason = process.argv.includes("--season") ? +process.argv[process.argv.indexOf("--season") + 1] : null;

const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 864e5);

// ---- SMHI ----
const cache = new Map();
async function latest(param, id) {
  try {
    const d = await getJSON(`${SMHI}/parameter/${param}/station/${id}/period/latest-months/data.json`);
    return Object.fromEntries((d.value || []).map(v => [v.ref, +v.value]));
  } catch { return {}; }
}
async function archive(param, id) {
  try {
    const r = await fetch(`${SMHI}/parameter/${param}/station/${id}/period/corrected-archive/data.csv`, { headers: { "User-Agent": UA } });
    if (!r.ok) return {};
    const out = {};
    for (const line of (await r.text()).split("\n")) {
      const f = line.split(";");
      if (/^\d{4}-\d\d-\d\d$/.test(f[2]) && f[3] !== "") out[f[2]] = +f[3];
    }
    return out;
  } catch { return {}; }
}
// All values for one station, newest source wins. The archive is only fetched when needed.
async function series(param, id, from) {
  const key = `${param}/${id}/${from}`;
  if (cache.has(key)) return cache.get(key);
  const lm = await latest(param, id);
  const first = Object.keys(lm).sort()[0];
  const arch = !first || first > from ? await archive(param, id) : {};
  const v = { ...arch, ...lm };
  cache.set(key, v);
  return v;
}

async function observed(start, end) {
  const n = daysBetween(start, end) + 1;
  const res = { rain: {}, temp: {} }, used = {};
  for (const [county, c] of Object.entries(ST.counties)) {
    used[county] = {};
    for (const k of ["rain", "temp"]) {
      const arr = Array(n).fill(null), from = {};
      for (const s of c[k]) {
        if (!arr.includes(null)) break;
        const v = await series(PARAM[k], s.id, start);
        let got = 0;
        for (let i = 0; i < n; i++) {
          const val = v[addDays(start, i)];
          if (arr[i] == null && val != null && Number.isFinite(val)) { arr[i] = Math.round(val * 10) / 10; got++; }
        }
        if (got) from[s.id] = got;
      }
      res[k][county] = arr;
      used[county][k] = from; // station id → days it supplied
      const miss = arr.filter(x => x == null).length;
      if (miss) console.warn(`${county} ${k}: ${miss} days missing after fallbacks`);
    }
  }
  return { ...res, stations: used };
}

// ---- MET Norway ----
async function outlook(firstDay) {
  const ua = process.env.MET_USER_AGENT || UA;
  const days = Array.from({ length: 7 }, (_, i) => addDays(firstDay, i));
  const stockholm = t => new Date(t).toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
  const shift = argDate ? daysBetween(stockholm(Date.now()), firstDay) : 0; // --date testing only
  const localDay = t => addDays(stockholm(t), shift);
  const out = { start: firstDay, rain: {}, temp: {} };
  for (const [county, c] of Object.entries(ST.counties)) {
    const [lon, lat] = c.rain[0].ll.map(x => x.toFixed(4));
    const fc = await getJSON(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`, { headers: { "User-Agent": ua } });
    const rain = Object.fromEntries(days.map(d => [d, 0])), temps = Object.fromEntries(days.map(d => [d, []]));
    let coveredUntil = 0;
    for (const e of fc.properties.timeseries) {
      const t = Date.parse(e.time), d = localDay(t);
      if (d in temps) temps[d].push(e.data.instant.details.air_temperature);
      if (t < coveredUntil) continue;
      const h1 = e.data.next_1_hours, h6 = e.data.next_6_hours;
      if (h1) { if (d in rain) rain[d] += h1.details.precipitation_amount; coveredUntil = t + 36e5; }
      else if (h6) { if (d in rain) rain[d] += h6.details.precipitation_amount; coveredUntil = t + 6 * 36e5; }
    }
    out.rain[county] = days.map(d => (temps[d].length ? Math.round(rain[d] * 10) / 10 : null));
    out.temp[county] = days.map(d => (temps[d].length ? Math.round(temps[d].reduce((a, b) => a + b) / temps[d].length * 10) / 10 : null));
  }
  return out;
}

// ---- main ----
const argDate = process.argv.includes("--date") ? process.argv[process.argv.indexOf("--date") + 1] : null;
const now = argDate ?? iso(new Date());
const yesterday = addDays(now, -1);
if (argSeason) {
  const start = `${argSeason}-06-01`, end = `${argSeason}-10-31`;
  const o = await observed(start, end < yesterday ? end : yesterday);
  writeJSON(`${OUT}/wx${argSeason}.json`, { start, ...o, note: `SMHI observed daily data, ${argSeason} season (1 Jun–31 Oct)` });
  console.log(`wrote wx${argSeason}.json, ${o.rain.Skåne.length} days from ${start}`);
} else {
  const year = yesterday.slice(0, 4), start = `${year}-06-01`;
  if (yesterday < start || yesterday > `${year}-10-31`) { console.log("Out of season (1 Jun–31 Oct): nothing to do"); process.exit(0); }
  const end = yesterday;
  const path = `${OUT}/wx-live.json`;
  const prev = fs.existsSync(path) ? readJSON(path) : null;
  const o = await observed(start, end);
  // keep earlier days we already had if SMHI no longer serves them
  if (prev?.start === start)
    for (const k of ["rain", "temp"])
      for (const c of Object.keys(o[k]))
        o[k][c] = o[k][c].map((v, i) => v ?? prev[k][c]?.[i] ?? null);
  // "today" = last day where most counties have both values
  let today = o.rain.Skåne.length - 1;
  const ok = i => Object.keys(o.rain).filter(c => o.rain[c][i] != null && o.temp[c][i] != null).length >= 15;
  while (today > 0 && !ok(today)) today--;
  const live = { start, ...o, today, updated: now, note: "SMHI observed daily data, live season" };
  writeJSON(path, live);
  const fc = await outlook(addDays(start, today + 1));
  fc.updated = live.updated;
  writeJSON(`${OUT}/wx-outlook.json`, fc);
  console.log(`wx-live.json: ${today + 1} days to ${addDays(start, today)}; outlook from ${fc.start}`);
}
