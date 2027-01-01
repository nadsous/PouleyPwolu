// Les superpositions : pages sorties du navigateur, vidéos détachées (image dans l'image) et
// petites fenêtres ouvertes par les sites (documentPictureInPicture). Même barre, mêmes
// réglages, même rangement pour les trois. La fenêtre vue de Windows : flottante.sys.mjs ;
// les calculs de place : rangement.sys.mjs.
import { Flottante } from "resource://builtin-addons/pouleypwolu/experiments/flottante.sys.mjs";
import { LAYOUTS, align, anchor, fit, freeSpot, nearest, overlaps, readingOrder, slots } from "resource://builtin-addons/pouleypwolu/experiments/rangement.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PictureInPicture: "moz-src:///toolkit/components/pictureinpicture/PictureInPicture.sys.mjs",
});

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const CSS = "resource://builtin-addons/pouleypwolu/experiments/superposition.css";
const PREF = "pouleypwolu.superposition";
export const MAX = 8;

// Dans l'ordre des dispositions. Une fiche : { win, kind, f, root, title(), dock(), shut()… }.
const list = [];
let layout = "libre";

const hwndOf = (win) => win.docShell.treeOwner.QueryInterface(Ci.nsIBaseWindow).nativeHandle;
export const find = (win) => list.find((s) => s.win === win);
export const all = () => [...list];
export const currentLayout = () => layout;

// Réglages communs : barre fixe ou non, transparence des vidéos et des fenêtres de sites. La
// place et la transparence d'une page sont retenues par site, dans l'extension.
function prefs() {
  try { return JSON.parse(Services.prefs.getStringPref(PREF, "{}")) || {}; } catch { return {}; }
}
function keep(patch) {
  Services.prefs.setStringPref(PREF, JSON.stringify({ ...prefs(), ...patch }));
}

// ── Ouvrir, fermer ───────────────────────────────────────────────────────────
// kind : « page », « video » ou « site ». hooks (page) : send(nom), prévient l'extension.
export function add(win, kind, { send, state = {}, rect } = {}) {
  const known = find(win);
  if (known) return known;
  const s = { win, kind, send, simple: false, root: win.document.documentElement };
  s.f = new Flottante(win, hwndOf(win), {
    moved: () => changed(s),
    dropped: (speed) => drop(s, speed),
  });
  s.title = () => titleOf(s);
  list.push(s);
  win.addEventListener("unload", () => remove(s), { once: true });
  // Réduite, agrandie ou en plein écran : la disposition se fait sans elle, puis la reprend.
  win.addEventListener("sizemodechange", () => {
    win.clearTimeout(s.mode);
    s.mode = win.setTimeout(() => { if (layout !== "libre") arrange(layout); s.f.fade(); }, 80);
  });
  try {
    win.windowUtils.loadSheetUsingURIString(CSS, win.windowUtils.AUTHOR_SHEET);
  } catch (err) {
    dump(`[PouleyPwolu] superposition : ${err}\n`);
  }
  s.root.setAttribute("pouley-super", kind);
  // Firefox garde la barre de titre de Windows à ces fenêtres, sans onglets visibles : la nôtre
  // la remplace.
  if (kind === "site") {
    win.CustomTitlebar._update = () => s.root.toggleAttribute("customtitlebar", !win.fullScreen);
    win.CustomTitlebar._update();
  }
  s.root.toggleAttribute("pouley-fixe", prefs().fixe !== false);
  buildBar(s);
  const saved = kind === "page" ? state : { ...prefs()[kind], ...state };
  s.f.set({ opacity: saved.opacity ?? 1, quiet: !!saved.quiet, front: saved.front !== false });
  // La largeur minimale de Firefox ne s'applique plus : la fenêtre prend sa vraie taille.
  s.root.getBoundingClientRect();
  if (rect) s.f.place(rect);
  else if (kind === "page") s.f.resize(480 * s.f.scale, 320 * s.f.scale);
  else if (kind === "site") {
    // Ouverte trop large, avec la barre de Firefox : ramenée à une taille de petite fenêtre.
    const now = sizeOf(s.f.shown());
    s.f.resize(Math.min(now.width, 440 * s.f.scale), Math.min(now.height, 320 * s.f.scale));
  }
  if (layout !== "libre") arrange(layout);
  else beside(s, !!rect);
  render(s);
  return s;
}

