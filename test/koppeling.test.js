import test from 'node:test';
import assert from 'node:assert/strict';
import { leesRepo, verdwenen, hoeVers, watIsNieuw, DAG } from '../koppeling.js';

test('een repo als naam of als adres', () => {
  for (const t of ['jan/caches', ' https://github.com/jan/caches/ ', 'github.com/jan/caches.git']) assert.equal(leesRepo(t), 'jan/caches');
  for (const t of ['jan', 'jan/', 'a/b/c', '../x/y']) assert.equal(leesRepo(t), null);
});

test('wat uit een vernieuwd bestand verdween, gaat weg; wat elders staat of bij een half bestand blijft', () => {
  const oud = { a: { codes: ['1', '2', '3', '4'] }, b: { codes: ['5', '6'] } };
  assert.deepEqual([...verdwenen(oud, { a: ['1', '2', '3'], b: ['5', '4'] })], ['6']);
  assert.deepEqual([...verdwenen(oud, { a: ['1'] })], []);
  assert.deepEqual([...verdwenen(oud, { a: ['1', '2'] })], ['3', '4']);
  assert.deepEqual([...verdwenen({}, { a: ['1'] })], []);
  // een ander bestand dat niet veranderde, telt mee zolang het recent is
  const nu = Date.now(), twee = (op) => ({ a: { codes: ['1', '2', '3'] }, b: { codes: ['3'], op } });
  assert.deepEqual([...verdwenen(twee(nu - DAG), { a: ['1', '2'] }, [], nu)], []);
  assert.deepEqual([...verdwenen(twee(nu - 30 * DAG), { a: ['1', '2'] }, [], nu)], ['3']);
  // hernoemd, of gewoon weggehaald
  assert.deepEqual([...verdwenen({ a: { codes: ['1', '2', '3'] } }, { c: ['1', '2'] }, ['a'])], ['3']);
  assert.deepEqual([...verdwenen({ a: { codes: ['1', '2', '3'] } }, { c: ['8'] }, ['a'])], []);
});

test('zegt het als er al lang niets nieuws kwam', () => {
  const nu = Date.now();
  assert.equal(hoeVers(nu - 8 * DAG, nu).oud, false);
  assert.match(hoeVers(nu - 12 * DAG, nu).tekst, /12 dagen geleden/);
});

test('haalt alleen op wat veranderde, met beide helften van een Pocket Query', async () => {
  const lijst = ['x.gpx', 'x-wpts.gpx', 'y.zip', 'LEESMIJ.md'].map((name) => ({ type: 'file', name, sha: `${name}1` }));
  const oud = { kop: 'a', bestanden: { 'x.gpx': { sha: 'anders' }, 'x-wpts.gpx': { sha: 'x-wpts.gpx1' }, 'y.zip': { sha: 'y.zip1' }, 'weg.zip': { sha: '1' } } };
  let kop = 'a', gevraagd = [];
  globalThis.fetch = async (u, o) => { gevraagd.push(u); assert.equal(o.headers.Authorization, 'Bearer s'); return new Response(JSON.stringify(u.includes('/commits') ? [{ sha: kop, commit: { committer: { date: '2026-12-29T21:00:00Z' } } }] : lijst)); };
  assert.deepEqual((await watIsNieuw({ repo: 'j/c', sleutel: 's' }, oud)).nieuw, []);
  assert.equal(gevraagd.length, 1);
  kop = 'b';
  const n = await watIsNieuw({ repo: 'j/c', sleutel: 's' }, oud);
  assert.deepEqual(n.nieuw.map((b) => b.naam).sort(), ['x-wpts.gpx', 'x.gpx']);
  assert.deepEqual(n.weg, ['weg.zip']);
  globalThis.fetch = async () => new Response('{}', { status: 401 });
  await assert.rejects(watIsNieuw({ repo: 'j/c', sleutel: 's' }), { soort: 'sleutel' });
});
