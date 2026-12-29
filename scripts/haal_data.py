"""Maakt data/netwerk.json, data/kaart.json, data/plekken.json en data/straten.json voor de testregio.

Wandelnetwerk: Toerisme Vlaanderen (WFS). Kaart: Overture Maps, grotendeels OpenStreetMap (ODbL).
Gebruik: pip install -r scripts/requirements.txt && python scripts/haal_data.py
Met het woord "straten" of "plekken" erachter vernieuw je alleen dat bestand.
Cafés: Overture Maps, vooral van Meta (CDLA-Permissive-2.0); die staan niet in het OpenStreetMap-deel.
"""
import datetime
import json
import math
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.fs as fs
import pyarrow.parquet as pq
import shapely
from shapely.geometry import LineString, box
from shapely.ops import linemerge, substring, transform, unary_union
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


def overture(thema, soort, kolommen, knip=True):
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
        g = shapely.from_wkb(r["geometry"])
        r["g"] = meters(shapely.make_valid(g).intersection(kader) if knip else g)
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


NIET_TE_VOET = ("motorway", "trunk")
DRUK = ("primary", "secondary")


def te_voet(r):
    """Mag je hier wandelen? Volgens OpenStreetMap, voor zover het erin staat."""
    if r["subtype"] != "road" or r["class"] in NIET_TE_VOET:
        return False
    mag = True
    for a in r["access_restrictions"] or []:
        wie = a["when"] or {}
        if wie.get("heading") or wie.get("during") or wie.get("using") or wie.get("recognized") or wie.get("vehicle"):
            continue
        if not wie.get("mode") or "foot" in wie["mode"]:
            mag = a["access_type"] != "denied"
            if wie.get("mode"):
                return mag  # een regel voor voetgangers gaat voor
    return mag


def straten():
    """Netwerk van straten en paden, om op het toestel zelf de weg naar een knooppunt te berekenen."""
    rijen = overture("transportation", "segment", ["geometry", "subtype", "class", "connectors", "access_restrictions"], knip=False)
    buren, randen = {}, []
    for r in filter(te_voet, rijen):
        punten = sorted((c["at"], c["connector_id"]) for c in r["connectors"])
        for (van, a), (tot, b) in zip(punten, punten[1:]):
            g = substring(r["g"], van, tot, normalized=True)
            if a != b and g.geom_type == "LineString":
                for k in (a, b):
                    buren.setdefault(k, []).append(len(randen))
                randen.append([a, b, g, r["class"] in DRUK])

    # Losse stukjes weg, en punten waar maar twee stukken samenkomen aaneenrijgen.
    groep, los = {}, set(buren)
    while los:
        rij, deel = [los.pop()], []
        while rij:
            k = rij.pop()
            deel.append(k)
            for i in buren[k]:
                for v in randen[i][:2]:
                    if v in los:
                        los.discard(v)
                        rij.append(v)
        if len(deel) > len(groep):
            groep = set(deel)
    for k in list(groep):
        if len(buren[k]) != 2:
            continue
        i, j = buren[k]
        (a, b, g, d), (e, f, h, q) = randen[i], randen[j]
        x, y = (b if a == k else a), (f if e == k else e)
        if i == j or x == y or d != q:
            continue
        g = g if b == k else g.reverse()
        h = h if e == k else h.reverse()
        randen[i] = [x, y, LineString(list(g.coords) + list(h.coords)[1:]), d]
        randen[j] = None
        buren[y][buren[y].index(j)] = i
        groep.discard(k)

    volg = {k: n for n, k in enumerate(sorted(groep))}
    uit = [[volg[a], volg[b], round(g.length), int(druk), codeer(graden(g.simplify(3)).coords)]
           for a, b, g, druk in filter(None, randen) if a in volg and b in volg]
    schrijf("straten", {"aantal": len(volg), "straten": uit})
    print(len(volg), "kruispunten,", len(uit), "straten")


CAFES = ("cafe", "pub", "bar", "beer_bar", "beach_bar", "bistro", "gastropub")


