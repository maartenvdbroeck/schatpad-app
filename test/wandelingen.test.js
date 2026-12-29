import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { DOMParser } from '@xmldom/xmldom';
import * as S from '../wandelingen.js';

const net = S.maakNetwerk(JSON.parse(readFileSync(new URL('../data/netwerk.json', import.meta.url))));
const lees = (x) => S.leesCaches(new DOMParser().parseFromString(x, 'text/xml'));
const halte = (nr, lon, lat) => net.knopen.findIndex((k) => k.nr === nr && S.afstand(k.punt, [lon, lat]) < 1500);
const start = halte(50, 2.6445, 51.1116);

// Het netwerk is vierkant: 0-1-2-3-0, met een doorsteek 0-2.
const klein = S.maakNetwerk({
  knopen: [[2.6, 51.1, 1], [2.61, 51.1, 2], [2.61, 51.11, 3], [2.6, 51.11, 4]],
  trajecten: [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2]].map(([a, b]) => {
    const p = [[2.6, 51.1], [2.61, 51.1], [2.61, 51.11], [2.6, 51.11]];
    const [x, y] = p[a].map((v) => Math.round(v * 1e5)), [u, w] = p[b].map((v) => Math.round(v * 1e5));
    return [a, b, 1000, a === 0 ? 100 : 0, 50, [x, y, u - x, w - y]];
  }),
});

test('vindt elk rondje precies één keer', () => {
  const r = S.rondjes(klein, 0, 1, 9999, 5000);
  assert.deepEqual(r.map((w) => w.lengte).sort(), [3000, 3000, 4000]);
});

test('van A naar B: alle paden, en de kortste als de afstand niet past', () => {
  assert.deepEqual(S.vanNaar(klein, 0, 2, 1, 9999).wandelingen.map((w) => w.lengte).sort(), [1000, 2000, 2000]);
  const lang = S.vanNaar(klein, 0, 2, 1, 500);
  assert.equal(lang.buitenBereik, 'langer');
  assert.equal(lang.wandelingen[0].lengte, 1000);
  assert.equal(S.vanNaar(klein, 0, 2, 8000, 9000).buitenBereik, 'korter');
});

test('de wandeling met de meeste caches staat vooraan', () => {
  const cache = { punt: [2.6, 51.105] }; // op traject 3-0
  const r = S.rangschik(klein, S.vanNaar(klein, 0, 2, 1, 9999).wandelingen, [cache], 50);
  assert.equal(r[0].caches.length, 1);
  assert.deepEqual(r[0].knopen, [0, 3, 2]);
});

test('echte rondjes rond Koksijde sluiten en blijven binnen de afstand', () => {
  const r = S.rondjes(net, start, 3000, 5000);
  assert.ok(r.length >= 5, `${r.length} rondjes`);
  for (const w of r) {
    const l = S.lijnVan(net, w);
    assert.ok(w.lengte >= 3000 && w.lengte <= 5000);
    assert.equal(w.knopen[0], w.knopen.at(-1));
    assert.equal(new Set(w.trajecten).size, w.trajecten.length);
    assert.ok(S.afstand(l[0], l.at(-1)) < 40);
    const gemeten = l.slice(1).reduce((s, p, i) => s + S.afstand(l[i], p), 0);
    assert.ok(Math.abs(gemeten - w.lengte) < 0.05 * w.lengte, `${gemeten} tegen ${w.lengte}`);
  }
});

test('langere wandelingen zoeken blijft vlot', () => {
  const t = performance.now();
  const r = S.rondjes(net, start, 5000, 8000);
  const ms = performance.now() - t;
  assert.ok(r.length > 10);
  assert.ok(ms < 3000, `${Math.round(ms)} ms`);
});

const wpt = (code, soort, extra = '', attr = 'available="True" archived="False"') => `<wpt lat="51.112" lon="2.645">
  <name>${code}</name><sym>Geocache</sym><type>Geocache|${soort}</type>${extra}
  <groundspeak:cache ${attr} xmlns:groundspeak="http://www.groundspeak.com/cache/1/0/1"><groundspeak:name>Duin &amp; zee</groundspeak:name>
  <groundspeak:type>${soort}</groundspeak:type><groundspeak:difficulty>1.5</groundspeak:difficulty><groundspeak:terrain>2</groundspeak:terrain>
  <groundspeak:encoded_hints>onder de bank</groundspeak:encoded_hints></groundspeak:cache></wpt>`;
const gpx = (x) => `<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/0">${x}</gpx>`;

test('verboden tekens in een log breken het bestand niet', () => {
  assert.equal(S.schoneXml('\uFEFF<a>x\u0002&#x1F;&#38;&#128512;</a>'), '<a>x&#38;&#128512;</a>');
});

