import { SP } from "./species.js";
import { MON, esc, fmt, getJSON } from "./util.js";
import { initForecast } from "./forecast.js";
import { initBacktest } from "./backtest.js";

const $ = id => document.getElementById(id);
const D = { gbif: null, counties: null, kommuner: null };
let st = { sp: 0, metric: "idx", layer: "pts", year: "all", county: null, kom: null };
try { const s = JSON.parse(localStorage.getItem("forage") || "{}"); if (s.sp >= 0 && s.sp < SP.length) st.sp = s.sp; if (["idx", "area", "raw"].includes(s.metric)) st.metric = s.metric; if (["pts", "lan", "kom"].includes(s.layer)) st.layer = s.layer; if (["all", "recent"].includes(s.year)) st.year = s.year; } catch (e) {}
const save = () => { try { localStorage.setItem("forage", JSON.stringify({ sp: st.sp, metric: st.metric, layer: st.layer, year: st.year })); } catch (e) {} };

$("chips").innerHTML = SP.map((s, i) => `<button class="chip" data-i="${i}" style="--c:${s.c}" aria-pressed="false"><i></i>${s.sv} <small>${s.en}</small></button>`).join("");

// ---- measures (as in the prototype): hotspot index, density, raw count ----
const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
// counts for all years, or for the latest season only (the year filter)
const recent = () => st.year === "recent" && D.gbif.recent;
const src = () => recent() ? D.gbif.recent : D.gbif;
const base = () => src().totals[SP[st.sp].id === "hjortron" ? "plants" : "fungi"];
function measure(features, level) {
  const sp = src().species[SP[st.sp].id][level], B = base()[level];
  const nat = sum(src().species[SP[st.sp].id].county) / sum(base().county);
  return features.map(f => {
    const { name, gid, area, lan } = f.properties, n = sp[gid] || 0;
    return { name, gid, lan, n, a: area, d: n / area * 1000, x: B[gid] ? n / B[gid] / nat : 0 };
  });
}
const rows = () => measure(D.counties.features, "county");
const krows = () => measure(D.kommuner.features, "kommun");
const val = r => st.metric === "area" ? r.d : st.metric === "idx" ? r.x : r.n;
const show = r => st.metric === "area" ? r.d.toFixed(r.d < 10 ? 1 : 0) : st.metric === "idx" ? r.x.toFixed(1) + "×" : fmt(r.n);
const unit = () => recent()
  ? { idx: `times the Swedish average in ${D.gbif.recent.year}, adjusted for how many people report there`, area: `sightings per 1,000 km² in ${D.gbif.recent.year}`, raw: `sightings in ${D.gbif.recent.year}` }[st.metric]
  : { idx: "times the Swedish average, adjusted for how many people report there", area: "sightings per 1,000 km²", raw: "sightings on record" }[st.metric];
const yearNote = () => recent() ? `<p class="small" style="margin:10px 0 0">Only ${D.gbif.recent.year} sightings. Recent records are still arriving in GBIF, so counts run low.</p>` : "";
const shade = (c, t) => `color-mix(in oklab, ${c} ${Math.round(8 + t * 92)}%, var(--land))`;
// shade 0..1 by square root, capped at the 95th percentile so one tiny kommun doesn't wash out the rest
const shades = R => {
  const v = R.map(val).sort((a, b) => a - b), max = v[Math.floor(v.length * .95)] || v[v.length - 1] || 1;
  return Object.fromEntries(R.map(r => [r.name, Math.sqrt(Math.min(1, val(r) / max))]));
};

// ---- map (loaded after first paint) ----
let map = null;
const status = t => { $("mstatus").textContent = t; };
const mapReady = new Promise(res => {
  const go = () => import("./map.js").then(m => m.initMap($("map"), { onPick: pick, status, first: SP[st.sp] })).then(m => { map = m; res(m); render(); })
    .catch(e => { console.error(e); status("The map didn't load — check your connection"); });
  "requestIdleCallback" in window ? requestIdleCallback(go, { timeout: 800 }) : setTimeout(go, 200);
});
let kommunP = null;
const loadKommuner = () => kommunP ??= getJSON("data/kommuner.geojson").then(j => { D.kommuner = j; render(); });

function pick(kind, name) {
  if (kind === "lan") { st.county = name; st.kom = null; }
  else { st.kom = name; st.county = D.kommuner.features.find(f => f.properties.name === name)?.properties.lan ?? st.county; }
  render();
}
function setLayer(l, fit) {
  st.layer = l;
  if (l === "kom") loadKommuner();
  render();
  mapReady.then(m => { m.setLayer(l); if (fit === "sweden") m.fitSweden(); else if (fit) m.fitTo("lan", fit); });
}

