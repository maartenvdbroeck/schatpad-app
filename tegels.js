// De kaart: leest vectortegels van OpenFreeMap (OpenStreetMap-gegevens), tekent ze in de kleuren van Schatpad en haalt er de straten en paden uit.

const BRON = 'https://tiles.openfreemap.org/planet';
export const DIEPST = 14; // dieper bestaan er geen tegels; dan wordt deze vergroot

// ---------- Lezen ----------

function lezer(b, i = 0, eind = b.length) {
  const getal = () => { let r = 0, m = 1, c; do { c = b[i++]; r += (c & 127) * m; m *= 128; } while (c > 127); return r; };
  return {
    getal,
    get klaar() { return i >= eind; },
    veld() { const t = getal(); return [t >> 3, t & 7]; },
    stuk() { const n = getal(), van = i; i += n; return [van, i]; },
    over(soort) { if (soort === 0) getal(); else if (soort === 1) i += 8; else if (soort === 5) i += 4; else { const n = getal(); i += n; } },
    kommagetal(n) { const v = new DataView(b.buffer, b.byteOffset + i, n); i += n; return n === 4 ? v.getFloat32(0, true) : v.getFloat64(0, true); },
  };
}

/** Zet een vectortegel om naar { laag: { omvang, delen: [{ soort, lijnen, ...kenmerken }] } }. Soort 1 is een punt, 2 een lijn, 3 een vlak. */
export function leesTegel(b, lagen) {
  const uit = {}, tekst = new TextDecoder(), r = lezer(b);
  while (!r.klaar) {
    const [nr, soort] = r.veld();
    if (nr !== 3) { r.over(soort); continue; }
    const [van, eind] = r.stuk(), l = lezer(b, van, eind), sleutels = [], waarden = [], delen = [];
    let naam = '', omvang = 4096;
    while (!l.klaar) {
      const [n, s] = l.veld();
      if (n === 1) naam = tekst.decode(b.subarray(...l.stuk()));
      else if (n === 2) delen.push(l.stuk());
      else if (n === 3) sleutels.push(tekst.decode(b.subarray(...l.stuk())));
      else if (n === 4) {
        const w = lezer(b, ...l.stuk());
        let v = null;
        while (!w.klaar) {
          const [k, t] = w.veld();
          if (k === 1) v = tekst.decode(b.subarray(...w.stuk()));
          else if (k === 2 || k === 3) v = w.kommagetal(k === 2 ? 4 : 8);
          else if (k === 6) { const g = w.getal(); v = g % 2 ? -(g + 1) / 2 : g / 2; } else if (k === 7) v = !!w.getal(); else if (t === 0) v = w.getal(); else w.over(t);
        }
        waarden.push(v);
      } else if (n === 5) omvang = l.getal(); else l.over(s);
    }
    if (lagen.includes(naam)) uit[naam] = { omvang, delen: delen.map((d) => leesDeel(b, d, sleutels, waarden)) };
  }
  return uit;
}

function leesDeel(b, [van, eind], sleutels, waarden) {
  const r = lezer(b, van, eind), deel = { soort: 0, lijnen: [] };
  while (!r.klaar) {
    const [n, s] = r.veld();
    if (n === 2) { const t = lezer(b, ...r.stuk()); while (!t.klaar) { const k = t.getal(), w = t.getal(); deel[sleutels[k]] = waarden[w]; } }
    else if (n === 3) deel.soort = r.getal();
    else if (n === 4) {
      const g = lezer(b, ...r.stuk()), zig = (v) => (v % 2 ? -(v + 1) / 2 : v / 2);
      let x = 0, y = 0, lijn = null;
      while (!g.klaar) {
        const c = g.getal(), wat = c & 7;
        if (wat === 7) { if (lijn) lijn.push(lijn[0]); continue; }
        for (let k = c >> 3; k; k--) {
          x += zig(g.getal()); y += zig(g.getal());
          if (wat === 1) deel.lijnen.push(lijn = []);
          lijn.push([x, y]);
        }
      }
    } else r.over(s);
  }
  return deel;
}

