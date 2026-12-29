import * as S from './wandelingen.js';
import * as T from './tegels.js';
import * as K from './koppeling.js';
import { lijstVoor, rangschik, genoeg } from './plaatsen.js';
import { haalOp, zetWeg } from './bewaarplek.js';
import { noteer, maakRapport, meldLink, MELDING } from './rapport.js';

const $ = (id) => document.getElementById(id);
const L = window.L;

function el(naam, props = {}, ...kinderen) {
  const e = Object.assign(document.createElement(naam), props);
  e.append(...kinderen);
  return e;
}

// Alles wat de wandelaar instelt of importeert, blijft in deze browser.
const OPSLAG = 'schatpad-1';
const lees = (naam, plek = localStorage) => { try { return JSON.parse(plek.getItem(naam)); } catch { return null; } };
const schrijf = (naam, wat, plek = localStorage) => { try { plek.setItem(naam, JSON.stringify(wat)); return true; } catch { return false; } };
const CACHES = `${OPSLAG}-caches`, WAAR = `${OPSLAG}-plek`; // staat er 'databank' in WAAR, dan staan de caches daar en niet meer in localStorage
let databank = true, leesfout = false, kwijt = false;
const STEMPEL = `${OPSLAG}-stempel`; // verandert telkens als de caches bewaard worden, zodat een ander tabblad ze opnieuw leest
let stempel = lees(STEMPEL), geschreven = Promise.resolve(true);
const zetStempel = () => { stempel = `${Date.now()}-${Math.random()}`; schrijf(STEMPEL, stempel); };
async function bewaard() {
  const s = lees(OPSLAG) || {};
  s.caches = lees(CACHES) || s.caches || [];
  if (lees(WAAR) !== 'databank') return s;
  try {
    const { rij, nakijken, verborgen } = await haalOp('caches').catch(() => haalOp('caches')) || (kwijt = true, { rij: [], nakijken: {}, verborgen: {} });
    Object.assign(s, { caches: rij, nakijken, verborgen });
  } catch (e) {
    noteer(`FOUT bij lezen van de caches: ${e.message}`);
    leesfout = true; // dan niets over je caches heen schrijven
  }
  return s;
}
// De caches, ook de verborgen en twijfelgevallen, staan apart van je logboek: ze zijn groot en veranderen zelden. Zo blijft loggen vlot en neemt een cache nooit de plaats van je logboek in.
let cachesBewaard = null, uitlegBewaard = lees(OPSLAG)?.overgeslagen; // die uitleg hoort bij de bewaarde caches
const plekVan = (id) => (Number.isInteger(staat[id]) ? [...net.knopen[staat[id]].punt, ...(net.knopen[staat[id]].straat ? [1] : [])] : start0[id]); // nummers gelden maar zolang de app open is
const zijlijst = () => [staat.nakijken, staat.verborgen].map((o) => Object.keys(o).join()).join('|');
let zijBewaard = '';
function bewaar() {
  const { caches, apart, nakijken, verborgen, ...rest } = staat, zij = zijlijst();
  for (const id of ['van', 'naar']) rest[id] = plekVan(id);
  rest.op = Date.now();
  if (leesfout) { schrijf(OPSLAG, rest); return !caches.length && !apart.length; }
  const inDatabank = databank && lees(WAAR) === 'databank';
  const goed = schrijf(OPSLAG, inDatabank ? rest : { ...rest, nakijken, verborgen });
  if (cachesBewaard === caches && zijBewaard === zij) return goed;
  if (databank) {
    cachesBewaard = caches; zijBewaard = zij;
    geschreven = zetWeg('caches', { rij: [...caches, ...apart], nakijken, verborgen }).then(() => {
      zetStempel();
      if (!inDatabank && lees(WAAR) !== 'databank' && schrijf(WAAR, 'databank')) { localStorage.removeItem(CACHES); schrijf(OPSLAG, rest); }
      return true;
    }, (e) => {
      noteer(`Databank werkt niet: ${e.message}`);
      databank = false; cachesBewaard = null;
      const gelukt = bewaar();
      if (!gelukt) toonCaches(TEWEINIG());
      return gelukt;
    });
    return goed;
  }
  zijBewaard = zij;
  if (schrijf(CACHES, [...caches, ...apart])) { localStorage.removeItem(WAAR); zetStempel(); cachesBewaard = caches; uitlegBewaard = rest.overgeslagen; return goed; }
  // Te weinig plaats: de uitleg van gewone caches kan het best gemist worden. Lukt ook dat niet, dan blijven je vorige caches bewaard.
  const kaal = (c) => (c.soort === 'doosje' ? { ...c, uitleg: undefined, teGroot: true } : c);
  staat.caches = caches.map(kaal);
  staat.apart = apart.map(kaal);
  cachesBewaard = staat.caches;
  if (schrijf(CACHES, [...staat.caches, ...staat.apart])) { localStorage.removeItem(WAAR); zetStempel(); uitlegBewaard = rest.overgeslagen; return goed; }
  cachesBewaard = null;
  schrijf(OPSLAG, { ...rest, nakijken, verborgen, overgeslagen: uitlegBewaard });
  return false;
}
const TEWEINIG = () => leesfout ? 'Je browser kan je bewaarde caches nu niet lezen. Sluit Schatpad en open het opnieuw. Tot dan bewaart de app geen nieuwe caches.' : `De caches staan op de kaart, maar je browser heeft te weinig plaats om ze te bewaren. ${lees(CACHES)?.length ? 'Na herladen zie je je vorige caches weer.' : 'Na herladen zijn ze weg.'}`;
/** Staat Schatpad ook in een ander tabblad open, dan neemt dit over wat daar veranderde. Zo overschrijven ze elkaar niet. */
let leestOpnieuw = false;
async function leesOpnieuw() {
  if (leesfout || leestOpnieuw) return;
  leestOpnieuw = true;
  try {
    const s = lees(OPSLAG);
    let anders = false;
    if (s) for (const n of ['log', 'oplossingen', 'wandelingen', 'geweigerd']) if (s[n] && JSON.stringify(s[n]) !== JSON.stringify(staat[n])) { staat[n] = s[n]; anders = true; }
    const nieuw = lees(STEMPEL);
    if (nieuw !== stempel) {
      const d = lees(WAAR) === 'databank' ? await haalOp('caches') : { rij: lees(CACHES) || [], nakijken: s?.nakijken || {}, verborgen: s?.verborgen || {} };
      if (d) {
        const had = new Map([...staat.caches, ...staat.apart, ...Object.values(staat.nakijken), ...Object.values(staat.verborgen)].map((c) => [c.code, c]));
        const zelfde = (c) => { const o = had.get(c.code); if (!o) return c; for (const k of Object.keys(o)) if (!(k in c)) delete o[k]; return Object.assign(o, c); }; // een open venster blijft naar dezelfde cache wijzen
        const rij = (o) => Object.fromEntries(Object.entries(o).map(([code, c]) => [code, zelfde(c)]));
        Object.assign(staat, { caches: d.rij.map(zelfde), apart: [], nakijken: rij(d.nakijken), verborgen: rij(d.verborgen) });
        filter();
        cachesBewaard = staat.caches; zijBewaard = zijlijst(); stempel = nieuw; anders = true;
      }
    }
    if (anders) { noteer('Bijgewerkt uit een ander tabblad'); naVerbergen(); }
  } catch (e) { noteer(`Ander tabblad niet te lezen: ${e.message}`); } finally { leestOpnieuw = false; }
}
const KEUZE = 'schatpad-wandeling';
const start0 = { van: null, naar: null, op: 0 }; // zoals je de app de vorige keer achterliet
const staat = { soort: 'rondje', km: '3-5', van: null, naar: null, marge: 100, volgorde: 'caches', log: {}, oplossingen: {}, verborgen: {}, nakijken: {}, geweigerd: {}, wandelingen: [], filter: {}, ...await bewaard(), apart: [] };
for (const id of ['van', 'naar', 'op']) { start0[id] = staat[id] ?? null; if (id !== 'op') staat[id] = null; }
const ONDERWEG = 'schatpad-onderweg'; // zo gaat je wandeling verder als je telefoon de app intussen sloot
const bezig0 = lees(ONDERWEG), hervat = Date.now() - bezig0?.begonnen < 8 * 3600e3 ? bezig0.wandeling : null; // de wandeling zelf, want een ander tabblad kan intussen iets anders gekozen hebben
if (hervat) { staat.soort = hervat.soort; start0.van = hervat.van; start0.naar = hervat.naar; }
for (const c of staat.caches) if (c.begin) staat.oplossingen[c.code] ??= c.punt; // uit oudere versies
const nietOplosbaar = staat.caches.filter((c) => !S.oplosbaar(c)).length; // bewaard door een versie met een ruimere regel
if (nietOplosbaar) staat.caches = staat.caches.filter(S.oplosbaar);

/** Caches die je zelf aan een wandeling toevoegde: die blijven staan, wat je filter ook zegt. */
const zelfGekozen = () => new Set([lees(KEUZE), staat.terugNaar, ...staat.wandelingen].flatMap((w) => (Array.isArray(w?.via) ? w.via : []).map((v) => v?.code)));
/** Past een cache bij je filter? Wat niet in het bestand staat, telt als passend. */
function past({ code, soort, moeilijkheid, terrein, grootte }, zelf) {
  const { moeilijk, terrein: grond, groot } = staat.filter;
  return soort === 'uitzicht' || zelf.has(code) || !((moeilijk && Number(moeilijkheid) > moeilijk) || (grond && Number(terrein) > grond) || (groot && /^(nano|micro)$/i.test(grootte || '')));
}
/** Verdeelt alle caches in wat op de kaart komt en wat je filter opzij houdt. */
function filter() {
  const alle = [...staat.caches, ...staat.apart], zelf = zelfGekozen(), mee = alle.map((c) => past(c, zelf));
  staat.caches = alle.filter((_, i) => mee[i]);
  staat.apart = alle.filter((_, i) => !mee[i]);
}
filter();
zijBewaard = zijlijst();
cachesBewaard = nietOplosbaar || (databank && lees(WAAR) !== 'databank' && staat.caches.length) ? null : staat.caches; // null: bij de eerste keer bewaren gaan ze naar de databank

performance.setResourceTimingBufferSize?.(1500); // voor bewaarEerste
const haal = async (pad) => {
  const r = await fetch(pad);
  if (!r.ok) throw new Error(`${pad}: ${r.status}`);
  return r.json();
};

let belevingen = [], beleef = null;
const net = S.leegNetwerk();
let kaart, haltes = [], lijst = [], gekozen = -1, getoond = 6, buitenBereik = null;
let straten = null, aanloop = null; // aanloop: de wegen vanaf je eigen plek, alleen zolang de app open is

const kleur = (naam) => getComputedStyle(proef(naam)).color;
function proef(naam) {
  const p = $('proef') || document.body.appendChild(el('i', { id: 'proef', hidden: true }));
  p.style.color = `var(--${naam})`;
  return p;
}

// ---------- Kaart ----------

const lagen = {}, plaatsen = new Map();
const NAAM = { city: [0, 6], quarter: [4, 14], town: [1, 9], suburb: [3, 13], village: [2, 12], hamlet: [4, 14] }; // rang, en vanaf welk zoomniveau
let kleuren = new Map();
const Grond = L.GridLayer.extend({
  createTile({ x, y, z }, klaar) {
    const dicht = Math.min(3, devicePixelRatio || 1), diep = Math.max(0, z - T.DIEPST), n = 2 ** diep, zt = z - diep, tx = Math.floor(x / n), ty = Math.floor(y / n);
    const doek = el('canvas', { width: 256 * dicht, height: 256 * dicht }), ctx = doek.getContext('2d');
    T.haalTegel(zt, tx, ty).then((t) => {
      ctx.scale(dicht, dicht);
      T.teken(ctx, t, z, [256 * n, (x - tx * n) * 256, (y - ty * n) * 256], (naam) => { if (!kleuren.has(naam)) kleuren.set(naam, kleur(naam === 'papier' ? naam : `k-${naam}`)); return kleuren.get(naam); });
      let nieuw = false;
      for (const p of T.plaatsnamen(t, zt, tx, ty)) { const s = `${p.naam} ${p.punt.map((g) => g.toFixed(2))}`; if (!plaatsen.has(s)) { plaatsen.set(s, p); nieuw = true; } }
      if (nieuw) straks(tekenPlaatsen);
      klaar(null, doek);
    }).catch((e) => klaar(e, doek));
    return doek;
  },
});
/** Doet iets één keer, kort na de laatste vraag erom. */
const klokken = new Map();
function straks(doe, ms = 60) { clearTimeout(klokken.get(doe)); klokken.set(doe, setTimeout(doe, ms)); }

function tekenPlaatsen() {
  lagen.plaatsen.clearLayers();
  const zoom = kaart.getZoom(), beeld = kaart.getBounds().pad(0.1), bezet = [];
  const rij = [...plaatsen.values()].filter((p) => zoom >= NAAM[p.soort][1] && beeld.contains([p.punt[1], p.punt[0]])).sort((p, q) => NAAM[p.soort][0] - NAAM[q.soort][0] || p.rang - q.rang);
  for (const { naam, punt: [x, y], soort } of rij) {
    const p = kaart.project([y, x], zoom), breed = naam.length * 4.2;
    if (bezet.some((b) => Math.abs(b.y - p.y) < 20 && Math.abs(b.x - p.x) < b.breed + breed + 6)) continue;
    bezet.push({ x: p.x, y: p.y, breed });
    L.marker([y, x], { interactive: false, keyboard: false, icon: L.divIcon({ className: `plaats ${NAAM[soort][0] > 2 ? 'gehucht' : ''}`, iconSize: [0, 0], html: el('span', { textContent: naam }) }) }).addTo(lagen.plaatsen);
  }
  toonKeuze();
}
/** Het dorp of de stad waar een punt bij hoort, voor zover dat al op de kaart stond. */
function plaatsBij(punt) {
  let beste = null;
  for (const p of plaatsen.values()) { const m = S.afstand(punt, p.punt) / ({ city: 3, town: 2, village: 1.3 }[p.soort] || 1); if (m < (beste?.m ?? 2500)) beste = { m, naam: p.naam }; }
  return beste?.naam;
}

function tekenKaart(midden, zoom) {
  kaart = L.map('kaart', { preferCanvas: true, zoomControl: false, minZoom: 3, maxZoom: 18, maxBounds: [[-85, -Infinity], [85, Infinity]], worldCopyJump: true });
  L.control.zoom({ position: 'topright', zoomInTitle: 'Inzoomen', zoomOutTitle: 'Uitzoomen' }).addTo(kaart);
  kaart.attributionControl.setPrefix('').addAttribution('<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
  kaart.setView([midden[1], midden[0]], zoom);
  kaart.createPane('routes').style.zIndex = 450;
  kaart.createPane('ik').style.zIndex = 620; // boven de knooppunten
  kaart.getPane('ik').style.pointerEvents = 'none';
  const boven = L.canvas({ padding: 0.3, pane: 'routes' });
  lagen.grond = new Grond({ minZoom: 3, maxZoom: 18, updateWhenIdle: false, keepBuffer: 1 }).addTo(kaart);
  lagen.grond.on('tileerror', () => { if (!lagen.grond.gemeld) { lagen.grond.gemeld = true; noteer('Kaarttegel niet geladen'); } });
  lagen.net = L.polyline([], { renderer: boven, pane: 'routes', weight: 2.5, opacity: 0.8, interactive: false }).addTo(kaart);
  lagen.rand = L.polyline([], { renderer: boven, pane: 'routes', weight: 9, interactive: false }).addTo(kaart);
  lagen.route = L.polyline([], { renderer: boven, pane: 'routes', weight: 5, interactive: false }).addTo(kaart);
  lagen.aanlooprand = L.polyline([], { renderer: boven, pane: 'routes', weight: 9, interactive: false }).addTo(kaart);
  lagen.aanloop = L.polyline([], { renderer: boven, pane: 'routes', weight: 5, color: kleur('aanloop'), dashArray: '2 9', interactive: false }).addTo(kaart);
  for (const naam of ['knopen', 'schatten', 'plekken', 'haltes', 'plaatsen']) lagen[naam] = L.layerGroup().addTo(kaart);
  kaart.on('zoomend', tekenPlekken);
  kaart.on('moveend', () => { tekenPlaatsen(); tekenKnopen(); if (staat.caches.length > 400 || kaart.getZoom() >= 11 !== vanDichtbij) tekenSchatten(); straks(laadBeeld, 150); });
  kaart.on('dragstart', () => { if (onderweg) onderweg.volgt = false; });
  kaart.on('click', (e) => { // alleen dicht bij een genummerd knooppunt
    const { knoop } = S.dichtsteKnoop(net, [e.latlng.lng, e.latlng.lat], (k) => k.nr), punt = net.knopen[knoop]?.punt;
    if (punt && kaart.latLngToContainerPoint([punt[1], punt[0]]).distanceTo(e.containerPoint) <= 28) kiesKnoop(knoop);
    else tikLijn(e.latlng);
  });
  kleurKaart();
  new ResizeObserver(() => kaart.invalidateSize()).observe($('kaart'));
}

function kleurKaart() {
  kleuren = new Map();
  lagen.grond.redraw();
  lagen.net.setStyle({ color: kleur('k-net') });
  lagen.rand.setStyle({ color: kleur('papier') });
  lagen.aanlooprand.setStyle({ color: kleur('papier') });
  lagen.route.setStyle({ color: kleur('route') });
  lagen.aanloop.setStyle({ color: kleur('aanloop') });
  ik?.setStyle({ fillColor: kleur('aanloop') });
}

// ---------- De omgeving laden ----------

// De wandelroutes staan per vak van ongeveer 11 bij 11 km klaar. Zo laadt je telefoon enkel de streek die je bekijkt.
const BX = 0.16, BY = 0.1;
let gebieden = null; // welke vakken bestaan: per rij [eerste, aantal, eerste, aantal, …]
const geladen = new Map();
const vakVan = ([x, y]) => [Math.floor((x + 180) / BX), Math.floor((y + 90) / BY)];
const rondom = ([x, y], meter) => { const dx = meter / (111320 * Math.cos(y * Math.PI / 180)), dy = meter / 110574; return [x - dx, y - dy, x + dx, y + dy]; };
const omhels = (punten, meter = 0) => { const g = [0, 1].map((a) => punten.map((p) => p[a])); const [w, z] = rondom([Math.min(...g[0]), Math.min(...g[1])], meter), [, , o, n] = rondom([Math.max(...g[0]), Math.max(...g[1])], meter); return [w, z, o, n]; };
function vakkenVoor([w, z, o, n]) {
  const [x0, y0] = vakVan([w, z]), [x1, y1] = vakVan([o, n]), uit = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) uit.push([x, y]);
  return uit;
}
const bestaat = ([x, y]) => { const rij = gebieden?.rijen[y] || []; for (let i = 0; i < rij.length; i += 2) if (x >= rij[i] && x < rij[i] + rij[i + 1]) return true; return false; };
const nogTeLaden = (gebied) => !gebieden || vakkenVoor(gebied).some((v) => bestaat(v) && geladen.get(v.join('_')) !== true);

/** Laadt de routes in een gebied. Geeft terug of er iets bij kwam; een fout betekent meestal dat er geen internet is. */
async function laad(gebied) {
  gebieden ??= await haal('gebieden/index.json').then((g) => { $('datum').textContent = new Date(`${g.datum}T12:00`).toLocaleDateString('nl-BE', { day: 'numeric', month: 'long', year: 'numeric' }); return g; });
  const voor = net.trajecten.length;
  await Promise.all(vakkenVoor(gebied).filter(bestaat).map((v) => {
    const naam = v.join('_'), al = geladen.get(naam);
    if (al) return al;
    const bezig = haal(`gebieden/${naam}.json`).then((d) => { S.voegVakToe(net, d); geladen.set(naam, true); });
    geladen.set(naam, bezig);
    bezig.catch(() => geladen.delete(naam));
    return bezig;
  }));
  if (net.trajecten.length === voor) return false;
  tekenNet();
  return true;
}
function tekenNet() {
  lagen.net.setLatLngs(net.trajecten.filter((t) => t.natuur !== null && !t.straat).map((t) => t.lijn.map(([x, y]) => [y, x])));
  werkHaltes();
  tekenKnopen();
}

