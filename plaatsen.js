// Zoekt plaatsnamen in de lijsten van gebieden/namen/ (gemaakt met bak/namen.py). Wat je typt, gaat naar geen enkele zoekdienst.

// gelijk houden met STOP in bak/namen.py
const STOP = new Set('sint saint sainte sankt san santa st ste de den der die das het la le les aan am an in im op sur sous en et du des van von bei ob do da el los las of the'.split(' '));
const KORT = { st: ['sint', 'saint', 'sankt'], ste: ['sainte'] };

export const woorden = (t) => String(t).toLowerCase().replace(/ß/g, 'ss').replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/ł/g, 'l').normalize('NFD').replace(/\p{M}/gu, '').split(/[^a-z0-9]+/).filter(Boolean);

/** In welke lijst een vraag staat: de eerste drie letters van het langste echte woord. Null: nog te weinig getypt. */
export function lijstVoor(vraag) {
  const alle = woorden(vraag), echte = alle.filter((w) => !STOP.has(w) || (alle.length === 1 && w.length > 2));
  const [w] = echte.sort((a, b) => b.length - a.length);
  return w && w.length >= 2 ? w.slice(0, 3) : null;
}

/** Is er genoeg getypt om te mogen zeggen dat een plaats niet bestaat? */
export const genoeg = (vraag) => woorden(vraag).some((w) => w.length > 2 && !STOP.has(w));

const gelijk = (woord, naam) => naam.startsWith(woord) || (KORT[woord]?.includes(naam) ?? false);
/** Eén letter te veel, te weinig, verkeerd of twee omgewisseld? Alleen bij woorden vanaf vijf letters. */
function bijna(woord, naam) {
  if (woord.length < 5) return gelijk(woord, naam);
  return scheelt(woord, naam) || scheelt(woord.replaceAll('ij', 'y'), naam.replaceAll('ij', 'y')); // koksyde
}
function scheelt(woord, naam) {
  for (const n of [woord.length - 1, woord.length, woord.length + 1]) {
    if (n > naam.length) break;
    const k = naam.slice(0, n);
    let i = 0, a = woord.length, b = n;
    while (i < a && i < b && woord[i] === k[i]) i++;
    while (a > i && b > i && woord[a - 1] === k[b - 1]) { a--; b--; }
    if ((a - i <= 1 && b - i <= 1) || (a - i === 2 && b - i === 2 && woord[i] === k[i + 1] && woord[i + 1] === k[i])) return true;
  }
  return false;
}
// 'het zwin' is ook de hele naam van 'Natuurreservaat Het Zwin'
const AANLOOP = new Set('natuurreservaat natuurgebied natuurpark domein domeinbos domaine provinciaal nationaal park parc foret naturschutzgebied'.split(' '));
const LIDWOORD = new Set(['de', 'den', 'het', 'la', 'le', 'les']);
const kmTussen = (a, b) => Math.hypot((a[0] - b[0]) * 111 * Math.cos(a[1] * Math.PI / 180), (a[1] - b[1]) * 111);

/** De beste plaatsen voor een vraag. Elk getypt woord moet in de naam staan, of een later woord in de gemeente of provincie. `midden`: wat dicht bij de kaart ligt, komt hoger. */
export function rangschik(rij, vraag, midden = null, meest = 8, past = gelijk) {
  const v = woorden(vraag), uit = [];
  if (!v.length) return uit;
  for (const [naam, waar, land, x, y, gewicht, zoom = gewicht >= 50 ? 13 : 14] of rij) {
    if (past === bijna && midden && kmTussen(midden, [x, y]) > 500) continue; // een tikfout bedoelt zelden een verre plaats
    const n = woorden(naam), rond = woorden(waar);
    let j = 0, inNaam = 0, goed = true;
    for (const w of v) {
      const i = n.findIndex((k, q) => q >= j && past(w, k));
      if (i >= 0) { j = i + 1; inNaam++; } else if (!(inNaam && rond.some((k) => past(w, k)))) { goed = false; break; }
    }
    if (!goed) continue;
    let van = 0;
    while (van < n.length - 1 && (AANLOOP.has(n[van]) || LIDWOORD.has(n[van])) && n[van] !== v[0]) van++;
    const kern = n.slice(van), heel = kern.length === v.length && kern.every((k, i) => k === v[i] || KORT[v[i]]?.includes(k)), begin = past(v[0], kern[0]);
    uit.push({ naam, waar, land, punt: [x, y], gewicht, zoom, score: gewicht + (heel ? 28 : begin ? 15 : 0) + (midden ? -30 * Math.log10(1 + kmTussen(midden, [x, y]) / 10) : 0) });
  }
  if (!uit.length && past === gelijk) return rangschik(rij, vraag, midden, meest, bijna); // misschien een tikfout
  const gehad = new Set(); // Leuven en Louvain zijn dezelfde plaats: de best passende naam blijft
  return uit.sort((a, b) => b.score - a.score).filter((p) => { const s = `${p.punt} ${p.gewicht}`; return !gehad.has(s) && gehad.add(s); }).slice(0, meest);
}
