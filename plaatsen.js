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

const past = (woord, naam) => naam.startsWith(woord) || (KORT[woord]?.includes(naam) ?? false);
const kmTussen = (a, b) => Math.hypot((a[0] - b[0]) * 111 * Math.cos(a[1] * Math.PI / 180), (a[1] - b[1]) * 111);

/** De beste plaatsen voor een vraag. Elk getypt woord moet in de naam staan, of een later woord in de gemeente of provincie. `midden`: wat dicht bij de kaart ligt, komt hoger. */
export function rangschik(rij, vraag, midden = null, meest = 8) {
  const v = woorden(vraag), uit = [];
  if (!v.length) return uit;
  for (const [naam, waar, land, x, y, gewicht] of rij) {
    const n = woorden(naam), rond = woorden(waar);
    let j = 0, inNaam = 0, goed = true;
    for (const w of v) {
      const i = n.findIndex((k, q) => q >= j && past(w, k));
      if (i >= 0) { j = i + 1; inNaam++; } else if (!(inNaam && rond.some((k) => past(w, k)))) { goed = false; break; }
    }
    if (!goed) continue;
    const heel = inNaam === n.length && n.every((k, i) => k === v[i] || KORT[v[i]]?.includes(k)), begin = past(v[0], n[0]);
    uit.push({ naam, waar, land, punt: [x, y], gewicht, score: gewicht + (heel ? 28 : begin ? 15 : 0) + (midden ? -30 * Math.log10(1 + kmTussen(midden, [x, y]) / 10) : 0) });
  }
  const gehad = new Set(); // Leuven en Louvain zijn dezelfde plaats: de best passende naam blijft
  return uit.sort((a, b) => b.score - a.score).filter((p) => { const s = `${p.punt} ${p.gewicht}`; return !gehad.has(s) && gehad.add(s); }).slice(0, meest);
}
