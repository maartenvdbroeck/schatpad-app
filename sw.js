// Laat Schatpad werken zonder internet, en ontvangt een bestand dat je vanuit een andere app, zoals c:geo, deelt.
// Je bestand blijft op je toestel: het wordt hier opgevangen en gaat nooit naar een server.
const VERSIE = 'a95dc0d226'; // scripts/maak_openbaar.mjs vult dit en de lijst in; 'dev' bewaart niets
const BESTANDEN = ["app.css","app.js","bewaarplek.js","data/belevingen.json","icoon/192.png","icoon/512.png","index.html","koppeling.js","manifest.webmanifest","plaatsen.js","rapport.js","tegels.js","vendor/leaflet.css","vendor/leaflet.js","vendor/overpass-latin-400-normal.woff2","vendor/overpass-latin-700-normal.woff2","wandelingen.js"];
const LA = `schatpad-app-${VERSIE}`;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  // Alles of niets: zo lopen oude en nieuwe bestanden nooit door elkaar.
  if (VERSIE !== 'dev') e.waitUntil(caches.open(LA).then((la) => Promise.all(BESTANDEN.map(async (pad) => {
    const r = await fetch(`${pad}?v=${VERSIE}`, { cache: 'reload' });
    if (!r.ok) throw new Error(`${pad}: ${r.status}`);
    await la.put(pad, r);
  }))));
});

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const naam of await caches.keys()) if (naam.startsWith('schatpad-app-') && naam !== LA) await caches.delete(naam);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/delen')) { e.respondWith(ontvang(e.request)); return; }
  if (VERSIE !== 'dev' && e.request.method === 'GET' && url.hostname === 'tiles.openfreemap.org') { e.respondWith(kaartdeel(e, url)); return; }
  if (VERSIE !== 'dev' && e.request.method === 'GET' && url.href.startsWith(`${self.registration.scope}gebieden/`)) { e.respondWith(gebied(e)); return; }
  if (VERSIE === 'dev' || e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const pad = url.pathname.slice(new URL(self.registration.scope).pathname.length) || 'index.html';
    return (await (await caches.open(LA)).match(pad)) || fetch(e.request);
  })());
});

const KAART = 'schatpad-kaart', GEBIEDEN = 'schatpad-gebieden', MEEST = 1500; // stukken kaart; ongeveer 60 MB

/** Een stuk kaart dat je al eens zag, komt van je toestel. Zo blijft de kaart werken zonder internet en laadt ze snel. */
async function kaartdeel(e, url) {
  const la = await caches.open(KAART), deel = url.pathname.match(/\d+\/\d+\/\d+\.pbf$/)?.[0];
  if (!deel) { // waar de kaart van deze week staat
    try { const r = await fetch(e.request); if (r.ok) e.waitUntil(la.put('adres', r.clone())); return r; } catch { return (await la.match('adres')) || Response.error(); }
  }
  const al = await la.match(deel);
  if (al && Date.now() - Date.parse(al.headers.get('date') || 0) < 60 * 864e5) return al;
  try {
    const r = await fetch(e.request);
    if (r.ok) e.waitUntil(la.put(deel, r.clone()).then(async () => {
      if (Math.random() > 0.02) return;
      const alle = await la.keys(); // de oudste eerst
      for (const k of alle.slice(0, Math.max(0, alle.length - MEEST))) if (!k.url.endsWith('adres')) await la.delete(k);
    }).catch(() => {}));
    return r;
  } catch { return al || Response.error(); }
}

/** Wandelroutes: meteen die van je toestel, en intussen de nieuwste ophalen voor de volgende keer. */
async function gebied(e) {
  const la = await caches.open(GEBIEDEN), al = await la.match(e.request);
  const nieuw = fetch(e.request).then((r) => { if (r.ok) e.waitUntil(la.put(e.request, r.clone()).catch(() => {})); return r; });
  if (!al) return nieuw;
  e.waitUntil(nieuw.catch(() => {}));
  return al;
}

async function ontvang(verzoek) {
  try {
    const bestand = (await verzoek.formData()).get('bestand');
    if (bestand instanceof File) {
      const la = await caches.open('schatpad-gedeeld');
      await la.put('bestand', new Response(bestand, { headers: { 'x-naam': encodeURIComponent(bestand.name) } }));
    }
  } catch { /* de app meldt zelf dat er niets aankwam */ }
  return Response.redirect('./?gedeeld', 303);
}
