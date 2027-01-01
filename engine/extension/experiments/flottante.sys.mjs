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
  });
}

export class Flottante {
  constructor(win, nativeHandle, moved) {
    this.win = win;
    this.hwnd = ctypes.voidptr_t(ctypes.UInt64(nativeHandle));
    this.moved = moved;
    Object.assign(this, { opacity: 1, quiet: false, through: false, peeked: false, sharp: true, alpha: 1, frame: 0, drag: 0 });
    this.root = win.document.documentElement;
    // HWND_TOPMOST : `zlevel`, l'ancien réglage, n'a aucun effet sous Windows.
    user32().setPos(this.hwnd, ctypes.voidptr_t(ctypes.Int64(-1)), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    this.lastMove = Date.now();
    this.lastPoint = this.point();
    this.timer = win.setInterval(() => this.watch(), 120);
    this.onKey = (e) => { if (e.key === "Tab") this.showBar(); };
    this.onResize = () => {
      win.clearTimeout(this.resized);
      this.resized = win.setTimeout(() => { if (!this.drag && !this.frame) this.moved(); }, 500);
    };
    win.addEventListener("keydown", this.onKey, true);
    win.addEventListener("resize", this.onResize);
    win.addEventListener("unload", () => this.close(), { once: true });
  }

  close() {
    this.win.clearInterval(this.timer);
    this.win.cancelAnimationFrame(this.frame);
    this.win.cancelAnimationFrame(this.fading);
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
    if (this.peeked) return 1;
    return this.quiet && this.sharp && !this.through ? 1 : this.opacity;
  }

  apply(alpha) {
    const u = user32();
    this.alpha = alpha;
    const style = Number(u.getLong(this.hwnd, GWL_EXSTYLE).toString());
    const extra = (alpha < 1 || this.through ? WS_EX_LAYERED : 0) | (this.through ? WS_EX_TRANSPARENT : 0);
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

  set({ opacity, quiet, through, peek }) {
    if (opacity !== undefined) this.opacity = clamp(opacity, 0.25, 1);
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
    if (this.win.windowState === this.win.STATE_MINIMIZED) return;
    const p = this.point();
    const r = this.rect();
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
    const bar = this.win.document.getElementById("pouley-topbar");
    const held = this.through || this.drag || (active && this.win.document.activeElement === bar);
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
  place(rect) {
    const work = this.work(rect);
    const min = 200 * this.scale;
    const w = clamp(rect.right - rect.left, min, work.right - work.left);
    const h = clamp(rect.bottom - rect.top, min * 0.6, work.bottom - work.top);
    const x = clamp(rect.left, work.left, work.right - w);
    const y = clamp(rect.top, work.top, work.bottom - h);
    // Deux fois : Windows change l'échelle de la fenêtre quand elle arrive sur l'autre écran.
    for (let i = 0; i < 2; i++) user32().setPos(this.hwnd, null, Math.round(x), Math.round(y), Math.round(w), Math.round(h), SWP_NOZORDER | SWP_NOACTIVATE);
  }
  size(name) {
    const r = this.rect();
    const work = this.work(r);
    const s = this.scale;
    const right = (r.left + r.right) / 2 > (work.left + work.right) / 2;
    const bottom = (r.top + r.bottom) / 2 > (work.top + work.bottom) / 2;
    let w, h;
    if (name === "moitie") [w, h] = [(work.right - work.left) / 2, work.bottom - work.top];
    else [w, h] = name === "petite" ? [360 * s, 240 * s] : [560 * s, 370 * s];
    // La taille change depuis le coin le plus proche : une fenêtre rangée reste rangée.
    const gap = name === "moitie" ? 0 : 16 * s;
    const left = right ? work.right - w - gap : work.left + gap;
    const top = name === "moitie" ? work.top : bottom ? work.bottom - h - gap : work.top + gap;
    this.win.cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.place({ left, top, right: left + w, bottom: top + h });
  }

  startDrag() {
    const { win } = this;
    win.cancelAnimationFrame(this.frame);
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
      if (p.x !== from.x || p.y !== from.y) this.settle({ x: (p.x - first.x) / dt, y: (p.y - first.y) / dt });
    };
    this.drag = win.requestAnimationFrame(step);
  }

  settle(speed) {
    const { win } = this;
    const r = this.rect();
    const p = this.point();
    const goal = landing(r, speed, this.work({ left: p.x, top: p.y, right: p.x + 1, bottom: p.y + 1 }), this.scale);
    const end = () => { this.frame = 0; this.move(goal.x, goal.y); this.moved(); };
    if (this.calm) return end();
    let x = { pos: r.left, speed: speed.x }, y = { pos: r.top, speed: speed.y }, last = win.performance.now();
    const step = (now) => {
      const dt = Math.min(32, Math.max(1, now - last));
      last = now;
      x = springStep(x, goal.x, dt);
      y = springStep(y, goal.y, dt);
      if (Math.abs(x.pos - goal.x) < 0.5 && Math.abs(y.pos - goal.y) < 0.5) return end();
      this.move(x.pos, y.pos);
      this.frame = win.requestAnimationFrame(step);
    };
    this.frame = win.requestAnimationFrame(step);
  }
}
