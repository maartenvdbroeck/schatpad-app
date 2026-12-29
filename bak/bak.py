"""Zet de wandelroutes van een land klaar in vakken van ongeveer 11 bij 11 km, zodat een telefoon enkel zijn omgeving laadt.

Routes: OpenStreetMap (ODbL), en in Vlaanderen het wandelnetwerk van Toerisme Vlaanderen. Hoogte: Copernicus DEM GLO-30,
en in Vlaanderen het Digitaal Hoogtemodel Vlaanderen II. Draait in GitHub Actions (.github/workflows/gebieden.yml):
python bak/bak.py LAND routes.pbf vlakken.pbf UIT [wegen.pbf]
"""
import collections
import hashlib
import json
import math
import os
import re
import sys
import time
import urllib.request
import warnings
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import osmium
import rasterio
import shapely
import shapely.ops
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely.geometry import LineString

BX, BY = 0.16, 0.1  # een vak in graden
AARDE = 6378137
MY = 110574
VERSIE = 1

vak = lambda x, y: (math.floor((x + 180) / BX), math.floor((y + 90) / BY))
mx = lambda y: 111320 * math.cos(math.radians(y))


def lengte(p):
    p = np.asarray(p)
    k = mx(p[:, 1].mean())
    return float(np.hypot(np.diff(p[:, 0]) * k, np.diff(p[:, 1]) * MY).sum())


def codeer(coords):
    uit, px, py = [], 0, 0
    for x, y in coords:
        ix, iy = round(x * 1e5), round(y * 1e5)
        if uit and ix == px and iy == py:
            continue
        uit += [ix - px, iy - py]
        px, py = ix, iy
    return uit


def uniek(p):
    return [q for i, q in enumerate(p) if not i or q != p[i - 1]]


# ---------- Netwerk uit OpenStreetMap ----------

TE_VOET = {"foot", "hiking", "walking"}
NUMMER = ("rwn_ref", "lwn_ref", "nwn_ref", "iwn_ref", "rwn:ref")
ZACHT = {"unpaved", "ground", "dirt", "earth", "grass", "gravel", "fine_gravel", "sand", "compacted", "mud", "woodchips", "pebblestone", "rock", "stone", "shells", "grass_paver", "snow"}
HARD = {"paved", "asphalt", "concrete", "paving_stones", "sett", "cobblestone", "bricks", "brick", "wood", "metal", "concrete:plates", "concrete:lanes", "unhewn_cobblestone", "rubber", "tartan"}
DRUK = {"trunk", "primary", "secondary", "motorway"}


def zacht(t):
    s = t.get("surface", "").split(";")[0].split(":")[0]
    if s in ZACHT:
        return True
    if s in HARD:
        return False
    if t.get("tracktype") == "grade1":
        return False
    return t.get("highway") in ("path", "track", "bridleway")


def lees_osm(pad):
    """Alle wegen die in een bewegwijzerde wandelroute zitten, en de genummerde knooppunten."""
    routes, van_weg, nummer, plekken, haltes = [], collections.defaultdict(set), {}, [], []
    for o in osmium.FileProcessor(pad, osmium.osm.RELATION):
        t = dict(o.tags)
        if t.get("route") not in TE_VOET or t.get("state") in ("proposed", "disused", "abandoned") or "disused" in t.get("name", "").lower():
            continue
        net = t.get("network:type") == "node_network" or bool(re.fullmatch(r"\s*\d+\s*[-–]\s*\d+\s*", t.get("ref") or t.get("name") or ""))
        i = -1 if net else len(routes)
        if not net:
            routes.append([t.get("name") or t.get("ref") or "", t.get("ref") or "", t.get("network") or "", t.get("osmc:symbol") or ""])
        for m in o.members:
            if m.type == "w":
                van_weg[m.ref].add(i)
    wegen, plek = {}, {}
    for o in osmium.FileProcessor(pad, osmium.osm.NODE | osmium.osm.WAY).with_locations():
        if o.is_node():
            t = o.tags
            nr = next((t[k] for k in NUMMER if k in t), None) if len(t) else None
            if nr and re.fullmatch(r"\s*[A-Z]?\d{1,3}\s*", nr):
                nummer[o.id] = nr.strip()
        elif o.id in van_weg:
            t = dict(o.tags)
            if t.get("foot") == "no" or t.get("highway") == "motorway":
                continue
            ns = [n.ref for n in o.nodes if n.location.valid()]
            for n in o.nodes:
                if n.location.valid():
                    plek[n.ref] = (n.location.lon, n.location.lat)
            if len(ns) > 1:
                wegen[o.id] = (ns, zacht(t), t.get("highway") in DRUK and t.get("sidewalk") in (None, "no", "none"))
    return routes, van_weg, nummer, wegen, plek


