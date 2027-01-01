// Lecteur de la lecture à voix haute : une phrase à la fois, avec une voix de Windows ou celle
// d'un service choisi (lib/services.js). Lit une page ouverte, ou la file d'écoute.
import { SPEEDS, base, pickVoice, voiceFor, minutes, duration } from '../lib/ecoute.js';
import { ask, call, usageOf, why, number } from '../lib/services.js';
import { silence } from '../lib/silence.js';

const $ = (id) => document.getElementById(id);
const fill = (d) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
const line = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const PLAY = fill('M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z');
const PAUSE = fill('M6 4h4v16H6zM14 4h4v16h-4z');
$('prev').innerHTML = fill('M18 5.5v13a1 1 0 0 1-1.6.8L8 13v6H5.5V5H8v6l8.4-6.3a1 1 0 0 1 1.6.8z');
$('next').innerHTML = fill('M6 5.5v13a1 1 0 0 0 1.6.8L16 13v6h2.5V5H16v6L7.6 4.7A1 1 0 0 0 6 5.5z');
$('close').innerHTML = line('M6 6l12 12M18 6L6 18');
$('list').innerHTML = line('M4 6h16M4 12h16M4 18h9');

const send = (type, data = {}) => chrome.runtime.sendMessage({ type: 'ecoute.' + type, ...data }).catch(() => {});
const { ecoute: first } = await chrome.storage.session.get('ecoute');
const { ecouteReglages: saved = {}, 'ecoute-file': kept = [] } = await chrome.storage.local.get(['ecouteReglages', 'ecoute-file']);
saved.voices ||= {};
const keep = () => chrome.storage.local.set({ ecouteReglages: saved });
const rate = () => saved.rate || 1;

let queue = kept;
let text = null; // { title, lang, sentences, tabId? } ou un article de la file, avec son id
let i = 0;
let playing = false;
let turn = 0; // une phrase abandonnée ne doit plus rien déclencher
let word = 0; // où reprendre dans la phrase après une pause (voix de Windows)
let port = null;
let voices = [];
let main = null;
let services = [];
let online = null; // service choisi, ou null pour Windows
let agreed = ''; // le coût a été montré et accepté pour cette lecture

const synth = speechSynthesis;
const audio = new Audio();
const quiet = silence();
// Lancé avant d'être chargé, il paraîtrait trop court et les touches ne viendraient jamais.
const quietReady = new Promise((done) => quiet.addEventListener('canplaythrough', done, { once: true }));

// ── Affichage ────────────────────────────────────────────────────────────────
const size = () => chrome.pouleyPrivate.player(0, 'size', { height: document.body.scrollHeight });
function notice(message, actions = []) {
  $('notice').hidden = !message;
  $('why').textContent = message || '';
  for (const b of $('notice').querySelectorAll('button')) b.remove();
  actions.forEach(([label, run], n) => {
    const b = Object.assign(document.createElement('button'), { textContent: label, onclick: run });
    if (!n) b.className = 'first';
    $('notice').append(b);
  });
  return size();
}
const left = () => `Phrase ${Math.min(i + 1, text.sentences.length)} sur ${text.sentences.length} · reste ${duration(minutes(text.sentences, i, rate()))}`;
function paint(status) {
  const n = text?.sentences.length || 0;
  $('play').innerHTML = playing ? PAUSE : PLAY;
  $('play').setAttribute('aria-label', playing ? 'Mettre en pause' : 'Lire');
  $('play').disabled = !text;
  $('prev').disabled = !text || i <= 0;
  $('next').disabled = !text || i >= n - 1;
  $('title').textContent = text ? text.title || 'Lecture' : 'File d’écoute';
  $('left').textContent = status || (!text ? 'Rien à écouter pour l’instant' : i >= n ? 'Terminé' : left());
  $('done').style.transform = `scaleX(${n ? i / n : 0})`;
  Object.assign(document.documentElement.dataset, { index: i, playing: playing ? '1' : '', voice: online?.id || 'windows' });
  const now = text && { title: text.title || 'Lecture', site: text.site || '', playing, time: minutes(text.sentences.slice(0, i), 0, rate()) * 60, duration: minutes(text.sentences, 0, rate()) * 60 };
  send('state', { state: now });
  if (playing) quietReady.then(() => playing && quiet.play()).catch(() => {}); else quiet.pause();
  navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  if (now) navigator.mediaSession.metadata = new MediaMetadata({ title: now.title, artist: now.site || 'PouleyPwolu' });
}

