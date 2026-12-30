// Contrôle avant mise en ligne (onglet « Publier » de l'inspecteur) : commandes du cœur.
import { commands, runtime } from './main.js';
import { headersOf } from './inspect.js';
import { pouleyAudit, pouleyAuditShow } from './audit-page.js';

const found = new Map(); // id d'onglet Gecko -> { url, links } du dernier contrôle
const tabOf = (rec) => { const rt = runtime.get(rec); return rt && rt.chromeId != null ? chrome.tabs.get(rt.chromeId).catch(() => null) : null; };
const inPage = async (tabId, func, args) => (await chrome.scripting.executeScript({ target: { tabId }, func, args }))[0]?.result;

// Réponse d'un lien : 'fix' s'il est cassé, 'check' si le serveur ne répond pas à cette question.
export function linkLevel(status) {
  if (status === 404 || status === 410 || status >= 500 && status !== 501) return 'fix';
  return status >= 400 ? 'check' : null;
}

export async function testLinks(links, get = fetch) {
  const queue = links.slice(0, 50);
  const bad = [];
  await Promise.all([0, 1].map(async () => {
    for (let l = queue.shift(); l; l = queue.shift()) {
      try {
        const r = await get(l.url, { method: 'HEAD', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) });
        const level = linkLevel(r.status);
        if (level) bad.push({ ...l, level, status: r.status });
      } catch { bad.push({ ...l, level: 'check', status: 0 }); }
    }
  }));
  return bad.sort((a, b) => links.indexOf(links.find((l) => l.url === a.url)) - links.indexOf(links.find((l) => l.url === b.url)));
}

Object.assign(commands, {
  'audit.page': async ({ rec } = {}) => {
    const tab = await tabOf(rec);
    if (!tab || !/^https?:/.test(tab.url || '')) return { error: 'Ouvre d’abord un site web.' };
    try {
      const r = await inPage(tab.id, pouleyAudit, [String(headersOf(tab.id)['x-robots-tag'] || '')]);
      if (!r) return { error: 'Page illisible.' };
      found.set(tab.id, { url: r.url, links: r.links });
      return { ...r, links: r.links.length };
    } catch (err) { return { error: 'Lecture de la page impossible : ' + (err && err.message || err) }; }
  },
  'audit.show': async ({ rec, el } = {}) => {
    const tab = await tabOf(rec);
    return !!tab && Number.isInteger(el) && !!await inPage(tab.id, pouleyAuditShow, [el]).catch(() => false);
  },
  // Les requêtes partent du cœur, hors de la fenêtre : jamais depuis une fenêtre privée ou Tor.
  'audit.links': async ({ rec } = {}) => {
    const tab = await tabOf(rec);
    const page = tab && found.get(tab.id);
    if (!page || tab.incognito || tab.url !== page.url) return { error: 'La page a changé : relance le contrôle.' };
    return { bad: await testLinks(page.links), tested: Math.min(50, page.links.length), total: page.links.length };
  },
});
chrome.tabs.onRemoved.addListener((id) => found.delete(id));
