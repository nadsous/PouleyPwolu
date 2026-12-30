// Lecteur de documents (pouley://lecteur). La conversion est dans lecteur/, cette page ne fait
// que l'affichage : tout se passe sur l'ordinateur, sans requête.
import { openDocument, MAX_FILE } from '../lecteur/ouvrir.js';
import { build, el } from '../lecteur/vue.js';
import { PdfView } from './lecteur-pdf.js';
import { fileName } from '../lib/documents.js';

const $ = (id) => document.getElementById(id);
const LEVELS = [50, 67, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
let file = null;
let from = ''; // adresse d'origine, pour un document du web
let zoom = 100;
let urls = [];
let pdf = null;
let turn = 0; // seul le dernier fichier demandé s'affiche

const theme = (state) => { document.documentElement.dataset.theme = state?.settings?.theme === 'light' ? 'light' : 'nads'; };
chrome.storage.local.get('state').then(({ state }) => theme(state)).catch(() => {});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.state) theme(changes.state.newValue); });
$('hen').innerHTML = PouleySprites.toSvg(PouleySprites.POULE);

function message(title, hint, rescue, lock) {
  $('lock').hidden = !lock;
  $('choose').classList.toggle('primary', !lock);
  $('title').textContent = title;
  $('hint').textContent = hint;
  $('rescue').hidden = !rescue;
  $('empty').hidden = false;
  $('view').hidden = $('bar').hidden = $('note').hidden = $('sheets').hidden = true;
  document.body.classList.add('vide');
}

async function show(next, password, origin = '') {
  if (!next) return;
  from = origin;
  const mine = ++turn;
  file = next;
  closePdf();
  document.title = file.name;
  // Un petit document s'ouvre sans clignoter : le message n'apparaît que si c'est long.
  const slow = setTimeout(() => { if (mine === turn) message('Ouverture…', file.name, false); }, 250);
  try {
    if (file.size > MAX_FILE) throw new Error('Ce fichier dépasse 200 Mo.');
    const doc = await openDocument(file.name, new Uint8Array(await file.arrayBuffer()));
    if (mine !== turn) return;
    const old = urls;
    urls = [];
    if (doc.pdf) { note(''); $('view').replaceChildren(); await openPdf(mine, password); if (mine !== turn) return; } else if (doc.sheets) tabs(doc.sheets);
    else {
      const paper = document.createElement('article');
      paper.className = 'paper' + (doc.nodes[0]?.tag === 'pre' ? ' text' : '');
      paper.append(...doc.nodes.map((n) => build(n, document, urls)));
      $('view').replaceChildren(paper);
    }
    $('sheets').hidden = !(doc.sheets?.length > 1);
    document.body.classList.toggle('grid', !!doc.sheets);
    old.forEach((u) => URL.revokeObjectURL(u));
    $('name').textContent = $('name').title = file.name;
    $('from').textContent = from ? new URL(from).host : '';
    $('from').title = from;
    $('other').hidden = !(doc.pdf && from);
    if (!doc.sheets && !doc.pdf) note(doc.note);
    $('empty').hidden = true;
    $('view').hidden = $('bar').hidden = false;
    document.body.classList.remove('vide');
    document.body.classList.toggle('has-pdf', !!doc.pdf);
    setZoom(100);
    scrollTo(0, 0);
    if (pdf) pdf.where();
    $('view').focus({ preventScroll: true });
  } catch (error) {
    if (mine !== turn) return;
    closePdf();
    if (error.password) { message(error.message, file.name, true, true); $('pass').value = ''; $('pass').focus(); return; }
    console.warn('[lecteur]', error);
    // Nos messages sont en français ; une erreur imprévue du moteur ne l'est pas.
    message(error.constructor === Error ? error.message : 'Ce document n’a pas pu être lu.', file.name, true);
  } finally { clearTimeout(slow); }
}