// ── Lecture ──────────────────────────────────────────────────────────────────
function hush() {
  turn++;
  synth.cancel();
  audio.pause();
}
function halt() { playing = false; if (audio.src) audio.pause(); paint(); }

async function say(from = 0) {
  hush();
  word = from;
  const mine = turn;
  if (!text) return;
  if (i >= text.sentences.length) return finished();
  if (playing && online && !online.local && agreed !== online.id) return price();
  paint();
  port?.postMessage({ i });
  if (text.id) send('file', { op: 'at', id: text.id, at: i });
  if (!playing) return;
  const next = () => { if (mine === turn) { i++; say(); } };
  if (online) return sayOnline(mine, next);
  const sentence = text.sentences[i];
  const voice = voiceFor(voices, sentence, main, saved.voices);
  const u = new SpeechSynthesisUtterance(sentence.t.slice(from));
  if (voice) { u.voice = voice.raw; u.lang = voice.lang; }
  u.rate = rate();
  u.volume = saved.volume ?? 1;
  u.onboundary = (e) => { if (mine === turn && e.name === 'word') word = from + e.charIndex; };
  u.onend = next;
  u.onerror = () => { if (mine === turn) { halt(); paint('Windows n’a pas pu lire cette phrase.'); } };
  say.now = u; // gardé : Gecko peut oublier une phrase sans référence
  synth.speak(u);
}

// Voix d'un service : la phrase lue et la suivante, jamais plus. Un passage déjà payé revient
// de la mémoire du navigateur jusqu'à la fermeture de l'onglet.
const ahead = new Map(); // phrase → { job, url: Promise }
function forget() { for (const { job } of ahead.values()) ask('stop', { job }).catch(() => {}); ahead.clear(); }
function fetchSentence(n) {
  const s = text.sentences[n];
  if (!s) return null;
  if (!ahead.has(n)) {
    for (const [k, a] of ahead) if (k < n - 1 || k > n + 1) { ask('stop', { job: a.job }).catch(() => {}); ahead.delete(k); }
    const job = crypto.randomUUID();
    const url = call(online.id, 'speech', { text: s.t, voice: online.voice.id, model: online.model, before: text.sentences[n - 1]?.t.slice(-300), after: text.sentences[n + 1]?.t.slice(0, 300) },
      { tab: text.tabId ?? -1, job }).then((r) => URL.createObjectURL(new Blob([r.bytes], { type: r.type || 'audio/mpeg' })));
    url.catch(() => ahead.delete(n));
    ahead.set(n, { job, url });
  }
  return ahead.get(n).url;
}
async function sayOnline(mine, next) {
  const wait = setTimeout(() => { if (mine === turn) paint('Préparation de la voix…'); }, 400);
  try {
    const url = await fetchSentence(i);
    if (mine !== turn) return;
    if (audio.src) URL.revokeObjectURL(audio.src);
    ahead.delete(i);
    audio.src = url;
    audio.playbackRate = rate();
    audio.volume = saved.volume ?? 1;
    audio.onended = next;
    audio.onerror = () => { if (mine === turn) failed({}); };
    if (playing) await audio.play();
    if (mine !== turn) return;
    paint();
    if (playing) fetchSentence(i + 1)?.catch(() => {}); // l'erreur sera dite à son tour
  } catch (err) { if (mine === turn && err.code !== 'stopped') failed(err); } finally { clearTimeout(wait); }
}
function failed(err) {
  halt();
  notice(err.code ? why(err) : 'Ce son n’a pas pu être lu.', [['Continuer avec Windows', () => { useWindows(); start(); }], ['Réessayer', () => start()]]);
}

