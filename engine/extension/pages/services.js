// Paramètres › Services d'IA. Les clés partent dans le navigateur et n'en reviennent jamais.
import { ask, call, listOf, usageOf, why, stateOf, number } from '../lib/services.js';

const USES = { voix: 'Voix', texte: 'Texte', traduction: 'Traduction' };
const $ = (s, root = document) => root.querySelector(s);
const state = await ask('list');
const { ecouteReglages: reading = {} } = await chrome.storage.local.get('ecouteReglages');
const cards = new Map();
const tested = new Set(); // un serveur local n'est vert qu'après avoir répondu

function defaults() {
  $('#defaults').replaceChildren(...Object.entries(USES).filter(([use]) => state.services.filter((s) => s.uses.includes(use)).length > 1).map(([use, label]) => {
    const row = document.createElement('label');
    const select = document.createElement('select');
    for (const s of state.services.filter((x) => x.uses.includes(use))) {
      const o = new Option(s.label + (s.local ? ' · sur ton PC' : ''), s.id);
      o.disabled = !s.ready;
      select.append(o);
    }
    select.value = state.defaults[use] || select.options[0].value;
    select.onchange = async () => { await ask('default', { use, id: select.value }); state.defaults[use] = select.value; };
    row.append(label + ' par défaut', select);
    return row;
  }));
}

async function refresh(id) {
  Object.assign(state, await ask('list'));
  defaults();
  paint(state.services.find((s) => s.id === id));
}
const choose = (select, rows, value) => {
  select.replaceChildren(...rows.map((r) => new Option(r.label, r.id)));
  if (value && !rows.some((r) => r.id === value)) select.prepend(new Option(value, value));
  select.value = value || rows[0]?.id || '';
};

function paint(s) {
  const card = cards.get(s.id);
  const show = (sel, on) => { $(sel, card).hidden = !on; };
  const st = $('.state', card);
  st.textContent = stateOf(s);
  st.classList.toggle('on', s.ready && (s.builtin || !s.local || tested.has(s.id)));
  show('.address', 'example' in s);
  show('.key', s.key && !s.hasKey && s.address && !state.automated && !(s.key.optional && s.local && s.ready && !s.address));
  show('.has', s.hasKey);
  show('.agreed', s.agreed);
  show('.test', s.ready);
  show('.options', s.ready && !s.builtin && (s.voices || s.models || (s.unit && !s.local)));
  show('.limit', s.unit && !s.local);
  show('.used', s.unit && !s.local && s.used > 0);
  $('.used', card).textContent = `Envoyé ce mois-ci depuis PouleyPwolu : ${number(s.used)} ${s.unit}${s.limit ? ' sur ' + number(s.limit) : ''}.`;
  $('.limit input', card).value = s.limit || '';
  if (s.ready && (s.voices || s.models)) lists(s, card);
}

async function lists(s, card) {
  const voice = $('.voice select', card), typed = $('.voice input', card);
  const keep = (v) => ask('set', { id: s.id, voice: v });
  let rows = [], models = [];
  try { models = await listOf(s, 'models'); } catch {}
  $('.model', card).hidden = !models.length;
  choose($('.model select', card), models, s.model);
  if (!s.model && models.length) ask('set', { id: s.id, model: $('.model select', card).value });
  if (!s.voices) return;
  try { rows = await listOf(s, 'voices'); } catch (err) { if (!s.voices.typed) return say(card, why(err), true); }
  $('.voice', card).hidden = false;
  voice.hidden = !rows.length;
  typed.hidden = !!rows.length;
  if (rows.length) {
    choose(voice, rows, s.voice?.id);
    if (!s.voice) keep(rows[0]);
    const sample = $('.sample', card);
    const now = () => rows.find((r) => r.id === voice.value);
    const offer = () => { sample.hidden = !now()?.sample; };
    offer();
    voice.onchange = () => { keep({ id: voice.value, label: voice.selectedOptions[0].textContent }); offer(); };
    sample.onclick = () => { sample.audio?.pause(); sample.audio = new Audio(now().sample); sample.audio.play().catch(() => say(card, 'Extrait indisponible.', true)); };
  } else {
    typed.value = s.voice?.id || '';
    typed.placeholder = 'Nom de la voix, par exemple alloy';
    typed.onchange = () => keep(typed.value.trim() ? { id: typed.value.trim() } : null);
  }
}

