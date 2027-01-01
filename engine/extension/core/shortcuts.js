// Commandes de Gecko (experiments/parent.js) et raccourcis relayés par les pages
// (content/raccourcis.js) et la barre (sidebar/chromium.js).
//   Ctrl+L, Alt+D, F6   modifier l'adresse          Ctrl+K        rechercher / ouvrir
//   Ctrl+Maj+K          côte à côte                 Ctrl+Maj+P    superposition
//   Ctrl+E              assistant IA                Ctrl+,        paramètres
//   Ctrl+D              épingler l'onglet           Ctrl+1…9      poulailler n
//   Alt+↑ / Alt+↓       poulailler précédent / suivant
//   Ctrl+/              aide-mémoire des raccourcis (pages/raccourcis.html)
//   Ctrl+Maj+N          fenêtre Tor (pages/tor.html la première fois)
// (Ctrl+S, Ctrl+I, Ctrl+Maj+S, Ctrl+Maj+X, Ctrl+Maj+D : core/layout.js et manifest.json.)
import { store, commands, current, runtime, openTab, snapshotExtra, ready } from './main.js';
import { showPanel } from './inspect.js';

const NEWTAB = chrome.runtime.getURL('pages/newtab.html');

// Palette (rechercher, adresse, côte à côte) : au centre de la fenêtre, par-dessus la page,
// comme dans la version Electron. Sans page web affichée : la page Nouvel onglet.
async function palette(mode) {
  const recId = current();
  const rt = recId && runtime.get(recId);
  // Nouvel onglet : la palette ne peut pas s'y afficher, son champ de recherche la remplace.
  if (mode !== 'split' && rt && rt.chromeId != null) {
    const tab = await chrome.tabs.get(rt.chromeId).catch(() => null);
    if (tab && (tab.url || '').startsWith(NEWTAB)) {
      await chrome.pouleyPrivate.focusPage(tab.windowId).catch(() => {});
      chrome.runtime.sendMessage({ type: 'newtab.focus', tabId: tab.id }).catch(() => {});
      return;
    }
  }
  if (rt && rt.chromeId != null && await showPanel(recId, 'palette', mode, 'modal', { quiet: true })) {
    // Ouverte depuis la barre : le clavier passe à la page, pour taper tout de suite.
    const tab = await chrome.tabs.get(rt.chromeId).catch(() => null);
    if (tab && chrome.pouleyPrivate && chrome.pouleyPrivate.focusPage) chrome.pouleyPrivate.focusPage(tab.windowId).catch(() => {});
    return;
  }
  if (mode !== 'split') openTab({ url: 'pouley://newtab' });
}

function cyclePoulailler(dir) {
  const list = store.state.poulaillers;
  const i = list.findIndex((p) => p.id === store.state.activePoulailler);
  const next = list[(i + dir + list.length) % list.length];
  if (next) commands['poulailler.switch'](next.id);
}

const ACTIONS = {
  'toggle-bar': () => commands['bar.toggle'](),
  'panel-changed': () => commands['ext.panelRefresh'](),
  'edit-url': () => palette('edit'),
  'new-tab': () => palette('new'),
  split: () => (snapshotExtra.split ? commands['split.end']() : palette('split')),
  float: () => commands['tab.float'](),
  'float-dock': (windowId) => commands['tab.floatDock'](windowId),
  'float-moved': (windowId) => commands['tab.floatMoved'](windowId),
  'float-simple': (windowId) => commands['tab.floatSimple'](windowId),
  'float-close': (windowId) => commands['tab.floatClose'](windowId),
  ai: () => commands['ai.toggle'](),
  settings: () => commands['ui.page']({ name: 'settings' }),
  pin: () => commands['tab.pin'](),
  shortcuts: () => openTab({ url: 'pouley://raccourcis' }),
  tor: () => commands['tor.open'](),
  'nest-closed': () => commands['nest.closed'](),
  'poulailler-prev': () => cyclePoulailler(-1),
  'poulailler-next': () => cyclePoulailler(1),
};

export async function runShortcut(name, windowId) {
  await ready;
  const m = /^poulailler:(\d)$/.exec(name || '');
  if (m) {
    const p = store.state.poulaillers[Number(m[1]) - 1];
    if (p) commands['poulailler.switch'](p.id);
    return;
  }
  if (ACTIONS[name]) await ACTIONS[name](windowId);
}

chrome.pouleyPrivate.onBrowserCommand.addListener(runShortcut);
commands['shortcut.run'] = (name) => runShortcut(name);

// Fenêtre Tor : la page d'avertissement tant qu'elle n'a pas été lue, puis directement.
commands['tor.open'] = async () => {
  const P = chrome.pouleyPrivate;
  if (store.state.settings.torWarned && P && P.openTorWindow) {
    const st = await P.torStatus().catch(() => null);
    // Tor déjà connecté : la fenêtre s'ouvre tout de suite ; sinon la page montre la connexion.
    if (st && st.state === 'ready') return P.openTorWindow().catch(() => openTab({ url: 'pouley://tor' }));
    return openTab({ url: 'pouley://tor?auto=1' });
  }
  return openTab({ url: 'pouley://tor' });
};
commands['tor.stop'] = () => chrome.pouleyPrivate && chrome.pouleyPrivate.stopTor();
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === 'tor.remember' && sender.id === chrome.runtime.id) {
    ready.then(() => commands['settings.set']({ torWarned: true }));
  }
  return false;
});
commands['palette.open'] = (mode) => palette(mode === 'edit' || mode === 'split' ? mode : 'new');

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== 'shortcut' || sender.id !== chrome.runtime.id) return false;
  runShortcut(msg.name);
  return false;
});
