// Rekenwerk van Schatpad, zonder scherm: netwerk, wandelingen, geocaches en GPX.

const RAD = Math.PI / 180;
const MY = 110574;

export function afstand([x1, y1], [x2, y2]) {
  return Math.hypot((x1 - x2) * 111320 * Math.cos(y1 * RAD), (y1 - y2) * MY);
}

/** Zet [dx,dy,dx,dy,...] in eenheden van 1e-5 graad om naar [[lon,lat],...]. */
export function decodeer(rij) {
  const uit = [];
  let x = 0, y = 0;
  for (let i = 0; i < rij.length; i += 2) {
    x += rij[i]; y += rij[i + 1];
    uit.push([x / 1e5, y / 1e5]);
  }
  return uit;
}

export function maakNetwerk(data) {
  const knopen = data.knopen.map(([lon, lat, nr]) => ({ punt: [lon, lat], nr, buren: [] }));
  const trajecten = data.trajecten.map(([a, b, lengte, natuur, onverhard, lijn], i) => {
    knopen[a].buren.push({ naar: b, traject: i });
    knopen[b].buren.push({ naar: a, traject: i });
    return { a, b, lengte, natuur, onverhard, lijn: decodeer(lijn) };
  });
  return { knopen, trajecten, datum: data.datum };
}

/** Een leeg netwerk, dat groeit met elk vak dat erbij komt. Wat erin staat, verhuist nooit: een nummer blijft geldig. */
export const leegNetwerk = () => ({ knopen: [], trajecten: [], routes: [], plekken: [], haltes: [], datum: '', opPlaats: new Map(), opRoute: new Map() });
const plaats = ([x, y]) => `${Math.round(x * 1e5)} ${Math.round(y * 1e5)}`;

/** Voegt een vak uit gebieden/ toe. Knopen op dezelfde plaats in twee vakken worden één knoop. */
export function voegVakToe(net, data) {
  const eerste = net.knopen.length;
  const volg = data.knopen.map(([x, y, nr]) => {
    const punt = [x, y], sleutel = plaats(punt);
    let i = net.opPlaats.get(sleutel);
    if (i === undefined && eerste) { // twee bronnen leggen hetzelfde kruispunt net niet op dezelfde plaats
      i = net.knopen.findIndex((k, n) => n < eerste && k.bron && k.bron !== data.bron && Math.abs(k.punt[1] - y) < 2e-4 && afstand(k.punt, punt) < 20);
      if (i < 0) i = undefined;
    }
    if (i === undefined) i = net.knopen.push({ punt, nr, buren: [], bron: data.bron }) - 1;
    else net.knopen[i].nr ||= nr;
    net.opPlaats.set(sleutel, i);
    return i;
  });
  const routes = data.routes.map((r) => {
    const sleutel = r.slice(0, 3).join('|');
    if (!net.opRoute.has(sleutel)) net.opRoute.set(sleutel, net.routes.push({ naam: r[0], ref: r[1], net: r[2] }) - 1);
    return net.opRoute.get(sleutel);
  });
  const plekken = data.plekken.map(([soort, x, y, naam, bron, extra]) => ({ soort, punt: [x, y], naam, bron, extra }));
  const uitzicht = plekken.filter((p) => p.soort === 'uitzicht'), begin = net.plekken.length;
  net.plekken.push(...plekken);
  net.haltes.push(...data.haltes.map(([naam, x, y, soort]) => ({ naam, punt: [x, y], soort })));
  for (const [ka, kb, lengte, natuur, onverhard, druk, rij, hoogte, bij = []] of data.trajecten) {
    const a = volg[ka], b = volg[kb], lijn = decodeer(rij);
    const i = net.trajecten.push({
      a, b, lengte, natuur, onverhard, druk, lijn, ruw: data.bron !== 'vl' && !data.grond, routes: bij.map((n) => routes[n]),
      hoogte: hoogte && hoogte.map((h, n) => [lengte * n / (hoogte.length - 1), h / 10]),
      uitzicht: uitzicht.flatMap((p) => (Math.abs(p.punt[1] - lijn[0][1]) < 0.1 && totLijn(p.punt, lijn).meter <= LANGS.uitzicht ? [begin + plekken.indexOf(p)] : [])),
    }) - 1;
    net.knopen[a].buren.push({ naar: b, traject: i });
    net.knopen[b].buren.push({ naar: a, traject: i });
  }
  net.opCode = null;
}

/**
 * Voor een streek zonder bewegwijzerde routes: maakt een netwerk van paden en rustige straten, los van de rest.
 * Doodlopende stukken vallen weg, want een rondje heeft er niets aan. `natuur(punt)` zegt of een plaats in het groen ligt.
 */
export function voegPadenToe(net, straten, natuur) {
  const buren = straten.buren.map((rij) => new Set(rij.filter((i) => !straten.randen[i].druk && straten.randen[i].a !== straten.randen[i].b)));
  const ander = (i, k) => (straten.randen[i].a === k ? straten.randen[i].b : straten.randen[i].a);
  const weg = [...buren.keys()].filter((k) => buren[k].size === 1);
  while (weg.length) { const k = weg.pop(); if (buren[k].size !== 1) continue; const [i] = buren[k], o = ander(i, k); buren[k].clear(); buren[o].delete(i); if (buren[o].size === 1) weg.push(o); }
  const gezien = new Set();
  const knoop = (k) => {
    const punt = straten.punten[k], sleutel = `pad ${plaats(punt)}`;
    if (!net.opPlaats.has(sleutel)) net.opPlaats.set(sleutel, net.knopen.push({ punt, nr: 0, buren: [], straat: true }) - 1);
    return net.opPlaats.get(sleutel);
  };
  buren.forEach((rij, begin) => {
    if (rij.size < 3) return;
    for (const eerste of rij) {
      if (gezien.has(eerste)) continue;
      const lijn = [straten.punten[begin]];
      let k = begin, i = eerste, lengte = 0, zacht = 0;
      for (;;) {
        gezien.add(i);
        const r = straten.randen[i], deel = r.a === k ? r.lijn : [...r.lijn].reverse();
        lijn.push(...deel.slice(1)); lengte += r.meter; if (r.zacht) zacht += r.meter;
        k = ander(i, k);
        if (buren[k].size !== 2 || k === begin) break;
        i = [...buren[k]].find((n) => n !== i);
        if (i === undefined) break;
      }
      if (k === begin || lengte < 1) continue;
      const a = knoop(begin), b = knoop(k);
      const half = puntOp(lijn, lengte / 2);
      if (net.knopen[a].buren.some((v) => { const t = net.trajecten[v.traject]; return v.naar === b && Math.abs(t.lengte - lengte) < 2 && afstand(puntOp(t.lijn, t.lengte / 2), half) < 5; })) continue; // al gekend van een vorige keer
      const proef = Array.from({ length: Math.max(1, Math.round(lengte / 100)) }, (_, n, m = Math.max(1, Math.round(lengte / 100))) => puntOp(lijn, lengte * (n + 0.5) / m));
      const t = net.trajecten.push({ a, b, lengte, natuur: Math.round(100 * proef.filter(natuur).length / proef.length), onverhard: Math.round(100 * zacht / lengte), druk: 0, lijn, hoogte: null, uitzicht: [], straat: true }) - 1;
      net.knopen[a].buren.push({ naar: b, traject: t });
      net.knopen[b].buren.push({ naar: a, traject: t });
    }
  });
  net.opCode = null;
}

/** De bewegwijzerde routes die minstens een vierde van een wandeling dragen, de langste eerst. */
export function routesVan(net, w) {
  const meter = new Map();
  for (const t of new Set(w.trajecten)) for (const r of net.trajecten[t].routes || []) meter.set(r, (meter.get(r) || 0) + net.trajecten[t].lengte);
  return [...meter].filter(([r, m]) => net.routes[r].naam && m >= w.lengte / 4).sort((p, q) => q[1] - p[1]).map(([r]) => net.routes[r]);
}

/** De dichtste knoop. Gewone paden tellen alleen mee als je er zelf om vraagt. */
export function dichtsteKnoop(net, punt, mag = (k) => !k.straat) {
  let beste = -1, d = Infinity;
  net.knopen.forEach((k, i) => {
    if (!k.buren.length || !mag(k)) return;
    const e = afstand(k.punt, punt);
    if (e < d) { d = e; beste = i; }
  });
  return { knoop: beste, meter: Math.round(d) };
}

/** Een wachtrij die telkens het laagste getal eerst geeft. */
function maakHoop() {
  const hoop = [];
  return {
    get leeg() { return !hoop.length; },
    duw(k, u) { let i = hoop.push([k, u]) - 1; while (i) { const o = (i - 1) >> 1; if (hoop[o][0] <= hoop[i][0]) break; [hoop[o], hoop[i]] = [hoop[i], hoop[o]]; i = o; } },
    trek() {
      const top = hoop[0], laatste = hoop.pop();
      if (hoop.length) {
        hoop[0] = laatste;
        for (let i = 0; ;) {
          let k = 2 * i + 1;
          if (k >= hoop.length) break;
          if (hoop[k + 1]?.[0] < hoop[k][0]) k++;
          if (hoop[i][0] <= hoop[k][0]) break;
          [hoop[i], hoop[k]] = [hoop[k], hoop[i]]; i = k;
        }
      }
      return top;
    },
  };
}

/** Kortste afstand van elke knoop tot het doel (Dijkstra), niet verder dan `tot`. Trajecten in `zwaar` tellen anderhalf keer. */
export function afstandenTot(net, doel, zwaar = new Set(), tot = Infinity) {
  const d = new Array(net.knopen.length).fill(Infinity), via = [], hoop = maakHoop();
  d[doel] = 0; hoop.duw(0, doel);
  while (!hoop.leeg) {
    const [k, u] = hoop.trek();
    if (k > d[u]) continue;
    for (const { naar, traject } of net.knopen[u].buren) {
      const n = k + net.trajecten[traject].lengte * (zwaar.has(traject) ? 1.5 : 1);
      if (n < d[naar] && n <= tot) { d[naar] = n; via[naar] = { knoop: u, traject }; hoop.duw(n, naar); }
    }
  }
  return { d, via };
}

const STAPPEN = 800000; // rem op het zoeken, zodat een telefoon niet vastloopt

/** Husselt een rij, telkens op dezelfde manier bij hetzelfde begingetal. */
function hussel(rij, toeval) {
  const uit = [...rij];
  for (let i = uit.length - 1; i > 0; i--) { const j = Math.floor(toeval() * (i + 1)); [uit[i], uit[j]] = [uit[j], uit[i]]; }
  return uit;
}
function dobbel(s) { return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }

/** Alle paden van min tot max meter. Zijn het er te veel, dan een gespreide greep in alle richtingen. */
function zoekPaden(net, van, naar, min, max, budget = STAPPEN, dicht = null, teller = { op: 0 }) {
  const rest = afstandenTot(net, naar, undefined, max).d;
  if (dicht) for (const i of dicht) rest[i] = Infinity;
  const alles = loopPaden(net, van, naar, min, max, rest, budget, null);
  teller.op += alles.stappen;
  if (alles.klaar) { dicht?.add(van); return alles.uit; }
  const greep = new Map(), PROEVEN = 60;
  for (let i = 1; i <= PROEVEN; i++) {
    const proef = loopPaden(net, van, naar, min, max, rest, budget / PROEVEN, dobbel(i * 7919));
    teller.op += proef.stappen;
    for (const w of proef.uit) greep.set(w.trajecten.join(), w);
  }
  return [...greep.values()];
}