class Bundel:
    def __init__(s):
        s.ouder = {}

    def van(s, a):
        while s.ouder.get(a, a) != a:
            s.ouder[a] = s.ouder.get(s.ouder[a], s.ouder[a])
            a = s.ouder[a]
        return a


def maak_net(routes, van_weg, nummer, wegen, plek):
    """Rijgt wegen aaneen tot trajecten tussen knooppunten en splitsingen."""
    buur = collections.defaultdict(dict)
    for w, (ns, z, d) in wegen.items():
        r = van_weg[w]
        for a, b in zip(ns, ns[1:]):
            if a == b:
                continue
            oud = buur[a].get(b)
            v = (oud[0] | r, z, d) if oud else (frozenset(r), z, d)
            buur[a][b] = buur[b][a] = v
    vast = {n for n, b in buur.items() if len(b) != 2 or n in nummer}
    gezien, ruw = set(), []

    def loop(a, b):
        pad, stuk = [a, b], [buur[a][b]]
        gezien.update(((a, b), (b, a)))
        while b not in vast and b != a:
            c = next((k for k in buur[b] if (b, k) not in gezien), None)
            if c is None:
                break
            stuk.append(buur[b][c])
            gezien.update(((b, c), (c, b)))
            pad.append(c)
            b = c
        return pad, stuk

    for a in vast:
        for b in list(buur[a]):
            if (a, b) not in gezien:
                ruw.append(loop(a, b))
    for a in buur:  # lussen zonder splitsing
        for b in list(buur[a]):
            if (a, b) not in gezien:
                ruw.append(loop(a, b))

    randen = []
    for pad, stuk in ruw:
        p = [plek[n] for n in pad]
        k = mx(p[0][1])
        l = [math.hypot((q[0] - r[0]) * k, (q[1] - r[1]) * MY) for r, q in zip(p, p[1:])]
        tot = sum(l) or 1
        rt = collections.Counter()
        for m, (r, _, _) in zip(l, stuk):
            for i in r:
                rt[i] += m
        randen.append([pad[0], pad[-1], p, 100 * sum(m for m, s in zip(l, stuk) if s[1]) / tot, 100 * sum(m for m, s in zip(l, stuk) if s[2]) / tot, {i for i, m in rt.items() if m > tot / 2}, tot])
    # Een kruispunt met losse stoepen wordt één knoop: zo blijven er geen stukjes van een paar meter over.
    bundel = Bundel()
    for a, b, _, _, _, _, l in sorted(randen, key=lambda r: r[6]):
        if l >= 15:
            break
        a, b = bundel.van(a), bundel.van(b)
        if a == b or (a in nummer and b in nummer) or math.hypot((plek[a][0] - plek[b][0]) * mx(plek[a][1]), (plek[a][1] - plek[b][1]) * MY) > 30:
            continue
        if b in nummer:
            a, b = b, a
        bundel.ouder[b] = a
    uit = []
    for a, b, p, z, d, r, l in randen:
        a2, b2 = bundel.van(a), bundel.van(b)
        if a2 == b2 and l < 60:
            continue
        p = uniek([plek[a2]] + p[(a2 != a):] if a2 != a else p)
        p = uniek(p + [plek[b2]] if b2 != b else p)
        uit.append((a2, b2, p, z, d, r))
    # Doodlopende eindjes van minder dan 60 m wegen niet op tegen de rommel die ze geven.
    for _ in range(3):
        graad = collections.Counter(k for e in uit for k in e[:2])
        uit = [e for e in uit if not (lengte(e[2]) < 60 and any(graad[k] == 1 and k not in nummer for k in e[:2]))]
    return splits(uit, plek, nummer)