def plekken():
    """Nuttige plekken met hun herkomst, en per traject hoeveel ervan langs een drukke weg loopt."""
    uit, gezien = [], {}

    def zet(soort, r, naam, bron, extra=None):
        c = r["g"].centroid
        if any(math.hypot(c.x - q[0], c.y - q[1]) < 15 for q in gezien.get(soort, [])) and soort != "bank":
            return  # dezelfde plek staat er twee keer in
        gezien.setdefault(soort, []).append((c.x, c.y))
        uit.append([soort, round(c.x / MX, 5), round(c.y / MY, 5), naam or "", bron] + ([extra] if extra else []))

    for r in overture("base", "infrastructure", ["geometry", "class", "names", "sources", "source_tags"]):
        soort = {"viewpoint": "uitzicht", "toilets": "toilet", "bench": "bank"}.get(r["class"])
        osm = next((b["record_id"] for b in r["sources"] if b["dataset"] == "OpenStreetMap"), None)
        labels = dict(r["source_tags"] or [])
        if not soort or not osm or labels.get("access") in ("private", "no", "customers"):
            continue
        zet(soort, r, (r["names"] or {}).get("primary"), osm.split("@")[0], "betalend" if soort == "toilet" and labels.get("fee") == "yes" else None)
    for r in sorted(overture("places", "place", ["id", "geometry", "taxonomy", "names", "confidence", "operating_status"]), key=lambda r: -r["confidence"]):
        if (r["taxonomy"] or {}).get("primary") in CAFES and r["confidence"] >= 0.9 and r["operating_status"] in (None, "open"):
            zet("cafe", r, r["names"]["primary"], r["id"])

    druk = unary_union([r["g"] for r in overture("transportation", "segment", ["geometry", "subtype", "class"])
                        if r["subtype"] == "road" and r["class"] in NIET_TE_VOET + DRUK]).buffer(20)
    shapely.prepare(druk)
    with open(os.path.join(UIT, "netwerk.json"), encoding="utf-8") as fh:
        net = json.load(fh)
    deel = []
    for t in net["trajecten"]:
        x = y = 0
        pts = []
        for i in range(0, len(t[5]), 2):
            x, y = x + t[5][i], y + t[5][i + 1]
            pts.append((x / 1e5, y / 1e5))
        g = meters(LineString(pts))
        proef = [g.interpolate(d) for d in range(5, max(6, int(g.length)), 15)]
        deel.append(round(100 * sum(druk.covers(q) for q in proef) / len(proef)))
    schrijf("plekken", {"datum": datetime.date.today().isoformat(), "bron": OVERTURE, "netwerk": net["datum"], "plekken": sorted(uit), "druk": deel})
    print({s: sum(p[0] == s for p in uit) for s in gezien}, "druk:", sum(d > 50 for d in deel), "van", len(deel))


def schrijf(naam, d):
    os.makedirs(UIT, exist_ok=True)
    pad = os.path.join(UIT, naam + ".json")
    with open(pad, "w", encoding="utf-8") as fh:
        json.dump(d, fh, ensure_ascii=False, separators=(",", ":"))
    print(naam, os.path.getsize(pad) // 1024, "kB")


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
    # Een beschermd zeegebied is geen natuur om in te wandelen; de kaart kleurt water als water.
    nat = unary_union([r["g"] for r in water if r["g"].geom_type in ("Polygon", "MultiPolygon")])
    kaart = {
        "regio": REGIO,
        "vlakken": {
            "bebouwd": vlakken(kies(grond, "residential", "industrial", "commercial"), 5, 2000),
            "groen": vlakken([unary_union(reservaat + struik).difference(nat)], 4, 800),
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
                          if g.geom_type in ("Polygon", "MultiPolygon")]).difference(nat)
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

    schrijf("kaart", kaart)
    schrijf("netwerk", {"datum": datetime.date.today().isoformat(), "knopen": knopen, "trajecten": list(trajecten.values())})
    print(len(knopen), "knopen,", len(trajecten), "trajecten,", len(kaart["haltes"]), "tramhaltes")


if __name__ == "__main__":
    wat = sys.argv[1:] or ["alles"]
    if wat == ["alles"]:
        main()
    if wat[0] in ("alles", "plekken"):
        plekken()
    if wat[0] in ("alles", "straten"):
        straten()
