// Règles réseau : liste et éditeur. Tout est vérifié et appliqué par core/regles.js.
import { isSecurity, isSensitive } from '../lib/regles.js';

const $ = (id) => document.getElementById(id);
const form = $('editor');
const F = form.elements;
let rules = [];
let editing = null;

const say = (text) => { $('status').textContent = text; clearTimeout(say.t); say.t = setTimeout(() => { $('status').textContent = ''; }, 4000); };
async function ask(task, data) {
  const r = await chrome.runtime.sendMessage({ type: 'regles', task, data });
  rules = r.rules;
  draw();
  return r;
}
const act = async (task, data) => { const { error } = await ask(task, data); if (error) say(error); };

const NAMES = { block: 'Bloquer', redirect: 'Rediriger' };
const title = (r) => NAMES[r.action] || (r.op === 'remove' ? 'Retirer' : 'Ajouter') + ' un en-tête de ' + (r.where === 'response' ? 'réponse' : 'requête');
function detail(r) {
  if (r.action === 'block') return r.url;
  if (r.action === 'redirect') return `${r.url} → ${r.to}`;
  return r.header + (r.op === 'set' ? ': ' + (isSensitive(r) ? '••••' : r.value) : '') + (r.url ? ` sur ${r.url}` : '');
}
const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

function draw() {
  const on = rules.filter((r) => r.on).length;
  $('count').textContent = on ? `${on} active${on > 1 ? 's' : ''}` : 'aucune active';
  $('off').hidden = !on;
  $('export').disabled = !rules.length;
  $('none').hidden = !!rules.length || !form.hidden;
  $('rules').replaceChildren(...rules.map((r) => {
    const toggle = make('input', { type: 'checkbox', className: 'switch', checked: r.on, onchange: () => act('save', { rule: { ...r, on: !r.on } }) });
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-label', `Activer : ${title(r)}, ${r.site}`);
    const button = (text, run) => make('button', { type: 'button', textContent: text, onclick: run });
    return make('div', { className: 'rule' + (r.on ? ' on' : '') }, toggle,
      make('div', {}, make('b', {}, title(r), make('small', { textContent: `depuis ${r.site} · ${r.keep ? 'gardée' : 'jusqu’à la fermeture'}` })), make('code', { textContent: detail(r) })),
      make('div', { className: 'do' }, button('Modifier', () => edit(r)), button('Dupliquer', () => act('copy', { id: r.id })), button('Supprimer', () => act('remove', { id: r.id }))));
  }));
}

function shape() {
  const action = F.action.value;
  for (const el of form.querySelectorAll('[data-for]')) el.hidden = el.dataset.for !== action;
  $('url-name').textContent = action === 'header' ? 'Adresse demandée (facultatif)' : 'Adresse demandée';
  $('url-help').textContent = action === 'header' ? 'Vide : toutes les requêtes du site de départ.' : '* remplace n’importe quelle suite.';
  $('value-box').hidden = F.op.value === 'remove';
  const rule = { action, header: F.header.value.trim(), where: F.where.value };
  $('danger').hidden = !isSecurity(rule);
  $('keep-help').textContent = isSensitive(rule) && F.op.value === 'set'
    ? 'Attention : la valeur serait enregistrée en clair sur ce PC.' : 'Sinon, la règle disparaît à la fermeture.';
}
function flag(field, message = '') {
  for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
  $('error').textContent = message;
  if (field && F[field]?.setAttribute) { F[field].setAttribute('aria-invalid', 'true'); F[field].focus(); }
}
function edit(r) {
  editing = r?.id || null;
  form.reset();
  for (const [k, v] of Object.entries({ site: new URLSearchParams(location.search).get('site') || '', ...r })) {
    if (k === 'keep') F.keep.checked = v; else if (F[k]) F[k].value = v;
  }
  flag();
  form.hidden = false;
  shape();
  draw();
  scrollTo(0, 0);
  F[F.site.value ? 'url' : 'site'].focus();
}
const shut = () => { form.hidden = true; draw(); };

form.oninput = shape;
form.onsubmit = async (e) => {
  e.preventDefault();
  const { error, field } = await ask('save', { rule: { ...Object.fromEntries(new FormData(form)), keep: F.keep.checked, on: true, id: editing } });
  if (error) return flag(field, error);
  shut();
  say('Règle active. Recharge le site pour l’essayer.');
};
$('cancel').onclick = shut;
$('new').onclick = () => edit();
$('off').onclick = () => act('off');
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  const [file] = $('file').files;
  if (!file) return;
  $('file').value = '';
  if (file.size > 1e6) return say('Fichier trop gros.');
  const { error, added } = await ask('import', { text: await file.text() });
  say(error || `${added} règle${added > 1 ? 's importées' : ' importée'}, désactivée${added > 1 ? 's' : ''}.`);
};
$('export').onclick = async () => {
  const { text } = await ask('export');
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  make('a', { href: url, download: 'regles-reseau.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  say('Exporté, sans les valeurs des en-têtes sensibles.');
};
addEventListener('focus', () => ask('list')); // « Tout couper » depuis la barre
await ask('list');
document.documentElement.dataset.ready = '1';
