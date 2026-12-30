// Règles réseau des développeurs : validation, traduction pour declarativeNetRequest, import
// et export. Module pur, testé par scripts/test-regles.mjs.
//
// Séparées du bouclier (lib/shield.js) : lui utilise les règles « dynamiques », en priorité 2 ;
// celles-ci sont des règles « de session », en priorité 1. Les couper ne touche donc jamais au
// bouclier, et un traqueur qu'il bloque reste bloqué même si une règle le redirige.
const TYPES = ['script', 'image', 'xmlhttprequest', 'sub_frame', 'ping', 'media', 'websocket', 'stylesheet', 'font', 'other'];
const PRIORITY = 1;
export const MAX_RULES = 200;
const TOKEN = /^[!#$%&'*+.^_`|~\dA-Za-z-]+$/;
const SENSITIVE = /authorization|cookie|token|secret|password|api-?key|session|credential|signature/i;
const SECURITY = /^(content-security-policy(-report-only)?|strict-transport-security|x-frame-options|x-content-type-options|referrer-policy|permissions-policy|access-control-.+|cross-origin-.+)$/i;

export const isSensitive = (rule) => rule.action === 'header' && SENSITIVE.test(rule.header);
export const isSecurity = (rule) => rule.action === 'header' && rule.where === 'response' && SECURITY.test(rule.header);

const fail = (field, message) => { throw Object.assign(new Error(message), { field }); };

export function siteOf(raw) {
  const text = String(raw || '').trim();
  const url = /[*\s]/.test(text) ? null : URL.parse(/^[a-z]+:\/\//i.test(text) ? text : 'http://' + text);
  const host = url && /^https?:$/.test(url.protocol) ? url.hostname.replace(/\.$/, '') : '';
  return host.includes('.') || host.startsWith('[') || host === 'localhost' ? host : '';
}

// Adresse avec des * : domaine sans *, pour ne jamais viser tout le Web.
function pattern(raw, field) {
  const text = String(raw || '').trim();
  const m = /^(https?):\/\/([^/?#*\s]+)(\/[^\s#]*)?$/i.exec(text);
  const url = m && URL.parse(text.replaceAll('*', 'x'));
  if (!url || url.username || url.password) fail(field, 'Écris une adresse complète, par exemple https://api.exemple.fr/v2/*');
  if (text.length > 1000 || text.split('*').length > 6) fail(field, 'Adresse trop longue, ou plus de 5 étoiles.');
  return m[1].toLowerCase() + '://' + url.host + (m[3] || '/');
}

// Rend une règle propre, ou lève une erreur avec le champ à corriger (error.field).
export function clean(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const site = siteOf(r.site);
  if (!site) fail('site', 'Écris le site de départ, par exemple localhost ou exemple.fr.');
  const out = { site, action: r.action, on: r.on === true, keep: r.keep === true };
  if (r.action === 'block') return { ...out, url: pattern(r.url, 'url') };
  if (r.action === 'redirect') {
    const url = pattern(r.url, 'url');
    const to = pattern(r.to, 'to');
    if (to.split('*').length > url.split('*').length) fail('to', 'L’arrivée ne peut pas avoir plus d’étoiles que le départ.');
    if (matches(url, to.replaceAll('*', 'x'))) fail('to', 'Cette règle se redirigerait elle-même en boucle.');
    return { ...out, url, to };
  }
  if (r.action !== 'header') fail('action', 'Action inconnue.');
  const header = String(r.header || '').trim();
  if (!TOKEN.test(header) || header.length > 100) fail('header', 'Nom d’en-tête non valide.');
  if (/^(sec-gpc|host|content-length|transfer-encoding|connection|upgrade)$/i.test(header)) fail('header', 'Cet en-tête est réservé au navigateur.');
  const op = r.op === 'remove' ? 'remove' : 'set';
  const value = op === 'set' ? String(r.value ?? '').trim() : '';
  if (/[\r\n\0]/.test(value) || value.length > 4000) fail('value', 'Valeur non valide.');
  return { ...out, url: String(r.url || '').trim() ? pattern(r.url, 'url') : '', header, op, where: r.where === 'response' ? 'response' : 'request', value };
}

const regex = (url) => '^' + url.split('*').map((p) => p.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')).join('(.*)') + '$';
const matches = (url, target) => new RegExp(regex(url), 'i').test(target);

// Une règle → deux règles du moteur : ce que le site demande, et le site lui-même.
export function toDnr(rules) {
  const out = [];
  for (const r of rules) {
    if (!r.on) continue;
    let n = 0;
    const action = r.action === 'block' ? { type: 'block' }
      : r.action === 'redirect' ? { type: 'redirect', redirect: { regexSubstitution: r.to.replaceAll('\\', '\\\\').replace(/\*/g, () => '\\' + ++n) } }
        : { type: 'modifyHeaders', [r.where + 'Headers']: [{ header: r.header, operation: r.op, ...(r.op === 'set' ? { value: r.value } : {}) }] };
    const match = r.url ? { regexFilter: regex(r.url) } : {};
    for (const condition of [{ ...match, initiatorDomains: [r.site], resourceTypes: TYPES }, { ...match, requestDomains: [r.site], resourceTypes: ['main_frame'] }])
      out.push({ id: out.length + 1, priority: PRIORITY, action, condition });
  }
  return out;
}

// Nombre de règles actives par site de départ.
export const activeSites = (rules) => rules.reduce((o, r) => (r.on ? { ...o, [r.site]: (o[r.site] || 0) + 1 } : o), {});

export const exportRules = (rules) => JSON.stringify({ pouley: 'regles-reseau', version: 1,
  regles: rules.map(({ id, on, keep, ...r }) => (isSensitive(r) ? { ...r, value: '' } : r)) }, null, 2);

// Import : règles vérifiées, toujours désactivées et non gardées. Erreur dès la première fausse.
export function importRules(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Ce fichier n’est pas du JSON.'); }
  if (data?.pouley !== 'regles-reseau' || !Array.isArray(data.regles)) throw new Error('Ce fichier ne contient pas de règles réseau.');
  if (data.regles.length > MAX_RULES) throw new Error(`Plus de ${MAX_RULES} règles.`);
  return data.regles.map((r, i) => {
    try { return { ...clean(r), on: false, keep: false }; } catch (err) { throw new Error(`Règle ${i + 1} : ${err.message}`); }
  });
}
