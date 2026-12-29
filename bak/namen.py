"""Maakt gebieden/namen/xxx.json: plaatsnamen om te zoeken, verdeeld per eerste drie letters van elk woord.
Bron: Overture Maps, divisions (OpenStreetMap en geoBoundaries, ODbL). Gebruik: python3 bak/namen.py doelmap
Elke regel: [naam, waar, land, lon, lat, gewicht]. De app zoekt hierin zelf, dus wat je typt gaat naar geen enkele zoekdienst."""
import json, math, os, re, sys, unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import shapely
from pyarrow import fs

OVERTURE = "2026-12-16.0"
ALLES = ["BE", "NL", "LU", "FR", "DE"]  # hier ook dorpen, gehuchten en wijken; elders alleen steden
KLASSE = {"city": 60, "town": 50, "village": 40, "hamlet": 30}
WIJK = {"macrohood": 25, "neighborhood": 20, "microhood": 15}
TALEN = {"BE": ("nl", "fr", "de"), "LU": ("nl", "fr", "de", "lb")}
PROVINCIE = {"BE": "county", "NL": "region", "FR": "county", "DE": "region"}
# gelijk houden met STOP in plaatsen.js
STOP = {"sint", "saint", "sainte", "sankt", "san", "santa", "st", "ste", "de", "den", "der", "die", "das", "het", "la", "le", "les", "aan", "am", "an", "in", "im", "op", "sur", "sous", "en", "et", "du", "des", "van", "von", "bei", "ob", "do", "da", "el", "los", "las", "of", "the"}


def norm(t):
    t = unicodedata.normalize("NFD", t.lower().replace("ß", "ss").replace("œ", "oe").replace("æ", "ae").replace("ø", "o").replace("ł", "l"))
    return [w for w in re.split(r"[^a-z0-9]+", "".join(c for c in t if not unicodedata.combining(c))) if w]


def lees():
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", proxy_options=os.environ.get("HTTPS_PROXY"))
    basis = f"overturemaps-us-west-2/release/{OVERTURE}/theme=divisions/type=division/"
    kolommen = ["geometry", "names", "subtype", "class", "country", "population", "hierarchies"]
    for pad in [f.path for f in s3.get_file_info(fs.FileSelector(basis)) if f.path.endswith(".parquet")]:
        def groep(i, pad=pad):
            t = pq.ParquetFile(pad, filesystem=s3).read_row_group(i, columns=kolommen)
            hier = pc.is_in(t["country"], value_set=pa.array(ALLES))
            stad = pc.fill_null(pc.is_in(t["class"], value_set=pa.array(["city", "town"])), False)
            return t.filter(pc.or_(hier, stad)).to_pylist()
        with ThreadPoolExecutor(8) as ex:
            for deel in ex.map(groep, range(pq.ParquetFile(pad, filesystem=s3).metadata.num_row_groups)):
                yield from deel


def regels(r):
    land, soort = r["country"], r["subtype"]
    if not r["names"] or not land:
        return
    if soort == "locality":
        gewicht = KLASSE.get(r["class"], 20)
    elif soort in WIJK and (soort != "microhood" or land in ("BE", "NL", "LU")):
        gewicht = WIJK[soort]
    else:
        return
    if r["population"]:
        gewicht += min(9, math.log10(max(1, r["population"])) * 1.3)
    naam = r["names"]["primary"].split(";")[0]
    boven = (r["hierarchies"] or [[]])[0][:-1]
    namen = [h["name"] for h in boven if h["subtype"] == "locality"][:1] or [h["name"] for h in boven if h["subtype"] == "county" and land == "NL"]
    namen += [h["name"] for h in boven if h["subtype"] == PROVINCIE.get(land, "region")]
    waar = []
    for n in (h.split(";")[0] for h in namen if h and all(ord(c) < 0x250 or c in "’‘–" for c in h)):
        if n and n != naam and n not in waar:
            waar.append(n)
    p = shapely.from_wkb(r["geometry"])
    rij = [land, round(p.x, 4), round(p.y, 4), round(gewicht)]
    yield [naam, ", ".join(waar), *rij]
    al = {" ".join(norm(naam))}
    talen = TALEN.get(land, ("nl", "fr", "en", "de") if r["class"] in ("city", "town") else ())
    for taal, ander in sorted((r["names"].get("common") or []), key=lambda x: x[0] != "nl"):
        n = " ".join(norm(ander))
        if taal in talen and n and n not in al:
            al.add(n)
            yield [ander, ", ".join([*([naam] if norm(naam) else []), *waar]), *rij]


def main():
    doel = Path(sys.argv[1])
    doel.mkdir(parents=True, exist_ok=True)
    zien, laden, n = defaultdict(list), defaultdict(list), 0
    alle = [x for r in lees() for x in regels(r)]
    for x in sorted(alle, key=lambda x: -x[5]):
        woorden = norm(x[0])
        if not woorden:
            continue
        sleutel = " ".join(woorden)
        if any(abs(o[3] - x[3]) < 0.04 and abs(o[4] - x[4]) < 0.025 for o in zien[sleutel]):
            continue  # dezelfde plaats als wijk en als dorp
        zien[sleutel].append(x)
        n += 1
        echte = [w for w in woorden if w not in STOP] or woorden
        for lade in {w[:3] for w in echte if len(w) >= 3 or w == echte[0]}:
            laden[lade].append(x)
    for lade, rij in laden.items():
        # Windows kent geen bestand 'con' of 'nul'
        (doel / f"{lade}_.json").write_text(json.dumps(rij, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    groot = sorted(((doel / f"{k}_.json").stat().st_size, k) for k in laden)
    print(n, "namen in", len(laden), "bestanden,", sum(g for g, _ in groot) // 10**6, "MB, grootste", groot[-8:])


main()