/** Wat je op de kaart bekijkt, laadt mee. Van heel ver af heeft dat geen zin. */
async function laadBeeld() {
  if (kaart.getZoom() < 11) { toonHierKnop(); return; }
  const b = kaart.getBounds();
  try { await laad([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); } catch { /* geen internet: wat er al is, blijft */ }
  toonHierKnop();
}

/** Hoe ver rond een start de routes nodig zijn voor de gekozen afstand. */
const bereikVan = () => Math.max(5000, 1500 + Number(staat.km.split('-')[1]) * 500);

/** De knop die wandelingen zoekt in het stuk kaart dat je bekijkt, zodra je start daar niet bij is. */
function toonHierKnop() {
  const van = staat.van === null ? null : net.knopen[staat.van].punt, midden = kaart.getCenter();
  const ver = !van || (S.afstand(van, [midden.lng, midden.lat]) > 1500 && !kaart.getBounds().contains([van[1], van[0]]));
  $('zoekhier').hidden = !!(onderweg || beleef || !ver || kaart.getZoom() < 11);
}
async function zoekHier() {
  const knop = $('zoekhier'), m = kaart.getCenter(), punt = [((m.lng + 540) % 360) - 180, m.lat];
  knop.disabled = true;
  knop.textContent = 'Even zoeken…';
  try {
    const i = await startBij(punt);
    if (i === null) toost('Hier vindt Schatpad geen wandelroutes of paden. Schuif de kaart een stukje op.', 8000);
    else { noteer('Gezocht waar de kaart staat'); zetPunt('van', i); }
  } catch { toost('De routes konden niet geladen worden. Kijk of je internet hebt en probeer opnieuw.', 8000); }
  knop.disabled = false;
  knop.textContent = 'Zoek wandelingen hier';
  toonHierKnop();
}

const VERST = 5000; // zo ver zoeken we rond een gekozen knooppunt
/** De dichtste knoop met bordjes waar je op je afstand een wandeling vindt, of null. */
function metBordjes(punt) {
  const [min, max] = staat.km.split('-').map((k) => k * 1000), { knoop, meter } = S.dichtsteKnoop(net, punt);
  return knoop >= 0 && meter <= 3000 && (staat.soort === 'ab' || [1000, 2500, VERST].some((straal) => S.rondjes(net, knoop, min, max, straal).length)) ? knoop : null;
}
let welBordjes = {}; // onthouden, want de lijst wordt vaak opnieuw getekend
/** Begin je op gewone paden, dan kunnen er intussen toch bordjes zijn, bijvoorbeeld omdat je land erbij kwam. */
function bordjesBijStart() {
  if (staat.soort !== 'rondje' || staat.van === null || !net.knopen[staat.van].straat) return null;
  const sleutel = `${staat.van} ${staat.km} ${net.trajecten.length}`;
  if (welBordjes.sleutel !== sleutel) welBordjes = { sleutel, knoop: metBordjes(net.knopen[staat.van].punt) };
  return welBordjes.knoop;
}
/** De beste startknoop bij een punt. Zonder bewegwijzerde routes in de buurt maakt Schatpad een netwerk van paden en rustige straten. */
async function startBij(punt) {
  await laad(rondom(punt, Math.max(bereikVan(), VERST)));
  return metBordjes(punt) ?? maakPaden(punt);
}
const padVakken = new Set();
async function maakPaden(punt, ruim = false) {
  const straal = ruim ? 3500 : Math.min(3000, Math.max(1500, Number(staat.km.split('-')[1]) * 350)), gebied = rondom(punt, straal), sleutel = T.tegelsVoor(gebied).join(' ');
  if (!padVakken.has(sleutel)) {
    const rij = await Promise.all(T.tegelsVoor(gebied).map(async ([x, y]) => [x, y, await T.haalTegel(T.DIEPST, x, y)]));
    S.voegPadenToe(net, T.stratenUit(rij, gebied), T.natuurIn(rij));
    padVakken.add(sleutel);
    tekenNet();
    noteer('Netwerk van paden gemaakt');
  }
  const { knoop, meter } = S.dichtsteKnoop(net, punt, (k) => k.straat && !k.vast && k.buren.length > 2);
  const [min, max] = staat.km.split('-').map((k) => k * 1000);
  if (knoop >= 0 && meter < 1500 && (staat.soort === 'ab' || S.rondjes(net, knoop, min, max).length)) return knoop;
  return ruim ? null : maakPaden(punt, true); // weinig paden: verder kijken
}

/** De haltes van tram en trein rond je start, met het knooppunt waar je er begint. */
function werkHaltes() {
  const m = kaart.getCenter(), punt = staat.van === null ? [m.lng, m.lat] : net.knopen[staat.van].punt, gezien = new Set();
  haltes = [];
  for (const h of net.haltes.map((k) => ({ ...k, ver: S.afstand(k.punt, punt) })).filter((k) => k.ver < 15000).sort((a, b) => a.ver - b.ver)) {
    const { knoop, meter } = S.dichtsteKnoop(net, h.punt);
    if (knoop < 0 || meter > 800 || gezien.has(knoop)) continue;
    gezien.add(knoop);
    haltes.push({ ...h, knoop, meter });
    if (haltes.length === 15) break;
  }
}

const knoopNaam = (i) => (net.knopen[i].nr ? `knooppunt ${net.knopen[i].nr}` : 'een splitsing');
/** Een knoop zoals je erover praat: de halte, of het nummer met het dorp erbij. */
const startNaam = (i) => { const h = haltes.find((k) => k.knoop === i), p = plaatsBij(net.knopen[i].punt); return h?.naam || (net.knopen[i].nr ? `${knoopNaam(i)}${p ? ` in ${p}` : ''}` : p || knoopNaam(i)); };
const getal = (t) => Number(t).toLocaleString('nl-BE');

function tekenKnopen() {
  lagen.knopen.clearLayers();
  const w = beleef ? null : lijst[gekozen], opRoute = new Set(w?.knopen), eind = new Set([aanloop && staat.soort === 'rondje' ? w?.knopen[0] : staat.van, staat.soort === 'ab' ? staat.naar : null]);
  const klein = kaart.getZoom() < 14;
  // Kies je nog een aankomst, dan staan de knooppunten binnen je afstand er groot en met nummer op.
  const bereik = kiesbaar(), bezet = [];
  const past = (i) => {
    if (!bereik?.has(i)) return false;
    const p = kaart.project([net.knopen[i].punt[1], net.knopen[i].punt[0]]);
    if (bezet.some((q) => q.distanceTo(p) < 26)) return false;
    bezet.push(p); return true;
  };
  const zoom = kaart.getZoom(), beeld = kaart.getBounds().pad(0.3);
  if (zoom < 11 && !w) return;
  net.knopen.forEach((k, i) => {
    if (!k.buren.length || !beeld.contains([k.punt[1], k.punt[0]])) return;
    const groot = eind.has(i);
    if (!groot && !opRoute.has(i) && (zoom < 12 || (!k.nr && zoom < 15))) return;
    if (!k.nr && !groot && !k.straat && k.buren.length < 3) return;
    if (k.straat && !groot) return;
    const cls = ['knoop', opRoute.has(i) && 'op-route', groot && 'eind', !groot && (!k.nr || (bereik ? !past(i) : klein && !opRoute.has(i))) && 'klein'].filter(Boolean).join(' ');
    const tekst = groot && staat.soort === 'ab' ? (i === staat.van ? 'A' : 'B') : k.nr || '';
    const vast = !k.nr; // zonder bordje op het terrein, dus niet te kiezen
    const m = L.marker([k.punt[1], k.punt[0]], {
      icon: L.divIcon({ className: cls, iconSize: [34, 34], html: el('i', { textContent: tekst }) }),
      title: vast ? '' : `Kies ${knoopNaam(i)}`, alt: knoopNaam(i), interactive: !vast, keyboard: false, zIndexOffset: groot ? 900 : opRoute.has(i) ? 500 : 0,
    }).addTo(lagen.knopen);
    if (!vast) m.on('click', () => kiesKnoop(i));
  });
}

/** De genummerde knooppunten op een afstand die je koos, zolang je bij A naar B nog geen aankomst hebt. */
function kiesbaar() {
  if (staat.soort !== 'ab' || staat.van === null || staat.naar !== null || beleef) return null;
  const [min, max] = staat.km.split('-').map((k) => k * 1000), { d } = S.afstandenTot(net, staat.van, undefined, max);
  return new Set(net.knopen.flatMap((k, i) => (k.nr && d[i] <= max && d[i] >= min / 2 ? [i] : [])));
}

const keuzeVan = (w) => ({ code: S.naarCode(net, w.via ? w.basis : w), via: w.via && viaUit(w.via) });
const EIGENPLEK = 'schatpad-plek'; // EIGENPLEK staat in sessionStorage: weg zodra je de app sluit
function tekenRoute(inBeeld) {
  if (onderweg) inBeeld = false; // de kaart volgt jou
  vergeetWijzer();
  const w = beleef ? null : lijst[gekozen];
  const lijn = (beleef ? beleef.lijn : w ? S.lijnVan(net, w) : []).map(([x, y]) => [y, x]);
  lagen.rand.setLatLngs(lijn);
  lagen.route.setLatLngs(lijn);
  if (w) schrijf(KEUZE, keuzeVan(w));
  const doel = w ? w.knopen[0] : staat.soort === 'ab' && !beleef ? staat.van : null;
  const erheen = aanloop && doel !== null ? aanloop.wegen.lijn(doel).map(([x, y]) => [y, x]) : [];
  lagen.aanlooprand.setLatLngs(erheen);
  lagen.aanloop.setLatLngs(erheen);
  lagen.haltes.clearLayers();
  beleef?.haltes.forEach(([naam, x, y], i) => {
    L.marker([y, x], { icon: L.divIcon({ className: 'knoop op-route halte', iconSize: [34, 34], html: el('i', { textContent: i + 1 }) }), title: naam, alt: `Halte ${i + 1}: ${naam}`, keyboard: false, zIndexOffset: 800 })
      .bindPopup(el('div', {}, el('strong', { textContent: `Halte ${i + 1}` }), el('br'), naam)).addTo(lagen.haltes);
  });
  tekenSchatten();
  tekenKnopen();
  tekenPlekken();
  toonHierKnop();
  if (inBeeld && !lijn.length && staat.soort === 'ab' && staat.van !== null && !beleef) { // ruim genoeg om een aankomst aan te tikken
    const om = [staat.van, ...kiesbaar()].map((i) => [...net.knopen[i].punt].reverse());
    kaart.fitBounds(L.latLngBounds(om).pad(0.05), { animate: false, maxZoom: 15 });
  }
  if (inBeeld && lijn.length) kaart.fitBounds(beleef ? L.latLngBounds(lijn) : L.latLngBounds([...lijn, ...erheen, ...(aanloop ? [] : [[...net.knopen[staat.van].punt].reverse()])]), { paddingTopLeft: [30, 80], paddingBottomRight: [30, 30], maxZoom: 16, animate: false });
  else if (inBeeld && staat.van !== null) { const [x, y] = net.knopen[staat.van].punt; if (!kaart.getBounds().contains([y, x])) kaart.setView([y, x], Math.max(13, kaart.getZoom()), { animate: false }); }
}

let vanDichtbij = null;
/** Je caches op de kaart. Van ver af volstaat een stip; zijn het er veel, dan tekenen we alleen wat in beeld is. */
function tekenSchatten() {
  lagen.schatten.clearLayers();
  const w = beleef ? null : lijst[gekozen], beeld = kaart.getBounds().pad(0.3), dichtbij = vanDichtbij = kaart.getZoom() >= 11;
  const langs = new Set(beleef ? staat.caches.flatMap((c, i) => (S.cachesLangs(beleef.lijn, [c], staat.marge).length ? [i] : [])) : w && [...w.caches, ...w.extra]);
  staat.caches.forEach((c, i) => {
    if (staat.caches.length > 400 && !beeld.contains([c.punt[1], c.punt[0]])) return;
    if (!dichtbij && !langs.has(i)) { L.circleMarker([c.punt[1], c.punt[0]], { radius: 3, stroke: false, fillColor: kleur('cache'), fillOpacity: 0.7, interactive: false }).addTo(lagen.schatten); return; }
    const klasse = c.soort === 'uitzicht' ? 'uitzicht' : `schat ${staat.log[c.code] ? 'gevonden' : S.isDoosje(c) ? '' : 'opdracht'} ${langs.has(i) ? '' : 'ver'}`;
    const teken = c.soort === 'uitzicht' ? kijker() : el('i', {}, el('b', { textContent: staat.log[c.code] ? '✓' : S.isDoosje(c) ? '' : '?' }));
    L.marker([c.punt[1], c.punt[0]], { icon: L.divIcon({ className: klasse, iconSize: [36, 36], html: teken }), title: c.naam, alt: `${SOORT[c.soort] || SOORT.doosje}: ${c.naam}`, zIndexOffset: 700 })
      .on('click', () => toonCache(c)).addTo(lagen.schatten);
  });
}

/** Toevoegingen met plaatsen in plaats van nummers, om te bewaren; en terug. */
const viaUit = (via) => via.map((v) => (v.knoop === undefined ? v : { bij: net.knopen[v.knoop].punt, op: v.op }));
// Over gewone paden liggen de knopen na het openen anders, dus krijgt elke cache daar opnieuw de beste plek.
const viaIn = (via, code = '') => (via || []).map((v) => (S.padSleutel(code) ? { ...v, op: undefined } : v)).flatMap((v) => { if (!v.bij) return v.knoop === undefined ? [v] : []; const { knoop, meter } = S.dichtsteKnoop(net, v.bij); return meter < 25 ? [{ knoop, op: v.op }] : []; });

// ---------- Keuzes ----------

function vulPunten() {
  for (const id of ['van', 'naar']) {
    const s = $(id), i = staat[id], halte = haltes.find((h) => h.knoop === i);
    s.replaceChildren();
    if (aanloop && id === 'van' && staat.soort === 'rondje') { s.append(new Option('Waar ik nu ben', i)); s.append(el('optgroup', { label: 'Bij een halte in de buurt' }, ...haltes.filter((h) => h.knoop !== i).map((h) => new Option(`${h.naam} (${knoopNaam(h.knoop)})`, h.knoop)))); s.value = String(i); continue; }
    if (i !== null && !halte) s.append(new Option(`Gekozen op de kaart: ${knoopNaam(i)}`, i));
    if (i === null) s.append(new Option('Kies een punt', ''));
    s.append(el('optgroup', { label: 'Bij een halte in de buurt' }, ...haltes.map((h) => new Option(`${h.naam} (${knoopNaam(h.knoop)})`, h.knoop))));
    s.value = i === null ? '' : String(i);
  }
  const ab = staat.soort === 'ab';
  $('naar-rij').hidden = !ab;
  $('van-label').textContent = ab ? 'Vertrek bij' : 'Start bij';
  const halte = haltes.find((h) => h.knoop === staat.van), kiesAankomst = ab && staat.naar === null;
  $('haltetip').textContent = halte?.meter > 150 && !aanloop ? `Van de halte tot ${knoopNaam(halte.knoop)} is het ongeveer ${ver(halte.meter)} in vogelvlucht.` : '';
  $('tip').textContent = [
    aanloop && !kiesAankomst && 'De blauwe stippellijn is de weg vanaf waar je was toen je tikte.',
    aanloop && kiesAankomst && `Het is ${ver(aanloop.wegen.meter[staat.van])} te voet tot ${knoopNaam(staat.van)}.`,
    kiesAankomst && staat.van !== null && 'Tik op de kaart op het knooppunt waar je wilt aankomen.',
    aanloop?.vaag && `Je locatie is maar op ongeveer ${ver(aanloop.vaag)} juist, dus die weg kan afwijken. Schatpad past ze aan zodra je locatie beter is.`,
  ].filter(Boolean).join(' ');
  const [a, b] = staat.km.split('-');
  toonKeuze();
  for (const r of document.querySelectorAll('[name=km]')) r.checked = r.value === staat.km;
  $('kmvan').value = a; $('kmtot').value = b;
  document.querySelector('.vrij').classList.toggle('aan', !document.querySelector('[name=km]:checked'));
  $('volgorde').hidden = !staat.caches.length || !lijst.length;
  $('hier').setAttribute('aria-pressed', !!aanloop);
}

/** Je keuze in één zin, boven de ingeklapte keuzes. */
function toonKeuze() {
  const ab = staat.soort === 'ab', [a, b] = staat.km.split('-'), start = aanloop ? 'waar je nu bent' : staat.van === null ? '' : startNaam(staat.van);
  if (staat.van === null) { $('keuzetekst').textContent = `${ab ? 'Van A naar B' : 'Rondje'}, ${getal(a)} tot ${getal(b)} km`; return; }
  $('keuzetekst').textContent = `${ab ? `Van ${start} naar ${staat.naar === null ? '?' : startNaam(staat.naar)}` : `Rondje vanaf ${start}`}, ${getal(a)} tot ${getal(b)} km`;
}

const hoofd = (t) => t[0].toUpperCase() + t.slice(1);
const huidige = () => (beleef ? null : lijst[gekozen] || null);
const eigenVan = (v, k) => (k.code !== undefined ? v.code === k.code : v.knoop === k.knoop);

// ---------- Afstand en tijd op de lijn ----------

const bodem = (t) => (t.onverhard === null ? '' : t.onverhard >= 67 ? 'onverhard' : t.onverhard >= 33 ? 'half verhard' : 'verhard');
let wijzer = null; // het punt op je wandeling dat je aanwijst

/** Wat er te zeggen is over een punt op je wandeling. */
function leesPunt(w, route, langs) {
  const n = Math.min(Math.max(1, route.knopen.findIndex((k) => k.langs >= langs)) - 1, w.trajecten.length - 1);
  const rest = route.lengte - langs, p = S.profiel(net, w), waar = p && langs * p.lijn.at(-1)[0] / route.lengte, hoog = p && `${Math.round(S.hoogteOp(p.lijn, waar))} m hoog`;
  const tot = p ? S.klimmen(p.lijn.filter(([l]) => l <= waar), p.drempel).stijgt : 0, heel = minuten(zwaarte(route.lengte, p?.stijgt));
  return langs < 20 ? ['Het begin', samen([`Hele wandeling: ${km(route.lengte)} km, ${heel}`, hoog])]
    : rest < 20 ? ['Het einde', samen([`Na ${km(route.lengte)} km, ${heel}`, hoog])]
      : [`Na ${ver(langs)}, ${minuten(zwaarte(langs, tot))}`, samen([`Nog ${ver(rest)}, ${minuten(zwaarte(rest, p ? Math.max(0, p.stijgt - tot) : 0))}`, bodem(net.trajecten[w.trajecten[n]]), hoog])];
}
function wijs(punt) {
  const p = [punt[1], punt[0]];
  wijzer = wijzer ? wijzer.setLatLng(p) : L.circleMarker(p, { pane: 'ik', radius: 8, weight: 3, interactive: false });
  wijzer.setStyle({ color: kleur('papier'), fillColor: kleur('inkt'), fillOpacity: 1 }).addTo(kaart);
}
function vergeetWijzer() { wijzer?.remove(); kaart.closePopup(); }

/** Een kort bericht bij een punt op de kaart. */
const wolk = (plek, kop, tekst, ...meer) => L.popup({ closeButton: false, autoPanPaddingTopLeft: [12, 126], autoPanPaddingBottomRight: [72, 12], offset: [0, -4], className: 'wolk' })
  .setLatLng([plek[1], plek[0]]).setContent(el('div', {}, el('b', { textContent: kop }), el('span', { textContent: tekst }), ...meer)).openOn(kaart);

/** Een tik op je wandeling, of op een ander stuk van het netwerk, toont afstand en tijd. */
function tikLijn({ lng, lat }) {
  vergeetWijzer();
  if (onderweg || beleef) return;
  const w = huidige(), punt = [lng, lat], bereik = 18 * 40075017 * Math.cos(lat * Math.PI / 180) / 2 ** (kaart.getZoom() + 8);
  if (w) {
    const route = S.maakRoute(net, w), { meter, langs } = S.totLijn(punt, route.lijn);
    if (meter <= bereik) {
      const plek = S.puntOp(route.lijn, langs), schuif = $('schuif');
      wijs(plek);
      wolk(plek, ...leesPunt(w, route, langs));
      if (schuif) { schuif.value = Math.round(langs); $('schuiftekst').textContent = leesPunt(w, route, langs).join('. '); }
      return;
    }
  }
  const beste = S.dichtsteTraject(net, punt, bereik);
  if (!beste) return;
  const t = net.trajecten[beste.traject], namen = [t.a, t.b].map((i) => net.knopen[i].nr), routes = (t.routes || []).map((n) => net.routes[n].naam).filter(Boolean);
  const einde = beste.langs < t.lengte / 2 ? t.a : t.b;
  const knoppen = (staat.soort === 'ab' ? [['Vertrek hier', 'van'], ['Kom hier aan', 'naar']] : [['Start hier', 'van']]).filter(([, welk]) => welk === 'van' || (staat.van !== null && staat.van !== einde)).map(([textContent, welk]) => {
    const knop = el('button', { type: 'button', textContent });
    knop.addEventListener('click', () => { kaart.closePopup(); zetPunt(welk, einde); });
    return knop;
  });
  wolk(S.puntOp(t.lijn, beste.langs), routes[0] || (namen.every(Boolean) ? `Tussen ${namen[0]} en ${namen[1]}` : t.straat ? 'Pad of straat' : 'Stuk van het netwerk'), samen([`${ver(t.lengte)}, ${minuten(t.lengte)}`, bodem(t)]), ...knoppen);
}

/** Hoeveel je stijgt, afgerond op 5 m: preciezer is het terreinmodel langs een pad niet. */
const klim = (m) => (m < 5 ? 'bijna vlak' : `${Math.round(m / 5) * 5} m stijgen`);
/** De hoogtelijn boven de strook. Een vlakke wandeling oogt ook vlak: 20 m verschil of meer vult de hele tekening. */
function hoogtelijn(w) {
  const p = S.profiel(net, w);
  if (!p) return [];
  const eind = p.lijn.at(-1)[0], span = p.hoogst - p.laagst || 1, rond = w.knopen[0] === w.knopen.at(-1);
  const x = (l) => (1000 * l / eind).toFixed(1), y = (h) => (30 - 30 * (h - p.laagst) / span).toFixed(1);
  const naam = 'http://www.w3.org/2000/svg', tekening = document.createElementNS(naam, 'svg'), vlak = document.createElementNS(naam, 'path');
  for (const [k, v] of Object.entries({ class: 'hoogte', viewBox: '0 0 1000 40', preserveAspectRatio: 'none', 'aria-hidden': 'true' })) tekening.setAttribute(k, v);
  tekening.style.height = `${10 + 30 * Math.min(1, span / 20)}px`;
  vlak.setAttribute('d', `M0 40${p.lijn.map(([l, h]) => `L${x(l)} ${y(h)}`).join('')}L1000 40Z`);
  tekening.append(vlak);
  const daal = !rond && p.daalt >= 5 && `${Math.round(p.daalt / 5) * 5} m dalen`;
  return [el('p', { className: 'klim', textContent: hoofd(samen([daal, `hoogste punt ${Math.round(p.hoogst)} m`, `laagste ${Math.round(p.laagst)} m`])) }), tekening];
}

/** Het verloop van je wandeling in één strook, met een schuif die het punt op de kaart aanwijst. */
function verloop(w) {
  const route = S.maakRoute(net, w), lengte = Math.round(route.lengte);
  const strook = el('div', { className: 'strook', ariaHidden: 'true' }, ...w.trajecten.reduce((rij, t, i) => { // stukken na elkaar met dezelfde ondergrond worden één stuk
    const soort = bodem(net.trajecten[t]).replace(' ', '-') || 'onbekend', meter = route.knopen[i + 1].langs - route.knopen[i].langs;
    if (rij.at(-1)?.soort === soort) rij.at(-1).meter += meter; else rij.push({ soort, meter });
    return rij;
  }, []).map(({ soort, meter }) => { const deel = el('i', { className: soort }); deel.style.flexGrow = meter; return deel; }));
  for (const { langs } of S.cachesLangs(route.lijn, w.caches.map((i) => staat.caches[i]), Infinity)) {
    const ruit = el('b');
    ruit.style.left = `${100 * langs / route.lengte}%`;
    strook.append(ruit);
  }
  const tekst = el('output', { id: 'schuiftekst', textContent: `Schuif, of tik op de lijn, voor afstand${S.profiel(net, w) ? ', tijd en hoogte' : ' en tijd'}.` });
  const schuif = el('input', { type: 'range', id: 'schuif', min: 0, max: lengte, step: 10, value: 0, ariaLabel: 'Punt op de wandeling' });
  schuif.addEventListener('input', () => {
    const langs = Number(schuif.value), regels = leesPunt(w, route, langs);
    kaart.closePopup();
    const plek = S.puntOp(route.lijn, langs);
    wijs(plek);
    kaart.panInside([plek[1], plek[0]], { paddingTopLeft: [50, 100], paddingBottomRight: [50, 50], animate: false });
    tekst.textContent = regels.join('. ');
    schuif.setAttribute('aria-valuetext', tekst.textContent);
  });
  return el('div', { className: 'verloop' }, ...hoogtelijn(w), el('div', { className: 'baan' }, strook, schuif), tekst);
}

// ---------- Tram bij de aankomst ----------

/** De haltes het dichtst bij de aankomst, in vogelvlucht. */
function haltesBij(knoop) {
  const { punt } = net.knopen[knoop];
  return net.haltes.map((h) => ({ ...h, meter: S.afstand(h.punt, punt), vlucht: true })).filter((h) => h.meter < 3000).sort((a, b) => a.meter - b.meter).slice(0, 3);
}
function tramTerug(w) {
  const eind = w.knopen.at(-1), rij = haltesBij(eind), regel = el('p', { className: 'tram' });
  const zet = (h) => regel.replaceChildren(h.soort === 'trein' ? 'Trein terug: ' : 'Tram terug: ', el('b', { textContent: h.naam }), `, ${ver(h.meter)}${h.vlucht ? ' in vogelvlucht' : ''}`);
  if (!rij.length) return null;
  zet(rij[0]);
  haalStraten(rij.map((h) => h.punt), w).then(() => new Promise((r) => { setTimeout(r, 50); })).then(() => {
    const [h] = rij.map((k) => ({ ...k, meter: S.wegenVanaf(straten, net, k.punt).afstand(eind), vlucht: false })).filter((k) => k.meter < 4000).sort((a, b) => a.meter - b.meter);
    if (h && regel.isConnected) zet(h);
  }).catch(() => {});
  return regel;
}

// ---------- Plekken langs de wandeling ----------

const PLEK = {
  uitzicht: ['Uitzichtpunt', 'uitzichtpunt', 'uitzichtpunten'],
  toilet: ['Toilet', 'toilet', 'toiletten', 'M7 4a2 2 0 1 0 .01 0M5 9h4v6H8v5H6v-5H5zM17 4a2 2 0 1 0 .01 0M17 9l-3 7h2v4h2v-4h2zM12 4v16'],
  bank: ['Bank', 'bank', 'banken', 'M4 8h16M4 12h16M3 16h18M6 16v4M18 16v4'],
};
const langsWandeling = (w) => S.plekkenLangs(net, S.lijnVan(net, w));

/** Tekent wat er langs je wandeling ligt. Wat van dezelfde soort dicht bijeen ligt, wordt één teken; naast een knooppunt schuift het opzij. */
function tekenPlekken() {
  lagen.plekken.clearLayers();
  if ($('plekrest')) $('plekrest').textContent = '';
  const w = huidige();
  if (!staat.plekken || !w) return;
  const op = ([x, y]) => kaart.project([y, x]), groepen = [];
  for (const p of langsWandeling(w)) {
    const q = op(p.punt), g = groepen.find((k) => k.soort === p.soort && k.q.distanceTo(q) < 30);
    if (g) g.rij.push(p); else groepen.push({ soort: p.soort, q, rij: [p] });
  }
  const rang = Object.keys(PLEK), bezet = [...w.knopen.filter((i) => net.knopen[i].nr).map((i) => net.knopen[i].punt), net.knopen[staat.van].punt].map(op);
  const opzij = [[0, 0], ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos(k * Math.PI / 4) * 30, Math.sin(k * Math.PI / 4) * 30])];
  let weg = 0;
  for (const { soort, q, rij } of groepen.sort((a, b) => rang.indexOf(a.soort) - rang.indexOf(b.soort))) {
    const plaats = opzij.map(([x, y]) => q.add([x, y])).find((k) => bezet.every((b) => b.distanceTo(k) >= 29));
    if (!plaats) { weg++; continue; }
    bezet.push(plaats);
    if (plaats.distanceTo(q) > 8) L.polyline([kaart.unproject(q), kaart.unproject(plaats)], { pane: 'routes', weight: 2, color: kleur('inkt'), interactive: false }).addTo(lagen.plekken); // naar de echte plek
    const [een, , meer, pad] = PLEK[soort], [p] = rij, veel = rij.length > 1, naam = veel ? `${rij.length} ${meer}` : een;
    const teken = pad ? el('i') : kijker();
    if (pad) teken.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${pad}"/></svg>`;
    L.marker(kaart.unproject(plaats), { icon: L.divIcon({ className: pad ? 'plek' : 'uitzicht plek', iconSize: [30, 30], html: teken }), title: naam, alt: naam, keyboard: false, zIndexOffset: -500 })
      .on('click', () => {
        vergeetWijzer();
        const eigen = !veel && p.naam;
        wolk(p.punt, eigen || naam, samen([eigen && naam, !veel && p.extra, soort === 'toilet' && 'kan gesloten zijn', `${veel ? 'vanaf' : 'na'} ${ver(p.langs)}`, !veel && `${Math.max(5, Math.round(p.meter / 5) * 5)} m van het pad`]));
      }).addTo(lagen.plekken);
  }
  if ($('plekrest') && weg) $('plekrest').textContent = '. Zoom in voor alles';
}
function telPlekken(w) {
  const rij = langsWandeling(w);
  return samen(Object.entries(PLEK).map(([soort, [, een, meer]]) => tel(rij.filter((p) => p.soort === soort).length, een, meer)));
}
function plekKnop(wat) {
  if (!wat) return null;
  const vink = el('input', { type: 'checkbox', checked: !!staat.plekken });
  vink.addEventListener('change', () => { staat.plekken = vink.checked; bewaar(); tekenPlekken(); });
  return el('label', { className: 'plekkeuze' }, vink, el('span', {}, 'Toon plekken op de kaart', el('small', {}, wat, el('span', { id: 'plekrest' }))));
}

