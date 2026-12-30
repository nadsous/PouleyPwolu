// Sessions séparées : chaque session est une identité de Firefox (contextualIdentities), avec
// ses cookies et son stockage. Ce module ne connaît que le moteur et l'état ; commandes et
// page de gestion : core/sessions-page.js.
//   state.sessions  [{ id: 'firefox-container-7', name, color }]
//   onglet.store    identifiant de la session de l'onglet, absent pour la session normale
const CI = chrome.contextualIdentities;
export const NORMAL = 'firefox-default';
export const COLORS = ['blue', 'turquoise', 'green', 'yellow', 'orange', 'red', 'pink', 'purple'];
// Nom réservé : sert à retrouver les sessions jetables après un plantage.
const EPHEMERAL = 'PouleyPwolu éphémère';

export const cleanSession = ({ name, color } = {}) => ({
  name: String(name || '').replace(/\s+/g, ' ').trim().slice(0, 30), color: COLORS.includes(color) ? color : 'blue',
});
const identity = ({ name, color }) => ({ name, color, icon: 'fingerprint' });
export const createSession = async (s) => ({ id: (await CI.create(identity(s))).cookieStoreId, ...s });
export const updateSession = (id, s) => CI.update(id, identity(s));
export const deleteSession = (id) => CI.remove(id);

let making = 0;
// Session jetable d'un onglet éphémère, notée sur l'onglet dès sa création.
export async function ephemeralStore(rec) {
  making++;
  try { rec.store = (await CI.create({ name: EPHEMERAL, color: 'purple', icon: 'fingerprint' })).cookieStoreId; } finally { making--; }
  return rec.store;
}
const allTabs = (state) => [...state.favorites, ...state.poulaillers.flatMap((p) => p.tabs)];

// Efface les sessions jetables que plus aucun onglet n'utilise.
export async function sweep(state) {
  const old = await CI.query({ name: EPHEMERAL });
  for (const { cookieStoreId: id } of old) {
    if ((await chrome.tabs.query({ cookieStoreId: id })).length) continue;
    if (!making && !allTabs(state).some((t) => t.store === id)) await CI.remove(id);
  }
}

// Démarrage du navigateur : aucun onglet éphémère ne survit, même après un plantage.
export async function purge(state, newtab) {
  for (const p of state.poulaillers) p.tabs = p.tabs.filter((t) => !t.ephemeral);
  for (const { cookieStoreId } of await CI.query({ name: EPHEMERAL })) {
    for (const tab of await chrome.tabs.query({ cookieStoreId })) {
      // Fermer le dernier onglet fermerait la fenêtre.
      if ((await chrome.tabs.query({ windowId: tab.windowId })).length < 2) await chrome.tabs.create({ windowId: tab.windowId, url: newtab });
      await chrome.tabs.remove(tab.id);
    }
    await CI.remove(cookieStoreId);
  }
}

// Session disparue du moteur (profil copié, suppression ailleurs) : recréée vide, plutôt que
// d'ouvrir ses onglets avec les cookies de la session normale.
export async function repair(state) {
  const known = new Set((await CI.query({})).map((c) => c.cookieStoreId));
  for (const s of state.sessions || []) {
    if (known.has(s.id)) continue;
    const before = s.id;
    s.id = (await createSession(s)).id;
    for (const o of [...allTabs(state), ...(state.archive || [])]) if (o.store === before) o.store = s.id;
    for (const p of state.poulaillers) if (p.session === before) p.session = s.id;
  }
  const names = new Set((state.sessions || []).map((s) => s.id));
  for (const t of allTabs(state)) if (t.store && !t.ephemeral && !names.has(t.store) && !known.has(t.store)) delete t.store;
}