test('c:geo-bestand: gewone caches, en andere soorten met hun uitleg', () => {
  const cache = (code, type, { naam = 'Test', d = 2, t = 1.5, lang = 'Uitleg', extra = '', na = '' } = {}) => `<wpt lat="51.112" lon="2.645"><name>${code}</name><sym>Geocache</sym><type>Geocache|${type}</type>
    <groundspeak:cache xmlns:groundspeak="g" available="True" archived="False"><groundspeak:name>${naam}</groundspeak:name><groundspeak:type>${type}</groundspeak:type><groundspeak:difficulty>${d}</groundspeak:difficulty><groundspeak:terrain>${t}</groundspeak:terrain>${extra}<groundspeak:long_description html="True">${lang}</groundspeak:long_description></groundspeak:cache>${na}</wpt>`;
  const stap = (ouder, type, lat, lon) => `<wpt lat="${lat}" lon="${lon}"><name>S</name><cmt>Zoek het getal</cmt><desc>Stap</desc><type>Waypoint|${type}</type><gsak:wptExtension xmlns:gsak="s"><gsak:Parent>${ouder}</gsak:Parent></gsak:wptExtension></wpt>`;
  const { caches, weg, totaal } = lees(gpx([
    wpt('GC1', 'Traditional Cache'), wpt('GC4', 'Traditional Cache', '', 'available="False" archived="False"'),
    cache('KORT', 'Multi-cache'), stap('KORT', 'Physical Stage', 51.1125, 2.6455), stap('KORT', 'Final Location', 0, 0),
    cache('LANG', 'Multi-cache'), stap('LANG', 'Physical Stage', 51.1125, 2.6455), stap('LANG', 'Virtual Stage', 0, 0),
    cache('LEEG', 'Unknown Cache', { lang: '' }), cache('PUZZEL', 'Unknown Cache'), cache('FILM', 'Unknown Cache', { lang: 'https://youtu.be/abc' }), cache('ZWAAR', 'Unknown Cache', { d: 3, lang: 'https://youtu.be/abc' }), cache('BONUS', 'Unknown Cache', { naam: 'Bonus Adventure Lab' }),
    cache('OPGELOST', 'Unknown Cache', { na: '<gsak:wptExtension xmlns:gsak="s"><gsak:LatBeforeCorrect>51.1</gsak:LatBeforeCorrect></gsak:wptExtension>' }),
    cache('EIS', 'Unknown Cache', { extra: '<groundspeak:attributes><groundspeak:attribute id="71" inc="1">Challenge cache</groundspeak:attribute></groundspeak:attributes>' }),
    cache('ZICHT', 'Virtual Cache'), cache('AARDE', 'Earthcache'), cache('BRIEF', 'Letterbox hybrid'),
    '<wpt lat="51.1" lon="2.6"><name>P1</name><type>Waypoint|Parking Area</type></wpt>',
  ].join('')));
  assert.equal(totaal, 14);
  assert.deepEqual(Object.fromEntries(caches.map((c) => [c.code, c.soort])), { GC1: 'doosje', KORT: 'multi', FILM: 'mystery', OPGELOST: 'mystery', EIS: 'challenge', ZICHT: 'uitzicht' });
  assert.deepEqual(weg, { 'niet actief': 1, 'lange of moeilijke Multi': 1, 'zonder uitleg in het bestand': 1, bonus: 1, 'Mystery die je niet ter plaatse oplost': 2, Earthcache: 1, Letterbox: 1 });
  assert.deepEqual(caches.filter(S.isDoosje).map((c) => c.code), ['GC1', 'OPGELOST', 'EIS']);
  assert.deepEqual(caches[1].stappen.map((x) => [x.soort, x.punt, x.uitleg]), [['stap', [2.6455, 51.1125], 'Zoek het getal'], ['einde', null, 'Zoek het getal']]);
});

test('coördinaten invullen', () => {
  const p = S.leesPlek('N 51° 06.120 E 002° 39.600');
  assert.ok(Math.abs(p[0] - 2.66) < 1e-9 && Math.abs(p[1] - 51.102) < 1e-9);
  assert.deepEqual(S.leesPlek('51,102 2,66'), [2.66, 51.102]);
  for (const fout of ['', 'N 51° 06.', 'N 51 0A.123 E 2 39.456', '95.5 2.66', 'N 51 E 2']) assert.equal(S.leesPlek(fout), null);
  assert.deepEqual(S.leesPlek('S 33° 30.0 W 070° 15.0'), [-70.25, -33.5]);
  assert.deepEqual(S.leesPlek('-33.5, -70.25'), [-70.25, -33.5]);
});

test('een ander bestand geeft een fout', () => {
  assert.throws(() => lees('<html/>'), /geen-gpx/);
});

test('GPX van een wandeling is geldig en ontsnapt tekens', () => {
  const w = S.rondjes(net, start, 3000, 5000)[0], lijn = S.lijnVan(net, w);
  const doc = new DOMParser().parseFromString(S.maakGpx('A & <B>', lijn), 'text/xml');
  assert.equal(doc.getElementsByTagName('trkpt').length, lijn.length);
  assert.equal(doc.getElementsByTagName('name')[0].textContent, 'A & <B>');
});

