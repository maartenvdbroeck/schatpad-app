"""Maakt data/netwerk.json en data/kaart.json voor de testregio.

Wandelnetwerk: Toerisme Vlaanderen (WFS). Kaart: Overture Maps, grotendeels OpenStreetMap (ODbL).
Gebruik: pip install -r scripts/requirements.txt && python scripts/haal_data.py
"""
import datetime
import json
import math
import os
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.fs as fs
import pyarrow.parquet as pq
import shapely
from shapely.geometry import LineString, box
from shapely.ops import linemerge, transform, unary_union
from shapely.strtree import STRtree

REGIO = (2.54, 51.06, 2.78, 51.17)  # west, zuid, oost, noord: De Panne tot Nieuwpoort
OVERTURE = "2026-12-16.0"
WFS = "https://geodata.toerismevlaanderen.be/geoserver/routes/wfs"
UIT = os.path.join(os.path.dirname(__file__), "..", "data")

LAT0 = math.radians((REGIO[1] + REGIO[3]) / 2)
MX, MY = 111320 * math.cos(LAT0), 110574  # meter per graad
AARDE = 6378137


def meters(g):
    return transform(lambda x, y: (x * MX, y * MY), g)


def graden(g):
    return transform(lambda x, y: (x / MX, y / MY), g)


def codeer(coords):
    """Punten als gehele getallen van 1e-5 graad; elk punt relatief aan het vorige."""
    uit, px, py = [], 0, 0
    for x, y in coords:
        ix, iy = round(x * 1e5), round(y * 1e5)
        if uit and ix == px and iy == py:
            continue
        uit += [ix - px, iy - py]
        px, py = ix, iy
    return uit


def wfs(laag):
    # EPSG:4326 komt afgerond op 4 decimalen (ongeveer 10 m); EPSG:3857 is nauwkeurig.
    w, z, o, n = REGIO
    url = (f"{WFS}?service=WFS&version=2.0.0&request=GetFeature&outputFormat=application/json"
           f"&srsName=EPSG:3857&typeNames=routes:{laag}&bbox={w},{z},{o},{n},EPSG:4326")
    with urllib.request.urlopen(url, timeout=90) as r:
        return json.load(r)["features"]


def lonlat(p):
    return (math.degrees(p[0] / AARDE), math.degrees(2 * math.atan(math.exp(p[1] / AARDE)) - math.pi / 2))


def overture(thema, soort, kolommen):
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", proxy_options=os.environ.get("HTTPS_PROXY"))
    basis = f"overturemaps-us-west-2/release/{OVERTURE}/theme={thema}/type={soort}/"
    w, z, o, n = REGIO

    def lees(pad):
        f = pq.ParquetFile(pad, filesystem=s3)
        m = f.metadata
        namen = [m.schema.column(i).path for i in range(m.num_columns)]
        i = {k: namen.index("bbox." + k) for k in ("xmin", "xmax", "ymin", "ymax")}
        groepen = []
        for g in range(m.num_row_groups):
            s = {k: m.row_group(g).column(i[k]).statistics for k in i}
            if s["xmin"].min <= o and s["xmax"].max >= w and s["ymin"].min <= n and s["ymax"].max >= z:
                groepen.append(g)
        if not groepen:
            return []
        t = f.read_row_groups(groepen, columns=kolommen + ["bbox"])
        b = t["bbox"].combine_chunks()
        v = lambda k: pc.struct_field(b, k)
        raak = pc.and_(pc.and_(pc.less_equal(v("xmin"), o), pc.greater_equal(v("xmax"), w)),
                       pc.and_(pc.less_equal(v("ymin"), n), pc.greater_equal(v("ymax"), z)))
        return t.filter(raak).drop(["bbox"]).to_pylist()

    paden = [f.path for f in s3.get_file_info(fs.FileSelector(basis)) if f.path.endswith(".parquet")]
    with ThreadPoolExecutor(12) as ex:
        rijen = [r for deel in ex.map(lees, paden) for r in deel]
    kader = box(*REGIO)
    for r in rijen:
        r["g"] = meters(shapely.make_valid(shapely.from_wkb(r["geometry"])).intersection(kader))
    return [r for r in rijen if not r["g"].is_empty]


def vlakken(geoms, simp, min_opp):
    g = unary_union([x for x in geoms if x.geom_type in ("Polygon", "MultiPolygon", "GeometryCollection")])
    delen = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area >= min_opp]
    uit = []
    for p in delen:
        p = p.simplify(simp)
        if p.is_empty or p.geom_type != "Polygon":
            continue
        p = graden(p)
        uit.append([codeer(p.exterior.coords)] + [codeer(r.coords) for r in p.interiors if meters(r).length > 80])
    return uit


def lijnen(geoms, simp=1.5):
    los = [d for x in geoms for d in getattr(x, "geoms", [x]) if d.geom_type == "LineString"]
    m = linemerge(los)
    return [codeer(graden(l.simplify(simp)).coords) for l in getattr(m, "geoms", [m]) if l.length > 5]


