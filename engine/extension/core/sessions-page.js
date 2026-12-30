// Sessions séparées : commandes de la palette et du menu, et réponses à pages/sessions.html.
import { store, commands, current, findTab, openTab, scheduleBroadcast, dropTab } from './main.js';
import { cleanSession, createSession, updateSession, deleteSession } from './sessions.js';

const P = chrome.pouleyPrivate;
const list = () => (store.state.sessions ||= []);
const tabsIn = (id) => [...store.state.favorites, ...store.state.poulaillers.flatMap((p) => p.tabs)].filter((t) => t.store === id);

function reopenIn(recId, session) {
  const f = findTab(recId);
  if (!f) return;
  const inP = f.poulailler && !f.rec.pinned;
  openTab({ url: f.rec.url, store: session, poulaillerId: f.poulailler?.id, index: inP ? f.index + 1 : undefined, groupId: f.rec.groupId });
}
// Sous-menu de l'onglet (core/main.js).
const sessionItems = (rec) => [
  ...list().filter((s) => s.id !== rec.store).map((s) => ({ label: s.name, click: () => reopenIn(rec.id, s.id) })),
  rec.store ? { label: 'Session normale', click: () => reopenIn(rec.id, '') } : null,
  list().length || rec.store ? { type: 'separator' } : null,
  { label: 'Gérer les sessions…', click: () => commands['session.manage']() },
].filter(Boolean);

Object.assign(commands, {
  'session.items': sessionItems,
  'session.manage': () => { openTab({ url: 'pouley://sessions', store: '' }); },
  'session.reopen': (id) => reopenIn(current(), String(id || '')),
});

const tasks = {
  list: () => {},
  save: async ({ id, ...raw }) => {
    const s = cleanSession(raw);
    if (!s.name) throw new Error('Donne un nom à la session.');
    if (list().some((x) => x.id !== id && x.name.toLowerCase() === s.name.toLowerCase())) throw new Error('Ce nom est déjà pris.');
    const old = list().find((x) => x.id === id);
    if (old) { await updateSession(id, s); Object.assign(old, s); } else list().push(await createSession(s));
  },
  remove: async ({ id }, windowId) => {
    const s = list().find((x) => x.id === id);
    if (!s) return;
    const n = tabsIn(id).length;
    const ok = await P.confirm(windowId, `Supprimer la session « ${s.name} » ?`,
      `Ses cookies et son stockage seront effacés : tu seras déconnecté de ses sites.${n ? `\n\n${n > 1 ? `Ses ${n} onglets seront fermés` : 'Son onglet sera fermé'}, favoris et épingles compris.` : ''}`, 'Supprimer');
    if (!ok) return;
    for (const p of store.state.poulaillers) if (p.session === id) delete p.session;
    for (const t of tabsIn(id)) dropTab(t.id);
    store.state.sessions = list().filter((x) => x.id !== id);
    // Un onglet encore ouvert pourrait réécrire un cookie après l'effacement.
    for (let i = 0; i < 50 && (await chrome.tabs.query({ cookieStoreId: id })).length; i++) await new Promise((r) => setTimeout(r, 100));
    await deleteSession(id);
  },
};
const PAGE = chrome.runtime.getURL('pages/sessions.html');
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'sessions' || sender.id !== chrome.runtime.id || sender.url?.split(/[?#]/)[0] !== PAGE || !Object.hasOwn(tasks, msg.task)) return false;
  (async () => {
    let error = null;
    try { await tasks[msg.task](msg.data || {}, sender.tab.windowId); } catch (err) { error = err.message; }
    if (msg.task !== 'list') { store.save(); scheduleBroadcast(); }
    reply({ error, sessions: list().map((s) => ({ ...s, tabs: tabsIn(s.id).length })) });
  })();
  return true;
});