function remove(s) {
  const i = list.indexOf(s);
  if (i < 0) return;
  list.splice(i, 1);
  // Plus personne : la prochaine superposition repart libre.
  if (!list.length) layout = "libre";
  else if (layout !== "libre") arrange(layout);
  renderAll();
}

function changed(s) {
  if (s.kind === "page") s.send?.("float-moved");
  else keep({ [s.kind]: { opacity: s.f.opacity, quiet: s.f.quiet, front: s.f.front } });
  render(s);
}

const isShown = (s) => !s.win.closed && !s.f.minimized && !s.f.fullscreen;
const sizeOf = (r) => ({ width: r.right - r.left, height: r.bottom - r.top });
const others = (s) => list.filter((o) => o !== s && isShown(o)).map((o) => o.f.shown());

// Une nouvelle venue ne se pose pas sur une autre. Seule, elle va en bas à droite, ou à sa
// place retenue.
function beside(s, known) {
  const now = s.f.shown();
  const work = s.f.work(now);
  const around = others(s);
  if (known && !overlaps(now, around)) return;
  if (s.kind !== "page" && !overlaps(now, around)) return;
  const size = sizeOf(now);
  const wish = known ? { x: now.left, y: now.top } : anchor(8, size, work, s.f.scale);
  s.f.glide(freeSpot(size, wish, around, work, s.f.scale), undefined, true);
}

// ── Rangement ────────────────────────────────────────────────────────────────
const ratioOf = (s) => {
  if (s.kind !== "video") return 0;
  const { width, height } = sizeOf(s.f.shown());
  return s.ratio || (s.ratio = height ? width / height : 0);
};

// Une disposition se maintient : elle accueille les nouvelles fenêtres et se resserre quand une
// fenêtre part. `near` : la fenêtre d'où vient la demande, c'est son écran qui sert.
export function arrange(name, near) {
  if (!LAYOUTS.includes(name)) return;
  const fresh = name !== layout;
  layout = name;
  if (name !== "libre") {
    const shown = list.filter(isShown);
    if (!shown.length) return;
    // Nouvelle disposition : les fenêtres gardent leur ordre à l'écran et ne se croisent pas.
    if (fresh) {
      const order = readingOrder(shown.map((s) => s.f.shown())).map((i) => shown[i]);
      list.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    }
    const row = list.filter(isShown);
    const lead = near && isShown(near) ? near : row[0];
    const work = lead.f.work(lead.f.shown());
    const places = slots(name, row.length, work, lead.f.scale);
    row.forEach((s, i) => {
      const place = places[i];
      const size = fit(place, ratioOf(s));
      s.f.resize(size.width, size.height);
      // Une vidéo ou un site peut refuser une taille trop petite : on range la vraie.
      s.f.glide(align(place, sizeOf(s.f.shown())));
    });
  }
  renderAll();
}

function drop(s, speed) {
  if (layout === "libre" || !isShown(s)) return s.f.settle(speed, others(s));
  // Dans une disposition, glisser change l'ordre : la fenêtre prend la place visée.
  const row = list.filter(isShown);
  const r = s.f.shown();
  const work = s.f.work(r);
  const places = slots(layout, row.length, work, s.f.scale);
  const goal = nearest(places, { x: (r.left + r.right) / 2 + speed.x * 200, y: (r.top + r.bottom) / 2 + speed.y * 200 });
  const target = row[goal];
  list.splice(list.indexOf(s), 1);
  const at = row.indexOf(s) < goal ? list.indexOf(target) + 1 : list.indexOf(target);
  list.splice(target === s ? row.indexOf(s) : at, 0, s);
  arrange(layout, s);
}

// Choisir soi-même une taille ou une place sort de la disposition.
export function size(s, name) {
  layout = "libre";
  const { f } = s;
  const now = f.shown();
  const work = f.work(now);
  const k = f.scale;
  const ratio = ratioOf(s);
  const half = name === "moitie";
  let [width, height] = half ? [(work.right - work.left) / 2, work.bottom - work.top]
    : { petite: [320 * k, 210 * k], moyenne: [480 * k, 320 * k], grande: [760 * k, 500 * k] }[name];
  if (ratio) ({ width, height } = fit({ left: 0, top: 0, right: width, bottom: height }, ratio));
  // Depuis le coin le plus proche : une fenêtre rangée reste rangée.
  const right = now.left + now.right > work.left + work.right;
  const low = now.top + now.bottom > work.top + work.bottom;
  f.resize(width, height);
  const real = sizeOf(f.shown());
  if (half && !ratio) f.glide({ x: right ? work.right - real.width : work.left, y: work.top }, undefined, true);
  else f.glide(anchor((low ? 6 : 0) + (right ? 2 : 0), real, work, k), undefined, true);
  renderAll();
}