test('belevingswandelingen: volledig, op de kaart en met haltes langs de route', () => {
  const [w, z, o, n] = JSON.parse(readFileSync(new URL('../data/kaart.json', import.meta.url))).regio;
  const alle = JSON.parse(readFileSync(new URL('../data/belevingen.json', import.meta.url)));
  for (const b of alle) {
    for (const veld of ['naam', 'kort', 'plaats', 'uren', 'duur', 'prijs', 'bron']) assert.ok(b[veld], `${b.naam}: ${veld}`);
    for (const d of [b.van, b.tot, b.gecontroleerd, ...b.niet]) assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(b.url, /^https:\/\//);
    assert.ok(b.van <= b.tot && b.lijn.length > 1 && b.haltes.length && b.km > 0);
    for (const [x, y] of b.lijn) assert.ok(x >= w && x <= o && y >= z && y <= n, b.naam);
    for (const [naam, x, y] of b.haltes) assert.ok(S.totLijn([x, y], b.lijn).meter < 60, `${b.naam}: ${naam}`);
  }
});

test('een voorbije wandeling verdwijnt', () => {
  const b = [{ van: '2026-12-19', tot: '2027-01-03' }];
  assert.equal(S.nogTeDoen(b, '2027-01-03').length, 1);
  assert.equal(S.nogTeDoen(b, '2027-01-04').length, 0);
});

test('pocket query: zip met aparte tussenpunten zonder ouder, en Windows-tekens', async () => {
  const kop = (t) => `<?xml version="1.0" encoding="windows-1252"?><gpx xmlns="http://www.topografix.com/GPX/1/0" xmlns:g="http://www.groundspeak.com/cache/1/0/1">${t}</gpx>`;
  const bestanden = {
    '1.gpx': kop('<wpt lat="51.1" lon="2.6"><name>GCTEST1</name><type>Geocache|Multi-cache</type><g:cache available="True"><g:name>Café</g:name><g:difficulty>1.5</g:difficulty><g:terrain>1.5</g:terrain><g:long_description>Tel de ramen</g:long_description></g:cache></wpt>'),
    '1-wpts.gpx': kop('<wpt lat="51.101" lon="2.601"><name>01TEST1</name><desc>Stap 1</desc><type>Waypoint|Physical Stage</type></wpt>'),
  };
  const lokaal = [], centraal = [];
  let plaats = 0;
  for (const [naam, inhoud] of Object.entries(bestanden)) {
    const data = deflateRawSync(Buffer.from(inhoud, 'latin1')), n = Buffer.from(naam);
    const l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(plaats, 42);
    lokaal.push(l, n, data); centraal.push(c, n); plaats += 30 + n.length + data.length;
  }
  const eind = Buffer.alloc(22);
  eind.writeUInt32LE(0x06054b50, 0); eind.writeUInt16LE(2, 10); eind.writeUInt32LE(plaats, 16);
  const delen = await S.leesZip(new Uint8Array(Buffer.concat([...lokaal, ...centraal, eind])));
  const r = S.leesCaches(delen.map((d) => new DOMParser().parseFromString(S.leesTekst(d), 'text/xml')));
  assert.equal(r.caches[0].naam, 'Café');
  assert.equal(r.caches[0].soort, 'multi');
  assert.equal(r.caches[0].stappen[0].naam, 'Stap 1');
  assert.ok(r.caches[0].misschienMeer); // een pocket query laat geheime tussenstappen weg
});

test('zonder cachesoort telt een cache niet mee, met een duidelijke reden', () => {
  const r = lees('<gpx><wpt lat="51.1" lon="2.6"><name>X</name><type>Geocache</type></wpt></gpx>');
  assert.deepEqual(r.weg, { 'zonder cachesoort in het bestand': 1 });
});

test('de weg vanaf je eigen plek volgt straten en eindigt bij de wandeling', () => {
  const straten = S.maakStraten(JSON.parse(readFileSync(new URL('../data/straten.json', import.meta.url))));
  const plekken = [[2.6445, 51.1116], [2.6382, 51.1019], [2.6905, 51.1352], [2.5925, 51.0983], [2.7512, 51.1311]];
  for (const punt of plekken) {
    const t = performance.now(), wegen = S.wegenVanaf(straten, net, punt), ms = performance.now() - t;
    assert.ok(ms < 1500, `${ms} ms`);
    net.knopen.forEach((k, i) => {
      if (!k.buren.length) return;
      const lijn = wegen.lijn(i), lang = lijn.slice(1).reduce((s, p, j) => s + S.afstand(lijn[j], p), 0), recht = S.afstand(punt, k.punt);
      assert.deepEqual([lijn[0], lijn.at(-1)], [punt, k.punt]);
      assert.ok(wegen.meter[i] >= recht - 5, `${i}: ${wegen.meter[i]} korter dan ${recht}`);
      assert.ok(Math.abs(lang - wegen.meter[i]) < 30 + 0.05 * lang, `${i}: lijn ${lang}, geteld ${wegen.meter[i]}`);
    });
  }
});

test('een rondje begint bij de knoop die het dichtst bij je is', () => {
  const w = { knopen: [0, 1, 2, 3, 0], trajecten: [0, 1, 2, 3] };
  const r = S.metAanloop({ meter: [900, 500, 100, 700] }, w);
  assert.deepEqual(r.knopen, [2, 3, 0, 1, 2]);
  assert.deepEqual(r.trajecten, [2, 3, 0, 1]);
  assert.equal(r.aanloop, 100);
  assert.deepEqual(S.metAanloop({ meter: [900, 500, 100] }, { knopen: [0, 1, 2], trajecten: [0, 1] }).knopen, [0, 1, 2]);
});

test('een knooppunt toevoegen houdt de wandeling aaneengesloten, en is precies te herhalen', () => {
  const basis = S.rangschik(net, S.rondjes(net, start, 3000, 5000), [], 50)[0];
  const doel = net.knopen.findIndex((k, i) => k.nr && k.buren.length && !basis.knopen.includes(i) && S.afstand(k.punt, net.knopen[start].punt) < 1500);
  const w = S.metVia(net, null, basis, [{ knoop: doel }]);
  assert.ok(w.knopen.includes(doel));
  assert.equal(w.knopen[0], w.knopen.at(-1));
  assert.equal(w.lengte, w.trajecten.reduce((s, t) => s + net.trajecten[t].lengte, 0));
  assert.deepEqual(S.metVia(net, null, w.basis, w.via, () => 900).trajecten, w.trajecten);
});

test('een cache toevoegen brengt de wandeling tot bij de cache', () => {
  const eigen = S.maakNetwerk(JSON.parse(readFileSync(new URL('../data/netwerk.json', import.meta.url))));
  const straten = S.maakStraten(JSON.parse(readFileSync(new URL('../data/straten.json', import.meta.url))));
  const basis = S.rangschik(eigen, S.rondjes(eigen, start, 3000, 5000), [], 50)[0];
  const punt = [2.6402, 51.1181], w = S.metVia(eigen, straten, basis, [{ code: 'X', punt }]);
  const l = S.lijnVan(eigen, w);
  assert.ok(l.some((p) => S.afstand(p, punt) < 1));
  assert.ok(l.slice(1).every((p, i) => S.afstand(l[i], p) < 400));
  assert.equal(S.rangschik(eigen, [w], [{ punt }], 50)[0].caches.length, 1);
  assert.equal(S.metVia(eigen, straten, w.basis, []).lengte, basis.lengte);
  assert.equal(S.rondjes(eigen, start, 3000, 5000).length, S.rondjes(net, start, 3000, 5000).length); // zoeken ziet de cache niet
});

test('meeste natuur eerst', () => {
  const r = S.rangschik(net, S.rondjes(net, start, 3000, 5000), [], 50, undefined, 'natuur');
  assert.ok(r[0].natuur + r[0].onverhard >= Math.max(...r.map((w) => w.natuur + w.onverhard)) - 20);
});

test('onderweg: een rondje volgen, vooruit en achteruit', () => {
  const w = S.rangschik(net, S.rondjes(net, start, 3000, 5000), [], 50)[0], route = S.maakRoute(net, w);
  assert.ok(Math.abs(route.lengte - w.lengte) < 0.05 * w.lengte);
  const loop = (lijn) => { let s = null, gedraaid = 0; for (const p of lijn) { s = S.volg(s?.route || route, s, p); if (s.gedraaid) gedraaid++; } return { s, gedraaid }; };
  const heen = loop(route.lijn);
  assert.equal(heen.gedraaid, 0);
  assert.ok(heen.s.gelopen > route.lengte - 40, `${heen.s.gelopen} van ${route.lengte}`);
  const terug = loop([...route.lijn].reverse());
  assert.equal(terug.gedraaid, 1);
  assert.ok(terug.s.gelopen > route.lengte - 40, `${terug.s.gelopen} van ${route.lengte}`);
  // Halverwege beginnen telt ook als een volledig rondje.
  const h = Math.floor(route.lijn.length / 2), midden = loop([...route.lijn.slice(h), ...route.lijn.slice(1, h + 1)]);
  assert.equal(midden.gedraaid, 0);
  assert.ok(midden.s.gelopen > route.lengte - 40);
  // Ver van de route verandert je stand niet.
  const naast = S.volg(heen.s.route, { ...heen.s }, [2.7, 51.2]);
  assert.ok(naast.meter > 1000 && naast.gelopen === heen.s.gelopen);
});

test('onderweg: een kruising of een stuk heen en terug laat je voortgang niet verspringen', () => {
  // Heen over 0-1, uitstapje 1-2-1, en verder 1-0: overal kom je twee keer langs.
  const w = { knopen: [0, 1, 2, 1, 0], trajecten: [0, 1, 1, 0] }, route = S.maakRoute(klein, w);
  let s = null, vorig = 0;
  for (let i = 1; i < route.lijn.length; i++) {
    for (let f = 0; f <= 1; f += 0.02) {
      const [a, b] = [route.lijn[i - 1], route.lijn[i]], ruis = (Math.sin(i * 50 + f * 900) * 8) / 111000;
      s = S.volg(s?.route || route, s, [a[0] + f * (b[0] - a[0]) + ruis, a[1] + f * (b[1] - a[1]) - ruis]);
      assert.ok(!s.gedraaid && Math.abs(s.gelopen - vorig) < 60, `${vorig} naar ${s.gelopen}`);
      vorig = s.gelopen;
    }
  }
  assert.ok(vorig > route.lengte - 40);
  const naast = S.volg(route, { ...s, langs: 500, gelopen: 500, op: true, kwijt: 0 }, [2.6, 51.103]);
  assert.equal(naast.gelopen, 500); // één verdwaalde meting telt niet
});

test('een wandeling als code komt precies gelijk terug, ook als het netwerk anders geordend is', () => {
  const ruw = JSON.parse(readFileSync(new URL('../data/netwerk.json', import.meta.url))), n = ruw.knopen.length;
  const anders = S.maakNetwerk({ ...ruw, knopen: [...ruw.knopen].reverse(), trajecten: ruw.trajecten.map(([a, b, ...r]) => [n - 1 - a, n - 1 - b, ...r]).reverse() });
  for (const w of [...S.rondjes(net, start, 3000, 8000), ...S.rondjes(net, start, 15000, 16000).slice(0, 50)]) {
    const code = S.naarCode(net, w), t = S.uitCode(net, code), v = S.uitCode(anders, code);
    assert.deepEqual(t.trajecten, w.trajecten);
    assert.equal(v.lengte, w.lengte);
    assert.equal(S.naarCode(anders, v), code);
  }
  for (const fout of ['', 'abc', 'zzzzzzz'.repeat(3), '<script>']) assert.equal(S.uitCode(net, fout), null);
});

test('onderweg van A naar B: beginnen bij de aankomst telt niet als uitgelopen', () => {
  const w = S.vanNaar(net, start, halte(31, 2.62, 51.115), 2000, 6000).wandelingen[0], route = S.maakRoute(net, w);
  let s = S.volg(route, null, route.lijn.at(-1));
  assert.ok(s.gedraaid && s.gelopen < 5);
  for (const p of [...route.lijn].reverse()) s = S.volg(s.route, s, p);
  assert.ok(s.gelopen - s.begin > route.lengte - 40);
  const midden = S.volg(route, null, route.lijn[Math.floor(route.lijn.length * 0.6)]);
  assert.equal(midden.gelopen, midden.begin);
});

test('een punt op een lijn ligt waar totLijn het terugvindt', () => {
  const lijn = [[2.6, 51.1], [2.61, 51.1], [2.61, 51.11]];
  for (const m of [0, 300, 900, 1500]) assert.ok(Math.abs(S.totLijn(S.puntOp(lijn, m), lijn).langs - m) < 2);
  assert.deepEqual(S.puntOp(lijn, 1e6), [2.61, 51.11]);
});

test('plekken en drukke wegen horen bij het netwerk', () => {
  const data = JSON.parse(readFileSync(new URL('../data/plekken.json', import.meta.url))), eigen = S.maakNetwerk(JSON.parse(readFileSync(new URL('../data/netwerk.json', import.meta.url))));
  assert.equal(S.metPlekken(eigen, { ...data, netwerk: '2000-01-01' }), false);
  assert.equal(S.metPlekken(eigen, data), true);
  for (const p of eigen.plekken) assert.ok(p.soort in S.LANGS && p.bron && p.punt[0] > 2.5 && p.punt[0] < 2.8);
  const i = eigen.trajecten.findIndex((x) => x.uitzicht.length), k = S.karakter(eigen, { trajecten: [i, i] });
  assert.equal(k.uitzicht, eigen.trajecten[i].uitzicht.length);
  assert.equal(k.druk, eigen.trajecten[i].druk);
  assert.ok(S.plekkenLangs(eigen, eigen.trajecten[i].lijn).some((p) => p.soort === 'uitzicht'));
});

test('het pakket voor het horloge geeft dezelfde lijn, knooppunten en caches terug', () => {
  const w = S.rangschik(net, S.rondjes(net, start, 3000, 5000), [], 100)[0], route = S.maakRoute(net, w);
  const p = JSON.parse(JSON.stringify(S.maakHorlogepakket(net, w, [{ code: 'P1', naam: 'Proef', punt: [2.6445, 51.1116], hint: 'x'.repeat(600) }], 'https://voorbeeld.invalid/')));
  const lijn = S.decodeer(p.l);
  assert.equal(lijn.length, route.lijn.length);
  lijn.forEach((q, i) => assert.ok(S.afstand(q, route.lijn[i]) < 2));
  assert.deepEqual(p.k.map((k) => k[1]), route.knopen.map((k) => String(net.knopen[k.i].nr || '')));
  assert.equal(p.r, 1);
  assert.deepEqual(p.c, [['P1', 'Proef', 264450, 5111160, `${'x'.repeat(499)}…`]]);
});

test('meer caches meenemen: binnen de afstand, juist geteld en later precies gelijk', () => {
  const eigen = S.maakNetwerk(JSON.parse(readFileSync(new URL('../data/netwerk.json', import.meta.url))));
  const straten = S.maakStraten(JSON.parse(readFileSync(new URL('../data/straten.json', import.meta.url))));
  let s = 7;
  const toeval = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const caches = Array.from({ length: 700 }, (_, i) => ({ code: `N${i}`, punt: [2.55 + toeval() * 0.2, 51.08 + toeval() * 0.08], soort: i % 5 ? 'doosje' : 'mystery' }));
  const naar = eigen.knopen.findIndex((k) => k.nr === 43), max = 5000;
  const wandelingen = [...S.rangschik(eigen, S.rondjes(eigen, start, 2000, 4000), caches, 100).slice(0, 12), ...S.rangschik(eigen, S.vanNaar(eigen, start, naar, 1000, 4500).wandelingen, caches, 100).slice(0, 6)];
  let keer = 0;
  for (const w of wandelingen) {
    const m = S.meerCaches(eigen, straten, w, caches, { max, marge: 100, mag: S.isDoosje });
    if (!m) continue;
    keer++;
    const nieuw = S.metVia(eigen, straten, w.basis || w, JSON.parse(JSON.stringify(m.via))), [na] = S.rangschik(eigen, [nieuw], caches, 100);
    assert.equal(na.lengte - w.lengte, m.extra);
    assert.ok(na.lengte <= max);
    assert.equal(na.caches.length - w.caches.length, m.winst);
    assert.ok(m.via.every((v) => S.isDoosje(caches.find((c) => c.code === v.code))));
    assert.ok(Math.abs(S.maakRoute(eigen, na).lengte - na.lengte) < 40);
    assert.equal(na.knopen[0], w.knopen[0]);
    assert.equal(na.knopen.at(-1), w.knopen.at(-1));
    assert.ok(S.drieKeer(S.lijnVan(eigen, na)) <= S.drieKeer(S.lijnVan(eigen, w)));
  }
  assert.ok(keer >= 5, `${keer} voorstellen`);
  assert.equal(S.meerCaches(eigen, straten, wandelingen[0], caches, { max: wandelingen[0].lengte, marge: 100, mag: S.isDoosje }), null);
  assert.equal(S.meerCaches(eigen, straten, wandelingen[0], caches, { max, marge: 100, mag: () => false }), null);
});

test('een stuk dat je drie keer loopt, valt op', () => {
  const p = [2.6, 51.1], q = [2.603, 51.1];
  assert.equal(S.drieKeer([p, q, p]), 0);
  assert.ok(S.drieKeer([p, q, p, q]) > 150);
});

test('de beste startplaatsen hebben de meeste caches, elk rondje één keer', async () => {
  const haltes = JSON.parse(readFileSync(new URL('../data/kaart.json', import.meta.url))).haltes.map(([naam, x, y]) => ({ naam, knoop: S.dichtsteKnoop(net, [x, y]).knoop }));
  let s = 3;
  const toeval = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const caches = Array.from({ length: 78 }, (_, i) => ({ code: `N${i}`, punt: [2.55 + toeval() * 0.2, 51.08 + toeval() * 0.08], soort: i % 5 ? 'doosje' : 'mystery' }));
  const keuze = { min: 3000, max: 5000, marge: 100, telt: S.isDoosje }, beste = await S.besteStarts(net, haltes, caches, keuze);
  const hoogste = haltes.map((h) => S.rangschik(net, S.rondjes(net, h.knoop, 3000, 5000), caches, 100)[0]?.caches.length || 0).sort((a, b) => b - a);
  assert.ok(beste.length >= 2 && beste.length <= 3);
  assert.equal(beste[0].w.caches.length, hoogste[0]);
  beste.forEach(({ start: h, w }, i) => {
    assert.ok(!i || beste[i - 1].w.caches.length >= w.caches.length);
    assert.ok(w.lengte >= 3000 && w.lengte <= 5000);
    assert.ok(S.rondjes(net, h.knoop, 3000, 5000).some((r) => r.sleutel === w.sleutel));
  });
  assert.equal(new Set(beste.map(({ w }) => [...w.caches].sort().join())).size, beste.length);
  assert.deepEqual(await S.besteStarts(net, haltes, [], keuze), []);
  assert.equal(await S.besteStarts(net, haltes, caches, { ...keuze, verder: () => false }), null);
});

test('herkent rondjes die vooral heen en weer lopen, en zet ze bij evenveel caches achteraan', () => {
  const plek = S.dichtsteKnoop(net, [2.7278, 51.1536]).knoop, rij = S.rondjes(net, plek, 3000, 5000), saai = rij.filter((w) => S.vooralHeenWeer(net, w));
  assert.ok(saai.length > 0 && saai.length < rij.length, `${saai.length} van ${rij.length}`);
  const zonder = S.rangschik(net, rij, [], 100).map((w) => S.vooralHeenWeer(net, w));
  assert.ok(!zonder[0]);
  assert.ok(S.rondjes(net, start, 3000, 5000).every((w) => S.heenWeer(net, w) < 30));
  const [w] = rij;
  assert.equal(S.heenWeer(net, { trajecten: [w.trajecten[0], w.trajecten[0]] }), 100);
});

test('berekent stijgen en dalen, zonder kleine hobbels', () => {
  const eigen = { datum: 'x', trajecten: [{ a: 0, b: 1, lengte: 100 }, { a: 2, b: 1, lengte: 200 }] };
  assert.equal(S.metHoogtes(eigen, { netwerk: 'y', trajecten: [[0, 0], [0, 0]] }), false);
  assert.equal(S.profiel(eigen, { knopen: [0, 1], trajecten: [0] }), null);
  assert.equal(S.metHoogtes(eigen, { netwerk: 'x', trajecten: [[50, 60, 50, 150], [40, 100, 90, 150]] }), true);
  const p = S.profiel(eigen, { knopen: [0, 1, 2], trajecten: [0, 1] }); // 5 6 5 15 | 15 9 10 4
  assert.equal(p.stijgt, 10); assert.equal(p.daalt, 11); assert.equal(p.hoogst, 15); assert.equal(p.laagst, 4);
  assert.equal(p.lijn.at(-1)[0], 300);
  assert.equal(S.hoogteOp(p.lijn, 0), 5); assert.equal(S.hoogteOp(p.lijn, 300), 4); assert.equal(Math.round(S.hoogteOp(p.lijn, 200) * 10), 95);
});

test('kent de hoogte van het hele netwerk en van een omweg', () => {
  const lees = (n) => JSON.parse(readFileSync(new URL(`../data/${n}.json`, import.meta.url))), eigen = S.maakNetwerk(lees('netwerk'));
  assert.equal(S.metHoogtes(eigen, lees('hoogtes')), true);
  for (const w of S.rondjes(eigen, start, 3000, 5000)) { const p = S.profiel(eigen, w); assert.ok(Math.abs(p.stijgt - p.daalt) < 5 && p.hoogst < 34 && p.laagst > -1); }
  const wegen = S.wegenVanaf(S.maakStraten(lees('straten')), eigen, [2.6457, 51.1159]), k = S.dichtsteKnoop(eigen, [2.6457, 51.1159]).knoop, h = wegen.hoogte(k);
  assert.equal(h[0][0], 0);
  assert.ok(Math.abs(h.at(-1)[0] - wegen.afstand(k)) < 20);
  assert.ok(h.every(([l], i) => !i || l >= h[i - 1][0] - 1));
});

// ---------- Overal ter wereld ----------

import * as T from '../tegels.js';

const lus = (x, y) => ({ v: 1, bron: 'osm', knopen: [[x, y, '1'], [x + 0.02, y, '2'], [x + 0.02, y + 0.01, 0]], plekken: [['uitzicht', x + 0.01, y + 0.0001, 'Top', 'n1']], haltes: [['Station', x, y, 'trein']], routes: [['Rondje Test', '', 'lwn', '']],
  trajecten: [[0, 1, 1500, 50, 50, 0, [Math.round(x * 1e5), Math.round(y * 1e5), 2000, 0], [100, 200], [0]], [1, 2, 1100, 50, 50, 0, [Math.round((x + 0.02) * 1e5), Math.round(y * 1e5), 0, 1000], [200, 300], [0]], [2, 0, 1900, 50, 50, 0, [Math.round((x + 0.02) * 1e5), Math.round((y + 0.01) * 1e5), -2000, -1000], [300, 100], []]] });

test('een netwerk groeit per vak, en een code werkt overal', () => {
  for (const [x, y] of [[-70.25, -33.51], [151.2, -33.9], [23.76, 61.5], [2.63, 51.11]]) {
    const n = S.leegNetwerk();
    S.voegVakToe(n, lus(x, y));
    const [w] = S.rondjes(n, 0, 3000, 5000), code = S.naarCode(n, w);
    assert.equal(w.lengte, 4500);
    assert.deepEqual(S.routesVan(n, w).map((r) => r.naam), ['Rondje Test']);
    assert.equal(S.karakter(n, w).uitzicht, 1);
    S.voegVakToe(n, { ...lus(x + 0.02, y), plekken: [] }); // deelt een knoop met het eerste vak
    assert.equal(n.knopen.length, 5);
    assert.equal(S.uitCode(n, code).sleutel, w.sleutel);
    const [px, py] = S.plaatsenVan(code)[0], [kx, ky] = n.knopen[w.knopen[0]].punt;
    assert.ok(Math.abs(px - kx) < 1e-4 && Math.abs(py - ky) < 1e-4);
  }
});

test('straten uit een kaarttegel: een kruising telt, een brug niet, en doodlopende stukken vallen weg', () => {
  const lijn = (p, extra = {}) => ({ soort: 2, class: 'path', lijnen: [p], ...extra });
  const vierkant = [[500, 500], [2500, 500], [2500, 2500], [500, 2500], [500, 500]];
  const maak = (extra) => T.stratenUit([[8296, 5480, { transportation: { omvang: 4096, delen: [lijn(vierkant), lijn([[1500, 100], [1500, 3000]], extra)] } }]], null);
  const los = maak({ brunnel: 'bridge' }), vast = maak();
  assert.ok(vast.buren.filter((b) => b.length === 4).length === 2);
  assert.ok(los.buren.every((b) => b.length < 3));
  const n = S.leegNetwerk();
  S.voegPadenToe(n, vast, () => true);
  assert.equal(n.knopen.length, 2);
  assert.equal(n.trajecten.length, 3);
  assert.ok(n.trajecten.every((t) => t.natuur === 100));
});

test('ruwe hoogtes: een klein verschil zegt niets, een echte klim wel', () => {
  const maak = (hs, ruw) => ({ knopen: [], trajecten: [{ a: 0, b: 1, lengte: 1000, ruw, hoogte: hs.map((h, i) => [1000 * i / (hs.length - 1), h]) }] }), w = { knopen: [0, 1], trajecten: [0] };
  assert.equal(S.profiel(maak([5, 20, 6, 22, 5], true), w), null);
  assert.equal(Math.round(S.profiel(maak([5, 20, 6, 22, 5], false), w).stijgt), 31);
  assert.equal(Math.round(S.profiel(maak([5, 60, 56, 90], true), w).stijgt), 85);
});

test('rondjes blijven snel waar heel veel paden samenkomen', () => {
  const net = { knopen: [], trajecten: [], routes: [] }, n = 14;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) net.knopen.push({ punt: [5 + x * 0.002, 50 + y * 0.0013], nr: 0, buren: [] });
  const weg = (a, b) => { const t = net.trajecten.push({ a, b, lengte: 145, natuur: 50, onverhard: 50, druk: 0, lijn: [net.knopen[a].punt, net.knopen[b].punt], routes: [] }) - 1; net.knopen[a].buren.push({ naar: b, traject: t }); net.knopen[b].buren.push({ naar: a, traject: t }); };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (x) weg(y * n + x, y * n + x - 1); if (y) weg(y * n + x, (y - 1) * n + x); }
  const begin = Date.now(), r = S.rondjes(net, 100, 3000, 5000);
  assert.ok(r.length > 20 && Date.now() - begin < 3000);
});

