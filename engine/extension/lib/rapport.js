// Rapport de bug : masquage, Markdown et ZIP. Module pur, testé par scripts/test-rapport.mjs.

// Adresse sans identifiants, avec les noms des paramètres mais jamais leurs valeurs.
export function maskUrl(raw) {
  const url = URL.parse(raw);
  if (!url || !/^https?:$/.test(url.protocol)) return url ? url.protocol + '…' : '';
  const names = [...new Set(url.searchParams.keys())].slice(0, 20).map((n) => maskWords(n).slice(0, 60) + '=…').join('&');
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch {}
  return url.origin + path.split('/').map((p) => (/[\w-]{24,}|@/.test(p) ? '…' : p)).join('/').slice(0, 500) + (names ? '?' + names : '') + (url.hash ? '#…' : '');
}
const maskWords = (text) => text
  .replace(/\b(bearer|basic)\s+\S+/gi, '$1 [masqué]')
  .replace(/(password|passwd|mot de passe|token|secret|api[ _-]?key|authorization|session|cookie)(["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi, '$1$2[masqué]')
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]')
  .replace(/[\w-]{24,}(?:\.[\w-]+)*/g, '[masqué]');
// Message d'erreur : écrit par la page, il peut contenir une adresse ou un secret.
export function maskText(text, max = 600) {
  return String(text ?? '').slice(0, 8000).split(/(https?:\/\/[^\s"'<>)]+)/).map((part, i) => (i % 2 ? maskUrl(part) : maskWords(part))).join('').replace(/\s+/g, ' ').trim().slice(0, max);
}

const line = (s) => String(s).replace(/\s+/g, ' ').trim().replace(/([\\`*_[\]<>#|])/g, '\\$1');
const code = (s) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.includes('`') ? '`` ' + t + ' ``' : '`' + t + '`'; };

// { title, steps, context: [[nom, valeur]], errors: [texte], requests: [texte], shot: nom du fichier ou null }
export function markdown(r) {
  const list = (title, items) => (items.length ? ['', `## ${title}`, '', ...items.map((t) => '- ' + code(t))] : []);
  return [`# ${line(r.title || 'Bug')}`, '', '## Étapes', '', r.steps.trim() || 'Non précisées.',
    ...(r.context.length ? ['', '## Contexte', '', ...r.context.map(([k, v]) => `- ${line(k)} : ${code(v)}`)] : []),
    ...list('Erreurs JavaScript', r.errors), ...list('Requêtes échouées', r.requests),
    ...(r.shot ? ['', '## Capture', '', `Voir ${code(r.shot)}, à joindre au message.`] : []), ''].join('\n');
}

// Formulaire d'un dépôt déjà ouvert. Une adresse trop longue serait refusée : le texte est alors à coller.
export function issueUrl(repo, title, body) {
  const gitlab = repo.kind === 'gitlab';
  const make = (text) => repo.base + (gitlab ? '/-/issues/new?' : '/issues/new?') + new URLSearchParams(gitlab
    ? { 'issue[title]': title, 'issue[description]': text } : { title, body: text });
  const url = make(body);
  return url.length <= 7000 ? { url, paste: false } : { url: make('Colle ici le rapport (Ctrl+V).'), paste: true };
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = (bytes) => { let c = -1; for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
// ZIP sans compression : [[nom, Uint8Array]] → Uint8Array.
export function zip(files, date = new Date()) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, data] of files) {
    const id = new TextEncoder().encode(name);
    const head = (central) => {
      const v = new DataView(new ArrayBuffer(central ? 46 : 30));
      const o = central ? 2 : 0;
      v.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
      if (central) v.setUint16(4, 20, true);
      v.setUint16(4 + o, 20, true); v.setUint16(6 + o, 0x800, true); // noms en UTF-8
      v.setUint16(10 + o, time, true); v.setUint16(12 + o, day, true);
      v.setUint32(14 + o, crc32(data), true); v.setUint32(18 + o, data.length, true); v.setUint32(22 + o, data.length, true);
      v.setUint16(26 + o, id.length, true);
      if (central) v.setUint32(42, at, true);
      return new Uint8Array(v.buffer);
    };
    index.push(head(true), id);
    parts.push(head(false), id, data);
    at += 30 + id.length + data.length;
  }
  const size = index.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, at, true);
  const out = new Uint8Array(at + size + 22);
  let pos = 0;
  for (const p of [...parts, ...index, new Uint8Array(end.buffer)]) { out.set(p, pos); pos += p.length; }
  return out;
}
