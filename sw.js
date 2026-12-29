// Laat Schatpad werken zonder internet, en ontvangt een bestand dat je vanuit een andere app, zoals c:geo, deelt.
// Je bestand blijft op je toestel: het wordt hier opgevangen en gaat nooit naar een server.
const VERSIE = 'cdd696b394'; // scripts/maak_openbaar.mjs vult dit en de lijst in; 'dev' bewaart niets
const BESTANDEN = ["app.css","app.js","data/belevingen.json","data/hoogtes.json","data/kaart.json","data/netwerk.json","data/plekken.json","data/straten.json","icoon/192.png","icoon/512.png","index.html","manifest.webmanifest","rapport.js","vendor/leaflet.css","vendor/leaflet.js","vendor/overpass-latin-400-normal.woff2","vendor/overpass-latin-700-normal.woff2","wandelingen.js"];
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
  if (VERSIE === 'dev' || e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const pad = url.pathname.slice(new URL(self.registration.scope).pathname.length) || 'index.html';
    return (await (await caches.open(LA)).match(pad)) || fetch(e.request);
  })());
});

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
