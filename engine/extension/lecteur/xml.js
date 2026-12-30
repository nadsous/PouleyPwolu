// Petit lecteur XML pour les documents bureautiques. Aucune DTD ni entité déclarée par le
// fichier n'est suivie : seulement les cinq entités du standard et les numéros.
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const MAX_DEPTH = 300;
const MAX_NODES = 2e6;
const decode = (s) => (s.includes('&') ? s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
  if (name) return ENTITIES[name] ?? all;
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
}) : s);

// Nœud : { name: nom local, attrs: Map nom complet → valeur, kids: [nœud | texte] }
export function parseXml(text) {
  const root = { name: '#', attrs: new Map(), kids: [] };
  const stack = [root];
  let at = 0;
  let nodes = 0;
  while (at < text.length) {
    const lt = text.indexOf('<', at);
    if (lt < 0) break;
    const top = stack[stack.length - 1];
    if (lt > at) top.kids.push(decode(text.slice(at, lt)));
    if (text.startsWith('<!--', lt)) { at = after(text, '-->', lt + 4); continue; }
    if (text.startsWith('<![CDATA[', lt)) { at = after(text, ']]>', lt + 9); top.kids.push(text.slice(lt + 9, at - 3)); continue; }
    if (text[lt + 1] === '?') { at = after(text, '?>', lt + 2); continue; }
    if (text[lt + 1] === '!') throw new Error('Ce document contient une déclaration non autorisée.');
    const gt = tagEnd(text, lt + 1);
    at = gt + 1;
    if (text[lt + 1] === '/') { if (stack.length > 1) stack.pop(); continue; }
    const closed = text[gt - 1] === '/';
    const inside = text.slice(lt + 1, closed ? gt - 1 : gt);
    const name = /^[^\s]+/.exec(inside)?.[0] || '';
    const attrs = new Map();
    for (const [, key, a, b] of inside.slice(name.length).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs.set(key, decode(a ?? b));
    const node = { name: name.slice(name.indexOf(':') + 1), attrs, kids: [] };
    top.kids.push(node);
    if (++nodes > MAX_NODES) throw new Error('Ce document est trop grand.');
    if (!closed && stack.push(node) > MAX_DEPTH) throw new Error('Ce document est trop imbriqué.');
  }
  return root;
}
const after = (text, mark, from) => { const i = text.indexOf(mark, from); return i < 0 ? text.length : i + mark.length; };
// Fin d'une balise : un « > » entre guillemets ne compte pas.
function tagEnd(text, from) {
  let quote = '';
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') return i;
  }
  return text.length;
}

export const at = (node, name) => {
  if (!node) return undefined;
  if (node.attrs.has(name)) return node.attrs.get(name);
  for (const [key, value] of node.attrs) if (key.endsWith(':' + name)) return value;
  return undefined;
};
export const child = (node, name) => node?.kids.find((k) => k.name === name);
export const children = (node, name) => (node ? node.kids.filter((k) => k.name === name) : []);
export const path = (node, ...names) => names.reduce((n, name) => child(n, name), node);
export function find(node, name) {
  const todo = [node];
  while (todo.length) {
    const n = todo.pop();
    if (n.name === name) return n;
    if (n.kids) for (let i = n.kids.length - 1; i >= 0; i--) if (n.kids[i].name) todo.push(n.kids[i]);
  }
  return null;
}
export const textOf = (node) => (typeof node === 'string' ? node : node ? node.kids.map(textOf).join('') : '');