// Avant de dépenser : combien, et combien il reste. Toute la file compte si c'est elle qu'on lit.
const letters = (list, from = 0) => list.slice(from).reduce((n, s) => n + s.t.length, 0);
async function price() {
  halt();
  const service = online;
  const count = letters(text.sentences, i) + (text.id ? queue.filter((q) => q.id !== text.id).reduce((n, q) => n + letters(q.sentences, q.at), 0) : 0);
  const factor = Array.isArray(service.models) ? service.models.find((m) => m.id === service.model)?.rate ?? 1 : 1;
  const usage = await usageOf(service).catch(() => null);
  if (online !== service) return;
  const cost = Math.ceil(count * factor);
  const rest = usage?.total ? Math.max(0, usage.total - usage.used) : null;
  const what = factor === 1 ? `${number(count)} caractères` : `${number(count)} caractères, soit ${number(cost)} ${service.unit}`;
  notice(`${text.id && queue.length > 1 ? 'Toute la file : ' : ''}${what}.${rest === null ? '' : ` Il te reste ${number(rest)} ${service.unit}${rest < cost ? ' : la fin sera lue par Windows si tu veux' : ''}.`}`,
    [[`Lire avec ${service.voice.label}`, () => { agreed = service.id; start(); }], ['Voix de Windows', () => { useWindows(); start(); }]]);
}

const start = () => { notice(''); playing = true; if (i >= text.sentences.length) i = 0; say(); };
const go = (to) => { if (!text) return; i = Math.max(0, Math.min(text.sentences.length - 1, to)); say(); };
function toggle() {
  if (!text) return;
  // Reprise au même mot. speechSynthesis.pause() perd parfois la phrase : elle est coupée, puis
  // relue à partir du dernier mot commencé.
  if (playing) { playing = false; if (!online) hush(); audio.pause(); return paint(); }
  if (!$('notice').hidden || i >= text.sentences.length) return start();
  playing = true;
  if (online && audio.src && !audio.ended && audio.currentTime > 0) { audio.play(); paint(); }
  else say(online ? 0 : word);
}
function stop() { hush(); forget(); port?.disconnect(); send('stop'); }

// ── Textes et file ───────────────────────────────────────────────────────────
function open(what, play) {
  hush();
  forget();
  if (audio.src) { URL.revokeObjectURL(audio.src); audio.removeAttribute('src'); }
  port?.disconnect();
  port = null;
  text = what;
  playing = false;
  $('back').hidden = true;
  if (!text) { paint(); return drawQueue(); }
  i = Math.min(text.start ?? text.at ?? 0, text.sentences.length - 1);
  if (text.tabId != null) {
    port = chrome.tabs.connect(text.tabId, { name: 'ecoute', frameId: text.frameId });
    const mine = port;
    port.onDisconnect.addListener(() => { if (port === mine) stop(); });
    port.onMessage.addListener((m) => { if (m.type === 'free') $('back').hidden = false; });
  }
  const spoken = listVoices();
  drawQueue();
  if (!play) return paint();
  if (spoken || online) return start();
  paint();
  missing();
}
const named = (lang) => { try { return new Intl.DisplayNames(['fr'], { type: 'language' }).of(base(lang)); } catch { return lang; } };
const missing = () => notice(voices.length ? `Windows n’a pas de voix en ${named(text.lang)}.` : 'Aucune voix n’est installée dans Windows.',
  [['Ajouter une voix dans Windows', () => send('voices')], ...(voices.length ? [['Lire quand même', start]] : [])]);

async function finished() {
  const was = text;
  if (!was.id) { halt(); return; }
  // Écouté jusqu'au bout : l'article quitte la file et son texte est effacé.
  await send('file', { op: 'remove', id: was.id });
  queue = queue.filter((q) => q.id !== was.id);
  const more = queue[0];
  open(more || null, !!more && $('timer').value !== 'article');
  if ($('timer').value === 'article') $('timer').value = '';
}

