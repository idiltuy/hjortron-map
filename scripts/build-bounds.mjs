// County (län) and kommun polygons for the choropleth layers.
// Source: geoBoundaries SWE ADM1 (CC BY 3.0) and ADM2 (CC0). Each feature is tagged with the
// GADM gid GBIF uses, so sighting facets can be joined by id instead of by name.
// Writes public/data/counties.geojson and public/data/kommuner.geojson.
import fs from "node:fs";
import mapshaper from "mapshaper";
import { GID, getJSON, OUT } from "./lib.mjs";

const SNAP = "https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/SWE";
const adm1 = await getJSON(`${SNAP}/ADM1/geoBoundaries-SWE-ADM1_simplified.geojson`);
const adm2 = await getJSON(`${SNAP}/ADM2/geoBoundaries-SWE-ADM2_simplified.geojson`);

// "Västra Götalands län" → "Västra Götaland", matched against the prototype's 21 names
const names = Object.values(GID).sort((a, b) => b.length - a.length);
for (const f of adm1.features) {
  const raw = f.properties.shapeName;
  const name = names.find(n => raw.startsWith(n));
  if (!name) throw new Error(`Unknown county ${raw}`);
  const g = +Object.keys(GID).find(k => GID[k] === name);
  f.properties = { name, gid: `SWE.${g}_1` };
}

// GADM level-2 ids per county, from GBIF's gazetteer
// geoBoundaries uses a few English or short names
const ALIAS = { gothenburg: "göteborg", malungsälen: "malung" };
const norm = s => { const k = s.toLowerCase().replace(/[^a-zåäö]/g, ""); return ALIAS[k] ?? k; };
const gadm2 = {};
for (const g of Object.keys(GID)) {
  for (const s of await getJSON(`https://api.gbif.org/v1/geocode/gadm/SWE.${g}_1/subdivisions`))
    gadm2[norm(s.name)] = s.id;
}

const out = await mapshaper.applyCommands(
  `-i adm1.json adm2.json combine-files
   -target adm2 -each 'name=shapeName; delete shapeName; delete shapeISO; delete shapeID; delete shapeGroup; delete shapeType'
   -target adm1,adm2 -each 'area=Math.round(this.area/1e6)'
   -simplify 30% keep-shapes target=*
   -target adm1 -o counties.geojson precision=0.0001
   -target adm2 -o kommuner.geojson precision=0.0001`,
  { "adm1.json": adm1, "adm2.json": adm2 }
);

const kom = JSON.parse(out["kommuner.geojson"]);
const missing = [];
for (const f of kom.features) {
  if (f.properties.name === "Gothenburg") f.properties.name = "Göteborg";
  f.properties.gid = gadm2[norm(f.properties.name)] ?? null;
  if (!f.properties.gid) missing.push(f.properties.name);
  else f.properties.lan = GID[f.properties.gid.split(".")[1]]; // SWE.<county>.<n>_1
}
if (missing.length) console.warn(`No GADM id for: ${missing.join(", ")}`);

fs.writeFileSync(`${OUT}/counties.geojson`, out["counties.geojson"]);
fs.writeFileSync(`${OUT}/kommuner.geojson`, JSON.stringify(kom));
const size = f => (fs.statSync(`${OUT}/${f}`).size / 1024).toFixed(0) + " KB";
console.log(`counties: 21 (${size("counties.geojson")}), kommuner: ${kom.features.length} (${size("kommuner.geojson")}), unmatched: ${missing.length}`);
