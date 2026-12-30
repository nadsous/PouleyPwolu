import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { openDocument, decodeText } from '../engine/extension/lecteur/ouvrir.js';
import { openZip } from '../engine/extension/lecteur/zip.js';
import { parseXml } from '../engine/extension/lecteur/xml.js';
import { formatKind, serialDate } from '../engine/extension/lecteur/office/sheet.js';
import { opensInReader, fileName, readable } from '../engine/extension/lib/documents.js';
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

// ── PDF ──
const { Pdf, Lexer, Stream } = await import('../engine/extension/lecteur/pdf/parse.js');
const { Painter, pageLinks, pageMatrix } = await import('../engine/extension/lecteur/pdf/draw.js');
const filters = await import('../engine/extension/lecteur/pdf/filters.js');
const { md5, rc4 } = await import('../engine/extension/lecteur/pdf/crypt.js');
const { makeFunction, colorSpace } = await import('../engine/extension/lecteur/pdf/color.js');
const { readCmap } = await import('../engine/extension/lecteur/pdf/fonts.js');
const { TrueType } = await import('../engine/extension/lecteur/pdf/glyphs.js');
const { deflateSync } = await import('node:zlib');
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const string = (b) => Buffer.from(b).toString('latin1');
const lines = async (pdf, page = 0) => (await new Painter(pdf, null).page(pdf.pages[page], 1)).items.map((i) => i.s);

