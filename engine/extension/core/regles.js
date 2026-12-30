// Règles réseau (pages/regles.html) : les règles « jusqu'à la fermeture » vivent en mémoire de
// session, les règles gardées sur le disque. Format et sécurité : lib/regles.js.
import { commands, current, findTab, sendUi, openTab, popupMenu, scheduleBroadcast, snapshotExtra } from './main.js';
import { clean, toDnr, activeSites, exportRules, importRules, siteOf, MAX_RULES } from '../lib/regles.js';

const DNR = chrome.declarativeNetRequest;
let rules = [];
snapshotExtra.rules = {};

const loaded = (async () => {
  const [kept, session] = await Promise.all([chrome.storage.local.get('netRules'), chrome.storage.session.get('netRules')]);
  for (const r of [...(kept.netRules || []), ...(session.netRules || [])]) {
    try { rules.push({ ...clean(r), id: r.id }); } catch (err) { console.error('[règles réseau]', err); }
  }
  await apply(rules);
})().catch((err) => console.error('[règles réseau]', err));

// Le moteur d'abord : s'il refuse une règle, rien n'est enregistré.
async function apply(next) {
  const old = await DNR.getSessionRules();
  await DNR.updateSessionRules({ removeRuleIds: old.map((r) => r.id), addRules: toDnr(next) });
  rules = next;
  snapshotExtra.rules = activeSites(rules);
  scheduleBroadcast();
  await Promise.all([
    chrome.storage.local.set({ netRules: rules.filter((r) => r.keep) }),
    chrome.storage.session.set({ netRules: rules.filter((r) => !r.keep) }),
  ]);
}

const tasks = {
  list: () => {},
  save: async ({ rule }) => {
    const next = { ...clean(rule), id: rule.id || crypto.randomUUID() };
    const at = rules.findIndex((r) => r.id === next.id);
    if (at < 0 && rules.length >= MAX_RULES) throw new Error(`${MAX_RULES} règles au plus.`);
    await apply(at < 0 ? [next, ...rules] : rules.with(at, next));
  },
  copy: ({ id }) => {
    const at = rules.findIndex((r) => r.id === id);
    if (at >= 0 && rules.length < MAX_RULES) return apply(rules.toSpliced(at + 1, 0, { ...rules[at], id: crypto.randomUUID(), on: false }));
  },
  remove: ({ id }) => apply(rules.filter((r) => r.id !== id)),
  off: () => apply(rules.map((r) => ({ ...r, on: false }))),
  export: () => ({ text: exportRules(rules) }),
  import: async ({ text }) => {
    const added = importRules(text).map((r) => ({ ...r, id: crypto.randomUUID() }));
    if (rules.length + added.length > MAX_RULES) throw new Error(`${MAX_RULES} règles au plus.`);
    await apply([...rules, ...added]);
    return { added: added.length };
  },
};
// Une demande à la fois : deux écritures croisées se perdraient.
let queue = loaded;
const run = (task, data) => {
  const done = queue.then(async () => {
    try { return { ...await tasks[task](data), rules }; } catch (err) { return { error: err.message, field: err.field || null, rules }; }
  });
  queue = done;
  return done;
};

const PAGE = chrome.runtime.getURL('pages/regles.html');
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'regles' || sender.id !== chrome.runtime.id || sender.url?.split(/[?#]/)[0] !== PAGE || !Object.hasOwn(tasks, msg.task)) return false;
  run(msg.task, msg.data || {}).then(reply);
  return true;
});

const hostHere = () => { const f = findTab(current()); return f && /^https?:/.test(f.rec.url) ? siteOf(f.rec.url) : ''; };
Object.assign(commands, {
  'rules.open': () => { const host = hostHere(); openTab({ url: 'pouley://regles' + (host ? '?site=' + encodeURIComponent(host) : '') }); },
  'rules.off': async () => {
    const { error } = await run('off');
    sendUi('toast', { text: error || 'Règles réseau coupées. Le bouclier reste actif.' });
  },
  'rules.menu': () => popupMenu([
    { label: 'Règles réseau actives', enabled: false },
    { type: 'separator' },
    { label: 'Tout couper', click: () => commands['rules.off']() },
    { label: 'Voir les règles', click: () => commands['rules.open']() },
  ]),
});