export function put(s, index) {
  layout = "libre";
  const r = s.f.shown();
  s.f.glide(anchor(index, sizeOf(r), s.f.work(r), s.f.scale));
  renderAll();
}

export function everywhere(patch) {
  for (const s of list) { s.f.set(patch); changed(s); }
}
export function minimizeAll() {
  for (const s of list) { s.panel?.hidePopup(); s.win.minimize(); }
}
export function restoreAll() {
  for (const s of list) if (s.f.minimized) s.win.restore();
  if (layout !== "libre") arrange(layout);
}
export function dockAll() {
  for (const s of [...list]) dock(s);
}

// ── Gestes d'une fenêtre ─────────────────────────────────────────────────────
export function dock(s) {
  if (s.kind === "page") s.send("float-dock");
  else if (s.kind === "video") s.win.document.getElementById("unpip").click();
  else s.win.document.getElementById("cmd_returnToOpener").doCommand();
}
export function shut(s) {
  if (s.kind === "page") s.send("float-close");
  else if (s.kind === "video") s.win.document.getElementById("close").click();
  else s.win.close();
}
function titleOf(s) {
  if (s.kind === "page") return s.win.gBrowser.selectedTab.label || "Superposition";
  const from = s.kind === "video" ? lazy.PictureInPicture.weakWinToBrowser.get(s.win)
    : s.win.gBrowser.selectedBrowser.browsingContext?.opener?.top.embedderElement;
  if (s.kind === "video") return from?.contentTitle || "Vidéo";
  // Fenêtre d'un site : son adresse, pour savoir qui l'a ouverte.
  try { return from.currentURI.host || from.contentTitle; } catch { return from?.contentTitle || "Fenêtre du site"; }
}