function drawQueue() {
  const n = queue.length;
  if (n) $('list').dataset.n = n; else delete $('list').dataset.n;
  $('empty').hidden = !!n;
  $('total').textContent = n ? duration(queue.reduce((m, q) => m + minutes(q.sentences, q.at, rate()), 0)) : '';
  const focus = document.activeElement?.closest?.('li')?.dataset.id;
  $('items').replaceChildren(...queue.map((q, at) => {
    const li = document.createElement('li');
    li.dataset.id = q.id;
    li.draggable = true;
    li.classList.toggle('now', q.id === text?.id);
    const button = Object.assign(document.createElement('button'), { className: 'go', title: 'Écouter · Alt+↑ ou Alt+↓ pour déplacer · Suppr pour retirer' });
    button.append(Object.assign(document.createElement('span'), { textContent: q.title }), Object.assign(document.createElement('small'), { textContent: (q.at ? 'reste ' : '') + duration(minutes(q.sentences, q.at, rate())) }));
    button.onclick = () => open(queue.find((x) => x.id === q.id), true);
    const tool = (label, icon, run, off) => { const b = Object.assign(document.createElement('button'), { className: 'ico', title: label, innerHTML: line(icon), disabled: !!off, onclick: run }); b.setAttribute('aria-label', `${label} : ${q.title}`); return b; };
    const drop = () => { send('file', { op: 'remove', id: q.id }); if (q.id === text?.id) open(null); };
    const move = (to) => send('file', { op: 'move', id: q.id, to });
    li.append(button, tool('Monter', 'M6 15l6-6 6 6', () => move(at - 1), !at), tool('Descendre', 'M6 9l6 6 6-6', () => move(at + 1), at === n - 1), tool('Retirer', 'M7 7l10 10M17 7L7 17', drop));
    li.onkeydown = (e) => {
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(at + (e.key === 'ArrowUp' ? -1 : 1)); } else if (e.key === 'Delete') drop();
    };
    li.ondragstart = (e) => { e.dataTransfer.setData('text/x-pouley', q.id); e.dataTransfer.effectAllowed = 'move'; li.classList.add('drag'); };
    li.ondragend = () => li.classList.remove('drag');
    li.ondragover = (e) => { if (e.dataTransfer.types.includes('text/x-pouley')) { e.preventDefault(); li.classList.add('over'); } };
    li.ondragleave = () => li.classList.remove('over');
    li.ondrop = (e) => { e.preventDefault(); li.classList.remove('over'); send('file', { op: 'move', id: e.dataTransfer.getData('text/x-pouley'), to: at }); };
    return li;
  }));
  if (focus) $('items').querySelector(`[data-id="${CSS.escape(focus)}"] .go`)?.focus();
  if (!$('queue').hidden) size();
}
chrome.storage.local.onChanged.addListener((c) => {
  if (!c['ecoute-file']) return;
  const before = queue.map((q) => q.id).join();
  queue = c['ecoute-file'].newValue || [];
  if (queue.map((q) => q.id).join() !== before || !$('queue').hidden) drawQueue();
});
function unfold(on) { $('queue').hidden = !on; $('list').setAttribute('aria-expanded', String(on)); size(); }

let alarm = 0;
$('timer').onchange = () => {
  clearTimeout(alarm);
  const m = +$('timer').value;
  if (m) alarm = setTimeout(() => { $('timer').value = ''; if (playing) toggle(); }, m * 60000);
};

