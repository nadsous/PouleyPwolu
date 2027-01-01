// Une fiche de style (content/fiche.js) → HTML simplifié, CSS, variables et consigne pour une IA.
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const body = (style, indent = '  ') => Object.entries(style).map(([p, v]) => `${indent}${p}: ${v};`).join('\n');

// Un même style donne une même classe.
function classes(fiche) {
  const names = new Map();
  const used = {};
  const visit = (node, first) => {
    if (node.text !== undefined) return;
    const key = JSON.stringify([node.style, node.pseudo, node.states, node.small, node.media]);
    if (!names.has(key)) {
      const base = first ? 'element' : node.media ? { Icône: 'icone', Image: 'image', Vidéo: 'video' }[node.media]
        : /^h\d$/.test(node.tag) ? 'titre' : { p: 'texte', a: 'lien', button: 'bouton', ul: 'liste', li: 'ligne', span: 'detail', label: 'libelle', input: 'champ' }[node.tag] || 'bloc';
      used[base] = (used[base] || 0) + 1;
      names.set(key, { name: used[base] > 1 ? `${base}-${used[base]}` : base, node });
    }
    node.class = names.get(key).name;
    for (const c of node.children) visit(c, false);
  };
  visit(fiche.tree, true);
  return [...names.values()];
}

export function html(fiche) {
  classes(fiche);
  const print = (node, pad) => {
    if (node.text !== undefined) return pad + esc(node.text);
    const attrs = ` class="${node.class}"` + (node.type ? ` type="${node.type}"` : '') + (node.placeholder ? ` placeholder="${node.placeholder}"` : '') + (node.tag === 'a' ? ' href="#"' : '') + (node.media ? ` role="img" aria-label="${node.media}"` : '');
    if (node.tag === 'input') return `${pad}<input${attrs}>`;
    if (!node.children.length) return `${pad}<${node.tag}${attrs}></${node.tag}>`;
    if (node.children.length === 1 && node.children[0].text !== undefined) return `${pad}<${node.tag}${attrs}>${esc(node.children[0].text)}</${node.tag}>`;
    return `${pad}<${node.tag}${attrs}>\n${node.children.map((c) => print(c, pad + '  ')).join('\n')}\n${pad}</${node.tag}>`;
  };
  return print(fiche.tree, '');
}

const STATES = ['hover', 'focus', 'focus-within', 'focus-visible', 'active', 'checked', 'disabled'];
export function css(fiche, { variables = false } = {}) {
  const list = classes(fiche);
  const out = [];
  for (const { name, node } of list) {
    if (Object.keys(node.style).length) out.push(`.${name} {\n${body(node.style)}\n}`);
    if (node.media) out.push(`.${name} {\n  background-color: rgb(128 128 128 / 0.25);\n}`);
    for (const [pseudo, style] of Object.entries(node.pseudo || {})) out.push(`.${name}${pseudo} {\n${body(style)}\n}`);
    for (const s of STATES) if (node.states?.[s]) out.push(`.${name}:${s} {\n${body(node.states[s])}\n}`);
  }
  const media = {};
  for (const { name, node } of list) for (const [query, style] of Object.entries(node.small || {})) (media[query] ||= []).push(`  .${name} {\n${body(style, '    ')}\n  }`);
  for (const [query, rules] of Object.entries(media)) out.push(`@media ${query} {\n${rules.join('\n')}\n}`);
  for (const frames of Object.values(fiche.keyframes)) out.push(frames);
  const text = out.join('\n\n') + '\n';
  return variables ? withVariables(text) : text;
}

// Couleurs, rayons, ombres et espaces répétés deviennent des variables, faciles à remplacer.
function withVariables(text) {
  const kinds = [['couleur', /(?:rgba?|oklch|oklab|hsla?|color)\([^()]*\)/g], ['rayon', /(?<=border-radius: )[^;]+/g], ['ombre', /(?<=box-shadow: )[^;]+/g], ['police', /(?<=font-family: )[^;]+/g], ['espace', /(?<=(?:gap|padding): )[^;]+/g]];
  const vars = [];
  for (const [kind, re] of [kinds[2], kinds[0], ...kinds.slice(1, 2), ...kinds.slice(3)]) {
    const seen = new Map();
    text = text.replace(re, (v) => {
      if (v.startsWith('var(') || v === 'none') return v;
      if (!seen.has(v)) { seen.set(v, `--${kind}-${seen.size + 1}`); vars.push(`  ${seen.get(v)}: ${v};`); }
      return `var(${seen.get(v)})`;
    });
  }
  return vars.length ? `:root {\n${vars.join('\n')}\n}\n\n${text}` : text;
}

export function markdown(fiche) {
  const line = (title, list) => (list.length ? `\n## ${title}\n\n${list.map((x) => `- ${x}`).join('\n')}\n` : '');
  return `# Fiche de style

Élément de ${fiche.width} × ${fiche.height} px${fiche.behind ? `, posé sur un fond ${fiche.behind}` : ''}. Les textes sont des exemples, les images et icônes des cases vides.

## Structure

\`\`\`html
${html(fiche)}
\`\`\`

## Style

\`\`\`css
${css(fiche)}\`\`\`
${line('Polices (nom seulement)', fiche.fonts)}${line('Variables du site', Object.entries(fiche.vars).slice(0, 40).map(([k, v]) => `\`${k}\`: \`${v}\``))}${line('Ce qui n’a pas pu être lu', fiche.missing)}`;
}

export const CONSIGNE = `Inspire-toi de la fiche ci-dessous pour créer un élément original.
Reprends les principes : rythme des espacements, contraste, hiérarchie, arrondis, ombres, mouvement.
Utilise mes propres couleurs, textes, images et logo. Ne recopie ni la marque ni le contenu du site d’origine.
Garde les états au survol, au focus et à l’appui, un contraste lisible et le respect de « prefers-reduced-motion ».
Si une information manque, dis-le et propose un choix simple.`;
export const forAI = (fiche) => `${CONSIGNE}\n\n${markdown(fiche)}`;