// ── Dessin ───────────────────────────────────────────────────────────────────
const ICONS = {
  reglages: ["M4 7h9M17 7h3M4 17h3M11 17h9", "M15 4.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4zM9 14.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4z"],
  ramener: ["M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4", "M20 4l-8 8M12 6.5V12h5.5"],
  fermer: ["M6.5 6.5l11 11M17.5 6.5l-11 11"],
  precedent: ["M14.5 5.5L8 12l6.5 6.5"],
};
function icon(doc, paths) {
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const p = doc.createElementNS(SVG, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}
// Petit écran dessiné, avec une fenêtre par rectangle : [x, y, largeur, hauteur] sur 24 × 16.
function sketch(doc, rects) {
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 16");
  svg.setAttribute("aria-hidden", "true");
  for (const [x, y, width, height] of rects) {
    const r = doc.createElementNS(SVG, "rect");
    for (const [k, v] of Object.entries({ x, y, width, height, rx: 1.2 })) r.setAttribute(k, v);
    svg.append(r);
  }
  return svg;
}
function make(doc, tag, cls, text) {
  const e = doc.createElementNS(HTML, tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function button(doc, cls, label, run) {
  const b = make(doc, "button", cls);
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.addEventListener("click", run);
  return b;
}
function slider(doc, s) {
  const input = make(doc, "input", "ps-op");
  Object.assign(input, { type: "range", min: 20, max: 100, step: 5, title: "Transparence · double-clic : 100 %" });
  input.setAttribute("aria-label", "Transparence de la fenêtre");
  input.addEventListener("input", () => { s.f.set({ opacity: input.value / 100 }); render(s); });
  input.addEventListener("change", () => changed(s));
  input.addEventListener("dblclick", () => { s.f.set({ opacity: 1 }); changed(s); });
  return input;
}

// ── La barre ─────────────────────────────────────────────────────────────────
function buildBar(s) {
  const { win, kind } = s;
  const doc = win.document;
  const bar = make(doc, "div");
  bar.id = "pouley-barre";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Superposition");
  const fav = make(doc, "img", "ps-fav");
  fav.alt = "";
  fav.addEventListener("error", () => { fav.hidden = true; });
  const title = make(doc, "span", "ps-title");
  const back = button(doc, "ps-btn ps-back", "Page précédente", () => win.gBrowser.goBack());
  back.append(icon(doc, ICONS.precedent));
  const more = button(doc, "ps-btn ps-more", "Réglages et rangement", (e) => togglePanel(s, more, !e.detail));
  more.setAttribute("aria-haspopup", "dialog");
  more.setAttribute("aria-expanded", "false");
  more.append(icon(doc, ICONS.reglages));
  const home = button(doc, "ps-btn", { page: "Ramener dans le navigateur (Ctrl+Maj+P)", video: "Revenir à l’onglet de la vidéo", site: "Revenir à l’onglet du site" }[kind], () => dock(s));
  home.append(icon(doc, ICONS.ramener));
  const close = button(doc, "ps-btn ps-close", { page: "Fermer l’onglet", video: "Fermer la vidéo", site: "Fermer la fenêtre" }[kind], () => shut(s));
  close.append(icon(doc, ICONS.fermer));
  s.ui = { bar, fav, title, back, more, op: slider(doc, s) };
  bar.append(...(kind === "page" ? [back] : []), fav, title, s.ui.op, more, home, close);

  // Le vide et le titre déplacent la fenêtre.
  bar.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || e.target.closest("button, input")) return;
    e.preventDefault();
    s.f.startDrag();
  });
  // Le lecteur de Firefox écoute toute sa fenêtre : Espace y met la vidéo en pause, les flèches
  // la font avancer. Dans la barre, ces touches servent aux boutons.
  bar.addEventListener("keydown", (e) => { if (!["Escape", "Tab"].includes(e.key)) e.stopPropagation(); });
  bar.addEventListener("dblclick", (e) => e.stopPropagation());

  // Fenêtre très transparente : la barre serait aussi pâle que la page. Sur ses boutons, la
  // fenêtre redevient nette ; sur le curseur, non, pour voir le résultat.
  let timer = 0;
  const peek = (on, delay = 0) => {
    win.clearTimeout(timer);
    timer = win.setTimeout(() => { if (s.f.peeked !== on) s.f.set({ peek: on }); }, delay);
  };
  bar.addEventListener("mouseover", (e) => {
    const on = !!e.target.closest("button") && !s.f.held;
    peek(on, on || e.target === s.ui.op ? 0 : 250);
  });
  bar.addEventListener("mouseleave", () => peek(false, 250));

  if (kind === "video") {
    doc.getElementById("controls").append(bar);
    const controls = doc.getElementById("controls");
    controls.addEventListener("mousedown", (e) => {
      if (e.button === 0 && e.target === controls) s.f.startDrag();
    });
  } else {
    doc.getElementById("browser").before(bar);
    const tabs = win.gBrowser.tabContainer;
    tabs.addEventListener("TabAttrModified", () => render(s));
    win.gBrowser.addProgressListener({
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
      onLocationChange: (progress, _request, _uri, flags) => {
        if (progress.isTopLevel && !(flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT)) s.simple = false;
        render(s);
      },
    });
  }
}

// ── Le panneau ───────────────────────────────────────────────────────────────
// Un vrai panneau de Windows : il dépasse de la fenêtre, même toute petite, et reste opaque.
const PLACES = ["en haut à gauche", "en haut", "en haut à droite", "à gauche", "au centre", "à droite", "en bas à gauche", "en bas", "en bas à droite"];
const SKETCHES = {
  libre: ["Libre", [[3, 3, 9, 6], [11, 8, 9, 5]]],
  rangee: ["Rangée, de gauche à droite", [[2, 8, 6, 6], [9, 8, 6, 6], [16, 8, 6, 6]]],
  gauche: ["Colonne à gauche", [[2, 2, 7, 5.5], [2, 8.5, 7, 5.5]]],
  droite: ["Colonne à droite", [[15, 2, 7, 5.5], [15, 8.5, 7, 5.5]]],
  cotes: ["Deux côtés, milieu libre", [[2, 2, 5.5, 5.5], [2, 8.5, 5.5, 5.5], [16.5, 2, 5.5, 5.5], [16.5, 8.5, 5.5, 5.5]]],
  grille: ["Grille, tout l’écran", [[2, 2, 9.5, 5.5], [12.5, 2, 9.5, 5.5], [2, 8.5, 9.5, 5.5], [12.5, 8.5, 9.5, 5.5]]],
};

