// Quels fichiers s'ouvrent dans le lecteur (pages/lecteur.html).
const OFFICE = 'application/vnd.openxmlformats-officedocument.';
const TYPES = {
  'application/pdf': 'pdf', 'application/x-pdf': 'pdf',
  [OFFICE + 'wordprocessingml.document']: 'docx', [OFFICE + 'spreadsheetml.sheet']: 'xlsx',
  'application/vnd.oasis.opendocument.text': 'odt', 'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'application/rtf': 'rtf', 'text/rtf': 'rtf', 'text/csv': 'csv', 'text/tab-separated-values': 'tsv',
};
const EXTENSIONS = new Set(['pdf', 'docx', 'docm', 'dotx', 'xlsx', 'xlsm', 'odt', 'ott', 'ods', 'rtf', 'csv', 'tsv']);
// Types trop vagues pour décider : l'extension du fichier tranche. Une page HTML dont l'adresse
// finit par « .pdf » reste une page.
const VAGUE = /^(|application\/(octet-stream|x-octet-stream|binary|force-download|x-download|download|zip|x-zip-compressed|msword|vnd\.ms-excel)|binary\/octet-stream|text\/plain)$/;

export const extensionOf = (name) => { const e = /\.(\w{2,8})$/.exec(name || '')?.[1].toLowerCase(); return EXTENSIONS.has(e) ? e : null; };
export const readable = (name) => !!extensionOf(name) || /\.(txt|md|markdown|log)$/i.test(name || '');

// Nom donné par le serveur (RFC 6266), sinon la fin de l'adresse.
export function fileName(url, disposition = '', type = '') {
  let name = '';
  const star = /filename\*\s*=\s*([\w-]+)'[^']*'([^;]+)/i.exec(disposition);
  if (star && /^utf-8$/i.test(star[1])) try { name = decodeURIComponent(star[2].trim()); } catch {}
  if (!name) { const m = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(disposition); if (m) name = (m[1] ?? m[2]).replace(/\\(.)/g, '$1').trim(); }
  if (!name) { const last = new URL(url).pathname.split('/').pop() || ''; try { name = decodeURIComponent(last); } catch { name = last; } }
  name = name.split(/[\\/]/).pop().replace(/[\0-\x1f\u202a-\u202e\u2066-\u2069<>:"|?*]/g, '').slice(-200) || 'document';
  const kind = TYPES[type.split(';')[0].trim().toLowerCase()];
  return kind && !extensionOf(name) ? name + '.' + kind : name;
}

// Réponse reçue pour un onglet → vrai si le lecteur doit l'ouvrir.
export function opensInReader({ url, method, type, statusCode, responseHeaders = [] }) {
  if (type !== 'main_frame' || method !== 'GET' || statusCode !== 200 || !/^https?:/.test(url)) return false;
  const get = (name) => responseHeaders.find((h) => h.name.toLowerCase() === name)?.value || '';
  const mime = get('content-type').split(';')[0].trim().toLowerCase();
  return !!TYPES[mime] || (VAGUE.test(mime) && !!extensionOf(fileName(url, get('content-disposition'))));
}