// PDF écrit à la main : { numéro: 'corps' }, table xref juste.
function pdfOf(objects, { trailer = '/Root 1 0 R', before = '', broken = false } = {}) {
  let out = before + '%PDF-1.7\n'; const at = {};
  for (const [n, body] of Object.entries(objects)) { at[n] = out.length - before.length; out += `${n} 0 obj\n${body}\nendobj\n`; }
  const size = Math.max(...Object.keys(objects).map(Number)) + 1; const start = out.length - before.length;
  out += `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let i = 1; i < size; i++) out += at[i] === undefined ? '0000000000 00000 f \n' : `${String(at[i] + (broken ? 7 : 0)).padStart(10, '0')} 00000 n \n`;
  return ascii(out + `trailer\n<< /Size ${size} ${trailer} >>\nstartxref\n${broken ? 3 : start}\n%%EOF`);
}
const content = (s, more = '') => `<< /Length ${s.length} ${more}>>\nstream\n${s}\nendstream`;
const simple = (text, more = {}) => ({ 1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 200 100] >>', 3: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>', 4: content(text), 5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', ...more });
const HELLO = 'BT /F 12 Tf 10 50 Td (Bonjour \\351t\\351) Tj ET';

test('PDF : table classique, octets avant l’en-tête, table fausse réparée', async () => {
  for (const options of [{}, { before: 'déchets\n' }, { broken: true }]) {
    const pdf = await Pdf.open(pdfOf(simple(HELLO), options));
    assert.deepEqual(await lines(pdf), ['Bonjour été'], JSON.stringify(options));
    assert.deepEqual([pdf.pages[0].width, pdf.pages[0].height], [200, 100]);
    assert.equal(!!pdf.repaired, !!options.broken);
  }
  const cut = pdfOf(simple(HELLO)); const pdf = await Pdf.open(cut.subarray(0, string(cut).indexOf('xref\n0')));
  assert.deepEqual(await lines(pdf), ['Bonjour été']);
});

test('PDF : une mise à jour ajoutée à la fin remplace l’ancien objet', async () => {
  const first = string(pdfOf(simple(HELLO))); const prev = first.lastIndexOf('xref\n0'); const at = first.length + 1;
  const body = `\n4 0 obj\n${content('BT /F 12 Tf 10 50 Td (Nouveau) Tj ET')}\nendobj\n`;
  const pdf = await Pdf.open(ascii(first + body + `xref\n4 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 6 /Root 1 0 R /Prev ${prev} >>\nstartxref\n${first.length + body.length}\n%%EOF`));
  assert.deepEqual(await lines(pdf), ['Nouveau']); assert.ok(!pdf.repaired);
});

test('PDF : polices intégrées, sommaire, liens, xref en flux et chiffrement', async () => {
  for (const [name, password] of [['guide.pdf', ''], ['guide-flux.pdf', ''], ['guide-rc4.pdf', ''], ['guide-aes128.pdf', 'poule'], ['guide-aes256.pdf', 'poule'], ['guide-aes128.pdf', 'coq'], ['guide-aes256.pdf', 'coq'], ['guide-rc4.pdf', 'coq']]) {
    const pdf = await Pdf.open(await fixture(name), password);
    assert.ok(!pdf.repaired, name); assert.equal(pdf.pages.length, 3);
    assert.deepEqual((await lines(pdf)).slice(0, 2), ['Bien démarrer', 'Le maïs doré près de la clôture.'], name + ' ' + password);
    assert.deepEqual((await pdf.outline()).map((o) => [o.title, o.level, o.page]), [['Bien démarrer', 0, 0], ['Les œufs', 1, 1], ['Le renard', 0, 2]]);
    const links = await pageLinks(pdf, pdf.pages[0]);
    assert.equal(links[0].url, 'https://example.com/guide'); assert.equal(links[1].page, 2);
  }
  for (const name of ['guide-aes128.pdf', 'guide-aes256.pdf']) {
    await assert.rejects(Pdf.open(await fixture(name)), (e) => e.password && !e.wrong);
    await assert.rejects(Pdf.open(await fixture(name), 'renard'), (e) => e.password && e.wrong);
  }
});

test('PDF : filtres', async () => {
  const text = 'Pouley pond des œufs '.repeat(50);
  assert.equal(Buffer.from(await filters.flate(deflateSync(text))).toString(), text);
  assert.equal(string(filters.asciiHex(ascii('50 6F 75 6C 65 7>'))), 'Poulep');
  assert.equal(string(filters.ascii85(ascii('87cURD]i,"Ebo80~>'))), 'Hello World!');
  assert.deepEqual([...filters.ascii85(ascii('z~>'))], [0, 0, 0, 0]);
  assert.equal(string(filters.runLength(Uint8Array.of(2, 65, 66, 67, 254, 68, 128, 9))), 'ABCDDD');
  assert.deepEqual([...filters.lzw(Uint8Array.of(0x80, 0x0b, 0x60, 0x50, 0x22, 0x0c, 0x0c, 0x85, 0x01))], [45, 45, 45, 45, 45, 65, 45, 45, 45, 66]);
  assert.deepEqual([...filters.predict(Uint8Array.of(2, 1, 2, 3, 2, 1, 1, 1), { predictor: 12, columns: 3 })], [1, 2, 3, 2, 3, 4]);
  assert.deepEqual([...filters.predict(Uint8Array.of(1, 5, 1, 1, 4, 1, 1, 1), { predictor: 15, columns: 3 })], [5, 6, 7, 6, 7, 8]);
  assert.deepEqual([...filters.predict(Uint8Array.of(1, 1, 1), { predictor: 2, columns: 3 })], [1, 2, 3]);
  await assert.rejects(filters.flate(deflateSync(Buffer.alloc(5e6)), 1e6), /démesuré/);
  assert.throws(() => filters.runLength(new Uint8Array(2000).fill(129), 1e4), /démesuré/);
});

test('PDF : MD5 et RC4 conformes aux valeurs publiées', () => {
  const hex = (b) => Buffer.from(b).toString('hex');
  assert.equal(hex(md5(ascii(''))), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(hex(md5(ascii('message digest'))), 'f96b697d7cb7938d525a2f31aaf161d0');
  assert.equal(hex(md5(ascii('1234567890'.repeat(8)))), '57edf4a22be3c955ac49da2e2107b67a');
  assert.equal(hex(rc4(ascii('Key'), ascii('Plaintext'))), 'bbf316e8d940af0ad3');
});

test('PDF : objets lus sans surprise', () => {
  const read = (s) => new Lexer(ascii(s)).next();
  assert.equal(string(read('(a\\(b\\)(c)\\n\\101\\\r\n!)')), 'a(b)(c)\nA!');
  assert.equal(read('/A#20B').name, 'A B');
  assert.deepEqual([read('-.5'), read('+3'), read('4.'), read('--5')], [-0.5, 3, 4, -5]);
  assert.equal(read('12 0 R').num, 12);
  assert.deepEqual(read('[1 0 0 1 0 0]'), [1, 0, 0, 1, 0, 0]);
  assert.throws(() => read('['.repeat(5000)), /imbriqué/);
});

test('PDF : boucles, flux démesurés et pages sans fin sont arrêtés', async () => {
  const opens = async (objects) => lines(await Pdf.open(pdfOf(objects)));
  // Page, longueur, formulaire et référence qui se désignent eux-mêmes.
  assert.deepEqual(await opens(simple(HELLO, { 2: '<< /Type /Pages /Kids [2 0 R 3 0 R 2 0 R] /MediaBox [0 0 9 9] >>' })), ['Bonjour été']);
  assert.deepEqual(await opens(simple(HELLO, { 4: content(HELLO).replace(/Length \d+/, 'Length 4 0 R') })), ['Bonjour été']);
  assert.deepEqual(await opens(simple(HELLO, { 5: '5 0 R' })), []);
  const form = simple('/X Do ' + HELLO, { 3: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /XObject << /X 6 0 R >> /Font << /F 5 0 R >> >> >>', 6: content('/X Do /X Do', '/Subtype /Form /BBox [0 0 9 9] ') });
  assert.deepEqual(await opens(form), ['Bonjour été']);
  // Vingt formulaires qui appellent chacun deux fois le suivant : un million de dessins.
  const chain = simple('/X7 Do', { 3: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources 6 0 R >>', 6: `<< /XObject << ${Array.from({ length: 21 }, (_, i) => `/X${i + 7} ${i + 7} 0 R`).join(' ')} >> >>` });
  for (let i = 7; i < 28; i++) chain[i] = content(`/X${i + 1} Do /X${i + 1} Do`, '/Subtype /Form /Resources 6 0 R ');
  await assert.rejects(opens(chain), /trop complexe/);
  const bomb = deflateSync(Buffer.alloc(130e6)); const objects = simple(HELLO, { 4: content(string(bomb), '/Filter /FlateDecode ') });
  await assert.rejects(opens(objects), /démesuré/);
  await assert.rejects(Pdf.open(ascii('%PDF-1.4\nrien')), /aucune page/);
});

test('PDF : seules les actions GoTo et URI donnent un lien', async () => {
  const link = (a) => `<< /Subtype /Link /Rect [0 0 9 9] /A << ${a} >> >>`;
  const pdf = await Pdf.open(pdfOf(simple(HELLO, { 3: `<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Annots [${link('/S /JavaScript /JS (app.alert\\(1\\))')} ${link('/S /Launch /F (cmd.exe)')} ${link('/S /SubmitForm /F (https://a.fr)')} ${link('/S /URI /URI (https://b.fr)')}] >>` })));
  assert.deepEqual((await pageLinks(pdf, pdf.pages[0])).map((l) => l.url), ['https://b.fr']);
});

test('PDF : ToUnicode, largeurs et espaces devinés', async () => {
  const { map } = readCmap(ascii('1 begincodespacerange <00><FF> endcodespacerange 1 beginbfchar <01> <00660069> endbfchar 2 beginbfrange <02> <04> <0041> <05> <06> [<0058> <0059>] endbfrange'));
  assert.deepEqual([1, 2, 4, 5, 6].map((c) => map.get(c)), ['fi', 'A', 'C', 'X', 'Y']);
  assert.ok(readCmap(ascii('1 beginbfrange <0000> <FFFFFFFF> <0041> endbfrange')).map.size <= 65536);
  const pdf = await Pdf.open(pdfOf(simple('BT /F 10 Tf 10 50 Td [(Deux) -400 (mots) -5000 (loin)] TJ 0 -20 Td (Ligne) Tj ET')));
  assert.deepEqual(await lines(pdf), ['Deux mots', 'loin', 'Ligne']);
});

test('PDF : fonctions, couleurs et rotation', async () => {
  const pdf = await Pdf.open(pdfOf(simple(HELLO))); const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1, `${a} ≠ ${b}`));
  const dict = (s) => new Lexer(ascii(s)).next();
  assert.deepEqual((await makeFunction(pdf, dict('<< /FunctionType 2 /Domain [0 1] /C0 [0 1] /C1 [1 0] /N 1 >>')))([0.25]), [0.25, 0.75]);
  const calc = new Stream(dict('<< /FunctionType 4 /Domain [0 1] /Range [0 1 0 1] >>'), ascii('{ dup 0.5 gt { 1 exch sub } { 2 mul } ifelse 0.1 exch }'));
  assert.deepEqual((await makeFunction(pdf, calc))([0.25]), [0.1, 0.5]);
  near((await colorSpace(pdf, dict('/DeviceCMYK'))).rgb([0, 1, 1, 0]), [255, 0, 0]);
  near((await colorSpace(pdf, dict('[/Indexed /DeviceRGB 1 <000000FF8000>]'))).rgb([1]), [255, 128, 0]);
  near((await colorSpace(pdf, dict('[/Lab << /WhitePoint [0.9642 1 0.8249] >>]'))).rgb([100, 0, 0]), [255, 255, 255]);
  // Le coin bas gauche de la page va au bon coin de l'écran.
  const corner = (rotate) => { const m = pageMatrix({ box: [0, 0, 200, 100], rotate }, 1); return [m[4], m[5]].map((v) => v + 0); };
  assert.deepEqual([0, 90, 180, 270].map(corner), [[0, 100], [0, 0], [200, 0], [100, 200]]);
});

test('PDF : police CFF, contours à la bonne taille', async () => {
  const pdf = await Pdf.open(await fixture('cff.pdf')); assert.deepEqual(await lines(pdf), ['Poule été']);
  const [font] = pdf.fonts.values(); assert.equal(font.missing, false);
  const glyphs = font.decode(new Uint8Array()); assert.deepEqual(glyphs, []);
  const all = []; const decode = font.decode; font.decode = (b) => { const g = decode(b); all.push(...g); return g; }; await lines(pdf);
  const drawn = all.filter((g) => g.text.trim()); assert.equal(drawn.length, 8);
  for (const g of drawn) { const nums = g.path.filter(Number.isFinite); assert.ok(g.path.length > 10 && Math.max(...nums) / g.unit < 1.1 && Math.min(...nums) / g.unit > -0.4, g.text); }
});

test('PDF : contours TrueType, et police abîmée sans blocage', async () => {
  const bytes = new Uint8Array(await readFile(new URL('../engine/extension/sidebar/Onest-Regular.ttf', import.meta.url)));
  const font = new TrueType(bytes); const cmap = font.cmaps['3,1'] || font.cmaps['0,3'];
  const o = font.outline(cmap.get('é'.charCodeAt(0))); assert.ok(o.length > 40 && o.every(Number.isFinite)); assert.equal(o[0], 0); assert.equal(o.at(-1), 4);
  let seed = 7; const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
  for (let i = 0; i < 30; i++) { const bad = bytes.slice(); for (let k = 0; k < 200; k++) bad[random() % bad.length] = random() & 255; try { const f = new TrueType(bad); for (let g = 0; g < 50; g++) f.outline(g); } catch {} }
});

test('Ouverture automatique : bons types, jamais une page, un cadre ou un envoi', () => {
  const ask = (url, type, more = {}, disposition) => opensInReader({ url, method: 'GET', type: 'main_frame', statusCode: 200, responseHeaders: [{ name: 'Content-Type', value: type }, ...(disposition ? [{ name: 'content-disposition', value: disposition }] : [])], ...more });
  const word = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  for (const args of [['https://a.fr/x', 'application/pdf'], ['https://a.fr/x', 'Application/PDF; charset=binary'], ['https://a.fr/x', word], ['https://a.fr/f.docx?v=1', 'application/octet-stream'], ['https://a.fr/f.csv', 'text/plain'],
    ['https://a.fr/x', 'text/csv'], ['https://a.fr/get', 'application/octet-stream', {}, 'attachment; filename="facture.pdf"'], ['https://a.fr/x', 'application/pdf', {}, 'attachment'], ['https://a.fr/f.ods', '']]) assert.equal(ask(...args), true, args.join(' '));
  for (const args of [['https://a.fr/f.pdf', 'text/html'], ['https://a.fr/f.zip', 'application/zip'], ['https://a.fr/f.txt', 'text/plain'], ['https://a.fr/x', 'application/octet-stream'], ['https://a.fr/f.png', 'image/png'],
    ['https://a.fr/f.pdf', 'application/pdf', { method: 'POST' }], ['https://a.fr/f.pdf', 'application/pdf', { type: 'sub_frame' }], ['https://a.fr/f.pdf', 'application/pdf', { statusCode: 404 }], ['https://a.fr/f.pdf', 'application/pdf', { statusCode: 302 }], ['ftp://a.fr/f.pdf', 'application/pdf']]) assert.equal(ask(...args), false, JSON.stringify(args));
});

test('Nom du document : serveur, adresse, et rien de dangereux', () => {
  assert.equal(fileName('https://a.fr/x/rapport%20final.pdf?a=1'), 'rapport final.pdf');
  assert.equal(fileName('https://a.fr/x', "attachment; filename=\"a.pdf\"; filename*=UTF-8''%C3%A9t%C3%A9.pdf"), 'été.pdf');
  assert.equal(fileName('https://a.fr/get', 'inline', 'application/pdf'), 'get.pdf');
  assert.equal(fileName('https://a.fr/', '', 'text/csv; charset=utf-8'), 'document.csv');
  assert.equal(fileName('https://a.fr/x', 'attachment; filename="..\\\\..\\\\C:/a\u202efdp.pdf"'), 'afdp.pdf');
  assert.equal(fileName('https://a.fr/%E0%A4%A'), '%E0%A4%A');
  assert.ok(readable('a.PDF') && readable('a.md') && !readable('a.exe') && !readable('pdf'));
});
