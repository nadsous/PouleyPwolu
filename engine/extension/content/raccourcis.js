// Dans chaque page : les raccourcis clavier de PouleyPwolu (lib/keys.js, core/shortcuts.js),
// dont Ctrl+S (Cmd+S sur Mac) qui masque ou montre la barre.
(() => {
  if (window.top !== window || window.__pouleyRaccourcis) return;
  window.__pouleyRaccourcis = true;
  const send = (msg) => { try { chrome.runtime.sendMessage(msg); } catch {} };
  // Un seul signal par document. Aucun nom de champ ou texte n’est transmis.
  if (/^https?:$/.test(location.protocol)) {
    const edited = event => {
      if (!event.isTrusted) return;
      removeEventListener('input', edited, true);
      send({ type: 'tab.edited' });
    };
    addEventListener('input', edited, true);
  }
  addEventListener('keydown', (e) => {
    const name = self.PouleyKeys && self.PouleyKeys.match(e);
    if (!name) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) send({ type: 'shortcut', name });
  }, true);

  addEventListener('pointerdown', () => send({ type: 'preview.close' }), true);
})();