// ── Voix ─────────────────────────────────────────────────────────────────────
function listVoices() {
  voices = synth.getVoices().map((raw) => ({ raw, id: raw.voiceURI, lang: raw.lang, default: raw.default, name: raw.name.replace(/^Microsoft\s+/, '').replace(/\s+-\s+.*$/, '') }));
  const lang = text?.lang || 'fr';
  const same = voices.filter((v) => base(v.lang) === base(lang));
  const found = pickVoice(voices, lang, saved.voices);
  main = found || voices.find((v) => v.default) || voices[0] || null;
  const group = (label, rows) => { const g = document.createElement('optgroup'); g.label = label; g.append(...rows); return g; };
  const others = services.map((s) => {
    const o = new Option(`${s.voice.label} · ${s.label}`, 'service:' + s.id);
    // Page privée, de mot de passe ou de paiement : rien ne sort de l'ordinateur.
    o.disabled = !s.local && !!text?.private;
    return o;
  });
  if (online && !online.local && text?.private) online = null;
  const mine = (same.length ? same : voices).map((v) => new Option(v.name, v.id));
  $('voice').replaceChildren(...(others.length ? [group('Windows', mine), group('Services', others)] : mine));
  $('voice').value = online ? 'service:' + online.id : main?.id || '';
  return !!found;
}
function useWindows() { forget(); online = null; listVoices(); }

$('voice').onchange = () => {
  const id = $('voice').value;
  forget();
  hush();
  online = services.find((s) => 'service:' + s.id === id) || null;
  if (!online) { main = voices.find((v) => v.id === id); saved.voices[base(text?.lang || 'fr')] = main.id; keep(); }
  ask('default', { use: 'voix', id: online?.id || 'ordinateur' }).catch(() => {});
  notice('');
  say();
};
$('speed').append(...SPEEDS.map((s) => new Option(String(s).replace('.', ',') + ' ×', s)));
$('speed').value = rate();
$('speed').onchange = () => { saved.rate = +$('speed').value; keep(); drawQueue(); if (online && audio.src) { audio.playbackRate = rate(); paint(); } else say(); };
$('play').onclick = toggle;
$('prev').onclick = () => go(i - 1);
$('next').onclick = () => go(i + 1);
$('close').onclick = stop;
$('list').onclick = () => unfold($('queue').hidden);
$('what').onclick = () => (text?.tabId != null ? send('tab') : unfold($('queue').hidden));
$('back').onclick = () => { $('back').hidden = true; port?.postMessage({ follow: true, i }); };
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const own = e.target.localName === 'select';
  if (e.key === 'Escape') { if ($('queue').hidden) stop(); else { unfold(false); $('list').focus(); } }
  else if (e.key === ' ' && e.target.localName !== 'button' && !own) { e.preventDefault(); toggle(); }
  else if (!own && e.key === 'ArrowLeft') go(i - 1);
  else if (!own && e.key === 'ArrowRight') go(i + 1);
});
addEventListener('pagehide', () => { synth.cancel(); forget(); });
const act = { play: () => { if (!playing) toggle(); }, pause: () => { if (playing) toggle(); }, toggle, next: () => go(i + 1), prev: () => go(i - 1), stop };
for (const [name, run] of [['play', act.play], ['pause', act.pause], ['nexttrack', act.next], ['previoustrack', act.prev], ['stop', act.stop]]) navigator.mediaSession.setActionHandler(name, run);
// Mini-lecteur de la barre (core/ecoute.js).
chrome.runtime.onMessage.addListener((m) => { if (m?.type === 'ecoute.cmd' && Object.hasOwn(act, m.action)) act[m.action](); });

// ── Ouverture ────────────────────────────────────────────────────────────────
const known = await ask('list').catch(() => ({ services: [], defaults: {} }));
services = known.services.filter((s) => s.uses.includes('voix') && !s.builtin && s.ready && s.voice && s.can.includes('speech'));
online = services.find((s) => s.id === known.defaults.voix) || null;
if (!synth.getVoices().length) await new Promise((done) => { synth.addEventListener('voiceschanged', done, { once: true }); setTimeout(done, 2500); });
synth.addEventListener('voiceschanged', () => { const was = main; if (listVoices() && !was && !$('notice').hidden) start(); });
if (first.queue) { $('queue').hidden = false; $('list').setAttribute('aria-expanded', 'true'); open(queue[0] || null, first.play && !!queue.length); } else open(first, true);
document.documentElement.dataset.ready = '1';
await size();
