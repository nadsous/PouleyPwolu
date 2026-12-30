// Environnements d'un poulailler (local, préprod, production) : reconnaître une adresse et la
// convertir vers un autre. Module pur, testé par scripts/test-environnements.mjs.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PouleyEnv = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX = 8;
  const PRESETS = [
    { name: 'Local', color: '#3BB273', example: 'localhost:3000' },
    { name: 'Préprod', color: '#FE9A2E', example: 'preprod.exemple.fr' },
    { name: 'Production', color: '#EF3E36', example: 'exemple.fr' },
  ];

  // « localhost:3000/page » → http://localhost:3000, « exemple.fr » → https://exemple.fr, sinon null.
  function originOf(text) {
    const t = String(text || '').trim();
    const local = /^(localhost|[\w.-]+\.localhost|127\.[\d.]+|\[::1\])(?=[:/]|$)/i.test(t);
    const url = t && URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(t) ? t : (local ? 'http://' : 'https://') + t);
    return url && /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.origin : null;
  }

  // Liste venue de l'éditeur ou de pouley.json → { list, errors: [{ index, field, text }] }.
  function check(input) {
    const errors = [];
    const list = [];
    if (!Array.isArray(input)) return { list, errors: [{ index: 0, field: 'list', text: 'doit être une liste' }] };
    if (input.length > MAX) errors.push({ index: MAX, field: 'list', text: `${MAX} environnements au plus` });
    input.slice(0, MAX).forEach((e, index) => {
      const fail = (field, text) => errors.push({ index, field, text });
      const name = String(e?.name ?? '').trim();
      const origin = originOf(e?.origin);
      if (!name || name.length > 20) fail('name', 'Donne un nom de 20 caractères au plus');
      if (!origin) fail('origin', 'Adresse non reconnue');
      else if (list.some((x) => x.origin === origin)) fail('origin', 'Adresse déjà utilisée');
      if (!/^#[0-9a-f]{6}$/i.test(e?.color)) fail('color', 'Couleur au format #3BB273');
      list.push({ name, origin, color: String(e?.color).toUpperCase() });
    });
    return { list, errors };
  }

  // Origine exacte : ni sous-domaine, ni autre port, ni autre protocole.
  function match(list, url) {
    const origin = URL.parse(String(url || ''))?.origin;
    return (origin && origin !== 'null' && (list || []).find((e) => e.origin === origin)) || null;
  }

  // Paramètres qui peuvent donner un accès, dans l'adresse ou après le #.
  const SECRET = /^(code|key|sig|sid|jwt|auth|otp|state)$|token|secret|passw|signature|session|credential|(api|access|private)[_-]?key/i;
  function secrets(url) {
    const names = [...url.searchParams.keys()];
    const hash = url.hash.slice(1).replace(/^[^?]*\?/, '');
    if (hash.includes('=')) names.push(...new URLSearchParams(hash).keys());
    return [...new Set(names.filter((n) => SECRET.test(n)))];
  }

  // Même chemin, mêmes paramètres et même fragment sur un autre environnement.
  function convert(raw, origin) {
    const url = new URL(raw);
    return { url: origin + url.pathname + url.search + url.hash, secrets: secrets(url) };
  }

  // pouley.json : { "Boutique": [ … ] }. Deux poulaillers du même nom : « Boutique (2) ».
  function named(poulaillers) {
    const out = new Map();
    for (const p of poulaillers) {
      let key = p.name;
      for (let i = 2; out.has(key); i++) key = `${p.name} (${i})`;
      out.set(key, p);
    }
    return out;
  }
  const toJson = (poulaillers) => Object.fromEntries([...named(poulaillers)].map(([k, p]) => [k, p.environments || []]));
  // → { errors: [texte], lists: [[poulailler, liste]] }. Un poulailler absent n'est pas modifié.
  function fromJson(input, poulaillers) {
    const errors = [];
    const lists = [];
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { errors: ['« environments » doit être un objet'], lists };
    const known = named(poulaillers);
    for (const [name, value] of Object.entries(input)) {
      if (!known.has(name)) { errors.push(`« environments » : aucun poulailler « ${name} »`); continue; }
      const r = check(value);
      errors.push(...r.errors.map((e) => `« ${name} », environnement ${e.index + 1} : ${e.text}`));
      lists.push([known.get(name), r.list]);
    }
    return { errors, lists };
  }

  return { MAX, PRESETS, originOf, check, match, convert, toJson, fromJson };
});
