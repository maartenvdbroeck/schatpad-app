// Voegt de landen van de branches gebieden-<land> samen tot één map met vakken, en maakt de lijst van wat er is.
// Gebruik: node scripts/maak_gebieden.mjs UITMAP LANDMAP...
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { decodeer, totLijn } from '../wandelingen.js';

const [uit, ...landen] = process.argv.slice(2), vakken = new Map();
let datum = '9999', dubbel = 0;
for (const map of landen) {
  for (const n of readdirSync(map)) {
    if (n.startsWith('land-')) datum = [datum, JSON.parse(readFileSync(`${map}/${n}`)).datum].sort()[0];
    if (!/^\d+_\d+\.json$/.test(n)) continue;
    vakken.set(n, [...(vakken.get(n) || []), `${map}/${n}`]);
  }
}
mkdirSync(uit, { recursive: true });
for (const [n, rij] of vakken) {
  if (rij.length === 1) { writeFileSync(`${uit}/${n}`, readFileSync(rij[0])); continue; }
  // Aan een grens staat hetzelfde pad in twee landen. Wat al in het eerste zit, valt weg.
  const [eerste, ...rest] = rij.map((p) => JSON.parse(readFileSync(p))).sort((a, b) => (b.bron === 'vl') - (a.bron === 'vl') || b.trajecten.length - a.trajecten.length);
  const lijnen = eerste.trajecten.map((t) => decodeer(t[6]));
  for (const d of rest) {
    const volg = new Map(), plek = new Map(eerste.knopen.map(([x, y], i) => [`${x} ${y}`, i])), eigen = lijnen.length;
    const knoop = (i) => { if (!volg.has(i)) { const [x, y] = d.knopen[i], s = `${x} ${y}`; if (!plek.has(s)) plek.set(s, eerste.knopen.push(d.knopen[i]) - 1); volg.set(i, plek.get(s)); } return volg.get(i); };
    const begin = eerste.routes.length;
    eerste.routes.push(...d.routes);
    for (const t of d.trajecten) {
      const l = decodeer(t[6]), proef = [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => l[Math.floor(f * l.length)]);
      if (proef.every((p) => lijnen.slice(0, eigen).some((m) => Math.abs(m[0][1] - p[1]) < 0.1 && totLijn(p, m).meter < 12))) { dubbel++; continue; }
      eerste.trajecten.push([knoop(t[0]), knoop(t[1]), ...t.slice(2, 8), t[8].map((r) => r + begin)]);
      lijnen.push(l);
    }
    for (const soort of ['plekken', 'haltes']) { const al = new Set(eerste[soort].map((p) => p.slice(0, 3).join())); eerste[soort].push(...d[soort].filter((p) => !al.has(p.slice(0, 3).join()))); }
  }
  writeFileSync(`${uit}/${n}`, JSON.stringify(eerste));
}
// De lijst: per rij de aaneengesloten stukken, als [eerste, aantal, eerste, aantal, …]. Vakken die er al stonden, blijven.
const rijen = {};
for (const n of readdirSync(uit).filter((k) => /^\d+_\d+\.json$/.test(k))) { const [x, y] = n.match(/\d+/g).map(Number); (rijen[y] ??= []).push(x); }
for (const y in rijen) rijen[y] = rijen[y].sort((a, b) => a - b).reduce((r, x) => { if (r.length && r.at(-2) + r.at(-1) === x) r[r.length - 1]++; else r.push(x, 1); return r; }, []);
if (datum === '9999') datum = existsSync(`${uit}/index.json`) ? JSON.parse(readFileSync(`${uit}/index.json`)).datum : new Date().toISOString().slice(0, 10);
writeFileSync(`${uit}/index.json`, JSON.stringify({ v: 1, datum, rijen }));
console.log(vakken.size, 'vakken,', dubbel, 'dubbele trajecten weggelaten');
