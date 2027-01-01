// Lecteur de la lecture à voix haute : une phrase à la fois, avec les voix de Windows.
import { SPEEDS, base, pickVoice, voiceFor, minutes, duration } from '../lib/ecoute.js';

const $ = (id) => document.getElementById(id);
const STROKE = (d) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
const PLAY = STROKE('M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z');
const PAUSE = STROKE('M6 4h4v16H6zM14 4h4v16h-4z');
$('prev').innerHTML = STROKE('M18 5.5v13a1 1 0 0 1-1.6.8L8 13v6H5.5V5H8v6l8.4-6.3a1 1 0 0 1 1.6.8z');
$('next').innerHTML = STROKE('M6 5.5v13a1 1 0 0 0 1.6.8L16 13v6h2.5V5H16v6L7.6 4.7A1 1 0 0 0 6 5.5z');
$('close').innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

const { ecoute: text } = await chrome.storage.session.get('ecoute');
const { ecouteReglages: saved = {} } = await chrome.storage.local.get('ecouteReglages');
saved.voices ||= {};
const keep = () => chrome.storage.local.set({ ecouteReglages: saved });
const rate = () => saved.rate || 1;

let i = text.start || 0;
let playing = false;
let turn = 0; // une phrase abandonnée ne doit plus rien déclencher
let over = false;
let voices = [];
let main = null;

// Lien avec la page : elle se ferme ou change d'adresse, la lecture s'arrête.
const port = chrome.tabs.connect(text.tabId, { name: 'ecoute', frameId: text.frameId });
port.onDisconnect.addListener(() => stop());
port.onMessage.addListener((m) => { if (m.type === 'free') $('back').hidden = false; });

const synth = speechSynthesis;
const stop = () => { turn++; synth.cancel(); port.disconnect(); chrome.runtime.sendMessage({ type: 'ecoute.stop' }).catch(() => {}); };

function paint() {
  $('play').innerHTML = playing ? PAUSE : PLAY;
  $('play').setAttribute('aria-label', playing ? 'Mettre en pause' : 'Lire');
  $('prev').disabled = i <= 0;
  $('next').disabled = i >= text.sentences.length - 1;
  $('left').textContent = i >= text.sentences.length ? 'Terminé' : `Phrase ${i + 1} sur ${text.sentences.length} · reste ${duration(minutes(text.sentences, i, rate()))}`;
  $('done').style.transform = `scaleX(${i / text.sentences.length})`;
  document.documentElement.dataset.index = i;
  document.documentElement.dataset.playing = playing ? '1' : '';
}

function say() {
  const mine = ++turn;
  over = false;
  synth.cancel();
  synth.resume();
  if (i >= text.sentences.length) { playing = false; paint(); return; }
  paint();
  port.postMessage({ i });
  if (!playing) return;
  const sentence = text.sentences[i];
  const voice = voiceFor(voices, sentence, main, saved.voices);
  const u = new SpeechSynthesisUtterance(sentence.t);
  if (voice) { u.voice = voice.raw; u.lang = voice.lang; }
  u.rate = rate();
  u.volume = saved.volume ?? 1;
  // Une phrase très courte peut finir juste après la pause : la suite attend la reprise.
  u.onend = () => { if (mine !== turn) return; if (playing) { i++; say(); } else over = true; };
  u.onerror = () => { if (mine === turn) { playing = false; paint(); $('left').textContent = 'Windows n’a pas pu lire cette phrase.'; } };
  say.now = u; // gardé : Gecko peut oublier une phrase sans référence
  synth.speak(u);
}
const go = (to) => { i = Math.max(0, Math.min(text.sentences.length - 1, to)); say(); };
function toggle() {
  if (!$('notice').hidden) $('notice').hidden = true, size();
  if (i >= text.sentences.length) i = 0;
  playing = !playing;
  // Mise en pause au milieu d'une phrase : elle reprend au même mot.
  if (!playing) { synth.pause(); paint(); }
  else if (over) { i++; say(); }
  else if (synth.paused && synth.speaking) { synth.resume(); paint(); }
  else say();
}

const size = () => chrome.pouleyPrivate.player(0, 'size', { height: $('bar').offsetHeight + ($('notice').hidden ? 0 : $('notice').offsetHeight) });
function listVoices() {
  voices = synth.getVoices().map((raw) => ({ raw, id: raw.voiceURI, lang: raw.lang, default: raw.default, name: raw.name.replace(/^Microsoft\s+/, '').replace(/\s+-\s+.*$/, '') }));
  const same = voices.filter((v) => base(v.lang) === base(text.lang));
  const found = pickVoice(voices, text.lang, saved.voices);
  main = found || voices.find((v) => v.default) || voices[0] || null;
  $('voice').replaceChildren(...(same.length ? same : voices).map((v) => new Option(v.name, v.id)));
  if (main) $('voice').value = main.id;
  return !!found;
}
const named = (lang) => { try { return new Intl.DisplayNames(['fr'], { type: 'language' }).of(base(lang)); } catch { return lang; } };

$('title').textContent = text.title || 'Lecture';
$('speed').append(...SPEEDS.map((s) => new Option(String(s).replace('.', ',') + ' ×', s)));
$('speed').value = rate();
$('speed').onchange = () => { saved.rate = +$('speed').value; keep(); say(); };
$('voice').onchange = () => { main = voices.find((v) => v.id === $('voice').value); saved.voices[base(text.lang)] = main.id; keep(); say(); };
$('play').onclick = toggle;
$('prev').onclick = () => go(i - 1);
$('next').onclick = () => go(i + 1);
$('close').onclick = stop;
$('what').onclick = () => chrome.runtime.sendMessage({ type: 'ecoute.tab' });
$('back').onclick = () => { $('back').hidden = true; port.postMessage({ follow: true, i }); };
$('add').onclick = () => chrome.runtime.sendMessage({ type: 'ecoute.voices' });
$('anyway').onclick = toggle;
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const inSelect = e.target.localName === 'select';
  if (e.key === 'Escape') stop();
  else if (e.key === ' ' && e.target.localName !== 'button' && !inSelect) { e.preventDefault(); toggle(); }
  else if (!inSelect && e.key === 'ArrowLeft') go(i - 1);
  else if (!inSelect && e.key === 'ArrowRight') go(i + 1);
});
addEventListener('pagehide', () => synth.cancel());

if (!synth.getVoices().length) await new Promise((done) => { synth.addEventListener('voiceschanged', done, { once: true }); setTimeout(done, 2500); });
const spoken = listVoices();
synth.addEventListener('voiceschanged', () => { if (listVoices() && !$('notice').hidden) toggle(); });
if (spoken) { playing = true; say(); } else {
  paint();
  $('why').textContent = voices.length ? `Windows n’a pas de voix en ${named(text.lang)}.` : 'Aucune voix n’est installée dans Windows.';
  $('anyway').hidden = !voices.length;
  $('notice').hidden = false;
}
document.documentElement.dataset.ready = '1';
await size();