function buildPanel(s) {
  const { win, kind, f } = s;
  const doc = win.document;
  const panel = doc.createXULElement("panel");
  panel.id = "pouley-reglages";
  panel.setAttribute("noautofocus", "true");
  panel.setAttribute("consumeoutsideclicks", "false");
  // Trop peu de place : il glisse par-dessus la fenêtre au lieu d'être coupé.
  panel.setAttribute("flip", "slide");
  const box = make(doc, "div", "ps-panel");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Réglages de la superposition");
  const section = (name, ...items) => {
    const e = make(doc, "section", "ps-sec");
    if (name) e.append(make(doc, "h2", "", name));
    e.append(...items);
    return e;
  };

  const value = make(doc, "output", "ps-value");
  const op = slider(doc, s);
  const same = button(doc, "ps-link", "Même transparence pour toutes les superpositions", () => everywhere({ opacity: f.opacity }));
  same.textContent = "Partout";
  const head = make(doc, "div", "ps-head");
  head.append(make(doc, "h2", "", "Transparence"), same, value);
  const first = section("", head, op);

  const sizes = make(doc, "div", "ps-seg");
  for (const [name, label] of [["petite", "Petite"], ["moyenne", "Moyenne"], ["grande", "Grande"], ["moitie", "Moitié"]]) {
    const b = button(doc, "", label === "Moitié" ? "Moitié de l’écran" : `Taille : ${label.toLowerCase()}`, () => size(s, name));
    b.textContent = label;
    sizes.append(b);
  }

  const places = make(doc, "div", "ps-places");
  PLACES.forEach((name, i) => places.append(button(doc, "", `Poser ${name}`, () => put(s, i))));
  const layouts = make(doc, "div", "ps-layouts");
  for (const name of LAYOUTS) {
    const [label, rects] = SKETCHES[name];
    const b = button(doc, "", label, () => arrange(name, s));
    b.dataset.layout = name;
    b.append(sketch(doc, rects));
    layouts.append(b);
  }
  const pair = make(doc, "div", "ps-pair");
  pair.append(section("Place", places), section("Disposition", layouts));

  const switches = make(doc, "div", "ps-list");
  const toggles = [];
  const toggle = (label, help, get, set) => {
    const b = button(doc, "ps-row", help, () => { set(!get()); changed(s); });
    b.setAttribute("role", "switch");
    b.removeAttribute("aria-label");
    b.append(make(doc, "span", "", label), make(doc, "i"));
    toggles.push(() => b.setAttribute("aria-checked", String(!!get())));
    switches.append(b);
  };
  toggle("Toujours devant", "Reste au-dessus des autres fenêtres", () => f.front, (front) => f.set({ front }));
  toggle("Se faire oublier", "Transparente au repos, nette au survol", () => f.quiet,
    // Sans effet sur une fenêtre opaque.
    (quiet) => f.set({ quiet, ...(quiet && f.opacity > 0.9 ? { opacity: 0.4 } : {}) }));
  toggle("Clics au travers", "La souris agit sur la fenêtre de derrière. La barre, elle, reste cliquable.", () => f.through, (through) => f.set({ through }));
  if (kind !== "video") {
    toggle("Barre fixe", "La barre reste toujours visible. Sinon, elle s’efface et revient avec la souris.", () => s.root.hasAttribute("pouley-fixe"), (fixe) => {
      keep({ fixe });
      for (const o of list) { o.root.toggleAttribute("pouley-fixe", fixe); o.f.showBar(); }
    });
    toggle("Son coupé", "Couper le son de cette fenêtre", () => win.gBrowser.selectedTab.hasAttribute("muted"), () => win.gBrowser.selectedTab.toggleMuteAudio());
  }
  if (kind === "page") toggle("Vue simplifiée", "Seulement l’article ou la vidéo", () => s.simple, () => s.send("float-simple"));

  const parts = [first, section("Taille", sizes), pair, switches];
  let zoom = null;
  if (kind !== "video") {
    zoom = button(doc, "", "Revenir à 100 %", () => { win.FullZoom.reset(); win.setTimeout(() => render(s), 60); });
    const line = make(doc, "div", "ps-zoom");
    const step = (text, label, run) => {
      const b = button(doc, "", label, () => { run(); win.setTimeout(() => render(s), 60); });
      b.textContent = text;
      return b;
    };
    line.append(make(doc, "span", "", "Zoom"), step("−", "Réduire le texte", () => win.FullZoom.reduce()), zoom, step("+", "Agrandir le texte", () => win.FullZoom.enlarge()));
    parts.push(line);
  }
  const foot = make(doc, "div", "ps-foot");
  const act = (label, title, run) => {
    const b = button(doc, "ps-act", title, () => { panel.hidePopup(); run(); });
    b.textContent = label;
    foot.append(b);
  };
  act("Tout réduire", "Réduire toutes les superpositions dans la barre des tâches", minimizeAll);
  act("Tout ramener", "Ramener toutes les superpositions dans le navigateur", dockAll);
  parts.push(foot);
  box.append(...parts);
  panel.append(box);
  (doc.getElementById("mainPopupSet") || doc.body).append(panel);

  const mine = (e) => e.target === panel;
  panel.addEventListener("popupshown", (e) => { if (mine(e)) box.setAttribute("open", "true"); });
  panel.addEventListener("popuphidden", (e) => {
    if (!mine(e)) return;
    box.removeAttribute("open");
    s.ui.more.setAttribute("aria-expanded", "false");
    f.held = false;
    f.showBar();
    if (f.through) f.apply(f.alpha);
    doc.getElementById("controls")?.removeAttribute("donthide");
  });
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { panel.hidePopup(); s.ui.more.focus(); e.preventDefault(); }
    e.stopPropagation();
  });
  s.panel = panel;
  s.parts = { box, value, op, same, layouts, toggles, zoom, foot };
}

