// Visionneuse JSON (content/json-viewer.js) : types servis et réponse gardée pour comparer.

// Gecko télécharge le JSON Lines et les types comme application/problem+json au lieu de les
// afficher. On les sert sous un type qu'il montre en texte ; une pièce jointe reste un téléchargement.
export function shownType(url, headers) {
  const get = (name) => headers.find((h) => h.name.toLowerCase() === name)?.value || '';
  if (/^\s*attachment/i.test(get('content-disposition'))) return null;
  const type = get('content-type').split(';')[0].trim().toLowerCase();
  if (/^application\/.+\+json$/.test(type)) return 'application/json';
  if (/^(application\/(jsonl|jsonlines|x-jsonlines|ndjson|x-ndjson)|text\/(jsonl|x-ndjson))$/.test(type)) return 'text/plain; charset=utf-8';
  if (['', 'application/octet-stream'].includes(type) && /\.(jsonl|ndjson)$/i.test(new URL(url).pathname)) return 'text/plain; charset=utf-8';
  return null;
}

// La visionneuse n'est chargée que dans une page qui peut être du JSON ; elle vérifie ensuite le
// contenu. Un fichier de l'ordinateur n'a pas d'en-têtes : son extension décide.
export const maybeJson = (type) => /json|^text\/plain/i.test(type || '');
export const jsonFile = (url) => /^file:[^?#]*\.(json|jsonl|ndjson|geojson|har|map|webmanifest|txt|log)([?#]|$)/i.test(url);
const typed = new Set(); // onglets dont la page en cours de chargement peut être du JSON
globalThis.chrome?.webRequest?.onHeadersReceived.addListener((d) => {
  const type = shownType(d.url, d.responseHeaders || []);
  const served = type || (d.responseHeaders || []).find((h) => h.name.toLowerCase() === 'content-type')?.value;
  if (maybeJson(served)) typed.add(d.tabId); else typed.delete(d.tabId);
  if (!type) return undefined;
  return { responseHeaders: [...d.responseHeaders.filter((h) => h.name.toLowerCase() !== 'content-type'), { name: 'Content-Type', value: type }] };
}, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] }, ['blocking', 'responseHeaders']);

globalThis.chrome?.webNavigation?.onDOMContentLoaded.addListener(async (d) => {
  if (d.frameId !== 0 || !(typed.delete(d.tabId) || jsonFile(d.url))) return;
  const { ready, store } = await import('./main.js');
  await ready;
  if (store.state.settings.jsonViewer === false) return;
  await chrome.scripting.executeScript({ target: { tabId: d.tabId }, files: ['lib/json-view.js', 'content/json-viewer.js'] }).catch(() => {});
});
globalThis.chrome?.tabs?.onRemoved.addListener((id) => typed.delete(id));

// La référence reste en mémoire (storage.session), jamais sur le disque. Celle des fenêtres
// privées est à part et disparaît avec la dernière d'entre elles.
const keyOf = (tab) => (tab.incognito ? 'jsonRefPrive' : 'jsonRef');
globalThis.chrome?.runtime?.onMessage.addListener((msg, sender, reply) => {
  if (!msg || !sender.tab || sender.frameId !== 0 || sender.id !== chrome.runtime.id) return false;
  const key = keyOf(sender.tab);
  if (msg.type === 'json.ref.get') {
    chrome.storage.session.get(key).then((r) => reply(r[key] || null), () => reply(null));
    return true;
  }
  if (msg.type !== 'json.ref.set') return false;
  const r = msg.ref;
  const task = !r ? chrome.storage.session.remove(key)
    : typeof r.raw === 'string' && r.raw.length <= 8 * 1024 * 1024
      ? chrome.storage.session.set({ [key]: { raw: r.raw, lines: !!r.lines, from: String(r.from).slice(0, 300), at: Number(r.at) || Date.now() } })
      : Promise.reject(new Error('Réponse trop grande'));
  task.then(() => reply(true), () => reply(false));
  return true;
});
globalThis.chrome?.windows?.onRemoved.addListener(async () => {
  if (!(await chrome.windows.getAll()).some((w) => w.incognito)) chrome.storage.session.remove('jsonRefPrive');
});
