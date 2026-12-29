// Debugrapport: een kort verslag dat je zelf deelt als er iets misgaat. Er wordt nooit iets vanzelf verstuurd.
// Er komen geen locatie, bestandsnamen, cachenamen of coördinaten in.

export const VERSIE = '2026-12-29.1'; // verhoog bij elke wijziging aan de app

const OPSLAG = 'schatpad-verslag', MAX = 40;
let sporen = [];
try { const s = JSON.parse(localStorage.getItem(OPSLAG)); if (Array.isArray(s)) sporen = s.filter((r) => typeof r === 'string').slice(-MAX); } catch { /* begin leeg */ }

/** Haalt weg wat naar jou, je bestand of een plek kan wijzen. */
export const schoon = (t) => String(t)
  .replace(/".*"/gs, '"…"')
  .replace(/\b(?:https?|blob|content|file):\S*\/([\w.-]*\.js)(?:\?[^\s:)]*)?/g, '$1')
  .replace(/\b(?:https?|blob|content|file):\S+/g, '(adres)')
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
