import test from 'node:test';
import assert from 'node:assert/strict';
import { lijstVoor, rangschik } from '../plaatsen.js';

const RIJ = [['Koksijde', 'West-Vlaanderen', 'BE', 2.6349, 51.1188, 50], ['Koksijde-Bad', 'Koksijde, West-Vlaanderen', 'BE', 2.6349, 51.1188, 36], ['Koksijdewijk', 'Leuven, Vlaams-Brabant', 'BE', 4.6975, 50.9043, 20],
  ['Sint-Idesbald', 'Koksijde, West-Vlaanderen', 'BE', 2.61, 51.11, 30], ['Forêt', 'Trooz, Liège', 'BE', 5.7, 50.58, 45], ['Forêt', 'Ath, Hainaut', 'BE', 3.7, 50.6, 30]];
const namen = (v, m) => rangschik(RIJ, v, m).map((p) => p.naam);

test('zoekt in de lijst van het langste echte woord', () => {
  assert.equal(lijstVoor('De Pan'), 'pan');
  assert.equal(lijstVoor('Sint-Id'), 'id');
  assert.equal(lijstVoor('Liège'), 'lie');
  for (const t of ['', 'k', 'de']) assert.equal(lijstVoor(t), null);
});

test('de hele naam komt eerst, dan de grootste plaats', () => {
  assert.deepEqual(namen('kok'), ['Koksijde', 'Koksijde-Bad', 'Koksijdewijk']);
  assert.equal(namen('koksijde bad')[0], 'Koksijde-Bad');
});

test('zonder accenten, met afkorting en met de gemeente erbij', () => {
  assert.equal(namen('foret').length, 2);
  assert.deepEqual(namen('st idesbald'), ['Sint-Idesbald']);
  assert.equal(rangschik(RIJ, 'foret ath')[0].waar, 'Ath, Hainaut');
  assert.equal(rangschik(RIJ, 'foret', [3.7, 50.6])[0].waar, 'Ath, Hainaut');
  assert.deepEqual(namen('zzz'), []);
});

test('vangt één tikfout op als er niets anders is', () => {
  for (const t of ['koksijdde', 'koksjide', 'koksyde', 'koksijd']) assert.equal(namen(t)[0], 'Koksijde', t);
  assert.deepEqual(namen('kokxxde'), []);
  assert.deepEqual(namen('koksyde', [-95, 43]), []);
});

test('een aanloop of lidwoord telt niet mee voor de hele naam', () => {
  const rij = [['Westhoek', 'Lokeren', 'BE', 4, 51.1, 30], ['Natuurreservaat De Westhoek', 'natuurgebied bij De Panne', 'BE', 2.57, 51.08, 28, 14]];
  assert.equal(rangschik(rij, 'westhoek', [2.63, 51.1])[0].naam, 'Natuurreservaat De Westhoek');
});