test('een Mystery komt op de kaart als de plaatser een vraag ter plaatse stelt; twijfel kijk je zelf na', () => {
  const wat = (uitleg, { d = 2, stap = '', kenmerk = '' } = {}) => lees(gpx(`<wpt lat="51.1" lon="2.6"><name>GCX1</name><type>Geocache|Unknown Cache</type><groundspeak:cache xmlns:groundspeak="g" available="True" archived="False"><groundspeak:name>Proef</groundspeak:name><groundspeak:type>Unknown Cache</groundspeak:type><groundspeak:difficulty>${d}</groundspeak:difficulty><groundspeak:terrain>1.5</groundspeak:terrain>${kenmerk && `<groundspeak:attributes><groundspeak:attribute id="47" inc="1">${kenmerk}</groundspeak:attribute></groundspeak:attributes>`}<groundspeak:long_description>${uitleg}</groundspeak:long_description></groundspeak:cache></wpt>${
    stap && `<wpt lat="0" lon="0"><name>S1</name><cmt>${stap}</cmt><desc>Stap</desc><type>Waypoint|Virtual Stage</type><gsak:wptExtension xmlns:gsak="s"><gsak:Parent>GCX1</gsak:Parent></gsak:wptExtension></wpt>`}`));
  const mag = (...a) => wat(...a).caches.length === 1, kijk = (...a) => wat(...a).nakijken.length === 1;
  assert.ok(kijk('Hoeveel treden heeft de trap? Dat is A. Doosje: N 51° 06.(A+100) E 002° 39.456'));
  assert.ok(kijk('Look around. How many stones are on the monument? Go to N51 06.1AB E002 39.45C'));
  assert.ok(mag('Doosje op N51 06.(A+100) E002 39.456', { d: 3.5, stap: 'Links staat een paal. Welk nummer staat erop?' }));
  assert.ok(kijk('Aan de kerk is een trap. Hoeveel treden telt ze? N51 06.abc E002 39.456'));
  assert.ok(kijk('Neem het nummer op de paal. De cache ligt op deze coördinaten: N51 06.(A+100) E002 39.456'));
  assert.ok(kijk('Niet thuis op te lossen. Hoeveel ramen heeft de kapel? N51 06.(A+100) E002 39.456'));
  assert.ok(mag('A.', { stap: 'Zoek op Google maps de stip. Welk nummer heeft de paal? N51 06.(A+100) E002 39.456' }));
  for (const t of ['Hoeveel treden heeft de trap? In welk jaar is de eigenaar geboren?', 'Los deze sudoku op. Hoeveel ramen telt het monument?', 'Zie Wikipedia: hoeveel treden heeft de trap?', 'Welk nummer hangt aan mijn deur? Wie mij kent, weet het.', 'How many doors does my house have?', "Quel est le nom du pont où le propriétaire s'est marié ?", 'Wie viele Türen hat das Haus? Nur Freunde wissen es. Welche Zahl steht am Schild?']) assert.ok(!mag(`${t} N51 06.(A+100) E002 39.456`), t);
  assert.ok(mag('Hoeveel treden heeft de trap? N51 06.(A+100) E002 39.456', { kenmerk: 'Field puzzle' }));
  assert.ok(kijk('Je lost dit ter plaatse op. Hoeveel treden heeft de trap? N51 06.(A+100) E002 39.456'));
  assert.ok(kijk('N51 06.(A+100) E002 39.456', { stap: 'Welk nummer had het huis van de eigenaar?' }));
  assert.ok(!kijk('Los de sudoku op. N51 06.(A+100) E002 39.456'));
  assert.ok(!kijk('Een puzzel zonder plek.'));
  assert.ok(!kijk('Voor de verjaardag van Jo. Weet je hoe oud Jo wordt? Dat is A. N51 (A+1) (2*A) E002 (A) (A+3)'));
  assert.ok(!mag('Wie is de eigenaar? Vul je antwoord in de checker in.'));
  assert.ok(!mag('N51 06.(A+100) E002 39.456. A is het jaar waarin de schrijver geboren werd.'));
  assert.ok(!mag('Hoeveel treden heeft de trap? Je vindt het op internet. N51 06.(A+100) E002 39.456'));
  assert.ok(!mag('Hoeveel treden heeft de trap? Meld het in de checker.'));
  assert.ok(!mag('Hoeveel treden heeft de trap? N51 06.(A+100) E002 39.456', { d: 5 }));
});

