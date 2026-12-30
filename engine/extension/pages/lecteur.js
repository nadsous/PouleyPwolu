// Lecteur de documents (pouley://lecteur). La conversion est dans lecteur/, cette page ne fait
// que l'affichage : tout se passe sur l'ordinateur, sans requête.
import { openDocument, MAX_FILE } from '../lecteur/ouvrir.js';
import { build, el } from '../lecteur/vue.js';

const $ = (id) => document.getElementById(id);
const LEVELS = [50, 67, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
let file = null;
let zoom = 100;
let urls = [];
let turn = 0; // seul le dernier fichier demandé s'affiche

const theme = (state) => { document.documentElement.dataset.theme = state?.settings?.theme === 'light' ? 'light' : 'nads'; };
chrome.storage.local.get('state').then(({ state }) => theme(state)).catch(() => {});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.state) theme(changes.state.newValue); });
$('hen').innerHTML = PouleySprites.toSvg(PouleySprites.POULE);

function message(title, hint, rescue) {
  $('title').textContent = title;
  $('hint').textContent = hint;
  $('rescue').hidden = !rescue;
  $('empty').hidden = false;
  $('view').hidden = $('bar').hidden = $('note').hidden = $('sheets').hidden = true;
  document.body.classList.add('vide');
}

async function show(next) {
  if (!next) return;
  const mine = ++turn;
  file = next;
  document.title = file.name;
  // Un petit document s'ouvre sans clignoter : le message n'apparaît que si c'est long.
  const slow = setTimeout(() => { if (mine === turn) message('Ouverture…', file.name, false); }, 250);
  try {
    if (file.size > MAX_FILE) throw new Error('Ce fichier dépasse 200 Mo.');
    const doc = await openDocument(file.name, new Uint8Array(await file.arrayBuffer()));
    if (mine !== turn) return;
    const old = urls;
    urls = [];
    if (doc.sheets) tabs(doc.sheets);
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
    if (!doc.sheets) note(doc.note);
    $('empty').hidden = true;
    $('view').hidden = $('bar').hidden = false;
    document.body.classList.remove('vide');
    setZoom(100);
    scrollTo(0, 0);
    $('view').focus({ preventScroll: true });
  } catch (error) {
    if (mine !== turn) return;
    console.warn('[lecteur]', error);
    // Nos messages sont en français ; une erreur imprévue du moteur ne l'est pas.
    message(error.constructor === Error ? error.message : 'Ce document n’a pas pu être lu.', file.name, true);
  } finally { clearTimeout(slow); }
}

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
  $('view').style.setProperty('--zoom', zoom / 100);
  $('level').textContent = zoom + ' %';
  $('less').disabled = zoom <= LEVELS[0];
  $('more').disabled = zoom >= LEVELS.at(-1);
}
const step = (up) => setZoom((up ? LEVELS.find((l) => l > zoom) : LEVELS.findLast((l) => l < zoom)) ?? zoom);

function save() {
  if (!file) return;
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
$('print').onclick = () => print();
$('save').onclick = $('rescue').onclick = save;
$('open').onclick = $('choose').onclick = () => $('file').click();
$('file').onchange = () => { show($('file').files[0]); $('file').value = ''; };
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
if (location.hash === '#choisir') $('choose').focus();
