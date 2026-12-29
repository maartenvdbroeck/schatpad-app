// Bewaart je caches in de databank van de browser (IndexedDB). Daar is veel meer plaats dan in localStorage, waar een paar streken al te veel zijn.

const VAK = 'dingen';
let open;
const databank = () => (open ??= new Promise((goed, fout) => {
  const v = indexedDB.open('schatpad', 1);
  v.onupgradeneeded = () => v.result.createObjectStore(VAK);
  v.onsuccess = () => goed(v.result);
  v.onerror = v.onblocked = () => fout(v.error || new Error('databank bezet'));
}).catch((e) => { open = null; throw e; }));

async function doe(soort, wat) {
  const db = await databank();
  return new Promise((goed, fout) => {
    const t = db.transaction(VAK, soort), v = wat(t.objectStore(VAK));
    t.oncomplete = () => goed(v.result);
    t.onerror = t.onabort = () => fout(t.error || new Error('databank gestopt'));
  });
}
const binnen = (ms, belofte) => Promise.race([belofte, new Promise((_, fout) => { setTimeout(() => fout(new Error('databank antwoordt niet')), ms); })]);

export const haalOp = (naam) => binnen(8000, doe('readonly', (vak) => vak.get(naam)));
export const zetWeg = (naam, wat) => doe('readwrite', (vak) => vak.put(wat, naam));
