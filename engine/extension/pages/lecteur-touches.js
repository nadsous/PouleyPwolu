// Chargé avant content/raccourcis.js : ici Ctrl+S télécharge le document au lieu de masquer la barre.
addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const name = { '+': 'more', '=': 'more', '-': 'less', '0': 'level', 'à': 'level', p: 'print', s: 'save', f: 'search' }[e.key.toLowerCase()];
  if (!name || (e.shiftKey && /[psf]/i.test(e.key))) return;
  // Hors PDF, la recherche de Firefox suffit.
  if (document.getElementById('bar').hidden || document.getElementById(name).hidden) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!e.repeat || name === 'more' || name === 'less') document.getElementById(name).click();
}, true);
