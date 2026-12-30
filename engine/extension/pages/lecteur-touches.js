// Chargé avant content/raccourcis.js : ici Ctrl+S télécharge le document au lieu de masquer la barre.
addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const name = { '+': 'more', '=': 'more', '-': 'less', '0': 'level', 'à': 'level', p: 'print', s: 'save' }[e.key.toLowerCase()];
  if (!name || (e.shiftKey && /[ps]/i.test(e.key))) return;
  if (document.getElementById('bar').hidden) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!e.repeat || name === 'more' || name === 'less') document.getElementById(name).click();
}, true);