const say = (card, text, bad = false, busy = false) => { const r = $('.result', card); r.textContent = text; r.classList.toggle('bad', bad); r.classList.toggle('busy', busy); };

async function test(s, card) {
  say(card, 'Test en cours…', false, true);
  if (s.builtin) {
    const u = new SpeechSynthesisUtterance('Bonjour, je suis la voix de ton ordinateur.');
    u.lang = 'fr'; u.volume = reading.volume ?? 1;
    u.onend = () => say(card, 'La voix fonctionne.');
    u.onerror = () => say(card, 'Aucune voix n’a répondu. Ajoute une voix dans les réglages de Windows.', true);
    return speechSynthesis.speak(u);
  }
  $('.test', card).disabled = true;
  try {
    await call(s.id, 'test');
    tested.add(s.id);
    $('.state', card).classList.add('on');
    const usage = await usageOf(s).catch(() => null);
    say(card, usage?.total ? `Connecté. Il te reste ${number(Math.max(0, usage.total - usage.used))} ${s.unit} sur ${number(usage.total)}.` : 'Connecté.');
  } catch (err) {
    say(card, s.id === 'ollama' && err.code === 'network' ? 'Ollama ne répond pas. Installe-le ou démarre-le, puis réessaie.' : why(err), true);
  } finally { $('.test', card).disabled = false; }
}

for (const s of state.services) {
  const card = $('#card').content.firstElementChild.cloneNode(true);
  card.dataset.id = s.id;
  cards.set(s.id, card);
  const now = () => state.services.find((x) => x.id === s.id);
  $('.logo', card).innerHTML = PouleyBrands.svg(s.logo) || PouleyIcons.svg(s.icon || 'ia');
  $('h2', card).textContent = s.label;
  $('.about', card).textContent = s.about;
  $('.uses', card).append(...s.uses.map((u) => Object.assign(document.createElement('i'), { textContent: USES[u] })));
  $('.help', card).textContent = [s.key?.help, s.notice].filter(Boolean).join(' ');
  if (s.site && s.key) { const a = $('.get', card); a.hidden = false; a.href = s.site; a.target = '_blank'; a.rel = 'noreferrer'; }
  if ('example' in s) { const a = $('.address input', card); a.placeholder = s.example; a.value = s.address; }
  if (s.unit) $('.limit span', card).textContent = `Limite par mois (${s.unit})`;
  $('.limit input', card).placeholder = 'aucune';
  const submit = (form, run) => { $(form, card).onsubmit = async (e) => {
    e.preventDefault();
    const input = $('input', e.target);
    try { await run(input.value); say(card, ''); await refresh(s.id); if (now().ready) await test(now(), card); } catch (err) { say(card, err.code === 'key' ? 'Cette clé n’a pas la bonne forme.' : why(err), true); }
  }; };
  submit('.address', (address) => ask('set', { id: s.id, address }));
  submit('.key', async (key) => { await ask('key', { id: s.id, key }); $('.key input', card).value = ''; });
  $('.remove', card).onclick = async () => { await ask('key', { id: s.id, key: '' }); say(card, 'Clé supprimée.'); refresh(s.id); };
  $('.agreed', card).onclick = async () => { await ask('set', { id: s.id, agreed: false }); say(card, 'Accord retiré. Il te sera redemandé avant le prochain envoi.'); refresh(s.id); };
  $('.limit input', card).onchange = (e) => ask('set', { id: s.id, limit: e.target.value });
  $('.model select', card).onchange = (e) => ask('set', { id: s.id, model: e.target.value });
  $('.test', card).onclick = () => test(now(), card);
  $('#list').append(card);
  paint(s);
}
defaults();
// Ouverte depuis une carte des Paramètres : on arrive sur le bon service.
const asked = cards.get(location.hash.slice(1));
if (asked) { asked.classList.add('asked'); asked.scrollIntoView({ block: 'center' }); }
document.documentElement.dataset.ready = '1';
