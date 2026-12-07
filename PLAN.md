# Hjortron & svamp map: rebuild plan

Source: the prototype recovered from the "Hjortron & svamp map" artifact (Dec 5), in
`current-version/` (index.html, kom.json, wx2026.json). `data-notes` was not recovered; see §8.

## 1. What carries over unchanged

- Design: colours, typography, section order (map → forecast → backtest → season → notes → spots), species chips.
- Copy, species notes, lookalike/safety warnings, the Giftinformationscentralen box, allemansrätten notes.
- `MODEL` (index.html lines 197–226) moves verbatim into `src/model.js` (it already has a `module.exports` hook).
  A unit test checks that every score from the port matches the prototype's on wx2026.json.
- GBIF taxon keys: hjortron 2998290, kantarell 5249504, trattkantarell 2554536, karljohan 5954958, svart trumpetsvamp 2554662.
- State in localStorage (species, measure); forecast word scale (Excellent…Very unlikely).

## 2. CORS check (done 7 Dec 2026, Origin header from a github.io page)

| API | Browser OK? | Where it runs |
|---|---|---|
| GBIF occurrence search `api.gbif.org/v1/occurrence/search` | ✅ `ACAO: *` | browser (points + popups) |
| GBIF v2 maps `api.gbif.org/v2/map/.../{z}/{x}/{y}.mvt` / `.png` | ✅ `ACAO: *` | browser (hex/density tiles) |
| GBIF facets (counts per county/kommun) | ✅ | **build step** anyway: fewer requests on a phone, and the hotspot index needs totals |
| SMHI metobs | ✅ `ACAO: *` | **Action** (needs merging, station fallback and history) |
| MET Norway Locationforecast | ✅ `ACAO: *`, but browsers can't set a custom User-Agent | **Action** (as you asked; also keeps us within MET's terms) |
| OSM / OpenFreeMap tiles | ✅ | browser |
| Lantmäteriet open topo WMTS | ❌ 503 without a token. Needs a Geotorget account | not used unless you create a key (§8) |

So nothing is blocked. The browser calls only GBIF and the map tiles. Everything else is static JSON produced by the build or the Action.

## 3. Stack and layout

- **Vite + vanilla JS** (no framework; the prototype is already vanilla and about 450 lines).
- **MapLibre GL JS**: it reads GBIF's vector hex tiles natively, handles pinch and rotate well on phones, and can show the county/kommun choropleths as GeoJSON layers.
  It is lazy-loaded so the first screen paints before the about 220 KB gz library arrives.
- Basemap: **OpenFreeMap** "liberty" vector style (OSM data, no key, no usage cap). Plain OSM raster tiles are the fallback, since OSM's tile policy discourages heavy app use.
- Output is static `dist/`, deployed to GitHub Pages via Actions.

```
hjortron-map/
  index.html                 page shell, prototype markup and CSS
  src/main.js                state, chips, cards, rankings (from prototype)
  src/map.js                 MapLibre map, GBIF layers, choropleths, popups
  src/forecast.js            slider/replay/live/outlook (from prototype)
  src/backtest.js            charts (from prototype), reads built data
  src/model.js               MODEL, verbatim
  src/species.js             SP array: notes, colours, keys
  scripts/build-gbif.mjs     counts per county/kommun/month + totals → public/data/gbif.json
  scripts/build-backtest.mjs 2026 sightings × model by region/fortnight → public/data/backtest.json
  scripts/build-bounds.mjs   county + kommun GeoJSON (simplified) → public/data/bounds.json
  scripts/fetch-weather.mjs  SMHI + MET → public/data/wx-live.json, wx-outlook.json
  data/stations.json         county → SMHI rain + temp station IDs and coordinates
  test/model.test.js         port matches prototype; backtest correlation reproduced
  .github/workflows/deploy.yml   build + Pages deploy (on push, weekly cron)
  .github/workflows/weather.yml  daily Jun–Oct, commits wx-live.json
```

## 4. Map (goal 1 + 2)

- **Low zoom (≤ 8):** GBIF v2 `density` vector tiles with `bin=hex`, `taxonKey`, `country=SE`, coloured by count in the species colour. Tapping a hex shows its count.
- **High zoom (≥ 9):** GBIF occurrence search for the visible bounding box (`decimalLatitude/decimalLongitude` ranges, `hasCoordinate=true`, `hasGeospatialIssue=false`, up to 300, debounced on move).
  Points are drawn as circles. Tapping one opens a popup with the **date, locality name and coordinate uncertainty** (shown as a radius ring when present) and a link to the GBIF record.
  If there are more than 300 hits, a "zoom in to see all N" banner appears.