/** Wat je met een knooppunt kunt doen. Een tik op de kaart verandert dus nooit meteen iets. */
function kiesKnoop(i) {
  const w = huidige(), rij = el('div', { className: 'menu' });
  const optie = (tekst, uitleg, doe) => {
    const knop = el('button', { type: 'button' }, tekst, ...(uitleg ? [el('small', { textContent: uitleg })] : []));
    knop.addEventListener('click', () => { $('cachevenster').close(); doe(); });
    rij.append(knop);
  };
  if (onderweg) { /* onderweg kies je geen nieuwe start */ } else if (staat.soort === 'ab') {
    if (i !== staat.van) optie('Vertrek hier', '', () => zetPunt('van', i));
    if (i !== staat.naar && i !== staat.van) optie('Kom hier aan', '', () => zetPunt('naar', i));
  } else if (i !== staat.van || aanloop) optie('Start hier', 'Zoekt nieuwe rondjes bij dit knooppunt', () => zetPunt('van', i));
  if (w) {
    const zelf = w.via?.some((v) => v.knoop === i);
    if (zelf) optie('Haal uit je wandeling', '', () => haalWeg({ knoop: i }));
    else if (w.knopen.includes(i)) rij.append(el('p', { className: 'zacht', textContent: 'Je wandeling loopt hier al langs.' }));
    else {
      const met = metExtra(w, { knoop: i });
      if (met) optie('Voeg toe aan je wandeling', `${verschil(met.lengte - w.lengte)}, samen ${km(met.lengte)} km`, () => voegToe({ knoop: i }));
    }
  }
  $('cachenaam').textContent = hoofd(knoopNaam(i));
  $('cacheinhoud').replaceChildren(rij);
  $('cachevenster').showModal();
}

/** Kiest een vertrek of aankomst, met een weg terug. */
function zetPunt(welk, i, open = null) {
  const oud = { van: staat.van, naar: staat.naar, aanloop, w: huidige() };
  if (welk === 'van') { zetPlek(null); if (staat.naar === i) staat.naar = null; }
  staat[welk] = i;
  if (open) delete staat.terugNaar;
  zoek({ vorige: open });
  toost(`${hoofd(startNaam(i))} gekozen.`, 8000, () => {
    staat.van = oud.van; staat.naar = oud.naar; zetPlek(oud.aanloop);
    zoek({ vorige: oud.w });
  });
}

const teDoen = (c) => S.isDoosje(c) && !staat.log[c.code];

/** De drie startplaatsen met het beste rondje voor caches; null maakt de lijst leeg. */
let besteZoek = 0;
function toonBesten(rij) {
  besteZoek++;
  $('meeste').setAttribute('aria-expanded', !!rij);
  $('besten').replaceChildren(...(!rij ? [] : !rij.length ? [el('p', { className: 'tip', textContent: 'Binnen 10 km van je start ligt geen cache langs een rondje van deze afstand. Kies een langere afstand.' })]
    : rij.map(({ start, w }) => {
      const knop = el('button', { type: 'button' }, el('strong', { textContent: start.naam }), el('small', { textContent: `${tel(w.caches.length, 'cache', 'caches')}, ${km(w.lengte)} km, ${w.natuur}% natuur${S.vooralHeenWeer(net, w) ? ', loopt vooral heen en weer' : ''}` }));
      knop.addEventListener('click', () => {
        zetPunt('van', start.knoop, w);
        noteer('Start gekozen bij de meeste caches');
        $('lijstkop').scrollIntoView({ block: 'start' });
      });
      return knop;
    })));
}
async function zoekBesten() {
  if ($('besten').childElementCount) { toonBesten(null); return; }
  const [min, max] = staat.km.split('-').map((k) => k * 1000);
  const nr = ++besteZoek;
  $('besten').replaceChildren(el('p', { className: 'tip', textContent: 'Even zoeken in de buurt…' }));
  const midden = net.knopen[staat.van].punt;
  try { await laad(rondom(midden, 10000)); } catch { /* dan met wat er al is */ }
  // Haltes eerst, en verder de knooppunten met de meeste caches binnen een kwartier stappen.
  const doel = staat.caches.filter((c) => teDoen(c) && S.afstand(c.punt, midden) < 11000);
  const rang = net.knopen.flatMap((k, i) => (k.buren.length > 1 && !k.straat && S.afstand(k.punt, midden) < 10000 ? [{ knoop: i, n: doel.filter((c) => S.afstand(c.punt, k.punt) < 1000).length }] : [])).filter((k) => k.n).sort((a, b) => b.n - a.n);
  const starts = haltes.filter((h) => doel.some((c) => S.afstand(c.punt, h.punt) < 1500)).slice(0, 10);
  for (const k of rang) { if (starts.length >= 18) break; if (starts.every((q) => S.afstand(net.knopen[q.knoop].punt, net.knopen[k.knoop].punt) > 1200)) starts.push({ knoop: k.knoop, naam: hoofd(startNaam(k.knoop)) }); }
  // tussen twee starts krijgt het scherm even tijd; kies je intussen iets anders, dan stopt het zoeken
  const rij = await S.besteStarts(net, starts, staat.caches, { min, max, marge: staat.marge, telt: teDoen, verder: () => new Promise((r) => { setTimeout(() => r(nr === besteZoek), 0); }) });
  if (rij && nr === besteZoek) toonBesten(rij);
}

// ---------- Je wandeling uitbreiden ----------

const verschil = (m) => (m < 0 ? `${ver(-m)} korter` : `${ver(m)} extra`);

function verlies() { // liever geen stuk vervangen waar al een cache ligt
  const per = S.perStuk(net, staat.caches, staat.marge);
  return (t) => 500 * (per[t]?.length || 0);
}
const metExtra = (w, wat) => S.metVia(net, straten, w.basis || w, [...(w.via || []), wat], verlies());

/** Straten en paden rond een wandeling en de punten die je nodig hebt, uit de kaart zelf. */
async function haalStraten(punten = [], w = huidige()) {
  let gebied = omhels([...punten, ...(w ? S.lijnVan(net, w) : [])], 400);
  if (T.tegelsVoor(gebied).length > 80 && punten.length) gebied = omhels(punten, 1500);
  const g = straten?.gebied;
  if (g && gebied[0] >= g[0] && gebied[1] >= g[1] && gebied[2] <= g[2] && gebied[3] <= g[3]) return;
  const rij = await Promise.all(T.tegelsVoor(gebied).map(async ([x, y]) => [x, y, await T.haalTegel(T.DIEPST, x, y)]));
  straten = T.stratenUit(rij, gebied);
}
/** De straten van je eigen plek tot voorbij de knoop waar je begint. */
const stratenRond = (punt, knoop) => { const [w, z, o, n] = rondom(punt, 1500); return haalStraten([[w, z], [o, n], ...(knoop === null ? [] : [net.knopen[knoop].punt])], null); };
const viaPunten = (via = []) => via.flatMap((v) => (v.punt ? [v.punt] : []));

/** Zet een aangepaste wandeling op de plaats van de gekozen. */
function zetWandeling(w) {
  const oud = lijst[gekozen];
  if (aanloop) w = S.metAanloop(aanloop.wegen, w);
  const [nieuw] = S.rangschik(net, [w], staat.caches, staat.marge, (c) => S.isDoosje(c) && !staat.log[c.code]);
  lijst[gekozen] = { ...nieuw, naarStart: aanloop ? 0 : oud.naarStart };
  if (onderweg) zetRoute();
  toonLijst();
  tekenRoute(true);
}

/** Eén regel met de caches die nog binnen je gekozen afstand passen, en een knop om ze allemaal mee te nemen. */
const voorstellen = new WeakMap();
function meerKnop(w) {
  const vak = el('div', { className: 'rij meercaches', hidden: true }), max = staat.km.split('-')[1] * 1000;
  if (!staat.caches.length || w.lengte >= max) return vak;
  const toon = (m) => {
    if (!m) return;
    const n = m.winst, knop = el('button', { type: 'button', textContent: n === 1 ? 'Neem mee' : 'Neem ze mee' });
    knop.addEventListener('click', () => {
      const nieuw = S.metVia(net, straten, w.basis || w, m.via, verlies());
      if (!nieuw || huidige() !== w) return;
      zetWandeling(nieuw);
      noteer(`Meer caches meegenomen: ${n}, ${nieuw.lengte - w.lengte} m verschil`);
      toost(`${tel(n, 'cache', 'caches')} erbij: ${verschil(nieuw.lengte - w.lengte)}, samen ${km(nieuw.lengte)} km.`, 10000, () => { if (huidige()?.sleutel === nieuw.sleutel) zetWandeling(w); });
    });
    vak.append(el('span', { textContent: `Nog ${tel(n, 'cache', 'caches')} vlakbij, ${n === 1 ? '' : 'samen '}${verschil(m.extra)}` }), knop);
    vak.hidden = false;
  };
  if (voorstellen.has(w)) toon(voorstellen.get(w));
  else haalStraten(viaPunten(w.via), w).then(() => new Promise((r) => { setTimeout(r, 50); })).then(() => { // eerst de wandeling tonen, dan het rekenwerk
    if (!vak.isConnected) return;
    voorstellen.set(w, S.meerCaches(net, straten, w, staat.caches, { max, marge: staat.marge, mag: (c) => S.isDoosje(c) && !staat.log[c.code] }));
    toon(voorstellen.get(w));
  }).catch(() => {});
  return vak;
}

async function voegToe(wat) {
  const oud = huidige(), naam = wat.code !== undefined ? staat.caches.find((c) => c.code === wat.code).naam : hoofd(knoopNaam(wat.knoop));
  if (!oud) return;
  if (wat.code !== undefined) {
    try { await haalStraten([wat.punt, ...viaPunten(oud.via)]); } catch { toost('De paden konden niet geladen worden. Kijk of je internet hebt en probeer opnieuw.', 8000); return; }
    if (huidige() !== oud) return;
  }
  const nieuw = metExtra(oud, wat);
  if (!nieuw) { toost(`Schatpad kent geen pad tot bij ${naam}.`, 8000); noteer('Toevoegen lukt niet: geen pad'); return; }
  zetWandeling(nieuw);
  noteer(`${wat.code !== undefined ? 'Cache' : 'Knooppunt'} toegevoegd aan de wandeling, ${nieuw.lengte - oud.lengte} m verschil`);
  toost(`${naam} zit in je wandeling: ${verschil(nieuw.lengte - oud.lengte)}, samen ${km(nieuw.lengte)} km.`, 10000, () => { if (huidige()?.sleutel === nieuw.sleutel) zetWandeling(oud); });
}

function haalWeg(wat) {
  const oud = huidige(), i = oud.via.findIndex((v) => eigenVan(v, wat));
  // Wat later kwam, krijgt opnieuw de beste plek.
  const via = oud.via.filter((_, k) => k !== i).map((v, k) => (k < i ? v : { ...v, op: undefined }));
  const nieuw = S.metVia(net, straten, oud.basis, via, verlies());
  if (!nieuw) return;
  zetWandeling(nieuw);
  toost(`Je wandeling is nu ${km(nieuw.lengte)} km.`, 8000, () => { if (huidige()?.sleutel === nieuw.sleutel) zetWandeling(oud); });
}

/** De knop in het venster van een cache, of een zin als de cache al langs je wandeling ligt. */
function routeKnop(c) {
  const w = huidige();
  if (!w || !staat.caches.includes(c) || (c.soort === 'mystery' && !c.opgelost)) return null;
  const zelf = w.via?.some((v) => v.code === c.code);
  if (!zelf && [...w.caches, ...w.extra].some((i) => staat.caches[i] === c)) return el('p', { className: 'zacht', textContent: 'Ligt langs je wandeling.' });
  const knop = el('button', { type: 'button', textContent: zelf ? 'Haal uit wandeling' : 'Voeg toe aan wandeling' });
  if (!zelf) haalStraten([c.punt, ...viaPunten(w.via)]).then(() => new Promise((r) => { setTimeout(r, 50); })).then(() => { // eerst het venster, dan het rekenwerk
    if (!knop.isConnected) return;
    const met = metExtra(w, { code: c.code, punt: c.punt });
    knop.textContent = met ? `Voeg toe aan wandeling (${verschil(met.lengte - w.lengte)})` : 'Geen pad tot bij deze cache';
    knop.disabled = !met;
  }).catch(() => {});
  knop.addEventListener('click', () => { $('cachevenster').close(); if (zelf) haalWeg({ code: c.code }); else voegToe({ code: c.code, punt: c.punt }); });
  return knop;
}

function zetPlek(nieuw) {
  aanloop = nieuw;
  try { nieuw ? sessionStorage.setItem(EIGENPLEK, JSON.stringify({ punt: nieuw.punt, vaag: nieuw.vaag, op: nieuw.op })) : sessionStorage.removeItem(EIGENPLEK); } catch { /* dan niet na herladen */ }
}

