// La fenêtre en superposition, vue de Windows : premier plan, transparence, clics qui
// passent au travers, déplacement, rangement dans un coin. Tout est en pixels de l'écran
// (GetWindowRect…) : avec deux écrans de résolutions différentes, ceux de Gecko changent.
import { ctypes } from "resource://gre/modules/ctypes.sys.mjs";
import { clamp, landing, springStep } from "resource://builtin-addons/pouleypwolu/experiments/ressort.sys.mjs";

const RECT = new ctypes.StructType("RECT", ["left", "top", "right", "bottom"].map((n) => ({ [n]: ctypes.int32_t })));
const POINT = new ctypes.StructType("POINT", [{ x: ctypes.int32_t }, { y: ctypes.int32_t }]);
const MONITORINFO = new ctypes.StructType("MONITORINFO", [
  { cbSize: ctypes.uint32_t }, { rcMonitor: RECT }, { rcWork: RECT }, { dwFlags: ctypes.uint32_t }]);

const GWL_EXSTYLE = -20, WS_EX_TRANSPARENT = 0x20, WS_EX_LAYERED = 0x80000;
const SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOZORDER = 4, SWP_NOACTIVATE = 16;

let api = null;
function user32() {
  if (api) return api;
  const lib = ctypes.open("user32.dll");
  const { winapi_abi: abi, voidptr_t: ptr, int: int_, bool, uint32_t: u32, intptr_t } = ctypes;
  return (api = {
    getLong: lib.declare("GetWindowLongPtrW", abi, intptr_t, ptr, int_),
    setLong: lib.declare("SetWindowLongPtrW", abi, intptr_t, ptr, int_, intptr_t),
    setLayered: lib.declare("SetLayeredWindowAttributes", abi, bool, ptr, u32, ctypes.uint8_t, u32),
    redraw: lib.declare("RedrawWindow", abi, bool, ptr, ptr, ptr, u32),
    setPos: lib.declare("SetWindowPos", abi, bool, ptr, ptr, int_, int_, int_, int_, u32),
    getRect: lib.declare("GetWindowRect", abi, bool, ptr, RECT.ptr),
    cursor: lib.declare("GetCursorPos", abi, bool, POINT.ptr),
    key: lib.declare("GetAsyncKeyState", abi, ctypes.int16_t, int_),
    monitor: lib.declare("MonitorFromRect", abi, ptr, RECT.ptr, u32),
    monitorInfo: lib.declare("GetMonitorInfoW", abi, bool, ptr, MONITORINFO.ptr),
    dpi: lib.declare("GetDpiForWindow", abi, u32, ptr),
    // Le cadre visible : autour, Windows garde quelques pixels invisibles pour redimensionner.
    frame: ctypes.open("dwmapi.dll").declare("DwmGetWindowAttribute", abi, ctypes.int32_t, ptr, u32, RECT.ptr, u32),
  });
}

export class Flottante {
  // `moved` : déplacée ou redimensionnée à la main. `dropped(vitesse)` : lâchée après un glissé.
  constructor(win, nativeHandle, { moved, dropped }) {
    this.win = win;
    this.hwnd = ctypes.voidptr_t(ctypes.UInt64(nativeHandle));
    this.moved = moved;
    this.dropped = dropped;
    Object.assign(this, { opacity: 1, quiet: false, through: false, front: true, held: false, peeked: false, onBar: false, sharp: true, alpha: 1, frame: 0, drag: 0, placed: 0 });
    this.root = win.document.documentElement;
    this.setFront();
    this.lastMove = Date.now();
    this.lastPoint = this.point();
    this.timer = win.setInterval(() => this.watch(), 120);
    this.onKey = (e) => { if (e.key === "Tab") this.showBar(); };
    this.onResize = () => {
      win.clearTimeout(this.resized);
      this.resized = win.setTimeout(() => { if (!this.drag && !this.frame && Date.now() - this.placed > 900) this.moved(); }, 500);
    };
    win.addEventListener("keydown", this.onKey, true);
    win.addEventListener("resize", this.onResize);
    win.addEventListener("unload", () => this.close(), { once: true });
  }

  close() {
    this.win.clearInterval(this.timer);
    this.win.cancelAnimationFrame(this.frame);
    this.win.cancelAnimationFrame(this.fading);
    this.win.clearTimeout(this.late);
  }