- **Optional choropleth layers** (toggle): county or kommun polygons filled by the selected measure (**hotspot index**, **per 1,000 km²**, **raw**), with the existing county card and "Best counties" ranking beside the map.
  - Hotspot index = (species ÷ all Plantae records in county for hjortron, or ÷ all Fungi for mushrooms) ÷ the national ratio, as in the prototype's `rows()`.
  - Counts come from GBIF facets on `gadmLevel1Gid` / `gadmLevel2Gid` (the prototype's counts are already keyed by GADM gid), recomputed at build time. Totals come from `kingdomKey=6` / `5`.
  - Kommun choropleth includes all 290 kommuner. Areas are computed from the polygons.
- **Thumb use:** a bottom sheet holds the species chips, layer toggle and measure toggle. The map takes the full screen with a collapsible sheet over it. A "locate me" button sits at bottom right; the browser asks for location permission. Tap targets are ≥ 44 px, and nothing important sits at the top edge.

## 5. Growth forecast (goal 3)

- **weather.yml:** cron daily at 05:30 UTC, Jun 1 – Oct 31, plus manual `workflow_dispatch`.
  1. For each county in `data/stations.json`, fetch SMHI parameter 5 (daily rain) and 2 (daily mean temp), period `latest-months`.
  2. If a station fails or has gaps, fill from the nearest working station (haversine on station coordinates). The file records which station filled which county.
  3. **Merge into the existing season file** instead of overwriting it. `latest-months` only reaches about 4 months back, so by October we'd otherwise lose June, which the cloudberry ripeness model needs.
  4. Write `public/data/wx-live.json` in the wx2026.json format (`start`, `rain`, `temp`, `note`) plus `updated` and `today`. Start is 1 June.
  5. Fetch MET Locationforecast compact for each county centroid, with a User-Agent that names the site and a contact address. Aggregate to daily rain sum and mean temp for the next 7 days → `wx-outlook.json`.
  6. Commit only if something changed. The commit triggers the Pages deploy.
- **Page:** live mode when wx-live.json is under 4 days old (prototype logic). The slider extends 7 days into the outlook, and those days are drawn hatched and labelled "forecast".
  Out of season it replays autumn 2026 from wx2026.json, as now.
- GitHub disables scheduled workflows after 60 days without repo activity. The weekly GBIF rebuild in deploy.yml commits refreshed counts, which keeps the repo active through winter so the June schedule still fires.

## 6. Backtest (goal 4)

`build-backtest.mjs` queries GBIF for 2026 records per species × county × fortnight (the prototype's six fortnights, 1 Aug–31 Oct). It scores the same windows with `model.js` on the weather file, then writes the bars, lines and **both correlations** (model vs. seasonal-calendar baseline) to backtest.json.
The page text reads its numbers from that file instead of the hardcoded "0.76 / 0.56". It also reports the record count, since 2026 data is still being uploaded to GBIF.

## 7. Credits (goal 7)

Footer and an "About the data" section:
- GBIF: "GBIF.org (2026) Occurrence data, filtered to Sweden and the five taxa, https://doi.org/10.15468/dl.xxxxx". See §8 for how we get a real DOI.
- Artportalen / SLU Artdatabanken (the source of most Swedish GBIF records), SMHI open data (CC BY 4.0), MET Norway (CC BY 4.0, Norwegian Meteorological Institute), © OpenStreetMap contributors (ODbL) + OpenFreeMap, plus Lantmäteriet if used.

## 8. Decisions I need from you (my default in bold)

1. **GBIF DOI:** a real DOI needs a GBIF account, to either make a download or register a "derived dataset". I can script it, but you'd need to create the account (free).
   **Default: launch with the GBIF search-URL citation plus a TODO, and add the DOI once you have an account.**
2. **Boundaries for the choropleths:** GADM's licence forbids redistribution, so we can't reuse its polygons on a public site.
   **Default: build them from OSM admin boundaries (Overpass, admin_level 4 and 7), simplified with mapshaper.** The prototype's kom.json is SVG-projected and can't go on a real map.
3. **Lantmäteriet tiles:** these need a Geotorget account and API key. **Default: OSM/OpenFreeMap only for now.** Topo can be added as a second basemap later.
4. **SMHI stations** (data-notes lost): **Default: one active station per county for rain and one for temperature**, picked by script (active, nearest the county's population centre or forest centroid) and written to `data/stations.json` for you to review.
5. **Backfill 2026 weather:** SMHI's corrected archive now covers June–July 2026. **Default: regenerate wx2026.json from 1 June using the same stations.** That makes the cloudberry replay and backtest work, which the prototype couldn't do.
   The old file is kept for the model-port test.
6. **Hosting:** **GitHub Pages** with a new public repo. I'll ask before creating it.

## 9. Build and test order

1. Scaffold Vite. Port the markup, CSS and `MODEL`, then run the model-port test (no network).
2. Write the station picker and weather script, and run it locally into `public/data/`.
3. Write the GBIF, bounds and backtest build scripts, run them, and commit the generated JSON.
4. Build the map: hex tiles → points → popups → choropleths → bottom sheet.
5. Wire the forecast to live, outlook and replay; wire the backtest to the built data.
6. Run `vite dev`, then check in the built-in browser at 375×812 (phone) and desktop:
   one-thumb reach, pan/zoom, popups, layer toggles, slider, offline-ish load (cached shell), and a Lighthouse mobile pass (target LCP < 2.5 s on throttled 4G).
7. Run `vite build` + `vite preview` and check again.
8. **Stop and ask** before creating the GitHub repo, enabling Pages, or creating any accounts.
