// The zoomable map: GBIF hex bins when zoomed out, single GBIF sightings with popups when zoomed in,
// and optional län / kommun choropleths. MapLibre is loaded on demand so the page paints first.
import { Protocol, PMTiles } from "pmtiles";
import { esc, fmt, dark, WAYS } from "./util.js";

const SWEDEN = [[10.6, 55.2], [24.2, 69.1]];
const POINTS_FROM = 9;   // zoom where hexagons give way to single sightings
const PAGE = 300;        // GBIF search page size
// Satellite: EOxCloudless (Sentinel-2), CC BY-NC-SA 4.0 for non-commercial use; the credit must stay visible on the map
const SAT_YEAR = 2025;
const SAT_CREDIT = `Satellite: <a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data ${SAT_YEAR})`;
const hexUrl = (key, year) => `https://api.gbif.org/v2/map/occurrence/density/{z}/{x}/{y}.mvt?srs=EPSG:3857&taxonKey=${key}&country=SE&bin=hex&hexPerTile=64${year ? `&year=${year}` : ""}`;

export async function initMap(el, { onPick, status, first }) {
  const [{ default: ml }] = await Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]);
  const isDark = dark(), land = isDark ? "#1d2b24" : "#e9ece4", edge = isDark ? "#0f1a15" : "#ffffff";
  const map = new ml.Map({
    container: el,
    style: `https://tiles.openfreemap.org/styles/${isDark ? "dark" : "liberty"}`,
    bounds: SWEDEN, fitBoundsOptions: { padding: 16 },
    attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    maxBounds: [[0, 50], [36, 72]],
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new ml.AttributionControl({ compact: true, customAttribution: 'Sightings <a href="https://www.gbif.org/" target="_blank">GBIF.org</a>' }), "bottom-left");
  map.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-right");
  map.addControl(new ml.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, fitBoundsOptions: { maxZoom: 12 } }), "bottom-right");
  await new Promise(r => map.on("load", r));
  el.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"); // start collapsed
  // the status pill would cover the top of a popup
  const pill = document.querySelector(".mstatus");
  const watch = pp => { pill.hidden = true; pp.on("close", () => { pill.hidden = false; }); return pp; };

  const empty = { type: "FeatureCollection", features: [] };
  // basemap labels sit above our fills
  const below = map.getStyle().layers.find(l => l.type === "symbol")?.id;
  const color = first.c;
  // hexagons: species colour, more opaque with more sightings (log scale, 1 … ~2,000)
  // swapping the whole source (not setTiles) avoids MapLibre logging aborted tile requests
  const addHex = (key, c, visible = true, year = null) => {
    map.addSource("hex", { type: "vector", tiles: [hexUrl(key, year)], maxzoom: 12 });
    map.addLayer({ id: "hex", type: "fill", source: "hex", "source-layer": "occurrence", maxzoom: POINTS_FROM, layout: { visibility: visible ? "visible" : "none" },
      paint: { "fill-color": c, "fill-opacity": ["interpolate", ["linear"], ["ln", ["get", "total"]], 0, 0.22, 7.5, 0.92], "fill-outline-color": edge } }, below);
  };
  addHex(first.key, color);
  for (const k of ["lan", "kom"]) {
    map.addSource(k, { type: "geojson", data: empty });
    map.addLayer({ id: `${k}-fill`, type: "fill", source: k, layout: { visibility: "none" },
      paint: { "fill-color": ["interpolate", ["linear"], ["get", "t"], 0, land, 1, color], "fill-opacity": 0.82 } }, below);
    map.addLayer({ id: `${k}-line`, type: "line", source: k, layout: { visibility: "none" },
      paint: { "line-color": edge, "line-width": k === "lan" ? 1.2 : 0.5 } }, below);
    map.addLayer({ id: `${k}-sel`, type: "line", source: k, layout: { visibility: "none" }, filter: ["==", ["get", "name"], ""],
      paint: { "line-color": isDark ? "#e9efe9" : "#18231d", "line-width": 3 } });
  }
  // Optional overlays, each with a toggle button: satellite imagery, mapped wetlands (where
  // cloudberries grow) and roads, tracks and footpaths highlighted (spots near them get picked
  // first). They sit under the sightings and place names.
  const saved = k => { try { return localStorage.getItem(`forage-${k}`) === "1"; } catch (e) { return false; } };
  const on = { sat: saved("sat"), bog: saved("bog"), road: saved("road") };
  const vis = k => on[k] ? "visible" : "none";
  map.addSource("sat", { type: "raster", tileSize: 256, maxzoom: 14,
    tiles: [`https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-${SAT_YEAR}_3857/default/g/{z}/{y}/{x}.jpg`] });
  map.addLayer({ id: "sat", type: "raster", source: "sat", layout: { visibility: vis("sat") } }, "hex");
  // wetlands from Naturvårdsverket's land-cover map (NMD2018, CC0), prebuilt by scripts/build-wetlands.sh
  const protocol = new Protocol();
  ml.addProtocol("pmtiles", protocol.tile);
  const wetArchive = new PMTiles(new URL("data/wetlands.pmtiles", location.href).href);
  protocol.add(wetArchive);
  map.addSource("wet", { type: "raster", url: `pmtiles://${wetArchive.source.getKey()}`, tileSize: 256 });
  map.addLayer({ id: "bog", type: "raster", source: "wet", layout: { visibility: vis("bog") }, paint: { "raster-opacity": 0.85 } }, "hex");
  // roads, tracks and paths drawn bold with a soft halo (a true 200 m buffer drawn as a very wide line breaks up into spikes)
  const ways = ["all", ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false], ["match", ["get", "class"], WAYS, true, false]];
  for (const [id, w, o] of [["road-halo", [11, 4, 16, 16], 0.25], ["road", [11, 1.2, 16, 3.5], 0.95]])
    map.addLayer({ id, type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 11, filter: ways,
      layout: { visibility: vis("road"), "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#c2410c", "line-opacity": o, "line-width": ["interpolate", ["linear"], ["zoom"], ...w] } }, "hex");
  const LAYERS = { sat: ["sat"], bog: ["bog"], road: ["road-halo", "road"] };
  const notes = Object.assign(document.createElement("div"), { className: "mapnotes" });
  const note = (k, html) => notes.appendChild(Object.assign(document.createElement("div"), { innerHTML: html, hidden: !on[k] }));
  const keys = {
    road: note("road", '<i style="background:#c2410c"></i>Roads, forest tracks and footpaths (paths show when zoomed in)'),
    bog: note("bog", '<i style="background:#2a9d8f"></i>Open wetland; paler: forest on wetland (Naturvårdsverket land-cover map)'),
    sat: note("sat", SAT_CREDIT),
  };
  el.appendChild(notes);
  const LABEL = { sat: ["Sat", "satellite imagery"], bog: ["Bog", "mapped wetlands"], road: ["Paths", "roads, tracks and footpaths"] };
  class Toggles {
    onAdd() {
      this.c = Object.assign(document.createElement("div"), { className: "maplibregl-ctrl maplibregl-ctrl-group" });
      for (const k of Object.keys(LABEL)) {
        const b = Object.assign(document.createElement("button"), { type: "button", className: `tbtn ${k}btn`, textContent: LABEL[k][0] });
        const paint = () => { b.title = b.ariaLabel = `${on[k] ? "Hide" : "Show"} ${LABEL[k][1]}`; b.setAttribute("aria-pressed", on[k]); };
        b.onclick = () => {
          on[k] = !on[k]; paint(); keys[k].hidden = !on[k];
          for (const id of LAYERS[k]) map.setLayoutProperty(id, "visibility", vis(k));
          try { localStorage.setItem(`forage-${k}`, on[k] ? "1" : "0"); } catch (e) {}
        };
        paint(); this.c.appendChild(b);
      }
      return this.c;
    }
    onRemove() { this.c.remove(); }
  }
  map.addControl(new Toggles(), "bottom-right");
  map.addSource("unc", { type: "geojson", data: empty });
  map.addLayer({ id: "unc", type: "fill", source: "unc", paint: { "fill-color": color, "fill-opacity": 0.15, "fill-outline-color": color } });
  map.addSource("pts", { type: "geojson", data: empty });
  map.addLayer({ id: "pts", type: "circle", source: "pts", minzoom: POINTS_FROM,
    paint: { "circle-color": color, "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 5, 14, 8], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } });

  if (import.meta.env.DEV) window.__map = map;
  let st = { key: first.key, id: first.id, c: first.c, year: null, layer: "pts" }, ctl = null, popup = null, fetched = "";

  // ---- single sightings from the GBIF occurrence search ----
  async function loadPoints() {
    if (st.layer !== "pts") return;
    if (map.getZoom() < POINTS_FROM) { status("Zoom in to see single sightings"); return; }
    const b = map.getBounds(), f = n => n.toFixed(4);
    const q = new URLSearchParams({ taxonKey: st.key, country: "SE", hasCoordinate: true, hasGeospatialIssue: false, limit: PAGE,
      decimalLatitude: `${f(b.getSouth())},${f(b.getNorth())}`, decimalLongitude: `${f(b.getWest())},${f(b.getEast())}` });
    if (st.year) q.set("year", st.year);
    if (q.toString() === fetched) return;
    ctl?.abort(); ctl = new AbortController();
    status("Loading sightings…");
    try {
      const d = await (await fetch(`https://api.gbif.org/v1/occurrence/search?${q}`, { signal: ctl.signal })).json();
      fetched = q.toString();
      map.getSource("pts").setData({ type: "FeatureCollection", features: d.results.map(r => ({
        type: "Feature", geometry: { type: "Point", coordinates: [r.decimalLongitude, r.decimalLatitude] },
        properties: { key: r.key, date: r.eventDate ?? "", place: r.locality || r.municipality || r.county || "", kommun: r.municipality || r.gadm?.level2?.name || "", unc: r.coordinateUncertaintyInMeters ?? null, basis: r.basisOfRecord } })) });
      const when = st.year ? ` from ${st.year}` : "";
      status(d.count === 0 ? `No sightings${when} in view` : d.count > d.results.length ? `Showing ${fmt(d.results.length)} of ${fmt(d.count)} sightings${when} — zoom in for all` : `${fmt(d.count)} sighting${d.count > 1 ? "s" : ""}${when} in view`);
    } catch (e) { if (e.name !== "AbortError") status("Couldn't reach GBIF — check your connection"); }
  }
  map.on("moveend", loadPoints);
  loadPoints();

  const dateText = s => {
    const [a, b] = s.split("/"), d = x => new Date(x.slice(0, 10) + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    if (!a) return "Date not given";
    return b && b.slice(0, 10) !== a.slice(0, 10) ? `${d(a)} – ${d(b)}` : d(a);
  };
  const ring = ([lon, lat], m) => ({ type: "Feature", geometry: { type: "Polygon", coordinates: [Array.from({ length: 49 }, (_, i) => {
    const a = (i / 48) * 2 * Math.PI;
    return [lon + (m * Math.cos(a)) / (111320 * Math.cos((lat * Math.PI) / 180)), lat + (m * Math.sin(a)) / 110540];
  })] } });

  // ---- taps: a 44 px box so a thumb finds small dots ----
  map.on("click", e => {
    const p = e.point, box = [[p.x - 22, p.y - 22], [p.x + 22, p.y + 22]];
    popup?.remove(); map.getSource("unc").setData(empty);
    if (st.layer === "pts") {
      const pt = map.queryRenderedFeatures(box, { layers: ["pts"] })[0];
      if (pt) {
        const r = pt.properties, at = pt.geometry.coordinates;
        if (r.unc) map.getSource("unc").setData(ring(at, r.unc));
        popup = watch(new ml.Popup({ offset: 12, maxWidth: "260px" })).setLngLat(at).setHTML(`<div class="pop">
          <b>${esc(dateText(r.date))}</b>
          <span>${esc(r.place || "No place name given")}${r.kommun && r.kommun !== r.place ? `, ${esc(r.kommun)}` : ""}</span>
          <span>${r.unc ? `Accurate to about ${fmt(Math.round(r.unc))} m (shaded circle)` : "Accuracy not given"}</span>
          <span class="near">Checking nearby roads${st.id === "hjortron" ? " and wetlands" : ""}…</span>
          <a href="https://www.gbif.org/occurrence/${r.key}" target="_blank" rel="noopener">Record on GBIF →</a></div>`).addTo(map);
        popup.on("close", () => map.getSource("unc").setData(empty));
        const near = popup.getElement().querySelector(".near"), tiles = map.getSource("openmaptiles")?.tiles?.[0], bog = st.id === "hjortron";
        if (!tiles && !bog) near.remove();
        else import("./nearby.js").then(m => m.nearby(tiles, at, bog ? wetArchive : null).then(n => {
          near.innerHTML = `${esc(m.roadText(n.road))}${bog ? `<br>${esc(m.wetText(n.wetland))}` : ""}`;
        })).catch(() => near.remove());
        return;
      }
      const hx = map.queryRenderedFeatures(p, { layers: ["hex"] })[0];
      if (hx) popup = watch(new ml.Popup({ offset: 4 })).setLngLat(e.lngLat).setHTML(`<div class="pop"><b>${fmt(hx.properties.total)} sightings</b><span>in this hexagon. Zoom in to see each one.</span></div>`).addTo(map);
      return;
    }
    const f = map.queryRenderedFeatures(p, { layers: [`${st.layer}-fill`] })[0];
    if (f) onPick(st.layer, f.properties.name);
  });

  const bboxOf = geom => {
    let b = [180, 90, -180, -90];
    (function walk(c) { if (typeof c[0] === "number") b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]; else c.forEach(walk); })(geom.coordinates);
    return [[b[0], b[1]], [b[2], b[3]]];
  };
  const data = { lan: null, kom: null };
  const pad = () => ({ top: 50, bottom: 40, left: 20, right: 64 });

  const swapHex = () => { map.removeLayer("hex"); map.removeSource("hex"); addHex(st.key, st.c, st.layer === "pts", st.year); };

  return {
    // year: only show sightings from that year (null = all years)
    setYear(year) {
      if (st.year === year) return;
      st.year = year; fetched = "";
      swapHex();
      popup?.remove();
      map.getSource("pts").setData(empty);
      loadPoints();
    },
    setSpecies(s) {
      if (st.key === s.key) return;
      st.key = s.key; st.id = s.id; st.c = s.c; fetched = "";
      swapHex();
      map.setPaintProperty("unc", "fill-color", s.c);
      map.setPaintProperty("pts", "circle-color", s.c);
      for (const k of ["lan", "kom"]) map.setPaintProperty(`${k}-fill`, "fill-color", ["interpolate", ["linear"], ["get", "t"], 0, land, 1, s.c]);
      popup?.remove();
      map.getSource("pts").setData(empty);
      loadPoints();
    },
    setLayer(layer) {
      if (st.layer === layer) return;
      st.layer = layer;
      const vis = (ids, on) => ids.forEach(id => map.setLayoutProperty(id, "visibility", on ? "visible" : "none"));
      vis(["hex", "pts", "unc"], layer === "pts");
      for (const k of ["lan", "kom"]) vis([`${k}-fill`, `${k}-line`, `${k}-sel`], layer === k);
      popup?.remove();
      if (layer === "pts") { fetched = ""; loadPoints(); } else status("");
    },
    // geo: FeatureCollection with properties.name; t: name → 0..1 shade
    setValues(kind, geo, t) {
      data[kind] = geo;
      map.getSource(kind).setData({ type: "FeatureCollection", features: geo.features.map(f => ({ ...f, properties: { ...f.properties, t: t[f.properties.name] ?? 0 } })) });
    },
    select(kind, name) { map.setFilter(`${kind}-sel`, ["==", ["get", "name"], name ?? ""]); },
    fitTo(kind, name) {
      const f = data[kind]?.features.find(x => x.properties.name === name);
      if (f) map.fitBounds(bboxOf(f.geometry), { padding: pad(), maxZoom: 11 });
    },
    fitSweden() { map.fitBounds(SWEDEN, { padding: 16 }); },
    resize() { map.resize(); },
  };
}