let zoekNr = 0, zonderNet = false;
/** Zoekt wandelingen. `vorige` is een wandeling die open moet blijven, ook als een andere nu beter scoort. */
function zoek({ inBeeld = true, vorige = null } = {}) {
  const [min, max] = staat.km.split('-').map((k) => k * 1000);
  buitenBereik = null;
  if (staat.van !== null && !net.knopen[staat.van].straat && nogTeLaden(rondom(net.knopen[staat.van].punt, bereikVan())) && !zonderNet) { // eerst de omgeving laden
    const nr = ++zoekNr;
    $('lijstkop').textContent = 'Wandelingen laden…';
    laad(rondom(net.knopen[staat.van].punt, bereikVan())).catch(() => { zonderNet = true; setTimeout(() => { zonderNet = false; }, 5000); noteer('Omgeving niet helemaal geladen'); })
      .then(() => { if (nr === zoekNr) zoek({ inBeeld, vorige }); });
    return;
  }
  zoekNr++;
  werkHaltes();
  if (!vorige) delete staat.terugNaar; // je koos iets anders
  let gevonden = [];
  // Is er vlakbij geen rondje, dan zoeken we verder weg.
  if (staat.soort === 'rondje' && staat.van !== null) for (const straal of [1000, 2500, VERST]) if (!gevonden.length) gevonden = S.rondjes(net, staat.van, min, max, straal);
  if (staat.soort === 'ab' && staat.van !== null && staat.naar !== null) ({ wandelingen: gevonden, buitenBereik } = S.vanNaar(net, staat.van, staat.naar, min, max));
  vorige &&= S.herstel(net, vorige);
  if (vorige) vorige.naarStart = staat.soort === 'ab' ? 0 : Math.round(S.afstand(net.knopen[staat.van].punt, net.knopen[vorige.knopen[0]].punt));
  if (vorige && net.knopen[vorige.knopen[0]].straat && !vorige.via) { const s = sleutelVan(S.naarCode(net, vorige)); gevonden = gevonden.filter((w) => !net.knopen[w.knopen[0]].straat || sleutelVan(S.naarCode(net, w)) !== s); }
  if (vorige && !gevonden.some((w) => w.sleutel === vorige.sleutel)) gevonden.push(vorige);
  if (aanloop) gevonden = gevonden.map((w) => S.metAanloop(aanloop.wegen, w)).filter((w) => w.aanloop < Infinity || w.sleutel === vorige?.sleutel);
  lijst = S.rangschik(net, gevonden, staat.caches, staat.marge, (c) => S.isDoosje(c) && !staat.log[c.code], staat.volgorde);
  if (aanloop && staat.soort === 'rondje') lijst.sort((p, q) => teVer(p, max) - teVer(q, max));
  if (vorige) lijst.sort((p, q) => (q.sleutel === vorige.sleutel) - (p.sleutel === vorige.sleutel));
  lijst = lijst.slice(0, MEEST);
  gekozen = lijst.length ? 0 : -1;
  if (inBeeld) beleef = null; // een nieuwe keuze; caches of afstand tot het pad wijzigen niet
  getoond = 6;
  const goed = bewaar();
  if (!goed) noteer('Bewaren in de browser mislukt');
  noteer(`Zoeken: ${staat.soort === 'ab' ? 'van A naar B' : 'rondje'}, ${staat.km} km, tot ${staat.marge} m van het pad, ${lijst.length} gevonden`);
  vulPunten();
  toonCaches(!goed && staat.caches.length ? TEWEINIG() : '');
  toonLijst();
  toonBelevingen();
  tekenRoute(inBeeld);
}

// ---------- Lijst ----------

/** Is een rondje met de weg erheen en terug veel langer dan je vroeg? */
const teVer = (w, max) => w.lengte + 2 * (w.aanloop || 0) > max + 500;
/** Weinig rondjes met bordjes, of allemaal te ver? Dan bieden we ook gewone paden aan. */
const magerAanbod = () => staat.soort === 'rondje' && staat.van !== null && !net.knopen[staat.van].straat && (lijst.length < 5 || lijst.every((w) => teVer(w, staat.km.split('-')[1] * 1000)));

const ver = (m) => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${km(m)} km`);
/** Klimmen kost tijd: 1 minuut per 10 m, zoveel als 67 m verder stappen. */
const zwaarte = (m, stijgt = 0) => m + stijgt * 6.7;
const minuten = (m) => (m > 3900 ? duur(m) : `${Math.max(1, Math.round(m / 4000 * 60))} min`);
const km = (m) => (m / 1000).toLocaleString('nl-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const duur = (m) => { const t = Math.round(m / 4000 * 12) * 5; return t < 60 ? `${t} min` : `${Math.floor(t / 60)} u ${String(t % 60).padStart(2, '0')}`; };

const MEEST = 300; // meer heeft in een lijst geen zin
function kop() {
  if (staat.van === null) return 'Waar wil je wandelen?';
  if (staat.soort === 'ab' && staat.naar === null) return 'Kies nog een aankomst';
  if (staat.soort === 'ab' && staat.van === staat.naar) return 'Vertrek en aankomst zijn gelijk. Kies een ander punt.';
  if (buitenBereik === 'geen') return 'Tussen deze punten loopt geen aaneengesloten netwerk';
  if (buitenBereik === 'langer') return `De kortste weg is ${km(lijst[0].lengte)} km, langer dan je koos`;
  if (buitenBereik === 'korter') return `Geen wandeling van die lengte. De kortste is ${km(lijst[0].lengte)} km`;
  if (!lijst.length) return 'Geen rondje van die lengte binnen 5 km. Kies een andere afstand of start.';
  const wat = staat.soort === 'ab' ? (lijst.length === 1 ? 'wandeling' : 'wandelingen') : (lijst.length === 1 ? 'rondje' : 'rondjes');
  if (net.knopen[staat.van].straat) return `${lijst.length === MEEST ? `Meer dan ${MEEST}` : lijst.length} ${wat} over paden en straten, zonder bordjes`;
  return `${lijst.length === MEEST ? `Meer dan ${MEEST}` : lijst.length} ${wat} gevonden`;
}

function toonLijst() {
  $('lijstkop').textContent = kop();
  $('terugnaar').hidden = !staat.terugNaar;
  $('nogstart').hidden = staat.van !== null;
  $('overpaden').hidden = !magerAanbod();
  $('overpaden').textContent = `Zoek ${lijst.length ? 'ook ' : ''}rondjes over gewone paden, zonder bordjes`;
  $('welbordjes').hidden = bordjesBijStart() === null;
  const gedaan = new Map(staat.wandelingen.filter((b) => b.gedaan.length).map((b) => [sleutelVan(b.code), b]));
  $('lijst').replaceChildren(...lijst.slice(0, getoond).map((w, i) => {
    const hoogte = S.profiel(net, w);
    const open = i === gekozen && !beleef;
    const knop = el('button', { type: 'button', className: 'wandeling' },
      el('strong', { textContent: `${km(w.lengte)} km` }),
      el('small', { textContent: `Ongeveer ${duur(zwaarte(w.lengte, hoogte?.stijgt))}${w.caches.length ? ' plus zoektijd' : ''}${open && w.trajecten.some((t) => net.trajecten[t].hoogte === null && net.trajecten[t].straat) ? ', zonder klimmen gerekend' : ''}, ${hoogte ? `${klim(hoogte.stijgt)}, ` : ''}${w.natuur}% natuur, ${w.onverhard}% onverhard` }));
    if (w.naarStart >= 50) knop.append(el('small', { textContent: `Begint op ${w.naarStart} m van ${net.knopen[staat.van].nr ? knoopNaam(staat.van) : 'je start'} (in vogelvlucht)` }));
    if (w.aanloop !== undefined) knop.append(el('small', { className: 'aanloop', textContent: `Eerst ${ver(w.aanloop)} te voet, ongeveer ${minuten(w.aanloop)}, tot ${knoopNaam(w.knopen[0])}${w.aanloop < 100 ? '' : staat.soort === 'ab' ? `. Samen ${km(w.lengte + w.aanloop)} km` : `. Samen ${km(w.lengte + 2 * w.aanloop)} km, heen en terug`}` }));
    const { uitzicht, druk } = S.karakter(net, w), langs = samen([uitzicht > 0 && `langs ${tel(uitzicht, 'uitzichtpunt', 'uitzichtpunten')}`, druk >= 10 && `${druk}% langs een drukke weg`, S.vooralHeenWeer(net, w) && 'loopt vooral heen en weer']);
    if (langs) knop.append(el('small', { textContent: hoofd(langs) }));
    const routes = S.routesVan(net, w).slice(0, 2).map((r) => r.naam);
    if (routes.length) knop.append(el('small', { textContent: `Over ${routes.join(' en ')}` }));
    if (w.via?.length) knop.append(el('small', { textContent: 'Door jou uitgebreid' }));
    const eerder = gedaan.size && gedaan.get(w.via?.length || net.knopen[w.knopen[0]].straat ? sleutelVan(netCode(w)) : [...w.trajecten].sort((a, b) => a - b).join('-'));
    if (eerder) knop.append(el('small', { className: 'gedaan', textContent: `✓ ${wanneer(eerder)}` }));
    if (staat.caches.length) knop.append(el('span', { className: 'aantal' }, el('b', { textContent: w.caches.length }), w.caches.length === 1 ? 'cache' : 'caches'));
    const extra = telExtra(w.extra.map((n) => staat.caches[n]));
    if (extra) knop.append(el('small', { textContent: `Ook langs de route: ${extra}` }));
    knop.setAttribute('aria-expanded', open);
    knop.addEventListener('click', () => { if (i !== gekozen) delete staat.terugNaar; gekozen = i; beleef = null; toonLijst(); toonBelevingen(); tekenRoute(true); });
    const li = el('li', { className: open ? 'gekozen' : '' }, knop);
    if (open) li.append(detail(w));
    return li;
  }));
  $('meer').hidden = lijst.length <= getoond;
}

let alleCaches = null; // de wandeling waarvan je de hele cachelijst opende
let meerOpen = false; // of je de rest van de wandeling openklapte
function detail(w) {
  const alle = w.knopen.map((i) => net.knopen[i]), punten = alle.filter((k, i) => !k.nr || k.nr !== alle.slice(0, i).findLast((v) => v.nr)?.nr), nummers = S.nummersVan(net, w.knopen);
  const d = el('div', { className: 'detail' }), zacht = (textContent) => el('p', { className: 'zacht', textContent });
  // Eerst wat je nodig hebt om te kiezen en te vertrekken, dan je caches; de rest klapt open.
  if (magLocatie) {
    const begin = el('button', { type: 'button', className: 'startknop', textContent: 'Start wandeling' });
    begin.addEventListener('click', () => startWandeling());
    d.append(el('div', { className: 'startrij' }, begin, ...(alsApp && staat.horloge ? [horlogeKnop(w)] : [])));
  }
  d.append(verloop(w), meerKnop(w));
  if (w.knopen[0] !== w.knopen.at(-1)) d.append(...[tramTerug(w)].filter(Boolean));
  const plekken = net.plekken ? telPlekken(w) : '';

  const rest = el('details', { className: 'overroute', open: meerOpen });
  rest.addEventListener('toggle', () => { meerOpen = rest.open; });
  const soorten = ['onverhard', 'half verhard', 'verhard', 'onbekend'].filter((s) => w.trajecten.some((t) => (bodem(net.trajecten[t]) || 'onbekend') === s));
  rest.append(...[
    el('summary', {}, el('span', {}, nummers.length ? `Knooppunten ${korteNaam(w.knopen)}` : 'Meer over deze wandeling', ...(plekken ? [el('small', { textContent: plekken })] : [])), el('b', { ariaHidden: 'true' })),
    nummers.length > 0 && el('ol', { className: 'knooprij', ariaLabel: 'Volg deze knooppunten' }, ...punten.map(({ nr: n, eigen }) => (n ? el('li', { className: 'bord', textContent: n }) : eigen !== undefined ? el('li', { className: 'bord eigen', textContent: '◆', title: 'Cache die je toevoegde', ariaLabel: 'toegevoegde cache' }) : el('li', { className: 'bord leeg', title: 'Splitsing zonder nummer', ariaLabel: 'splitsing zonder nummer' })))),
    punten.some((k) => k.eigen !== undefined) && zacht('Een ruit is een cache die je toevoegde. Daar staan geen bordjes: volg de rode lijn over straten en paden.'),
    nummers.length > 0 && punten.some((k) => !k.nr && k.eigen === undefined) && zacht('Een stip is een splitsing zonder nummer. Volg daar de rode lijn op de kaart.'),
    el('p', { className: 'uitleg' }, 'Kleuren in de balk:', ...soorten.map((s) => el('span', {}, el('i', { className: s.replace(' ', '-') }), s))),
    plekKnop(plekken),
  ].filter(Boolean));
  d.append(rest);

  const rij = S.cachesLangs(S.lijnVan(net, w), [...w.caches, ...w.extra].map((i) => staat.caches[i]), Infinity);
  const kort = rij.length > 6 && alleCaches !== w.sleutel;
  if (rij.length) d.append(cacheRij(kort ? rij.slice(0, 5) : rij));
  if (kort) {
    const alle = el('button', { type: 'button', className: 'tekstknop allecaches', textContent: `Toon alle ${rij.length} caches` });
    alle.addEventListener('click', () => {
      alleCaches = w.sleutel;
      const lang = cacheRij(rij);
      d.querySelector('.schatten').replaceWith(lang); alle.remove();
      lang.children[5].querySelector('button').focus({ preventScroll: true });
    });
    d.append(alle);
  }

  const knoppen = el('div', { className: 'rij' }, ...(alsApp ? [deelKnop(w)] : []), bewaarKnop(w));
  if (opslaan) {
    const melding = el('span', { role: 'status' }), knop = el('button', { type: 'button', textContent: 'GPX-bestand' });
    knop.addEventListener('click', async () => {
      const naam = `Schatpad ${km(w.lengte)} km: ${nummers.join('-') || S.routesVan(net, w)[0]?.naam || ''}`.replace(/: $/, '');
      try { await opslaan(`schatpad-${nummers.join('-') || km(w.lengte).replace(',', '.')}.gpx`, S.maakGpx(naam, S.lijnVan(net, w), [...w.caches, ...w.extra].map((i) => staat.caches[i]))); melding.textContent = ''; }
      catch { melding.textContent = 'De route is niet bewaard.'; }
    });
    knoppen.append(knop, melding);
  }
  if (w.via?.length) {
    const weg = el('button', { type: 'button', textContent: 'Terug naar het voorstel' });
    weg.addEventListener('click', () => { const basis = S.herstel(net, w.basis); zetWandeling(basis); toost('Je toevoegingen zijn weg.', 8000, () => { if (huidige()?.sleutel === basis.sleutel) zetWandeling(w); }); });
    knoppen.append(weg);
  }
  d.append(knoppen);
  return d;
}

// ---------- Delen, bewaren en gedaan ----------

const korteNaam = (knopen) => { const n = S.nummersVan(net, knopen); return n.length > 9 ? `${n.slice(0, 8).join('-')}…` : n.join('-'); };
const wandelNaam = (w) => korteNaam(w.knopen) || S.routesVan(net, w)[0]?.naam || `bij ${plaatsBij(net.knopen[w.knopen[0]].punt) || 'een splitsing'}`;
/** De code van een wandeling zonder de caches die je toevoegde. */
const netCode = (w) => S.naarCode(net, w.via?.length ? S.metVia(net, straten, w.basis, w.via.filter((v) => v.code === undefined), () => 0) || w.basis : w);
/** Herkent dezelfde wandeling, ook in de andere richting of met een ander begin. */
const sleutelVan = (code) => { const pad = S.padSleutel(code); if (pad) return pad; const w = code && S.uitCode(net, code); return w && [...w.trajecten].sort((a, b) => a - b).join('-'); };
const bewaardeVan = (w) => { const sleutel = sleutelVan(netCode(w)); return sleutel && staat.wandelingen.find((b) => sleutelVan(b.code) === sleutel); };

function deelKnop(w) {
  const knop = el('button', { type: 'button', textContent: 'Delen' });
  knop.addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}#w=${netCode(w)}`;
    noteer('Wandeling delen');
    const klaar = w.via?.some((v) => v.code !== undefined) ? ' Caches die je toevoegde, gaan niet mee.' : '';
    try {
      if (navigator.share) { await navigator.share({ title: 'Schatpad', text: `Wandeling van ${km(S.uitCode(net, netCode(w)).lengte)} km: ${wandelNaam(w)}`, url }); if (klaar) toost(klaar.trim(), 6000); return; }
      await navigator.clipboard.writeText(url);
      toost(`De link is gekopieerd.${klaar}`, 6000);
    } catch (e) { if (e.name !== 'AbortError') toost('Delen lukt niet in deze browser.', 6000); }
  });
  return knop;
}

// ---------- Naar je horloge ----------

/** Geeft de wandeling aan de app Schatpad horloge op deze gsm. Er gaat niets naar internet. */
function horlogeKnop(w) {
  const knop = el('button', { type: 'button', textContent: 'Naar horloge' });
  knop.addEventListener('click', async () => {
    const caches = [...w.caches, ...w.extra].map((i) => staat.caches[i]).filter((c) => c.soort !== 'uitzicht' && !staat.log[c.code]);
    const pakket = S.maakHorlogepakket(net, w, caches, location.origin + location.pathname);
    const stroom = new Blob([JSON.stringify(pakket)]).stream().pipeThrough(new CompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(stroom).arrayBuffer());
    const code = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    noteer(`Naar horloge: ${caches.length} caches`);
    location.href = `intent://wandeling/${code}#Intent;scheme=schatpad;package=be.schatpad.app;end`;
  });
  return knop;
}

/** Wat je op je horloge vond, komt hier terug als code.tijd,code.tijd. */
function logVanHorloge(tekst) {
  const alle = [...staat.caches, ...staat.apart], vreemd = [];
  const nieuw = tekst.split(',').map((d) => d.split('.')).flatMap(([code, op]) => {
    const c = alle.find((k) => k.code === code), t = Number(op) * 1000;
    if (!c && !staat.log[code]) vreemd.push(code);
    return c && !staat.log[code] && t > 1.7e12 && t < Date.now() + 864e5 ? [[code, { naam: c.naam, op: new Date(t).toISOString() }]] : [];
  });
  const rest = vreemd.length ? ` Niet herkend: ${vreemd.join(', ').slice(0, 80)}. Importeer eerst het bestand met die caches.` : '';
  if (!nieuw.length) { toost(rest ? rest.trim() : 'Alles van je horloge staat al in je logboek.', rest ? 12000 : 6000); return; }
  Object.assign(staat.log, Object.fromEntries(nieuw));
  const weg = () => { zoek({ inBeeld: false, vorige: huidige() }); bewaar(); toonCaches(); };
  weg();
  noteer('Gelogd vanaf horloge');
  toost(`${tel(nieuw.length, 'cache', 'caches')} van je horloge in je logboek.${rest}`, 12000, () => { for (const [code] of nieuw) delete staat.log[code]; weg(); });
}

function onthoud(w, gedaan) {
  let b = bewaardeVan(w);
  if (!b) {
    const via = w.via?.filter((v) => v.code !== undefined || v.knoop === undefined) || [];
    b = { code: netCode(w), via, km: w.lengte, naam: wandelNaam(w), op: new Date().toISOString(), gedaan: [] };
    staat.wandelingen = [b, ...staat.wandelingen];
  }
  if (gedaan) b.gedaan = [...b.gedaan, new Date().toISOString()];
  bewaar();
  toonMijn();
  return b;
}

function bewaarKnop(w) {
  const al = bewaardeVan(w), knop = el('button', { type: 'button', textContent: al ? '✓ Bewaard' : 'Bewaar' });
  knop.setAttribute('aria-pressed', !!al);
  knop.addEventListener('click', () => { if (bewaardeVan(w)) vergeet(bewaardeVan(w)); else { onthoud(w); toost('Bewaard. Je vindt ze onder de lijst, bij Mijn wandelingen.', 5000); } toonLijst(); });
  return knop;
}

function vergeet(b) {
  const oud = staat.wandelingen;
  staat.wandelingen = oud.filter((x) => x !== b);
  bewaar(); toonMijn();
  toost('De wandeling is niet meer bewaard.', 8000, () => { staat.wandelingen = oud; bewaar(); toonMijn(); toonLijst(); });
}

const wanneer = (b) => (b.gedaan.length ? `Gewandeld op ${new Date(b.gedaan.at(-1)).toLocaleDateString('nl-BE', { day: 'numeric', month: 'long' })}${b.gedaan.length > 1 ? `, ${b.gedaan.length} keer` : ''}` : '');

function toonMijn() {
  $('mijnvak').hidden = !staat.wandelingen.length;
  $('mijnkop').textContent = `Mijn wandelingen: ${staat.wandelingen.length}`;
  $('mijn').replaceChildren(...staat.wandelingen.map((b) => {
    const open = el('button', { type: 'button', className: 'tekstknop', textContent: `${km(b.km)} km: ${b.naam}` });
    open.addEventListener('click', () => openCode(b.code, b.via));
    const weg = el('button', { type: 'button', textContent: 'Wissen', ariaLabel: `Wandeling ${b.naam} wissen` });
    weg.addEventListener('click', () => { vergeet(b); toonLijst(); });
    return el('li', {}, el('div', {}, open, el('p', { textContent: samen([b.via.length && 'met caches die je toevoegde', wanneer(b) || 'Nog niet gewandeld']) })), weg);
  }));
}

/** De wandeling bij een code. Laadt eerst de streek waar ze ligt; liep ze over gewone paden, dan ook die. */
async function vindCode(code) {
  const punten = S.plaatsenVan(code);
  if (!punten) return null;
  if (S.padSleutel(code)) return S.uitCode(net, code); // de lijn zit in de code zelf
  const midden = omhels(punten), m = [(midden[0] + midden[2]) / 2, (midden[1] + midden[3]) / 2];
  await laad(omhels(punten, 1000)).catch(() => {});
  const w = S.uitCode(net, code);
  if (w) return w;
  await maakPaden(m);
  return S.uitCode(net, code);
}