// PDF : pages, sommaire et recherche.
function closePdf() {
  pdf?.close(); pdf = null;
  for (const id of ['nav', 'toc', 'search', 'finder', 'outline']) $(id).hidden = true;
  for (const id of ['toc', 'search']) toggle(id, false);
}
async function openPdf(mine, password) {
  const mineView = pdf = new PdfView(file, {
    view: $('view'),
    bar: () => $('bar').offsetHeight,
    onPage: (n, count) => { if (document.activeElement !== $('page')) $('page').value = n; $('count').textContent = '/ ' + count; $('page').style.width = String(count).length + 1.5 + 'ch'; $('prev').disabled = n <= 1; $('next').disabled = n >= count; },
    onNote: note,
    onFind: found,
  });
  // La page doit être visible pour que ses dimensions soient justes.
  $('view').hidden = false;
  try { await mineView.open(password); } finally { if (mine !== turn) mineView.close(); }
  if (mine !== turn) return;
  $('nav').hidden = $('search').hidden = false;
  $('toc').hidden = !mineView.outline.length;
  $('outline').replaceChildren(...mineView.outline.map((o) => {
    const b = document.createElement('button');
    b.textContent = b.title = o.title || 'Sans titre';
    b.style.paddingLeft = 12 + Math.min(o.level, 6) * 14 + 'px';
    b.disabled = o.page === undefined;
    b.onclick = () => { mineView.go(o.page, o.y); if (innerWidth < 900) toggle('toc', false); };
    return b;
  }));
}
function toggle(id, on = $(id).getAttribute('aria-expanded') !== 'true') {
  const panel = $($(id).getAttribute('aria-controls'));
  panel.hidden = !on; $(id).setAttribute('aria-expanded', on);
  document.body.classList.toggle('with-' + id, on);
}
function found() {
  if (!pdf) return;
  const { count, at, done } = pdf.scan();
  $('found').textContent = !pdf.query ? '' : count ? `${at || 1} / ${count}${done ? '' : '…'}` : done ? 'Aucun résultat' : 'Recherche…';
}
function finder(on) {
  toggle('search', on);
  if (on) { $('find').focus(); $('find').select(); if ($('find').value) { pdf.find($('find').value); found(); } } else { pdf?.find(''); $('view').focus({ preventScroll: true }); }
}
let typing = 0;
$('toc').onclick = () => toggle('toc');
$('search').onclick = () => { if ($('finder').hidden) finder(true); else { $('find').focus(); $('find').select(); } };
$('find').oninput = () => { clearTimeout(typing); typing = setTimeout(() => { pdf?.find($('find').value); found(); }, 120); };
$('finder').onsubmit = (e) => { e.preventDefault(); pdf?.step(1); };
$('find-prev').onclick = () => pdf?.step(-1);
$('find-close').onclick = () => finder(false);
$('finder').onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); finder(false); } else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); pdf?.step(-1); } };
$('prev').onclick = () => pdf.go(pdf.current - 1);
$('next').onclick = () => pdf.go(pdf.current + 1);
$('page').onfocus = () => $('page').select();
$('page').onblur = () => { if (pdf) $('page').value = pdf.current + 1; };
$('page').onkeydown = (e) => { if (e.key !== 'Enter') return; const n = parseInt($('page').value, 10); $('view').focus({ preventScroll: true }); if (n > 0) pdf.go(n - 1); };
$('lock').onsubmit = (e) => { e.preventDefault(); show(file, $('pass').value, from); };
addEventListener('keydown', (e) => {
  if (!pdf || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.target.matches('input')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); $('prev').click(); } else if (e.key === 'ArrowRight') { e.preventDefault(); $('next').click(); }
});

function note(text) { $('note').textContent = text || ''; $('note').hidden = !text; }

// Tableur : une feuille affichée à la fois, avec les lettres et les numéros d'un tableur.
const letters = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
function tabs(sheets) {
  const pick = (i, focus) => {
    const s = sheets[i];
    const head = el('tr', {}, [el('th'), ...Array.from({ length: s.width }, (_, x) => el('th', { scope: 'col' }, [letters(x)]))]);
    const rows = s.rows.map((r, y) => el('tr', {}, [el('th', { scope: 'row' }, [String(y + 1)]), ...r.filter((c) => !c.hidden).map((c) => el('td', { class: c.num ? 'num' : null, colspan: c.span, rowspan: c.down }, c.text ? [c.text] : []))]));
    $('view').replaceChildren(s.rows.length ? build(el('table', { class: 'sheet' }, [el('thead', {}, [head]), el('tbody', {}, rows)]), document, urls) : build(el('p', { class: 'blank' }, ['Cette feuille est vide.']), document, urls));
    $('view').scrollTo(0, 0);
    note(s.more ? 'Feuille très grande : seul le début est affiché. Télécharge le fichier pour tout voir.' : '');
    buttons.forEach((b, k) => { b.setAttribute('aria-selected', k === i); b.tabIndex = k === i ? 0 : -1; });
    if (focus) buttons[i].focus();
  };
  const buttons = sheets.map((s, i) => {
    const b = document.createElement('button');
    b.role = 'tab';
    b.textContent = s.name;
    b.setAttribute('aria-controls', 'view');
    b.onclick = () => pick(i);
    b.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); pick((i + d + sheets.length) % sheets.length, true); } };
    return b;
  });
  $('sheets').replaceChildren(...buttons);
  pick(0);
}

function setZoom(value) {
  zoom = value;
  if (pdf) pdf.setZoom(zoom / 100); else $('view').style.setProperty('--zoom', zoom / 100);
  $('level').textContent = zoom + ' %';
  $('less').disabled = zoom <= LEVELS[0];
  $('more').disabled = zoom >= LEVELS.at(-1);
}
const step = (up) => setZoom((up ? LEVELS.find((l) => l > zoom) : LEVELS.findLast((l) => l < zoom)) ?? zoom);