  get calm() { return this.win.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  get scale() { return (user32().dpi(this.hwnd) || 96) / 96; }

  point() {
    const p = new POINT();
    user32().cursor(p.address());
    return { x: p.x, y: p.y };
  }
  rect() {
    const r = new RECT();
    user32().getRect(this.hwnd, r.address());
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }
  // Ce que l'on voit de la fenêtre, et l'épaisseur invisible de chaque côté.
  shown() {
    const r = new RECT();
    const full = this.rect();
    if (user32().frame(this.hwnd, 9 /* DWMWA_EXTENDED_FRAME_BOUNDS */, r.address(), RECT.size) !== 0 || r.right <= r.left) return full;
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }
  insets() {
    const full = this.rect(), seen = this.shown();
    return { left: seen.left - full.left, top: seen.top - full.top, right: full.right - seen.right, bottom: full.bottom - seen.bottom };
  }
  get minimized() { return this.win.windowState === this.win.STATE_MINIMIZED; }
  get fullscreen() { return this.win.fullScreen || !!this.win.document.fullscreenElement; }
  setFront() {
    // HWND_TOPMOST ou HWND_NOTOPMOST : `zlevel`, l'ancien réglage, n'a aucun effet sous Windows.
    user32().setPos(this.hwnd, ctypes.voidptr_t(ctypes.Int64(this.front ? -1 : -2)), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
  }
  // Zone utile (sans la barre des tâches) de l'écran le plus proche de ce rectangle.
  work(rect) {
    const u = user32();
    const r = new RECT(rect.left, rect.top, rect.right, rect.bottom);
    const info = new MONITORINFO();
    info.cbSize = MONITORINFO.size;
    u.monitorInfo(u.monitor(r.address(), 2 /* le plus proche */), info.address());
    const { left, top, right, bottom } = info.rcWork;
    return { left, top, right, bottom };
  }

  // ── Transparence et clics
  target() {
    if (this.peeked || this.fullscreen) return 1;
    return this.quiet && this.sharp && !this.through ? 1 : this.opacity;
  }

  // Les clics traversent la page, jamais sa barre : on peut toujours reprendre la fenêtre.
  get passing() { return this.through && !this.onBar && !this.held && !this.drag; }

  apply(alpha) {
    const u = user32();
    this.alpha = alpha;
    const style = Number(u.getLong(this.hwnd, GWL_EXSTYLE).toString());
    const extra = (alpha < 1 || this.through ? WS_EX_LAYERED : 0) | (this.passing ? WS_EX_TRANSPARENT : 0);
    const next = (style & ~(WS_EX_LAYERED | WS_EX_TRANSPARENT)) | extra;
    // Un calque sans attributs n'est pas dessiné : si Windows le refuse, la fenêtre redevient normale.
    if (next !== style) u.setLong(this.hwnd, GWL_EXSTYLE, next);
    if (extra & WS_EX_LAYERED) {
      if (u.setLayered(this.hwnd, 0, Math.round(alpha * 255), 2 /* LWA_ALPHA */)) return;
      this.through = false;
      u.setLong(this.hwnd, GWL_EXSTYLE, style & ~(WS_EX_LAYERED | WS_EX_TRANSPARENT));
    } else if (!(style & WS_EX_LAYERED)) return;
    // Sans calque, Windows ne repeint pas tout seul : une page immobile resterait noire.
    u.redraw(this.hwnd, null, null, 0x1 | 0x4 | 0x80 | 0x400);
  }

  fade(ms = 0) {
    const { win } = this;
    const to = this.target();
    win.cancelAnimationFrame(this.fading);
    if (!ms || this.calm || Math.abs(to - this.alpha) < 0.01) return this.apply(to);
    const from = this.alpha;
    const start = win.performance.now();
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - start) / ms));
      this.apply(k < 1 ? from + (to - from) * (1 - (1 - k) ** 3) : to);
      if (k < 1) this.fading = win.requestAnimationFrame(step);
    };
    this.fading = win.requestAnimationFrame(step);
  }

  set({ opacity, quiet, through, peek, front }) {
    if (opacity !== undefined) this.opacity = clamp(opacity, 0.2, 1);
    if (front !== undefined && front !== this.front) { this.front = front; this.setFront(); }
    if (quiet !== undefined) this.quiet = quiet;
    if (peek !== undefined) this.peeked = peek;
    if (through !== undefined) {
      this.through = through;
      this.root.toggleAttribute("pouley-traverse", through);
      this.showBar();
    }
    this.fade();
  }

  // Huit fois par seconde : la souris est-elle sur la fenêtre, a-t-elle bougé ? Une fenêtre qui
  // laisse passer les clics ne reçoit aucun événement, et un titre natif n'en donne pas non plus.
  watch() {
    if (this.minimized) return;
    const p = this.point();
    const r = this.shown();
    const inside = p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom;
    const active = Services.focus.activeWindow === this.win;
    const now = Date.now();
    if (inside || active) this.lastNear = now;
    if (inside && (p.x !== this.lastPoint.x || p.y !== this.lastPoint.y)) this.showBar();
    this.lastPoint = p;
    const sharp = inside || active || now - this.lastNear < 600;
    if (sharp !== this.sharp) {
      this.sharp = sharp;
      if (this.quiet) this.fade(sharp ? 120 : 250);
    }
    const onBar = inside && p.y < r.top + 38 * this.scale;
    if (onBar !== this.onBar) {
      this.onBar = onBar;
      if (this.through) this.apply(this.alpha);
    }
    const held = this.through || this.held || this.drag || (active && !!this.win.document.activeElement?.closest("#pouley-barre"));
    if (!held && now - this.lastMove > 2000) this.root.setAttribute("pouley-discret", "true");
  }

  showBar() {
    this.lastMove = Date.now();
    this.root.removeAttribute("pouley-discret");
  }

  // ── Place et taille
  move(x, y) {
    user32().setPos(this.hwnd, null, Math.round(x), Math.round(y), 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
  }
  // Une fenêtre de cette taille visible, sans bouger son coin en haut à gauche.
  resize(width, height) {
    const i = this.insets();
    this.placed = Date.now();
    user32().setPos(this.hwnd, null, 0, 0, Math.round(width + i.left + i.right), Math.round(height + i.top + i.bottom), SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
  }
  place(rect) {
    this.placed = Date.now();
    const work = this.work(rect);
    const min = 200 * this.scale;
    const w = clamp(rect.right - rect.left, min, work.right - work.left);
    const h = clamp(rect.bottom - rect.top, min * 0.6, work.bottom - work.top);
    const x = clamp(rect.left, work.left, work.right - w);
    const y = clamp(rect.top, work.top, work.bottom - h);
    // Deux fois : Windows change l'échelle de la fenêtre quand elle arrive sur l'autre écran.
    for (let i = 0; i < 2; i++) user32().setPos(this.hwnd, null, Math.round(x), Math.round(y), Math.round(w), Math.round(h), SWP_NOZORDER | SWP_NOACTIVATE);
  }
  startDrag() {
    const { win } = this;
    if (this.fullscreen) return;
    win.cancelAnimationFrame(this.frame);
    win.clearTimeout(this.late);
    this.frame = 0;
    const start = this.rect();
    const from = this.point();
    const down = () => (user32().key(1) | user32().key(2)) & 0x8000;
    const trail = [];
    const step = (now) => {
      const p = this.point();
      trail.push({ ...p, now });
      while (trail.length > 2 && now - trail[0].now > 80) trail.shift();
      this.move(start.left + p.x - from.x, start.top + p.y - from.y);
      if (down()) { this.drag = win.requestAnimationFrame(step); return; }
      this.drag = 0;
      const first = trail[0];
      const dt = Math.max(1, now - first.now);
      if (this.through) this.apply(this.alpha);
      if (p.x !== from.x || p.y !== from.y) this.dropped({ x: (p.x - first.x) / dt, y: (p.y - first.y) / dt });
    };
    this.drag = win.requestAnimationFrame(step);
  }

  // Lâchée sans disposition : vers un coin, contre une voisine, ou là où elle est.
  settle(speed, others = []) {
    const p = this.point();
    const work = this.work({ left: p.x, top: p.y, right: p.x + 1, bottom: p.y + 1 });
    this.glide(landing(this.shown(), speed, work, this.scale, others), speed);
  }

  // Ressort sans rebond jusqu'à cette place (coin visible de la fenêtre), interruptible.
  glide(goal, speed = { x: 0, y: 0 }, instant = false) {
    const { win } = this;
    const i = this.insets();
    const to = { x: goal.x - i.left, y: goal.y - i.top };
    win.cancelAnimationFrame(this.frame);
    win.clearTimeout(this.late);
    const end = () => {
      win.cancelAnimationFrame(this.frame);
      win.clearTimeout(this.late);
      this.frame = 0;
      this.placed = Date.now();
      this.move(to.x, to.y);
      this.moved();
    };
    const r = this.rect();
    if (instant || this.calm || this.minimized) return end();
    let x = { pos: r.left, speed: speed.x }, y = { pos: r.top, speed: speed.y }, last = win.performance.now();
    const step = (now) => {
      const dt = Math.min(32, Math.max(1, now - last));
      last = now;
      x = springStep(x, to.x, dt);
      y = springStep(y, to.y, dt);
      if (Math.abs(x.pos - to.x) < 0.5 && Math.abs(y.pos - to.y) < 0.5) return end();
      this.move(x.pos, y.pos);
      this.frame = win.requestAnimationFrame(step);
    };
    this.frame = win.requestAnimationFrame(step);
    // Cachée par une autre, une fenêtre reçoit très peu d'images : elle arrive quand même.
    this.late = win.setTimeout(end, 900);
  }
}
