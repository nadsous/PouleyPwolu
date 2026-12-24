// Disposition de la barre. Gecko gère le survol dans experiments/parent.js.
import { store, commands, ready, floatWindows } from './main.js';

const S = () => store.state.settings;
const P = chrome.pouleyPrivate;
const TOP_HEIGHT = 84; // deux rangées, comme dans la version Electron (sidebar/styles.css)
const width = () => Math.max(200, Math.min(440, Number(S().sidebarWidth) || 264));
const position = () => (['left', 'right', 'top'].includes(S().sidebarPosition) ? S().sidebarPosition : 'left');
const autoHide = () => !!S().sidebarAutoHide && position() !== 'top';

async function normalWindows() {
  return (await chrome.windows.getAll({ windowTypes: ['normal'] }).catch(() => [])).filter((w) => !w.incognito).map((w) => w.id).filter((id) => !floatWindows.ids.has(id));
}

async function applyWindow(windowId) {
  const pos = position();
  if (!P) return;
  await P.setTopBar(windowId, pos === 'top', pos === 'top' ? TOP_HEIGHT : 0);
  if (pos === 'top') return;
  await P.setSidebarLayout(windowId, pos === 'right', width());
  await P.setSidebar(windowId, !autoHide());
}

export async function applyLayout() {
  for (const id of await normalWindows()) await applyWindow(id).catch(err => console.warn('[barre]', err));
}

async function toggleHidden() {
  if (position() === 'top') return;
  await commands['settings.set']({ sidebarAutoHide: !S().sidebarAutoHide });
}

const setSettings = commands['settings.set'];
commands['settings.set'] = async (patch = {}) => {
  const r = await setSettings(patch);
  if (['sidebarPosition', 'sidebarWidth', 'sidebarAutoHide'].some((k) => k in patch)) {
    await applyLayout();
  }
  return r;
};

Object.assign(commands, {
  'bar.toggle': () => toggleHidden(),
  // Largeur pendant le glissé du bord de la barre (sans l'enregistrer à chaque pixel).
  'bar.width': async (w) => {
    const value = Math.max(200, Math.min(440, Math.round(Number(w) || 0)));
    if (!value || !P) return;
    const [win] = await normalWindows();
    if (win != null) await P.setSidebarLayout(win, position() === 'right', value).catch(() => {});
  },
});

// Chaque nouvelle fenêtre reçoit la barre à sa place.
chrome.windows.onCreated.addListener((w) => {
  if (w.type !== 'normal' || w.incognito || floatWindows.pending || floatWindows.ids.has(w.id)) return;
  ready.then(() => applyWindow(w.id)).catch(err => console.warn('[barre]', err));
});
ready.then(applyLayout);