function render() {
  if (!D.gbif || !D.counties) return;
  const s = SP[st.sp], R = rows(), sorted = [...R].sort((a, b) => val(b) - val(a));
  s.m = D.gbif.species[s.id].month;
  document.documentElement.style.setProperty("--c", s.c);
  $("chips").querySelectorAll(".chip").forEach(b => b.setAttribute("aria-pressed", +b.dataset.i === st.sp));
  $("measure").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.m === st.metric));
  $("layer").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.l === st.layer));
  $("years").hidden = !D.gbif.recent;
  if (D.gbif.recent) $("years").querySelector('[data-y="recent"]').textContent = `${D.gbif.recent.year} only`;
  $("years").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.y === (recent() ? "recent" : "all")));
  $("measure").hidden = st.layer === "pts";
  $("ramp").style.background = `linear-gradient(90deg,${shade(s.c, 0)},${s.c})`;
  $("spName").textContent = `${s.sv} · ${s.en}`;
  $("spSci").textContent = s.sci;
  if (!st.county) st.county = sorted[0].name;

  const card = $("county"), rank = $("rank");
  const komView = st.layer === "kom" && D.kommuner;
  $("back").hidden = st.layer !== "kom";
  if (komView) {
    const KA = krows(), K = KA.filter(r => r.lan === st.county).sort((a, b) => val(b) - val(a)), tot = K.reduce((a, r) => a + r.n, 0);
    const k = K.find(r => r.name === st.kom) || K[0]; st.kom = k.name;
    card.innerHTML = `<h3>${esc(k.name)} kommun</h3><div class="big">${show(k)}</div><div class="small">${unit()}</div>
     <div class="row" style="margin-top:10px"><span>#${K.indexOf(k) + 1} of ${K.length} in ${esc(st.county)}</span><span>${fmt(k.n)} sightings</span><span>${fmt(k.a)} km²</span></div>
     <p class="small" style="margin:10px 0 0">${k.n < 15 ? "Very few records here — could be genuinely scarce, or just few people reporting." : Math.round(k.n / Math.max(tot, 1) * 100) + "% of all " + esc(s.sv.toLowerCase()) + " sightings in " + esc(st.county) + " are from here."}</p>
     ${yearNote()}
     <button class="zoom" id="ptsKom">Show sightings in ${esc(k.name)}</button>`;
    $("rankT").textContent = `Top kommuner in ${st.county}`;
    const top = K.slice(0, 8), tmax = val(top[0]) || 1;
    rank.innerHTML = top.map((r, i) => `<li><span class="small">${i + 1}</span><button data-k="${esc(r.name)}">${esc(r.name)}</button><span class="bar" style="width:${Math.max(3, val(r) / tmax * 100)}%"></span><span class="n">${show(r)}</span></li>`).join("");
    mapReady.then(m => { m.setValues("kom", D.kommuner, shades(KA)); m.select("kom", st.kom); });
  } else {
    const c = R.find(x => x.name === st.county), rk = sorted.indexOf(c) + 1;
    card.innerHTML = `<h3>${esc(c.name)} län</h3>
     <div class="big">${show(c)}</div>
     <div class="small">${unit()}</div>
     <div class="row" style="margin-top:10px"><span>#${rk} of 21</span><span>${fmt(c.n)} sightings</span><span>${fmt(c.a)} km²</span></div>
     ${yearNote()}
     <button class="zoom" id="zoomBtn">${st.layer === "kom" ? "Loading kommun data…" : `Zoom into ${esc(c.name)}'s kommuner →`}</button>
     <button class="zoom alt" id="ptsLan">Show sightings in ${esc(c.name)}</button>`;
    $("rankT").textContent = recent() ? `Best counties in ${D.gbif.recent.year}` : "Best counties";
    const top = sorted.slice(0, 6), tmax = val(top[0]) || 1;
    rank.innerHTML = top.map((r, i) => `<li><span class="small">${i + 1}</span><button data-n="${esc(r.name)}">${esc(r.name)}</button><span class="bar" style="width:${Math.max(3, val(r) / tmax * 100)}%"></span><span class="n">${show(r)}</span></li>`).join("");
  }
  mapReady.then(m => {
    m.setSpecies(s);
    m.setYear(recent() ? D.gbif.recent.year : null);
    m.setLayer(st.layer);
    m.setValues("lan", D.counties, shades(R));
    m.select("lan", st.county);
  });

  // season
  const mm = Math.max(...s.m), now = new Date().getMonth();
  $("seasonT").textContent = s.season;
  $("seasonP").textContent = s.seasonP;
  $("months").innerHTML = s.m.map((v, i) => `<div class="mo${i === now ? " now" : ""}" title="${MON[i]}: ${fmt(v)} sightings"><div class="b" style="height:${Math.max(1.5, v / mm * 100 * .82)}%"></div><span>${MON[i]}</span></div>`).join("");
  const share = s.m[now] / s.m.reduce((a, b) => a + b, 0);
  $("seasonNote").textContent = `Dashed bar = this month (${MON[now]}). ` + (share < 0.02 ? `Out of season right now — fewer than 2% of sightings fall in ${MON[now]}.` : `In season: ${Math.round(share * 100)}% of all sightings fall in ${MON[now]}.`) + " Bars count human observations only; cloudberry counts in June are mostly flowers, not berries.";
  $("notes").innerHTML = s.notes.map(([h, p]) => `<div class="note${/Dangerous/.test(h) ? " warn" : ""}"><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join("") +
    (st.sp ? `<div class="note warn" style="grid-column:1/-1"><h3>Before you eat anything</h3><p>Only eat a mushroom you can identify with complete certainty. Use a Swedish field guide or ask an experienced picker (local svampkonsulenter run walks every autumn). For suspected poisoning, call Giftinformationscentralen on 010-456 67 00, or 112 in an emergency.</p></div>` : "");
  $("links").innerHTML = `<a href="https://minkarta.lantmateriet.se/" target="_blank" rel="noopener">Lantmäteriet topo map</a><a class="ghost" href="https://www.gbif.org/occurrence/search?taxon_key=${s.key}&country=SE" target="_blank" rel="noopener">All records on GBIF</a><a class="ghost" href="https://www.artportalen.se/" target="_blank" rel="noopener">Artportalen</a>`;
  save();
  forecast?.render();
  backtest?.render();
}