def main():
    grond = overture("base", "land_use", ["geometry", "subtype", "class"])
    land = overture("base", "land", ["geometry", "subtype", "class"])
    water = overture("base", "water", ["geometry", "subtype", "class"])
    wegen = overture("transportation", "segment", ["geometry", "subtype", "class", "road_surface"])
    plaatsen = overture("divisions", "division", ["geometry", "subtype", "class", "names"])
    infra = overture("base", "infrastructure", ["geometry", "subtype", "class", "names"])

    kies = lambda rijen, *kl: [r["g"] for r in rijen if r["class"] in kl]
    bos = kies(land, "forest", "wood")
    struik = kies(land, "scrub", "heath", "shrub", "shrubbery", "grassland", "wetland", "dune")
    zand = kies(land, "beach", "sand")
    reservaat = kies(grond, "nature_reserve")
    park = kies(grond, "park")

    tram = [r["g"] for r in wegen if r["subtype"] == "rail" and r["class"] == "tram"]
    tramzone = unary_union(tram).buffer(30)
    haltes = {}
    for r in infra:
        if r["class"] in ("bus_stop", "platform", "stop_position", "railway_halt", "railway_station") and r["names"]:
            c = r["g"].centroid
            if tramzone.contains(c):
                haltes.setdefault(r["names"]["primary"], []).append(c)

    weg = lambda *kl: [r["g"] for r in wegen if r["subtype"] == "road" and r["class"] in kl]
    kaart = {
        "regio": REGIO,
        "vlakken": {
            "bebouwd": vlakken(kies(grond, "residential", "industrial", "commercial"), 5, 2000),
            "groen": vlakken(reservaat + struik, 4, 800),
            "park": vlakken(park + kies(grond, "recreation_ground", "fairway"), 4, 800),
            "bos": vlakken(bos, 3, 400),
            "zand": vlakken(zand, 4, 800),
            "water": vlakken([r["g"] for r in water if r["class"] not in ("swimming_pool", "wastewater")], 3, 200),
        },
        "lijnen": {
            "waterloop": lijnen([r["g"] for r in water if r["class"] in ("canal", "river", "stream")], 3),
            "pad": lijnen(weg("path", "footway", "track", "bridleway", "steps", "cycleway")),
            "straat": lijnen(weg("residential", "unclassified", "living_street", "pedestrian")),
            "weg": lijnen(weg("tertiary", "secondary", "primary", "trunk", "motorway")),
            "tram": lijnen(tram, 3),
        },
        "plaatsen": [[r["names"]["primary"], round(r["g"].x / MX, 5), round(r["g"].y / MY, 5), r["class"]]
                     for r in plaatsen if r["subtype"] == "locality" and r["class"] in ("town", "village", "hamlet")],
        "haltes": [[n, round(sum(p.x for p in ps) / len(ps) / MX, 5), round(sum(p.y for p in ps) / len(ps) / MY, 5)]
                   for n, ps in sorted(haltes.items())],
    }

    # Per traject schatten we hoeveel door natuur loopt en hoeveel onverhard is.
    natuur = unary_union([g for g in bos + struik + zand + reservaat + park
                          if g.geom_type in ("Polygon", "MultiPolygon")])
    shapely.prepare(natuur)
    straten = [r for r in wegen if r["subtype"] == "road"]
    boom = STRtree([r["g"] for r in straten])

    def onverhard(p):
        i = boom.query_nearest(p, max_distance=12, all_matches=False)
        if not len(i):
            return None
        r = straten[i[0]]
        s = r["road_surface"][0]["value"] if r["road_surface"] else None
        if s and s != "unknown":
            return s in ("unpaved", "dirt", "gravel")
        return r["class"] in ("path", "track", "bridleway")

    knopen, nummer = [], {}
    for f in wfs("knoop_wandel"):
        p = f["properties"]
        x, y = lonlat(f["geometry"]["coordinates"])
        nummer[p["geoid"]] = len(knopen)
        nr = p["knoopnr"] if p["knoopnr"] and p["knoopnr"] > 0 else 0
        knopen.append([round(x, 5), round(y, 5), nr])
    trajecten = {}
    for f in wfs("traject_wandel"):
        p = f["properties"]
        a, b = nummer.get(p["begin_geoid"]), nummer.get(p["end_geoid"])
        if a is None or b is None or a == b:
            continue
        pts = [lonlat(q) for q in f["geometry"]["coordinates"]]
        ver = lambda q, k: math.hypot((q[0] - knopen[k][0]) * MX, (q[1] - knopen[k][1]) * MY)
        if ver(pts[0], a) > ver(pts[-1], a):
            pts = pts[::-1]
        g = meters(LineString(pts))
        proef = [g.interpolate(d) for d in range(5, max(6, int(g.length)), 15)]
        hard = [o for o in map(onverhard, proef) if o is not None]
        rij = [a, b, round(g.length), round(100 * sum(natuur.covers(q) for q in proef) / len(proef)),
               round(100 * sum(hard) / len(hard)) if hard else 0, codeer(pts)]
        paar = (min(a, b), max(a, b))  # dubbele registraties: hou de kortste
        if paar not in trajecten or rij[2] < trajecten[paar][2]:
            trajecten[paar] = rij

    os.makedirs(UIT, exist_ok=True)
    datum = datetime.date.today().isoformat()
    for naam, d in (("kaart", kaart), ("netwerk", {"datum": datum, "knopen": knopen, "trajecten": list(trajecten.values())})):
        pad = os.path.join(UIT, naam + ".json")
        with open(pad, "w", encoding="utf-8") as fh:
            json.dump(d, fh, ensure_ascii=False, separators=(",", ":"))
        print(naam, os.path.getsize(pad) // 1024, "kB")
    print(len(knopen), "knopen,", len(trajecten), "trajecten,", len(kaart["haltes"]), "tramhaltes")


if __name__ == "__main__":
    main()