def splits(randen, plek, nummer):
    """Een lus aan één knoop, of een tweede weg tussen dezelfde twee knopen, krijgt extra punten: zo blijft het een rondje."""
    uit, paar = [], collections.defaultdict(list)
    for e in randen:
        paar[tuple(sorted(e[:2]))].append(e)
    teller = 0
    for (a, b), rij in paar.items():
        rij.sort(key=lambda e: lengte(e[2]))
        for n, e in enumerate(rij):
            delen = 3 if a == b else 2 if n == 1 else 3 if n else 1
            if len(rij) == 2 and a != b:
                delen = n + 2 if n else 1
            if delen == 1 or lengte(e[2]) < 30:
                if a != b and not n:
                    uit.append(e)
                continue
            lijn, van = LineString(e[2]), e[0]
            for i in range(delen):
                deel = shapely.ops.substring(lijn, i / delen, (i + 1) / delen, normalized=True)
                naar = e[1]
                if i < delen - 1:
                    teller += 1
                    naar = f"extra{teller}"
                    plek[naar] = tuple(deel.coords[-1])
                uit.append((van, naar, [tuple(c) for c in deel.coords], *e[3:]))
                van = naar
    return uit


# ---------- Netwerk van Toerisme Vlaanderen ----------

def vlaanderen():
    def wfs(laag):
        url = ("https://geodata.toerismevlaanderen.be/geoserver/routes/wfs?service=WFS&version=2.0.0&request=GetFeature"
               f"&outputFormat=application/json&srsName=EPSG:3857&typeNames=routes:{laag}")
        with urllib.request.urlopen(url, timeout=300) as r:
            return json.load(r)["features"]

    ll = lambda p: (math.degrees(p[0] / AARDE), math.degrees(2 * math.atan(math.exp(p[1] / AARDE)) - math.pi / 2))
    plek, nummer, randen = {}, {}, {}
    for f in wfs("knoop_wandel"):
        p = f["properties"]
        plek[p["geoid"]] = tuple(round(v, 5) for v in ll(f["geometry"]["coordinates"]))
        if p["knoopnr"] and p["knoopnr"] > 0:
            nummer[p["geoid"]] = str(p["knoopnr"])
    for f in wfs("traject_wandel"):
        p = f["properties"]
        a, b = p["begin_geoid"], p["end_geoid"]
        if a not in plek or b not in plek or a == b or not f["geometry"] or f["geometry"]["type"] != "LineString":
            continue
        pts = [ll(q) for q in f["geometry"]["coordinates"]]
        ver = lambda q, k: math.hypot((q[0] - plek[k][0]) * mx(q[1]), (q[1] - plek[k][1]) * MY)
        if ver(pts[0], a) > ver(pts[-1], a):
            pts = pts[::-1]
        k = (min(a, b), max(a, b))
        if k not in randen or lengte(pts) < lengte(randen[k][2]):
            randen[k] = (a, b, pts, None, None, set())
    return list(randen.values()), plek, nummer


# ---------- Omgeving: natuur en drukke wegen als raster per vak ----------

