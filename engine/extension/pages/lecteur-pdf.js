// Affichage d'un PDF dans le lecteur : pages dessinées au fil du défilement, calque de texte,
// liens, sommaire, recherche. L'analyse et le dessin sont dans lecteur/pdf/worker.js.
import { safeLink } from '../lecteur/vue.js';

const TIMEOUT = 20000;
const POINT = 96 / 72; // un point PDF en pixels CSS à 100 %
const KEEP = 1500; // distance, en pixels, au-delà de laquelle une page est libérée
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export class PdfView {
  // ui : { view, scroller, onPage(n), onNote(texte), onFind(texte) }
  constructor(file, ui) { this.file = file; this.ui = ui; this.jobs = new Map(); this.next = 0; this.password = ''; this.zoom = 1; this.current = 0; this.texts = []; this.closed = false; this.bad = new Set(); this.missing = false; }

  start() {
    this.worker = new Worker(new URL('../lecteur/pdf/worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => { const job = this.jobs.get(data.id); if (!job) return; this.jobs.delete(data.id); clearTimeout(job.timer); if (data.error) job.no(Object.assign(new Error(data.error.message), data.error)); else job.ok(data.result); };
    this.worker.onerror = () => this.fail(new Error('Ce PDF n’a pas pu être lu.'));
  }
  fail(error) { const jobs = [...this.jobs.values()]; this.jobs.clear(); this.worker.terminate(); this.dead = true; for (const j of jobs) { clearTimeout(j.timer); j.no(error); } }
  // Un seul travail à la fois : le délai ne mesure que le sien.
  ask(job, args = {}, transfer = []) {
    const id = ++this.next;
    return new Promise((ok, no) => {
      const timer = setTimeout(() => this.fail(Object.assign(new Error(job === 'open' ? 'Ce PDF est trop complexe pour être ouvert.' : 'Cette page est trop complexe.'), { slow: true })), TIMEOUT);
      this.jobs.set(id, { ok, no, timer });
      this.worker.postMessage({ id, job, ...args }, transfer);
    });
  }
  async load() {
    this.start(); this.dead = false;
    const bytes = new Uint8Array(await this.file.arrayBuffer());
    return this.ask('open', { bytes, password: this.password }, [bytes.buffer]);
  }

  async open(password = '') {
    this.password = password;
    let doc;
    try { doc = await this.load(); } catch (e) { this.worker.terminate(); throw e; }
    if (this.closed) return;
    this.outline = doc.outline;
    this.pages = doc.pages.map((size, i) => {
      const box = el('section', 'page'); box.setAttribute('aria-label', `Page ${i + 1}`); box.dataset.page = i;
      box.style.setProperty('--w', size.w * POINT); box.style.setProperty('--h', size.h * POINT);
      return { ...size, box, state: 'vide' };
    });
    const root = el('div', 'pdf'); root.append(...this.pages.map((p) => p.box));
    this.root = root; this.ui.view.replaceChildren(root);
    this.near = new Set();
    this.seen = new IntersectionObserver((list) => { for (const e of list) { const i = Number(e.target.dataset.page); if (e.isIntersecting) this.near.add(i); else { this.near.delete(i); this.free(i); } } this.pump(); }, { rootMargin: KEEP + 'px 0px' });
    for (const p of this.pages) this.seen.observe(p.box);
    this.track = () => { if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.where(); }); };
    addEventListener('scroll', this.track, { passive: true });
    this.where();
  }
  close() { this.closed = true; this.worker?.terminate(); for (const j of this.jobs.values()) clearTimeout(j.timer); this.seen?.disconnect(); if (this.track) removeEventListener('scroll', this.track); CSS.highlights?.delete('trouve'); CSS.highlights?.delete('trouve-ici'); }

  where() {
    // La page en cours est la dernière dont le haut a passé le tiers de l'écran.
    const line = innerHeight / 3; let lo = 0; let hi = this.pages.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.pages[mid].box.getBoundingClientRect().top <= line) lo = mid; else hi = mid - 1; }
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2 && this.pages[this.pages.length - 1].box.getBoundingClientRect().top < innerHeight) lo = Math.max(lo, this.pages.length - 1);
    this.current = lo; this.ui.onPage(lo + 1, this.pages.length); this.pump();
  }
  go(page, y = 0) {
    const p = this.pages[Math.max(0, Math.min(this.pages.length - 1, page))];
    scrollTo(0, p.box.getBoundingClientRect().top + scrollY - this.ui.bar() - 12 + y * POINT * this.zoom);
    this.where();
  }

  setZoom(zoom) {
    if (!this.pages) { this.zoom = zoom; return; }
    // Le point lu reste en place pendant le changement de taille.
    const p = this.pages[this.current]; const top = this.ui.bar(); const before = p.box.getBoundingClientRect(); const at = (top - before.top) / before.height;
    this.zoom = zoom; this.root.style.setProperty('--zoom', zoom);
    const after = p.box.getBoundingClientRect(); scrollBy(0, after.top + at * after.height - top);
    // L'ancien dessin, agrandi, reste affiché jusqu'au nouveau.
    for (const q of this.pages) if (q.state === 'prête') q.state = 'ancienne';
    clearTimeout(this.settle); this.settle = setTimeout(() => this.pump(), 120);
  }

  free(i) { const p = this.pages[i]; if (p.state === 'vide' || p.keep) return; p.box.querySelector('canvas')?.remove(); p.box.querySelector('.links')?.remove(); if (p.state !== 'échec') p.state = 'vide'; }

  // Dessine la page utile la plus proche, puis lit le texte du reste quand rien ne presse.
  async pump() {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      for (;;) {
        const want = [...this.near].filter((i) => /vide|ancienne/.test(this.pages[i].state)).sort((a, b) => Math.abs(a - this.current) - Math.abs(b - this.current))[0];
        const job = want ?? (this.reading ? this.pages.findIndex((_, i) => !this.texts[i]) : -1);
        if (job < 0 || this.closed) break;
        if (this.dead) await this.load();
        if (want !== undefined) await this.draw(want); else { try { this.keepText(job, (await this.ask('text', { page: job })).items); } catch { this.keepText(job, []); } this.ui.onFind(); }
      }
    } catch (e) { if (!this.closed) this.ui.onNote(e.message); } finally { this.busy = false; }
  }
  async draw(i) {
    const p = this.pages[i]; const zoom = this.zoom; p.state = 'dessin';
    try {
      const { bitmap, items, links, missing } = await this.ask('draw', { page: i, scale: POINT * zoom * devicePixelRatio });
      if (this.closed) return;
      const canvas = el('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height; canvas.setAttribute('aria-hidden', 'true');
      canvas.getContext('bitmaprenderer').transferFromImageBitmap(bitmap);
      p.box.querySelector('canvas')?.remove(); p.box.prepend(canvas);
      if (!p.layer) this.layer(p, items);
      this.keepText(i, items);
      if (!p.box.querySelector('.links')) p.box.append(this.links(links));
      p.state = zoom === this.zoom ? 'prête' : 'ancienne';
      if (missing.length && !this.missing) { this.missing = true; this.ui.onNote('Certains éléments ne s’affichent pas encore. Télécharge le PDF pour tout voir.'); }
      if (!this.near.has(i)) this.free(i);
      if (this.query && this.hits?.some((h) => h.page === i)) this.paint();
    } catch (e) { p.state = 'échec'; p.box.querySelector('canvas')?.remove(); p.box.append(el('p', 'fail', e.message)); }
  }

  // Calque de texte : transparent, mais sélectionnable et lu par les lecteurs d'écran.
  layer(p, items) {
    const pen = PdfView.pen ||= document.createElement('canvas').getContext('2d');
    const layer = el('div', 'texts'); let last = null;
    for (const t of items) {
      const size = t.size * POINT; pen.font = `${size}px ${t.family}`;
      const s = el('span', null, t.s); const w = pen.measureText(t.s).width; const stretch = w ? (t.w * POINT) / w : 1;
      s.style.cssText = `left:${(t.x * POINT).toFixed(2)}px;top:${((t.y - t.size * 0.82) * POINT).toFixed(2)}px;font:${size.toFixed(2)}px/1 ${t.family};transform:${t.angle ? `rotate(${t.angle.toFixed(4)}rad) ` : ''}scaleX(${stretch.toFixed(4)})`;
      if (t.angle) s.style.transformOrigin = `0 ${(size * 0.82).toFixed(2)}px`;
      // Une nouvelle ligne se copie comme une nouvelle ligne.
      if (last) layer.append(Math.abs(t.y - last.y) > t.size * 0.4 ? el('br') : ' ');
      layer.append(s); last = t;
    }
    p.layer = layer; p.box.append(layer);
  }
  links(list) {
    const root = el('div', 'links');
    for (const l of list) {
      const a = el('a'); a.style.cssText = `left:${l.x * POINT}px;top:${l.y * POINT}px;width:${l.w * POINT}px;height:${l.h * POINT}px`;
      if (l.url !== undefined) { const href = safeLink(l.url); if (!href) continue; a.href = href; a.target = '_blank'; a.rel = 'noreferrer noopener'; a.title = href; a.setAttribute('aria-label', href); } else { a.href = '#'; a.setAttribute('aria-label', `Aller à la page ${l.page + 1}`); a.onclick = (e) => { e.preventDefault(); this.go(l.page, l.y); }; }
      root.append(a);
    }
    return root;
  }

  // Recherche, sans tenir compte des accents ni des majuscules. Le texte de chaque page est gardé
  // sous forme repliée, avec pour chaque lettre sa place dans le calque.
  keepText(i, items) {
    if (this.texts[i]) return;
    let text = ''; const map = [];
    items.forEach((t, k) => { if (k) { text += ' '; map.push(null); } let at = 0; for (const c of t.s) { for (const f of fold(c)) { text += f; map.push([k, at, at + c.length]); } at += c.length; } });
    this.texts[i] = { text, map };
  }
  find(query) {
    this.query = fold(query.trim()).replace(/\s+/g, ' '); this.reading = !!this.query; this.hits = []; this.hit = -1; this.scanned = new Set(); this.first = this.current;
    this.scan(); this.pump();
  }
  // Appelé à mesure que le texte des pages arrive.
  scan() {
    if (!this.query) { this.paint(); return { count: 0, at: 0, done: true }; }
    for (let i = 0; i < this.pages.length; i++) {
      if (this.scanned.has(i) || !this.texts[i]) continue;
      this.scanned.add(i); const { text } = this.texts[i];
      for (let at = text.indexOf(this.query); at >= 0 && this.hits.length < 5000; at = text.indexOf(this.query, at + this.query.length)) this.hits.push({ page: i, at });
    }
    const now = this.hits[this.hit]; this.hits.sort((a, b) => a.page - b.page || a.at - b.at); if (now) this.hit = this.hits.indexOf(now);
    const done = this.scanned.size === this.pages.length;
    // Le premier résultat est celui qui suit la page lue.
    if (this.hit < 0 && this.hits.length) { const k = this.hits.findIndex((h) => h.page >= this.first); if (k >= 0 || done) { this.hit = Math.max(0, k); this.reveal(); } }
    this.paint();
    return { count: this.hits.length, at: this.hit + 1, done };
  }
  step(d) { if (!this.hits?.length) return; this.hit = (this.hit + d + this.hits.length) % this.hits.length; this.reveal(); this.paint(); this.ui.onFind(); }
  reveal() {
    const h = this.hits[this.hit]; const p = this.pages[h.page]; const range = p.layer && this.range(h); const r = range?.getBoundingClientRect();
    if (!r) { this.go(h.page); this.later = h; } else if (r.top < this.ui.bar() + 20 || r.bottom > innerHeight - 40) { scrollBy(0, r.top - innerHeight / 3); this.where(); }
  }
  range({ page, at }) {
    const { map } = this.texts[page]; const spans = this.pages[page].layer.querySelectorAll('span'); let a = at; let b = at + this.query.length - 1;
    while (a < b && !map[a]) a++; while (b > a && !map[b]) b--; if (!map[a] || !map[b]) return null;
    const r = new Range(); const [from, to] = [spans[map[a][0]]?.firstChild, spans[map[b][0]]?.firstChild]; if (!from || !to) return null;
    r.setStart(from, map[a][1]); r.setEnd(to, map[b][2]); return r;
  }
  paint() {
    if (!CSS.highlights) return;
    const all = new Highlight(); const here = new Highlight(); here.priority = 1;
    (this.query ? this.hits : []).forEach((h, k) => { if (!this.pages[h.page].layer) return; const r = this.range(h); if (r) (k === this.hit ? here : all).add(r); });
    CSS.highlights.set('trouve', all); CSS.highlights.set('trouve-ici', here);
    if (this.later && this.pages[this.later.page].layer) { this.later = null; if (this.hit >= 0) this.reveal(); }
  }

  // Avant d'imprimer, toutes les pages doivent être dessinées.
  async printable(progress) {
    for (let i = 0; i < this.pages.length; i++) {
      if (this.closed) return false;
      const p = this.pages[i]; p.keep = true;
      while (this.busy) await new Promise((r) => setTimeout(r, 30));
      if (p.state === 'vide') { this.busy = true; try { if (this.dead) await this.load(); const near = this.near.has(i); this.near.add(i); await this.draw(i); if (!near) this.near.delete(i); } finally { this.busy = false; } }
      progress(i + 1, this.pages.length);
    }
    return true;
  }
  printed() { this.pages.forEach((p, i) => { p.keep = false; if (!this.near.has(i)) this.free(i); }); this.pump(); }
}