function loopPaden(net, van, naar, min, max, rest, budget, toeval) {
  const uit = [], bezocht = new Set([van]);
  const knopen = [van], trajecten = [];
  let stappen = 0;
  const stap = (u, lengte) => {
    const { buren } = net.knopen[u];
    for (const { naar: v, traject: t } of toeval ? hussel(buren, toeval) : buren) {
      if (++stappen > budget) return;
      const l = lengte + net.trajecten[t].lengte;
      if (l + rest[v] > max) continue;
      if (v === naar) {
        // Een rondje heeft minstens drie trajecten; heen en terug over hetzelfde pad telt niet.
        if (l >= min && (van !== naar || trajecten.length >= 2)) {
          uit.push({ knopen: [...knopen, v], trajecten: [...trajecten, t], lengte: l });
        }
        continue;
      }
      if (bezocht.has(v)) continue;
      bezocht.add(v); knopen.push(v); trajecten.push(t);
      stap(v, l);
      bezocht.delete(v); knopen.pop(); trajecten.pop();
    }
  };
  stap(van, 0);
  return { uit, stappen, klaar: stappen <= budget };
}

function verrijk(net, w) {
  // Van een eigen stuk over straten kennen we natuur en onverhard niet; dat telt niet mee.
  const bekend = w.trajecten.map((t) => net.trajecten[t]).filter((t) => t.natuur !== null), totaal = bekend.reduce((s, t) => s + t.lengte, 0);
  const som = (veld) => (totaal ? Math.round(bekend.reduce((s, t) => s + t[veld] * t.lengte, 0) / totaal) : 0);
  w.natuur = som('natuur');
  w.onverhard = som('onverhard');
  w.sleutel = [...w.trajecten].sort((a, b) => a - b).join('-');
  return w;
}

/** De lichtste weg van elke knoop naar `doel`, waarbij groen en onverhard korter aanvoelen en `zwaar` langer. */
function rustigste(net, doel, zwaar, tot) {
  const d = new Float64Array(net.knopen.length).fill(Infinity), via = [], hoop = maakHoop();
  d[doel] = 0; hoop.duw(0, doel);
  while (!hoop.leeg) {
    const [k, u] = hoop.trek();
    if (k > d[u]) continue;
    for (const v of net.knopen[u].buren) {
      const t = net.trajecten[v.traject], n = k + (t.last ??= t.lengte * (1.2 - t.natuur / 250 - t.onverhard / 400)) * (zwaar.has(v.traject) ? 4 : 1);
      if (n <= tot && n < d[v.naar]) { d[v.naar] = n; via[v.naar] = { knoop: u, traject: v.traject }; hoop.duw(n, v.naar); }
    }
  }
  return via;
}
/**
 * Wandelingen over gewone paden. Daar zijn te veel splitsingen om alles te proberen: we gaan in elke richting langs
 * een paar tussenpunten op de juiste afstand, over de rustigste weg en liefst niet twee keer over dezelfde.
 */
function overPaden(net, van, naar, min, max) {
  const uit = new Map(), [x0, y0] = net.knopen[van].punt, kx = 111320 * Math.cos(y0 * RAD), midden = (min + max) / 2;
  const mag = (k) => k.straat && k.buren.length > 1, rond = van === naar, [x1, y1] = net.knopen[naar].punt;
  const plan = [];
  const bij = (x, y) => { const { knoop, meter } = dichtsteKnoop(net, [x0 + x / kx, y0 + y / MY], mag); return meter < 400 ? knoop : null; };
  if (rond) for (let i = 0; i < 16; i++) { const h = i * Math.PI / 8, straal = midden * [0.23, 0.29][i % 2]; plan.push([bij(straal * Math.cos(h), straal * Math.sin(h)), bij(straal * Math.cos(h + 1.1), straal * Math.sin(h + 1.1))]); }
  else {
    const dx = (x1 - x0) * kx, dy = (y1 - y0) * MY, l = Math.hypot(dx, dy) || 1, breed = Math.sqrt(Math.max(0, (midden / 1.25) ** 2 - l * l)) / 2;
    plan.push([]);
    for (const f of [-1, -0.6, 0.6, 1]) plan.push([bij(dx / 2 - dy / l * breed * f, dy / 2 + dx / l * breed * f)]);
  }
  for (const punten of plan) {
    if (punten.includes(null)) continue;
    const knopen = [van], trajecten = [], zwaar = new Set();
    let mis = false;
    for (const doel of [...punten, naar]) {
      const via = rustigste(net, doel, zwaar, max * 0.8);
      while (knopen.at(-1) !== doel) {
        const v = via[knopen.at(-1)];
        if (!v) { mis = true; break; }
        if (trajecten.at(-1) === v.traject) { trajecten.pop(); knopen.pop(); } else { trajecten.push(v.traject); knopen.push(v.knoop); } // geen uitstapje heen en terug
        zwaar.add(v.traject);
      }
      if (mis) break;
    }
    while (!mis && trajecten.length > 1 && rond && trajecten[0] === trajecten.at(-1)) { trajecten.shift(); trajecten.pop(); knopen.shift(); knopen.pop(); }
    const lengte = trajecten.reduce((s, t) => s + net.trajecten[t].lengte, 0);
    if (mis || trajecten.length < (rond ? 3 : 1) || lengte < min || lengte > max) continue;
    const w = verrijk(net, { knopen, trajecten, lengte });
    w.heenWeer = Math.round(100 * trajecten.reduce((s, t, i) => s + (trajecten.indexOf(t) !== i || trajecten.lastIndexOf(t) !== i ? net.trajecten[t].lengte : 0), 0) / lengte);
    if (!uit.has(w.sleutel)) uit.set(w.sleutel, { ...w, naarStart: Math.round(Math.min(...knopen.map((k) => afstand(net.knopen[k].punt, [x0, y0])))) });
  }
  return [...uit.values()];
}

/** Rondjes door de startknoop of door een knoop op wandelafstand daarvan. */
export function rondjes(net, start, min, max, straal = 1000) {
  if (net.knopen[start].straat) return overPaden(net, start, start, min, max);
  const uit = new Map();
  const dichtbij = net.knopen
    .map((k, i) => ({ i, d: k.buren.length > 1 && !k.straat ? afstand(k.punt, net.knopen[start].punt) : Infinity }))
    .filter((k) => k.d <= straal)
    .sort((a, b) => a.d - b.d);
  // Waar veel routes samenkomen, zijn er honderdduizenden rondjes. De beginpunten delen daarom de rekentijd: wat het ene
  // niet nodig heeft, gaat naar de volgende. De helft is voor de greep als alles proberen niet lukt.
  const teller = { op: 0 };
  const klaar = new Set(); // alle rondjes door deze knopen zijn al gevonden
  for (const [n, { i, d }] of dichtbij.entries()) {
    const budget = Math.max(6000, (STAPPEN - teller.op) / (dichtbij.length - n) / 2);
    for (const w of zoekPaden(net, i, i, min, max, budget, klaar, teller)) {
      verrijk(net, w);
      if (!uit.has(w.sleutel)) uit.set(w.sleutel, { ...w, naarStart: Math.round(d) });
    }
  }
  return [...uit.values()];
}

/** Wandelingen van de ene naar de andere knoop. Is alles te lang, dan alleen de kortste. */
export function vanNaar(net, van, naar, min, max) {
  if (van === naar) return { wandelingen: [], buitenBereik: null };
  const { d, via } = afstandenTot(net, naar);
  if (d[van] === Infinity) return { wandelingen: [], buitenBereik: 'geen' };
  const wandelingen = (net.knopen[van].straat ? overPaden(net, van, naar, min, max) : zoekPaden(net, van, naar, min, max)).map((w) => ({ ...verrijk(net, w), naarStart: 0 }));
  if (wandelingen.length) return { wandelingen, buitenBereik: null };
  const kort = { knopen: [van], trajecten: [], lengte: d[van], naarStart: 0 };
  for (let u = van; u !== naar; u = via[u].knoop) { kort.trajecten.push(via[u].traject); kort.knopen.push(via[u].knoop); }
  return { wandelingen: [verrijk(net, kort)], buitenBereik: d[van] > max ? 'langer' : 'korter' };
}

export function lijnVan(net, w) {
  const uit = [];
  w.trajecten.forEach((t, i) => {
    const { a, lijn } = net.trajecten[t];
    const deel = a === w.knopen[i] ? lijn : [...lijn].reverse();
    uit.push(...(i ? deel.slice(1) : deel));
  });
  return uit;
}

/** Afstand van een punt tot een lijn, en hoe ver langs de lijn dat is. */
export function totLijn(punt, lijn) {
  const kx = 111320 * Math.cos(punt[1] * RAD);
  let beste = { meter: Infinity, langs: 0 }, gelopen = 0;
  for (let i = 1; i < lijn.length; i++) {
    const ax = (lijn[i - 1][0] - punt[0]) * kx, ay = (lijn[i - 1][1] - punt[1]) * MY;
    const dx = (lijn[i][0] - lijn[i - 1][0]) * kx, dy = (lijn[i][1] - lijn[i - 1][1]) * MY;
    const l2 = dx * dx + dy * dy, l = Math.sqrt(l2);
    const f = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    const m = Math.hypot(ax + f * dx, ay + f * dy);
    if (m < beste.meter) beste = { meter: m, langs: gelopen + f * l };
    gelopen += l;
  }
  return beste;
}

/** Het punt op een lijn na zoveel meter. */
export function puntOp(lijn, meter) {
  let rest = meter;
  for (let i = 1; i < lijn.length; i++) {
    const [p, q] = [lijn[i - 1], lijn[i]], l = afstand(p, q);
    if (l >= rest && l) return [p[0] + (q[0] - p[0]) * Math.max(0, rest) / l, p[1] + (q[1] - p[1]) * Math.max(0, rest) / l];
    rest -= l;
  }
  return lijn.at(-1);
}

// ---------- Van je eigen plek naar het wandelnetwerk, over straten en paden ----------

