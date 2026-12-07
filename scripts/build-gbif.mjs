// Sighting counts from GBIF for the choropleths, rankings and season bars → public/data/gbif.json
//   species[id].county / .kommun  all records per GADM gid (country=SE)
//   species[id].month             human observations per calendar month (Jan..Dec)
//   totals.plants / .fungi        all Plantae / Fungi records per gid, the hotspot-index baseline
import { getJSON, writeJSON, OUT } from "./lib.mjs";
import { SP } from "../src/species.js";

const API = "https://api.gbif.org/v1/occurrence/search";
async function facet(params, field, limit = 400) {
  const q = new URLSearchParams({ country: "SE", limit: 0, facet: field, facetLimit: limit, ...params });
  const d = await getJSON(`${API}?${q}`);
  const out = {};
  for (const c of d.facets[0]?.counts ?? []) if (c.name.startsWith("SWE") || field === "month") out[c.name] = c.count;
  return { count: d.count, out };
}

const species = {};
for (const s of SP) {
  const county = await facet({ taxonKey: s.key }, "gadmLevel1Gid", 30);
  const kommun = await facet({ taxonKey: s.key }, "gadmLevel2Gid");
  const month = await facet({ taxonKey: s.key, basisOfRecord: "HUMAN_OBSERVATION" }, "month", 12);
  species[s.id] = {
    total: county.count,
    county: county.out,
    kommun: kommun.out,
    month: Array.from({ length: 12 }, (_, i) => month.out[i + 1] ?? 0),
  };
  console.log(`${s.id}: ${county.count} records, ${Object.keys(kommun.out).length} kommuner`);
}

const totals = {};
for (const [k, kingdomKey] of [["plants", 6], ["fungi", 5]]) {
  totals[k] = {
    county: (await facet({ kingdomKey }, "gadmLevel1Gid", 30)).out,
    kommun: (await facet({ kingdomKey }, "gadmLevel2Gid")).out,
  };
}

writeJSON(`${OUT}/gbif.json`, { fetched: new Date().toISOString().slice(0, 10), species, totals });
console.log("wrote gbif.json");
