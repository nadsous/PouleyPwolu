// Petits outils de la palette et du nouvel onglet : « =uuid », « =jwt … ». Tout est calculé ici,
// rien n'est envoyé ni gardé. Module pur, testé par scripts/test-outils.mjs.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PouleyOutils = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const fail = (message) => { throw Object.assign(new Error(message), { friendly: true }); };
  const need = (arg, example) => arg || fail(`Ajoute la suite, par exemple « ${example} ».`);
  const row = (kind, value, more) => ({ kind, value: String(value), ...more });

  function fromBase64(text, what) {
    const clean = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    if (!clean || /[^A-Za-z0-9+/]/.test(clean) || clean.length % 4 === 1) fail(`${what} n’est pas du Base64 valide.`);
    const bytes = Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return fail(`${what} est du Base64, mais il contient un fichier ou des données, pas du texte.`);
    }
  }
  const toBase64 = (text) => btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''));

  function readDate(arg) {
    if (!arg) return new Date();
    if (/^-?\d+$/.test(arg)) {
      // Jusqu'à 11 chiffres : des secondes ; au-delà : des millisecondes (Date.now()).
      const n = Number(arg);
      return new Date(arg.replace('-', '').length > 11 ? n : n * 1000);
    }
    const fr = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2})[:h](\d{2}))?$/.exec(arg);
    if (fr) {
      const [d, m, y, hh, mm] = fr.slice(1).map((v) => Number(v || 0));
      const date = new Date(y, m - 1, d, hh, mm);
      return date.getMonth() === m - 1 && date.getDate() === d && hh < 24 && mm < 60 ? date : new Date(NaN);
    }
    return new Date(/^\d{4}-\d{2}-\d{2}/.test(arg) ? arg : NaN);
  }
  const human = (date, timeZone) => date.toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'medium', timeZone });

  function readColor(arg) {
    const hex = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(arg);
    if (hex) {
      const full = hex[1].length < 6 ? hex[1].replace(/./g, '$&$&') : hex[1];
      const [r, g, b, a = 255] = full.match(/../g).map((v) => parseInt(v, 16));
      return [r, g, b, a / 255];
    }
    const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*(\d*\.?\d+)(%?))?\s*\)$/i.exec(arg);
    if (!rgb) return null;
    const a = rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] ? 100 : 1);
    const c = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), a];
    return c.slice(0, 3).every((v) => v <= 255) && a <= 1 ? c : null;
  }
  function toHsl(r, g, b) {
    [r, g, b] = [r / 255, g / 255, b / 255];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
    const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [Math.round(h * 60) % 360, Math.round(d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0), Math.round(l * 100)];
  }
  // Matrices d'OKLab (Björn Ottosson).
  function toOklch(...rgb) {
    const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    const chroma = Math.hypot(x, y);
    const hue = chroma < 0.0005 ? 0 : (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    const light = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    return [Number((light * 100).toFixed(1)), Number(chroma.toFixed(3)), Number(hue.toFixed(1))];
  }

  function jwtPart(text, what) {
    try {
      return JSON.stringify(JSON.parse(fromBase64(text, what)), null, 2);
    } catch (err) {
      return fail(err.friendly ? err.message : `${what} n’est pas du JSON valide.`);
    }
  }

  const TOOLS = {
    uuid: { help: 'Un identifiant UUID v4', example: '=uuid', run: () => [row('UUID v4', crypto.randomUUID())] },
    date: {
      help: 'Convertir une date ou un temps Unix', example: '=date 1798416000',
      run(arg) {
        const date = readDate(arg);
        if (Number.isNaN(date.getTime())) fail('Date non reconnue. Essaie 1798416000, 2026-12-31 ou 31/12/2026 14:30.');
        return [row('Ici', human(date)), row('UTC', human(date, 'UTC')), row('ISO 8601', date.toISOString()),
          row('Unix (s)', Math.floor(date.getTime() / 1000))];
      },
    },
    b64: { help: 'Encoder en Base64', example: '=b64 bonjour', run: (arg) => [row('Base64', toBase64(need(arg, '=b64 bonjour')))] },
    b64d: { help: 'Décoder du Base64', example: '=b64d Ym9uam91cg==', run: (arg) => [row('Texte', fromBase64(need(arg, '=b64d Ym9uam91cg=='), 'Ce texte'))] },
    url: { help: 'Encoder pour une adresse', example: '=url a b&c', run: (arg) => [row('Encodé', encodeURIComponent(need(arg, '=url a b&c').toWellFormed()))] },
    urld: {
      help: 'Décoder un morceau d’adresse', example: '=urld a%20b%26c',
      run(arg) {
        need(arg, '=urld a%20b%26c');
        try {
          return [row('Décodé', decodeURIComponent(arg))];
        } catch {
          return fail('Ce texte contient un « % » mal formé : il faut deux chiffres hexadécimaux après, comme %20.');
        }
      },
    },
    jwt: {
      help: 'Lire un jeton JWT', example: '=jwt eyJ…',
      run(arg) {
        const parts = need(arg, '=jwt eyJ…').replace(/^Bearer\s+/i, '').split('.');
        if (parts.length === 5) fail('Ce jeton est chiffré (JWE) : son contenu ne peut pas être lu sans la clé.');
        if (parts.length !== 3) fail('Un JWT a trois parties séparées par des points.');
        const header = jwtPart(parts[0], 'L’en-tête');
        const payload = jwtPart(parts[1], 'Le contenu');
        const exp = JSON.parse(payload)?.exp;
        const end = typeof exp === 'number' ? new Date(exp * 1000) : null;
        const rows = [row('Contenu', payload, { note: 'Signature non vérifiée' }), row('En-tête', header)];
        if (end && !Number.isNaN(end.getTime())) rows.push(row(end < new Date() ? 'Expiré depuis' : 'Expire', human(end)));
        else rows.push(row('Expiration', 'Aucune date d’expiration', { info: true }));
        return rows;
      },
    },
    sha256: {
      help: 'Empreinte SHA-256 d’un texte', example: '=sha256 texte',
      async run(arg) {
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(need(arg, '=sha256 texte')));
        return [row('SHA-256', Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(''))];
      },
    },
    couleur: {
      help: 'Convertir une couleur', example: '=couleur #FFE100',
      run(arg) {
        const c = readColor(need(arg, '=couleur #FFE100'));
        if (!c) fail('Couleur non reconnue. Essaie #FFE100 ou rgb(255, 225, 0).');
        const [r, g, b, a] = c;
        const alpha = a < 1 ? ` / ${Number(a.toFixed(3))}` : '';
        const [h, s, l] = toHsl(r, g, b);
        const [L, C, H] = toOklch(r, g, b);
        const hex = '#' + [r, g, b, ...(a < 1 ? [Math.round(a * 255)] : [])].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
        return [row('HEX', hex), row('RGB', `rgb(${r} ${g} ${b}${alpha})`), row('HSL', `hsl(${h} ${s}% ${l}%${alpha})`),
          row('OKLCH', `oklch(${L}% ${C} ${H}${alpha})`)].map((x) => ({ ...x, color: hex }));
      },
    },
  };

  // null : saisie ordinaire. Sinon elle ne doit jamais quitter l'ordinateur, même fausse.
  function parse(text) {
    const m = /^=\s*([a-z0-9]*)(?:\s+([\s\S]*))?$/i.exec(String(text || '').trim());
    // « =jwteyJ… » : l'espace oublié ne doit pas envoyer le jeton à un moteur.
    const glued = /^=\s*jwt(\S[\s\S]*)$/i.exec(String(text || '').trim());
    if (glued) return { name: 'jwt', arg: glued[1].trim() };
    if (!m) return null;
    const name = m[1].toLowerCase();
    if (Object.hasOwn(TOOLS, name)) return { name, arg: (m[2] || '').trim() };
    if (m[2] !== undefined) return null;
    const matches = Object.keys(TOOLS).filter((key) => key.startsWith(name));
    return matches.length ? { list: matches } : null;
  }

  // Lignes à afficher : { kind, value, note?, color? } à copier, { insert } à compléter,
  // { error } ou { info } sans action.
  async function results(text) {
    const wanted = parse(text);
    if (!wanted) return null;
    if (wanted.list) return wanted.list.map((name) => row(TOOLS[name].example, TOOLS[name].help, { insert: `=${name} ` }));
    try {
      return await TOOLS[wanted.name].run(wanted.arg);
    } catch (err) {
      return [row('=' + wanted.name, err.friendly ? err.message : 'Ce texte ne peut pas être converti.', { error: true })];
    }
  }

  return { TOOLS, parse, results };
});