function save() {
  // Document du web qui n'a pas pu être lu : Firefox le télécharge lui-même.
  if (!file) { if (from) chrome.downloads.download({ url: from }).catch((e) => message('Téléchargement impossible', e.message, true)); return; }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

$('less').onclick = () => step(false);
$('more').onclick = () => step(true);
$('level').onclick = () => setZoom(100);
$('print').onclick = async () => {
  const view = pdf;
  if (!view) { print(); return; }
  // Toutes les pages doivent être dessinées avant l'impression.
  if (view.printing) return;
  const before = $('note').hidden ? '' : $('note').textContent;
  view.printing = true;
  try { if (await view.printable((n, count) => note(`Préparation de l’impression : ${n} / ${count}`))) { note(before); print(); } } catch (e) { note(e.message); } finally { view.printing = false; view.printed(); }
};
$('other').onclick = () => chrome.runtime.sendMessage({ type: 'lecteur.firefox', url: from });
$('save').onclick = $('rescue').onclick = save;
$('open').onclick = $('choose').onclick = () => $('file').click();
$('file').onchange = () => { show($('file').files[0]); $('file').value = ''; };
// Lien interne d'un document : l'adresse de la page (#url=…) ne doit pas changer.
$('view').addEventListener('click', (e) => {
  const link = e.target.closest?.('.paper a[href^="#"]');
  if (!link) return;
  e.preventDefault();
  document.getElementById(link.getAttribute('href').slice(1))?.scrollIntoView({ block: 'center' });
});
let wheel = 0;
addEventListener('wheel', (e) => {
  if (!e.ctrlKey || $('bar').hidden) return;
  e.preventDefault();
  if (e.timeStamp - wheel < 60) return; // pavé tactile : un cran à la fois
  wheel = e.timeStamp;
  step(e.deltaY < 0);
}, { passive: false });

// Déposer un fichier marche partout dans la page.
const hasFile = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragover', (e) => { if (hasFile(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; document.body.classList.add('drop'); } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', (e) => { document.body.classList.remove('drop'); if (hasFile(e)) { e.preventDefault(); show(e.dataTransfer.files[0]); } });

// Document du web (#url=…) ou téléchargé (#fichier=numéro).
async function web(url) {
  const mine = ++turn;
  from = url; file = null;
  const host = new URL(url).host;
  document.title = fileName(url);
  const slow = setTimeout(() => { if (mine === turn) message('Ouverture…', host, false); }, 250);
  try {
    const r = await fetch(url, { credentials: 'include' });
    if (!r.ok) throw new Error(`Le site a répondu par une erreur (${r.status}).`);
    const type = r.headers.get('content-type') || '';
    if (/^text\/html/i.test(type)) throw new Error('Le site a envoyé une page à la place du document.');
    const total = Number(r.headers.get('content-length')) || 0;
    if (total > MAX_FILE) throw new Error('Ce fichier dépasse 200 Mo.');
    const parts = []; let size = 0; let shown = 0;
    for (const reader = r.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (mine !== turn) { reader.cancel(); return; }
      size += value.length; parts.push(value);
      if (size > MAX_FILE) { reader.cancel(); throw new Error('Ce fichier dépasse 200 Mo.'); }
      if (performance.now() - shown > 200) { shown = performance.now(); if ($('title').textContent === 'Ouverture…') $('hint').textContent = `${host} · ${(size / 1e6).toFixed(1)} Mo${total > size ? ' sur ' + (total / 1e6).toFixed(1) : ''}`; }
    }
    if (mine === turn) await show(new File(parts, fileName(r.url, r.headers.get('content-disposition') || '', type), { type: type.split(';')[0] }), undefined, url);
  } catch (e) {
    if (mine === turn) message(e.constructor === Error ? e.message : 'Le document n’a pas pu être récupéré.', host, true);
  } finally { clearTimeout(slow); }
}
async function downloaded(id) {
  try {
    const [d] = await chrome.downloads.search({ id });
    if (!d) throw new Error('Ce téléchargement n’est plus dans la liste.');
    await show(new File([await browser.pouleyPrivate.readDownload(d.filename)], d.filename.split(/[\\/]/).pop()));
  } catch (e) { message(e.message, 'Ouvre-le depuis son dossier, ou choisis-le ici.', false); }
}
function start() {
  const to = new URLSearchParams(location.hash.slice(1));
  if (/^https?:/.test(to.get('url') || '')) web(to.get('url'));
  else if (/^\d+$/.test(to.get('fichier') || '')) downloaded(Number(to.get('fichier')));
  else if (location.hash === '#choisir') $('choose').focus();
}
start();
// D'un document à l'autre dans le même onglet, seule la fin de l'adresse change.
addEventListener('hashchange', () => { if (/^#(url|fichier)=/.test(location.hash)) start(); });