/** Opent een gedeelde of bewaarde wandeling bovenaan de lijst. */
async function openCode(code, via = []) {
  let w = await vindCode(code).catch(() => null);
  if (!w) { toost('Deze wandeling past niet op het wandelnetwerk van Schatpad.', 8000); noteer('Wandeling openen mislukt'); return false; }
  via = viaIn(via, code);
  if (via.length) try { await haalStraten(viaPunten(via), w); w = S.metVia(net, straten, w, via, verlies()) || w; } catch { /* dan zonder je caches */ }
  staat.soort = w.knopen[0] === w.knopen.at(-1) ? 'rondje' : 'ab';
  staat.van = w.knopen[0];
  if (staat.soort === 'ab') staat.naar = w.knopen.at(-1);
  $(`soort-${staat.soort}`).checked = true;
  zetPlek(null);
  await laad(rondom(net.knopen[staat.van].punt, bereikVan())).catch(() => { zonderNet = true; });
  zoek({ vorige: w });
  scrollTo(0, 0);
  noteer('Wandeling geopend');
  return true;
}

async function naarEigen() {
  const { code, via } = staat.terugNaar;
  delete staat.terugNaar;
  await openCode(code, via);
}

async function openLink() {
  const repo = location.hash.match(/^#koppel=([\w-]+\/[\w.-]+)$/)?.[1]; // vult alleen de naam in; de sleutel geef je zelf
  if (repo) {
    history.replaceState(history.state, '', location.pathname + location.search);
    if (!lees(KOPPELING)?.repo) $('kopprepo').value = repo;
    $('koppelvak').open = true;
    $('kaartbestand').click();
    $('koppelvak').scrollIntoView({ block: 'start' });
    return;
  }
  const horloge = location.hash.match(/^#(?:horloge$|log=([\w.,-]+)$)/);
  if (horloge) {
    history.replaceState(history.state, '', location.pathname + location.search);
    if (horloge[1]) { logVanHorloge(horloge[1]); return; }
    staat.horloge = true; bewaar(); toonLijst();
    toost('Je horloge is gekoppeld. In een open wandeling staat nu Naar horloge.', 10000);
    return;
  }
  const code = location.hash.match(/^#w=([\w.-]+)$/)?.[1];
  if (!code) return;
  if (onderweg) { toost('Stop eerst je wandeling om de gedeelde wandeling te openen.', 8000); return; }
  history.replaceState(history.state, '', location.pathname + location.search);
  const w = huidige(), oud = staat.terugNaar || (w && { code: S.naarCode(net, w.basis || w), via: viaUit(w.via || []), km: w.lengte });
  if (!await openCode(code)) return;
  staat.terugNaar = oud;
  bewaar();
  toonLijst();
  toost(`Gedeelde wandeling van ${km(huidige()?.lengte || 0)} km.`, 6000);
}

// ---------- Tijdelijke belevingswandelingen ----------

const datum = (d) => new Date(`${d}T12:00`).toLocaleDateString('nl-BE', { day: 'numeric', month: 'long' });

function toonBelevingen() {
  const vandaag = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' });
  const nu = S.nogTeDoen(belevingen, vandaag);
  $('beleefvak').hidden = !nu.length;
  $('belevingen').replaceChildren(...nu.map((b) => {
    const open = b === beleef;
    const knop = el('button', { type: 'button', className: 'wandeling' },
      el('strong', { textContent: b.naam }),
      el('small', { textContent: `${b.plaats}, ongeveer ${km(b.km * 1000)} km, ${b.prijs}, tot en met ${datum(b.tot)}` }));
    if (b.van > vandaag) knop.append(el('small', { textContent: `Begint op ${datum(b.van)}` }));
    else if (b.niet.includes(vandaag)) knop.append(el('small', { textContent: 'Vandaag niet' }));
    knop.setAttribute('aria-expanded', open);
    knop.addEventListener('click', () => { beleef = open ? null : b; toonBelevingen(); toonLijst(); tekenRoute(true); });
    const li = el('li', { className: open ? 'gekozen' : '' }, knop);
    if (open) {
      const niet = b.niet.filter((d) => d >= vandaag).map(datum).join(' en ');
      const caches = S.cachesLangs(b.lijn, staat.caches, staat.marge);
      li.append(el('div', { className: 'detail' },
        el('p', { textContent: b.kort }),
        el('p', { textContent: `${b.uren}. Duurt ${b.duur}.${niet ? ` Niet op ${niet}.` : ''}` }),
        el('ol', { className: 'haltes' }, ...b.haltes.map(([naam], i) => el('li', {}, el('span', { className: 'bord', textContent: i + 1 }), naam))),
        ...(caches.length ? [cacheRij(caches)] : []),
        el('p', { className: 'bron' }, `Nagekeken op ${datum(b.gecontroleerd)}. Bron: `, el('a', { href: b.url, target: '_blank', rel: 'noopener', textContent: b.bron }), '.')));
    }
    return li;
  }));
}

// Op claude.ai loopt bewaren via de pagina zelf; daarbuiten gewoon als download.
let opslaan = (bestand, tekst) => {
  const url = URL.createObjectURL(new Blob([tekst], { type: 'application/gpx+xml' }));
  el('a', { href: url, download: bestand }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
if (window.claude?.use) {
  opslaan = null;
  window.claude.use('downloads').then((d) => {
    if (!d) return;
    opslaan = (filename, data) => d.save({ filename, data });
    if (kaart) { toonLijst(); toonLog(); }
  }).catch(() => {});
}

// ---------- Geocaches ----------

const SOORT = { doosje: 'Cache', challenge: 'Challenge', multi: 'Korte Multi', mystery: 'Mystery', uitzicht: 'Uitzichtpunt' };
const tel = (n, een, meer) => (n ? `${n} ${n === 1 ? een : meer}` : '');
const samen = (delen) => delen.filter(Boolean).join(', ');

function telExtra(caches) {
  const op = caches.filter((c) => c.soort !== 'uitzicht');
  return samen([
    tel(caches.length - op.length, 'uitzichtpunt', 'uitzichtpunten'),
    tel(op.filter((c) => !staat.log[c.code]).length, 'cache met opdracht', 'caches met opdracht'),
    tel(op.filter((c) => staat.log[c.code]).length, 'al gevonden', 'al gevonden'),
  ]);
}

let laatsteFout = '';
function toonCaches(fout) {
  $('meeste').hidden = staat.soort === 'ab' || !staat.caches.some(teDoen);
  toonBesten(null); // een andere filter, afstand of vondst geeft andere starts
  const n = staat.caches.length + staat.apart.length, per = (...s) => staat.caches.filter((c) => s.includes(c.soort || 'doosje')).length;
  const oud = n && staat.caches.some((c) => !c.soort);
  $('cachestand').className = fout ? 'fout' : '';
  laatsteFout = fout || '';
  $('cachestand').textContent = (fout ? `${fout} ` : '') + (n
    ? `Op de kaart: ${samen([tel(per('doosje'), 'gewone cache', 'gewone caches'), tel(per('challenge'), 'challenge', 'challenges'), tel(per('multi'), 'korte Multi', "korte Multi's"), tel(per('mystery'), 'Mystery', "Mystery's"), tel(per('uitzicht'), 'uitzichtpunt', 'uitzichtpunten')])}.${staat.apart.length ? ` Je filter houdt er ${staat.apart.length} opzij.` : ''}${staat.overgeslagen || ''}${oud ? ' Kies je bestand opnieuw om ook uitzichtpunten en caches met een opdracht te zien.' : ''}`
    : fout ? '' : 'Voeg je eigen geocaches toe met een GPX-bestand uit c:geo of een andere app, dan kiest Schatpad de wandeling met de meeste caches. Het bestand blijft op dit toestel.');
  $('nogleeg').hidden = !!n;
  if (fout) toost(fout, 12000); // de Geocaches staan in een apart venster
  const echt = staat.caches.length - per('uitzicht');
  if ($('kaartbestand')) {
    $('kaartbestand').lastChild.textContent = staat.apart.length ? `${echt} van ${echt + staat.apart.length} caches` : tel(echt, 'cache', 'caches') || 'Caches';
    $('kaartbestand').firstChild.style.display = n ? 'none' : '';
  }
  $('uitlegexport').hidden = $('uitlegandere').hidden = !!n;
  $('bestandtekst').textContent = n ? 'Caches toevoegen' : 'Cachebestand kiezen';
  $('wis').hidden = !n;
  $('margevak').hidden = $('filtervak').hidden = !n;
  toonLog();
  toonNakijken();
  toonVerborgen();
  toonMijn();
}

/** Zet HTML van een cachebeschrijving om in tekst en links; niets uit het bestand wordt als code uitgevoerd. */
function leesUitleg(html) {
  const uit = [];
  const tekst = (t) => { if (typeof uit.at(-1) === 'string') uit[uit.length - 1] += t; else uit.push(t); };
  const adres = (u) => { try { const a = new URL(u); return /^https?:$/.test(a.protocol) ? a.href : null; } catch { return null; } };
  let foto = 0;
  const loop = (k) => {
    if (k.nodeType === 3) {
      k.textContent.replace(/\s+/g, ' ').split(/(https?:\/\/[^\s<>")]+)/).forEach((t, i) => { const u = i % 2 && adres(t); if (u) uit.push([t, u]); else tekst(t); });
      return;
    }
    if (k.nodeType !== 1 || /^(script|style|head|template|noscript)$/i.test(k.tagName)) return;
    const u = k.tagName === 'A' && adres(k.getAttribute('href') || '');
    if (k.tagName === 'IMG') { const f = adres(k.getAttribute('src') || ''); if (f) uit.push([`Afbeelding ${++foto} openen`, f]); return; }
    if (k.tagName === 'BR') { tekst('\n'); return; }
    const blok = /^(p|div|li|h\d|tr|table|ul|ol|blockquote|center|hr)$/i.test(k.tagName);
    if (blok) tekst('\n');
    if (u) {
      uit.push([k.textContent.replace(/\s+/g, ' ').trim() || u, u]);
      for (const f of k.querySelectorAll('img')) loop(f);
    } else k.childNodes.forEach(loop);
    if (blok) tekst('\n');
  };
  new DOMParser().parseFromString(html, 'text/html').body.childNodes.forEach(loop);
  if (typeof uit[0] === 'string') uit[0] = uit[0].trimStart();
  return uit.map((t) => (typeof t === 'string' ? t.replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n') : t))
    .filter((t) => typeof t !== 'string' || t.trim() || t.includes('\n'));
}

const link = (tekst, url, className = '') => el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: tekst, className });
const alsUitleg = (delen) => el('p', { className: 'uitleg' }, ...delen.map((d) => (typeof d === 'string' ? d : link(d[0], d[1]))));
const alsGraden = ([x, y]) => [[y < 0 ? 'S' : 'N', Math.abs(y)], [x < 0 ? 'W' : 'E', Math.abs(x)]].map(([r, g]) => `${r} ${Math.floor(g)}° ${((g % 1) * 60).toFixed(3).padStart(6, '0')}`).join(' ');

function kijker() {
  const i = el('i');
  i.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></svg>';
  return i;
}

/** De caches langs een route, met één tik te loggen. */
function cacheRij(rij) {
  return el('ol', { className: 'schatten' }, ...rij.map((c) => {
    const open = el('button', { type: 'button', className: 'tekstknop', textContent: c.naam });
    open.addEventListener('click', () => toonCache(staat.caches.find((k) => k.code === c.code)));
    return el('li', {}, el('div', {}, open, el('p', { textContent: samen([c.soort && c.soort !== 'doosje' && SOORT[c.soort], `na ${km(c.langs)} km`, `${Math.round(c.meter)} m van het pad`]) })), ...(c.soort === 'uitzicht' ? [] : [logKnop(c)]));
  }));
}

// ---------- Logboek ----------

function logKnop(c) {
  const al = staat.log[c.code];
  const knop = el('button', { type: 'button', className: `log ${al ? 'aan' : ''}`, textContent: al ? '✓ Gevonden' : 'Gevonden', ariaLabel: `${c.naam}: ${al ? 'gevonden, tik om dit ongedaan te maken' : 'markeer als gevonden'}` });
  knop.setAttribute('aria-pressed', !!al);
  knop.addEventListener('click', () => {
    if (al) delete staat.log[c.code];
    else staat.log[c.code] = { naam: c.naam, op: new Date().toISOString() };
    herteken(knop, c);
    noteer(al ? 'Log ongedaan gemaakt' : 'Cache gelogd');
  });
  return knop;
}

/** Werkt alles bij na loggen of oplossen, zonder de gekozen wandeling te verliezen. */
function herteken(knop, c) {
  const w = lijst[gekozen];
  if (c.begin) staat.oplossingen[c.code] = c.punt;
  const nieuw = S.rangschik(net, lijst, staat.caches, staat.marge, (k) => S.isDoosje(k) && !staat.log[k.code]);
  lijst = lijst.map((oud) => nieuw.find((n) => n.trajecten.join() === oud.trajecten.join())); // zelfde volgorde houden
  gekozen = w ? lijst.findIndex((n) => n.trajecten.join() === w.trajecten.join()) : -1;
  const goed = bewaar();
  toonCaches(goed ? '' : 'Bewaren lukt niet, want je browser heeft te weinig plaats. Wat je net wijzigde, kan verdwijnen als je de pagina sluit.');
  toonLijst(); toonBelevingen(); tekenRoute(false);
  if (onderweg) toonOnderweg();
  if ($('cachevenster').open) toonCache(c);
  else if (!onderweg) document.querySelector(`[aria-label^="${CSS.escape(c.naam)}:"]`)?.focus();
}

function toonLog() {
  const rij = Object.entries(staat.log).sort((a, b) => b[1].op.localeCompare(a[1].op));
  $('logvak').hidden = !rij.length;
  $('logkop').textContent = `Logboek: ${rij.length} gevonden`;
  $('log').replaceChildren(...rij.map(([code, { naam, op }]) => {
    const weg = el('button', { type: 'button', textContent: 'Wissen', ariaLabel: `${naam} uit je logboek wissen` });
    weg.addEventListener('click', () => { delete staat.log[code]; herteken(weg, { code, naam }); toost(`${naam} is uit je logboek.`, 8000, () => { staat.log[code] = { naam, op }; herteken(weg, { code, naam }); }); });
    return el('li', {}, el('div', {}, el('strong', { textContent: naam }), el('p', { textContent: `${new Date(op).toLocaleString('nl-BE', { dateStyle: 'medium', timeStyle: 'short' })}, ${code}` })), weg);
  }));
  $('logbewaar').hidden = !opslaan;
}

// ---------- Eén cache bekijken ----------

const GROOTTE = { nano: 'heel klein', micro: 'heel klein', small: 'klein', regular: 'gewoon formaat', large: 'groot', 'very large': 'heel groot' };
function toonCache(c) {
  const v = $('cachevenster');
  const delen = [];
  delen.push(el('p', { className: 'zacht', textContent: samen([SOORT[c.soort] || SOORT.doosje, c.moeilijkheid && `moeilijkheid ${c.moeilijkheid}`, c.terrein && `terrein ${c.terrein}`, GROOTTE[c.grootte?.toLowerCase()], c.code]) }));
  if (c.soort === 'challenge') delen.push(el('p', { textContent: 'Het doosje ligt op dit punt. In Schatpad log je het meteen; de voorwaarde hieronder geldt alleen op Geocaching.com.' }));
  if (c.soort === 'uitzicht') delen.push(el('p', { textContent: 'Hier ligt geen doosje: het is een plek om te bekijken.' }));
  const opdracht = c.soort === 'multi' || c.soort === 'mystery', kijkNa = staat.nakijken[c.code] === c;
  if (opdracht) delen.push(el('p', { textContent: c.opgelost ? 'Dit punt is de plek die jij gevonden hebt.' : c.soort === 'multi' ? 'Je begint op dit punt. Met de uitleg hieronder vind je de plek van het doosje.' : c.terPlaatse ? 'Het doosje ligt niet op dit punt. Volgens de uitleg los je dit ter plaatse op.' : kijkNa ? 'Het doosje ligt niet op dit punt. Lees de uitleg en beslis zelf of je dit ter plaatse kunt oplossen.' : 'Het doosje ligt niet op dit punt. Los eerst de opdracht hieronder op.' }));
  if (c.misschienMeer && !c.opgelost) delen.push(el('p', { className: 'zacht', textContent: 'In je bestand ontbreken misschien tussenstappen, zoals altijd bij een Pocket Query. Het kan dus langer zijn dan het lijkt.' }));
  const rij = el('div', { className: 'rij' });
  if (kijkNa) {
    const erop = el('button', { type: 'button', textContent: 'Toon op kaart' });
    erop.addEventListener('click', () => { v.close(); zetErop(c); });
    rij.append(erop);
  } else if (c.soort !== 'uitzicht') rij.append(logKnop(c));
  const film = [c.uitleg, ...(c.stappen || []).map((s) => s.uitleg)].flatMap((u) => u || []).find((d) => Array.isArray(d) && /^https?:\/\/([\w-]+\.)?(youtu\.be|youtube\.com|vimeo\.com)\//.test(d[1]));
  if (film) rij.append(link('Filmpje openen', film[1], 'knop'));
  const route = !kijkNa && routeKnop(c);
  if (route) rij.append(route);
  delen.push(rij);
  if (c.hint) delen.push(el('details', {}, el('summary', { textContent: 'Toon hint' }), el('p', { textContent: c.hint })));
  if (c.stappen?.length) delen.push(el('h3', { textContent: 'Stappen' }), el('ol', { className: 'stappen' }, ...c.stappen.map((s) => el('li', {}, el('strong', { textContent: { parking: 'Parking', einde: 'Doosje', stap: s.naam }[s.soort] }), el('p', { className: 'zacht', textContent: s.punt ? alsGraden(s.punt) : 'De plek volgt uit de opdracht' }), ...(s.uitleg.length ? [alsUitleg(s.uitleg)] : [])))));
  if ((c.soort || 'doosje') === 'doosje' && !c.uitleg?.length) delen.push(el('p', { className: 'zacht', textContent: c.teGroot ? 'De uitleg is niet bewaard, want je browser heeft te weinig plaats. Kies een kleiner bestand.' : 'Er staat geen uitleg bij deze cache. Kies je cachebestand opnieuw als je het met een oudere versie van Schatpad toevoegde.' }));
  if (c.uitleg?.length) delen.push(el('h3', { textContent: c.soort === 'challenge' ? 'Voorwaarde en uitleg' : 'Uitleg' }), alsUitleg(c.uitleg));
  if (opdracht) {
    const veld = el('input', { id: 'oplossing', type: 'text', autocomplete: 'off', placeholder: 'N 51° 06.123 E 002° 39.456', value: c.opgelost ? alsGraden(c.punt) : '' });
    const melding = el('p', { role: 'status' });
    const vorm = el('form', { className: 'oplosvorm' }, el('label', { htmlFor: 'oplossing', textContent: 'Plek van het doosje gevonden? Vul ze in:' }), veld, el('button', { type: 'submit', textContent: 'Zet op de kaart' }), melding);
    vorm.addEventListener('submit', (e) => {
      e.preventDefault();
      const p = S.leesPlek(veld.value);
      if (!p) { melding.textContent = 'Dit zijn geen volledige coördinaten.'; return; }
      if (S.afstand(p, c.begin || c.punt) > 10000) { melding.textContent = 'Deze plek ligt meer dan 10 km van het startpunt. Kijk de cijfers na.'; return; }
      c.begin ??= c.punt; c.punt = p; c.opgelost = true;
      if (kijkNa) { delete staat.nakijken[c.code]; staat.caches.push(c); }
      staat.caches = [...staat.caches]; // gewijzigd, dus opnieuw bewaren
      herteken(null, c);
      kaart.setView([p[1], p[0]], 16, { animate: false });
      noteer('Oplossing van een cache ingevuld');
    });
    delen.push(vorm);
  }
  if (kijkNa || staat.caches.includes(c)) {
    const weg = el('button', { type: 'button', textContent: 'Verberg deze cache' });
    weg.addEventListener('click', () => { v.close(); verberg(c); });
    delen.push(el('div', { className: 'rij' }, weg));
  }
  $('cachenaam').textContent = c.naam;
  $('cacheinhoud').replaceChildren(...delen);
  if (!v.open) { v.showModal(); v.scrollTop = 0; }
}

/** Haalt een cache van de kaart, ook na een nieuw bestand. Terughalen kan bij Caches. */
function verberg(c) {
  if (huidige()?.via?.some((v) => v.code === c.code)) haalWeg({ code: c.code });
  if (staat.nakijken[c.code] === c) { delete staat.nakijken[c.code]; c.nakijken = true; } // terughalen zet hem weer in die lijst
  staat.verborgen[c.code] = c;
  staat.caches = staat.caches.filter((k) => k !== c);
  naVerbergen();
  noteer('Cache verborgen');
  toost(`${c.naam} is verborgen.`, 8000, () => toonWeer(c.code));
}
function toonWeer(code) {
  const c = staat.verborgen[code];
  delete staat.verborgen[code];
  if (c.nakijken) { delete c.nakijken; staat.nakijken[code] = c; naVerbergen(); return; }
  if (!staat.caches.some((k) => k.code === code)) staat.caches = [...staat.caches, c];
  filter();
  naVerbergen();
}
function naVerbergen() {
  zoek({ inBeeld: false, vorige: huidige() });
  if (onderweg) { legCaches(); toonOnderweg(); }
}
/** Mystery's waarvan de app niet kan zien of je ze ter plaatse oplost: je leest de uitleg en beslist zelf. */
function toonNakijken() {
  const rij = Object.values(staat.nakijken).sort((a, b) => a.naam.localeCompare(b.naam));
  $('nakijkvak').hidden = $('naarnakijken').hidden = !rij.length;
  $('naarnakijken').textContent = `${tel(rij.length, 'Mystery', "Mystery's")} kun je zelf bekijken`;
  $('nakijkkop').textContent = `Zelf te bekijken: ${tel(rij.length, 'Mystery', "Mystery's")}`;
  $('nakijken').replaceChildren(...rij.map((c) => {
    const open = el('button', { type: 'button', className: 'tekstknop', textContent: c.naam }), knop = el('button', { type: 'button', textContent: 'Toon op kaart', ariaLabel: `${c.naam} op de kaart tonen` });
    open.addEventListener('click', () => toonCache(c));
    knop.addEventListener('click', () => zetErop(c));
    return el('li', {}, el('div', {}, open, el('p', { textContent: samen([c.moeilijkheid && `moeilijkheid ${c.moeilijkheid}`, c.terrein && `terrein ${c.terrein}`]) })), knop);
  }));
}
function zetErop(c) {
  delete staat.nakijken[c.code];
  c.zelf = true;
  staat.caches = [...staat.caches, c];
  filter();
  naVerbergen();
  noteer('Mystery zelf op de kaart gezet');
  toost(`${c.naam} staat op de kaart.`, 8000, () => {
    delete c.zelf;
    staat.caches = staat.caches.filter((k) => k !== c); staat.apart = staat.apart.filter((k) => k !== c);
    staat.nakijken[c.code] = c;
    naVerbergen();
  });
}
function toonVerborgen() {
  const rij = Object.entries(staat.verborgen);
  $('verborgenvak').hidden = !rij.length;
  $('verborgenkop').textContent = `Verborgen: ${tel(rij.length, 'cache', 'caches')}`;
  $('verborgen').replaceChildren(...rij.map(([code, c]) => {
    const knop = el('button', { type: 'button', textContent: 'Toon weer', ariaLabel: `${c.naam} weer tonen` });
    knop.addEventListener('click', () => toonWeer(code));
    return el('li', {}, el('strong', { textContent: c.naam }), knop);
  }));
}

let toostKlok, terug = '';
function toost(tekst, duur, doe, knoptekst = 'Ongedaan maken') {
  (document.querySelector('dialog[open]') || document.body).append($('toost')); // zichtbaar en aantikbaar boven een open venster
  $('toost').textContent = tekst;
  if (doe) {
    const knop = el('button', { type: 'button', textContent: knoptekst });
    knop.addEventListener('click', () => { $('toost').textContent = ''; doe(); });
    $('toost').append(knop);
  }
  clearTimeout(toostKlok);
  if (duur) toostKlok = setTimeout(() => { $('toost').textContent = ''; }, duur);
}

/** Een uitgepakte Pocket Query bestaat uit x.gpx en x-wpts.gpx: die horen samen. */
async function importeerAlle(bestanden) {
  const rij = [...bestanden], stap = (f) => rij.find((g) => g !== f && g.name.toLowerCase() === f.name.toLowerCase().replace(/\.gpx$/, '-wpts.gpx')), samen = new Set(rij.map(stap));
  for (const f of rij) if (!samen.has(f)) await importeer(f, stap(f));
}
async function importeer(bestand, stappen) {
  const naam = `"${bestand.name}"`;
  $('cachevak').close(); // zo zie je de kaart en de melding
  $('cachestand').className = '';
  $('cachestand').textContent = `${naam} wordt gelezen…`;
  toost('Je bestand wordt gelezen…', 0);
  await new Promise((r) => { setTimeout(r, 30); }); // laat de melding eerst verschijnen
  const begin = performance.now(), soort = bestand.name.match(/\.(gpx|zip|loc|json|xml)$/i)?.[0].toLowerCase() || 'andere extensie';
  try { await verwerk(bestand, naam, stappen); } catch (e) {
    noteer(`FOUT bij import: ${e.message}`);
    toonCaches('Er ging iets mis bij het lezen van je bestand. Maak onderaan een debugrapport.');
  }
  staat.import = `${soort}, ${(bestand.size / 1e6).toFixed(1)} MB, ${Math.round(performance.now() - begin)} ms. ${$('cachestand').textContent.replace(naam, 'Bestand')}`;
  noteer(`Import: ${staat.import}`);
  bewaar();
  const fout = laatsteFout;
  toost(fout || terug || `Gelukt: ${tel(staat.caches.length, 'plek', 'plekken') || 'geen plekken'} op de kaart.${staat.apart.length ? ` Je filter houdt er ${staat.apart.length} achter.` : ''}`, fout ? 12000 : 5000);
  terug = '';
}

/** Wat je in Schatpad al oploste, blijft bewaard, ook na een ander bestand. */
const metOplossing = (c) => (staat.oplossingen[c.code] && !c.opgelost && /multi|mystery/.test(c.soort) ? { ...c, begin: c.punt, punt: staat.oplossingen[c.code], opgelost: true } : c);

function kortUitleg(delen, max = 2500) {
  const uit = [];
  for (const d of delen) {
    const lang = typeof d === 'string' ? d.length : d[0].length + d[1].length;
    if (lang > max) { uit.push(`${typeof d === 'string' ? d.slice(0, max) : ''}… (ingekort)`); break; }
    uit.push(d); max -= lang;
  }
  return uit;
}

const metLeesbareUitleg = (c) => (c.uitleg === undefined ? c : { ...c, uitleg: leesUitleg(c.uitleg), stappen: c.stappen.map((s) => ({ ...s, uitleg: leesUitleg(s.uitleg) })) });
/** Zette je deze Mystery zelf op de kaart? Dan blijft hij daar, ook na een nieuw bestand. */
const zelfErop = (code) => [...staat.caches, ...staat.apart].some((c) => c.code === code && c.zelf);

/** `stil`: een bestand uit je eigen repo. Dan geeft dit de codes terug en tekent de roeper zelf opnieuw. */
async function verwerk(bestand, naam, stappen, stil = false) {
  let bytes;
  try { bytes = new Uint8Array(await bestand.arrayBuffer()); } catch {
    toonCaches(`Je toestel gaf ${naam} niet door aan Schatpad. Bewaar het bestand eerst in Downloads en kies het daar.`);
    return;
  }
  let delen = [bytes];
  if (bytes[0] === 0x50 && bytes[1] === 0x4B) {
    try { delen = await S.leesZip(bytes); } catch { toonCaches(`${naam} is een zipbestand dat Schatpad niet kan openen. Pak het uit en kies het GPX-bestand dat erin zit.`); return; }
    if (!delen.length) { toonCaches(`In ${naam} zit geen GPX-bestand.`); return; }
  }
  if (stappen) delen.push(new Uint8Array(await stappen.arrayBuffer()));
  const teksten = delen.map(S.leesTekst), tekst = teksten[0];
  if (/<loc[\s>]/i.test(tekst.slice(0, 500))) { toonCaches(`${naam} is een LOC-bestand. Daarin staat niet welke soort elke cache is. Exporteer je caches als GPX.`); return; }
  if (/^\s*\{/.test(tekst)) {
    try {
      const { schatpadLogboek: log, oplossingen = {}, wandelingen = [] } = JSON.parse(tekst);
      let n = 0;
      for (const [code, l] of Object.entries(log)) if (typeof l.naam === 'string' && !Number.isNaN(Date.parse(l.op))) { staat.log[code] = { naam: l.naam, op: l.op }; n++; }
      for (const [code, p] of Object.entries(oplossingen)) if (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) staat.oplossingen[code] = p;
      for (const b of wandelingen) {
        if (typeof b.code !== 'string' || typeof b.naam !== 'string' || !Number.isFinite(b.km) || !Array.isArray(b.gedaan) || !Array.isArray(b.via)) continue;
        if (!staat.wandelingen.some((x) => x.code === b.code)) staat.wandelingen.push(b);
      }
      staat.caches = staat.caches.map(metOplossing);
      staat.apart = staat.apart.map(metOplossing);
      terug = `Logboek teruggezet: ${tel(n, 'cache', 'caches')}.`;
      zoek({ inBeeld: false, vorige: lijst[gekozen] });
    } catch { toonCaches(`${naam} is geen logboek van Schatpad.`); }
    return;
  }
  let gelezen;
  const bekend = (code) => !!staat.oplossingen[code] || zelfErop(code);
  try { gelezen = S.leesCaches(teksten.map((t) => new DOMParser().parseFromString(S.schoneXml(t), 'text/xml')), bekend); } catch {
    toonCaches(`${naam} is geen leesbaar GPX-bestand (${Math.ceil(bytes.length / 1024)} kB). Exporteer je caches opnieuw als GPX.`);
    return;
  }
  const { caches, nakijken, weg, wegCodes, totaal } = S.weegAf(gelezen, new Map([...Object.values(staat.nakijken), ...staat.caches, ...staat.apart].map((c) => [c.code, c])), staat.geweigerd, bekend);
  if (!totaal) { toonCaches(/-wpts\.gpx/i.test(naam) ? `In ${naam} staan alleen tussenstappen. Kies het samen met het andere bestand van je Pocket Query.` : `In ${naam} staan geen geocaches.`); return; }
  for (const c of caches) { delete staat.nakijken[c.code]; if (zelfErop(c.code)) c.zelf = true; }
  for (const code of wegCodes) delete staat.nakijken[code];
  for (const c of nakijken) if (!c.gevonden && !staat.verborgen[c.code]) staat.nakijken[c.code] = metLeesbareUitleg(c);
  const open = caches.filter((c) => !c.gevonden), nieuw = open.filter((c) => !staat.verborgen[c.code]);
  const redenen = [
    ['al gevonden volgens je bestand', caches.length - open.length], ['door jou verborgen', open.length - nieuw.length], ...Object.entries(weg).sort((a, b) => b[1] - a[1]),
  ].filter(([, k]) => k).map(([t, k]) => `${k} ${t}`).join(', ');
  const codes = [...new Set([...gelezen.caches.filter((c) => !c.gevonden), ...gelezen.nakijken].map((c) => c.code).concat(gelezen.wegCodes.filter((code) => !gelezen.nietActief.includes(code))))]; // alles wat er nog is, ook wat niet op de kaart komt
  if (!nieuw.length && !stil) {
    toonCaches(`${naam} is gelezen, maar er komen geen caches vanzelf op de kaart. Gelezen: ${totaal}.${redenen ? ` Weggelaten: ${redenen}.` : ''}${staat.caches.length ? ' Je vorige caches blijven staan.' : ''}`);
    return;
  }
  // Wat al op de kaart stond, blijft: zo bouw je streek per streek op. Wat in het bestand staat, vervangt de oude versie.
  const vers = new Set([...caches.map((c) => c.code), ...wegCodes]), rest = [...staat.caches, ...staat.apart].filter((c) => !vers.has(c.code));
  staat.caches = [...rest, ...nieuw.map(metOplossing).map((c) => (c.soort === 'doosje' ? { ...c, uitleg: c.uitleg && kortUitleg(leesUitleg(c.uitleg)) } : metLeesbareUitleg(c)))];
  staat.apart = [];
  filter();
  if (stil) { staat.overgeslagen = ''; return codes; }
  staat.overgeslagen = ` In je laatste bestand stonden er ${totaal}.${redenen ? ` Weggelaten: ${redenen}.` : ''}${rest.length ? ` ${rest.length} van eerder bleven staan.` : ''}`;
  zoek({ inBeeld: false, vorige: lijst[gekozen]?.via ? lijst[gekozen] : null }); // wat je zelf uitbreidde, blijft staan
  // Laat meteen de caches zien, ook als ze niet langs de gekozen wandeling liggen: die in de buurt van je start, of anders allemaal.
  const hier = staat.van === null ? [] : nieuw.filter((c) => S.afstand(c.punt, net.knopen[staat.van].punt) < 6000);
  kaart.fitBounds(L.latLngBounds((hier.length ? hier : nieuw).map(({ punt: [x, y] }) => [y, x])), { paddingTopLeft: [40, 90], paddingBottomRight: [40, 40], maxZoom: 16, animate: false });
}

// ---------- Caches uit je eigen repo ----------

const KOPPELING = 'schatpad-koppeling'; // apart, zo komt de sleutel nooit in een rapport of kopie van je logboek
let haaltOp = false;
const wachtEven = () => new Promise((r) => { setTimeout(r, 30); });

/** Haalt op wat er in je repo veranderde. `alles`: ook wat je al had. Geeft een fouttekst of ''. */
async function werkBij({ alles = false, vanzelf = false } = {}) {
  const k = lees(KOPPELING);
  if (!k?.repo || haaltOp || onderweg) return '';
  if (leesfout) { toost(TEWEINIG(), 12000); return ''; } // wat je nu ophaalt, kan niet bewaard worden
  haaltOp = true;
  toonKoppeling();
  const zet = (nieuw) => { const nu = lees(KOPPELING); if (nu?.repo === k.repo && nu.sleutel === k.sleutel) schrijf(KOPPELING, { ...nu, ...nieuw }); }; // intussen ontkoppeld? Dan niets
  let fout = '', gedaan = 0;
  try {
    const vorig = alles ? {} : k, { kop, op, nieuw, weg } = await K.watIsNieuw(k, vorig);
    const mis = [];
    if (nieuw.length || weg.length) {
      const ophalen = `Nieuwe caches ophalen… `, bestanden = [];
      for (const b of nieuw) { toost(`${ophalen}${bestanden.length + 1} van ${nieuw.length}`, 0); bestanden.push(await K.haalBestand(k, b.naam)); }
      if (!lees(KOPPELING) || onderweg) { toost('', 0); return ''; }
      const gehad = { ...(alles ? {} : k.bestanden) }, vers = {}, w = huidige();
      const stap = (f) => bestanden.find((g) => g !== f && g.name.toLowerCase() === f.name.toLowerCase().replace(/\.gpx$/, '-wpts.gpx')), samen = new Set(bestanden.map(stap));
      for (const f of bestanden) {
        if (samen.has(f)) { gehad[f.name] = { sha: nieuw.find((b) => b.naam === f.name).sha, codes: [], op }; continue; }
        toost('Je caches worden gelezen…', 0);
        await wachtEven();
        let codes;
        try { codes = await verwerk(f, `"${f.name}"`, stap(f), true); } catch (e) { noteer(`FOUT bij lezen uit de repo: ${e.message}`); }
        if (codes) { vers[f.name] = codes; gedaan++; } else mis.push(f.name);
      }
      const verdwenen = K.verdwenen(k.bestanden || {}, vers, weg);
      if (verdwenen.size) {
        const blijft = (c) => !verdwenen.has(c.code) || c.zelf;
        staat.caches = staat.caches.filter(blijft); staat.apart = staat.apart.filter(blijft);
        for (const code of verdwenen) delete staat.nakijken[code];
      }
      for (const n of weg) delete gehad[n];
      for (const [n, codes] of Object.entries(vers)) gehad[n] = { sha: nieuw.find((b) => b.naam === n).sha, codes, op };
      zoek({ inBeeld: false, vorige: w?.via ? w : null });
      if (!await geschreven) throw Object.assign(new Error(TEWEINIG()), { soort: 'plaats' }); // pas als opgehaald noteren als het bewaard is
      zet({ bestanden: gehad });
      noteer(`Uit de repo: ${gedaan} bestanden, ${verdwenen.size} caches verdwenen, ${staat.caches.length} plekken`);
      if (mis.length) fout = `Deze bestanden uit je repo kon Schatpad niet lezen: ${mis.join(', ')}.`;
      else if (!laatsteFout) toost(`Je caches zijn bijgewerkt: ${tel(staat.caches.length, 'plek', 'plekken') || 'geen plekken'} op de kaart.`, 6000);
    } else if (!vanzelf) toost('Je caches zijn al bij.', 5000);
    zet({ kop: mis.length ? '' : kop, op, gekeken: Date.now(), fout: '', sleutelOp: false });
  } catch (e) {
    const net = e.soort === 'net';
    fout = e.soort ? e.message : 'Er ging iets mis bij het ophalen. Maak onderaan een debugrapport.';
    noteer(`Ophalen uit de repo mislukt: ${e.soort || e.message}`);
    zet(net ? {} : { gekeken: Date.now(), fout, sleutelOp: e.soort === 'sleutel' });
    toost('', 0);
    if (net && vanzelf) fout = '';
  } finally { haaltOp = false; }
  toonKoppeling(fout);
  if (fout) toost(fout, 12000);
  return fout;
}

/** Bij het openen: hoogstens om de zes uur kijken, en zeggen als er al lang niets nieuws kwam. */
async function kijkVanzelf() {
  const k = lees(KOPPELING);
  if (!k?.repo || document.hidden || Date.now() - (k.gekeken || 0) < 6 * 3600e3) return;
  if (await werkBij({ vanzelf: true })) return;
  const nu = lees(KOPPELING);
  if (nu?.op && K.hoeVers(nu.op).oud) toost(K.hoeVers(nu.op).tekst, 12000);
}

function toonKoppeling(fout) {
  const k = lees(KOPPELING), aan = !!k?.repo;
  $('koppelkop').textContent = aan ? 'Gekoppeld met je GitHub-repo' : 'Vanzelf bijwerken uit je eigen GitHub-repo';
  $('koppelform').hidden = aan && !k.sleutelOp;
  if (aan && k.sleutelOp) $('kopprepo').value = k.repo;
  $('koppelstand').hidden = !aan;
  if (!aan) return;
  const slecht = fout || k.fout;
  $('koppeltekst').className = slecht ? 'fout' : '';
  $('koppeltekst').textContent = haaltOp ? 'Schatpad haalt je caches op…' : [slecht, k.op && K.hoeVers(k.op).tekst, `Schatpad kijkt vanzelf in ${k.repo} als je de app opent.`].filter(Boolean).join(' ');
  $('koppelnu').disabled = haaltOp;
}

function knoppenKoppeling() {
  $('koppelform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const repo = K.leesRepo($('kopprepo').value), sleutel = $('koppsleutel').value.trim();
    if (!repo) { $('koppelfout').textContent = 'Vul de repo in als naam/repo.'; return; }
    $('koppelfout').textContent = '';
    const eerder = lees(KOPPELING);
    schrijf(KOPPELING, { ...(eerder?.repo === repo ? eerder : {}), repo, sleutel });
    const fout = await werkBij();
    if (fout && !lees(KOPPELING)?.kop && !lees(KOPPELING)?.bestanden) { // nog niets gelukt: je kunt je invoer verbeteren
      localStorage.removeItem(KOPPELING);
      toonKoppeling();
      $('koppelfout').textContent = fout;
      return;
    }
    $('koppsleutel').value = '';
    if (!fout) $('cachevak').close();
  });
  $('koppelnu').addEventListener('click', () => werkBij({ alles: true }));
  $('koppelweg').addEventListener('click', () => {
    const k = lees(KOPPELING);
    localStorage.removeItem(KOPPELING);
    toonKoppeling();
    $('kopprepo').value = k.repo;
    toost('Ontkoppeld. Je caches blijven op de kaart.', 8000, () => { schrijf(KOPPELING, k); toonKoppeling(); });
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kijkVanzelf(); });
  toonKoppeling();
}

// ---------- Locatie ----------

const magLocatie = 'geolocation' in navigator && isSecureContext && (document.featurePolicy?.allowsFeature('geolocation') ?? true);
let ik, volgt, wachtend = [], laatste = null;

/** Verwerkt een meting. Een ruwe meting vervangt een verse nauwkeurige niet. */
function meting({ coords: c, timestamp }) {
  const op = Math.min(timestamp || Date.now(), Date.now());
  if (laatste && c.accuracy > 2 * laatste.vaag && op - laatste.op < 30000) return;
  laatste = { punt: [c.longitude, c.latitude], vaag: c.accuracy, op };
  const p = [c.latitude, c.longitude];
  ik = ik ? ik.setLatLng(p) : L.circleMarker(p, { pane: 'ik', radius: 8, weight: 3, color: '#fff', fillColor: kleur('aanloop'), fillOpacity: 1, interactive: false }).addTo(kaart);
  wachtend.forEach((w) => w.klaar(laatste.punt));
  wachtend = [];
  if (onderweg) stapOnderweg();
}

/** Gps kost batterij: buiten een wandeling stopt het volgen vanzelf. */
let rustKlok;
function rust(ms = 120000) {
  clearTimeout(rustKlok);
  rustKlok = setTimeout(() => { if (!onderweg) stopVolgen(); }, ms);
}
function stopVolgen() {
  if (volgt !== undefined) navigator.geolocation.clearWatch(volgt);
  volgt = undefined;
}

/** Volgt je nauwkeurig met gps, tot `rust` het stopt. */
function volgNauw() {
  if (volgt !== undefined || (document.hidden && !onderweg)) return; // is de app verborgen, dan zoekt ze verder als je terugkomt
  rust();
  volgt = navigator.geolocation.watchPosition(meting, (fout) => {
    if (onderweg) toonOnderweg(fout.code === 1 ? 'Schatpad mag je locatie niet gebruiken. Zet dat aan in je browser.' : 'Nog geen gps-signaal.');
    const rij = wachtend;
    wachtend = [];
    const leeftijd = laatste ? Date.now() - laatste.op : Infinity;
    // Even geen signaal? Dan volstaat een plaats van hoogstens 2 minuten geleden.
    rij.forEach((w) => (leeftijd < Math.max(w.oud, 120000) ? w.klaar(laatste.punt) : w.mislukt(new Error(['', 'geweigerd', 'geen signaal', 'duurde te lang'][fout.code] || 'onbekend'))));
    if (fout.code === 1 || (!onderweg && leeftijd > 120000)) stopVolgen();
  }, { enableHighAccuracy: true, timeout: 20000 });
}

function zoekLocatie() {
  navigator.geolocation.getCurrentPosition((m) => { meting(m); volgNauw(); }, volgNauw, { enableHighAccuracy: false, maximumAge: 60000, timeout: 4000 });
}

/**
 * Geeft je plaats als [lon, lat]: eerst snel en ruw, daarna loopt de stip op de kaart nauwkeurig mee. Een plaats van hoogstens `oud` ms geleden volstaat.
 * De twee na elkaar, want Chrome laat een ruwe vraag mee op gps wachten zodra er ook een nauwkeurige loopt.
 */
function vraagLocatie(oud = 60000) {
  rust();
  return new Promise((klaar, mislukt) => {
    if (laatste && Date.now() - laatste.op < oud) { klaar(laatste.punt); volgNauw(); return; }
    const vraag = { klaar, mislukt, oud };
    wachtend.push(vraag);
    // Vangnet: wat er ook misloopt, de knop komt weer vrij.
    setTimeout(() => { if (wachtend.includes(vraag)) { wachtend = wachtend.filter((w) => w !== vraag); mislukt(new Error('duurde te lang')); } }, 25000);
    if (laatste) stopVolgen(); // gps liep, maar gaf al een tijd niets: opnieuw beginnen
    if (volgt !== undefined) return;
    zoekLocatie();
  });
}

/** Mocht Schatpad je locatie al gebruiken, dan zoekt het ze ruw bij het openen, zodat ze klaarligt als je op de knop tikt. */
async function warmLocatieOp() {
  if (document.hidden || onderweg || volgt !== undefined || (laatste && Date.now() - laatste.op < 60000)) return;
  try {
    if ((await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return;
    const begin = Date.now();
    navigator.geolocation.getCurrentPosition((m) => { meting(m); noteer(`Locatie vooraf na ${((Date.now() - begin) / 1000).toFixed(1)} s, op ${Math.round(m.coords.accuracy)} m juist`); }, () => {}, { enableHighAccuracy: false, maximumAge: 60000, timeout: 15000 });
  } catch { /* dan pas bij een tik */ }
}

/** Wacht op een meting die goed genoeg is, of geeft na `ms` de laatste. */
async function wachtOp(goed, ms) {
  const tot = Date.now() + ms;
  while (!goed(laatste) && Date.now() < tot) await new Promise((r) => { setTimeout(r, 200); });
  return laatste;
}

/** Komt er kort na een ruwe meting een betere, dan past de weg erheen zich aan. Je wandeling blijft dezelfde. */
async function verfijn(oud) {
  const nieuw = await wachtOp((l) => l.vaag <= 40, 20000);
  if (aanloop !== oud || nieuw.vaag >= oud.vaagEcht * 0.7) return;
  const wegen = S.wegenVanaf(straten, net, nieuw.punt);
  if (wegen.totStraat > 500) return;
  zetPlek({ wegen, vaag: nieuw.vaag > 100 ? nieuw.vaag : 0, vaagEcht: nieuw.vaag, punt: nieuw.punt, op: Date.now() });
  zoek({ inBeeld: false, vorige: lijst[gekozen] });
  noteer(`Locatie verfijnd tot ${Math.round(nieuw.vaag)} m`);
}

/** Berekent op dit toestel de weg van je plek naar het wandelnetwerk en begint daar. */
async function startHier(overPad = false) {
  const opnieuw = overPad === true;
  const knop = $('hier'), zeg = (t) => { $('tip').textContent = t; };
  knop.disabled = true;
  zeg('Je locatie wordt gezocht…');
  const begin = Date.now();
  try {
    await vraagLocatie();
    // Heel ruw? Geef gps nog even. Anders meteen tonen en daarna verfijnen.
    const { punt, vaag } = await wachtOp((l) => l.vaag <= 1500, 8000);
    if (vaag > 1500) { noteer(`Start hier: te onnauwkeurig, ${Math.round(vaag)} m`); zeg(`Je locatie is maar op ${ver(vaag)} juist. Geef je browser je precieze locatie of zet gps aan, en probeer opnieuw.`); return; }
    zeg('Wandelingen in je buurt laden…');
    const begonnen = opnieuw ? await maakPaden(punt) : await startBij(punt);
    if (begonnen === null) { noteer('Start hier: geen paden'); zeg('Schatpad kent geen paden in je buurt. Kies zelf een plek op de kaart.'); return; }
    await stratenRond(punt, begonnen);
    const wegen = S.wegenVanaf(straten, net, punt);
    if (wegen.totStraat > 500) { noteer('Start hier: te ver van een straat'); zeg('Er loopt geen bekende straat of pad in je buurt. Kies zelf een start.'); return; }
    const straat = net.knopen[begonnen].straat, best = wegen.meter.reduce((p, m, i, rij) => (!!net.knopen[i].straat === !!straat && m < (rij[p] ?? Infinity) ? i : p), -1);
    if ((best < 0 || wegen.meter[best] > 4000) && !opnieuw && !straat) { // het netwerk ligt wel dichtbij, maar te voet is het ver om
      if (await maakPaden(punt) !== null) { knop.disabled = false; await startHier(true); return; }
    }
    if (best < 0) { noteer('Start hier: geen weg naar het netwerk'); zeg('Schatpad vindt geen weg te voet naar een wandeling in de buurt. Kies zelf een start.'); return; }
    staat.van = best;
    if (staat.naar === staat.van) staat.naar = null;
    zetPlek({ wegen, vaag: vaag > 100 ? vaag : 0, vaagEcht: vaag, punt, op: Date.now() });
    zoek();
    if (vaag > 40) verfijn(aanloop);
    noteer(`Start hier na ${((Date.now() - begin) / 1000).toFixed(1)} s: ${lijst[0] ? `${lijst[0].aanloop} m tot de wandeling` : 'geen wandeling'}, locatie op ${Math.round(vaag)} m juist`);
  } catch (e) {
    noteer(`Start hier mislukt: ${e.message}`);
    zeg(!laatste || /geweigerd|signaal|lang/.test(e.message) ? 'Je locatie is niet beschikbaar. Kijk of je browser ze mag gebruiken.' : 'De weg kon niet berekend worden. Kijk of je internet hebt en probeer opnieuw.');
  } finally { knop.disabled = false; }
}

async function metLocatie(knop, melding, doe) {
  knop.disabled = true;
  const begin = Date.now(), wacht = setTimeout(() => melding('Je locatie wordt gezocht…'), 300);
  try {
    const p = await vraagLocatie(600000);
    clearTimeout(wacht);
    noteer(`Locatie na ${((Date.now() - begin) / 1000).toFixed(1)} s, op ${Math.round(laatste.vaag)} m juist`);
    melding(''); doe(p);
  } catch (e) { clearTimeout(wacht); noteer(`Locatie niet gekregen${e?.message ? `: ${e.message}` : ''}`); melding('Je locatie is niet beschikbaar. Kijk of je browser ze mag gebruiken.'); }
  knop.disabled = false;
}

/** Zoekbox boven op de kaart: springt naar een plaats, daarna zoek je er wandelingen. */
function zoekBalk() {
  const veld = el('input', { type: 'search', id: 'plaats', placeholder: 'Zoek een plaats', autocomplete: 'off', spellcheck: false, enterKeyHint: 'search', ariaLabel: 'Zoek een plaats op de kaart' });
  const lijstje = el('ul', { id: 'plaatslijst', hidden: true }), stand = el('p', { className: 'weg', role: 'status' }), vorm = el('form', { id: 'zoekbalk', role: 'search' }, veld, lijstje, stand), lijsten = new Map();
  let nr = 0;
  const sluit = () => { nr++; stand.textContent = ''; lijstje.hidden = true; lijstje.replaceChildren(); };
  const zeg = (t) => { lijstje.replaceChildren(el('li', { className: 'zacht', textContent: t })); stand.textContent = t; lijstje.hidden = false; };
  const land = (code) => { try { return code === 'BE' ? '' : new Intl.DisplayNames(['nl'], { type: 'region' }).of(code); } catch { return code; } };
  const ga = (punt, zoom, naam) => {
    sluit();
    veld.value = naam;
    veld.blur();
    kaart.setView([punt[1], punt[0]], zoom, { animate: false });
    noteer('Plaats gezocht');
  };
  const zoekt = async () => {
    const mijn = ++nr, tekst = veld.value.trim(), plek = S.leesPlek(tekst);
    if (plek) { lijstje.replaceChildren(el('li', {}, knopje('Ga naar deze coördinaten', '', () => ga(plek, 15, tekst)))); lijstje.hidden = false; stand.textContent = 'Coördinaten herkend'; return; }
    const naam = lijstVoor(tekst);
    if (!naam) { sluit(); return; }
    if (!lijsten.has(naam)) lijsten.set(naam, haal(`gebieden/namen/${naam}_.json`).catch((e) => { if (/: 404$/.test(e.message)) return []; lijsten.delete(naam); throw e; }));
    let rij;
    try { rij = await lijsten.get(naam); } catch { if (mijn === nr) zeg('Zoeken lukt nu niet. Kijk of je internet hebt.'); return; }
    if (mijn !== nr) return;
    const m = kaart.getCenter(), gevonden = rangschik(rij, tekst, [m.lng, m.lat]);
    if (!gevonden.length) { if (genoeg(tekst)) zeg('Geen plaats gevonden. Straten kent Schatpad niet.'); else sluit(); return; }
    lijstje.replaceChildren(...gevonden.map((p) => el('li', {}, knopje(p.naam, samenMet([p.waar, land(p.land)]), () => ga(p.punt, p.zoom, p.naam)))));
    lijstje.scrollTop = 0;
    lijstje.hidden = false;
    stand.textContent = tel(gevonden.length, 'plaats gevonden', 'plaatsen gevonden');
  };
  const samenMet = (rij) => rij.filter(Boolean).join(', ');
  const knopje = (naam, waar, doe) => { const k = el('button', { type: 'button' }, el('b', { textContent: naam }), ...(waar ? [el('small', { textContent: waar })] : [])); k.addEventListener('click', doe); return k; };
  let klok;
  veld.addEventListener('input', () => { clearTimeout(klok); klok = setTimeout(zoekt, 120); });
  veld.addEventListener('focus', () => { veld.select(); if (veld.value) zoekt(); });
  vorm.addEventListener('submit', async (e) => { e.preventDefault(); clearTimeout(klok); await zoekt(); lijstje.querySelector('button')?.click(); });
  vorm.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { sluit(); veld.blur(); return; }
    const stap = { ArrowDown: 1, ArrowUp: -1 }[e.key], rij = [veld, ...lijstje.querySelectorAll('button')];
    if (!stap || rij.length < 2) return;
    e.preventDefault();
    rij[(rij.indexOf(document.activeElement) + stap + rij.length) % rij.length].focus();
  });
  document.addEventListener('pointerdown', (e) => { if (!vorm.contains(e.target)) sluit(); });
  L.DomEvent.disableClickPropagation(vorm);
  L.DomEvent.disableScrollPropagation(vorm);
  vorm.addEventListener('dblclick', (e) => e.stopPropagation());
  $('kaart').prepend(vorm); // vooraan, zodat je er met Tab meteen bent
}

/** Knop op de kaart die het venster met je geocaches opent; altijd in beeld. */
function cacheKnop() {
  const Caches = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const knop = el('button', { type: 'button', id: 'kaartbestand', title: 'Je geocaches' });
      knop.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
      knop.append('Caches');
      knop.addEventListener('click', () => {
        const { lat, lng } = kaart.getCenter().wrap();
        $('kaartmidden').textContent = alsGraden([lng, lat]); // voor een export van deze streek
        $('cachevak').showModal(); $('cachevak').scrollTop = 0;
      });
      L.DomEvent.disableClickPropagation(knop);
      return knop;
    },
  });
  new Caches().addTo(kaart);
}

/** Zet de kaart op je plaats, en schuift nog één keer bij als er kort daarna een betere meting komt. */
async function naarMij([x, y]) {
  const begin = Date.now();
  let zelf = false;
  const los = () => { zelf = true; };
  kaart.setView([y, x], Math.max(kaart.getZoom(), 16));
  kaart.once('dragstart', los);
  const schuif = ({ punt, op, vaag }) => {
    const ver = S.afstand(punt, [x, y]);
    if (zelf || onderweg || op <= begin || ver <= 25 || ver <= vaag) return;
    [x, y] = punt;
    kaart.panTo([y, x]);
  };
  // Ben je intussen verder, dan telt ook een ruwe meting meteen; daarna nog één keer als ze nauwkeurig is.
  schuif(await wachtOp((l) => l.op > begin && (l.vaag <= 40 || S.afstand(l.punt, [x, y]) > l.vaag), 15000));
  const { op, vaag } = await wachtOp((l) => l.op > begin && l.vaag <= 40, begin + 15000 - Date.now());
  schuif(laatste);
  kaart.off('dragstart', los);
  if (op > begin) noteer(`Locatie verfijnd tot ${Math.round(vaag)} m`);
}

function locatieKnoppen() {
  const Centreer = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const knop = el('button', { type: 'button', id: 'centreer', title: 'Centreer op mijn locatie', ariaLabel: 'Centreer op mijn locatie' });
      knop.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>';
      const melding = el('span', { id: 'kaartmelding', role: 'status' });
      let weg;
      const toon = (t) => { melding.textContent = t; clearTimeout(weg); if (t && !t.endsWith('…')) weg = setTimeout(() => { melding.textContent = ''; }, 6000); };
      knop.addEventListener('click', () => metLocatie(knop, toon, (p) => { if (onderweg) onderweg.volgt = true; naarMij(p); }));
      const vak = el('div', { className: 'centreervak' }, melding, knop);
      L.DomEvent.disableClickPropagation(vak);
      return vak;
    },
  });
  new Centreer().addTo(kaart);
  $('hier').hidden = false;
  $('hier').addEventListener('click', startHier);
}

// ---------- Onderweg ----------

let onderweg = null; // { stand, caches, volgt, buiten, dichtbij, slot }

function zetRoute(eerder) {
  const w = huidige(), route = S.maakRoute(net, w);
  onderweg.keer = !!eerder?.keer;
  onderweg.stand = eerder?.stand?.op ? { ...eerder.stand, meter: 0, kwijt: 3, route: eerder.keer ? S.keerOm(route) : route } : null; // kwijt: je kunt intussen doorgelopen zijn
  onderweg.route = route;
  onderweg.buiten = 0;
  onderweg.wandeling = { ...keuzeVan(w), soort: staat.soort, van: plekVan('van'), naar: plekVan('naar') };
  schrijf(ONDERWEG, { begonnen: onderweg.begonnen, wandeling: onderweg.wandeling, keer: onderweg.keer, geteld: onderweg.geteld, stand: eerder?.stand });
  legCaches();
  if (laatste) stapOnderweg();
}

/** Waar langs de route elke cache ligt; opnieuw bij een andere looprichting. */
function legCaches() {
  const w = huidige(), route = onderweg.stand?.route || onderweg.route;
  onderweg.caches = S.cachesLangs(route.lijn, [...w.caches, ...w.extra].map((i) => staat.caches[i]).filter((c) => c.soort !== 'uitzicht'), Infinity);
}

async function houdSchermAan() {
  try { if (onderweg && !document.hidden) onderweg.slot = await navigator.wakeLock?.request('screen'); } catch { /* dan dooft het scherm gewoon */ }
}

function startWandeling(verder = null) {
  if (!huidige()) return;
  onderweg = { volgt: true, buiten: 0, dichtbij: new Set(), gemeld: new Set(), over: new Set(), geteld: !!verder?.geteld, begonnen: verder?.begonnen || Date.now() };
  if (!history.state?.onderweg) history.pushState({ onderweg: true }, ''); // de terugknop stopt de wandeling
  scrollTo(0, 0);
  document.body.classList.add('onderweg');
  $('onderweg').hidden = false;
  kaart.invalidateSize();
  zetRoute(verder);
  toonOnderweg();
  houdSchermAan();
  clearTimeout(rustKlok);
  vraagLocatie().catch(() => {});
  $('zoekhier').hidden = true;
  // Leg de kaart van de hele wandeling klaar, voor als je onderweg geen internet hebt.
  T.tegelsVoor(omhels(S.lijnVan(net, huidige()), 300)).slice(0, 80).forEach(([x, y]) => T.haalTegel(T.DIEPST, x, y).catch(() => {}));
  noteer(verder ? 'Wandeling hervat' : 'Wandeling gestart');
}

function stopWandeling() {
  if (!onderweg) return;
  onderweg.slot?.release().catch(() => {});
  onderweg = null;
  localStorage.removeItem(ONDERWEG);
  document.body.classList.remove('onderweg');
  $('onderweg').hidden = true;
  $('toost').textContent = '';
  kaart.invalidateSize();
  toonLijst();
  tekenRoute(true);
  rust(1000);
  noteer('Wandeling gestopt');
  openLink();
}

const tril = (patroon) => { try { navigator.vibrate?.(patroon); } catch { /* geen trilmotor */ } };

/** Bij elke nieuwe meting: waar ben je op de route, en wat komt er nu. */
function stapOnderweg() {
  const o = onderweg, { punt, vaag } = laatste;
  const mee = () => { if (onderweg?.volgt) kaart.setView([laatste.punt[1], laatste.punt[0]], Math.max(kaart.getZoom(), 16), { animate: false }); };
  if (kaart._animatingZoom) kaart.once('zoomend', () => setTimeout(mee)); else mee(); // anders springt de kaart na het zoomen terug
  if (vaag > 100) { toonOnderweg(`Je locatie is maar op ${ver(vaag)} juist. Even wachten op een beter signaal.`); return; }
  o.stand = S.volg(o.stand?.route || o.route, o.stand, punt);
  if (o.stand.gedraaid) { o.keer = !o.keer; legCaches(); toost('Je loopt de andere kant op. Schatpad draait mee.', 6000); }
  bewaarStand();
  // Van de route: pas na drie metingen, met een marge voor onnauwkeurige gps.
  // Vlak bij een cache hoort dat zo.
  const buiten = o.stand.op && o.stand.meter > 40 + vaag && !o.caches.some((k) => !o.over.has(k.code) && S.afstand(punt, k.punt) < Math.max(100, k.meter + 20));
  o.buiten = buiten ? o.buiten + 1 : 0;
  if (o.buiten === 3) { tril([300, 150, 300]); noteer('Van de route'); }
  const [c] = o.caches.filter((k) => !staat.log[k.code] && !o.over.has(k.code)).map((k) => ({ code: k.code, m: S.afstand(punt, k.punt) })).sort((a, b) => a.m - b.m);
  if (c?.m < BIJ) {
    o.bij = c.code;
    if (!o.dichtbij.has(c.code)) { o.dichtbij.add(c.code); tril(200); }
  }
  // Ligt de cache naast het pad, dan trilt het waar je er het dichtst bij bent.
  const naast = o.stand.op && !buiten && o.caches.find((k) => k.meter > BIJ - 5 && !staat.log[k.code] && !o.over.has(k.code) && !o.dichtbij.has(k.code) && !o.gemeld.has(k.code) && Math.abs(S.nogTot(o.stand, k.langs)) < 25);
  if (naast && !(c?.m < BIJ)) { o.gemeld.add(naast.code); o.bij = naast.code; tril(200); }
  toonOnderweg();
}

const BIJ = 40; // zo dicht bij een cache ben je er
function bewaarStand() {
  const { begonnen, wandeling, keer, geteld, stand: { langs, gelopen, top, op, begin } } = onderweg;
  schrijf(ONDERWEG, { begonnen, wandeling, keer: !!keer, geteld: !!geteld, stand: { langs, gelopen, top, op, begin } });
}

function volgendeCache() {
  const { stand, caches: rij = [], route, bij, over } = onderweg, open = rij.filter((c) => !staat.log[c.code] && !over.has(c.code));
  const hier = open.find((c) => c.code === bij); // waar je net was, blijft staan tot je hem logt, overslaat of verder bent: 300 m, of 150 m als je er enkel langs kwam
  if (hier && laatste && S.afstand(laatste.punt, hier.punt) < (onderweg.dichtbij.has(bij) ? 300 : Math.max(150, hier.meter + 80))) return hier;
  if (!stand?.op) return open[0];
  const rest = stand.route.rond ? route.lengte - stand.gelopen : Infinity;
  return open.map((c) => ({ c, m: S.nogTot(stand, c.langs) })).filter(({ m }) => m > -80 && m < rest + 40).sort((a, b) => a.m - b.m)[0]?.c;
}

function toonOnderweg(melding = '') {
  const { stand, route, buiten } = onderweg, knopen = (stand?.route || route).knopen;
  const op = stand?.op, gelopen = Math.max(0, stand?.gelopen || 0), gewandeld = Math.max(0, gelopen - (stand?.begin || 0)), klaar = op && gelopen > route.lengte - 30 && gewandeld > 200;
  const doel = !op ? knopen[0] : knopen.map((k) => ({ ...k, m: S.nogTot(stand, k.langs) })).filter((k) => k.m > 12).sort((a, b) => a.m - b.m)[0] || knopen.at(-1);
  const { nr, eigen } = net.knopen[doel.i];
  $('owbord').textContent = klaar ? '✓' : nr || (eigen !== undefined ? '◆' : '');
  $('owbord').className = `bord ${klaar || nr ? '' : eigen !== undefined ? 'eigen' : 'leeg'}`;
  const gevonden = huidige() ? onderweg.caches.filter((c) => staat.log[c.code] && Date.parse(staat.log[c.code].op) >= onderweg.begonnen).length : 0;
  $('owafstand').textContent = klaar ? 'Je bent er!' : !stand ? 'Zoekt je locatie…' : op ? ver(doel.m ?? 0) : ver(stand.meter);
  $('owrest').textContent = klaar ? `${km(gewandeld)} km gewandeld${gevonden ? `, ${tel(gevonden, 'cache', 'caches')} gevonden` : ''}`
    : !stand ? `Wandeling van ${km(route.lengte)} km` : !op ? 'tot je wandeling, in vogelvlucht'
      : `tot ${nr ? `knooppunt ${nr}` : eigen !== undefined ? 'de cache' : 'de splitsing zonder nummer'}. Nog ${km(Math.max(0, route.lengte - gelopen))} km.`;
  if (op && !klaar && net.knopen[doel.i].straat) { $('owafstand').textContent = ver(Math.max(0, route.lengte - gelopen)); $('owrest').textContent = 'te gaan. Volg de rode lijn, er staan geen bordjes.'; }
  const van = op && buiten >= 3, weg = !klaar && stand && laatste && (van || !op) && stand.terugpunt ? S.richting(laatste.punt, stand.terugpunt) : null;
  if (weg) {
    const pijl = el('span', { textContent: '↑' });
    pijl.style.rotate = `${Math.round(weg.graden)}deg`;
    $('owbord').replaceChildren(pijl);
    $('owbord').className = 'bord';
    $('owafstand').textContent = ver(stand.meter);
    $('owrest').textContent = `${van ? 'terug naar' : 'tot'} je route, naar het ${weg.woord}`;
  }
  $('owmelding').textContent = melding || (van ? 'Je bent van de route.' : '');
  $('owmelding').className = van && !melding ? 'let' : '';
  const c = klaar ? null : volgendeCache();
  $('owcache').hidden = !c;
  if (c) {
    const m = laatste && stand ? S.afstand(laatste.punt, c.punt) : null;
    $('owcachenaam').replaceChildren(c.naam, el('small', { textContent: samen([c.soort !== 'doosje' && SOORT[c.soort], m === null ? 'eerste cache' : m < 30 ? 'hier vlakbij' : `${ver(m)} naar het ${S.richting(laatste.punt, c.punt).woord}`]) }));
    const daar = onderweg.bij === c.code && m < 300;
    $('owgevonden').hidden = !daar;
    $('owover').hidden = !daar || m < BIJ;
    if (daar && !melding && !van && onderweg.gemeld.has(c.code) && !onderweg.dichtbij.has(c.code) && stand.meter < 30 && Math.abs(S.nogTot(stand, c.langs)) < 50) $('owmelding').textContent = 'Hier ben je het dichtst bij de cache.';
    $('owgevonden').ariaLabel = `${c.naam}: markeer als gevonden`;
  }
  onderweg.nu = c;
  if (klaar && !onderweg.geteld) {
    onderweg.geteld = true;
    bewaarStand();
    tril([200, 100, 200]);
    if (gewandeld > 0.6 * route.lengte) onthoud(huidige(), true); // halverwege instappen telt niet als gedaan
    noteer('Wandeling klaar');
  }
}

function knoppenOnderweg() {
  $('owstop').addEventListener('click', () => history.back());
  addEventListener('popstate', () => { if (onderweg && !history.state?.onderweg) stopWandeling(); });
  $('owcachenaam').addEventListener('click', () => toonCache(staat.caches.find((c) => c.code === onderweg.nu.code)));
  $('owgevonden').addEventListener('click', () => {
    const c = onderweg.nu;
    staat.log[c.code] = { naam: c.naam, op: new Date().toISOString() };
    herteken(null, c);
    noteer('Cache gelogd onderweg');
    toost(`${c.naam} staat in je logboek.`, 8000, () => { delete staat.log[c.code]; herteken(null, c); });
  });
  $('owover').addEventListener('click', () => { onderweg.over.add(onderweg.nu.code); toonOnderweg(); });
  document.addEventListener('visibilitychange', houdSchermAan);
}

// ---------- Debugrapport ----------

let feedback = '';
async function toonRapport() {
  const verslag = await maakRapport([
    `Caches op de kaart: ${staat.caches.length}, in het logboek: ${Object.keys(staat.log).length}`,
    `Opslag: ${Math.round(JSON.stringify(staat).length / 1024)} kB`,
    `Eigen repo: ${lees(KOPPELING)?.repo ? 'gekoppeld' : 'nee'}, databank: ${leesfout ? 'niet te lezen' : databank ? 'ja' : 'nee'}`,
    `Laatste import: ${staat.import || 'geen'}`,
  ]);
  const vak = el('textarea', { id: 'rapporttekst', readOnly: true, value: verslag, rows: 14, ariaLabel: 'Inhoud van het debugrapport' });
  const stuur = link('Versturen via GitHub', '', 'knop vol');
  const veld = el('textarea', { id: 'feedback', rows: 4, value: feedback, placeholder: 'Bijvoorbeeld: ik tikte op … en verwachtte …' });
  const vul = () => { feedback = veld.value; vak.value = feedback.trim() ? `Feedback:\n${feedback.trim()}\n\n${verslag}` : verslag; stuur.href = meldLink(feedback, verslag); };
  veld.addEventListener('input', vul);
  vul();
  const melding = el('span', { role: 'status' });
  const kopie = el('button', { type: 'button', textContent: 'Kopiëren' });
  kopie.addEventListener('click', async () => {
    vak.select();
    try { await navigator.clipboard.writeText(vak.value); melding.textContent = 'Gekopieerd.'; }
    catch { melding.textContent = document.execCommand('copy') ? 'Gekopieerd.' : 'Kopieer de geselecteerde tekst zelf.'; }
  });
  const rij = el('div', { className: 'rij' }, stuur, kopie);
  if (navigator.canShare?.({ text: verslag })) {
    const deel = el('button', { type: 'button', textContent: 'Delen' });
    deel.addEventListener('click', () => navigator.share({ text: vak.value }).catch(() => {}));
    rij.append(deel);
  }
  rij.append(melding);
  $('cachenaam').textContent = 'Debugrapport';
  $('cacheinhoud').replaceChildren(
    el('label', { htmlFor: 'feedback', textContent: 'Wat ging er mis, of wat kan beter?' }), veld,
    el('p', { className: 'zacht', textContent: `GitHub opent met je melding al ingevuld. Daar bevestig je ze. Je moet er ingelogd zijn. ${MELDING.openbaar ? 'Let op: iedereen kan je melding lezen, met je GitHub-naam erbij.' : 'De melding komt in de private repo.'}` }), rij,
    el('p', { className: 'zacht', textContent: 'Hieronder zie je alles wat je verstuurt. Bij een lange melding vallen de oudste handelingen weg. Je locatie, je bestand, de namen van caches en je startpunt zitten er niet in, wel hoe ver je van de wandeling was. Schatpad verstuurt niets vanzelf.' }), vak);
  $('cachevenster').showModal();
  $('cachevenster').scrollTop = 0;
}

// ---------- Start ----------

async function start() {
  noteer('Schatpad geopend');
  $('rapport').addEventListener('click', toonRapport);
  belevingen = (await haal('data/belevingen.json').catch(() => [])).filter((b) => /^https:\/\//.test(b.url));
  await vanOudeVersie();
  $('meeste').addEventListener('click', zoekBesten);
  for (const r of document.querySelectorAll('[name=soort]')) {
    r.checked = r.value === staat.soort;
    r.addEventListener('change', () => { staat.soort = r.value; zoek(); });
  }
  for (const r of document.querySelectorAll('[name=km]')) {
    r.addEventListener('change', () => { staat.km = r.value; zoek(); });
  }
  for (const id of ['van', 'naar']) {
    $(id).addEventListener('change', () => { if ($(id).value !== '') { if (id === 'van') zetPlek(null); staat[id] = Number($(id).value); zoek(); } });
  }
  for (const id of ['kmvan', 'kmtot']) {
    $(id).addEventListener('focus', () => setTimeout(() => $(id).select())); // meteen overtypen
    $(id).addEventListener('change', () => {
      let van = Number($('kmvan').value), tot = Number($('kmtot').value);
      if (!van || !tot) { vulPunten(); return; }
      const grens = (k) => Math.round(Math.min(30, Math.max(0.5, k)) * 10) / 10;
      van = grens(van); tot = grens(tot);
      if (tot <= van) { if (id === 'kmvan') { tot = grens(van + 2); van = Math.min(van, tot - 0.5); } else van = Math.max(0.5, tot - 2); }
      if (tot <= van) tot = van + 0.5;
      staat.km = `${van}-${tot}`;
      zoek();
    });
  }
  $('volgorde').value = staat.volgorde;
  $('volgorde').addEventListener('change', () => { staat.volgorde = $('volgorde').value; zoek(); });
  $('marge').value = String(staat.marge);
  $('marge').addEventListener('change', () => { staat.marge = Number($('marge').value); zoek({ inBeeld: false, vorige: lijst[gekozen]?.via ? lijst[gekozen] : null }); });
  $('bestand').addEventListener('change', (e) => importeerAlle(e.target.files));
  $('bestand').addEventListener('click', (e) => { e.target.value = ''; }); // zo kun je hetzelfde bestand opnieuw kiezen
  $('wis').addEventListener('click', () => { const { caches, apart, nakijken, geweigerd, overgeslagen } = staat, w = lijst[gekozen];
    staat.caches = []; staat.apart = []; staat.nakijken = {}; staat.geweigerd = {}; staat.overgeslagen = ''; noteer('Caches gewist'); zoek({ inBeeld: false, vorige: w });
    toost(`Je caches zijn gewist. Je logboek en oplossingen blijven.${lees(KOPPELING)?.repo ? ' Nieuwe bestanden uit je repo komen er wel weer bij, tot je ontkoppelt.' : ''}`, 8000, () => { Object.assign(staat, { caches, apart, nakijken, geweigerd, overgeslagen }); zoek({ inBeeld: false, vorige: w }); });
  });
  knoppenKoppeling();
  $('naarnakijken').addEventListener('click', () => { $('nakijkvak').open = true; $('nakijkvak').scrollIntoView({ block: 'start' }); $('nakijkkop').focus(); });
  $('terugnaar').addEventListener('click', naarEigen);
  for (const [id, naam] of [['fmoeilijk', 'moeilijk'], ['fterrein', 'terrein'], ['fgroot', 'groot']]) {
    $(id).value = String(staat.filter[naam] || 0);
    $(id).addEventListener('change', () => {
      staat.filter = { ...staat.filter, [naam]: Number($(id).value) };
      filter();
      zoek({ inBeeld: false, vorige: huidige() });
      noteer('Filter gewijzigd');
    });
  }
  $('meer').addEventListener('click', () => { getoond += 12; toonLijst(); });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); importeerAlle(e.dataTransfer.files); });
  for (const [v, knop] of [['cachevenster', 'sluit'], ['cachevak', 'cachesluit']]) {
    $(knop).addEventListener('click', () => $(v).close());
    $(v).addEventListener('close', () => document.body.append($('toost')));
    $(v).addEventListener('click', (e) => { if (e.target === $(v)) $(v).close(); }); // naast het venster tikken sluit het ook
  }
  $('logbewaar').addEventListener('click', async () => {
    try { await opslaan('schatpad-logboek.json', JSON.stringify({ schatpadLogboek: staat.log, oplossingen: staat.oplossingen, wandelingen: staat.wandelingen }, null, 1)); $('logmelding').textContent = ''; }
    catch { $('logmelding').textContent = 'Het logboek is niet bewaard.'; }
  });
  $('keuze').addEventListener('submit', (e) => e.preventDefault());

  const thuis = Array.isArray(start0.van) ? start0.van : null;
  tekenKaart(thuis || OVERZICHT, thuis ? 13 : 7);
  cacheKnop();
  zoekBalk();
  $('zoekhier').addEventListener('click', zoekHier);
  $('welbordjes').addEventListener('click', () => { if (aanloop) { startHier(); return; } const i = bordjesBijStart(); if (i !== null) zetPunt('van', i); });
  $('overpaden').addEventListener('click', async () => {
    if (aanloop) { startHier(true); return; }
    const i = await maakPaden(net.knopen[staat.van].punt).catch(() => undefined);
    if (i === undefined) toost('De paden konden niet geladen worden. Kijk of je internet hebt.', 8000); else if (i === null) toost('Ook over gewone paden vindt Schatpad hier niets.', 8000); else zetPunt('van', i);
  });
  $('nogstart').hidden = !!thuis;
  try { await laad(thuis ? rondom(thuis, bereikVan()) : [0, 0, 0, 0]); } catch (e) {
    noteer(`FOUT bij laden: ${e.message}`);
    toost('De wandelroutes konden niet geladen worden. Kijk of je internet hebt.', 12000, () => location.reload(), 'Opnieuw');
  }
  if (magLocatie) { locatieKnoppen(); knoppenOnderweg(); warmLocatieOp(); document.addEventListener('visibilitychange', () => { if (document.hidden && !onderweg) stopVolgen(); else if (wachtend.length) zoekLocatie(); else warmLocatieOp(); }); }
  const opnieuw = () => kleurKaart();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', opnieuw);
  new MutationObserver(opnieuw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  // Welke knoop je de vorige keer koos, of het pad als daar geen bewegwijzerde route lag.
  for (const id of ['van', 'naar']) {
    if (!Array.isArray(start0[id])) continue;
    const pad = !!start0[id][2];
    if (pad && id === 'van') await maakPaden(start0[id]).catch(() => null);
    const { knoop, meter } = S.dichtsteKnoop(net, start0[id], (k) => !!k.straat === pad);
    staat[id] = meter < 500 ? knoop : null;
  }
  const plek = lees(EIGENPLEK, sessionStorage); // na herladen, zolang de app niet gesloten was
  if (plek && Date.now() - plek.op < 4 * 3600e3) {
    try {
      await stratenRond(plek.punt, staat.van);
      aanloop = { ...plek, wegen: S.wegenVanaf(straten, net, plek.punt) };
    } catch { /* dan zonder de weg erheen */ }
  }
  if (leesfout) toost(TEWEINIG(), 0);
  if (kwijt) {
    noteer('Databank is leeg');
    const k = lees(KOPPELING);
    if (k?.repo) schrijf(KOPPELING, { ...k, kop: '', bestanden: {}, gekeken: 0 }); // alles opnieuw ophalen
    toost(`Je browser heeft je caches gewist.${k?.repo ? ' Schatpad haalt ze opnieuw op.' : ' Voeg je cachebestand opnieuw toe.'} Je logboek staat er nog.`, 12000);
    localStorage.removeItem(WAAR);
  }
  addEventListener('storage', (e) => { if (e.key === OPSLAG || e.key === STEMPEL) leesOpnieuw(); });
  addEventListener('pageshow', (e) => { if (e.persisted) leesOpnieuw(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) leesOpnieuw(); });
  if (nietOplosbaar) toost(`${nietOplosbaar === 1 ? 'Eén Mystery is' : `${nietOplosbaar} Mystery's zijn`} van de kaart gehaald: die los je niet ter plaatse op.`, 12000);
  const keuze = hervat || lees(KEUZE);
  let vorige = keuze?.code ? await vindCode(keuze.code).catch(() => null) : null;
  const eind = vorige && [vorige.knopen[0], vorige.knopen.at(-1)], vast = vorige && net.knopen[eind[0]].vast;
  if (vast && (staat.soort === 'ab') === (eind[0] !== eind[1])) { // over paden: de knopen van de bewaarde lijn zelf
    if (staat.soort === 'ab') { if (Array.isArray(start0.naar) && S.afstand(start0.naar, net.knopen[eind[1]].punt) < 25) [staat.van, staat.naar] = eind; } else staat.van ??= eind[0];
  }
  const past = vorige && staat.van !== null && (staat.soort === 'ab' ? vorige.knopen[0] === staat.van && vorige.knopen.at(-1) === staat.naar : vorige.knopen[0] === vorige.knopen.at(-1));
  if (past && keuze.via?.length) {
    try {
      const via = viaIn(keuze.via, keuze.code);
      if (viaPunten(via).length) await haalStraten(viaPunten(via), vorige);
      vorige = S.metVia(net, straten, vorige, via, verlies()) || vorige;
    } catch { /* dan het voorstel zonder je toevoegingen */ }
  }
  zoek({ inBeeld: staat.van !== null, vorige: past ? vorige : null });
  const bezig = lees(ONDERWEG);
  if (magLocatie && past && Date.now() - bezig?.begonnen < 8 * 3600e3) startWandeling(bezig);
  await openLink();
  addEventListener('hashchange', openLink);
  if (alsApp) await ontvangGedeeld();
  if (magLocatie && !onderweg && !bezig) naarOmgeving();
  kijkVanzelf();
}

const OVERZICHT = [4.7, 50.8]; // waar de kaart opent zolang Schatpad niet weet waar je bent

/** Mag Schatpad je locatie gebruiken en ben je ergens anders dan de vorige keer, dan begint het waar je nu bent. */
async function naarOmgeving() {
  const oud = staat.van === null ? null : net.knopen[staat.van].punt;
  if (!oud && start0.van !== null) return; // je start van de vorige keer kon nu niet laden; die blijft staan
  try {
    if ((await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return;
    if (oud && Date.now() - (start0.op || 0) < 6 * 3600e3) return; // je was net nog bezig
    const tot = Date.now() + 15000;
    while (!laatste && Date.now() < tot) await new Promise((r) => { setTimeout(r, 300); });
    if (!laatste || onderweg || (staat.van === null ? null : net.knopen[staat.van].punt) !== oud) return;
    if (oud && S.afstand(oud, laatste.punt) < 15000) return;
    noteer('Andere streek dan de vorige keer');
    await startHier();
  } catch { /* dan kies je zelf */ }
}

/** Tot versie .25 bewaarde Schatpad nummers van het netwerk aan de Westkust. Die worden één keer omgezet naar plaatsen. */
async function vanOudeVersie() {
  const keuze = lees(KEUZE);
  if (!Number.isInteger(start0.van) && !Number.isInteger(start0.naar) && !Array.isArray(keuze?.knopen)) return;
  try {
    const oud = S.maakNetwerk(await haal('data/netwerk.json'));
    for (const id of ['van', 'naar']) if (Number.isInteger(start0[id])) start0[id] = oud.knopen[start0[id]]?.punt ?? null;
    if (Array.isArray(keuze?.knopen)) schrijf(KEUZE, { code: S.naarCode(oud, keuze), via: (keuze.via || []).map((v) => (v.knoop === undefined ? v : { bij: oud.knopen[v.knoop]?.punt, op: v.op })) });
    const terugNaar = staat.terugNaar;
    if (terugNaar?.via) terugNaar.via = terugNaar.via.map((v) => (v.knoop === undefined ? v : { bij: oud.knopen[v.knoop]?.punt, op: v.op }));
  } catch { /* geen internet: de oude nummers blijven bewaard tot het omzetten wel lukt */ }
}

// ---------- Als app op je telefoon ----------

// Alleen op een eigen webadres: claude.ai laat dit niet toe. Dan kan een app zoals c:geo een bestand rechtstreeks delen met Schatpad.
const alsApp = !window.claude && 'serviceWorker' in navigator && isSecureContext && 'caches' in window;
if (alsApp) {
  document.head.append(el('link', { rel: 'manifest', href: 'manifest.webmanifest' }));
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) bewaarEerste();
    if (had) toost('Er is een nieuwe versie van Schatpad.', 20000, () => location.reload(), 'Nu openen');
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {}); });
  navigator.serviceWorker.register('sw.js').catch((e) => noteer(`FOUT bij installeren: ${e.message}`));
}

/** Wat bij het allereerste bezoek al geladen was voor sw.js meeluisterde, wordt nog eens gevraagd. Zo staat het op je toestel. */
function bewaarEerste() {
  const nu = performance.now();
  const kijk = new PerformanceObserver((rij) => {
    for (const { name, startTime } of rij.getEntries()) if (startTime < nu && (name.includes('/gebieden/') || name.startsWith('https://tiles.openfreemap.org/'))) fetch(name).catch(() => {});
  });
  kijk.observe({ type: 'resource', buffered: true });
  setTimeout(() => kijk.disconnect(), 60000);
}

async function ontvangGedeeld() {
  if (location.search !== '?gedeeld') return;
  history.replaceState(null, '', location.pathname);
  noteer('Gedeeld bestand ontvangen');
  try {
    const la = await caches.open('schatpad-gedeeld'), r = await la.match('bestand');
    if (!r) throw new Error('leeg');
    const naam = decodeURIComponent(r.headers.get('x-naam') || 'gedeeld.gpx');
    await importeer(new File([await r.blob()], naam));
    await la.delete('bestand');
  } catch (e) { noteer(`FOUT bij delen: ${e.message}`); toonCaches('Het gedeelde bestand kwam niet aan. Kies het zelf met de knop Caches.'); }
}

start();
