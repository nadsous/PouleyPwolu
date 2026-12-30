// Rapport de bug : collecte sur un seul onglet, du clic sur Démarrer jusqu'à Terminer. Rien
// n'est écouté le reste du temps, et rien n'est envoyé. Relecture dans pages/rapport.html.
import { store, commands, runtime, current, findTab, sendUi, openTab, scheduleBroadcast, snapshotExtra } from './main.js';
import { parseRepo } from './repo.js';
import { maskUrl, maskText } from '../lib/rapport.js';

const P = chrome.pouleyPrivate;
const LIMIT = 50;
const MINUTES = 5;
let job = null; // { tabId, requests, timer, on } : on = la collecte a commencé
snapshotExtra.bugTab = null;

// Témoin posé sur la page (ombre fermée : la page ne peut ni le lire ni cliquer à ta place).
function witness(mode) {
  document.getElementById('pouley-rapport')?.remove();
  if (!mode) return;
  const host = document.createElement('div');
  host.id = 'pouley-rapport';
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;left:50%;bottom:18px;transform:translateX(-50%)';
  const root = host.attachShadow({ mode: 'closed' });
  // Style créé en script : dans innerHTML, la CSP d'un site strict le bloquerait.
  const style = document.createElement('style');
  style.textContent = `
    div{display:flex;align-items:center;gap:6px;padding:6px 6px 6px 14px;border-radius:14px;background:#1b1b1e;color:#f4f4f5;font:500 13px/1 system-ui,sans-serif;box-shadow:0 0 0 1px rgba(255,255,255,.1),0 12px 32px -8px rgba(0,0,0,.6);white-space:nowrap}
    i{width:9px;height:9px;border-radius:50%;background:#ef3e36;margin-right:4px}
    span{margin-right:8px}
    button{all:unset;cursor:pointer;padding:9px 12px;border-radius:9px;transition:transform .14s cubic-bezier(.23,1,.32,1),background .14s ease}
    button:active{transform:scale(.97)}
    button:focus-visible{outline:2px solid #ffe100;outline-offset:1px}
    .go{background:#ffe100;color:#17140a;font-weight:600}
    @media (hover:hover) and (pointer:fine){button:not(.go):hover{background:rgba(255,255,255,.1)}}
    @media (prefers-reduced-motion:reduce){button{transition:none}}
  `;
  root.innerHTML = `<div role="status">${mode === 'ready'
    ? '<span>La page va se recharger, puis tu reproduis le problème.</span><button data-a="cancel">Annuler</button><button class="go" data-a="start">Démarrer</button>'
    : '<i></i><span>Reproduis le problème</span><button data-a="pen">Stylo</button><button data-a="cancel">Annuler</button><button class="go" data-a="finish">Terminer</button>'}</div>`;
  root.prepend(style);
  root.addEventListener('click', (e) => {
    const a = e.isTrusted && e.target.closest('button')?.dataset.a;
    if (a) chrome.runtime.sendMessage({ type: 'bug.' + a });
  });
  document.documentElement.append(host);
}
const inPage = (tabId, func, args) => chrome.scripting.executeScript({ target: { tabId }, func, args });

const add = (text) => { if (job && job.requests.length < LIMIT) job.requests.push(text); };
const onDone = (d) => { if (d.statusCode >= 400) add(`${d.method} ${maskUrl(d.url)} → ${d.statusCode}`); };
const onFail = (d) => { if (!/ABORT/i.test(d.error || '')) add(`${d.method} ${maskUrl(d.url)} → ${/BLOCK|TRACK|POLICY|ADDON/i.test(d.error) ? 'bloquée' : 'échec'} (${String(d.error).slice(0, 60)})`); };
const onPage = (d) => { if (job && d.tabId === job.tabId && d.frameId === 0) job.on ? inPage(d.tabId, witness, ['on']).catch(() => {}) : stop(); };
const onGone = (id) => { if (job && id === job.tabId) stop(); };

async function stop() {
  const was = job;
  if (!was) return null;
  job = null;
  snapshotExtra.bugTab = null;
  clearTimeout(was.timer);
  chrome.webRequest.onCompleted.removeListener(onDone);
  chrome.webRequest.onErrorOccurred.removeListener(onFail);
  chrome.webNavigation.onDOMContentLoaded.removeListener(onPage);
  chrome.tabs.onRemoved.removeListener(onGone);
  const seen = await P.stopErrors().catch(() => ({ errors: [], system: '' }));
  await inPage(was.tabId, witness, ['']).catch(() => {});
  scheduleBroadcast();
  return { ...was, ...seen };
}

