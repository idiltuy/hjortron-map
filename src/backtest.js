// "Did it work?" — draws public/data/backtest.json, built by scripts/build-backtest.mjs.
import { esc, fmt, getJSON } from "./util.js";

export function initBacktest({ species }) {
  const P = document.getElementById("btP"), box = document.getElementById("mults");
  let B = null;
  const ro = new ResizeObserver(es => es.forEach(e => e.target._draw?.()));

  function render() {
    if (!B) return;
    const s = species(), r = B.species[s.id];
    document.getElementById("btT").textContent = `Did it work? Testing against ${B.year}`;
    ro.disconnect(); box.innerHTML = "";
    if (!r?.enough) {
      P.textContent = `Too few ${s.sv.toLowerCase()} reports in ${B.year} (${r ? fmt(r.total) : 0}) to test fairly. Pick kantarell, trattkantarell or karljohan to see how the model did.`;
      return;
    }
    const m = B.mushrooms;
    P.textContent = s.id === "hjortron"
      ? `Bars show when people reported cloudberries in each region in ${B.year}. The line is the model's ripeness score, worked out from warmth since 1 June. They line up with a correlation of ${r.r}, but the usual seasonal calendar alone does better (${r.rSeason}), so treat the ripeness score as a rough guide. These are real counts (${fmt(r.total)} records), still being uploaded to GBIF.`
      : `Bars show when people actually reported finds in each region. The line shows the model's average score over the same half-month, worked out from weather alone. For ${s.sv.toLowerCase()} the two line up with a correlation of ${r.r}; the usual seasonal calendar alone gets ${r.rSeason}. Across the ${m.n} mushrooms with enough reports, the model scores ${m.r} against ${m.rSeason} for the calendar. These are real ${B.year} counts (${fmt(r.total)} for this species), still being uploaded to GBIF, so they're on the small side.`;
    box.innerHTML = B.regions.map(g => `<div class="mult"><h3>${esc(g)}</h3><div class="chart" data-g="${esc(g)}"></div></div>`).join("");
    box.querySelectorAll(".chart").forEach(el => {
      const { obs, model } = r.panels[el.dataset.g], n = obs.length;
      el._draw = () => {
        const w = el.clientWidth, h = el.clientHeight; if (!w) return;
        const mo = Math.max(1, ...obs), mm = Math.max(1, ...model), bw = w / n;
        const bars = obs.map((o, k) => { const bh = o / mo * (h - 34); return `<rect x="${k * bw + 2}" y="${h - 20 - bh}" width="${bw - 4}" height="${bh}" rx="2" fill="${s.c}" opacity=".45"/><text x="${k * bw + bw / 2}" y="${h - 23 - bh}" font-size="11" text-anchor="middle" fill="currentColor">${o}</text>`; }).join("");
        const pts = model.map((v, k) => `${k * bw + bw / 2},${h - 20 - v / mm * (h - 34)}`).join(" ");
        const step = w < 340 ? 2 : 1;
        el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" style="color:var(--mut)">${bars}<polyline points="${pts}" fill="none" stroke="var(--ink)" stroke-width="2.5"/>${B.fortnights.map((f, k) => k % step ? "" : `<text x="${k * bw + bw / 2}" y="${h - 4}" font-size="11" text-anchor="middle" fill="currentColor">${f.label}</text>`).join("")}</svg>`;
      };
      el._draw(); ro.observe(el);
    });
  }

  getJSON("data/backtest.json").then(j => { B = j; render(); }).catch(() => { P.textContent = "Backtest data didn't load."; });
  return { render };
}
