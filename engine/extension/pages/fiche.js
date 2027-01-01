// Aperçu de la fiche avant toute copie (core/inspiration.js, lib/fiche.js).
import { html, css, markdown, forAI } from '../lib/fiche.js';

const $ = (id) => document.getElementById(id);
const { fiche: data } = await chrome.storage.session.get('fiche');
$('sheet').hidden = !data;
$('none').hidden = !!data;
for (const id of ['save', 'copy-css', 'copy-ai']) $(id).hidden = !data;
if (data) {
  const { fiche, image } = data;
  const say = (text) => { $('status').textContent = text; clearTimeout(say.t); say.t = setTimeout(() => { $('status').textContent = ''; }, 2600); };
  // Le bouton cliqué répond lui-même, sans changer de largeur.
  const done = (b) => {
    b.label ??= b.textContent;
    b.style.minWidth = b.offsetWidth + 'px';
    b.textContent = 'Copié';
    clearTimeout(b.timer);
    b.timer = setTimeout(() => { b.textContent = b.label; b.style.minWidth = ''; }, 1400);
  };
  const copy = (text, what, b) => navigator.clipboard.writeText(text).then(() => { done(b); say(what + ' : copié'); }, () => say('Copie impossible'));
  const style = () => css(fiche, { variables: $('vars').checked });

  $('image').hidden = !image;
  $('no-image').hidden = !!image;
  if (image) { $('image').src = image; $('image').style.width = fiche.width + 'px'; }
  if (fiche.behind) document.documentElement.style.setProperty('--behind', fiche.behind);
  // Calque isolé : ni les styles de cette page ni un script ne s'y mélangent.
  const root = $('again').attachShadow({ mode: 'closed' });
  root.append(...new DOMParser().parseFromString(html(fiche), 'text/html').body.childNodes);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css(fiche) + '.element { margin: 0 !important; }');
  root.adoptedStyleSheets = [sheet];
  $('again').style.width = fiche.width + 'px';
  $('missing').hidden = !fiche.missing.length;
  $('missing').append(...fiche.missing.map((t) => Object.assign(document.createElement('li'), { textContent: t })));

  const views = { 't-md': () => markdown(fiche), 't-html': () => html(fiche), 't-css': style };
  const tabs = Object.keys(views);
  let view = 't-md';
  const show = (id) => {
    view = id;
    for (const t of tabs) { $(t).setAttribute('aria-selected', String(t === id)); $(t).tabIndex = t === id ? 0 : -1; }
    $('text').textContent = views[id]();
  };
  for (const t of tabs) {
    $(t).onclick = () => show(t);
    $(t).onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(tabs.indexOf(t) + d + 3) % 3]; show(n); $(n).focus(); } };
  }
  $('vars').onchange = () => show('t-css');
  show(view);

  $('copy-ai').onclick = () => copy(forAI(fiche), 'Consigne et fiche', $('copy-ai'));
  $('copy-css').onclick = () => copy(style(), 'CSS', $('copy-css'));
  $('copy-image').hidden = !image;
  const blob = async () => (await fetch(image)).blob();
  $('copy-image').onclick = async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': await blob() })]); done($('copy-image')); say('Image : copiée'); } catch { say('Copie impossible'); }
  };
  $('save').onclick = async () => {
    const stamp = new Date().toLocaleString('sv').replace(/[ :]/g, '-');
    const folder = `PouleyPwolu/Fiches/${fiche.site.replace(/[^a-z0-9.-]/gi, '_') || 'page'}_${stamp}/`;
    const files = [['fiche.md', new Blob([markdown(fiche)], { type: 'text/markdown' })], ['style.css', new Blob([style()], { type: 'text/css' })]];
    if (image) files.push(['element.png', await blob()]);
    try {
      for (const [name, content] of files) {
        const url = URL.createObjectURL(content);
        await chrome.downloads.download({ url, filename: folder + name, saveAs: false });
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      say('Enregistrée dans Téléchargements › PouleyPwolu › Fiches');
    } catch { say('Enregistrement impossible'); }
  };

  const ais = await chrome.runtime.sendMessage({ type: 'fiche.assistants' }).catch(() => null);
  if (ais) { $('ai').append(...ais.list.map((a) => new Option(a.label, a.id))); $('ai').value = ais.chosen; }
  $('open').onclick = async () => {
    const text = forAI(fiche);
    // Au-delà, plusieurs assistants coupent l'adresse : la fiche est copiée, à coller.
    const fits = encodeURIComponent(text).length < 6000;
    if (!fits) { try { await navigator.clipboard.writeText(text); } catch { return say('Copie impossible'); } }
    chrome.runtime.sendMessage({ type: 'fiche.open', id: $('ai').value, text: fits ? text : '' });
    say(fits ? 'Ouvert avec le texte' : 'Fiche trop longue pour un lien : copiée, colle-la avec Ctrl+V');
  };
}
document.documentElement.dataset.ready = '1';