// ---------- Ophalen ----------

const LAGEN = ['landcover', 'landuse', 'park', 'water', 'waterway', 'transportation', 'place'];
let adres = null;
const tegels = new Map(); // de laatst gebruikte achteraan

/** Eén tegel, gelezen. Wat al opgehaald is, komt uit het geheugen. */
export function haalTegel(z, x, y) {
  const n = 2 ** z, naam = `${z}/${((x % n) + n) % n}/${y}`;
  if (y < 0 || y >= n) return Promise.resolve({});
  let t = tegels.get(naam);
  if (t) tegels.delete(naam);
  else {
    adres ??= fetch(BRON).then((r) => { if (!r.ok) throw new Error(`kaart: ${r.status}`); return r.json(); }).then((j) => j.tiles[0]);
    adres.catch(() => { adres = null; });
    t = adres.then((a) => fetch(a.replace('{z}/{x}/{y}', naam))).then(async (r) => {
      if (!r.ok && r.status !== 404) throw new Error(`kaart: ${r.status}`);
      return r.ok ? leesTegel(new Uint8Array(await r.arrayBuffer()), LAGEN) : {};
    });
    t.catch(() => tegels.delete(naam));
  }
  tegels.set(naam, t);
  if (tegels.size > 160) tegels.delete(tegels.keys().next().value);
  return t;
}

// ---------- Tekenen ----------

const GROEN = { wood: 'bos', grass: 'groen', wetland: 'groen', sand: 'zand', ice: 'papier', rock: 'bebouwd', farmland: null };
const GEBRUIK = { residential: 'bebouwd', suburb: 'bebouwd', quarter: 'bebouwd', neighbourhood: 'bebouwd', commercial: 'bebouwd', industrial: 'bebouwd', retail: 'bebouwd', cemetery: 'park', pitch: 'groen', playground: 'groen' };
// Per klasse: kleur, vanaf welk zoomniveau, en de dikte op zoom 14.
const WEGEN = { motorway: ['weg', 5, 3.5], trunk: ['weg', 6, 3.5], primary: ['weg', 8, 3.5], secondary: ['weg', 9, 3], tertiary: ['weg', 11, 2.4], minor: ['straat', 12, 2], service: ['straat', 14, 1.2], track: ['pad', 13, 1.2], path: ['pad', 13, 1.1], rail: ['tram', 11, 1.4], transit: ['tram', 12, 1.4] };

/** Tekent een tegel op een doek. `zoom` is dat van de kaart; `deel` zegt welk stuk van de tegel in beeld komt, als [schaal, links, boven] in pixels. */
export function teken(ctx, lagen, zoom, [schaal, dx, dy], kleur) {
  const pad = (d, factor) => { for (const l of d.lijnen) l.forEach(([x, y], i) => (i ? ctx.lineTo(x * factor - dx, y * factor - dy) : ctx.moveTo(x * factor - dx, y * factor - dy))); };
  const vlak = (laag, kies) => {
    if (!laag) return;
    const per = new Map();
    for (const d of laag.delen) { const k = d.soort === 3 && kies(d); if (k) per.has(k) ? per.get(k).push(d) : per.set(k, [d]); }
    for (const [k, rij] of per) { ctx.fillStyle = kleur(k); ctx.beginPath(); for (const d of rij) pad(d, schaal / laag.omvang); ctx.fill('evenodd'); }
  };
  vlak(lagen.landuse, (d) => GEBRUIK[d.class]);
  vlak(lagen.landcover, (d) => (d.subclass === 'park' || d.subclass === 'recreation_ground' || d.subclass === 'village_green' ? 'park' : GROEN[d.class]));
  vlak(lagen.water, () => 'water');
  const lijnen = (laag, kies) => {
    if (!laag) return;
    const per = new Map();
    for (const d of laag.delen) { const k = d.soort === 2 && kies(d); if (!k) continue; const n = k.join(); per.has(n) ? per.get(n).rij.push(d) : per.set(n, { k, rij: [d] }); }
    for (const { k: [, naam, dik, streep], rij } of [...per.values()].sort((a, b) => a.k[0] - b.k[0])) {
      ctx.strokeStyle = kleur(naam); ctx.lineWidth = dik; ctx.setLineDash(streep ? [4, 3] : []);
      ctx.beginPath(); for (const d of rij) pad(d, schaal / laag.omvang); ctx.stroke();
    }
    ctx.setLineDash([]);
  };
  const groei = Math.min(4, Math.max(0.45, 1.35 ** (zoom - 14)));
  ctx.lineJoin = 'round';
  lijnen(lagen.waterway, (d) => (zoom >= (d.class === 'river' ? 8 : 13) && d.brunnel !== 'tunnel' ? [0, 'water', (d.class === 'river' ? 2.4 : 1.5) * groei] : null));
  lijnen(lagen.transportation, (d) => {
    const [naam, vanaf, dik] = WEGEN[d.class] || [];
    if (!naam || zoom < vanaf || (d.brunnel === 'tunnel' && naam === 'tram') || d.subclass === 'subway') return null;
    return [{ pad: 1, straat: 2, weg: 3, tram: 4 }[naam], naam, dik * groei, naam === 'pad'];
  });
}