/** Straten en paden als netwerk. Drukke wegen tellen zwaarder, zodat een rustige weg voorgaat. */
export function maakStraten({ aantal, straten, hoogte }) {
  const buren = Array.from({ length: aantal }, () => []);
  const randen = straten.map(([a, b, meter, druk, rij], i) => {
    const lijn = decodeer(rij), xs = lijn.map((p) => p[0]), ys = lijn.map((p) => p[1]);
    buren[a].push(i); buren[b].push(i);
    return { a, b, meter, zwaar: druk ? 1.5 : 1, lijn, vak: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  return { randen, buren, hoogte: hoogte?.map((h) => (h === null ? null : h / 10)) };
}

/** Het dichtste punt op een straat: welke straat, hoe ver erlangs en hoe ver ervandaan. */
function opStraat(straten, punt) {
  const { randen } = straten, kx = 111320 * Math.cos(punt[1] * RAD), S = 0.003; // vakjes van ongeveer 200 bij 330 m
  if (!straten.raster) {
    straten.raster = new Map();
    randen.forEach((r, i) => { for (let a = Math.floor(r.vak[0] / S); a <= Math.floor(r.vak[2] / S); a++) for (let b = Math.floor(r.vak[1] / S); b <= Math.floor(r.vak[3] / S); b++) { const n = `${a} ${b}`; straten.raster.has(n) ? straten.raster.get(n).push(i) : straten.raster.set(n, [i]); } });
  }
  let beste = { meter: Infinity };
  const proef = (i) => {
    const r = randen[i], dx = Math.max(r.vak[0] - punt[0], 0, punt[0] - r.vak[2]) * kx, dy = Math.max(r.vak[1] - punt[1], 0, punt[1] - r.vak[3]) * MY;
    if (Math.hypot(dx, dy) >= beste.meter) return;
    const p = totLijn(punt, r.lijn);
    if (p.meter < beste.meter) beste = { rand: i, ...p };
  };
  const x = Math.floor(punt[0] / S), y = Math.floor(punt[1] / S), rand = Math.min(punt[0] - x * S, (x + 1) * S - punt[0]) * kx, hoog = Math.min(punt[1] - y * S, (y + 1) * S - punt[1]) * MY;
  for (const i of straten.raster.get(`${x} ${y}`) || []) proef(i);
  if (beste.meter <= Math.min(rand, hoog)) return beste; // dichter dan de rand van het vakje: daarbuiten ligt niets beters
  for (let a = x - 1; a <= x + 1; a++) for (let b = y - 1; b <= y + 1; b++) if (a !== x || b !== y) for (const i of straten.raster.get(`${a} ${b}`) || []) proef(i);
  if (beste.meter > S * kx) randen.forEach((_, i) => proef(i));
  return beste;
}

/** Het stuk van een lijn tussen twee afstanden, in de richting van `van` naar `tot`. */
function knip(lijn, van, tot) {
  const [lo, hi] = van < tot ? [van, tot] : [tot, van], uit = [];
  let l = 0;
  for (let i = 1; i < lijn.length; i++) {
    const [p, q] = [lijn[i - 1], lijn[i]], d = afstand(p, q);
    const op = (m) => { const f = d ? (m - l) / d : 0; return [p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]; };
    if (!uit.length && l + d >= lo) uit.push(op(Math.max(lo, l)));
    if (uit.length) { if (l + d >= hi) { uit.push(op(hi)); break; } uit.push(q); }
    l += d;
  }
  return van < tot ? uit : uit.reverse();
}

/** Alle wandelwegen vanaf `punt`: per knoop van het wandelnetwerk hoe ver het is, en de lijn ernaartoe. Met `tot` zoekt het niet verder dan zoveel meter. */
export function wegenVanaf(straten, net, punt, tot = Infinity) {
  const { randen, buren } = straten, lengte = (r) => (r.echt ??= r.lijn.slice(1).reduce((s, p, i) => s + afstand(r.lijn[i], p), 0));
  const begin = opStraat(straten, punt), eerste = randen[begin.rand];
  if (!eerste) return { totStraat: Infinity, meter: net.knopen.map(() => Infinity), afstand: () => Infinity, hoogte: () => null, lijn: () => [] };
  // Knopen buiten het gebied waarvan we de straten kennen, zijn niet te bereiken.
  const bij = (n) => { straten.knopen ??= []; const p = net.knopen[n].punt, v = straten.gebied; return (straten.knopen[n] ??= v && !(p[0] >= v[0] && p[0] <= v[2] && p[1] >= v[1] && p[1] <= v[3]) ? { meter: Infinity } : opStraat(straten, p)); };
  const kost = new Float64Array(buren.length).fill(Infinity), meters = new Float64Array(buren.length).fill(Infinity), via = [];
  const hoop = maakHoop();
  const zet = (u, k, m, v) => { if (k < kost[u]) { kost[u] = k; meters[u] = m; via[u] = v; hoop.duw(k, u); } };
  zet(eerste.a, begin.langs * eerste.zwaar, begin.langs, null);
  zet(eerste.b, (lengte(eerste) - begin.langs) * eerste.zwaar, lengte(eerste) - begin.langs, null);
  while (!hoop.leeg) {
    const [k, u] = hoop.trek();
    if (k > tot) break;
    if (k > kost[u]) continue;
    for (const i of buren[u]) {
      const r = randen[i];
      zet(r.a === u ? r.b : r.a, k + r.meter * r.zwaar, meters[u] + r.meter, { u, i });
    }
  }
  const naar = (n) => {
    const doel = bij(n), r = randen[doel.rand];
    if (!r) return { doel, m: Infinity };
    const rest = lengte(r) - doel.langs;
    const kanten = [{ u: r.a, k: kost[r.a] + doel.langs * r.zwaar, m: meters[r.a] + doel.langs }, { u: r.b, k: kost[r.b] + rest * r.zwaar, m: meters[r.b] + rest }];
    if (doel.rand === begin.rand) { const m = Math.abs(doel.langs - begin.langs); kanten.push({ u: null, k: m * r.zwaar, m }); }
    return { doel, r, ...kanten.reduce((p, q) => (q.k < p.k ? q : p)) };
  };
  return {
    totStraat: begin.meter,
    meter: net.knopen.map((k, n) => (k.buren.length ? Math.round(begin.meter + naar(n).m + bij(n).meter) : Infinity)),
    afstand: (n) => Math.round(begin.meter + naar(n).m + bij(n).meter),
    /** Hoogte langs `lijn(n)`, als [afstand, hoogte]: op je punt en op elk kruispunt. Null als er een ontbreekt. */
    hoogte(n) {
      if (!straten.hoogte) return null;
      const { doel, r, u } = naar(n), op = (rand, l) => { const [p, q] = [straten.hoogte[rand.a], straten.hoogte[rand.b]]; return p === null || q === null ? null : p + (q - p) * l / (lengte(rand) || 1); };
      const h = op(eerste, begin.langs), einde = op(r, doel.langs), uit = [];
      let l = begin.meter + naar(n).m, k = u;
      uit.push([l + straten.knopen[n].meter, einde], [l, einde]);
      if (u !== null) {
        l -= u === r.a ? doel.langs : lengte(r) - doel.langs;
        for (; ;) { uit.push([l, straten.hoogte[k]]); if (!via[k]) break; l -= randen[via[k].i].meter; k = via[k].u; }
      }
      uit.push([begin.meter, h], [0, h]);
      return uit.some(([, z]) => z === null) ? null : uit.reverse();
    },
    lijn(n) {
      const { doel, r, u, m } = naar(n);
      if (!(m < Infinity)) return []; // niet te bereiken
      if (u === null) return [punt, ...knip(r.lijn, begin.langs, doel.langs), net.knopen[n].punt];
      const delen = [knip(r.lijn, u === r.a ? 0 : lengte(r), doel.langs)];
      let k = u;
      while (via[k]) { const { u: v, i } = via[k]; delen.unshift(randen[i].a === v ? randen[i].lijn : [...randen[i].lijn].reverse()); k = v; }
      return [punt, ...knip(eerste.lijn, begin.langs, k === eerste.a ? 0 : lengte(eerste)), ...delen.flat(), net.knopen[n].punt];
    },
  };
}

/** Laat elke wandeling beginnen bij de knoop die het dichtst bij je is; een rondje mag overal beginnen. */
export function metAanloop(wegen, w) {
  const rond = w.knopen[0] === w.knopen.at(-1), n = w.trajecten.length, ver = (k) => (wegen.meter[k] ??= wegen.afstand(k)); // het netwerk kan intussen gegroeid zijn
  const i = rond ? w.knopen.slice(0, n).reduce((p, k, j, rij) => (ver(k) < ver(rij[p]) ? j : p), 0) : 0;
  const draai = (rij) => [...rij.slice(i), ...rij.slice(0, i)], knopen = rond ? draai(w.knopen.slice(0, n)) : w.knopen;
  return { ...w, knopen: rond ? [...knopen, knopen[0]] : knopen, trajecten: rond ? draai(w.trajecten) : w.trajecten, naarStart: 0, aanloop: ver(knopen[0]) };
}

const VAK = 0.005; // graden
/** De trajecten in de buurt van een plaats, uit een raster dat meegroeit met het netwerk. */
function inDeBuurt(net, [x, y], meter) {
  const r = (net.raster ??= { vak: new Map(), tot: 0 }), dx = meter / (111320 * Math.cos(y * RAD)), dy = meter / MY;
  const vakken = (x0, y0, x1, y1) => { const uit = []; for (let i = Math.floor(x0 / VAK); i <= Math.floor(x1 / VAK); i++) for (let j = Math.floor(y0 / VAK); j <= Math.floor(y1 / VAK); j++) uit.push(`${i} ${j}`); return uit; };
  for (; r.tot < net.trajecten.length; r.tot++) {
    const { lijn } = net.trajecten[r.tot], in1 = new Set();
    for (let i = 1; i < lijn.length; i++) { const [p, q] = [lijn[i - 1], lijn[i]]; for (const v of vakken(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]))) in1.add(v); }
    for (const v of in1) r.vak.has(v) ? r.vak.get(v).push(r.tot) : r.vak.set(v, [r.tot]);
  }
  return new Set(vakken(x - dx, y - dy, x + dx, y + dy).flatMap((v) => r.vak.get(v) || []));
}

/** Trajecten binnen 200 meter van een punt; opnieuw berekend als het netwerk groeide. */
function trajectenBij(net, punt) {
  net.bij ??= new WeakMap();
  let al = net.bij.get(punt);
  if (al?.tot !== net.trajecten.length) {
    const uit = [];
    for (const j of inDeBuurt(net, punt, 200)) { const { meter } = totLijn(punt, net.trajecten[j].lijn); if (meter <= 200) uit.push([j, meter]); }
    net.bij.set(punt, al = { tot: net.trajecten.length, uit: uit.sort((a, b) => a[0] - b[0]) });
  }
  return al.uit;
}

/** Het traject dat het dichtst bij een punt loopt, binnen `meter`. */
export function dichtsteTraject(net, punt, meter) {
  let beste = null;
  for (const j of inDeBuurt(net, punt, meter)) { const d = totLijn(punt, net.trajecten[j].lijn); if (d.meter <= (beste?.meter ?? meter)) beste = { ...d, traject: j }; }
  return beste;
}

/** Een eerder gekozen wandeling opnieuw opbouwen, of null als het netwerk intussen veranderde. */
export function herstel(net, w) {
  try {
    const { knopen, trajecten } = w;
    if (!trajecten.length || knopen.length !== trajecten.length + 1) return null;
    for (let i = 0; i < trajecten.length; i++) {
      const { a, b } = net.trajecten[trajecten[i]], [p, q] = [knopen[i], knopen[i + 1]];
      if (!(a === p && b === q) && !(a === q && b === p)) return null;
    }
    return verrijk(net, { ...(w.via?.length ? { via: w.via, basis: w.basis } : {}), knopen, trajecten, lengte: trajecten.reduce((s, t) => s + net.trajecten[t].lengte, 0), naarStart: 0 });
  } catch { return null; }
}

// ---------- Een wandeling zelf uitbreiden ----------

/** De plek in de wandeling waar een omweg het minst kost: vanaf een knoop heen en terug, of in plaats van een stuk. */
function bestePlek(net, w, kost, verlies) {
  let beste = { extra: Infinity };
  w.knopen.forEach((k, i) => {
    const heen = kost(k);
    if (2 * heen < beste.extra) beste = { i, vervang: false, extra: 2 * heen };
    if (i === w.trajecten.length) return;
    const t = w.trajecten[i], extra = heen + kost(w.knopen[i + 1]) - net.trajecten[t].lengte;
    if (extra + verlies(t) < beste.extra) beste = { i, vervang: true, extra: extra + verlies(t) };
  });
  return beste.extra < Infinity ? beste : null;
}

const voegIn = (w, { i, vervang }, knopen, trajecten) => ({
  ...w,
  knopen: [...w.knopen.slice(0, i + 1), ...knopen, ...w.knopen.slice(vervang ? i + 2 : i + 1)],
  trajecten: [...w.trajecten.slice(0, i), ...trajecten, ...w.trajecten.slice(vervang ? i + 1 : i)],
});

/** Via een ander knooppunt, over het wandelnetwerk en liefst zonder dubbele stukken. */
function viaKnoop(net, w, { knoop: doel, op }, verlies) {
  if (w.knopen.includes(doel)) return w;
  const zwaar = new Set(w.trajecten), heen = afstandenTot(net, doel, zwaar);
  const plek = op || bestePlek(net, w, (k) => heen.d[k], verlies);
  if (!plek) return null;
  const loop = ({ via }, van) => { const uit = { knopen: [], trajecten: [] }; for (let u = van; u !== doel; u = via[u].knoop) { uit.trajecten.push(via[u].traject); uit.knopen.push(via[u].knoop); } return uit; };
  const van = w.knopen[plek.i], einde = w.knopen[plek.vervang ? plek.i + 1 : plek.i], a = loop(heen, van);
  for (const t of a.trajecten) zwaar.add(t);
  const b = loop(afstandenTot(net, doel, zwaar), einde);
  return voegIn({ ...w, op: plek }, plek, [...a.knopen, ...[einde, ...b.knopen].slice(0, -1).reverse()], [...a.trajecten, ...b.trajecten.reverse()]);
}

/** Via een plek buiten het netwerk, zoals een cache, over straten en paden. */
function viaPunt(net, straten, w, { code, punt, op }, verlies) {
  const wegen = wegenVanaf(straten, net, punt);
  if (wegen.totStraat > 300) return null;
  const plek = op || bestePlek(net, w, (k) => wegen.afstand(k), verlies);
  if (!plek || !(wegen.afstand(w.knopen[plek.i]) < Infinity) || !(wegen.afstand(w.knopen[plek.vervang ? plek.i + 1 : plek.i]) < Infinity)) return null;
  // Zonder hoogte van de straten: recht van de hoogte van de knoop naar die van het pad vlak bij de cache.
  const bijCache = dichtsteTraject(net, punt, 500), daar = bijCache && net.trajecten[bijCache.traject].hoogte, hoog = daar && hoogteOp(daar, bijCache.langs);
  const vlak = (n) => { const { traject } = net.knopen[n].buren[0] || {}, t = net.trajecten[traject], h = t?.hoogte && (t.a === n ? t.hoogte[0] : t.hoogte.at(-1))[1]; return h === undefined || h === null ? null : [[0, hoog ?? h], [wegen.afstand(n), h]]; };
  // De cache wordt een eigen knoop zonder buren: het zoeken naar wandelingen ziet die niet.
  const nieuw = net.knopen.push({ punt, nr: null, buren: [], eigen: code }) - 1;
  const stuk = (n) => net.trajecten.push({ a: nieuw, b: n, lengte: wegen.afstand(n), natuur: null, onverhard: null, lijn: wegen.lijn(n), hoogte: wegen.hoogte(n) || vlak(n) }) - 1;
  const van = w.knopen[plek.i], einde = w.knopen[plek.vervang ? plek.i + 1 : plek.i], heen = stuk(van);
  return voegIn({ ...w, op: plek }, plek, [nieuw, einde], [heen, einde === van ? heen : stuk(einde)]);
}

/**
 * Bouwt een wandeling op uit een voorstel (`basis`) en de knopen en plekken die je zelf toevoegde. Null als dat niet lukt.
 * Elke toevoeging onthoudt haar plek (`op`), zodat de wandeling later precies gelijk terugkomt.
 */
export function metVia(net, straten, basis, via, verlies = () => 0) {
  let w = herstel(net, { knopen: basis.knopen, trajecten: basis.trajecten });
  if (!w || !via.length) return w;
  try {
    via = via.map((v) => {
      if (v.op && !(v.op.i + (v.op.vervang ? 1 : 0) < w.knopen.length)) v = { ...v, op: undefined };
      w = v.code !== undefined ? viaPunt(net, straten, w, v, verlies) : net.knopen[v.knoop]?.buren.length ? viaKnoop(net, w, v, verlies) : null;
      return { ...v, op: { i: w.op?.i ?? 0, vervang: !!w.op?.vervang } };
    });
  } catch { return null; }
  return herstel(net, { ...w, via, basis: { knopen: basis.knopen, trajecten: basis.trajecten } });
}

/** Waar je in een rij punten hetzelfde stuk minstens drie keer loopt, in meter. */
export function drieKeer(lijn) {
  const vak = new Map(), stap = 10, [, y0] = lijn[0], kx = 111320 * Math.cos(y0 * RAD), punten = [];
  let l = 0, volgende = 0;
  for (let i = 1; i < lijn.length; i++) {
    const [p, q] = [lijn[i - 1], lijn[i]], d = afstand(p, q);
    for (; volgende <= l + d; volgende += stap) { const f = d ? (volgende - l) / d : 0; punten.push([(p[0] + f * (q[0] - p[0])) * kx, (p[1] + f * (q[1] - p[1])) * MY, volgende]); }
    l += d;
  }
  const naam = (x, y) => `${Math.floor(x / 12)} ${Math.floor(y / 12)}`;
  for (const p of punten) { const n = naam(p[0], p[1]); vak.has(n) ? vak.get(n).push(p) : vak.set(n, [p]); }
  let uit = 0;
  for (const [x, y] of punten) {
    const dichtbij = [-12, 0, 12].flatMap((a) => [-12, 0, 12].flatMap((b) => vak.get(naam(x + a, y + b)) || [])).filter((p) => Math.hypot(p[0] - x, p[1] - y) < 7).map((p) => p[2]).sort((a, b) => a - b);
    if (dichtbij.reduce((n, m, i) => n + (i && m - dichtbij[i - 1] > 2 * stap ? 1 : 0), 1) >= 3) uit += stap;
  }
  return uit;
}

const PER_CACHE = 400; // een cache is hoogstens zoveel extra meter waard

/**
 * Welke caches (`mag`) dicht bij de wandeling je kunt meenemen zonder dat ze langer wordt dan `max` meter.
 * Kiest telkens de omweg met de meeste caches per extra meter. Geeft de nieuwe `via`, of null als er niets past.
 */
export function meerCaches(net, straten, w, caches, { max, marge, mag }) {
  w = metVia(net, straten, w.basis || w, w.via || []); // opnieuw opgebouwd, zodat elke omweg later op dezelfde plek terugkomt
  if (!w) return null;
  const lijn = lijnVan(net, w), ruimte = max - w.lengte;
  if (ruimte < 20) return null;
  const goed = caches.map((c, i) => i).filter((i) => mag(caches[i]));
  const bij = (i, l) => totLijn(caches[i].punt, l).meter <= marge;
  const dicht = goed.filter((i) => totLijn(caches[i].punt, lijn).meter <= Math.min(ruimte / 2, 500));
  const per = perStuk(net, caches, marge), verlies = (t) => 500 * (per[t]?.length || 0);
  const telt = new Set(goed), wegen = new Map(), stukken = new Map();
  const weg = (i) => { if (!wegen.has(i)) wegen.set(i, wegenVanaf(straten, net, caches[i].punt, ruimte + 300)); return wegen.get(i); };
  const stuk = (i, k) => { const n = `${i} ${k}`; if (!stukken.has(n)) { const l = weg(i).lijn(k); stukken.set(n, { l, langs: dicht.filter((j) => bij(j, l)) }); } return stukken.get(n); };
  // wat elk eigen stuk van de wandeling oplevert, ook de stukken naar eerder toegevoegde caches
  let nu = w, delen = w.trajecten.map((t) => per[t].filter((i) => telt.has(i)));
  const via = [...(w.via || [])], begin = new Set(delen.flat());
  for (let rest = ruimte; rest >= 20;) {
    const heb = new Set(delen.flat());
    let beste = null;
    for (const i of dicht) {
      if (heb.has(i) || weg(i).totStraat > 300) continue;
      const plek = bestePlek(net, nu, (k) => weg(i).afstand(k), verlies);
      if (!plek) continue;
      const van = nu.knopen[plek.i], einde = nu.knopen[plek.vervang ? plek.i + 1 : plek.i];
      const extra = weg(i).afstand(van) + weg(i).afstand(einde) - (plek.vervang ? net.trajecten[nu.trajecten[plek.i]].lengte : 0);
      if (!(extra <= rest)) continue;
      const erbij = [stuk(i, van).langs, stuk(i, einde).langs];
      const straks = [...delen.slice(0, plek.i), ...erbij, ...delen.slice(plek.vervang ? plek.i + 1 : plek.i)];
      const winst = new Set(straks.flat()).size - heb.size;
      if (winst < 1 || extra > winst * PER_CACHE) continue;
      const score = winst / Math.max(extra, 50);
      if (!beste || score > beste.score) beste = { score, i, plek, extra, straks };
    }
    if (!beste) break;
    const stap = { code: caches[beste.i].code, punt: caches[beste.i].punt, op: { i: beste.plek.i, vervang: beste.plek.vervang } }, volgend = viaPunt(net, straten, nu, stap, verlies);
    dicht.splice(dicht.indexOf(beste.i), 1);
    if (!volgend || drieKeer(lijnVan(net, volgend)) > drieKeer(lijnVan(net, nu))) continue;
    rest -= beste.extra; nu = volgend; delen = beste.straks; via.push(stap);
  }
  // opnieuw geteld op de echte wandeling; een cache die door een omweg wegvalt, gaat eraf
  const nuPer = perStuk(net, caches, marge), winst = new Set(nu.trajecten.flatMap((t) => nuPer[t]).filter((i) => telt.has(i))).size - begin.size;
  return winst > 0 ? { via, winst, extra: lengteVan(net, nu) - w.lengte } : null;
}
const lengteVan = (net, w) => w.trajecten.reduce((s, t) => s + net.trajecten[t].lengte, 0);

/** Per traject de caches binnen `marge` meter. */
export function perStuk(net, caches, marge) {
  const uit = net.trajecten.map(() => []);
  caches.forEach((c, i) => trajectenBij(net, c.punt).forEach(([j, meter]) => { if (meter <= marge) uit[j].push(i); }));
  return uit;
}

/** De stukjes van 20 meter van een traject die vlak naast een ander traject liggen, met welke. Bij een gedeeld knooppunt telt dat niet: daar kom je sowieso samen. */
function naast(net, nr) {
  net.naast ??= new Map();
  if (net.naast.has(nr)) return net.naast.get(nr);
  const kx = 111320 * Math.cos(net.knopen[net.trajecten[nr].a].punt[1] * RAD), plek = ([x, y]) => [x * kx, y * MY];
  const stukjes = (t) => { if (!t.stukjes) { const n = Math.max(1, Math.round(t.lengte / 20)); t.stukjes = Array.from({ length: n }, (_, k) => puntOp(t.lijn, t.lengte * (k + 0.5) / n)); } return t.stukjes; };
  const t = net.trajecten[nr], buren = new Set();
  for (const p of stukjes(t)) for (const j of inDeBuurt(net, p, 40)) if (j !== nr && net.trajecten[j].natuur !== null) buren.add(j);
  const uit = stukjes(t).map(() => []);
  for (const j of buren) {
    const u = net.trajecten[j], gedeeld = [t.a, t.b].filter((k) => k === u.a || k === u.b).map((k) => plek(net.knopen[k].punt)), rij = stukjes(u).map(plek);
    stukjes(t).forEach((punt, i) => {
      const [x, y] = plek(punt);
      if (rij.some(([a, b]) => Math.hypot(x - a, y - b) < 40 && !gedeeld.some(([c, d]) => Math.hypot(x - c, y - d) + Math.hypot(a - c, b - d) < 150))) uit[i].push(j);
    });
  }
  net.naast.set(nr, uit);
  return uit;
}

/** Hoeveel procent van een wandeling vlak naast een ander stuk van zichzelf ligt, of twee keer gelopen wordt. */
export function heenWeer(net, w) {
  const eigen = new Set(w.trajecten);
  let dubbel = 0, totaal = 0;
  w.trajecten.forEach((t, i) => {
    const l = net.trajecten[t].lengte;
    totaal += l;
    if (w.trajecten.indexOf(t) !== i || w.trajecten.lastIndexOf(t) !== i) dubbel += l;
    else if (net.trajecten[t].natuur !== null) { const rij = naast(net, t); dubbel += l * rij.filter((p) => p.some((u) => eigen.has(u))).length / rij.length; }
  });
  return Math.round(100 * dubbel / totaal);
}
export const vooralHeenWeer = (net, w) => (w.heenWeer ??= heenWeer(net, w)) >= 50;

/** Telt per wandeling de caches binnen `marge` meter; zet de beste en onderling verschillende vooraan. Met een aanloop gaat wat dichtbij is voor. */
export function rangschik(net, wandelingen, caches, marge, telt = isDoosje, volgorde = 'caches') {
  const perTraject = perStuk(net, caches, marge);
  const rij = wandelingen.map((w) => {
    const langs = [...new Set(w.trajecten.flatMap((t) => perTraject[t]))];
    return { ...w, caches: langs.filter((i) => telt(caches[i])), extra: langs.filter((i) => !telt(caches[i])) };
  });
  const kortst = rij.reduce((m, w) => Math.min(m, w.aanloop ?? 0), Infinity), ver = (w) => Math.floor(((w.aanloop ?? 0) - kortst) / 250);
  const mooi = (w) => Math.round((w.natuur + w.onverhard) / 20); // kleine verschillen tellen niet, dan gaan caches voor
  const saai = (p, q) => vooralHeenWeer(net, p) - vooralHeenWeer(net, q);
  rij.sort((p, q) => ver(p) - ver(q) || (volgorde === 'natuur' && (saai(p, q) || mooi(q) - mooi(p))) || q.caches.length - p.caches.length || saai(p, q) || q.extra.length - p.extra.length || (q.natuur + q.onverhard) - (p.natuur + p.onverhard) || p.lengte - q.lengte);
  const gekozen = [], rest = [];
  for (const w of rij) {
    if (gekozen.length >= 60) { rest.push(w); continue; } // genoeg verschillende vooraan
    const eigen = new Set(w.trajecten);
    const dubbel = gekozen.some((g) => {
      const samen = g.trajecten.reduce((s, t) => s + (eigen.has(t) ? net.trajecten[t].lengte : 0), 0);
      return samen > 0.75 * Math.min(g.lengte, w.lengte);
    });
    (dubbel ? rest : gekozen).push(w);
  }
  return [...gekozen, ...rest];
}

/** De startplaatsen met de meeste caches langs hun beste rondje. Rondjes met dezelfde caches staan er één keer, bij de dichtste start. `verder` wordt per start gevraagd: false stopt het zoeken. */
export async function besteStarts(net, starts, caches, { min, max, marge, telt, verder = () => true }, hoeveel = 3) {
  const per = new Map();
  for (const start of starts) {
    if (!await verder()) return null;
    const [w] = rangschik(net, rondjes(net, start.knoop, min, max), caches, marge, telt);
    if (!w?.caches.length) continue;
    const zelfde = [...w.caches].sort((a, b) => a - b).join(), al = per.get(zelfde);
    if (!al || w.naarStart < al.w.naarStart) per.set(zelfde, { start, w });
  }
  const mooi = ({ w }) => w.natuur + w.onverhard;
  return [...per.values()].sort((p, q) => q.w.caches.length - p.w.caches.length || vooralHeenWeer(net, p.w) - vooralHeenWeer(net, q.w) || mooi(q) - mooi(p)).slice(0, hoeveel);
}

// ---------- Plekken langs de weg ----------

/** Hoe ver van het pad een plek nog telt als langs de wandeling. */
export const LANGS = { uitzicht: 60, toilet: 100, bank: 25 };

/** Voegt uitzichtpunten en drukke wegen toe aan het netwerk. Past het bestand niet bij dit netwerk, dan verandert er niets. */
export function metPlekken(net, data) {
  if (data?.netwerk !== net.datum || data.druk?.length !== net.trajecten.length) return false;
  net.plekken = data.plekken.map(([soort, x, y, naam, bron, extra]) => ({ soort, punt: [x, y], naam, bron, extra }));
  net.trajecten.forEach((t, i) => {
    t.druk = data.druk[i];
    t.uitzicht = net.plekken.flatMap((p, n) => (p.soort === 'uitzicht' && totLijn(p.punt, t.lijn).meter <= LANGS.uitzicht ? [n] : []));
  });
  return true;
}

/** Zet de hoogte bij elk traject, als [afstand, hoogte] in meter. */
export function metHoogtes(net, data) {
  if (data?.netwerk !== net.datum || data.trajecten?.length !== net.trajecten.length) return false;
  net.trajecten.forEach((t, i) => { const rij = data.trajecten[i]; t.hoogte = rij.map((h, n) => [t.lengte * n / (rij.length - 1), h / 10]); });
  return true;
}

const KLIM = 2; // kleinere hobbels tellen niet mee als stijgen of dalen
// Buiten Vlaanderen meet het hoogtemodel ook daken en boomtoppen. Daar telt pas een klim van 8 m, en zegt een verschil van minder
// dan 25 m niets. Zo kwam het stijgen op dezelfde wandelingen in heuvels het dichtst bij dat van het Vlaamse model.
// In een stad, met weinig natuur langs de weg, is dat 40 m: zo hoog kunnen daken en een helling samen lijken.
const RUW = { klim: 8, vlak: 25, stad: 40 };

/** Hoeveel je langs een lijn van [afstand, hoogte] stijgt en daalt. */
export function klimmen(lijn, drempel = KLIM) {
  // Een klim telt pas als hij minstens zo hoog is als de drempel; anders zou elke rimpel in het terrein meetellen.
  let stijgt = 0, daalt = 0, keer = lijn[0][1], top = keer, dal = keer, richting = 0;
  for (const [, h] of lijn) {
    top = Math.max(top, h); dal = Math.min(dal, h);
    if (richting >= 0 && top - h >= drempel) { stijgt += richting ? top - keer : 0; keer = top; dal = h; richting = -1; }
    else if (richting <= 0 && h - dal >= drempel) { daalt += richting ? keer - dal : 0; keer = dal; top = h; richting = 1; }
  }
  if (richting > 0) stijgt += top - keer;
  if (richting < 0) daalt += keer - dal;
  return { stijgt, daalt };
}

/** Het hoogteprofiel van een wandeling, met hoeveel je stijgt en daalt. Null als de hoogte van een stuk ontbreekt. */
export function profiel(net, w) {
  const lijn = [];
  let langs = 0, ruw = false;
  for (const [i, n] of w.trajecten.entries()) {
    const { a, lengte, hoogte, ruw: r } = net.trajecten[n];
    if (!hoogte) return null;
    ruw ||= r;
    const heen = a === w.knopen[i], vol = hoogte.at(-1)[0] || 1;
    for (const [l, h] of heen ? hoogte : [...hoogte].reverse()) lijn.push([langs + (heen ? l : vol - l) * lengte / vol, h]);
    langs += lengte;
  }
  const hs = lijn.map((p) => p[1]), laagst = Math.min(...hs), hoogst = Math.max(...hs), drempel = ruw ? RUW.klim : KLIM;
  const deel = (veld) => w.trajecten.reduce((s, n) => s + (net.trajecten[n][veld] || 0) * net.trajecten[n].lengte, 0) / (langs || 1);
  if (ruw && hoogst - laagst < (deel('natuur') < 25 && deel('onverhard') < 25 ? RUW.stad : RUW.vlak)) return null;
  return { lijn, ...klimmen(lijn, drempel), drempel, laagst, hoogst };
}

/** De hoogte na zoveel meter, uit de lijn van een profiel. */
export function hoogteOp(lijn, meter) {
  const i = Math.max(1, lijn.findIndex(([l]) => l >= meter)), [l, h] = lijn[i - 1], [m, g] = lijn[i];
  return m > l ? h + (g - h) * Math.min(1, Math.max(0, (meter - l) / (m - l))) : g;
}

/** Wat een wandeling mooi of minder mooi maakt: uitzichtpunten, en hoeveel procent langs een drukke weg loopt. */
export function karakter(net, w) {
  const stukken = w.trajecten.map((t) => net.trajecten[t]);
  return {
    uitzicht: new Set(stukken.flatMap((t) => t.uitzicht || [])).size,
    druk: Math.round(stukken.reduce((s, t) => s + (t.druk || 0) * t.lengte, 0) / stukken.reduce((s, t) => s + t.lengte, 0)),
  };
}

/** Wat er langs een lijn ligt, op volgorde van de wandeling. */
export const plekkenLangs = (net, lijn) => (net.plekken || []).map((p) => ({ ...p, ...totLijn(p.punt, lijn) })).filter((p) => p.meter <= LANGS[p.soort]).sort((p, q) => p.langs - q.langs);

// ---------- Een wandeling als korte code ----------

// Per knoop 7 tekens: de plaats op 0,0001 graad en welk traject erheen liep. Zo blijft een code geldig als het netwerk
// opnieuw wordt opgehaald en de volgorde van de knopen verandert. De plaats telt vanaf een hoek: 2° oost en 50° noord, of
// een andere hoek die dan vooraan staat, als g en twee keer twee tekens.
const alsCode = (n, k) => Math.round(n).toString(36).padStart(k, '0');
const HOEK = [2, 50], past = ([x, y], [w, z]) => x >= w && x < w + 4.6 && y >= z && y < z + 4.6;
const plekCode = ([x, y], [w, z] = HOEK) => alsCode((x - w) * 1e4, 3) + alsCode((y - z) * 1e4, 3);
const tussen = (net, a, b) => net.knopen[a].buren.filter((v) => v.naar === b).map((v) => v.traject).sort((p, q) => net.trajecten[p].lengte - net.trajecten[q].lengte);

/** De code van een wandeling over het netwerk; null als er eigen stukken over straten in zitten. */
export function naarCode(net, { knopen, trajecten }) {
  if (knopen.some((i) => net.knopen[i].eigen !== undefined)) return null;
  if (net.knopen[knopen[0]].straat) return padCode(net, { knopen, trajecten });
  const punten = knopen.map((k) => net.knopen[k].punt), thuis = punten.every((p) => past(p, HOEK));
  const hoek = thuis ? HOEK : [0, 1].map((a) => Math.floor(Math.min(...punten.map((p) => p[a]))) - 1);
  return (thuis ? '' : `g${alsCode(hoek[0] + 181, 2)}${alsCode(hoek[1] + 91, 2)}`)
    + punten.map((p, i) => plekCode(p, hoek) + (i ? tussen(net, knopen[i - 1], knopen[i]).indexOf(trajecten[i - 1]) : 0)).join('');
}

// Over gewone paden liggen de splitsingen te dicht bijeen en hangen ze af van welk stuk kaart geladen is. Daar bewaart de
// code de lijn zelf: p, natuur en onverhard in procent, en dan de punten. Zo hoeft er ook niets geladen te worden.
const TEKENS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const schrijfGetal = (n) => { let v = n < 0 ? -2 * n - 1 : 2 * n, uit = ''; do { const r = v % 32; v = Math.floor(v / 32); uit += TEKENS[r + (v ? 32 : 0)]; } while (v); return uit; };

/** Laat punten weg die hoogstens 2 meter naast de rechte tussen hun buren liggen. */
function dunUit(lijn) {
  if (lijn.length < 3) return lijn;
  let ver = 2, waar = 0;
  for (let i = 1; i < lijn.length - 1; i++) { const { meter } = totLijn(lijn[i], [lijn[0], lijn.at(-1)]); if (meter > ver) { ver = meter; waar = i; } }
  return waar ? [...dunUit(lijn.slice(0, waar + 1)).slice(0, -1), ...dunUit(lijn.slice(waar))] : [lijn[0], lijn.at(-1)];
}
function padCode(net, { knopen, trajecten }) {
  // Per stuk uitgedund, zodat dezelfde wandeling met een ander begin dezelfde punten houdt.
  const punten = trajecten.flatMap((t, i) => { const { a, lijn, vast } = net.trajecten[t], dun = vast ? lijn : dunUit(lijn), deel = a === knopen[i] ? dun : [...dun].reverse(); return i ? deel.slice(1) : deel; });
  const stukken = trajecten.map((t) => net.trajecten[t]), totaal = stukken.reduce((s, t) => s + t.lengte, 0), deel = (veld) => Math.round(stukken.reduce((s, t) => s + t[veld] * t.lengte, 0) / totaal);
  let x = 0, y = 0;
  return `p${deel('natuur')}.${deel('onverhard')}.${punten.map((p) => { const a = Math.round(p[0] * 1e5), b = Math.round(p[1] * 1e5), uit = schrijfGetal(a - x) + schrijfGetal(b - y); x = a; y = b; return uit; }).join('')}`;
}
function leesPad(code) {
  const m = /^p(\d{1,3})\.(\d{1,3})\.([\w-]{4,20000})$/.exec(code);
  if (!m) return null;
  const getallen = [], punten = [];
  let v = 0, macht = 1, x = 0, y = 0;
  for (const t of m[3]) { const n = TEKENS.indexOf(t); v += (n % 32) * macht; if (n >= 32) macht *= 32; else { getallen.push(v % 2 ? -(v + 1) / 2 : v / 2); v = 0; macht = 1; } }
  for (let i = 0; i + 1 < getallen.length; i += 2) { x += getallen[i]; y += getallen[i + 1]; if (Math.abs(x) > 18e6 || Math.abs(y) > 9e6) return null; punten.push([x / 1e5, y / 1e5]); }
  return punten.length > 1 ? { natuur: Number(m[1]), onverhard: Number(m[2]), punten } : null;
}
/** Zet de lijn uit een code in het netwerk, los van de rest, met om de 60 meter een knoop. */
function uitPad(net, code) {
  net.opPad ??= new Map();
  if (net.opPad.has(code)) return net.opPad.get(code);
  const pad = leesPad(code);
  if (!pad) return null;
  const { punten, natuur, onverhard } = pad, rond = plaats(punten[0]) === plaats(punten.at(-1));
  const nieuw = (punt) => net.knopen.push({ punt, nr: 0, buren: [], straat: true, vast: true }) - 1;
  const knopen = [nieuw(punten[0])], trajecten = [];
  let lijn = [punten[0]], lengte = 0;
  for (let i = 1; i < punten.length; i++) {
    lengte += afstand(punten[i - 1], punten[i]); lijn.push(punten[i]);
    const eind = i === punten.length - 1;
    if (!eind && lengte < 60) continue;
    const a = knopen.at(-1), b = eind && rond ? knopen[0] : nieuw(punten[i]);
    const t = net.trajecten.push({ a, b, lengte, natuur, onverhard, druk: 0, lijn, hoogte: null, uitzicht: [], straat: true, vast: true }) - 1;
    net.knopen[a].buren.push({ naar: b, traject: t }); net.knopen[b].buren.push({ naar: a, traject: t });
    knopen.push(b); trajecten.push(t); lijn = [punten[i]]; lengte = 0;
  }
  const w = { knopen, trajecten };
  net.opPad.set(code, w);
  return w;
}
/** Hetzelfde voor dezelfde wandeling over paden, waar ze ook begint. Null voor een andere soort code. */
export function padSleutel(code) {
  const pad = code?.[0] === 'p' && leesPad(code);
  if (!pad) return null;
  let p = pad.punten.map(plaats);
  if (p[0] !== p.at(-1)) return p.join();
  p = p.slice(0, -1);
  const laagst = p.reduce((m, q) => (q < m ? q : m));
  return p.flatMap((q, i) => (q === laagst ? [[...p.slice(i), ...p.slice(0, i)].join()] : [])).sort()[0];
}

/** De plaatsen waar een code langs komt, als [lon, lat]; null als het geen code is. */
export function plaatsenVan(code) {
  if (code[0] === 'p' && code.includes('.')) return leesPad(code)?.punten || null;
  const g = /^g([0-9a-z]{2})([0-9a-z]{2})((?:[0-9a-z]{7}){2,400})$/.exec(code);
  if (!g && !/^([0-9a-z]{7}){2,400}$/.test(code)) return null;
  const [w, z] = g ? [parseInt(g[1], 36) - 181, parseInt(g[2], 36) - 91] : HOEK;
  return (g ? g[3] : code).match(/.{7}/g).map((d) => [w + parseInt(d.slice(0, 3), 36) / 1e4, z + parseInt(d.slice(3, 6), 36) / 1e4, Number(d[6])]);
}

/** De wandeling bij een code, of null als ze niet op het netwerk past. */
export function uitCode(net, code) {
  if (code[0] === 'p' && code.includes('.')) { const w = uitPad(net, code); return w && herstel(net, w); }
  const punten = plaatsenVan(code), knopen = [], trajecten = [];
  if (!punten) return null;
  const naam = ([x, y]) => `${Math.round(x * 1e4)} ${Math.round(y * 1e4)}`;
  if (!net.opCode) { net.opCode = new Map(); net.knopen.forEach((k, i) => { if (k.buren.length) { const n = naam(k.punt); net.opCode.has(n) ? net.opCode.get(n).push(i) : net.opCode.set(n, [i]); } }); }
  for (const p of punten) {
    // Liggen er twee knopen vlak bij elkaar, neem dan die met precies deze plaats.
    let knoop = net.opCode.get(naam(p))?.find((i) => !knopen.length || tussen(net, knopen.at(-1), i).length), meter = 0;
    if (knoop === undefined) ({ knoop, meter } = dichtsteKnoop(net, p));
    if (knoop < 0 || meter > 25) return null;
    if (knopen.length) {
      const rij = tussen(net, knopen.at(-1), knoop), t = rij[p[2]] ?? rij[0];
      if (t === undefined) return null;
      trajecten.push(t);
    }
    knopen.push(knoop);
  }
  return herstel(net, { knopen, trajecten });
}

// ---------- Onderweg ----------

/** De route om te volgen: de lijn, en hoe ver langs die lijn elk knooppunt ligt. */
export function maakRoute(net, w) {
  let langs = 0;
  const knopen = [{ i: w.knopen[0], langs: 0 }], lijn = [];
  w.trajecten.forEach((t, n) => {
    const deel = lijnVan(net, { knopen: [w.knopen[n]], trajecten: [t] });
    for (let i = 1; i < deel.length; i++) langs += afstand(deel[i - 1], deel[i]);
    lijn.push(...(n ? deel.slice(1) : deel));
    knopen.push({ i: w.knopen[n + 1], langs });
  });
  return { lijn, knopen, lengte: langs, rond: w.knopen[0] === w.knopen.at(-1) };
}

export const keerOm = (r) => ({ ...r, lijn: [...r.lijn].reverse(), knopen: r.knopen.map((k) => ({ ...k, langs: r.lengte - k.langs })).reverse() });

/** Volgt je langs de route. `stand` is wat deze functie de vorige keer teruggaf, of null bij het begin. */
export function volg(route, stand, punt) {
  const { lijn, lengte, rond } = route, kx = 111320 * Math.cos(punt[1] * RAD);
  const stap = (l) => { const d = l - stand.langs; return !rond ? d : d > lengte / 2 ? d - lengte : d < -lengte / 2 ? d + lengte : d; };
  let beste = null, verderop = null, dichtst = Infinity, terugpunt = null, l = 0;
  const kwijt = stand?.kwijt || 0, los = !stand?.op || kwijt >= 3; // pas na drie metingen ernaast mag je elders op de route verdergaan
  for (let i = 1; i < lijn.length; i++) {
    const ax = (lijn[i - 1][0] - punt[0]) * kx, ay = (lijn[i - 1][1] - punt[1]) * MY;
    const dx = (lijn[i][0] - lijn[i - 1][0]) * kx, dy = (lijn[i][1] - lijn[i - 1][1]) * MY;
    const d = Math.hypot(dx, dy), f = d ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (d * d))) : 0;
    const meter = Math.hypot(ax + f * dx, ay + f * dy), langs = l + f * d;
    l += d;
    if (meter < dichtst) { dichtst = meter; terugpunt = [lijn[i - 1][0] + f * (lijn[i][0] - lijn[i - 1][0]), lijn[i - 1][1] + f * (lijn[i][1] - lijn[i - 1][1])]; }
    // Waar de route twee keer langs dezelfde plek komt, telt het stuk dat aansluit op waar je was; vooruit gaat voor.
    const s = stand?.op ? stap(langs) : langs, straf = Math.min(60, Math.abs(s) * (stand?.op && s < 0 ? 0.06 : 0.02));
    // Hetzelfde pad, maar dan het stuk terug: daar ben je als je net voor het keerpunt omdraaide.
    if (stand?.op && s > 20 && s < 500 && meter <= 50 && (!verderop || meter < verderop.meter - 5)) verderop = { meter, langs };
    if (!los && Math.abs(s) > 150) continue;
    if (!beste || meter + straf < beste.score) beste = { score: meter + straf, meter, langs };
  }
  const { langs } = beste || stand, op = !!beste && beste.meter <= 50, meter = op ? beste.meter : dichtst;
  // Van A naar B, maar je begint bij B: dan loop je de route andersom.
  if (op && !stand?.op && !rond && langs > lengte - 150 && lengte > 400) return { route: keerOm(route), meter, langs: lengte - langs, op: true, gelopen: lengte - langs, top: 0, begin: lengte - langs, gedraaid: true };
  if (!op || !stand?.op) return { route, meter, terugpunt, begin: stand?.begin ?? (op && !rond ? langs : 0), kwijt: op ? 0 : kwijt + 1, langs: op ? langs : stand?.langs ?? 0, op: stand?.op || op, gelopen: stand?.gelopen ?? (rond ? 0 : langs), top: stand?.top ?? 0 };
  const gelopen = stand.gelopen + stap(langs), top = Math.max(stand.top, gelopen);
  const terug = top - gelopen, begin = top < 60;
  if (terug > 60 && verderop && verderop.meter <= meter + 15 && stap(verderop.langs) >= terug) {
    const nieuw = stand.gelopen + stap(verderop.langs);
    return { route, meter, langs: verderop.langs, op: true, gelopen: nieuw, top: Math.max(top, nieuw), begin: stand.begin };
  }
  if (rond && terug > (begin ? 80 : 150)) { // je loopt echt de andere kant op
    const nieuw = begin ? -gelopen : lengte - gelopen;
    return { route: keerOm(route), meter, langs: lengte - langs, op: true, gelopen: nieuw, top: nieuw, begin: 0, gedraaid: true };
  }
  return { route, meter, langs, op: true, gelopen, top, begin: stand.begin };
}

