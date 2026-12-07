// Growth forecast (ported from the prototype). Live mode reads wx-live.json (SMHI, updated daily by
// the weather Action) plus wx-outlook.json (MET Norway, 7 days); otherwise it replays wx2026.json.
import MODEL from "./model.js";
import { esc, fmtD, getJSON } from "./util.js";

// Simple equal-area-ish projection for the county SVG
function svgCounties(geo) {
  const k = 40, cos = Math.cos(62.5 * Math.PI / 180), P = ([lon, lat]) => [(lon - 10.5) * cos * k, (69.2 - lat) * k];
  const paths = geo.features.map(f => {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    const d = polys.map(p => p.map(r => "M" + r.map(c => P(c).map(v => v.toFixed(1)).join(",")).join("L") + "Z").join("")).join("");
    return `<path data-n="${esc(f.properties.name)}" d="${d}"><title>${esc(f.properties.name)}</title></path>`;
  }).join("");
  return { paths, viewBox: `-6 -6 ${(24.2 - 10.5) * cos * k + 12} ${(69.2 - 55.2) * k + 12}` };
}

export function initForecast({ counties, species, onDates }) {
  const $ = id => document.getElementById(id);
  const fmap = $("fmap"), fsl = $("fslider"), fplay = $("fplay");
  const g = svgCounties(counties);
  fmap.setAttribute("viewBox", g.viewBox); fmap.innerHTML = g.paths;
  const fpaths = [...fmap.querySelectorAll("path")], NAMES = fpaths.map(p => p.dataset.n);
  let W = null, live = false, today = 0, fi = 0, fcounty = "Västra Götaland", timer = null;

  const D0 = () => new Date(W.start + "T12:00:00");
  const dayOf = i => { const d = D0(); d.setDate(d.getDate() + i); return d; };
  const spId = () => species().id;
  const isFc = i => live && i > today;
  function gdd(c, i) { const t = W.temp[c]; let g = 0; for (let k = 0; k <= i; k++) { const d = dayOf(k); if (d.getMonth() >= 5 && t[k] != null) g += Math.max(0, t[k] - 5); } return g; }
  function fscore(c, i) {
    const id = spId();
    if (id === "hjortron") { if (D0().getMonth() > 5) return null; return Math.round(100 * MODEL.ripe(gdd(c, i))); }
    return MODEL.score(id, W.rain[c], W.temp[c], i, dayOf(i));
  }
  const word = v => v == null ? "—" : v >= 70 ? "Excellent" : v >= 50 ? "Good" : v >= 30 ? "Fair" : v >= 12 ? "Poor" : "Very unlikely";

  function drawChart(el, c, i) {
    const W2 = el.clientWidth, H = el.clientHeight; if (!W2) return;
    const n = Math.min(30, i + 1), a = i - n + 1, bw = W2 / n, rain = W.rain[c], ms = Math.max(20, ...rain.slice(a, i + 1).map(x => x || 0));
    let bars = "", pts = [], split = "";
    for (let k = 0; k < n; k++) {
      const r = rain[a + k] || 0, h = r / ms * (H - 30);
      bars += `<rect x="${(k * bw + 1).toFixed(1)}" y="${(H - 18 - h).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="#5b8fb9"${isFc(a + k) ? ' opacity=".45"' : ""}/>`;
      if (a + k === today + 1 && live) split = `<line x1="${(k * bw).toFixed(1)}" x2="${(k * bw).toFixed(1)}" y1="14" y2="${H - 18}" stroke="#3d5246" stroke-dasharray="3 3"/><text x="${(k * bw + 3).toFixed(1)}" y="24" font-size="10" fill="#3d5246">forecast</text>`;
      const s = fscore(c, a + k); if (s != null) pts.push(`${(k * bw + bw / 2).toFixed(1)},${(H - 18 - s / 100 * (H - 30)).toFixed(1)}`);
    }
    el.innerHTML = `<svg viewBox="0 0 ${W2} ${H}" aria-hidden="true">${bars}${split}${pts.length > 1 ? `<polyline points="${pts.join(" ")}" fill="none" stroke="#11291e" stroke-width="2.5" stroke-linejoin="round"/>` : ""}<text x="0" y="${H - 3}" font-size="11" fill="#3d5246">${fmtD(dayOf(a))}</text><text x="${W2}" y="${H - 3}" font-size="11" fill="#3d5246" text-anchor="end">${fmtD(dayOf(i))}</text><text x="0" y="11" font-size="11" fill="#3d5246">Daily rain (bars) · score (line)</text></svg>`;
  }

  function render() {
    if (!W) return;
    const s = species(), id = spId(), date = dayOf(fi);
    $("fdate").innerHTML = `${fmtD(date)}${isFc(fi) ? "<small>forecast</small>" : ""}`;
    const R = NAMES.map(c => ({ c, v: fscore(c, fi) }));
    const none = R.every(r => r.v == null);
    fpaths.forEach(p => { const r = R.find(x => x.c === p.dataset.n); p.style.fill = r.v == null ? "#24402f" : `color-mix(in oklab, ${s.c} ${Math.round(6 + r.v * .94)}%, #1d3a2b)`; p.classList.toggle("sel", p.dataset.n === fcounty); });
    $("fmsg").textContent = id === "hjortron" && none ? "Cloudberry ripeness is worked out from warmth since 1 June, so it needs the season to start in June."
      : live ? `Live: SMHI observations updated daily, June–October.${W.nFc ? " Days marked forecast use MET Norway's 7-day outlook." : ""}`
      : `Replay using SMHI observations from ${fmtD(D0())}–${fmtD(dayOf(W.rain[NAMES[0]].length - 1))} ${D0().getFullYear()}. Live daily updates start in June.`;
    const r = R.find(x => x.c === fcounty), rain = W.rain[fcounty];
    $("fcard").innerHTML = `<h3>${esc(fcounty)}</h3>
     <div class="fscore"><b>${r.v == null ? "—" : r.v}</b><span>${word(r.v)}</span></div>
     <div class="small" style="color:#3d5246">${esc(s.sv)} ${id === "hjortron" ? "ripeness" : "fruiting chance"}, ${fmtD(date)}${isFc(fi) ? " (forecast)" : ""}</div>
     <div class="fstats">${id === "hjortron" ? `<span>Warmth since 1 June: ${Math.round(gdd(fcounty, fi))} degree-days</span>` : `<span>Rain 3–16 days before: <b>${MODEL.rain14(rain, fi).toFixed(0)} mm</b></span><span>Past week: <b>${(MODEL.t7(W.temp[fcounty], fi) ?? 0).toFixed(1)}°C</b></span>`}</div>
     <div class="chart" id="fchart"></div>`;
    drawChart($("fchart"), fcounty, fi);
    const top = R.filter(x => x.v != null).sort((a, b) => b.v - a.v).slice(0, 5);
    $("ftop").innerHTML = top.length ? top.map(x => `<li><button data-n="${esc(x.c)}">${esc(x.c)}</button><span class="bar" style="width:${Math.max(3, x.v)}%"></span><span class="n">${x.v}</span></li>`).join("") : `<li style="display:block">No scores for this species and date.</li>`;
  }

  function setW(w, isLive, outlook) {
    live = isLive;
    W = { ...w, rain: { ...w.rain }, temp: { ...w.temp }, nFc: 0 };
    const n = W.rain[NAMES[0]].length;
    today = isLive ? (w.today ?? n - 1) : n - 1;
    // append the outlook if it starts the day after the last observed day
    const next = new Date(dayOf(today + 1).getTime() - dayOf(today + 1).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    if (isLive && outlook?.start === next) {
      for (const c of NAMES) { W.rain[c] = w.rain[c].slice(0, today + 1).concat(outlook.rain[c]); W.temp[c] = w.temp[c].slice(0, today + 1).concat(outlook.temp[c]); }
      W.nFc = outlook.rain[NAMES[0]].length;
    }
    const idx = (m, d) => Math.round((new Date(D0().getFullYear(), m, d, 12) - D0()) / 864e5);
    const lo = isLive ? Math.max(16, today - 45) : 16, hi = isLive ? today + W.nFc : n - 1;
    fsl.min = lo; fsl.max = hi;
    fi = isLive ? today : Math.min(hi, spId() === "hjortron" ? idx(7, 5) : idx(8, 16));
    fsl.value = fi;
    $("fbadge").lastChild.textContent = isLive ? `Live · updated ${fmtD(new Date(w.updated + "T12:00:00"))}` : `Replay of the ${D0().getFullYear()} season`;
    onDates(isLive ? `Weather updated ${w.updated}.` : `Forecast replays the ${D0().getFullYear()} season.`);
    render();
  }

  fsl.addEventListener("input", () => { fi = +fsl.value; render(); });
  fplay.addEventListener("click", () => {
    if (timer) { clearInterval(timer); timer = null; fplay.textContent = "▶"; return; }
    if (fi >= +fsl.max) fi = +fsl.min; fplay.textContent = "❚❚";
    timer = setInterval(() => { fi++; if (fi > +fsl.max) { clearInterval(timer); timer = null; fplay.textContent = "▶"; fi = +fsl.max; } fsl.value = fi; render(); }, 280);
  });
  fmap.addEventListener("click", e => { const p = e.target.closest("path"); if (!p) return; fcounty = p.dataset.n; render(); });
  $("ftop").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; fcounty = b.dataset.n; render(); });
  new ResizeObserver(() => { const el = $("fchart"); if (el && W) drawChart(el, fcounty, fi); }).observe($("fcard"));

  // live files only exist June – early November (the weather Action's season)
  const now = new Date(), inSeason = now.getMonth() >= 5 && (now.getMonth() <= 9 || (now.getMonth() === 10 && now.getDate() <= 5));
  const opt = url => inSeason ? getJSON(url).catch(() => null) : Promise.resolve(null);
  Promise.all([getJSON("data/wx2026.json"), opt("data/wx-live.json"), opt("data/wx-outlook.json")]).then(([rep, lv, out]) => {
    const fresh = lv && lv.updated && (Date.now() - new Date(lv.updated + "T12:00:00")) < 4 * 864e5;
    setW(fresh ? lv : rep, !!fresh, out);
  }).catch(() => { $("fmsg").textContent = "Weather data didn't load."; });

  return { render };
}