/** Steden en dorpen uit een tegel, als { naam, punt, soort, rang }. */
export function plaatsnamen(lagen, z, x, y) {
  return (lagen.place?.delen || []).filter((d) => d.soort === 1 && /^(city|town|village|hamlet|suburb|quarter)$/.test(d.class)).map((d) => ({
    naam: d['name:nl'] || d['name:latin'] || d.name, soort: d.class, rang: d.rank || 99, punt: naarPunt(z, x + d.lijnen[0][0][0] / lagen.place.omvang, y + d.lijnen[0][0][1] / lagen.place.omvang),
  })).filter((p) => p.naam);
}

export const naarPunt = (z, x, y) => [x / 2 ** z * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI];
export const naarTegel = (z, [lon, lat]) => [(lon + 180) / 360 * 2 ** z, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z];

/** De tegels op het diepste niveau die een gebied [west, zuid, oost, noord] bedekken. */
export function tegelsVoor([w, z, o, n]) {
  const [x0, y0] = naarTegel(DIEPST, [w, n]).map(Math.floor), [x1, y1] = naarTegel(DIEPST, [o, z]).map(Math.floor), uit = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) uit.push([x, y]);
  return uit;
}

// ---------- Straten en paden als netwerk ----------

const TE_VOET = new Set(['primary', 'secondary', 'tertiary', 'minor', 'service', 'track', 'path']);
const DRUK = new Set(['primary', 'secondary']);
const M = 4096, KNIP = 64; // eenheden per tegel, en de maat van een vakje om te zoeken

/** Knipt een lijn af op de rand van de tegel, zodat ze precies aansluit op die van de tegel ernaast. */
function binnen(lijn) {
  const uit = [];
  let nu = null;
  for (let i = 1; i < lijn.length; i++) {
    const [x0, y0] = lijn[i - 1], dx = lijn[i][0] - x0, dy = lijn[i][1] - y0;
    let a = 0, b = 1;
    for (const [p, q] of [[-dx, x0], [dx, M - x0], [-dy, y0], [dy, M - y0]]) {
      if (!p) { if (q < 0) a = 2; continue; }
      if (p < 0) a = Math.max(a, q / p); else b = Math.min(b, q / p);
    }
    if (a > b) { nu = null; continue; }
    if (!nu || a > 0) uit.push(nu = [[x0 + a * dx, y0 + a * dy]]);
    nu.push([x0 + b * dx, y0 + b * dy]);
    if (b < 1) nu = null;
  }
  return uit;
}