class Raster:
    """Per vak een zwart-witbeeld. Alleen de vakken die ertoe doen."""

    def __init__(s, vakken, meter):
        s.b = round(BX * 71000 / meter)
        s.h = round(BY * MY / meter)
        s.meter = meter
        s.beeld = {v: Image.new("1", (s.b, s.h)) for v in vakken}
        s.pen = {v: ImageDraw.Draw(i) for v, i in s.beeld.items()}

    def _px(s, v, p):
        x0, y0 = v[0] * BX - 180, v[1] * BY - 90
        return [((x - x0) / BX * s.b, (y - y0) / BY * s.h) for x, y in p]

    def _raak(s, p):
        xs, ys = [q[0] for q in p], [q[1] for q in p]
        (a, b), (c, d) = vak(min(xs), min(ys)), vak(max(xs), max(ys))
        if (c - a + 1) * (d - b + 1) > 5000:
            return []
        return [(i, j) for i in range(a, c + 1) for j in range(b, d + 1) if (i, j) in s.beeld]

    def vlak(s, buiten, binnen):
        for v in s._raak(buiten):
            if not binnen:
                s.pen[v].polygon(s._px(v, buiten), fill=1)
                continue
            m = Image.new("1", (s.b, s.h))
            d = ImageDraw.Draw(m)
            d.polygon(s._px(v, buiten), fill=1)
            for r in binnen:
                d.polygon(s._px(v, r), fill=0)
            s.beeld[v].paste(1, (0, 0), m)

    def lijn(s, p, breed):
        for v in s._raak(p):
            s.pen[v].line(s._px(v, p), fill=1, width=max(1, round(breed / s.meter)))

    def klaar(s):
        s.rij = {v: np.asarray(i) for v, i in s.beeld.items()}

    def __call__(s, x, y):
        a = s.rij.get(vak(x, y))
        if a is None:
            return False
        v = vak(x, y)
        return bool(a[min(s.h - 1, int((y - (v[1] * BY - 90)) / BY * s.h)), min(s.b - 1, int((x - (v[0] * BX - 180)) / BX * s.b))])


class Vlakken:
    """Vlakken zelf in plaats van een raster: een pad dat vlak naast een bos loopt, mag niet als natuur tellen."""

    def __init__(s, vakken):
        s.vak, s.vorm = {v: [] for v in vakken}, []

    def vlak(s, buiten, binnen):
        if len(buiten) < 4:
            return
        xs, ys = [q[0] for q in buiten], [q[1] for q in buiten]
        (a, b), (c, d) = vak(min(xs), min(ys)), vak(max(xs), max(ys))
        raak = [(i, j) for i in range(a, c + 1) for j in range(b, d + 1) if (i, j) in s.vak] if (c - a + 1) * (d - b + 1) <= 5000 else []
        if raak:
            s.vorm.append(shapely.to_wkb(shapely.Polygon(buiten, [r for r in binnen if len(r) > 3])))
            for v in raak:
                s.vak[v].append(len(s.vorm) - 1)

    def raakt(s, punten):
        """Welke punten in een vlak liggen."""
        uit = np.zeros(len(punten), bool)
        if not len(punten):
            return uit
        nrs = sorted({n for v in {vak(x, y) for x, y in punten} for n in s.vak.get(v, ())})
        if nrs:
            vormen = shapely.from_wkb([s.vorm[n] for n in nrs])
            mis = ~shapely.is_valid(vormen)
            vormen[mis] = shapely.make_valid(vormen[mis])
            uit[np.unique(shapely.STRtree(shapely.points(punten)).query(vormen, predicate="intersects")[1])] = True
        return uit


NATUUR = {("natural", k) for k in ("wood", "scrub", "heath", "grassland", "wetland", "dune", "beach", "sand", "fell", "bare_rock", "scree", "tundra", "moor", "shingle")} | {
    ("landuse", "forest"), ("landuse", "recreation_ground"), ("leisure", "nature_reserve"), ("leisure", "park")}