/** De richting van het ene naar het andere punt: graden met de klok mee vanaf het noorden, en in woorden. */
export function richting([x1, y1], [x2, y2]) {
  const graden = (Math.atan2((x2 - x1) * Math.cos(y1 * RAD), y2 - y1) / RAD + 360) % 360;
  return { graden, woord: ['noorden', 'noordoosten', 'oosten', 'zuidoosten', 'zuiden', 'zuidwesten', 'westen', 'noordwesten'][Math.round(graden / 45) % 8] };
}

/** Hoeveel meter langs de route tot een punt dat verderop ligt; negatief als je er voorbij bent. */
export function nogTot({ route, langs }, doel) {
  const d = doel - langs;
  return route.rond && d < -80 ? d + route.lengte : d;
}

export function cachesLangs(lijn, caches, marge) {
  return caches.map((c) => ({ ...c, ...totLijn(c.punt, lijn) }))
    .filter((c) => c.meter <= marge)
    .sort((a, b) => a.langs - b.langs);
}

/** Haalt tekens weg die niet in XML mogen, zoals stuurtekens in een logbericht; anders weigert de browser het hele bestand. */
export const schoneXml = (tekst) => tekst.replace(/^\uFEFF/, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/&#(x[0-9a-f]+|\d+);/gi, (heel, n) => {
    const c = /^x/i.test(n) ? parseInt(n.slice(1), 16) : Number(n);
    return c === 9 || c === 10 || c === 13 || (c >= 32 && c < 0xD800) || (c > 0xDFFF && c < 0xFFFE) || (c > 0xFFFF && c <= 0x10FFFF) ? heel : '';
  });