/**
 * Bouwt uit tegels ([x, y, lagen]) een netwerk van straten en paden, in de vorm die `wegenVanaf` verwacht.
 * Een kruising telt als er een kruispunt is: niet waar een brug of tunnel in het spel is.
 */
export function stratenUit(rij, gebied) {
  const lijnen = [];
  const x0 = Math.min(...rij.map((t) => t[0])), y0 = Math.min(...rij.map((t) => t[1]));
  for (const [tx, ty, { transportation: laag }] of rij) {
    for (const d of laag?.delen || []) {
      if (d.soort !== 2 || !TE_VOET.has(d.class) || d.access === 'no' || d.foot === 'no' || d.subclass === 'cycleway' && d.foot === 'no') continue;
      const f = M / laag.omvang;
      for (const l of d.lijnen) for (const s of binnen(f === 1 ? l : l.map(([x, y]) => [x * f, y * f]))) {
        lijnen.push({ p: s.map(([x, y]) => [x + (tx - x0) * M, y + (ty - y0) * M]), brug: d.brunnel === 'bridge' || d.brunnel === 'tunnel', druk: DRUK.has(d.class), klasse: d.class, zacht: d.surface ? d.surface === 'unpaved' : d.class === 'track' || (d.class === 'path' && d.subclass !== 'footway' && d.subclass !== 'pedestrian' && d.subclass !== 'cycleway' && d.subclass !== 'steps') });
      }
    }
  }
  // Alle stukjes in een raster, om te vinden wat elkaar kruist of raakt.
  const raster = new Map(), sleutel = (i, j) => i * 100003 + j;
  const vakjes = (a, b, doe, r = 0) => {
    for (let i = Math.floor((Math.min(a[0], b[0]) - r) / KNIP); i <= Math.floor((Math.max(a[0], b[0]) + r) / KNIP); i++) {
      for (let j = Math.floor((Math.min(a[1], b[1]) - r) / KNIP); j <= Math.floor((Math.max(a[1], b[1]) + r) / KNIP); j++) doe(sleutel(i, j));
    }
  };
  const stukken = [];
  lijnen.forEach((l) => { l.snee = l.p.slice(1).map(() => []); for (let i = 1; i < l.p.length; i++) { const s = { l, i, a: l.p[i - 1], b: l.p[i], n: stukken.length }; stukken.push(s); vakjes(s.a, s.b, (k) => { raster.has(k) ? raster.get(k).push(s) : raster.set(k, [s]); }); } });
  const RAAK = 3; // ongeveer een meter
  for (const l of lijnen) for (const e of [l.p[0], l.p.at(-1)]) { // een uiteinde op een andere weg
    const gezien = new Set();
    vakjes(e, e, (k) => { for (const s of raster.get(k) || []) {
      if (s.l === l || gezien.has(s)) continue;
      gezien.add(s);
      const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l2 = dx * dx + dy * dy, f = l2 ? Math.max(0, Math.min(1, ((e[0] - s.a[0]) * dx + (e[1] - s.a[1]) * dy) / l2)) : 0;
      if (Math.hypot(s.a[0] + f * dx - e[0], s.a[1] + f * dy - e[1]) <= RAAK) s.l.snee[s.i - 1].push([f, e]);
    } }, RAAK);
  }
  for (const vak of raster.values()) for (let i = 0; i < vak.length; i++) for (let j = i + 1; j < vak.length; j++) {
    const s = vak[i], t = vak[j];
    if (s.l === t.l || s.l.brug || t.l.brug) continue;
    const ax = s.b[0] - s.a[0], ay = s.b[1] - s.a[1], bx = t.b[0] - t.a[0], by = t.b[1] - t.a[1], d = ax * by - ay * bx;
    if (!d) continue;
    const cx = t.a[0] - s.a[0], cy = t.a[1] - s.a[1], f = (cx * by - cy * bx) / d, g = (cx * ay - cy * ax) / d;
    if (f < 0 || f > 1 || g < 0 || g > 1) continue;
    const p = [s.a[0] + f * ax, s.a[1] + f * ay];
    s.l.snee[s.i - 1].push([f, p]); t.l.snee[t.i - 1].push([g, p]);
  }
  // Knopen: wat hoogstens een meter uiteen ligt, is hetzelfde kruispunt.
  const knoopVak = new Map(), knopen = [];
  const knoop = (p) => {
    const i = Math.floor(p[0] / 8), j = Math.floor(p[1] / 8);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const n of knoopVak.get(sleutel(a, b)) || []) if (Math.hypot(knopen[n][0] - p[0], knopen[n][1] - p[1]) <= RAAK) return n;
    const n = knopen.push(p) - 1, k = sleutel(i, j);
    knoopVak.has(k) ? knoopVak.get(k).push(n) : knoopVak.set(k, [n]);
    return n;
  };
  const geo = ([x, y]) => naarPunt(DIEPST, x / M + x0, y / M + y0);
  const randen = [], buren = [];
  const voeg = (a, b, p, l) => {
    if (a === b && p.length < 3) return;
    const lijn = [knopen[a], ...p.slice(1, -1), knopen[b]].map(geo), xs = lijn.map((q) => q[0]), ys = lijn.map((q) => q[1]), kx = 111320 * Math.cos(ys[0] * Math.PI / 180);
    let meter = 0;
    for (let i = 1; i < lijn.length; i++) meter += Math.hypot((xs[i] - xs[i - 1]) * kx, (ys[i] - ys[i - 1]) * 110574);
    const n = randen.push({ a, b, meter, zwaar: l.druk ? 1.5 : 1, druk: l.druk, zacht: l.zacht, lijn, vak: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }) - 1;
    (buren[a] ??= []).push(n); if (a !== b) (buren[b] ??= []).push(n);
  };
  for (const l of lijnen) {
    let van = knoop(l.p[0]), p = [l.p[0]];
    for (let i = 1; i < l.p.length; i++) {
      for (const [, q] of l.snee[i - 1].sort((a, b) => a[0] - b[0])) { const k = knoop(q); p.push(q); if (k !== van) { voeg(van, k, p, l); van = k; p = [q]; } else if (p.length > 1 && p.length < 3) p = [q]; }
      p.push(l.p[i]);
    }
    voeg(van, knoop(l.p.at(-1)), p, l);
  }
  for (let i = 0; i < knopen.length; i++) buren[i] ??= [];
  return { randen, buren, punten: knopen.map(geo), gebied };
}