// ---- events ----
$("chips").addEventListener("click", e => { const b = e.target.closest(".chip"); if (!b) return; st.sp = +b.dataset.i; if (st.layer !== "kom") st.county = null; st.kom = null; render(); });
$("measure").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; st.metric = b.dataset.m; render(); });
$("years").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; st.year = b.dataset.y; st.kom = null; render(); });
$("layer").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const l = b.dataset.l; setLayer(l, l === "kom" ? st.county : l === "lan" ? "sweden" : null); });
$("back").addEventListener("click", () => { st.kom = null; setLayer("lan", "sweden"); });
const toMap = () => { if (matchMedia("(max-width:820px)").matches) $("mapsec").scrollIntoView({ behavior: "smooth", block: "start" }); };
$("county").addEventListener("click", e => {
  if (e.target.id === "zoomBtn") { setLayer("kom", st.county); toMap(); }
  if (e.target.id === "ptsLan") { setLayer("pts", st.county); toMap(); }
  if (e.target.id === "ptsKom") { const k = st.kom; setLayer("pts"); mapReady.then(m => m.fitTo("kom", k)); toMap(); }
});
$("rank").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.k) { st.kom = b.dataset.k; render(); mapReady.then(m => m.fitTo("kom", st.kom)); }
  else { st.county = b.dataset.n; st.kom = null; render(); if (st.layer === "pts") mapReady.then(m => m.fitTo("lan", st.county)); }
});

// ---- data ----
let forecast = null, backtest = null;
Promise.all([getJSON("data/gbif.json"), getJSON("data/counties.geojson")]).then(([g, c]) => {
  D.gbif = g; D.counties = c;
  const total = Object.values(g.species).reduce((a, s) => a + s.total, 0);
  $("lead").textContent = `Pick what you're hunting. The map shows where people have reported finding it — over ${fmt(Math.floor(total / 10000) * 10000)} real sightings from GBIF, which carries Sweden's Artportalen records. Zoom in to see each find.`;
  const date = new Date(g.fetched + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  // TODO: replace with the DOI of a GBIF download or derived dataset once a GBIF account exists
  $("gbifCite").innerHTML = `GBIF.org (${date}) GBIF Occurrence Search, country Sweden, ${SP.map(s => `<a href="https://www.gbif.org/occurrence/search?country=SE&taxon_key=${s.key}" target="_blank" rel="noopener"><i>${s.sci}</i></a>`).join(", ")}.`;
  forecast = initForecast({ counties: c, species: () => SP[st.sp], onDates: t => { $("dataDates").textContent = `Sighting counts fetched ${g.fetched}. ${t}`; } });
  backtest = initBacktest({ species: () => SP[st.sp] });
  if (st.layer === "kom") loadKommuner();
  render();
}).catch(e => { console.error(e); $("county").textContent = "Sighting data didn't load. Check your connection and reload."; });

if ("serviceWorker" in navigator && import.meta.env.PROD) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
