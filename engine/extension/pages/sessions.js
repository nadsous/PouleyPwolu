// Gestion des sessions. Les changements passent par core/sessions-page.js.
const $ = (id) => document.getElementById(id);
const COLORS = { blue: ['#37adff', 'Bleu'], turquoise: ['#00c79a', 'Turquoise'], green: ['#51cd00', 'Vert'], yellow: ['#ffcb00', 'Jaune'],
  orange: ['#ff9f00', 'Orange'], red: ['#ff613d', 'Rouge'], pink: ['#ff4bda', 'Rose'], purple: ['#af51f5', 'Violet'] };
const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

async function ask(task, data) {
  const { error, sessions } = await chrome.runtime.sendMessage({ type: 'sessions', task, data });
  $('error').textContent = error || '';
  $('list').replaceChildren(...sessions.map((s) => {
    const name = make('input', { value: s.name, maxLength: 30, onchange: () => ask('save', { ...s, name: name.value }) });
    name.setAttribute('aria-label', 'Nom de la session');
    name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); };
    const colors = make('div', { className: 'colors' }, ...Object.entries(COLORS).map(([color, [hex, label]]) => {
      const b = make('button', { type: 'button', title: label, onclick: () => ask('save', { ...s, name: name.value, color }) });
      b.style.setProperty('--c', hex);
      b.setAttribute('aria-label', label);
      b.setAttribute('aria-pressed', s.color === color);
      return b;
    }));
    const row = make('div', { className: 'session' }, make('div', {}, make('i'), name, make('small', { textContent: s.tabs ? `${s.tabs} onglet${s.tabs > 1 ? 's' : ''}` : '' })),
      colors, make('button', { type: 'button', textContent: 'Supprimer', onclick: () => ask('remove', { id: s.id }) }));
    row.style.setProperty('--c', COLORS[s.color][0]);
    return row;
  }));
  return { error, sessions };
}
$('add').onsubmit = async (e) => {
  e.preventDefault();
  const { sessions } = await ask('list');
  const free = Object.keys(COLORS).find((c) => !sessions.some((s) => s.color === c)) || 'blue';
  if (!(await ask('save', { name: $('name').value, color: free })).error) $('name').value = '';
  $('name').focus();
};
addEventListener('focus', () => { if (document.activeElement?.closest?.('.session') == null) ask('list'); });
await ask('list');
$('name').focus();
document.documentElement.dataset.ready = '1';