test('de volgorde van een lijst en een Pocket Query maakt niet uit', () => {
  const cache = (code, soort, uitleg) => `<wpt lat="51.1" lon="2.6"><name>${code}</name><type>Geocache|${soort}</type><g:cache xmlns:g="g" available="True"><g:name>${code}</g:name><g:difficulty>1.5</g:difficulty><g:terrain>1.5</g:terrain><g:long_description>${uitleg}</g:long_description></g:cache></wpt>`;
  const stap = (n, code, cmt, zichtbaar) => `<wpt lat="${zichtbaar ? 51.101 : 0}" lon="${zichtbaar ? 2.601 : 0}"><name>0${n}${code.slice(2)}</name><cmt>${cmt}</cmt><desc>Stap</desc><type>Waypoint|Virtual Stage</type></wpt>`;
  const som = 'N51 06.(A+100) E002 39.456', doc = (t, maker = 'x') => new DOMParser().parseFromString(`<gpx creator="${maker}" xmlns="http://www.topografix.com/GPX/1/0">${t}</gpx>`, 'text/xml');
  const hoofd = cache('GCDOOS', 'Traditional Cache', 'x') + cache('GCKORT', 'Multi-cache', 'x') + cache('GCLANG', 'Multi-cache', 'x') + cache('GCGEHEIM', 'Unknown Cache', som) + cache('GCINSTAP', 'Unknown Cache', 'x') + cache('GCTWIJFEL', 'Unknown Cache', som) + cache('GCTHUIS', 'Unknown Cache', `sudoku ${som}`);
  const open = stap(1, 'GCKORT', 'Tel de ramen', 1) + stap(1, 'GCLANG', 'Tel de ramen', 1) + stap(1, 'GCGEHEIM', 'x', 1) + stap(1, 'GCINSTAP', 'x', 1);
  const dicht = stap(2, 'GCLANG', 'x') + stap(3, 'GCLANG', 'x') + stap(2, 'GCGEHEIM', 'Welk nummer staat op de paal?') + stap(2, 'GCINSTAP', `Welk nummer staat op de paal? ${som}`);
  const bron = { L: () => [doc(hoofd + open + dicht)], Z: () => [doc(hoofd, 'Groundspeak Pocket Query'), doc(open)], H: () => [doc(hoofd, 'Groundspeak Pocket Query')] };
  const doe = (reeks, opgelost = []) => {
    const kaart = new Map(), kijk = new Map(), geweigerd = {}, bekend = (code) => opgelost.includes(code);
    for (const k of reeks) {
      const r = S.weegAf(S.leesCaches(bron[k](), bekend), new Map([...kijk, ...kaart]), geweigerd, bekend);
      for (const code of [...r.wegCodes, ...r.caches.map((c) => c.code)]) { kaart.delete(code); kijk.delete(code); }
      for (const c of r.caches) kaart.set(c.code, c);
      for (const c of r.nakijken) kijk.set(c.code, c);
    }
    return [[...kaart].map(([c, k]) => c + (k.stappen?.length || 0)).sort(), [...kijk.keys()].sort()];
  };
  const goed = [['GCDOOS0', 'GCGEHEIM2', 'GCINSTAP2', 'GCKORT1'], ['GCTWIJFEL']];
  for (const reeks of ['L', 'LZ', 'ZL', 'LH', 'HL', 'LZL', 'ZLZ', 'HZL', 'LHZ', 'ZHL']) assert.deepEqual(doe(reeks), goed, reeks);
  assert.deepEqual(doe('ZH'), doe('HZ'));
  assert.deepEqual(doe('ZH'), doe('Z'));
  assert.ok(doe('ZL', ['GCLANG'])[0].includes('GCLANG3')); // opgelost blijft
  assert.ok(doe('LZ', ['GCLANG'])[0].some((c) => c.startsWith('GCLANG')));
});
