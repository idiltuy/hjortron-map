export const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
export const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
export const fmt = n => n.toLocaleString("en-US");
export const fmtD = d => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
export const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); });
export const dark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
};
// OpenMapTiles transportation classes that count as a road, track or path (map band + popup distance)
export const WAYS = ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "busway", "track", "path"];
