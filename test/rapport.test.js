import test from 'node:test';
import assert from 'node:assert/strict';

test('het debugrapport bevat geen bestandsnaam, code, adres of plek', async () => {
  globalThis.addEventListener ??= () => {};
  const { schoon } = await import('../rapport.js');
  const uit = schoon('"jan "thuis".gpx" GC8VDN0 51.11161 2,64453 N 51° 06.123 a@b.be https://x.be/pad/app.js?v=1:12 content://map/bestand');
  for (const weg of ['jan', 'thuis', 'GC8', '51.1', '2,64', '06.123', '@', 'x.be', 'content']) assert.ok(!uit.includes(weg), `${weg} in ${uit}`);
  assert.match(uit, /app\.js/);
  assert.equal(schoon('Import: .gpx, 13.4 MB, 850 ms. 87 caches'), 'Import: .gpx, 13.4 MB, 850 ms. 87 caches');
});