def lees_vlakken(pad, natuur):
    n = 0
    for o in osmium.FileProcessor(pad).with_areas():
        if not o.is_area() or not any((t.k, t.v) in NATUUR for t in o.tags):
            continue
        for ring in o.outer_rings():
            natuur.vlak([(p.lon, p.lat) for p in ring], [[(p.lon, p.lat) for p in r] for r in o.inner_rings(ring)])
            n += 1
    return n


def lees_plekken(pad):
    uit, haltes = [], {}
    for o in osmium.FileProcessor(pad, osmium.osm.NODE):
        if not len(o.tags):
            continue
        t = o.tags
        naam = t.get("name", "")
        x, y = round(o.location.lon, 5), round(o.location.lat, 5)
        if t.get("access") in ("private", "no", "customers"):
            continue
        soort = "uitzicht" if t.get("tourism") == "viewpoint" else {"toilets": "toilet", "bench": "bank"}.get(t.get("amenity", ""))
        if soort:
            uit.append([soort, x, y, naam, f"n{o.id}"] + (["betalend"] if soort == "toilet" and t.get("fee") == "yes" else []))
        elif naam and t.get("railway") in ("station", "halt", "tram_stop") and t.get("station") != "subway":
            haltes.setdefault((naam, *vak(x, y)), []).append((x, y, "tram" if t.get("railway") == "tram_stop" else "trein"))
    return uit, [[k[0], round(sum(p[0] for p in v) / len(v), 5), round(sum(p[1] for p in v) / len(v), 5), v[0][2]] for k, v in haltes.items()]


# ---------- Hoogte ----------

