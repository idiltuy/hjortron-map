#!/usr/bin/env bash
# Wetland layer for the map's "Bog" toggle → public/data/wetlands.pmtiles
#
# Source: Naturvårdsverket, Nationella marktäckedata 2018 (NMD2018), basskikt, generalised, CC0.
#   https://geodata.naturvardsverket.se/nedladdning/marktacke/NMD2018/NMD2018_basskikt_generaliserad_Sverige_v1_0.zip
#   10 m GeoTIFF in SWEREF 99 TM. Classes used: 2 = open wetland, 121–128 = forest on wetland.
#
# Output: raster PMTiles (lossless WebP, zoom 5–12, about 20 m per pixel on the ground at zoom 12):
#   open wetland teal, forest on wetland the same teal at lower opacity, everything else transparent.
# The page reads it with the pmtiles protocol; popups sample the same tiles.
#
# Needs GDAL and pmtiles (brew install gdal pmtiles). Not run in CI: NMD is updated every ~5 years.
#   scripts/build-wetlands.sh /path/to/NMD2018_basskikt_generaliserad_Sverige_v1_0.zip [workdir]
set -euo pipefail
ZIP=${1:?path to the NMD2018 zip}
WORK=${2:-$(dirname "$ZIP")/work}
OUT=$(cd "$(dirname "$0")/.." && pwd)/public/data/wetlands.pmtiles
mkdir -p "$WORK"

TIF=$(unzip -Z1 "$ZIP" | grep -iE '\.tif$' | head -1)
# the GeoTIFF plus its world file and .aux (georeferencing); the .rde/.rrd overviews aren't needed
[ -f "$WORK/$TIF" ] || unzip -o -q "$ZIP" "$TIF" "${TIF%.tif}.tfw" "${TIF%.tif}.aux" -d "$WORK"
SRC="$WORK/$TIF"
gdalinfo "$SRC" | grep -E 'Size is|Coordinate System is|Pixel Size|Band 1' | head -5

# 1. classes → 1 open wetland, 2 forest on wetland, 0 other (nodata)
gdal_calc.py --quiet --overwrite -A "$SRC" --outfile="$WORK/wet_classes.tif" --type=Byte --NoDataValue=0 \
  --calc="(A==2)*1 + logical_and(A>=121, A<=128)*2" --co=COMPRESS=DEFLATE --co=TILED=YES --co=BIGTIFF=YES

# 2. to Web Mercator at zoom-12 resolution (38.2 m per Mercator pixel); "max" keeps small bogs visible
gdalwarp -q -overwrite -t_srs EPSG:3857 -tr 38.21851414258813 38.21851414258813 -tap -r max \
  -dstnodata 0 -co COMPRESS=DEFLATE -co TILED=YES -co BIGTIFF=YES -wo NUM_THREADS=ALL_CPUS -multi \
  "$WORK/wet_classes.tif" "$WORK/wet_3857.tif"

# 3. colour with alpha
cat > "$WORK/colors.txt" <<'EOF'
0 0 0 0 0
1 42 157 143 230
2 42 157 143 110
nv 0 0 0 0
EOF
gdaldem color-relief -q -alpha -nearest_color_entry -co COMPRESS=DEFLATE -co TILED=YES -co BIGTIFF=YES \
  "$WORK/wet_3857.tif" "$WORK/colors.txt" "$WORK/wet_rgba.tif"

# 4. tiles as lossless WebP (they hold only three values, so they compress very well):
#    zoom 10–12 keep any wetland pixel ("max") so small bogs stay visible; zoom 5–9 average,
#    which shows wetland density at the national view instead of solid teal.
rm -rf "$WORK/tiles"
gdal2tiles.py -q --xyz -z 10-12 -r max --tiledriver=WEBP --webp-lossless --processes=8 -w none "$WORK/wet_rgba.tif" "$WORK/tiles"
gdal2tiles.py -q --xyz -z 5-9 -r average --tiledriver=WEBP --webp-lossless --processes=8 -w none "$WORK/wet_rgba.tif" "$WORK/tiles"

# 5. pack into MBTiles (TMS row order), then PMTiles; must stay under GitHub's 100 MB file limit
rm -f "$WORK/wetlands.mbtiles"
python3 - "$WORK/tiles" "$WORK/wetlands.mbtiles" <<'PY'
import sqlite3, sys, pathlib
src, out = pathlib.Path(sys.argv[1]), sys.argv[2]
db = sqlite3.connect(out)
db.executescript("create table metadata (name text, value text); create table tiles (zoom_level integer, tile_column integer, tile_row integer, tile_data blob);")
for k, v in {"name": "NMD2018 wetlands", "format": "webp", "type": "overlay", "minzoom": "5", "maxzoom": "12",
             "bounds": "10.5,55.0,24.3,69.1", "attribution": "Nationella marktäckedata 2018, Naturvårdsverket (CC0)",
             "description": "Open wetland and forest on wetland from NMD2018"}.items():
    db.execute("insert into metadata values (?, ?)", (k, v))
for f in src.glob("*/*/*.webp"):
    z, x, y = int(f.parts[-3]), int(f.parts[-2]), int(f.stem)
    db.execute("insert into tiles values (?, ?, ?, ?)", (z, x, (1 << z) - 1 - y, f.read_bytes()))
db.commit()
PY
pmtiles convert "$WORK/wetlands.mbtiles" "$OUT"
ls -lh "$OUT"
