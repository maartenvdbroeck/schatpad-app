// Haalt caches op uit een eigen GitHub-repo, map caches/. De sleutel staat alleen in deze browser en gaat alleen naar api.github.com.

const API = 'https://api.github.com/repos/';
export const DAG = 864e5, OUD = 9; // na zoveel dagen zonder nieuwe bestanden zegt de app het

/** "naam/repo", ook uit een geplakt adres; null als het er geen is. */
export const leesRepo = (t) => String(t).trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/\/+$|\.git$/g, '').match(/^[\w-]+\/[\w.-]+$/)?.[0] ?? null;

class Fout extends Error { constructor(tekst, soort) { super(tekst); this.soort = soort; } }

async function vraag(pad, { sleutel }, soort) {
  let r;
  try {
    r = await fetch(API + pad, { cache: 'no-store', headers: { Accept: `application/vnd.github.${soort}`, ...(sleutel ? { Authorization: `Bearer ${sleutel}` } : {}) } });
  } catch { throw new Fout('Er is geen internet, of GitHub is niet bereikbaar.', 'net'); }
  if (r.ok) return r;
  if (r.status === 401) throw new Fout('Je GitHub-sleutel werkt niet meer. Maak een nieuwe bij Caches.', 'sleutel');
  if (r.status === 429 || r.headers.get('x-ratelimit-remaining') === '0') throw new Fout('GitHub vraagt om even te wachten. Probeer het later opnieuw.', 'net');
  if (r.status === 404 || r.status === 403) throw new Fout('Schatpad kan de map caches in die repo niet lezen. Kijk of de naam klopt en of je sleutel bij die repo Contents mag lezen.', 'toegang');
  throw new Fout(`GitHub gaf een fout (${r.status}). Probeer het later opnieuw.`, 'net');
}

/** Wat is er nieuw sinds de vorige keer? `gehad` is { kop, bestanden: { naam: { sha } } }. */
export async function watIsNieuw(k, gehad = {}) {
  const [laatste] = await (await vraag(`${k.repo}/commits?path=caches&per_page=1`, k, 'json')).json();
  if (!laatste) throw new Fout('In die repo staat nog geen map caches met bestanden.', 'toegang');
  const uit = { kop: laatste.sha, op: Date.parse(laatste.commit.committer.date), nieuw: [], weg: [] };
  if (laatste.sha === gehad.kop) return uit;
  const lijst = await (await vraag(`${k.repo}/contents/caches`, k, 'json')).json();
  const er = (Array.isArray(lijst) ? lijst : []).filter((b) => b.type === 'file' && /\.(gpx|zip)$/i.test(b.name)), oud = gehad.bestanden || {};
  uit.nieuw = er.filter((b) => oud[b.name]?.sha !== b.sha).map((b) => ({ naam: b.name, sha: b.sha }));
  // x.gpx en x-wpts.gpx horen samen: verandert het ene, dan ook het andere ophalen
  const paar = (n) => n.toLowerCase().replace(/(-wpts)?\.gpx$/, '');
  const mee = new Set(uit.nieuw.filter((b) => /\.gpx$/i.test(b.naam)).map((b) => paar(b.naam)));
  for (const b of er) if (/\.gpx$/i.test(b.name) && mee.has(paar(b.name)) && !uit.nieuw.some((n) => n.naam === b.name)) uit.nieuw.push({ naam: b.name, sha: b.sha });
  uit.weg = Object.keys(oud).filter((n) => !er.some((b) => b.name === n));
  return uit;
}

export async function haalBestand(k, naam) {
  const r = await vraag(`${k.repo}/contents/caches/${encodeURIComponent(naam)}`, k, 'raw+json');
  try { return new File([await r.blob()], naam); } catch { throw new Fout('Het ophalen viel stil. Probeer het later opnieuw.', 'net'); }
}

/** Welke caches stonden wel in de vorige versie van deze bestanden, maar nu nergens meer? Die zijn gevonden, weg of tijdelijk uit.
 *  `weg`: bestanden die niet meer in de repo staan. Een ongewijzigd bestand telt mee zolang het recent is: een oude lijst weet niet dat een cache weg is. */
export function verdwenen(oud, vers, weg = [], tijd = Date.now()) {
  const nu = new Set(Object.values(vers).flat()), uit = new Set();
  oud = { ...oud };
  for (const [naam, b] of Object.entries(oud)) if (!vers[naam] && !weg.includes(naam) && tijd - (b.op || 0) < 14 * DAG) for (const code of b.codes || []) nu.add(code);
  for (const w of weg) { // hernoemd? Dan is het nieuwe bestand de volgende versie van het oude
    const codes = oud[w].codes || [], nieuw = Object.keys(vers).find((n) => !oud[n] && codes.length && codes.filter((c) => vers[n].includes(c)).length >= codes.length / 2);
    if (nieuw) oud[nieuw] = oud[w];
  }
  for (const [naam, codes] of Object.entries(vers)) {
    const eerst = oud[naam]?.codes || [];
    if (codes.length < eerst.length / 2) continue; // eerder een half bestand dan zoveel caches tegelijk weg
    for (const code of eerst) if (!nu.has(code)) uit.add(code);
  }
  return uit;
}

/** Een zin over hoe vers je caches zijn. */
export function hoeVers(op, nu = Date.now()) {
  const dagen = Math.floor((nu - op) / DAG);
  return { oud: dagen > OUD, tekst: `Laatste nieuwe bestanden: ${new Date(op).toLocaleDateString('nl-BE', { day: 'numeric', month: 'long' })}${dagen > OUD ? `, ${dagen} dagen geleden. Loopt het vernieuwen nog?` : '.'}` };
}
