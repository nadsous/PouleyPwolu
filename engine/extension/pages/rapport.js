// Relecture d'un rapport de bug (core/rapport.js) : chaque ligne peut être retirée.
import { markdown, issueUrl, zip } from '../lib/rapport.js';

const $ = (id) => document.getElementById(id);
const { bugReport: data } = await chrome.storage.session.get('bugReport');
$('report').hidden = !data;
$('none').hidden = !!data;
for (const id of ['copy', 'save']) $(id).hidden = !data;
if (data) {
  const say = (text) => { $('status').textContent = text; clearTimeout(say.t); say.t = setTimeout(() => { $('status').textContent = ''; }, 2500); };
  const kept = { context: new Set(data.context), errors: new Set(data.errors), requests: new Set(data.requests) };
  for (const key of Object.keys(kept)) {
    $(key).append(...data[key].map((item) => {
      const line = document.createElement('label');
      line.className = 'line';
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true });
      box.onchange = () => (box.checked ? kept[key].add(item) : kept[key].delete(item));
      const text = document.createElement('span');
      const code = document.createElement('code');
      if (Array.isArray(item)) text.append(Object.assign(document.createElement('b'), { textContent: item[0] + ' ' }));
      code.textContent = Array.isArray(item) ? item[1] : item;
      text.append(code);
      line.append(box, text);
      return line;
    }));
    if (!data[key].length) $(key).append(Object.assign(document.createElement('p'), { textContent: 'Aucune pendant la collecte.', style: 'color:var(--muted);margin:0' }));
    if ($('n-' + key)) $('n-' + key).textContent = data[key].length || '';
  }
  $('title').value = data.title;
  $('late').hidden = !data.late;
  $('shot-box').hidden = !data.shot;
  if (data.shot) $('shot').src = data.shot;
  const file = data.shot?.startsWith('data:image/jpeg') ? 'capture.jpg' : 'capture.png';
  const report = () => markdown({
    title: $('title').value, steps: $('steps').value, shot: data.shot && $('with-shot').checked ? file : null,
    ...Object.fromEntries(Object.entries(kept).map(([k, set]) => [k, data[k].filter((x) => set.has(x))])),
  });
  const copy = (text) => navigator.clipboard.writeText(text);

  $('copy').onclick = () => copy(report()).then(() => say('Copié'), () => say('Copie impossible'));
  $('save').onclick = async () => {
    const files = [['rapport.md', new TextEncoder().encode(report())]];
    if (data.shot && $('with-shot').checked) files.push([file, new Uint8Array(await (await fetch(data.shot)).arrayBuffer())]);
    const url = URL.createObjectURL(new Blob([zip(files)], { type: 'application/zip' }));
    Object.assign(document.createElement('a'), { href: url, download: `rapport-bug-${new Date().toLocaleDateString('sv')}.zip` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    say('Enregistré');
  };

  const repos = await chrome.runtime.sendMessage({ type: 'bug.repos' }).catch(() => []) || [];
  $('repo-box').hidden = !repos.length;
  $('repo').append(...repos.map((r, i) => new Option(`${r.path} (${r.host})`, i)));
  $('issue').onclick = async () => {
    const to = issueUrl(repos[$('repo').value], $('title').value, report());
    if (to.paste) await copy(report()).catch(() => {});
    chrome.runtime.sendMessage({ type: 'bug.open', url: to.url });
  };
}
document.documentElement.dataset.ready = '1';
