import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { openDocument, decodeText } from '../engine/extension/lecteur/ouvrir.js';
import { openZip } from '../engine/extension/lecteur/zip.js';
import { parseXml } from '../engine/extension/lecteur/xml.js';
import { formatKind, serialDate } from '../engine/extension/lecteur/office/sheet.js';
import { plain, safeLink, build } from '../engine/extension/lecteur/vue.js';

const fixture = async (name) => new Uint8Array(await readFile(new URL('fixtures/lecteur/' + name, import.meta.url)));
const fails = (promise, text) => assert.rejects(promise, (e) => { assert.match(e.message, text); return true; });
const all = (nodes, tag, out = []) => { for (const n of nodes) if (n.tag) { if (n.tag === tag) out.push(n); all(n.kids, tag, out); } return out; };
const texts = (nodes, tag) => all(nodes, tag).map(plain);

// ZIP minimal ; `size` permet de mentir sur la taille décompressée.
export function zip(files) {
  const local = []; const central = []; let at = 0;
  for (const [name, content, { size, flags = 0 } = {}] of files) {
    const raw = Buffer.from(content); const data = deflateRawSync(raw); const n = Buffer.from(name);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(flags, 6); h.writeUInt16LE(8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(size ?? raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(flags, 8); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(size ?? raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    local.push(h, n, data); central.push(c, n); at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central); const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...local, dir, e]));
}
const W = 'xmlns:w="w" xmlns:r="r" xmlns:a="a" xmlns:v="v"';
const docx = (body, rels = '', more = []) => zip([
  ['word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`],
  ['word/_rels/document.xml.rels', `<Relationships>${rels}</Relationships>`], ...more]);
const p = (text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

test('Un document Word garde titres, styles, listes, tableau, image, liens et sauts de page', async () => {
  const { nodes, note } = await openDocument('carnet.docx', await fixture('carnet.docx'));
  assert.equal(note, '');
  assert.deepEqual(texts(nodes, 'h1'), ['Le carnet du poulailler', 'Une journée bien remplie']);
  assert.deepEqual(texts(nodes, 'h2'), ['À préparer']);
  assert.ok(texts(nodes, 'b').includes('trois œufs'));
  assert.ok(texts(nodes, 'i').includes('sans se presser'));
  assert.ok(texts(nodes, 'u').includes('reparti'));
  assert.ok(texts(nodes, 's').includes('bredouille'));
  const styled = (key, value) => all(nodes, 'span').filter((n) => n.props.style?.[key] === value).map(plain);
  assert.deepEqual(styled('color', '#c02020'), ['En rouge']);
  assert.deepEqual(styled('font-size', '16pt'), ['En rouge']);
  assert.deepEqual(styled('background-color', '#ffff00'), ['surligné']);
  assert.equal(all(nodes, 'p').find((n) => plain(n) === 'Au centre').props.style['text-align'], 'center');
  assert.ok(texts(nodes, 'li').includes('Du blé'));
  assert.deepEqual(all(all(nodes, 'ol'), 'li').map((n) => n.props.style['list-style-type']), ['"1.\u00a0"', '"2.\u00a0"']);
  assert.equal(all(nodes, 'li').find((n) => plain(n) === 'Du blé').props.style['margin-left'], '18pt');
  const cells = all(nodes, 'td');
  assert.equal(cells.find((c) => plain(c) === 'Large').props.colspan, 2);
  assert.equal(cells.find((c) => plain(c) === 'Haute').props.rowspan, 2);
  assert.equal(cells.length, 7);
  const [image] = all(nodes, 'img');
  assert.equal(image.props.image.type, 'image/png');
  assert.equal(image.props.style.width, '151px');
  assert.equal(all(nodes, 'hr').filter((n) => n.props.class === 'page').length, 1);
  assert.equal(plain(nodes.at(-1)), 'Seconde page.');
});

test('Listes : niveaux imbriqués et numéros composés', async () => {
  const lvl = (i, fmt, text) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl>`;
  const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0">${lvl(0, 'decimal', '%1.')}${lvl(1, 'lowerLetter', '%1.%2)')}</w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  const item = (i, t) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${i}"/><w:numId w:val="5"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const { nodes } = await openDocument('a.docx', docx(item(0, 'A') + item(1, 'B') + item(1, 'C') + item(0, 'D') + item(1, 'E'),
    '<Relationship Id="n" Type="x/numbering" Target="numbering.xml"/>', [['word/numbering.xml', numbering]]));
  assert.equal(nodes.length, 1);
  assert.deepEqual(all(nodes, 'li').map((n) => n.props.style['list-style-type'].replaceAll('"', '').trim()), ['1.', '1.a)', '1.b)', '2.', '2.a)']);
});

test('Une image distante n’est jamais demandée, et le lecteur le dit', async () => {
  const pic = '<w:p><w:r><w:drawing><a:blip r:link="x" r:embed="x"/></w:drawing></w:r></w:p>';
  const { nodes, note } = await openDocument('a.docx', docx(pic, '<Relationship Id="x" Type="t/image" Target="https://traceur.example/p.png" TargetMode="External"/>'));
  assert.equal(all(nodes, 'img').length, 0);
  assert.doesNotMatch(JSON.stringify(nodes), /traceur/);
  assert.match(note, /image distante/);
});

test('Seuls les liens http, https et mailto sont gardés', () => {
  for (const ok of ['https://a.fr/', 'http://a.fr/', 'mailto:a@b.fr']) assert.equal(safeLink(ok), ok);
  for (const no of ['javascript:alert(1)', ' JaVaScript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'file:///C:/', 'about:config', 'relatif', '', null]) assert.equal(safeLink(no), null, String(no));
});

test('Le texte du document reste du texte, et les balises inconnues sont refusées', async () => {
  const { nodes } = await openDocument('a.docx', docx(p('&lt;img src=x onerror=alert(1)&gt;')));
  assert.equal(plain(nodes[0]), '<img src=x onerror=alert(1)>');
  assert.equal(all(nodes, 'img').length, 0);
  assert.throws(() => build({ tag: 'script', props: {}, kids: [] }, {}, []), /refusée/);
});

test('Texte supprimé, champs et texte masqué ne s’affichent pas ; les notes vont à la fin', async () => {
  const r = (x) => `<w:r>${x}</w:r>`;
  const body = '<w:p>' + r('<w:t>Page </w:t>') + r('<w:fldChar w:fldCharType="begin"/>') + r('<w:instrText> PAGE </w:instrText>') + r('<w:fldChar w:fldCharType="separate"/>') + r('<w:t>7</w:t>') + r('<w:fldChar w:fldCharType="end"/>')
    + '<w:del>' + r('<w:delText>parti</w:delText>') + '</w:del><w:ins>' + r('<w:t> ajouté</w:t>') + '</w:ins>' + r('<w:rPr><w:vanish/></w:rPr><w:t>secret</w:t>') + r('<w:footnoteReference w:id="2"/>') + '</w:p>';
  const { nodes } = await openDocument('a.docx', docx(body, '<Relationship Id="f" Type="t/footnotes" Target="footnotes.xml"/>',
    [['word/footnotes.xml', `<w:footnotes ${W}><w:footnote w:id="2">${p('La note')}</w:footnote></w:footnotes>`]]));
  assert.equal(plain(nodes[0]), 'Page 7 ajouté1');
  assert.equal(plain(nodes.at(-1)), '1 La note');
});

test('Bombes ZIP refusées, que la taille annoncée soit vraie ou fausse', async () => {
  const big = Buffer.alloc(30e6);
  await fails(openDocument('a.docx', zip([['word/document.xml', big]])), /anormalement compressé/);
  await fails(openDocument('a.docx', zip([['word/document.xml', big, { size: 100 }]])), /anormalement compressé/);
  await fails(openZip(zip(Array.from({ length: 2001 }, (_, i) => ['f' + i, '']))), /trop de fichiers/);
});

test('Fichiers abîmés, chiffrés ou inconnus : un message clair', async () => {
  const good = await fixture('carnet.docx');
  await fails(openDocument('a.docx', good.subarray(0, good.length >> 1)), /abîmé/);
  await fails(openDocument('a.docx', zip([['word/document.xml', 'x', { flags: 1 }]])), /mot de passe/);
  await fails(openDocument('a.doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0])), /\.docx/);
  await fails(openDocument('a.xyz', new Uint8Array([1, 2, 3])), /pas encore pris en charge/);
  await fails(openDocument('a.zip', zip([['a.txt', 'x']])), /pas encore pris en charge/);
  await fails(openDocument('a.txt', new Uint8Array()), /vide/);
});

test('XML : aucune déclaration d’entité, profondeur bornée', () => {
  assert.throws(() => parseXml('<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'), /non autorisée/);
  assert.throws(() => parseXml('<a>'.repeat(1000)), /imbriqué/);
  const [a] = parseXml('<a t="1 &gt; 0 > x">&#233;&amp;lt;<![CDATA[<b>]]></a>').kids;
  assert.equal(a.attrs.get('t'), '1 > 0 > x');
  assert.equal(a.kids.join(''), 'é&lt;<b>');
});

test('Texte : UTF-8, sinon Windows-1252, et UTF-16 avec marque', async () => {
  assert.equal(decodeText(new TextEncoder().encode('œuf é')), 'œuf é');
  assert.equal(decodeText(new Uint8Array([0x9c, 0x75, 0x66, 0x20, 0xe9])), 'œuf é');
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0xe9, 0])), 'é');
  const { nodes } = await openDocument('note.md', new TextEncoder().encode('# <b>Titre</b>'));
  assert.equal(nodes[0].tag, 'pre');
  assert.equal(plain(nodes[0]), '# <b>Titre</b>');
});

const grid = (sheet) => sheet.rows.map((r) => r.map((c) => (c.hidden ? '·' : c.text)));

test('OpenDocument : titres, styles, listes, fusion, image interne seulement', async () => {
  const { nodes, note } = await openDocument('ete.odt', await fixture('ete.odt'));
  assert.deepEqual(texts(nodes, 'h1'), ['Été au poulailler']);
  const p = all(nodes, 'p')[0];
  assert.equal(plain(p), 'Un gros œuf  doré');
  assert.equal(p.props.style['text-align'], 'center');
  assert.deepEqual(texts(nodes, 'b'), ['gros']);
  assert.deepEqual(texts(all(nodes, 'ol')[0].kids, 'ul'), ['Détail']);
  assert.equal(all(nodes, 'ol')[0].kids.length, 2);
  assert.equal(all(nodes, 'td')[0].props.colspan, 2);
  assert.equal(all(nodes, 'td').length, 3);
  assert.equal(all(nodes, 'img').length, 1);
  assert.doesNotMatch(JSON.stringify(nodes), /traceur/);
  assert.match(note, /image distante/);
  assert.equal(all(nodes, 'a')[0].props.href, 'https://example.com/');
});

test('RTF : accents, Unicode, couleurs, lien, tableau, et rien des groupes cachés', async () => {
  const { nodes, note } = await openDocument('lettre.rtf', await fixture('lettre.rtf'));
  assert.deepEqual(texts(nodes, 'h1'), ['L\'été au poulailler']);
  assert.equal(plain(nodes[1]), 'Un gros œuf € et penché.');
  assert.equal(nodes[1].props.style['text-align'], 'center');
  assert.equal(all([nodes[1]], 'span')[0].props.style.color, '#c02020');
  assert.deepEqual(texts(nodes, 'i'), ['penché']);
  assert.equal(all(nodes, 'a')[0].props.href, 'https://example.com/');
  assert.equal(plain(nodes[2]), 'Voir le site.');
  assert.deepEqual(all(nodes, 'tr').map((r) => texts(r.kids, 'td')), [['a', 'b'], ['c', 'd']]);
  assert.equal(plain(nodes.at(-1)), 'Fin');
  assert.doesNotMatch(JSON.stringify(nodes), /Calibri|Secret|89504e47|HYPERLINK/);
  assert.match(note, /images/);
  await fails(openDocument('a.rtf', new TextEncoder().encode('{\\rtf1' + '{'.repeat(5000))), /imbriqué/);
});

test('XLSX : dates, pourcentages, fusion, deux feuilles, aucune formule calculée', async () => {
  const { sheets } = await openDocument('ponte.xlsx', await fixture('ponte.xlsx'));
  assert.deepEqual(sheets.map((s) => s.name), ['Ponte', 'Été']);
  const [head, one, two, , five] = grid(sheets[0]);
  assert.deepEqual(head, ['Jour', 'Œufs', 'Taux', 'Prix']);
  assert.deepEqual([one[0], one[1].replace(/\s/g, ' '), one[2].replace(/\s/g, ' ')], ['14/03/2026', '1 234,5', '12,5 %']);
  assert.equal(one[3] || '', '');
  assert.equal(two[1], '7');
  assert.equal(five[0], 'Fusion');
  assert.deepEqual([sheets[0].rows[4][0].span, sheets[0].rows[4][0].down], [3, 2]);
  assert.equal(grid(sheets[1])[1][1], 'Seule');
});

test('Formats de date et de nombre d’Excel', () => {
  for (const [code, kind] of [['dd/mm/yyyy', 'date'], ['h:mm', 'time'], ['yyyy-mm-dd hh:mm', 'both'], ['0.00%', 'percent'], ['#,##0.00 "dollars"', ''], ['[Red]0.0', ''], ['General', ''], ['mmm', 'date'], ['[h]:mm', 'time']]) assert.equal(formatKind(200, code), kind, code);
  assert.equal(formatKind(14), 'date');
  assert.equal(serialDate(1, 'date'), '01/01/1900');
  assert.equal(serialDate(61, 'date'), '01/03/1900');
  assert.equal(serialDate(0, 'date', true), '01/01/1904');
  assert.equal(serialDate(46095.75, 'both'), '14/03/2026 18:00');
});

test('ODS : fusion, deux feuilles, et un million de lignes vides sans effort', async () => {
  const { sheets } = await openDocument('ponte.ods', await fixture('ponte.ods'));
  assert.deepEqual(sheets.map((s) => s.name), ['Ponte', 'Été']);
  assert.deepEqual(grid(sheets[0]), [['Œufs', 'Large', '·'], ['12,5', '', 'fin']]);
  assert.equal(sheets[0].more, false);
});

test('CSV : guillemets, retours à la ligne, séparateur deviné, 10 000 lignes au plus', async () => {
  const csv = async (name, text) => (await openDocument(name, typeof text === 'string' ? new TextEncoder().encode(text) : text)).sheets[0];
  assert.deepEqual(grid(await csv('ponte.csv', await fixture('ponte.csv'))), [['Nom', 'Note', 'Œufs'], ['Poule "Rousse"', 'deux\nlignes; ici', '12,5'], ['Blanche', '', '7']]);
  assert.deepEqual(grid(await csv('a.csv', '\ufeffa,b\n1,"x,y"')), [['a', 'b'], ['1', 'x,y']]);
  assert.deepEqual(grid(await csv('a.tsv', 'a\tb;c\n')), [['a', 'b;c']]);
  assert.deepEqual(grid(await csv('a.csv', '"jamais fermé')), [['jamais fermé']]);
  const long = await csv('a.csv', 'x,y\n'.repeat(12000));
  assert.equal(long.rows.length, 10000);
  assert.equal(long.more, true);
});