/** Zegt van een plaats of ze in het groen ligt, volgens bos, heide, park, duin en moeras op tegels ([x, y, lagen]). */
export function natuurIn(rij) {
  const per = new Map(rij.map(([tx, ty, { landcover: laag }]) => [`${tx} ${ty}`, (laag?.delen || []).filter((d) => d.soort === 3 && /^(wood|grass|sand|wetland|rock)$/.test(d.class)).map((d) => {
    const alle = d.lijnen.flat(), xs = alle.map((p) => p[0]), ys = alle.map((p) => p[1]), f = laag.omvang;
    return { f, lijnen: d.lijnen, vak: xs.reduce(([a, b, c, e], x, i) => [Math.min(a, x), Math.min(b, ys[i]), Math.max(c, x), Math.max(e, ys[i])], [Infinity, Infinity, -Infinity, -Infinity]) };
  })]));
  return (punt) => {
    const [x, y] = naarTegel(DIEPST, punt), tx = Math.floor(x), ty = Math.floor(y);
    return (per.get(`${tx} ${ty}`) || []).some(({ f, lijnen, vak: [a, b, c, d] }) => {
      const px = (x - tx) * f, py = (y - ty) * f;
      if (px < a || px > c || py < b || py > d) return false;
      let binnenin = false;
      for (const l of lijnen) for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > py) !== (l[j][1] > py) && px < (l[j][0] - l[i][0]) * (py - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) binnenin = !binnenin;
      return binnenin;
    });
  };
}
