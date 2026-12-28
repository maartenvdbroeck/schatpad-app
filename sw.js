// Ontvangt een bestand dat je vanuit een andere app, zoals c:geo, met Schatpad deelt.
// Het bestand blijft op je toestel: het wordt hier opgevangen en gaat nooit naar een server.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'POST' || !url.pathname.endsWith('/delen')) return;
  e.respondWith((async () => {
    try {
      const bestand = (await e.request.formData()).get('bestand');
      if (bestand instanceof File) {
        const la = await caches.open('schatpad-gedeeld');
        await la.put('bestand', new Response(bestand, { headers: { 'x-naam': encodeURIComponent(bestand.name) } }));
      }
    } catch { /* de app meldt zelf dat er niets aankwam */ }
    return Response.redirect('./?gedeeld', 303);
  })());
});