export function togglePanel(s, from = s.ui.more, keyboard = false) {
  if (!s.panel) buildPanel(s);
  const { panel, f } = s;
  if (panel.state === "open" || panel.state === "showing") return panel.hidePopup();
  s.parts.box.toggleAttribute("instant", keyboard);
  f.held = true;
  f.set({ peek: false });
  s.ui.more.setAttribute("aria-expanded", "true");
  // Le lecteur vidéo cache ses commandes quand la souris s'en va : pas tant que le panneau est là.
  s.win.document.getElementById("controls")?.setAttribute("donthide", "true");
  render(s);
  panel.openPopup(from, "after_end", 0, 6, false, false);
  if (keyboard) panel.addEventListener("popupshown", () => s.parts.op.focus(), { once: true });
}

// ── État affiché ─────────────────────────────────────────────────────────────
function renderAll() { for (const s of list) render(s); }
export function render(s) {
  if (s.win.closed || !s.ui) return;
  const { ui, f, win } = s;
  const percent = Math.round(f.opacity * 100);
  const text = titleOf(s);
  if (ui.title.textContent !== text) ui.title.textContent = ui.title.title = text;
  for (const input of [ui.op, s.parts?.op]) {
    if (!input) continue;
    input.value = percent;
    input.style.setProperty("--v", `${((percent - 20) / 80) * 100}%`);
    input.setAttribute("aria-valuetext", `${percent} %`);
  }
  if (s.kind === "page") {
    const src = win.gBrowser.getIcon(win.gBrowser.selectedTab) || "";
    if (ui.fav.getAttribute("src") !== src) { ui.fav.hidden = !src; ui.fav.setAttribute("src", src); }
    // Le bouton utilisé disparaît : le clavier passe au suivant, pas au vide.
    const held = win.document.activeElement === ui.back;
    ui.back.hidden = !win.gBrowser.canGoBack;
    if (held && ui.back.hidden) ui.more.focus();
  } else ui.fav.hidden = true;
  const p = s.parts;
  if (!p) return;
  p.value.textContent = `${percent} %`;
  p.same.hidden = p.foot.hidden = list.length < 2;
  for (const b of p.layouts.children) b.setAttribute("aria-pressed", String(b.dataset.layout === layout));
  for (const update of p.toggles) update();
  if (p.zoom) p.zoom.textContent = `${Math.round(win.ZoomManager.zoom * 100)} %`;
}

// ── Vidéos détachées ─────────────────────────────────────────────────────────
// Firefox ouvre lui-même sa fenêtre : on la reconnaît à son adresse.
const PLAYER = "chrome://global/content/pictureinpicture/player.xhtml";
const watcher = {
  observe(win, topic) {
    if (topic !== "domwindowopened") return;
    win.addEventListener("load", () => {
      if (win.location.href !== PLAYER) return;
      // Le lecteur se prépare juste après « load » ; sa taille, avec la première image.
      win.setTimeout(() => { if (!win.closed) add(win, "video"); }, 120);
    }, { once: true });
  },
};
let watching = false;
export function watchVideos() {
  if (watching) return;
  watching = true;
  Services.ww.registerNotification(watcher);
}
