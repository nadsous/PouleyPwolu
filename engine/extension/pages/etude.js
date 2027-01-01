// Mode étude : l'article au centre, les notes et les fiches à côté (core/etude.js, lib/etude.js).
import { linkTo, locate, readCards, cardsPrompt, explainPrompt, markdown, anki } from '../lib/etude.js';

const $ = (s, root = document) => root.querySelector(s);
const local = chrome.storage.local;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const id = new URLSearchParams(location.search).get('id');
const key = 'etude-' + id;
const study = id && (await local.get(key))[key];
const ask = (task, data = {}) => chrome.runtime.sendMessage({ type: 'etude', task, ...data });

if (!study) {
  const draw = async () => {
    const list = Object.values(await local.get(null)).filter((v) => v?.type === 'etude').sort((a, b) => b.updated - a.updated);
    $('#none').hidden = !!list.length;
    $('#studies').replaceChildren(...list.map((s) => el('li', {}, el('a', { href: '?id=' + s.id }, s.title, el('small', {}, `${new URL(s.url).hostname} · ${s.notes.length} note${s.notes.length > 1 ? 's' : ''} · ${s.cards.length} fiche${s.cards.length > 1 ? 's' : ''}`)),
      el('button', { textContent: 'Supprimer', onclick: async () => { if (confirm(`Supprimer l’étude « ${s.title} » et ses notes ?`)) { await local.remove('etude-' + s.id); draw(); } } }))));
  };
  $('#shelf').hidden = false;
  await draw();
} else {
  $('#desk').hidden = false;
  document.title = $('#title').textContent = study.title;
  $('#source').href = study.url;
  const say = (text) => { $('#status').textContent = text; clearTimeout(say.t); say.t = setTimeout(() => { $('#status').textContent = ''; }, 2600); };
  let saving = 0;
  const me = crypto.randomUUID(); // qui a écrit en dernier, si l'étude est ouverte deux fois
  const save = () => { clearTimeout(saving); saving = setTimeout(flush, 250); };
  const flush = () => { clearTimeout(saving); saving = 0; study.updated = Date.now(); study.by = me; return local.set({ [key]: study }); };
  addEventListener('pagehide', () => { if (saving) flush(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    const now = area === 'local' && changes[key];
    if (now && now.newValue?.by !== me) { clearTimeout(saving); saving = 0; location.reload(); }
  });

  // ── Article ────────────────────────────────────────────────────────────────
  const TAG = { h1: 'h2', h2: 'h2', h3: 'h3', h4: 'h4', h5: 'h4', h6: 'h4', blockquote: 'blockquote', pre: 'pre' };
  $('#text').append(...study.blocks.map((b, n) => {
    const e = el(TAG[b.tag] || 'p', { textContent: b.text, lang: b.lang || study.lang });
    if (b.tag === 'li') e.className = 'li';
    e.dataset.n = n;
    return e;
  }));
  const nodeAt = (n) => $(`#text > [data-n="${n}"]`)?.firstChild;
  function rangeOf({ from, to }) {
    const a = nodeAt(from[0]), b = nodeAt(to[0]);
    if (!a || !b) return null;
    const r = document.createRange();
    r.setStart(a, Math.min(from[1], a.length));
    r.setEnd(b, Math.min(to[1], b.length));
    return r;
  }
  const paint = () => CSS.highlights.set('pouley-note', new Highlight(...study.notes.filter((n) => n.from).map(rangeOf).filter(Boolean)));
  function reveal(note) {
    const r = note.from && rangeOf(note);
    if (!r) return;
    r.startContainer.parentElement.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    CSS.highlights.set('pouley-focus', new Highlight(r));
    clearTimeout(reveal.t);
    reveal.t = setTimeout(() => CSS.highlights.delete('pouley-focus'), 1600);
  }

  // Le passage choisi, ramené aux bords de l'article.
  function picked() {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return null;
    const r = sel.getRangeAt(0);
    const spot = (node, offset, end) => {
      const e = (node.nodeType === 1 ? node : node.parentElement).closest('#text > [data-n]');
      if (e) return [+e.dataset.n, node.nodeType === 3 ? offset : offset ? e.textContent.length : 0];
      return $('#text').contains(node) || node.contains($('#text')) ? (end ? [study.blocks.length - 1, study.blocks.at(-1).text.length] : [0, 0]) : null;
    };
    if (!r.intersectsNode($('#text'))) return null;
    const from = spot(r.startContainer, r.startOffset), to = spot(r.endContainer, r.endOffset, true);
    if (!from || !to) return null;
    const quote = study.blocks.slice(from[0], to[0] + 1).map((b, n, all) => b.text.slice(n ? 0 : from[1], n === all.length - 1 ? to[1] : undefined)).join('\n').trim();
    return quote ? { from, to, quote, lang: study.blocks[from[0]].lang || study.lang || 'fr', rect: r.getBoundingClientRect() } : null;
  }

  // ── Outils du passage ──────────────────────────────────────────────────────
  let chosen = null;
  function offer() {
    chosen = picked();
    $('#tools').hidden = !chosen;
    if (!chosen) return;
    const w = $('#tools').offsetWidth, r = chosen.rect;
    $('#tools').style.left = Math.max(10, Math.min($('#text').getBoundingClientRect().right - w, r.left + r.width / 2 - w / 2)) + scrollX + 'px';
    $('#tools').style.top = (r.top > 120 ? r.top - 48 : r.bottom + 8) + scrollY + 'px';
  }
  document.addEventListener('selectionchange', () => { if (getSelection().isCollapsed) { $('#tools').hidden = true; chosen = null; } });
  addEventListener('pointerup', (e) => { if (!e.target.closest?.('#tools, aside')) setTimeout(offer); });
  addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift') offer(); });

  function addNote(p, text = '', by = '') {
    const note = { id: crypto.randomUUID(), from: p.from, to: p.to, quote: p.quote.slice(0, 4000), text, by };
    study.notes.push(note);
    study.notes.sort((a, b) => (a.from?.[0] ?? 1e9) - (b.from?.[0] ?? 1e9) || (a.from?.[1] ?? 0) - (b.from?.[1] ?? 0));
    save(); paint(); drawNotes(); open('notes');
    return note;
  }
  const speak = (what) => ask('listen', { ...what, hide: study.private });
  let turn = 0;
  let job = '';
  function result(title, text, buttons = []) {
    const box = $('#result');
    box.hidden = !title;
    $('b', box).textContent = title;
    $('p', box).textContent = text;
    $('footer', box).replaceChildren(...buttons.map(([label, run, first]) => el('button', { className: 'btn sm' + (first ? ' primary' : ''), textContent: label, onclick: run })));
    if (title) box.scrollIntoView({ block: 'nearest' });
  }
  const close = () => { turn++; if (job) chrome.pouleyPrivate.services('stop', { job }); job = ''; result(''); };
  $('#result .x').onclick = close;
  const failed = (title, res) => result(title, res.error, res.setup ? [['Ouvrir Services d’IA', () => ask('services')]] : []);
  async function think(title, messages) {
    close();
    const mine = ++turn;
    job = crypto.randomUUID();
    result(title, 'Réflexion en cours…', [['Arrêter', close]]);
    const res = await ask('ask', { messages, hide: study.private, job });
    if (mine !== turn) return null;
    job = '';
    if (!res?.error) return res;
    failed(title, res);
    return null;
  }
  const act = {
    mark: (p) => { addNote(p); getSelection().removeAllRanges(); },
    async explain(p) {
      const around = study.blocks.slice(Math.max(0, p.from[0] - 2), p.to[0] + 3).map((b) => b.text).join('\n').slice(0, 6000);
      const res = await think('Explication', explainPrompt(p.quote.slice(0, 4000), around));
      if (res) result(`Explication · ${res.by}`, res.text, [['Garder dans une note', () => { addNote(p, res.text, res.by); close(); }, true], ['Écouter', () => speak({ text: res.text, lang: 'fr' })]]);
    },
    async translate(p, accepted = false) {
      close();
      const mine = ++turn;
      result('Traduction', accepted ? 'Téléchargement de la langue…' : 'Traduction…');
      const short = (l) => String(l).toLowerCase().split('-')[0];
      const { traduireVers } = await local.get('traduireVers');
      const wanted = traduireVers || short(chrome.i18n.getUILanguage());
      const guess = await chrome.i18n.detectLanguage(p.quote).catch(() => null);
      const from = (guess?.isReliable && guess.languages[0]?.language) || p.lang;
      const call = (task, data) => chrome.pouleyPrivate.translation(task, data);
      const need = await call('size', { from, to: short(from) === short(wanted) ? (short(from) === 'en' ? 'fr' : 'en') : wanted });
      if (mine !== turn) return;
      if (need.error) return result('Traduction', 'Firefox ne traduit pas encore cette langue.');
      if (need.value.size && !accepted) return result('Traduction', `${Math.max(1, Math.round(need.value.size / 1e6))} Mo à télécharger, une seule fois. Ensuite, tout se traduit sur ton ordinateur.`, [['Télécharger', () => act.translate(p, true), true]]);
      const res = await call('text', { ...need.value, texts: p.quote.split('\n') });
      if (mine !== turn) return;
      if (res.error) return result('Traduction', 'La traduction n’a pas abouti.');
      const text = res.value.join('\n');
      result('Traduction', text, [['Garder dans une note', () => { addNote(p, text); close(); }, true], ['Écouter', () => speak({ text, lang: need.value.to })]]);
    },
    listen: (p) => speak({ text: p.quote, lang: p.lang }),
  };
  const use = (name) => { const p = chosen || picked(); if (!p) return; $('#tools').hidden = true; act[name](p); };
  for (const b of document.querySelectorAll('#tools button')) { b.onpointerdown = (e) => e.preventDefault(); b.onclick = () => use(b.dataset.do); }
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.('input, textarea, select')) return;
    const name = { s: 'mark', e: 'explain', t: 'translate', l: 'listen' }[e.key.toLowerCase()];
    if (name && picked()) { e.preventDefault(); use(name); } else if (e.key === 'Escape') close();
  });

  // ── Notes et fiches ────────────────────────────────────────────────────────
  const link = (quote) => el('a', { href: linkTo(study.url, quote), target: '_blank', rel: 'noreferrer', textContent: 'Voir dans la page' });
  const button = (label, run, cls = '') => el('button', { textContent: label, onclick: run, className: cls });
  function open(tab) {
    for (const t of ['notes', 'cards']) { $('#' + t).hidden = t !== tab; $('#tab-' + t).setAttribute('aria-selected', String(t === tab)); $('#tab-' + t).tabIndex = t === tab ? 0 : -1; }
  }
  for (const t of ['notes', 'cards']) { $('#tab-' + t).onclick = () => open(t); $('#tab-' + t).onkeydown = (e) => { if (/^Arrow(Left|Right)$/.test(e.key)) { const o = t === 'notes' ? 'cards' : 'notes'; open(o); $('#tab-' + o).focus(); } }; }
  const counts = () => { $('#tab-notes i').textContent = study.notes.length || ''; $('#tab-cards i').textContent = study.cards.length || ''; };
  const field = (value, label, cls, set) => { const t = el('textarea', { value, placeholder: label, className: cls, oninput: () => set(t.value) }); t.setAttribute('aria-label', label); return t; };
  function drawNotes() {
    $('#notes ol').replaceChildren(...study.notes.map((n) => el('li', {},
      el('button', { className: 'quote', title: 'Retrouver dans l’article', textContent: n.quote, onclick: () => reveal(n) }),
      field(n.text, 'Ta note', '', (v) => { n.text = v; save(); }),
      el('div', { className: 'row2' }, button('Faire une fiche', () => { addCard({ q: '', a: n.text, quote: n.quote }, true); }), link(n.quote), button('Supprimer', () => { study.notes = study.notes.filter((x) => x !== n); save(); paint(); drawNotes(); })))));
    counts();
  }
  function card(c, tools) {
    return el('li', {}, field(c.q, 'Question', 'q', (v) => { c.q = v; save(); }), field(c.a, 'Réponse', '', (v) => { c.a = v; save(); }),
      ...(c.quote && !c.check ? [el('button', { className: 'quote', textContent: c.quote, title: 'Passage d’origine', onclick: () => reveal(locate(study.blocks, c.quote) || {}) })] : []),
      el('div', { className: 'row2' }, ...(c.check ? [el('span', { className: 'check', textContent: 'À vérifier', title: 'Aucun passage de la page ne confirme cette réponse.' })] : c.quote ? [link(c.quote)] : []), ...tools));
  }
  function drawCards() {
    $('#deck').replaceChildren(...study.cards.map((c) => card(c, [...(c.check ? [button('C’est vérifié', () => { c.check = false; c.quote = ''; save(); drawCards(); })] : []), button('Supprimer', () => { study.cards = study.cards.filter((x) => x !== c); save(); drawCards(); })])));
    counts();
  }
  function addCard(c, focus) {
    study.cards.unshift({ id: crypto.randomUUID(), q: '', a: '', quote: '', check: false, ...c });
    save(); drawCards(); open('cards');
    if (focus) $('#deck textarea').focus();
  }
  $('#blank').onclick = () => addCard({}, true);

  let drafts = [];
  function drawDrafts() {
    $('#drafts').hidden = !drafts.length;
    $('#drafts ol').replaceChildren(...drafts.map((c) => card(c, [button('Garder', () => { drafts = drafts.filter((x) => x !== c); addCard(c); drawDrafts(); }, 'first'), button('Jeter', () => { drafts = drafts.filter((x) => x !== c); drawDrafts(); })])));
  }
  $('#keep-all').onclick = () => { for (const c of drafts.toReversed()) addCard(c); drafts = []; drawDrafts(); };
  $('#drop-all').onclick = () => { drafts = []; drawDrafts(); };
  $('#generate').onclick = async () => {
    if (!study.notes.length) return result('Fiches', 'Surligne d’abord quelques passages : les fiches viennent de tes notes.');
    const passages = study.notes.map((n) => n.quote);
    let room = 9000;
    const sent = passages.filter((p) => (room -= p.length) > 0);
    const res = await think('Fiches', cardsPrompt(sent.length ? sent : [passages[0].slice(0, 9000)]));
    if (!res) return;
    drafts = readCards(res.text, study.blocks.map((b) => b.text).concat(passages));
    if (drafts.length) close(); else result('Fiches', 'La réponse n’avait pas la forme attendue. Réessaie, ou écris tes fiches à la main.');
    drawDrafts();
  };

  // ── Sorties ────────────────────────────────────────────────────────────────
  const name = study.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'etude';
  const download = (text, type, ext) => { const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' })); el('a', { href: url, download: `${name}.${ext}` }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000); };
  $('#md').onclick = () => download(markdown(study), 'text/markdown', 'md');
  $('#csv').onclick = () => { if (!study.cards.length) return say('Ajoute d’abord une fiche.'); download(anki(study), 'text/csv', 'csv'); };
  // Une fiche modifiée dans Projets IA n'est jamais écrasée : une nouvelle est créée.
  $('#project').onclick = async () => {
    const full = markdown(study);
    const old = study.project && (await local.get('project-' + study.project.id))['project-' + study.project.id];
    const same = old && old.updated === study.project.updated;
    const pid = same ? old.id : crypto.randomUUID();
    const record = { name: study.title.slice(0, 100), task: '', due: '', interval: '0', model: '', auto: false, answer: '', done: false, previous: null, ...(same ? old : {}), id: pid, notes: full.slice(0, 8000), updated: Date.now() };
    const { projectIds = [] } = await local.get('projectIds');
    await local.set({ ['project-' + pid]: record, projectIds: [...new Set([...projectIds, pid])] });
    study.project = { id: pid, updated: record.updated };
    await flush();
    say(full.length > 8000 ? 'Gardé, coupé à 8 000 caractères. Le Markdown contient tout.' : same ? 'Fiche mise à jour dans Projets IA' : 'Gardé dans Projets IA');
  };

  if (study.pick) {
    const place = locate(study.blocks, study.pick) || { from: null, to: null };
    study.notes.push({ id: crypto.randomUUID(), ...place, quote: study.pick, text: '', by: '' });
    study.pick = '';
    await flush();
  }
  paint(); drawNotes(); drawCards(); open('notes');
}
document.documentElement.dataset.ready = '1';
