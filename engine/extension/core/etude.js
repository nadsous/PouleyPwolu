// « Étudier cette page » : l'article est copié en texte simple dans pages/etude.html, où l'on
// surligne, note et prépare ses fiches. Tout est gardé sur l'ordinateur (`etude-<id>`).
import { commands, runtime, byChrome, findTab, current, sendUi, openPage } from './main.js';
import { guarded, listenText } from './ecoute.js';
import { textService, think } from './texte.js';
import { why } from '../lib/services.js';

const PAGE = chrome.runtime.getURL('pages/etude.html');
const say = (text) => sendUi('toast', { text });

const read = () => {
  const A = self.PouleyArticle;
  const root = A.find(document);
  if (!root) return null;
  const title = document.querySelector('meta[property="og:title"]')?.content || document.title;
  return { title: A.clean(title), lang: document.documentElement.lang || '', blocks: A.blocks(root).map((b) => ({ tag: b.tag, text: b.tag === 'pre' ? b.text.trim() : A.clean(b.text), lang: b.lang })).filter((b) => b.text) };
};
async function study(recId = current(), pick = '') {
  const f = findTab(recId);
  const tabId = runtime.get(recId)?.chromeId;
  if (!f || tabId == null || !/^(https?|file):/.test(f.rec.url)) return openPage('etude'); // mes études
  if ((await chrome.tabs.get(tabId)).incognito) return say('Une fenêtre privée ne garde rien : le mode étude n’y est pas disponible.');
  const url = f.rec.url.replace(/#.*$/, '');
  const all = await chrome.storage.local.get(null);
  const known = Object.values(all).find((v) => v?.type === 'etude' && v.url === url);
  // Le passage choisi dans la page devient une note à l'ouverture.
  if (known) {
    if (pick) await chrome.storage.local.set({ ['etude-' + known.id]: { ...known, pick, by: '' } });
    return openPage('etude', '?id=' + known.id);
  }
  let page, hide;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['lib/article.js'] });
    [{ result: page }] = await chrome.scripting.executeScript({ target: { tabId }, func: read });
    [{ result: hide }] = await chrome.scripting.executeScript({ target: { tabId }, func: guarded });
  } catch (err) { console.warn('[étude]', err); return say('Cette page ne laisse pas lire son texte.'); }
  if (!page?.blocks.length) return say('Aucun article trouvé sur cette page.');
  const id = crypto.randomUUID();
  await chrome.storage.local.set({ ['etude-' + id]: { type: 'etude', id, url, ...page, private: !!hide, pick, notes: [], cards: [], updated: Date.now() } });
  openPage('etude', '?id=' + id);
}

const tasks = {
  // Le service choisi, ou la raison pour laquelle aucun ne convient.
  async ask({ messages, hide, job }) {
    try {
      const service = await textService();
      if (!service) return { error: 'Aucun service de texte n’est prêt.', setup: true };
      if (hide && !service.local) return { error: 'Cette page est privée : seul un service de ton ordinateur peut la lire.', setup: true };
      return { text: await think(service, messages, job), by: service.label };
    } catch (err) {
      return { error: err.code === 'network' ? 'Le service de texte ne répond pas. Démarre Ollama, ou choisis un autre service.' : why(err), setup: err.code !== 'stopped' };
    }
  },
  async listen({ text, lang, hide }, tab) { await listenText({ text, lang, title: 'Étude', windowId: tab.windowId, tabIncognito: !!hide }); return {}; },
  async services() { openPage('services'); return {}; },
};
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'etude' || sender.id !== chrome.runtime.id || sender.url?.split(/[?#]/)[0] !== PAGE || !Object.hasOwn(tasks, msg.task)) return false;
  tasks[msg.task](msg, sender.tab).then(reply, () => reply({ error: 'La demande n’a pas abouti.' }));
  return true;
});
export const MENU = [
  { id: 'pw-study', title: 'Étudier cette page', contexts: ['page'] },
  { id: 'pw-study-pick', title: 'Étudier ce passage', contexts: ['selection'] },
];
chrome.contextMenus.onClicked.addListener((info, tab) => {
  const recId = tab && byChrome.get(tab.id);
  if (recId && info.menuItemId === 'pw-study') study(recId);
  if (recId && info.menuItemId === 'pw-study-pick') study(recId, String(info.selectionText || '').slice(0, 4000));
});
Object.assign(commands, { 'study.open': () => study(), 'study.list': () => openPage('etude') });