class Copernicus:
    """Copernicus DEM GLO-30: 30 m, meet ook boomtoppen en daken. Daarom sterk gladgestreken."""
    stap, glad, uit = 10, 11, 50

    def __init__(s):
        s.open = {}
        os.environ.update(AWS_NO_SIGN_REQUEST="YES", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR")

    def vak(s, v):
        west, zuid = v[0] * BX - 180 - 0.05, v[1] * BY - 90 - 0.05
        s.delen = []
        for lo in range(math.floor(west), math.floor(west + BX + 0.1) + 1):
            for la in range(math.floor(zuid), math.floor(zuid + BY + 0.1) + 1):
                n = f"Copernicus_DSM_COG_10_{'N' if la >= 0 else 'S'}{abs(la):02d}_00_{'E' if lo >= 0 else 'W'}{abs(lo):03d}_00_DEM"
                try:
                    with rasterio.open(f"https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif") as r:
                        ven = rasterio.windows.from_bounds(max(west, lo), max(zuid, la), min(west + BX + 0.1, lo + 1), min(zuid + BY + 0.1, la + 1), r.transform).round_offsets().round_lengths()
                        s.delen.append((r.window_transform(ven), r.read(1, window=ven).astype(float)))
                except rasterio.errors.RasterioIOError:
                    pass  # zee

    def __call__(s, x, y):
        z = np.zeros(len(x))
        for t, a in s.delen:
            c, r = (x - t.c) / t.a - .5, (y - t.f) / t.e - .5
            bin = (c >= -1) & (r >= -1) & (c < a.shape[1]) & (r < a.shape[0])
            c, r = np.clip(c[bin], 0, a.shape[1] - 1.001), np.clip(r[bin], 0, a.shape[0] - 1.001)
            i, j = r.astype(int), c.astype(int)
            f, g = r - i, c - j
            z[bin] = (a[i, j] * (1 - f) + a[i + 1, j] * f) * (1 - g) + (a[i, j + 1] * (1 - f) + a[i + 1, j + 1] * f) * g
        return z


class Dhmv:
    """Digitaal Hoogtemodel Vlaanderen II: de grond zelf, zonder gebouwen en bomen. Op bruggen toont het water."""
    stap, glad, uit = 5, 5, 25
    L = Transformer.from_crs(4326, 31370, always_xy=True)

    def tegel(s, x, y, m, n):
        url = ("https://geo.api.vlaanderen.be/dhmv/wcs?service=WCS&version=2.0.1&request=GetCoverage&coverageId=DHMVII_DTM_1m&format=image/tiff"
               f"&subset=x({x},{x + m})&subset=y({y},{y + m})&scalesize=x({n}),y({n})")
        for poging in range(4):
            try:
                with urllib.request.urlopen(url, timeout=90) as r:
                    d = r.read()
                b = min(i for i in (d.find(b"II*\0"), d.find(b"MM\0*")) if i >= 0)
                with warnings.catch_warnings(), rasterio.MemoryFile(d[b:]) as f, f.open() as t:
                    return t.read(1)[::-1]
            except Exception:
                time.sleep(3 * poging + 1)
        return np.full((n, n), -9999.0)

    def vak(s, v):
        w, z = v[0] * BX - 180, v[1] * BY - 90
        h = [s.L.transform(x, y) for x in (w - .012, w + BX + .012) for y in (z - .008, z + BY + .008)]
        m, n = 4000, 800
        s.x0, s.y0 = (int(min(q[i] for q in h) // m) * m for i in (0, 1))
        nx, ny = (int(max(q[i] for q in h) // m) + 1 - o // m for i, o in ((0, s.x0), (1, s.y0)))
        s.a = np.full((ny * n, nx * n), np.nan)
        with ThreadPoolExecutor(4) as ex:
            for (i, j), a in ex.map(lambda ij: (ij, s.tegel(s.x0 + ij[0] * m, s.y0 + ij[1] * m, m, n)), [(i, j) for i in range(nx) for j in range(ny)]):
                s.a[j * n:(j + 1) * n, i * n:(i + 1) * n] = a
        s.a[s.a < -50] = np.nan

    def __call__(s, lon, lat):
        x, y = s.L.transform(lon, lat)
        c, r = np.clip((x - s.x0) / 5 - .5, 0, s.a.shape[1] - 1.001), np.clip((y - s.y0) / 5 - .5, 0, s.a.shape[0] - 1.001)
        i, j = r.astype(int), c.astype(int)
        f, g = r - i, c - j
        return (s.a[i, j] * (1 - f) + s.a[i + 1, j] * f) * (1 - g) + (s.a[i, j + 1] * (1 - f) + s.a[i + 1, j + 1] * f) * g


def hoogtes(model, p, brug):
    p = np.asarray(p)
    k = mx(p[:, 1].mean())
    d = np.r_[0, np.cumsum(np.hypot(np.diff(p[:, 0]) * k, np.diff(p[:, 1]) * MY))]
    op = np.linspace(0, d[-1], max(2, round(d[-1] / model.stap) + 1))
    x, y = np.interp(op, d, p[:, 0]), np.interp(op, d, p[:, 1])
    z = model(x, y)
    weg = np.isnan(z)
    if brug:
        weg |= np.array([brug(a, b) for a, b in zip(x, y)])
    if weg.all():
        return None if np.isnan(z).all() else [round(10 * float(np.nanmean(z)))] * 2
    z = np.interp(op, op[~weg], z[~weg])
    h = model.glad // 2
    z = np.convolve(np.pad(z, h, mode="edge"), np.ones(model.glad) / model.glad, "valid")
    return [round(10 * float(v)) for v in np.interp(np.linspace(0, d[-1], max(2, round(d[-1] / model.uit) + 1)), op, z)]


# ---------- Alles samen ----------

def main(land, routepad, vlakpad, uitmap, wegpad=None):
    t0 = time.time()
    zeg = lambda *a: print(f"[{time.time() - t0:5.0f} s]", *a, flush=True)
    routes, van_weg, nummer, wegen, plek = lees_osm(routepad)
    zeg(len(routes), "routes,", len(wegen), "wegen,", len(nummer), "knooppunten")
    randen = maak_net(routes, van_weg, nummer, wegen, plek)
    zeg(len(randen), "trajecten uit OpenStreetMap")
    midden = lambda p: p[len(p) // 2]
    per = collections.defaultdict(list)
    for e in randen:
        per[vak(*midden(e[2]))].append(e)
    vl = set()
    if land == "belgium":
        vr, vp, vn = vlaanderen()
        pv = collections.defaultdict(list)
        for e in vr:
            pv[vak(*midden(e[2]))].append(e)
        for v, rij in pv.items():
            km = sum(lengte(e[2]) for e in rij)
            osm = sum(lengte(e[2]) for e in per[v] if -1 in e[5])
            if km > 0.8 * osm:  # aan de grens kan OpenStreetMap vollediger zijn
                per[v] = rij
                vl.add(v)
        plek.update(vp)
        nummer.update(vn)
        zeg(len(vr), "trajecten van Toerisme Vlaanderen in", len(vl), "vakken")
    per = {v: r for v, r in per.items() if r}
    natuur, druk = Vlakken(per), Raster(vl, 10)
    zeg(lees_vlakken(vlakpad, natuur), "vlakken natuur")
    # Waar het Vlaamse hoogtemodel kan gelden, ook als de routes er uit OpenStreetMap komen.
    grondig = {v for v in per if land == "belgium" and (v[1] + 1) * BY - 90 > 50.68} | vl
    onder, boven, brug = Raster(vl, 10), Raster(vl, 10), Raster(grondig, 10)
    if wegpad and vl:
        for o in osmium.FileProcessor(wegpad).with_locations().with_filter(osmium.filter.KeyFilter("highway")):
            if not o.is_way():
                continue
            p = [(n.location.lon, n.location.lat) for n in o.nodes if n.location.valid()]
            t = dict(o.tags)
            if len(p) < 2:
                continue
            (onder if zacht(t) else boven).lijn(p, 10)
            if t["highway"] in DRUK:
                druk.lijn(p, 40)
            if t.get("bridge") not in (None, "no") or t.get("tunnel") not in (None, "no"):
                brug.lijn(p, 20)
    for r in (druk, onder, boven, brug):
        r.klaar()
    plekken, haltes = lees_plekken(vlakpad)
    pp, hp = collections.defaultdict(list), collections.defaultdict(list)
    for p in plekken:
        pp[vak(p[1], p[2])].append(p)
    for h in haltes:
        hp[vak(h[1], h[2])].append(h)
    zeg(len(plekken), "plekken,", len(haltes), "haltes")

    os.makedirs(uitmap, exist_ok=True)
    cop, dh, nieuw, totaal = Copernicus(), Dhmv(), 0, 0
    for n, (v, rij) in enumerate(sorted(per.items())):
        pad = os.path.join(uitmap, f"{v[0]}_{v[1]}.json")
        oud, nieuw_hier, was_grond = {}, 0, False
        if os.path.exists(pad):  # hoogtes van trajecten die niet wijzigden, hoeven we niet opnieuw op te halen
            with open(pad, encoding="utf-8") as fh:
                d = json.load(fh)
            if d.get("v") == VERSIE:
                oud, was_grond = {str(t[6]): t[7] for t in d["trajecten"]}, d.get("grond") == 1
        klaar, op_grond = set(), 0
        volg, knopen, tr, rn, rt = {}, [], [], {}, []

        def knoop(k):
            if k not in volg:
                volg[k] = len(knopen)
                x, y = plek[k]
                knopen.append([round(x, 5), round(y, 5), nummer.get(k, 0)])
            return volg[k]

        vormen, proeven = [], []
        for _, _, p, *_ in rij:
            g = LineString([(x * mx(p[0][1]), y * MY) for x, y in p])
            proeven.append([(q.x / mx(p[0][1]), q.y / MY) for q in (g.interpolate(m) for m in range(5, max(6, int(lengte(p))), 15))])
        in_natuur = np.split(natuur.raakt([q for r in proeven for q in r]), np.cumsum([len(r) for r in proeven])[:-1])
        for (a, b, p, z, d, r), proef, groen in zip(rij, proeven, in_natuur):
            l = lengte(p)
            g = LineString([(x * mx(p[0][1]), y * MY) for x, y in p])
            if v not in vl:
                g2 = g.simplify(2)
                p = [(x / mx(p[0][1]), y / MY) for x, y in g2.coords]
            vormen.append(g)
            groen = round(100 * float(groen.mean()))
            if z is None:
                hz = [onder(*q) and not boven(*q) for q in proef if onder(*q) or boven(*q)]
                z = 100 * sum(hz) / len(hz) if hz else 0
                d = 100 * sum(druk(*q) for q in proef) / len(proef)
            lijn = codeer(p)
            h = oud.get(str(lijn))
            if h is None:
                for model in ([dh, cop] if v in grondig else [cop]):
                    if model not in klaar:
                        model.vak(v)
                        klaar.add(model)
                    if model is dh and v not in vl and np.isnan(dh(*np.asarray(p).T)).mean() > 0.2:
                        continue  # over de grens van Vlaanderen
                    h = hoogtes(model, p, brug if model is dh else None)
                    op_grond += model is dh
                    break
                nieuw += 1
                nieuw_hier += 1
            mijn = []
            for i in sorted(i for i in r if i >= 0):
                if i not in rn:
                    rn[i] = len(rt)
                    rt.append(routes[i])
                mijn.append(rn[i])
            tr.append([knoop(a), knoop(b), round(l), groen, round(z), round(d), lijn, h, mijn])
        # Wat in hetzelfde knooppunt samenkomt, krijgt daar dezelfde hoogte.
        bij = collections.defaultdict(list)
        for t in tr:
            if t[7]:
                bij[t[0]].append(t[7][0])
                bij[t[1]].append(t[7][-1])
        for t in tr:
            if t[7] and str(t[6]) not in oud:
                t[7][0], t[7][-1] = (round(sum(bij[k]) / len(bij[k])) for k in t[:2])
        # Banken en toiletten: alleen dicht bij een pad. Uitzichtpunten iets ruimer.
        boom = shapely.STRtree(vormen)
        k = mx(knopen[0][1])
        dicht = []
        for p in pp[v]:
            punt = shapely.Point(p[1] * k, p[2] * MY)
            if len(boom.query(punt, predicate="dwithin", distance={"bank": 40, "toilet": 300, "uitzicht": 300}[p[0]])):
                dicht.append(p)
        data = {"v": VERSIE, "bron": "vl" if v in vl else "osm", "knopen": knopen, "trajecten": tr, "routes": rt, "plekken": dicht, "haltes": hp[v]}
        if nieuw_hier and op_grond > 0.8 * nieuw_hier or was_grond and not nieuw_hier:
            data["grond"] = 1  # de hoogtes zijn die van de grond, niet van daken en bomen
        with open(pad, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
        totaal += os.path.getsize(pad)
        if n % 25 == 0:
            zeg(f"vak {n + 1} van {len(per)}, {totaal / 1e6:.1f} MB")
    for f in os.listdir(uitmap):  # vakken van een vorige keer waar nu geen routes meer zijn
        if re.fullmatch(r"\d+_\d+\.json", f) and tuple(map(int, f[:-5].split("_"))) not in per:
            os.remove(os.path.join(uitmap, f))
    with open(os.path.join(uitmap, f"land-{land.replace('/', '_')}.json"), "w", encoding="utf-8") as fh:
        json.dump({"land": land, "datum": time.strftime("%Y-%m-%d"), "vakken": sorted(f"{a}_{b}" for a, b in per), "km": round(sum(lengte(e[2]) for r in per.values() for e in r) / 1000)}, fh)
    zeg(len(per), "vakken,", f"{totaal / 1e6:.1f} MB,", nieuw, "hoogteprofielen opgehaald")


if __name__ == "__main__":
    main(*sys.argv[1:])
