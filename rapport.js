// Debugrapport: een kort verslag dat je zelf deelt als er iets misgaat. Er wordt nooit iets vanzelf verstuurd.
// Er komen geen locatie, bestandsnamen, cachenamen of coördinaten in.

// Waar een melding terechtkomt; scripts/maak_openbaar.mjs zet hier de openbare repo.
export const MELDING = { adres: 'https://github.com/maartenvdbroeck/schatpad-app/issues/new', openbaar: true };

export const VERSIE = '2026-12-29.42'; // verhoog bij elke wijziging aan de app

const OPSLAG = 'schatpad-verslag', MAX = 40;
let sporen = [];
try { const s = JSON.parse(localStorage.getItem(OPSLAG)); if (Array.isArray(s)) sporen = s.filter((r) => typeof r === 'string').slice(-MAX); } catch { /* begin leeg */ }

/** Haalt weg wat naar jou, je bestand of een plek kan wijzen. */
export const schoon = (t) => String(t)
  .replace(/".*"/gs, '"…"')
  .replace(/\b(?:https?|blob|content|file):\S*\/([\w.-]*\.js)(?:\?[^\s:)]*)?/g, '$1')
  .replace(/\b(?:https?|blob|content|file):\S+/g, '(adres)')
  .replace(/\b(?:github_pat_|gh[a-z]_)\w+/g, '(sleutel)')
  .replace(/\S+@\S+\.\w+/g, '(e-mail)')
  .replace(/\b(?:GC|OC|OB|TC)[0-9A-Z]{2,7}\b/g, '(code)')
  .replace(/\d+°\s*[\d.,]+/g, '(plek)')
  .replace(/-?\d{1,3}[.,]\d{3,}/g, '(getal)')
  .slice(0, 300);

export function noteer(tekst) {
  const uur = new Date().toLocaleString('sv-SE').slice(5, 19);
  sporen = [...sporen, `${uur} ${schoon(tekst)}`].slice(-MAX);
  try { localStorage.setItem(OPSLAG, JSON.stringify(sporen)); } catch { /* dan alleen tot je de app sluit */ }
}

addEventListener('error', (e) => noteer(`FOUT ${e.message} (${String(e.filename).split('/').pop().split('?')[0]}:${e.lineno})`));
addEventListener('unhandledrejection', (e) => noteer(`FOUT ${e.reason?.message || e.reason} ${String(e.reason?.stack || '').split('\n').find((r) => /\.js/.test(r))?.trim() || ''}`));

/** Link naar een ingevulde melding op GitHub. Te lang? Dan vallen eerst de oudste handelingen weg. */
export function meldLink(feedback, verslag, max = 4500) {
  const [kop, lijst = ''] = verslag.split('\nLaatste handelingen:\n');
  let rijen = lijst.split('\n'), woorden = feedback.trim();
  const titel = Array.from(woorden.split('\n')[0]).slice(0, 70).join('') || 'Debugrapport uit de app';
  const maak = () => `${MELDING.adres}?title=${encodeURIComponent(titel)}&body=${encodeURIComponent(`${woorden || '(geen feedback ingevuld)'}\n\n\`\`\`\n${kop}\nLaatste handelingen:\n${rijen.join('\n')}\n\`\`\``)}`;
  while (maak().length > max && rijen.length > 5) rijen = rijen.slice(1);
  while (maak().length > max && woorden.length > 100) woorden = `${Array.from(woorden.replace(/ \(ingekort\)$/, '')).slice(0, -50).join('')} (ingekort)`;
  return maak();
}

export async function maakRapport(regels) {
  const locatie = await navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state, () => null);
  return [
    `Schatpad ${VERSIE}`,
    `Gemaakt: ${new Date().toLocaleString('sv-SE')}`,
    `Toestel: ${navigator.userAgent}`,
    `Scherm: ${innerWidth} x ${innerHeight}, ${matchMedia('(prefers-color-scheme: dark)').matches ? 'donker' : 'licht'}`,
    `Als app geopend: ${matchMedia('(display-mode: standalone)').matches ? 'ja' : 'nee'}`,
    `Klaar om bestanden te ontvangen: ${navigator.serviceWorker?.controller ? 'ja' : 'nee'}`,
    `Locatie: ${{ granted: 'toegestaan', denied: 'geweigerd', prompt: 'nog niet gevraagd' }[locatie] || 'onbekend'}`,
    `Internet: ${navigator.onLine ? 'ja' : 'nee'}`,
    ...regels, '', 'Laatste handelingen:', ...(sporen.length ? sporen : ['geen']),
  ].join('\n');
}
