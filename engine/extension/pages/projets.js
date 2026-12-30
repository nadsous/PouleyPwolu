import { models, nextDue, promptFor } from '../lib/local-model.js';
const $ = id => document.getElementById(id);
for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = PouleyIcons.svg(el.dataset.icon);
const api = browser.pouleyPrivate;
const local = browser.storage.local;
const fields = ['name', 'notes', 'task', 'due', 'interval'];
const status = text => { $('status').textContent = text; };
const key = id => 'project-' + id;
let active;
let dirty = false;
let runningId;
let projects = [];
const dueNow = p => !p.done && p.due && Date.parse(p.due) <= Date.now();
const format = date => date.toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
function show() {
  const filter = $('filter').value.trim().toLowerCase();
  const buttons = [];
  for (const p of projects) {
    if (![p.name, p.notes, p.task].join(' ').toLowerCase().includes(filter)) continue;
    const button = document.createElement('button');
    button.setAttribute('aria-current', String(p.id === active?.id));
    const caption = document.createElement('small');
    caption.textContent = p.done ? 'Terminé' : dueNow(p) ? 'À faire' : p.due ? format(new Date(p.due)) : 'Sans échéance';
    if (dueNow(p)) caption.className = 'due';
    button.append(p.name, caption);
    button.onclick = () => { if (discard()) edit(p); };
    buttons.push(button);
  }
  $('projects').replaceChildren(...buttons);
  $('count').textContent = projects.length;
  $('empty').hidden = !!buttons.length;
  $('empty').textContent = projects.length ? 'Aucun résultat.' : 'Enregistre ta première fiche pour la retrouver ici.';
}
async function refresh() {
  const { projectIds = [] } = await local.get('projectIds');
  const records = await local.get(projectIds.map(key));
  projects = Object.values(records).sort((a, b) => Number(!!dueNow(b)) - Number(!!dueNow(a)) || b.updated - a.updated);
  show();
}
function syncEditor() {
  $('letters').textContent = $('notes').value.length.toLocaleString('fr-FR') + ' / 8 000';
  $('schedule').textContent = $('due').value ? format(new Date($('due').value)) : '';
  $('management').hidden = !active.id;
  $('save').textContent = dirty || !active.id ? 'Enregistrer' : 'Enregistré';
}
function method(local) {
  $('local').setAttribute('aria-pressed', String(local));
  $('remote').setAttribute('aria-pressed', String(!local));
  $('onDevice').hidden = !local;
  $('linked').hidden = local;
}
$('local').onclick = () => method(true);
$('remote').onclick = () => method(false);
$('auto').onchange = () => { if ($('auto').checked) method(true); };
function edit(p = {}) {
  active = p;
  if (p.model && !Array.from($('model').options).some(o => o.value === p.model)) $('model').add(new Option(p.model, p.model));
  $('model').value = p.model || '';
  $('auto').checked = !!p.auto;
  $('stop').hidden = !p.auto && (!runningId || runningId !== p.id);
  $('answer').textContent = p.error || p.answer || '';
  for (const field of fields) $(field).value = p[field] || (field === 'interval' ? '0' : '');
  $('undo').disabled = !p.previous;
  $('remove').disabled = !p.id;
  $('done').disabled = !p.id;
  $('done').textContent = p.done ? 'Rouvrir' : 'Terminer';
  dirty = false;
  syncEditor();
  $('routine').open = !!p.auto;
  status('');
  show();
}
function discard() { return !dirty || confirm('Abandonner les changements non enregistrés ?'); }
const values = () => Object.fromEntries(fields.map(f => [f, $(f).value.trim()]));
const sheet = () => promptFor(values());
async function save(finish = false) {
  if (!$('editor').reportValidity() || !$('name').value.trim()) return;
  const data = { ...values(), model: $('model').value, auto: $('auto').checked, answer: active.answer || '' };
  if (data.auto && (!data.model || !data.due || !data.task)) {
    method(true);
    $('routine').open = true;
    return status('Une routine nécessite une tâche, un modèle et une échéance.');
  }
  if (Number(data.interval) && !data.due) {
    $('routine').open = true;
    return status('Choisis la première échéance de la routine.');
  }
  const id = active.id || crypto.randomUUID();
  const { projectIds = [], [key(id)]: current } = await local.get(['projectIds', key(id)]);
  if (current?.updated !== active.updated) return status('Une autre fenêtre a modifié cette fiche. Copie tes changements avant de la recharger.');
  let done = finish ? !active.done : !!active.done;
  if (finish && done && Number(data.interval)) {
    data.due = nextDue(data.due, data.interval);
    done = false;
  }
  if (done) data.auto = false;
  const { previous, ...last } = active;
  const record = { id, ...data, updated: Date.now(), done, previous: active.id ? last : null };
  await local.set({ [key(id)]: record, projectIds: [...new Set([...projectIds, id])] });
  edit(record);
  await refresh();
  status('');
  return record;
}
$('editor').oninput = $('model').onchange = () => { dirty = true; syncEditor(); };
addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    $('editor').requestSubmit();
  }
});
$('save').title = 'Enregistrer (Ctrl+Entrée)';
$('editor').onsubmit = event => { event.preventDefault(); save(); };
$('done').onclick = () => save(true);
$('undo').onclick = () => {
  if (!active.previous || !discard()) return;
  for (const field of fields) $(field).value = active.previous[field];
  dirty = true; syncEditor();
  status('Version précédente chargée. Enregistre pour la restaurer.');
};
$('filter').oninput = show;
$('import').onclick = () => $('source').click();
$('source').onchange = async () => {
  const file = $('source').files[0];
  $('source').value = '';
  if (!file) return;
  if (!/\.(txt|md)$/i.test(file.name) || file.size > 32000) return status('Choisis un petit fichier texte ou Markdown.');
  const text = [$('notes').value, await file.text()].filter(Boolean).join('\n\n');
  if (text.length > 8000) return status('La fiche dépasserait 8 000 caractères de notes.');
  $('notes').value = text;
  dirty = true; syncEditor();
  status('Notes ajoutées. Vérifie le contenu avant de l’enregistrer ou de le partager.');
};
$('export').onclick = () => {
  const a = document.createElement('a');
  const markdown = ['# ' + values().name, values().notes, values().task, active.answer].filter(Boolean).join('\n\n');
  a.href = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
  a.download = 'projet-pouleypwolu.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('new').onclick = () => { if (discard()) { edit(); $('name').focus(); } };
$('remove').onclick = async () => {
  if (!active.id || !confirm('Supprimer ce projet local ? Un partage en cours doit être révoqué séparément.')) return;
  await local.remove(key(active.id));
  const { projectIds } = await local.get('projectIds');
  await local.set({ projectIds: projectIds.filter(id => id !== active.id) });
  await refresh();
  edit(projects[0]);
};
$('share').onclick = async () => {
  const text = sheet();
  if (!text || !confirm('Partager uniquement cette fiche pendant une heure avec le connecteur ' + $('client').value + ' ?\n\n' + text.slice(0, 400))) return;
  try {
    const expires = await api.shareProject($('client').value, text);
    status('Partage disponible jusqu’au ' + format(new Date(expires)) + '.');
  } catch { status('Partage impossible dans cette session.'); }
};
$('revoke').onclick = async () => {
  try { await api.shareProject($('client').value, ''); status('Partage révoqué pour ' + $('client').value + '.'); }
  catch { status('Révocation impossible dans cette session.'); }
};
async function copy(text) {
  try { await navigator.clipboard.writeText(text); status('Copié dans le presse-papiers.'); }
  catch { status('Accès au presse-papiers refusé.'); }
}
$('copy').onclick = () => copy(sheet());
// « localhost:3000/page » → http://localhost:3000 ; '' si le champ est vide, null s'il est faux.
function devOrigin() {
  const text = $('dev-site').value.trim();
  if (!text) return '';
  const local = /^(localhost|[\w-]+\.localhost|127\.|\[::1\])/i.test(text);
  const url = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : (local ? 'http://' : 'https://') + text);
  return url && /^https?:$/.test(url.protocol) && !url.username && !url.password && !/['"\s]/.test(url.origin) ? url.origin : null;
}
const devHint = $('dev-hint').textContent;
function showDevError(on) {
  $('dev-site').setAttribute('aria-invalid', String(on));
  $('dev-hint').classList.toggle('error', on);
  $('dev-hint').textContent = on ? 'Adresse non reconnue. Essaie localhost:3000 ou https://preprod.exemple.fr.' : devHint;
}
$('dev-site').oninput = () => showDevError(false);
for (const client of ['codex', 'claude']) {
  $(client).onclick = async () => {
    const site = devOrigin();
    showDevError(site === null);
    if (site === null) return $('dev-site').focus();
    const start = client === 'codex' ? 'codex mcp add' : 'claude mcp add --scope user --transport stdio';
    const path = (await api.mcpPath()).replaceAll("'", "''");
    await copy(start + " pouleypwolu -- node '" + path + "' --client " + client + (site ? ' --dev ' + site : ''));
  };
}
$('detect').onclick = async () => {
  try {
    const selected = $('model').value;
    const available = await models();
    $('model').replaceChildren(new Option('Aucun', ''), ...available.map(m => new Option(m.name, m.name)));
    $('model').value = available.some(m => m.name === selected) ? selected : available[0]?.name || '';
    if ($('model').value !== selected) { dirty = true; syncEditor(); }
    status(available.length ? 'Modèles locaux disponibles.' : 'Aucun modèle local installé.');
  } catch { status('Ollama est inaccessible sur ce PC.'); }
};
$('run').onclick = async () => {
  if (!$('model').value || !$('task').value.trim()) return status('Choisis un modèle et indique une tâche.');
  const project = await save();
  if (!project) return;
  runningId = project.id;
  $('stop').hidden = false;
  $('run').disabled = true;
  status('Génération en cours…');
  try {
    const result = await browser.runtime.sendMessage({ type: 'project.run', project });
    const latest = (await local.get(key(project.id)))[key(project.id)];
    if (latest?.updated !== project.updated) return status('La fiche a été modifiée pendant la génération.');
    if (result.error) return status(result.error);
    const updated = { ...project, answer: result.answer, updated: Date.now() };
    await local.set({ [key(project.id)]: updated });
    if (active.id === updated.id) {
      active = updated;
      $('answer').textContent = result.answer;
      status('Réponse enregistrée.');
    }
  } catch { status('Génération indisponible.'); }
  finally { runningId = null; $('run').disabled = false; $('stop').hidden = !active.auto; }
};
$('stop').onclick = () => browser.runtime.sendMessage({ type: 'project.stop', id: active.id });
browser.storage.onChanged.addListener((changes, area) => {
  const record = changes[key(active?.id)]?.newValue;
  if (area === 'local' && active?.id && record && !dirty && record.updated > active.updated) {
    edit(record);
    refresh();
  }
});
await refresh();
const draftKey = location.hash.slice(1);
if (/^draft-[\da-f-]+$/.test(draftKey)) {
  const draft = (await browser.storage.session.get(draftKey))[draftKey];
  await browser.storage.session.remove(draftKey);
  history.replaceState(null, '', location.pathname);
  if (draft && Date.now() - draft.at < 60000) {
    edit({ name: draft.name || new URL(draft.url).hostname, notes: [draft.url, draft.text].filter(Boolean).join('\n\n').slice(0, 8000) });
    dirty = true; syncEditor();
  } else edit();
} else edit(projects[0]);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = true; } });