// Propose de démarrer : rien n'est encore écouté, sauf le départ ou la fermeture de la page.
async function offer() {
  const f = findTab(current());
  const tabId = runtime.get(current())?.chromeId;
  if (!f || tabId == null || !/^https?:/.test(f.rec.url)) return sendUi('toast', { text: 'Ouvre d’abord le site qui a un problème.' });
  await stop();
  job = { tabId, requests: [], timer: 0, on: false };
  chrome.webNavigation.onDOMContentLoaded.addListener(onPage);
  chrome.tabs.onRemoved.addListener(onGone);
  try { await inPage(tabId, witness, ['ready']); } catch { await stop(); sendUi('toast', { text: 'Cette page ne peut pas être observée.' }); }
}

async function start() {
  if (!job || job.on) return;
  const { tabId } = job;
  job.on = true;
  job.timer = setTimeout(() => finish(true), MINUTES * 60000);
  snapshotExtra.bugTab = [...runtime].find(([, r]) => r.chromeId === tabId)?.[0] ?? null;
  const filter = { urls: ['http://*/*', 'https://*/*'], tabId };
  chrome.webRequest.onCompleted.addListener(onDone, filter);
  chrome.webRequest.onErrorOccurred.addListener(onFail, filter);
  await P.watchErrors(tabId);
  scheduleBroadcast();
  await chrome.tabs.reload(tabId);
}

async function finish(late) {
  if (!job?.on) return;
  const { tabId } = job;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  await chrome.tabs.sendMessage(tabId, { type: 'pen.bar', show: false }).catch(() => {});
  const r = await stop();
  if (!tab || !r) return;
  const view = await inPage(tabId, () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio }))))).then((x) => x[0].result, () => null);
  let shot = null;
  for (const o of [{ format: 'png' }, { format: 'jpeg', quality: 85 }]) {
    shot = await chrome.tabs.captureTab(tabId, o).catch(() => null);
    if (shot && shot.length < 6e6) break;
    shot = null;
  }
  chrome.tabs.sendMessage(tabId, { type: 'pen.bar', show: true }).catch(() => {});
  const zoom = await chrome.tabs.getZoom(tabId).catch(() => 1);
  await chrome.storage.session.set({ bugReport: {
    title: maskText(tab.title, 120), shot, late: !!late,
    context: [['Adresse', maskUrl(tab.url)], ['Date', new Date().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })],
      ...(view ? [['Taille de la page', `${view.w} × ${view.h}`]] : []), ['Zoom', Math.round(zoom * 100) + ' %'],
      ['PouleyPwolu', chrome.runtime.getManifest().version], ['Système', r.system]].filter(([, v]) => v),
    errors: [...new Set(r.errors.map((e) => maskText(e.text) + (e.source ? ` (${maskUrl(e.source)}:${e.line})` : '')))].slice(0, LIMIT),
    requests: r.requests,
  } });
  openTab({ url: 'pouley://rapport' });
}

Object.assign(commands, {
  'bug.toggle': () => (job?.on ? finish() : offer()),
});

const REVIEW = chrome.runtime.getURL('pages/rapport.html');
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || sender.id !== chrome.runtime.id || !/^bug\./.test(msg.type || '')) return false;
  if (sender.url?.split(/[?#]/)[0] === REVIEW) {
    if (msg.type === 'bug.repos') {
      const repos = new Map();
      for (const t of [...store.state.favorites, ...store.state.poulaillers.flatMap((p) => p.tabs)]) { const r = parseRepo(t.url); if (r) repos.set(r.base, r); }
      reply([...repos.values()].slice(0, 20));
    }
    if (msg.type === 'bug.open' && parseRepo(msg.url)) openTab({ url: msg.url });
    return false;
  }
  if (!job || sender.tab?.id !== job.tabId || sender.frameId !== 0) return false;
  if (msg.type === 'bug.start') start();
  if (msg.type === 'bug.finish') finish();
  if (msg.type === 'bug.cancel') stop();
  if (msg.type === 'bug.pen') commands['pen.toggle']();
  return false;
});