/** Tekst uit een bestand, in de codering die het zelf noemt (standaard UTF-8). */
export function leesTekst(bytes) {
  const kop = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const naam = bytes[0] === 0xFF && bytes[1] === 0xFE ? 'utf-16le' : bytes[0] === 0xFE && bytes[1] === 0xFF ? 'utf-16be'
    : bytes[0] === 0xEF && bytes[1] === 0xBB ? 'utf-8' : kop.match(/<\?xml[^>]*encoding=["']([\w-]+)/i)?.[1] || 'utf-8';
  try { return new TextDecoder(naam).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

/** De GPX-bestanden uit een zip, zoals een pocket query met een apart bestand voor de tussenpunten. */
export async function leesZip(bytes) {
  const kijk = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eind = bytes.length - 22;
  while (eind >= 0 && kijk.getUint32(eind, true) !== 0x06054b50) eind--;
  if (eind < 0) throw new Error('geen-zip');
  const uit = [];
  for (let i = 0, p = kijk.getUint32(eind + 16, true); i < kijk.getUint16(eind + 10, true); i++) {
    if (kijk.getUint32(p, true) !== 0x02014b50) throw new Error('geen-zip');
    const wijze = kijk.getUint16(p + 10, true), grootte = kijk.getUint32(p + 20, true), begin = kijk.getUint32(p + 42, true);
    const n = kijk.getUint16(p + 28, true), naam = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + n));
    p += 46 + n + kijk.getUint16(p + 30, true) + kijk.getUint16(p + 32, true);
    if (!/\.gpx$/i.test(naam) || /^__MACOSX/.test(naam)) continue;
    const van = begin + 30 + kijk.getUint16(begin + 26, true) + kijk.getUint16(begin + 28, true);
    const deel = bytes.subarray(van, van + grootte);
    uit.push(wijze === 0 ? deel : new Uint8Array(await new Response(new Blob([deel]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
  }
  return uit;
}

/** Een korte Multi: alle tussenstappen staan vast, liggen dicht bij elkaar en zijn niet moeilijk. */
const isKort = (c, stappen) => {
  const tussen = stappen.filter((s) => s.soort === 'stap');
  return tussen.length > 0 && tussen.length <= 3 && tussen.every((s) => s.punt && afstand(s.punt, c.punt) <= 500)
    && Number(c.moeilijkheid) <= 2.5 && Number(c.terrein) <= 3;
};

/** Een Mystery die gegevens uit andere caches of een Adventure Lab nodig heeft. */
const isBonus = (naam, kenmerken, tekst) => kenmerken.includes('bonus cache') || /\bbonus\b|adventure lab|labcache/i.test(naam)
  || /waarden? nodig uit|waarde[ns] .{0,20}uit de .{0,20}caches|for the final offensive|eindoffensief/i.test(tekst);

const VRAAG = /hoeveel|\btel (het|de|alle)\b|\bnoteer\b|\bneem (het|de)\b|welke?( \w+)? (nummer|getal|jaar|jaartal|letter|cijfer|datum|woord|naam|kleur)|wat is het \w*(nummer|jaartal|getal)|how many|\bcount\b|(what|which)( is the)? (number|year|date|letter|word|name|colou?r)|combien|compte[rz]|quel(le)?s? (est |sont )?(le |la |l')?(num[ée]ro|nombre|ann[ée]e|date|lettre|chiffre|mot|nom|couleur)|wie ?viele?|z[äa]hlen? |welche[srn]? (zahl|nummer|jahr|buchstabe)|in welk jaar|\b(staat|hangt) een (nummer|getal|jaartal)/i;
// Dit maakt er een raadsel voor thuis van, waar het ook in de uitleg staat.
const THUIS = /thuis op te lossen|woordwaarde|verjaardag|\bhoe oud\b|\binternet\b|\bwww\b.{0,60}op te zoeken|(at|from) home|before you leave|[àa] la maison|zu ?hause|google(?! ?maps)|wikipedia|street ?view|sudoku|kruiswoord|crossword|kreuzwort|mots crois|\bpuzz|\br[äa]tsel|\braadsel|[ée]nigme|ontcijfer|decipher|decode|geheime code|geheimschrift|kraak|\bcipher|verschoven/i;
// En dit is iets wat je moet weten, als het in of naast een vraag staat: over de eigenaar, of een weetje.
const KENNIS = /\b(eigenaar|owners?|propri[ée]taire|besitzer|legger|CO)\b(?!ö)|wie (mij|ons) kent|vriend(?!elijk)|friends|freunde|\bamis\b|ouderlijk|\bmijn (huis|vrouw|man|hond|kinder)|\bmy (house|wife|dog)|opzoeken|zoek op\b(?! (google ?maps|de kaart))|\b(was|ben|heb) ik\b|schaak|\bfilms?\b|\b(tv-?)?serie\b|geboren|\bborn\b|\bn[ée]e? (en|le)\b|trouwde|gebouwd|geopend|\bopende\b|dedicated|\bopened\b|\bbuilt\b|construit|er[öo]ffnet|eiffel|golden gate|brooklyn|empire state|liberty|libert[ée]|big ben|sixtijn|beatles|rolling stones/i;
/**
 * Wat doe je met een onopgeloste Mystery? 'kaart': de plaatser geeft zelf aan dat je hem ter plaatse oplost, met een tussenstap
 * die iets vraagt of het kenmerk Field Puzzle. 'nakijken': er staat een plek met letters of een som in
 * ("N 51° 08.(A+B)"), maar of je de antwoorden ter plaatse vindt, moet je zelf beoordelen. Anders ''.
 */
function beoordeel({ moeilijkheid, uitleg }, stappen, kenmerken) {
  const plat = (s) => s.replace(/<(br|\/p|\/div|\/li)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&deg;/g, '°').replace(/&#39;|&rsquo;|’/g, "'")
    .replace(/[^.?!\n]*\bcertitude\b[^.?!\n]*/gi, '') // de vaste zin van een site die je antwoord nakijkt
    .replace(/\b(geen|niet)( \w+){0,3} (op (het )?internet|internet|thuis)[^.?!\n]*/gi, '').replace(/veldpuzzels?/gi, '');
  const tekst = plat(uitleg), stap = stappen.filter((s) => s.soort !== 'parking').map((s) => plat(s.uitleg)), alles = [tekst, ...stap].join('\n');
  const som = [...alles.matchAll(/(?:\b[NSZ]|breedte|\bnoord|\bnorth|\bnord)[\s:=]*\d{1,2}(?=[\s°.])([\s\S]{1,140}?)(?:\b[EOW]|lengte|\boost|\beast|\best|\bost)[\s:=]*\d{1,3}/gi)].some((m) => /[(A-Z]|\.\s*[a-z]{1,3}(?![a-z])/.test(m[1]));
  if (!som || !(Number(moeilijkheid) <= 4)) return '';
  const metVraag = stap.some((s) => VRAAG.test(s));
  if (THUIS.test(alles)) return metVraag ? 'nakijken' : '';
  const weetje = [tekst, ...stap].some((deel) => {
    const zinnen = deel.split(/(?<=[.?!])\s+|\n+/);
    return zinnen.some((z, i) => VRAAG.test(z) && KENNIS.test(zinnen.slice(Math.max(0, i - 1), i + 2).join(' ')));
  });
  return !weetje && (metVraag || kenmerken.includes('field puzzle')) ? 'kaart' : 'nakijken';
}

/**
 * Mag een Mystery op de kaart? Als je hem al oploste, als je hem met aanwijzingen ter plaatse oplost, als jij hem erop zette, of als een filmpje in de
 * uitleg iedereen er gewoon naartoe brengt. Vraagt een raadsel misschien voorkennis, zoals wie de eigenaar is, dan valt het weg.
 */
export const oplosbaar = (c) => c.soort !== 'mystery' || !!c.opgelost || !!c.terPlaatse || !!c.zelf
  || (Number(c.moeilijkheid) > 0 && Number(c.moeilijkheid) <= 2 && /https?:\/\/([\w-]+\.)?(youtu\.be|youtube\.com|vimeo\.com)\//.test(JSON.stringify([c.uitleg, c.stappen])));

/**
 * Leest de caches uit een of meer GPX-documenten die bij elkaar horen, uit c:geo of een andere app. `soort` van elke cache is:
 * doosje, challenge (ligt op het punt), multi, mystery (opdracht vooraf) of uitzicht (Virtual).
 * `bekend(code)` zegt of je een Mystery al in Schatpad oploste of zelf op de kaart zette.
 * In `nakijken` staan de Mystery's die je zelf moet beoordelen; die zitten niet in `caches`.
 */
export function leesCaches(docs, bekend = () => false) {
  docs = [docs].flat();
  for (const doc of docs) {
    if (doc.getElementsByTagName('parsererror').length || !doc.getElementsByTagNameNS('*', 'gpx').length) throw new Error('geen-gpx');
  }
  const caches = [], nakijken = [], weg = {}, wegCodes = [], nietActief = [], stappen = new Map();
  let totaal = 0;
  const alle = (e, naam) => Array.from(e.getElementsByTagNameNS('*', naam));
  const tekst = (e, naam) => (e && Array.from(e.childNodes).find((k) => k.localName === naam)?.textContent.trim()) || '';
  const plek = (w) => {
    const p = [Number(w.getAttribute('lon') || NaN), Number(w.getAttribute('lat') || NaN)];
    return p.every(Number.isFinite) && (p[0] || p[1]) ? p : null;
  };
  const punten = docs.flatMap((doc) => alle(doc, 'wpt'));
  // Geocaching.com noemt geen ouder: punt 0131J2H hoort bij cache GC31J2H.
  const codes = new Map(punten.filter((w) => alle(w, 'cache').length).map((w) => tekst(w, 'name')).map((c) => [c.slice(2), c]));
  for (const w of punten) {
    const soort = tekst(w, 'type');
    if (alle(w, 'cache').length) continue;
    const ouder = alle(w, 'Parent')[0]?.textContent.trim() || (/^waypoint/i.test(soort) && codes.get(tekst(w, 'name').slice(2)));
    if (!ouder) continue;
    if (!stappen.has(ouder)) stappen.set(ouder, []);
    stappen.get(ouder).push({ naam: tekst(w, 'desc'), punt: plek(w), uitleg: tekst(w, 'cmt'), soort: /parking/i.test(soort) ? 'parking' : /final/i.test(soort) ? 'einde' : 'stap' });
  }
  // Een Pocket Query laat tussenstappen met een geheime plek weg, een gewone GPX noemt ze zonder coördinaten.
  const hulp = punten.filter((w) => !alle(w, 'cache').length), onvolledig = !hulp.length || (docs.length > 1 && hulp.every(plek))
    || docs.some((d) => /pocket query/i.test(d.documentElement.getAttribute('creator') || ''));
  const gezien = new Set();
  for (const w of punten) {
    const detail = alle(w, 'cache')[0], type = `${tekst(w, 'type')} ${tekst(detail, 'type')}`;
    if (!detail && !/^geocache/i.test(type)) continue; // parkeerplaats of ander hulppunt
    const id = tekst(w, 'name');
    if (id && detail && gezien.has(id)) continue; // dezelfde cache in twee lijsten
    gezien.add(id);
    totaal++;
    const punt = plek(w), code = tekst(w, 'name');
    const laatWeg = (reden) => { weg[reden] = (weg[reden] || 0) + 1; wegCodes.push(code); };
    const uitleg = [tekst(detail, 'short_description'), tekst(detail, 'long_description')].filter(Boolean).join('<br>');
    const kenmerken = detail ? alle(detail, 'attribute').filter((a) => a.getAttribute('inc') !== '0').map((a) => a.textContent.trim().toLowerCase()) : [];
    const c = {
      code, punt, soort: '',
      naam: tekst(detail, 'name') || tekst(w, 'urlname') || tekst(w, 'desc') || code,
      moeilijkheid: tekst(detail, 'difficulty'), terrein: tekst(detail, 'terrain'),
      hint: tekst(detail, 'encoded_hints'),
      gevonden: /^geocache found$/i.test(tekst(w, 'sym')) || !!alle(w, 'UserFound')[0]?.textContent.trim(),
    };
    const eigen = stappen.get(code) || [];
    if (detail && (/^false$/i.test(detail.getAttribute('available') || '') || /^true$/i.test(detail.getAttribute('archived') || ''))) { laatWeg('niet actief'); nietActief.push(code); continue; }
    if (!punt) { laatWeg('zonder locatie'); continue; }
    if (/traditional/i.test(type)) c.soort = 'doosje';
    else if (/virtual cache/i.test(type)) c.soort = 'uitzicht';
    else if (/multi/i.test(type)) {
      if (!isKort(c, eigen) && !bekend(code)) { laatWeg('lange of moeilijke Multi'); continue; }
      c.soort = 'multi';
    } else if (/unknown|mystery/i.test(type)) {
      if (kenmerken.includes('challenge cache') || /\bchallenge\b/i.test(c.naam)) c.soort = 'challenge';
      else if (isBonus(c.naam, kenmerken, `${uitleg} ${eigen.map((s) => s.uitleg).join(' ')}`)) { laatWeg('bonus'); continue; }
      else c.soort = 'mystery';
    } else if (/^\s*geocache( found)?\s*$/i.test(type)) { laatWeg('zonder cachesoort in het bestand'); continue; } else { laatWeg(/earth/i.test(type) ? 'Earthcache' : /letterbox/i.test(type) ? 'Letterbox' : 'Event of andere soort'); continue; }
    c.grootte = tekst(detail, 'container');
    if (c.soort === 'doosje') { if (uitleg) c.uitleg = uitleg; } else {
      if (!uitleg && !eigen.some((s) => s.uitleg)) { laatWeg('zonder uitleg in het bestand'); continue; }
      // Heb je de puzzel in c:geo opgelost, dan is dit punt al de echte plek.
      if (/multi|mystery/.test(c.soort) && alle(w, 'LatBeforeCorrect').length) c.opgelost = true;
      Object.assign(c, { uitleg, stappen: eigen });
      if (onvolledig && !c.opgelost && /multi|mystery/.test(c.soort)) c.misschienMeer = true;
      const wat = c.soort === 'mystery' && !c.opgelost ? beoordeel(c, eigen, kenmerken) : '';
      if (wat === 'kaart') c.terPlaatse = true;
      if (!oplosbaar(c) && !bekend(code)) {
        if (wat) nakijken.push(c);
        if (wat) wegCodes.push(code); else laatWeg('Mystery die je niet ter plaatse oplost');
        continue;
      }
    }
    caches.push(c);
  }
  return { caches, nakijken, weg, wegCodes, nietActief, onvolledig, totaal };
}

/**
 * Weegt een gelezen bestand af tegen wat je al hebt, zodat de volgorde van je bestanden niet uitmaakt. Een onvolledig bestand
 * (Pocket Query) vervangt of verwijdert geen Multi of Mystery die je vollediger kent, tenzij die gevonden of niet actief is.
 * `oud`: Map van code naar cache. `geweigerd`: codes die een volledig bestand wegliet; die lijst wordt hier bijgewerkt.
 */
export function weegAf(r, oud, geweigerd, bekend = () => false) {
  if (!r.onvolledig) {
    for (const code of r.wegCodes) if (!r.nietActief.includes(code)) geweigerd[code] = 1;
    for (const c of [...r.caches, ...r.nakijken]) delete geweigerd[c.code];
    return r;
  }
  const beter = (c) => { const o = oud.get(c.code); return o && (!o.misschienMeer || (o.stappen?.length || 0) > (c.stappen?.length || 0)); };
  const eerder = (c) => geweigerd[c.code] && !c.opgelost && !bekend(c.code);
  const mee = (c) => c.gevonden || !/multi|mystery/.test(c.soort) || !(beter(c) || eerder(c));
  const caches = r.caches.filter(mee), nakijken = r.nakijken.filter(mee), weg = { ...r.weg };
  const n = [...r.caches, ...r.nakijken].filter((c) => !mee(c) && !oud.has(c.code)).length;
  if (n) weg['eerder al weggelaten'] = n;
  const echt = new Set([...r.nietActief, ...nakijken.map((c) => c.code)]);
  return { ...r, caches, nakijken, weg, wegCodes: r.wegCodes.filter((code) => echt.has(code)) };
}

/** Ligt het doosje op dit punt? Bij een onopgeloste Multi of Mystery niet, bij een uitzicht is er geen. */
export const isDoosje = (c) => !c.soort || c.soort === 'doosje' || c.soort === 'challenge' || !!c.opgelost;

/** Leest coördinaten zoals "N 51° 06.123 E 002° 39.456", "S 33° 51.4 W 070° 12.9" of "51.1021, 2.6576"; geeft [lon, lat] of null. */
export function leesPlek(tekst) {
  const delen = tekst.replace(/(\d),(?=\d)/g, '$1.').match(/\d+(?:\.\d+)?/g) || [], g = delen.map(Number);
  const heel = delen.filter((_, i) => delen.length === 2 || i % 2).every((d) => d.includes('.')); // een afgebroken getal telt niet
  const min = [...tekst.matchAll(/(-)?\s*\d+(?:[.,]\d+)?/g)].map((m) => !!m[1]), helft = tekst.match(/\d/) && tekst.toUpperCase();
  const zuid = helft && /[SZ]/.test(helft), west = helft && /W/.test(helft);
  const p = heel && g.length === 4 && g[1] < 60 && g[3] < 60 ? [g[2] + g[3] / 60, g[0] + g[1] / 60, min[2], min[0]] : heel && g.length === 2 ? [g[1], g[0], min[1], min[0]] : null;
  return p && p[1] <= 85 && p[0] <= 180 ? [p[2] || west ? -p[0] : p[0], p[3] || zuid ? -p[1] : p[1]] : null;
}

/** Tijdelijke wandelingen die nog niet voorbij zijn; dag als jjjj-mm-dd. */
export const nogTeDoen = (belevingen, dag) => belevingen.filter((b) => b.tot >= dag).sort((a, b) => a.van.localeCompare(b.van));

const veilig = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function maakGpx(naam, lijn, caches = []) {
  const punten = lijn.map(([x, y]) => `<trkpt lat="${y.toFixed(5)}" lon="${x.toFixed(5)}"/>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Schatpad" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><desc>Routes: OpenStreetMap, Toerisme Vlaanderen</desc></metadata>
${caches.map((c) => `<wpt lat="${c.punt[1].toFixed(5)}" lon="${c.punt[0].toFixed(5)}"><name>${veilig(c.naam)}</name><desc>${veilig(c.code)}</desc><sym>Geocache</sym></wpt>\n`).join('')}<trk><name>${veilig(naam)}</name><trkseg>
${punten}
</trkseg></trk>
</gpx>
`;
}

// ---------- Naar je horloge ----------

const kort = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Alles wat het horloge nodig heeft om een wandeling zonder gsm te volgen. */
/** De nummers langs een wandeling. Twee palen met hetzelfde nummer na elkaar, zoals aan weerskanten van een kruispunt, tellen als één. */
export const nummersVan = (net, knopen) => knopen.map((i) => net.knopen[i].nr).filter(Boolean).filter((n, i, rij) => n !== rij[i - 1]);

export function maakHorlogepakket(net, w, caches, terug) {
  const route = maakRoute(net, w), nummers = nummersVan(net, w.knopen);
  let vx = 0, vy = 0;
  const l = route.lijn.flatMap(([x, y]) => { const a = Math.round(x * 1e5), b = Math.round(y * 1e5), uit = [a - vx, b - vy]; vx = a; vy = b; return uit; });
  const i = `${plaats(route.lijn[0]).replace(' ', '.')}-${Math.round(route.lengte)}-${caches.length}-${Date.now().toString(36)}`;
  return {
    v: 1, i, t: terug, r: route.rond ? 1 : 0, l,
    n: `${(w.lengte / 1000).toFixed(1).replace('.', ',')} km: ${nummers.slice(0, 12).join('-')}`,
    k: route.knopen.filter((k, i, rij) => !i || i === rij.length - 1 || !net.knopen[k.i].straat).map((k) => [Math.round(k.langs), String(net.knopen[k.i].nr || '')]),
    c: caches.map((c) => [c.code, c.naam, Math.round(c.punt[0] * 1e5), Math.round(c.punt[1] * 1e5), kort(String(c.hint || ''), 500)]),
  };
}
