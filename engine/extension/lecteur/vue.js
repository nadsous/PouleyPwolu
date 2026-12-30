// Arbre d'affichage commun à tous les formats : les convertisseurs rendent des objets simples,
// cette page seule crée les éléments. Balises, attributs et styles sont dans des listes fermées,
// et aucun texte du document n'est jamais lu comme du HTML.
//   el('p', { style: { 'text-align': 'center' } }, ['texte', el('b', {}, ['gras'])])
export const el = (tag, props = {}, kids = []) => ({ tag, props, kids });
const TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'div', 'span', 'b', 'i', 'u', 's', 'sup', 'sub', 'br', 'hr', 'ul', 'ol', 'li',
  'table', 'tbody', 'thead', 'tr', 'td', 'th', 'img', 'a', 'pre', 'section']);
const ATTRS = new Set(['colspan', 'rowspan', 'id', 'class', 'title', 'alt', 'dir', 'scope']);
const STYLES = new Set(['color', 'background-color', 'font-size', 'text-align', 'margin-left', 'text-indent', 'margin-top', 'margin-bottom',
  'list-style-type', 'text-transform', 'font-variant', 'width', 'white-space', 'font-weight', 'font-style', 'text-decoration-line']);
const IMAGES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };

export const imageType = (name) => IMAGES[/\.(\w+)$/.exec(name || '')?.[1].toLowerCase()] || null;
export const safeLink = (href) => { const u = URL.parse(String(href || '').trim()); return u && /^(https?|mailto):$/.test(u.protocol) ? u.href : null; };
export const color = (hex) => (/^[\da-f]{6}$/i.test(hex || '') ? '#' + hex.toLowerCase() : null);

// `urls` reçoit les adresses blob: à libérer à la fermeture du document.
export function build(node, doc, urls) {
  if (typeof node === 'string') return doc.createTextNode(node);
  if (!TAGS.has(node.tag)) throw new Error('Balise refusée : ' + node.tag);
  const e = doc.createElement(node.tag);
  for (const [key, value] of Object.entries(node.props)) {
    if (value == null) continue;
    if (key === 'style') { for (const [k, v] of Object.entries(value)) if (v != null && STYLES.has(k) && !/url\(|image|\/\*/i.test(v)) e.style.setProperty(k, v); }
    else if (key === 'href') {
      const link = safeLink(value);
      if (value[0] === '#') e.setAttribute('href', value);
      else if (link) { e.href = link; e.target = '_blank'; e.rel = 'noreferrer noopener'; e.title = link; }
    } else if (key === 'image') {
      const url = URL.createObjectURL(new Blob([value.bytes], { type: value.type }));
      urls.push(url);
      e.src = url;
      e.decoding = 'async';
    } else if (ATTRS.has(key)) e.setAttribute(key, value);
  }
  e.append(...node.kids.map((k) => build(k, doc, urls)));
  return e;
}
export const plain = (node) => (typeof node === 'string' ? node : node.tag === 'br' ? '\n' : node.kids.map(plain).join(''));
