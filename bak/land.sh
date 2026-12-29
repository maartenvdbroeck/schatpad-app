#!/bin/bash
# Haalt een land op bij Geofabrik en zet de wandelroutes klaar: bak/land.sh europe/belgium UITMAP
set -euo pipefail
land=$1; uit=$2; naam=$(basename "$land"); hier=$(dirname "$0")
curl -sSfL --retry 8 --retry-all-errors -o "$naam.pbf" "https://download.geofabrik.de/$land-latest.osm.pbf"
ls -la "$naam.pbf"; df -h . | tail -1
osmium tags-filter "$naam.pbf" r/route=foot,hiking,walking n/rwn_ref n/lwn_ref n/nwn_ref n/iwn_ref -o "$naam-routes.pbf" --overwrite --no-progress
osmium tags-filter "$naam.pbf" a/natural=wood,scrub,heath,grassland,wetland,dune,beach,sand,fell,bare_rock,scree,tundra,moor,shingle a/landuse=forest,recreation_ground a/leisure=nature_reserve,park \
  n/tourism=viewpoint n/amenity=toilets,bench n/railway=station,halt,tram_stop -o "$naam-vlakken.pbf" --overwrite --no-progress
wegen=()
if [ "$naam" = belgium ]; then osmium tags-filter "$naam.pbf" w/highway -o "$naam-wegen.pbf" --overwrite --no-progress; wegen=("$naam-wegen.pbf"); fi
rm "$naam.pbf"; ls -la "$naam"-*
python3 "$hier/bak.py" "$naam" "$naam-routes.pbf" "$naam-vlakken.pbf" "$uit" "${wegen[@]}"
rm "$naam"-*
