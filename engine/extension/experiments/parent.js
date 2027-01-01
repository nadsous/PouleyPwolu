/* PouleyPwolu : API privée chrome.pouleyPrivate de l'extension intégrée (moteur Gecko).
 *
 * Ce script tourne dans le processus principal du navigateur, avec les droits du
 * navigateur : seule une extension intégrée (privilégiée) peut le déclarer.
 * Il remplace les patches C++ de l'édition Chromium (barre latérale, barre du haut,
 * fenêtre, navigateur par défaut…) par du JavaScript sur l'interface de Firefox.
 */
"use strict";

/* global ExtensionAPI, ExtensionCommon, Services, ChromeUtils, Cc, Ci */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  DevToolsShim: "chrome://devtools-startup/content/DevToolsShim.sys.mjs",
  ExtensionParent: "resource://gre/modules/ExtensionParent.sys.mjs",
  ExtensionPermissions: "resource://gre/modules/ExtensionPermissions.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

// Feuille de l'interface PouleyPwolu : engine/chrome/pouleypwolu.css, liée dans
// browser.xhtml (scripts/prepare.py). On l'enregistre aussi ici, au cas où.
const SHEET_URL = "chrome://browser/content/pouleypwolu.css";

const ADDON_ID = "pouleypwolu@nads.site";
const BROWSER_WINDOW = "navigator:browser";

let localGeneration = null;
let sheetLoaded = false;
function loadSheet() {
  if (sheetLoaded) return;
  const sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(Ci.nsIStyleSheetService);
  const uri = Services.io.newURI(SHEET_URL);
  if (!sss.sheetRegistered(uri, sss.AGENT_SHEET)) sss.loadAndRegisterSheet(uri, sss.AGENT_SHEET);
  // Outils F12 aux couleurs de PouleyPwolu (feuille limitée à chrome://devtools/).
  try {
    const dev = Services.io.newURI("resource://builtin-addons/pouleypwolu/devtools/theme-pouleypwolu.css");
    if (!sss.sheetRegistered(dev, sss.USER_SHEET)) sss.loadAndRegisterSheet(dev, sss.USER_SHEET);
  } catch {}
  sheetLoaded = true;
}

// Effacement par Services.clearData : rejette si Firefox signale un échec.
function clearData(start) {
  return new Promise((resolve, reject) => {
    start({ onDataDeleted: (failed) => (failed ? reject(new Error(`Effacement incomplet (${failed})`)) : resolve()) });
  });
}

const siteCaches = () => {
  const C = Ci.nsIClearDataService;
  return C.CLEAR_NETWORK_CACHE | C.CLEAR_IMAGE_CACHE | C.CLEAR_JS_CACHE | C.CLEAR_CSS_CACHE;
};

// L'origine exacte (port compris), dans le même conteneur que l'onglet.
function sitePrincipal(tab, origin) {
  const uri = Services.io.newURI(origin);
  if (!uri.schemeIs("http") && !uri.schemeIs("https")) throw new Error("Pas un site web");
  const now = tab.linkedBrowser.contentPrincipal;
  return Services.scriptSecurityManager.createContentPrincipal(uri, now ? now.originAttributes : {});
}

// Cookies que ce site reçoit : les siens et ceux d'un domaine parent (example.com vu
// depuis www.example.com), mais pas ceux des sous-domaines voisins.
function removeSiteCookies(principal) {
  const bare = (h) => h.replace(/^\[|\]$/g, "");
  const host = bare(principal.host);
  const { partitionKey, ...jar } = principal.originAttributes;
  const own = ChromeUtils.getPartitionKeyFromURL(principal.spec, principal.spec, false);
  for (const c of Services.cookies.getCookiesWithOriginAttributes(JSON.stringify(jar))) {
    const from = bare(c.rawHost);
    if (from !== host && !(c.isDomain && host.endsWith("." + from))) continue;
    // Cookie posé dans un cadre sur un autre site : il ne concerne pas cette page.
    const part = c.originAttributes.partitionKey;
    if (part && part !== own && part !== partitionKey) continue;
    Services.cookies.remove(c.host, c.name, c.path, c.originAttributes);
  }
}

function browserWindows() {
  return [...Services.wm.getEnumerator(BROWSER_WINDOW)].filter((w) => !w.closed);
}

// Fenêtre de navigateur d'après son id d'extension (ou toutes si windowId est nul).
function windowsFor(context, windowId) {
  if (windowId == null) return browserWindows();
  const w = context.extension.windowManager.get(windowId, context);
  return w ? [w.window] : [];
}

function oneWindow(context, windowId) {
  const [win] = windowsFor(context, windowId);
  if (!win) throw new context.cloneScope.Error(`Fenêtre ${windowId} introuvable`);
  return win;
}

function whenReady(win) {
  if (win.gBrowserInit && win.gBrowserInit.delayedStartupFinished) return Promise.resolve();
  return new Promise((resolve) => {
    const obs = (subject) => {
      if (subject !== win) return;
      Services.obs.removeObserver(obs, "browser-delayed-startup-finished");
      resolve();
    };
    Services.obs.addObserver(obs, "browser-delayed-startup-finished");
  });
}

// Prépare une fenêtre : barre PouleyPwolu à la place des onglets de Firefox.
function prepareWindow(win) {
  const root = win.document.documentElement;
  // Petite fenêtre ouverte par un site (minuteur, appel…) : une superposition comme les autres.
  if (win.browsingContext.isDocumentPiP) {
    root.removeAttribute("pouley-bar");
    root.setAttribute("pouley-float", "true");
    superpositions().add(win, "site");
    return;
  }
  installPopupAnchor(win);
  installDock(win);
  watchExtensions();
  if (root.hasAttribute("pouley-float")) return;
  // Fenêtre surgissante (connexion, paiement) : l'adresse de Firefox, pas de barre vide.
  if (root.hasAttribute("popup-window")) {
    root.removeAttribute("pouley-bar");
    return;
  }
  // Fenêtres privées et fenêtres Tor : onglets de Firefox, pas de barre PouleyPwolu
  // (rien de ce qu'on y ouvre n'entre dans les poulaillers).
  if (lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
    win.document.documentElement.removeAttribute("pouley-bar");
    return;
  }
  win.document.documentElement.setAttribute("pouley-bar", "true");
  installNavigation(win);
  if (Services.prefs.getBoolPref("pouleypwolu.mcp", false)) installAgentControls(win);
  const options = win.arguments?.[1];
  if (Services.prefs.getBoolPref("pouleypwolu.compactLinks", false) &&
      options instanceof Ci.nsIPropertyBag2 && options.hasKey("fromExternal") &&
      options.getPropertyAsBool("fromExternal") && browserWindows().some(w => w !== win)) {
    if (win.windowState === win.STATE_MAXIMIZED) win.restore();
    const screen = win.screen;
    const w = Math.min(880, screen.availWidth);
    const h = Math.min(700, screen.availHeight);
    win.resizeTo(w, h);
    win.moveTo(screen.availLeft + (screen.availWidth - w) / 2, screen.availTop + (screen.availHeight - h) / 2);
  }
}

// Le journal commun ne reçoit ni saisie, ni titre, ni adresse complète.
const auditDir = () => PathUtils.join(Services.dirsvc.get("LocalAppData", Ci.nsIFile).path, "PouleyPwolu", "Acces");
const sharedDir = () => PathUtils.join(Services.dirsvc.get("LocalAppData", Ci.nsIFile).path, "PouleyPwolu", "Partages");
async function expireProject(file) {
  if (!await IOUtils.exists(file)) return;
  const { expires } = await IOUtils.readJSON(file);
  if (expires <= Date.now()) await IOUtils.remove(file, { ignoreAbsent: true });
  else if (Number.isFinite(expires)) lazy.setTimeout(() => expireProject(file).catch(() => {}), expires - Date.now() + 100);
}
async function auditLogin(action) {
  const dir = auditDir();
  await IOUtils.makeDirectory(dir, { createAncestors: true });
  const time = new Date().toISOString();
  const file = PathUtils.join(dir, "gecko-" + time.slice(0, 7) + ".jsonl");
  await IOUtils.writeUTF8(file, JSON.stringify({ time, action, result: "observé" }) + "\n", { mode: "appendOrCreate" });
}

function installAgentControls(win) {
  const doc = win.document;
  if (doc.getElementById("pouley-agent")) return;
  const strip = doc.createXULElement("hbox");
  strip.id = "pouley-agent";
  const label = doc.createElementNS(HTML_NS, "strong");
  const button = doc.createElementNS(HTML_NS, "button");
  const stop = doc.createElementNS(HTML_NS, "button");
  const marker = PathUtils.join(PathUtils.profileDir, "mcp-paused");
  const render = paused => {
    label.textContent = paused ? "Agent en pause · Tu peux te connecter" : "Session IA · Accès MCP actif";
    button.textContent = paused ? "Reprendre" : "Mettre en pause";
    strip.toggleAttribute("paused", paused);
  };
  const refresh = async () => render(await IOUtils.exists(marker));
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (await IOUtils.exists(marker)) await IOUtils.remove(marker);
      else await IOUtils.writeUTF8(marker, "pause");
      for (const w of browserWindows()) w.document.getElementById("pouley-agent")?.refresh();
    } finally { button.disabled = false; }
  };
  strip.refresh = refresh;
  stop.textContent = "Arrêter la session";
  stop.onclick = () => Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
  strip.append(label, button, stop);
  if (Services.prefs.getBoolPref("pouleypwolu.interact", false)) {
    const request = PathUtils.join(PathUtils.profileDir, "mcp-request");
    const response = PathUtils.join(PathUtils.profileDir, "mcp-decision");
    let lastId;
    const prompt = doc.createXULElement("hbox");
    prompt.id = "pouley-consent";
    prompt.hidden = true;
    const description = doc.createElementNS(HTML_NS, "strong");
    const allow = doc.createElementNS(HTML_NS, "button");
    const deny = doc.createElementNS(HTML_NS, "button");
    allow.textContent = "Autoriser une fois";
    deny.textContent = "Refuser";
    prompt.append(description, allow, deny);
    const decide = async answer => {
      prompt.hidden = true;
      await IOUtils.writeUTF8(response, answer);
    };
    deny.onclick = () => decide("deny");
    const poll = async () => {
      try {
        if (!await IOUtils.exists(request) || strip.hasAttribute("paused")) {
          prompt.hidden = true;
          return;
        }
        const { id, action, origin, label: target } = await IOUtils.readJSON(request);
        if (id === lastId) return;
        lastId = id;
        const verb = action === "browser_click" ? "Cliquer" : "Saisir";
        description.textContent = verb + " sur " + origin + " · " + target.replace(/[\p{C}]/gu, " ").slice(0, 80);
        allow.onclick = () => win.gBrowser.selectedBrowser.currentURI.prePath === origin ? decide(id) : decide("deny");
        prompt.hidden = false;
      } catch { prompt.hidden = true; }
      finally { if (!win.closed) win.setTimeout(poll, 500); }
    };
    doc.getElementById("browser").before(prompt);
    poll();
  }
  doc.getElementById("browser").before(strip);
  refresh();
}

// Fenêtres de Firefox accrochées à la barre d'outils (« Ajouter Proton Pass ? », permissions
// d'un site, mots de passe…) : cette barre est masquée par PouleyPwolu, donc Firefox ne
// trouvait aucun point d'accroche visible et la fenêtre ne s'affichait pas (impossible
// d'installer une extension). On lui donne un point invisible en haut à droite de la page.
function installPopupAnchor(win) {
  const doc = win.document;
  if (doc.getElementById("pouley-popup-anchor")) return;
  const pn = win.PopupNotifications;
  if (!pn) return;
  const anchor = doc.createXULElement("box");
  anchor.id = "pouley-popup-anchor";
  anchor.setAttribute("style", "position: fixed; top: 10px; right: 40px; width: 1px; height: 1px; pointer-events: none;");
  doc.getElementById("browser").appendChild(anchor);
  // Firefox renvoie parfois l'élément demandé même masqué (bouton Extensions) : on vérifie.
  const visible = pn._getVisibleAnchorElement;
  pn._getVisibleAnchorElement = (el) => {
    const found = visible ? visible(el) : el;
    return found && found.checkVisibility(pn.CHECK_VISIBILITY_OPTIONS) ? found : anchor;
  };
  patchPanelAnchors();
}

const isShown = (el) => !!el && typeof el.checkVisibility === "function" && el.checkVisibility({ visibilityProperty: true });

// Panneaux de Firefox (fenêtre d'une extension, panneau des extensions, menus) : ils
// s'accrochent aux boutons de la barre d'outils masquée. On les accroche à la bulle des
// extensions, ou au point invisible en haut à droite de la page.
function patchPanelAnchors() {
  const { PanelMultiView } = ChromeUtils.importESModule("moz-src:///browser/components/customizableui/PanelMultiView.sys.mjs");
  if (PanelMultiView.openPopup.pouley) return;
  const original = PanelMultiView.openPopup;
  const patched = function (panelNode, anchor, ...rest) {
    if (anchor && anchor.ownerDocument && !isShown(anchor)) {
      const doc = anchor.ownerDocument;
      const bubble = doc.getElementById("pouley-ext-btn");
      anchor = isShown(bubble) ? bubble : doc.getElementById("pouley-popup-anchor") || anchor;
    }
    return original.call(this, panelNode, anchor, ...rest);
  };
  patched.pouley = true;
  PanelMultiView.openPopup = patched;
}

// ── Bulle des extensions ────────────────────────────────────────────────────
// Une petite bulle transparente au bord de la page. Un clic la déplie : la liste des
// extensions installées, avec leur nom et leur badge, sur un fond en verre. Un clic sur
// une extension ouvre sa fenêtre, accrochée à la bulle. On la glisse à la souris : elle
// se colle au bord gauche ou droit le plus proche et garde sa place (préférence
// pouleypwolu.bulles.position, « right:0.38 »).
const HTML_NS = "http://www.w3.org/1999/xhtml";
const BUBBLE_CSS = "resource://builtin-addons/pouleypwolu/experiments/bulle.css";
const DOCK_PREF = "pouleypwolu.bulles.position";

function userExtensions(win) {
  const global = lazy.ExtensionParent.apiManager.global;
  const tab = win.gBrowser.selectedTab;
  const out = [];
  for (const policy of WebExtensionPolicy.getActiveExtensions()) {
    const ext = policy.extension;
    if (!ext || ext.id === ADDON_ID || ext.isAppProvided || policy.isPrivileged) continue;
    if (ext.type && ext.type !== "extension") continue;
    const action = global.browserActionFor && global.browserActionFor(ext);
    let badge = "";
    let color = "";
    try {
      if (action) {
        badge = action.action.getProperty(tab, "badgeText") || "";
        const c = action.action.getProperty(tab, "badgeBackgroundColor");
        if (Array.isArray(c)) color = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(c[3] ?? 255) / 255})`;
      }
    } catch {}
    let icon = "";
    try {
      icon = lazy.ExtensionParent.IconDetails.getPreferredIcon(ext.manifest.icons || {}, ext, 32).icon;
    } catch {}
    out.push({ id: ext.id, name: ext.name, icon, badge, color });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

// Bouton de l'extension : son popup s'ouvre, ou son clic est transmis ; sinon son
// panneau latéral, à côté de la barre PouleyPwolu.
async function runAction(win, extensionId) {
  const policy = WebExtensionPolicy.getByID(extensionId);
  const ext = policy && policy.extension;
  if (!ext) return "none";
  const global = lazy.ExtensionParent.apiManager.global;
  const action = global.browserActionFor && global.browserActionFor(ext);
  if (action) {
    const popup = action.action.getPopupUrl(win.gBrowser.selectedTab);
    await action.triggerAction(win);
    return popup ? "popup" : "click";
  }
  const id = ExtensionCommon.makeWidgetId(extensionId) + "-sidebar-action";
  if (win.SidebarController.sidebars.has(id)) {
    await win.SidebarController.show(id);
    return "panel";
  }
  return "none";
}

function dockPosition() {
  const [side, y] = Services.prefs.getStringPref(DOCK_PREF, "right:0.38").split(":");
  return { side: side === "left" ? "left" : "right", y: Math.min(0.9, Math.max(0.03, parseFloat(y) || 0.38)) };
}

function applyDockPosition(dock) {
  const { side, y } = dockPosition();
  dock.setAttribute("side", side);
  // Près du bas de la page, les listes s'ouvrent vers le haut.
  dock.toggleAttribute("low", y > 0.55);
  dock.style.left = "";
  dock.style.top = `${(y * 100).toFixed(2)}%`;
}

function installDock(win) {
  const doc = win.document;
  if (doc.getElementById("pouley-dock")) return;
  const box = doc.getElementById("tabbrowser-tabbox");
  if (!box) return;
  try {
    win.windowUtils.loadSheetUsingURIString(BUBBLE_CSS, win.windowUtils.AUTHOR_SHEET);
  } catch (err) {
    dump(`[PouleyPwolu] bulles : ${err}\n`);
  }
  const el = (tag, cls, text) => {
    const e = doc.createElementNS(HTML_NS, tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const dock = el("div");
  dock.id = "pouley-dock";
  const bubble = (id, title) => {
    const root = el("div", "peb");
    root.id = id;
    root.hidden = true;
    const btn = el("button", "peb-btn");
    btn.id = id + "-btn";
    btn.title = title;
    const panel = el("div", "peb-panel");
    root.append(panel, btn);
    dock.append(root);
    return { root, btn, panel };
  };
  const exts = bubble("pouley-ext-bubble", "Extensions");
  exts.btn.id = "pouley-ext-btn";
  exts.btn.append(el("span", "peb-ic"), el("span", "peb-dot"));
  box.appendChild(dock);
  applyDockPosition(dock);

  let closeTimer = 0;
  const close = () => exts.root.removeAttribute("open");
  const row = (icon, name, onClick) => {
    const r = el("button", "peb-row");
    r.title = name;
    const img = el("img", "peb-row-ic");
    if (icon) img.src = icon;
    r.append(img, el("span", "peb-name", name));
    r.addEventListener("click", () => { close(); onClick(); });
    return r;
  };
  const fill = (panel, title, rows, foot) => {
    const list = el("div", "peb-list");
    list.append(...rows);
    panel.replaceChildren(el("div", "peb-title", title), list, ...(foot ? [foot] : []));
  };

  const renderExts = () => {
    const list = userExtensions(win);
    // Toujours visible : sans extension, la liste propose d'en ajouter.
    exts.root.hidden = false;
    exts.root.toggleAttribute("badged", list.some((e) => e.badge));
    const rows = list.map((e) => {
      const r = row(e.icon, e.name, () => runAction(win, e.id).catch((err) => dump(`[PouleyPwolu] extension : ${err}\n`)));
      if (e.badge) {
        const b = el("span", "peb-badge", e.badge.slice(0, 4));
        if (e.color) b.style.background = e.color;
        r.append(b);
      }
      // Clic droit : sa page dans le gestionnaire d'extensions (options, permissions).
      r.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        close();
        win.BrowserAddonUI.openAddonsMgr("addons://detail/" + encodeURIComponent(e.id));
      });
      return r;
    });
    const manage = el("button", "peb-link", "Gérer");
    manage.addEventListener("click", () => { close(); win.BrowserAddonUI.openAddonsMgr("addons://list/extension"); });
    const add = el("button", "peb-link", "Ajouter");
    add.addEventListener("click", () => { close(); win.openTrustedLinkIn("https://addons.mozilla.org/fr/firefox/extensions/", "tab"); });
    const foot = el("div", "peb-foot");
    foot.append(manage, add);
    if (!rows.length) rows.push(el("div", "peb-empty", "Aucune extension pour l’instant. Ajoutes-en depuis addons.mozilla.org (uBlock Origin, Proton Pass…)."));
    fill(exts.panel, "Extensions", rows, foot);
  };
  dock._pouleyExts = renderExts;

  // Glisser les bulles : au-delà de 5 px, c'est un déplacement, pas un clic.
  let drag = null;
  let dragged = false;
  for (const b of [exts]) {
    b.btn.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      const r = dock.getBoundingClientRect();
      drag = { id: ev.pointerId, btn: b.btn, x: ev.clientX, y: ev.clientY, dx: ev.clientX - r.left, dy: ev.clientY - r.top, moving: false };
      dragged = false;
      // La souris peut passer sur la page pendant le glissement : la bulle la garde.
      try { b.btn.setPointerCapture(ev.pointerId); } catch {}
    });
    b.btn.addEventListener("click", (ev) => {
      if (dragged) { dragged = false; ev.preventDefault(); return; }
      const open = b.root.hasAttribute("open");
      close();
      if (open) return;
      renderExts();
      b.root.setAttribute("open", "true");
    });
  }
  win.addEventListener("pointermove", (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    if (!drag.moving) {
      if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 5) return;
      drag.moving = true;
      close();
      dock.setAttribute("dragging", "true");
    }
    const area = box.getBoundingClientRect();
    const d = dock.getBoundingClientRect();
    const left = Math.min(area.width - d.width, Math.max(0, ev.clientX - area.left - drag.dx));
    const top = Math.min(area.height - d.height, Math.max(0, ev.clientY - area.top - drag.dy));
    dock.setAttribute("side", "free");
    dock.style.left = `${left}px`;
    dock.style.top = `${top}px`;
  });
  const drop = (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const moved = drag.moving;
    drag = null;
    if (!moved) return;
    dragged = true;
    dock.removeAttribute("dragging");
    const area = box.getBoundingClientRect();
    const d = dock.getBoundingClientRect();
    const side = d.left + d.width / 2 - area.left < area.width / 2 ? "left" : "right";
    const y = (d.top - area.top) / Math.max(1, area.height);
    Services.prefs.setStringPref(DOCK_PREF, `${side}:${y.toFixed(3)}`);
    applyDockPosition(dock);
  };
  win.addEventListener("pointerup", drop, true);
  win.addEventListener("pointercancel", drop, true);

  // Les listes se replient quand la souris s'en va (ou Échap, ou un changement d'onglet).
  dock.addEventListener("mouseleave", () => {
    win.clearTimeout(closeTimer);
    closeTimer = win.setTimeout(close, 700);
  });
  dock.addEventListener("mouseenter", () => win.clearTimeout(closeTimer));
  dock.addEventListener("keydown", (ev) => { if (ev.key === "Escape") close(); });
  win.gBrowser.tabContainer.addEventListener("TabSelect", () => { close(); renderExts(); });
  renderExts();
}

function eachDock(fn) {
  for (const win of browserWindows()) {
    const dock = win.document.getElementById("pouley-dock");
    if (dock) fn(dock);
  }
}
const refreshExtBubbles = () => eachDock((d) => d._pouleyExts && d._pouleyExts());

// Extension ajoutée, retirée, activée ou désactivée : la bulle se met à jour. Les
// bulles déplacées dans une fenêtre se déplacent aussi dans les autres.
let bubbleListener = null;
function watchExtensions() {
  if (bubbleListener) return;
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const later = () => Services.tm.dispatchToMainThread(() => {
    refreshExtBubbles();
    // Le démarrage d'une extension prend un instant.
    lazy.setTimeout(refreshExtBubbles, 1500);
  });
  bubbleListener = { onInstalled: later, onUninstalled: later, onEnabled: later, onDisabled: later };
  AddonManager.addAddonListener(bubbleListener);
  Services.prefs.addObserver(DOCK_PREF, () => eachDock(applyDockPosition));
}

// Les raccourcis réservés de Firefox échappent aux scripts des pages (y compris
// dans un cadre, un PDF ou about:…). Intercepter la commande avant browser-sets.js.
const COMMAND_TOPIC = "pouleypwolu-browser-command";
function installCommands(win) {
  const { document: doc, gBrowser } = win;
  const root = doc.documentElement;
  for (const id of ["key_gotoHistory", "key_openDownloads"]) {
    doc.getElementById(id)?.setAttribute("reserved", "true");
  }
  const send = name => {
    Services.obs.notifyObservers(win, COMMAND_TOPIC, name);
  };
  const page = name => {
    const extension = WebExtensionPolicy.getByID(ADDON_ID).extension;
    const url = extension.baseURI.resolve(`pages/${name}.html`);
    const found = name !== "newtab" && gBrowser.tabs.find(t => !t.closing && t.linkedBrowser.currentURI.spec === url);
    gBrowser.selectedTab = found || gBrowser.addTab(url, { triggeringPrincipal: extension.principal });
    gBrowser.selectedBrowser.focus();
  };
  win.addEventListener("command", event => {
    const id = event.target.id;
    const key = event.sourceEvent?.target?.id;
    let action;
    // Ctrl+Maj+P : la superposition, pas la fenêtre privée de Firefox (elle reste dans son menu).
    if (id === "Tools:PrivateBrowsing" && key === "key_privatebrowsing" && !lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return send(root.hasAttribute("pouley-float") ? "float-dock" : "float");
    }
    if (!root.hasAttribute("pouley-bar")) return;
    if (id === "cmd_newNavigatorTab") action = () => page("newtab");
    else if (id === "key_gotoHistory") action = () => page("historique");
    else if (id === "Tools:Downloads") action = () => page("telechargements");
    else if (id === "Browser:OpenLocation") action = () => send("edit-url");
    else if (id === "viewGenaiChatSidebarKb") action = () => send("ai");
    else if (id === "Tools:Search") action = () => send(key === "key_search2" ? "ai" : "new-tab");
    else if (id === "toggleSidebarKb" || key === "key_savePage") action = () => send("toggle-bar");
    else if (key === "addBookmarkAsKb") action = () => send("pin");
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
    action();
  }, true);
  const refresh = () => send("panel-changed");
  win.addEventListener("SidebarShown", refresh);
  doc.getElementById("sidebar-box").addEventListener("sidebar-hide", refresh);
}

// Barre masquée : une zone invisible de 6 px au bord de la fenêtre. La souris la touche →
// la barre s'affiche aussitôt par-dessus la page (tout se passe dans la fenêtre du
// navigateur, sans aller-retour avec l'extension) ; elle repart quand la souris la quitte.
function installNavigation(win) {
  const doc = win.document;
  if (doc.getElementById("pouley-hotzone")) return;
  const root = doc.documentElement;
  // Firefox décharge #sidebar à chaque changement de panneau. Les onglets
  // ont leur propre conteneur, indépendant du panneau et de son séparateur.
  installCommands(win);
  if (!Services.prefs.getBoolPref("pouleypwolu.mcp", false)) installNetworkScene(win);
  const side = doc.createXULElement("vbox");
  side.id = "pouley-sidebox";
  doc.getElementById("browser").prepend(side);
  const zone = doc.createXULElement("box");
  zone.id = "pouley-hotzone";
  doc.getElementById("browser").appendChild(zone);
  let leaveTimer = 0;
  zone.addEventListener("mouseenter", () => {
    win.clearTimeout(leaveTimer);
    root.setAttribute("pouley-peek", "true");
  });
  side.addEventListener("mouseenter", () => win.clearTimeout(leaveTimer));
  side.addEventListener("mouseleave", () => {
    if (!root.hasAttribute("pouley-peek")) return;
    win.clearTimeout(leaveTimer);
    // La souris passe de la barre à la bulle d'un Nid : la barre reste en place.
    leaveTimer = win.setTimeout(() => { if (nestBubble?.win !== win) root.removeAttribute("pouley-peek"); }, 250);
  });
}

async function showSidebar(win, extension, open) {
  await whenReady(win);
  const doc = win.document;
  const root = doc.documentElement;
  if (!root.hasAttribute("pouley-bar") || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) return;
  installNavigation(win);
  root.removeAttribute("pouley-peek");
  root.toggleAttribute("pouley-hidden", !open);
  // Même masquée au démarrage, la barre doit être prête au premier survol.
  if (!root.hasAttribute("pouley-top") && !doc.getElementById("pouley-sidebar")) {
    await mountBar(win, extension, "sidebar/index.html");
  }
}

async function setTopBar(win, extension, on, height) {
  const doc = win.document;
  const bar = doc.getElementById("pouley-topbar");
  if (nestBubble?.win === win) closeNest();
  if (!on) {
    doc.documentElement.removeAttribute("pouley-top");
    bar?.remove();
    for (const zone of doc.querySelectorAll(".pouley-drag-top")) zone.remove();
    return;
  }
  doc.documentElement.removeAttribute("pouley-peek");
  doc.documentElement.removeAttribute("pouley-hidden");
  doc.documentElement.setAttribute("pouley-top", "true");
  doc.getElementById("pouley-sidebox")?.replaceChildren();
  const path = "sidebar/index.html?top=1";
  if (bar && bar.getAttribute("pouley-url") === extension.baseURI.resolve(path)) {
    bar.style.height = bar.style.minHeight = `${height}px`;
    return;
  }
  bar?.remove();
  await mountBar(win, extension, path, height);
}

// ── Bulle d'un Nid ──────────────────────────────────────────────────────────
// Une seule à la fois, posée dans la fenêtre : la barre ne peut rien dessiner hors de son
// propre cadre (84 px de haut quand elle est en haut). Le contenu est sidebar/nid.html.
let nestBubble = null;
const NEST_WIDTH = 320;
const NEST_HEIGHT = 420;

function closeNest(notify = true) {
  const b = nestBubble;
  if (!b) return;
  nestBubble = null;
  for (const [target, type, fn] of b.listeners) target.removeEventListener(type, fn, true);
  const { win, root } = b;
  if (root.contains(win.document.activeElement)) (b.focus?.isConnected ? b.focus : win.gBrowser.selectedBrowser).focus();
  root.removeAttribute("open");
  if (root.hasAttribute("instant")) root.remove();
  else win.setTimeout(() => root.remove(), 160);
  const side = win.document.getElementById("pouley-sidebox");
  if (side && !side.matches(":hover")) win.document.documentElement.removeAttribute("pouley-peek");
  if (notify) Services.obs.notifyObservers(win, COMMAND_TOPIC, "nest-closed");
}

function openNest(win, extension, id, rect, options) {
  closeNest(false);
  const doc = win.document;
  const bar = doc.getElementById("pouley-topbar") || doc.getElementById("pouley-sidebar");
  if (!bar) return false;
  const div = (name) => {
    const e = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
    e.className = name;
    return e;
  };
  const host = bar.getBoundingClientRect();
  const width = Math.min(NEST_WIDTH, win.innerWidth - 16);
  const center = host.left + rect.x + rect.width / 2;
  const left = Math.max(8, Math.min(center - width / 2, win.innerWidth - width - 8));
  const under = host.top + rect.y + rect.height + 9;
  const over = host.top + rect.y - 9;
  const above = win.innerHeight - under < 220 && over > win.innerHeight - under;
  const max = Math.round(Math.max(120, Math.min(NEST_HEIGHT, (above ? over : win.innerHeight - under) - 12)));

  const root = div("");
  root.id = "pouley-nid";
  root.toggleAttribute("light", !!options.light);
  root.toggleAttribute("above", above);
  root.toggleAttribute("instant", !!options.instant);
  root.style.width = `${width}px`;
  root.style.left = `${left}px`;
  if (above) root.style.bottom = `${win.innerHeight - over}px`;
  else root.style.top = `${under}px`;
  root.style.setProperty("--nid-x", `${Math.max(20, Math.min(width - 20, center - left))}px`);
  root.style.setProperty("--nid-color", /^#[0-9a-f]{6}$/i.test(options.color) ? options.color : "#ffe100");
  const frame = div("pouley-nid-frame");
  const browser = doc.createXULElement("browser");
  // La page garde la hauteur maximale ; seul le cadre qui la découpe change de taille.
  browser.style.cssText = `width:${width - 2}px;height:${max - 2}px`;
  root.append(div("pouley-nid-caret"), frame);
  doc.getElementById("browser").appendChild(root);

  const b = nestBubble = { win, root, frame, browser, id, max, listeners: [], focus: doc.activeElement };
  const on = (target, type, fn) => { target.addEventListener(type, fn, true); b.listeners.push([target, type, fn]); };
  // Un clic dans la barre est jugé par la barre : son chevron referme ou change de Nid.
  on(win, "mousedown", (e) => { if (!root.contains(e.target) && e.target !== bar) closeNest(); });
  on(win, "keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closeNest();
  });
  on(win, "resize", (e) => { if (e.target === win) closeNest(); });
  on(win, "unload", () => closeNest());
  on(win.gBrowser.tabContainer, "TabSelect", () => closeNest());
  mountBar(win, extension, `sidebar/nid.html?id=${encodeURIComponent(id)}${options.keyboard ? "&clavier=1" : ""}`, 0, { overlay: browser, stack: frame })
    .catch(() => { if (nestBubble === b) closeNest(); });
  // La bulle attend son contenu pour apparaître, mais jamais longtemps.
  win.setTimeout(() => { if (nestBubble === b) sizeNest(id, 0); }, 600);
  return true;
}

function sizeNest(id, height) {
  const b = nestBubble;
  if (!b || b.id !== id) return;
  if (height || !b.root.hasAttribute("open")) b.frame.style.height = `${Math.max(90, Math.min(b.max, (height || 180) + 2))}px`;
  if (b.root.hasAttribute("open")) return;
  b.root.getBoundingClientRect(); // l'état de départ doit exister pour que la transition joue
  b.root.setAttribute("open", "true");
  b.browser.focus();
}

// Lecteur de la lecture à voix haute, posé en bas de la page (pages/ecoute.html). Un seul à la fois.
let player = null; // { win, root, browser }
function closePlayer(now = false) {
  const p = player;
  if (!p) return;
  player = null;
  p.root.removeAttribute("open");
  // La voix s'arrête tout de suite ; seule l'image s'efface.
  if (now || p.win.closed) return p.root.remove();
  if (p.win.document.activeElement === p.browser) p.win.gBrowser.selectedBrowser.focus();
  p.win.setTimeout(() => p.root.remove(), 130);
}
function openPlayer(win, extension, { keyboard }) {
  closePlayer(true);
  const doc = win.document;
  const root = doc.createElementNS(HTML_NS, "div");
  root.id = "pouley-player";
  root.toggleAttribute("instant", !!keyboard);
  const browser = doc.createXULElement("browser");
  root.append(browser);
  doc.getElementById("tabbrowser-tabbox").append(root);
  player = { win, root, browser, keyboard };
  win.addEventListener("unload", () => { if (player?.root === root) player = null; }, { once: true });
  mountBar(win, extension, "pages/ecoute.html", 0, { overlay: browser, stack: root }).catch(() => { if (player?.root === root) closePlayer(true); });
}
function sizePlayer(height) {
  if (!player) return;
  const { root, browser, keyboard } = player;
  browser.style.height = `${Math.max(56, Math.min(420, height))}px`;
  if (root.hasAttribute("open")) return;
  root.getBoundingClientRect();
  root.setAttribute("open", "true");
  if (keyboard) browser.focus();
}

// Serveur de développement : cette machine seulement.
const LOCAL_HOST = /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|::1)$/i;

// Le port déjà demandé répond-il ? Simple connexion TCP, refermée aussitôt. Un relais (Docker)
// peut accepter puis raccrocher tant que le serveur n'est pas prêt : la connexion doit tenir.
function portAnswers(win, host, port) {
  return new Promise((resolve) => {
    const sts = Cc["@mozilla.org/network/socket-transport-service;1"].getService(Ci.nsISocketTransportService);
    const transport = sts.createTransport([], host, port, null, null);
    const thread = Services.tm.mainThread;
    let timer = win.setTimeout(() => end(false), 2000);
    function end(up) {
      win.clearTimeout(timer);
      transport.setEventSink(null, null);
      transport.close(Cr.NS_OK);
      resolve(up);
    }
    transport.setEventSink({
      onTransportStatus(_transport, status) {
        if (status !== Ci.nsISocketTransport.STATUS_CONNECTED_TO) return;
        win.clearTimeout(timer);
        timer = win.setTimeout(() => end(true), 250);
      },
    }, thread);
    const input = transport.openInputStream(0, 0, 0).QueryInterface(Ci.nsIAsyncInputStream);
    input.asyncWait({
      onInputStreamReady(stream) {
        try { stream.available(); end(true); } catch { end(false); }
      },
    }, 0, 0, thread);
  });
}

// Page née d'un formulaire : la recharger enverrait le formulaire une seconde fois.
function fromPost(browser) {
  try {
    const history = browser.browsingContext.sessionHistory;
    return !!history.getEntryAtIndex(history.index).postData;
  } catch {
    return true; // dans le doute, l'utilisateur décide
  }
}

// Précédent / Suivant d'un onglet. Endormi ou pas encore restauré, son <browser> est
// paresseux : lire canGoBack le réveillerait. Son historique attend dans SessionStore.
function historyState(tab) {
  if (tab.linkedPanel && !tab.hasAttribute("pending")) {
    const browser = tab.linkedBrowser;
    return { canGoBack: !!browser.canGoBack, canGoForward: !!browser.canGoForward };
  }
  try {
    const { entries = [], index = entries.length } = JSON.parse(lazy.SessionStore.getTabState(tab));
    return { canGoBack: index > 1, canGoForward: index < entries.length }; // index commence à 1
  } catch {
    return { canGoBack: false, canGoForward: false };
  }
}

// Garder le document Gecko sous le jeu. L’adresse, l’historique, les formulaires
// et la décision de recharger restent ainsi du ressort du navigateur.
function installNetworkScene(win) {
  const tabs = win.gBrowser;
  const scenes = new Map();
  const close = browser => {
    scenes.get(browser)?.remove();
    scenes.delete(browser);
  };
  const show = browser => {
    if (browser !== tabs.selectedBrowser || scenes.has(browser)) return;
    const uri = browser.documentURI?.spec || "";
    if (!uri.startsWith("about:neterror?") || !/^https?:/.test(browser.currentURI?.spec)) return;
    const query = new win.URLSearchParams(uri.slice(uri.indexOf("?")));
    const reason = query.get("e");
    if (!["dnsNotFound", "netOffline", "connectionFailure", "netTimeout", "netReset", "netInterrupt"].includes(reason) ||
        query.get("captivePortalState") === "locked" || query.has("captivePortal")) return;
    const stack = browser.closest(".browserStack");
    if (!stack || browser.pouleyDetails === browser.browsingContext.currentWindowGlobal?.innerWindowId) return;
    const ext = WebExtensionPolicy.getByID(ADDON_ID).extension;
    const id = Services.uuid.generateUUID().toString().slice(1,-1);
    const overlay = win.document.createXULElement("browser");
    overlay.className = "pouley-network";
    overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;background:#111113;";
    overlay.dataset.scene = id;
    const { host, port, scheme } = browser.currentURI;
    const local = LOCAL_HOST.test(host) && ["connectionFailure", "netReset"].includes(reason);
    const target = port > 0 ? port : scheme === "https" ? 443 : 80;
    const spec = browser.currentURI.spec;
    if (browser.pouleyReloads?.spec !== spec) browser.pouleyReloads = { spec, count: 0 };
    overlay.probe = async () => {
      if (!local) return { up: false, auto: false };
      const up = await portAnswers(win, host, target);
      if (!up) browser.pouleyReloads.count = 0;
      // Le port répond mais la page échoue encore : trois essais, puis on laisse la main.
      return { up, auto: browser.pouleyReloads.count < 3 };
    };
    overlay.finish = (retry, auto) => {
      if (tabs.selectedBrowser !== browser || browser.documentURI?.spec !== uri) return;
      browser.pouleyDetails = browser.browsingContext.currentWindowGlobal?.innerWindowId;
      close(browser);
      browser.focus();
      if (auto) browser.pouleyReloads.count++;
      if (retry) browser.reload();
    };
    scenes.set(browser, overlay);
    mountBar(win, ext, "pages/glace.html?reason=" + reason + "&id=" + id +
      (local ? "&port=" + target + (fromPost(browser) ? "&post=1" : "") : ""), 0, { overlay, stack })
      .catch(() => { if (scenes.get(browser) === overlay) close(browser); });
  };
  const progress = {
    onLocationChange(browser, webProgress, request, location, flags) {
      if (!webProgress.isTopLevel || flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT) return;
      close(browser);
      if (flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_ERROR_PAGE) win.setTimeout(() => show(browser), 0);
      else browser.pouleyReloads = null;
    },
  };
  tabs.addTabsProgressListener(progress);
  tabs.tabContainer.addEventListener("TabClose", event => close(event.target.linkedBrowser));
  tabs.tabContainer.addEventListener("TabSelect", () => {
    for (const [browser, overlay] of scenes) overlay.docShellIsActive = browser === tabs.selectedBrowser;
    show(tabs.selectedBrowser);
  });
  win.addEventListener("unload", () => tabs.removeTabsProgressListener(progress), { once: true });
}

// Scène affichée au premier plan d'une fenêtre, ou undefined.
function networkScene(id) {
  return browserWindows()
    .map((win) => win.gBrowser.selectedBrowser?.closest(".browserStack")?.querySelector(".pouley-network"))
    .find((scene) => scene?.dataset.scene === id);
}

// Même initialisation que les panneaux d'extension de Firefox (webext-panels.js).
async function mountBar(win, extension, path, height, scene) {
  const doc = win.document;
  const url = extension.baseURI.resolve(path);
  const bar = scene?.overlay || doc.createXULElement("browser");
  if (!scene) bar.id = height ? "pouley-topbar" : "pouley-sidebar";
  bar.setAttribute("pouley-url", url);
  bar.setAttribute("type", "content");
  bar.setAttribute("disableglobalhistory", "true");
  bar.setAttribute("messagemanagergroup", "webext-browsers");
  bar.setAttribute("webextension-view-type", "sidebar");
  bar.setAttribute("context", "contentAreaContextMenu");
  bar.setAttribute("initialBrowsingContextGroupId", extension.policy.browsingContextGroupId);
  let ready = Promise.resolve();
  if (extension.remote) {
    bar.setAttribute("remote", "true");
    bar.setAttribute("remoteType", ChromeUtils.predictRemoteTypeForURI(Services.io.newURI(url), { window: win }));
    bar.setAttribute("maychangeremoteness", "true");
    ready = new Promise((resolve) => bar.addEventListener("XULFrameLoaderCreated", resolve, { once: true }));
  }
  if (scene) {
    scene.stack.appendChild(bar);
  } else if (height) {
    bar.style.height = bar.style.minHeight = `${height}px`;
    doc.getElementById("browser").before(bar);
  } else {
    bar.setAttribute("flex", "1");
    doc.getElementById("pouley-sidebox").appendChild(bar);
  }
  const init = () => {
    lazy.ExtensionParent.apiManager.emit("extension-browser-inserted", bar);
    bar.messageManager.loadFrameScript("chrome://extensions/content/ext-browser-content.js", false, true);
    bar.messageManager.sendAsyncMessage("Extension:InitBrowser", {});
  };
  bar.addEventListener("DidChangeBrowserRemoteness", init);
  await ready;
  if (!bar.isConnected) return;
  init();
  bar.fixupAndLoadURIString(url, { triggeringPrincipal: extension.principal });
}

// Extension (autre que PouleyPwolu) dont le panneau latéral est ouvert, ou "".
function openExtensionPanel(win) {
  const sc = win.SidebarController;
  if (!sc || !sc.isOpen || !sc.currentID) return "";
  for (const policy of WebExtensionPolicy.getActiveExtensions()) {
    if (ExtensionCommon.makeWidgetId(policy.id) + "-sidebar-action" === sc.currentID) return policy.id;
  }
  return "";
}

// ── Mises à jour automatiques (Windows) ──────────────────────────────────────
// core/system.js trouve la nouvelle version (moteur.json de la dernière release GitHub)
// et demande ici son installateur : il est téléchargé dans %LOCALAPPDATA%\PouleyPwolu\
// MiseAJour, puis gardé seulement si son empreinte SHA-256 est celle de moteur.json.
// Ensuite, soit « Redémarrer » : l'installateur est lancé sans fenêtre (/S), il attend
// que PouleyPwolu se ferme, installe et le rouvre ; soit rien : il s'installe à la
// fermeture du navigateur, sans le rouvrir (--sans-ouvrir).
const UPDATE_DIR = () => PathUtils.join(Services.dirsvc.get("LocalAppData", Ci.nsIFile).path, "PouleyPwolu", "MiseAJour");
const pendingUpdate = { file: null, version: null, launched: false, observing: false };

// Seule la copie installée se met à jour (pas une version de développement ou un zip).
function installedCopy() {
  if (Services.appinfo.OS !== "WINNT") return false;
  const bin = Services.dirsvc.get("GreBinD", Ci.nsIFile).path.toLowerCase();
  const dest = PathUtils.join(Services.dirsvc.get("LocalAppData", Ci.nsIFile).path, "PouleyPwolu", "Navigateur").toLowerCase();
  return bin === dest || bin.startsWith(dest + "\\");
}

function sha256File(path) {
  const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(path);
  const stream = Cc["@mozilla.org/network/file-input-stream;1"].createInstance(Ci.nsIFileInputStream);
  stream.init(file, -1, 0, 0);
  try {
    const hash = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
    hash.init(Ci.nsICryptoHash.SHA256);
    hash.updateFromStream(stream, 0xffffffff);
    const bin = hash.finish(false);
    let hex = "";
    for (let i = 0; i < bin.length; i++) hex += bin.charCodeAt(i).toString(16).padStart(2, "0");
    return hex;
  } finally {
    stream.close();
  }
}

function launchInstaller(args) {
  const exe = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  exe.initWithPath(pendingUpdate.file);
  const proc = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
  proc.init(exe);
  proc.startHidden = true;
  proc.runw(false, args, args.length);
  pendingUpdate.launched = true;
}

// Fermeture du navigateur avec une mise à jour prête : on l'installe.
const quitObserver = {
  observe() {
    if (!pendingUpdate.file || pendingUpdate.launched) return;
    try { launchInstaller(["/S", "--sans-ouvrir"]); } catch (e) { console.error("PouleyPwolu : mise à jour", e); }
  },
};

async function prepareUpdate(url, sha256, version) {
  if (!installedCopy()) throw new Error("Seule la version installée de PouleyPwolu se met à jour toute seule.");
  if (!/^https:\/\/github\.com\/nadsous\/PouleyPwolu\/releases\/download\//.test(url)) throw new Error("Adresse de mise à jour inattendue.");
  if (!/^[0-9a-f]{64}$/i.test(sha256)) throw new Error("Empreinte de mise à jour invalide.");
  const dir = UPDATE_DIR();
  const file = PathUtils.join(dir, `PouleyPwolu-${version.replace(/[^0-9.]/g, "")}-installateur.exe`);
  if (pendingUpdate.file === file) return true;
  // Un installateur déjà téléchargé (session précédente) et intact est réutilisé.
  if (!((await IOUtils.exists(file)) && sha256File(file) === sha256.toLowerCase())) {
    await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true });
    await IOUtils.makeDirectory(dir, { createAncestors: true });
    const tmp = file + ".partiel";
    const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
    await Downloads.fetch(url, tmp);
    if (sha256File(tmp) !== sha256.toLowerCase()) {
      await IOUtils.remove(tmp, { ignoreAbsent: true });
      throw new Error("L’installateur téléchargé est abîmé (empreinte différente) : nouvel essai plus tard.");
    }
    await IOUtils.move(tmp, file);
  }
  Object.assign(pendingUpdate, { file, version, launched: false });
  if (!pendingUpdate.observing) {
    Services.obs.addObserver(quitObserver, "quit-application");
    pendingUpdate.observing = true;
  }
  return true;
}

// Installateurs des versions déjà installées : effacés au démarrage suivant.
async function cleanOldUpdates(currentVersion) {
  const dir = UPDATE_DIR();
  if (!(await IOUtils.exists(dir))) return;
  for (const f of await IOUtils.getChildren(dir)) {
    const m = /PouleyPwolu-([\d.]+)-installateur\.exe(\.partiel)?$/.exec(f);
    if (!m || m[2] || m[1] === currentVersion) await IOUtils.remove(f, { ignoreAbsent: true }).catch(() => {});
  }
}

// ── Passage depuis la version Electron (docs/migration-electron.md) ──────────
const MIGRATION_DIR = () => PathUtils.join(Services.dirsvc.get("LocalAppData", Ci.nsIFile).path, "PouleyPwolu", "Migration");
const MAGIC = [0x50, 0x4c, 0x59, 0x31]; // « PLY1 »
// Le bac à sable des API n'a ni TextEncoder ni URL : on prend ceux d'une fenêtre.
const anyWindow = () => Services.wm.getMostRecentWindow(BROWSER_WINDOW) || Services.appShell.hiddenDOMWindow;
const encode = (str) => new (anyWindow().TextEncoder)().encode(str);
const decode = (bytes) => new (anyWindow().TextDecoder)().decode(bytes);

// Clé de migration protégée par DPAPI (portée utilisateur, entropie « pouley-migration »).
function dpapiUnprotect(bytes) {
  const { ctypes } = ChromeUtils.importESModule("resource://gre/modules/ctypes.sys.mjs");
  const crypt = ctypes.open("crypt32.dll");
  const kernel = ctypes.open("kernel32.dll");
  try {
    const BLOB = new ctypes.StructType("DATA_BLOB", [{ cbData: ctypes.uint32_t }, { pbData: ctypes.uint8_t.ptr }]);
    const unprotect = crypt.declare("CryptUnprotectData", ctypes.winapi_abi, ctypes.bool,
      BLOB.ptr, ctypes.voidptr_t, BLOB.ptr, ctypes.voidptr_t, ctypes.voidptr_t, ctypes.uint32_t, BLOB.ptr);
    const localFree = kernel.declare("LocalFree", ctypes.winapi_abi, ctypes.voidptr_t, ctypes.voidptr_t);
    const inBuf = ctypes.uint8_t.array(bytes.length)([...bytes]);
    const ent = encode("pouley-migration");
    const entBuf = ctypes.uint8_t.array(ent.length)([...ent]);
    const input = new BLOB(bytes.length, inBuf.addressOfElement(0));
    const entropy = new BLOB(ent.length, entBuf.addressOfElement(0));
    const out = new BLOB();
    if (!unprotect(input.address(), null, entropy.address(), null, null, 0, out.address())) {
      throw new Error("DPAPI : clé de migration illisible");
    }
    const view = ctypes.cast(out.pbData, ctypes.uint8_t.array(out.cbData).ptr).contents;
    const key = new Uint8Array(out.cbData);
    for (let i = 0; i < out.cbData; i++) key[i] = view[i];
    localFree(out.pbData);
    return key;
  } finally {
    crypt.close();
    kernel.close();
  }
}

// AES-256-GCM : PLY1 | IV (12) | tag (16) | données.
async function unseal(bytes, key, aad) {
  if (bytes.length < 32 || MAGIC.some((b, i) => bytes[i] !== b)) throw new Error("format inconnu");
  const subtle = anyWindow().crypto.subtle;
  const k = await subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
  const data = new Uint8Array(bytes.length - 32);
  data.set(bytes.subarray(32));
  const withTag = new Uint8Array(data.length + 16);
  withTag.set(data);
  withTag.set(bytes.subarray(16, 32), data.length);
  const plain = await subtle.decrypt(
    { name: "AES-GCM", iv: bytes.subarray(4, 16), additionalData: encode(aad), tagLength: 128 },
    k, withTag);
  return new Uint8Array(plain);
}

// CSV de Chrome (name,url,username,password,note) → identifiants Firefox.
function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows;
  if (!head) return [];
  const col = (name) => head.indexOf(name);
  return rest.filter((r) => r.length >= head.length).map((r) => ({
    origin: r[col("url")], username: r[col("username")], password: r[col("password")],
  }));
}

// ── Fenêtre Tor ─────────────────────────────────────────────────────────────
// tor.exe (dossier tor\ de l'installation) est lancé à la première fenêtre Tor. Tant que
// le mode Tor est actif, tout ce que chargent les fenêtres privées passe par Tor (proxy
// SOCKS, noms de domaine résolus par Tor) ; si Tor s'arrête, ces connexions échouent au
// lieu de partir en direct.
// Le port est choisi par Windows à chaque démarrage et lu dans le journal de tor.exe : on ne
// parle jamais à un port que notre tor.exe n'a pas ouvert.
const tor = { proc: null, proxy: null, progress: 0, state: "off", error: "", filter: null, starting: null, active: false };

function torProxy(host, port) {
  const pps = Cc["@mozilla.org/network/protocol-proxy-service;1"].getService(Ci.nsIProtocolProxyService);
  return pps.newProxyInfo("socks", host, port, "", "",
    Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST, 0xffffffff, null);
}

function torExe() {
  const dir = Services.dirsvc.get("GreBinD", Ci.nsIFile).path;
  return PathUtils.join(dir, "tor", "tor.exe");
}

function isPrivateChannel(channel) {
  try {
    return channel.loadInfo.originAttributes.privateBrowsingId > 0;
  } catch {
    return false;
  }
}

function registerTorFilter() {
  if (tor.filter) return;
  const pps = Cc["@mozilla.org/network/protocol-proxy-service;1"].getService(Ci.nsIProtocolProxyService);
  // Tor arrêté : adresse à laquelle Windows refuse toujours de se connecter, donc un échec.
  const closed = torProxy("0.0.0.0", 1);
  tor.filter = {
    QueryInterface: ChromeUtils.generateQI(["nsIProtocolProxyChannelFilter"]),
    applyFilter(channel, defaultProxy, callback) {
      callback.onProxyFilterResult(tor.active && isPrivateChannel(channel) ? tor.proxy || closed : defaultProxy);
    },
  };
  pps.registerChannelFilter(tor.filter, 0);
  // Firefox ignore ce filtre pour localhost et la liste « Pas de proxy pour » : dernier contrôle
  // avant la connexion, tout ce qui ne passe pas par notre Tor est annulé.
  Services.obs.addObserver((subject) => {
    if (!tor.active) return;
    const channel = subject.QueryInterface(Ci.nsIHttpChannel);
    if (!isPrivateChannel(channel)) return;
    const used = channel.QueryInterface(Ci.nsIProxiedChannel).proxyInfo;
    const own = [tor.proxy, closed].some((p) => p && used && used.type === p.type && used.host === p.host && used.port === p.port);
    if (!own) channel.cancel(Cr.NS_ERROR_PROXY_CONNECTION_REFUSED);
  }, "http-on-modify-request");
}

// Un dossier par profil : deux tor.exe ne peuvent pas partager le même. L'ancien dossier commun
// est repris par le premier profil qui ouvre Tor, pour garder ses relais d'entrée.
async function torDataDir() {
  const data = PathUtils.join(Services.dirsvc.get("ProfLD", Ci.nsIFile).path, "tor");
  const old = PathUtils.join(Services.dirsvc.get("LocalAppData", Ci.nsIFile).path, "PouleyPwolu", "Tor");
  if (!(await IOUtils.exists(data)) && (await IOUtils.exists(old))) {
    try {
      // Verrou impossible à supprimer : un tor.exe s'en sert encore, on n'y touche pas.
      await IOUtils.remove(PathUtils.join(old, "lock"), { ignoreAbsent: true });
      await IOUtils.move(old, data);
    } catch (err) {
      console.warn("Tor : ancien dossier laissé en place", err);
    }
  }
  await IOUtils.makeDirectory(data, { createAncestors: true });
  return data;
}

// Choix du pont : gardé dans les préférences de ce profil, jamais envoyé ni synchronisé.
function savedBridges() {
  try {
    const { mode, custom } = JSON.parse(Services.prefs.getStringPref("pouleypwolu.tor.bridges", "{}"));
    return { mode: ponts().MODES.includes(mode) ? mode : "direct", custom: String(custom || "") };
  } catch {
    return { mode: "direct", custom: "" };
  }
}
function ponts() {
  return ChromeUtils.importESModule("resource://builtin-addons/pouleypwolu/experiments/ponts.sys.mjs");
}
async function torBridgeArgs() {
  const { mode, custom } = savedBridges();
  if (mode === "direct") return [];
  const dir = PathUtils.parent(torExe());
  if (!(await IOUtils.exists(PathUtils.join(dir, "lyrebird.exe")))) {
    throw new Error("lyrebird.exe est absent : les ponts ne peuvent pas démarrer. Réinstalle PouleyPwolu, ou vérifie que ton antivirus ne l'a pas supprimé.");
  }
  return ponts().bridgeArgs(mode, custom, await IOUtils.readJSON(PathUtils.join(dir, "pt_config.json")));
}

// Journal de tor.exe → phrase affichée sur la page Tor.
const PT_FAILURE = /Managed proxy .*(terminated|failed|died|could not)|Could not launch managed proxy|Failed to start process/i;
function torFailure(log) {
  if (PT_FAILURE.test(log)) {
    return "Le programme des ponts (lyrebird.exe) s'est arrêté. Vérifie ton antivirus, puis réessaie.";
  }
  if (/another Tor process is running/i.test(log)) {
    return "Tor tourne déjà pour ce profil. Ferme l'autre PouleyPwolu, ou attends quelques secondes, puis réessaie.";
  }
  if (/Could not bind|Failed to bind/i.test(log)) {
    return "Windows n'a pas laissé Tor ouvrir un port local. Vérifie ton antivirus ou ton pare-feu, puis réessaie.";
  }
  if (/permission denied|Couldn't (create|access).*director/i.test(log)) {
    return "Tor ne peut pas écrire dans son dossier. Vérifie l'espace disque et ton antivirus, puis réessaie.";
  }
  return "Tor s'est arrêté avant d'être connecté. Réessaie ; si ça continue, vérifie ton antivirus.";
}

async function startTor() {
  if (tor.state === "ready") return;
  if (tor.starting) return tor.starting;
  tor.starting = (async () => {
    const exe = torExe();
    if (!(await IOUtils.exists(exe))) {
      throw new Error("tor.exe est absent. Réinstalle PouleyPwolu, ou vérifie que ton antivirus ne l'a pas supprimé.");
    }
    registerTorFilter();
    tor.state = "starting";
    tor.progress = 0;
    tor.error = "";
    const bridges = await torBridgeArgs();
    const data = await torDataDir();
    const { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
    const proc = await Subprocess.call({
      command: exe,
      arguments: [
        "--SocksPort", "127.0.0.1:auto",
        "--DataDirectory", data,
        "--ClientOnly", "1",
        "--AvoidDiskWrites", "1",
        "--DormantCanceledByStartup", "1",
        "--Log", "notice stdout",
        // Tor s'arrête tout seul si PouleyPwolu se ferme ou plante.
        "--__OwningControllerProcess", String(Services.appinfo.processID),
        ...bridges,
      ],
      workdir: PathUtils.parent(exe), // lyrebird.exe s'y trouve
      stderr: "stdout",
    });
    tor.proc = proc;
    let done;
    const settled = new Promise((resolve) => { done = resolve; });
    (async () => {
      let buffer = "";
      let problems = "";
      for (;;) {
        const chunk = await proc.stdout.readString().catch(() => "");
        if (!chunk) break;
        buffer += chunk;
        let nl;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          if (tor.proc !== proc) continue;
          const port = /\[notice\] Socks listener listening on port (\d+)\./.exec(line);
          if (port) tor.proxy = torProxy("127.0.0.1", Number(port[1]));
          const m = /Bootstrapped (\d+)%/.exec(line);
          if (m) {
            tor.progress = Number(m[1]);
            if (tor.progress >= 100 && tor.proxy) { tor.state = "ready"; done(); }
          }
          if (/\[(warn|err)\]/.test(line)) problems = (problems + line + "\n").slice(-4000);
          // Sans son transport, Tor attendrait pour toujours.
          if (bridges.length && tor.state !== "ready" && PT_FAILURE.test(line)) proc.kill(0).catch(() => {});
        }
      }
      if (tor.proc === proc) {
        if (tor.state !== "ready") {
          tor.error = torFailure(problems);
          console.warn("Tor arrêté :\n" + problems);
        }
        resetTor();
      }
      done();
    })();
    await settled;
    if (tor.proc !== proc || tor.state !== "ready") throw new Error(tor.error || "Connexion à Tor annulée.");
  })().catch((err) => {
    if (!tor.proc) resetTor();
    throw err;
  }).finally(() => { tor.starting = null; });
  return tor.starting;
}

// tor.active ne change pas ici : si Tor plante, ses fenêtres restent coupées du réseau.
function resetTor() {
  tor.proc = null;
  tor.proxy = null;
  tor.state = "off";
  tor.progress = 0;
}

async function stopTor() {
  tor.active = false;
  const proc = tor.proc;
  resetTor();
  if (proc) await proc.kill(2000).catch(() => {});
}

function torWindows() {
  return browserWindows().filter((w) => w.document.documentElement.hasAttribute("pouley-tor"));
}

function hwndOf(win) {
  return win.docShell.treeOwner.QueryInterface(Ci.nsIBaseWindow).nativeHandle;
}

// DuckDuckGo par défaut, en fenêtre normale comme privée (une seule fois : si l'utilisateur
// change ensuite de moteur dans les réglages de Firefox, on n'y touche plus).
async function setDefaultSearch() {
  if (Services.prefs.getBoolPref("pouleypwolu.search.set", false)) return;
  const { SearchService } = ChromeUtils.importESModule("moz-src:///toolkit/components/search/SearchService.sys.mjs");
  await SearchService.init();
  const ddg = SearchService.getEngineByName("DuckDuckGo");
  if (!ddg) return;
  await SearchService.setDefault(ddg, SearchService.CHANGE_REASON.USER);
  await SearchService.setDefaultPrivate(ddg, SearchService.CHANGE_REASON.USER);
  Services.prefs.setBoolPref("pouleypwolu.search.set", true);
}

// ── Langue du navigateur ────────────────────────────────────────────────────
// Langue des menus (paquets de langue de Mozilla fournis dans distribution\extensions) et
// langue annoncée aux sites (Accept-Language : Google répond alors dans cette langue).
const ACCEPT_LANGUAGES = {
  fr: "fr-FR, fr, en-US, en",
  "en-US": "en-US, en",
  "es-ES": "es-ES, es, en-US, en",
  de: "de-DE, de, en-US, en",
  it: "it-IT, it, en-US, en",
  "pt-BR": "pt-BR, pt, en-US, en",
  nl: "nl-NL, nl, en-US, en",
  ar: "ar, en-US, en",
};

async function ensureLangpack(code) {
  if (code === "en-US" || Services.locale.availableLocales.includes(code)) return true;
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const file = Services.dirsvc.get("XREAppDist", Ci.nsIFile);
  file.append("extensions");
  file.append(`langpack-${code}@firefox.mozilla.org.xpi`);
  if (!file.exists()) return false;
  const install = await AddonManager.getInstallForFile(file);
  await install.install();
  return Services.locale.availableLocales.includes(code);
}

// Au démarrage : un paquet de langue fourni (distribution\extensions) plus récent que
// celui du profil est installé par-dessus. Firefox ne le fait que si son numéro de build
// change, pas quand seul le paquet de PouleyPwolu est mis à jour.
async function syncLangpacks() {
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const dir = Services.dirsvc.get("XREAppDist", Ci.nsIFile);
  dir.append("extensions");
  if (!dir.exists()) return;
  let replaced = false;
  for (const file of dir.directoryEntries) {
    const m = /^(langpack-.+@firefox\.mozilla\.org)\.xpi$/.exec(file.leafName);
    if (!m) continue;
    const install = await AddonManager.getInstallForFile(file);
    if (!install || !install.addon) continue;
    const current = await AddonManager.getAddonByID(m[1]);
    if (current && Services.vc.compare(install.addon.version, current.version) <= 0) continue;
    await install.install();
    replaced = true;
  }
  // Le cache de démarrage garde les textes déjà traduits (titre « Mozilla Firefox ») :
  // on l'invalide pour que le prochain démarrage prenne la nouvelle marque.
  if (replaced) Services.obs.notifyObservers(null, "startupcache-invalidate");
}

async function setLanguage(code) {
  if (!ACCEPT_LANGUAGES[code]) throw new Error(`Langue inconnue : ${code}`);
  const ok = await ensureLangpack(code);
  if (ok) Services.locale.requestedLocales = code === "en-US" ? ["en-US"] : [code, "en-US"];
  Services.prefs.setStringPref("intl.accept_languages", ACCEPT_LANGUAGES[code]);
  return { menus: ok, appLocale: Services.locale.appLocaleAsBCP47 };
}

// Zones de déplacement de la fenêtre : la page de la barre indique où elle est vide (haut de
// la barre, entre les boutons) ; on y pose des zones invisibles de la fenêtre du navigateur
// qui se comportent comme une vraie barre de titre Windows (glisser vers un autre écran,
// double-clic pour agrandir, ancrage Aero Snap).
function setDragRegions(win, rects, where) {
  const doc = win.document;
  // Barre en haut : zones posées
  // par-dessus, à la position de la barre dans la fenêtre.
  if (where === "top") {
    for (const old of doc.querySelectorAll(".pouley-drag-top")) old.remove();
    const bar = doc.getElementById("pouley-topbar");
    if (!bar) return;
    const base = bar.getBoundingClientRect();
    for (const r of rects) {
      if (!(r.width > 4 && r.height > 4)) continue;
      const zone = doc.createXULElement("box");
      zone.className = "pouley-drag-top";
      zone.style.left = `${Math.round(base.x + r.x)}px`;
      zone.style.top = `${Math.round(base.y + r.y)}px`;
      zone.style.width = `${Math.round(r.width)}px`;
      zone.style.height = `${Math.round(r.height)}px`;
      bar.parentNode.appendChild(zone);
    }
    return;
  }
  const box = doc.getElementById("pouley-sidebox");
  if (!box) return;
  for (const old of box.querySelectorAll(".pouley-drag")) old.remove();
  const browser = doc.getElementById("pouley-sidebar");
  const offset = browser ? browser.getBoundingClientRect() : { x: 0, y: 0 };
  const base = box.getBoundingClientRect();
  for (const r of rects) {
    if (!(r.width > 4 && r.height > 4)) continue;
    const zone = doc.createXULElement("box");
    zone.className = "pouley-drag";
    zone.style.left = `${Math.round(offset.x - base.x + r.x)}px`;
    zone.style.top = `${Math.round(offset.y - base.y + r.y)}px`;
    zone.style.width = `${Math.round(r.width)}px`;
    zone.style.height = `${Math.round(r.height)}px`;
    box.appendChild(zone);
  }
}

// Déplacer la fenêtre depuis la barre PouleyPwolu (une page web ne peut pas le faire) :
// Windows reçoit « clic sur la barre de titre », comme le ferait le cadre de la fenêtre.
function startWindowDrag(win) {
  const { ctypes } = ChromeUtils.importESModule("resource://gre/modules/ctypes.sys.mjs");
  const user32 = ctypes.open("user32.dll");
  try {
    const release = user32.declare("ReleaseCapture", ctypes.winapi_abi, ctypes.bool);
    const post = user32.declare("PostMessageW", ctypes.winapi_abi, ctypes.bool,
      ctypes.voidptr_t, ctypes.uint32_t, ctypes.uintptr_t, ctypes.intptr_t);
    const hwnd = ctypes.voidptr_t(ctypes.UInt64(hwndOf(win)));
    release();
    post(hwnd, 0x00a1 /* WM_NCLBUTTONDOWN */, 2 /* HTCAPTION */, 0);
  } finally {
    user32.close();
  }
}

// Superpositions : pages, vidéos détachées, fenêtres des sites (experiments/superpositions.sys.mjs).
const superpositions = () => ChromeUtils.importESModule("resource://builtin-addons/pouleypwolu/experiments/superpositions.sys.mjs");

// La fenêtre d'un onglet sorti du navigateur : la page et sa barre, rien d'autre.
function openFloat(win, { state, rect }) {
  const root = win.document.documentElement;
  root.setAttribute("pouley-float", "true");
  root.removeAttribute("pouley-bar");
  win.document.getElementById("pouley-sidebox")?.replaceChildren();
  lazy.SessionStore.setCustomWindowValue(win, FLOAT_MARK, "1");
  return superpositions().add(win, "page", { state, rect, send: (name) => Services.obs.notifyObservers(win, COMMAND_TOPIC, name) });
}

// Après un redémarrage, Firefox rouvre la superposition comme une fenêtre ordinaire : ses
// onglets reviennent dans le navigateur.
const FLOAT_MARK = "pouley-superposition";
function adoptLostFloat(win, tries = 20) {
  if (win.closed || superpositions().find(win) || !lazy.SessionStore.getCustomWindowValue(win, FLOAT_MARK)) return;
  const home = browserWindows().find((w) => w !== win && !lazy.PrivateBrowsingUtils.isWindowPrivate(w) &&
    !superpositions().find(w) && !lazy.SessionStore.getCustomWindowValue(w, FLOAT_MARK));
  if (!home) {
    if (tries) lazy.setTimeout(() => adoptLostFloat(win, tries - 1), 500);
    else lazy.SessionStore.deleteCustomWindowValue(win, FLOAT_MARK);
    return;
  }
  for (const tab of [...win.gBrowser.tabs]) home.gBrowser.adoptTab(tab, { tabIndex: home.gBrowser.tabs.length });
}

// Aperçu multi-écrans (pages/ecrans.js) : trois vrais navigateurs posés sur les cadres de la page.
// Pas d'iframe : X-Frame-Options et la CSP du site restent intacts.
let screensOpen = 0;
class Screens {
  constructor(host, url, boxes) {
    this.host = host;
    this.sync = true;
    this.uri = Services.io.newURI(url);
    if (!/^https?$/.test(this.uri.scheme)) throw new Error("Adresse refusée");
    const doc = host.ownerDocument;
    this.layer = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
    this.layer.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none";
    const stack = host.parentElement;
    stack.style.position = "relative";
    if (!screensOpen++) {
      const esModuleURI = "resource://builtin-addons/pouleypwolu/experiments/ecrans-acteur.sys.mjs";
      ChromeUtils.registerWindowActor("PouleyEcrans", {
        messageManagerGroups: ["pouley-ecrans"], safeForUntrustedWebProcess: true,
        parent: { esModuleURI }, child: { esModuleURI, events: { scroll: { capture: true } } },
      });
    }
    this.views = boxes.map(() => {
      const b = doc.createXULElement("browser");
      for (const [k, v] of Object.entries({ type: "content", remote: "true", remoteType: "web", maychangeremoteness: "true",
        messagemanagergroup: "pouley-ecrans", disableglobalhistory: "true", nodefaultsrc: "true" })) b.setAttribute(k, v);
      if (host.hasAttribute("usercontextid")) b.setAttribute("usercontextid", host.getAttribute("usercontextid"));
      b.style.cssText = "position:absolute;transform-origin:0 0;pointer-events:auto;background:#fff";
      b.addEventListener("DidChangeBrowserRemoteness", () => this.narrow(b));
      b.pouleyScroll = (y) => {
        if (!this.sync) return;
        for (const other of this.views) {
          if (other !== b) try { other.browsingContext.currentWindowGlobal.getActor("PouleyEcrans").sendAsyncMessage("scroll", y); } catch {}
        }
      };
      return b;
    });
    this.layer.append(...this.views);
    stack.append(this.layer);
    this.place(boxes);
    this.load();
  }
  place(boxes) {
    const zoom = this.host.fullZoom || 1;
    this.views.forEach((b, i) => {
      const box = boxes[i];
      Object.assign(b.style, { left: box.left * zoom + "px", top: box.top * zoom + "px", width: box.width + "px", height: box.height + "px",
        transform: `scale(${box.scale * zoom})` });
      this.narrow(b);
    });
  }
  // Téléphone et tablette : la balise viewport du site compte, comme dans le mode adaptatif.
  narrow(b) {
    const on = parseInt(b.style.width) < 1100;
    if (b.browsingContext && b.browsingContext.inRDMPane !== on) b.browsingContext.inRDMPane = on;
  }
  load() {
    // Comme une visite directe du site : ses cookies habituels, pas d'historique.
    const { originAttributes } = this.host.contentPrincipal;
    const triggeringPrincipal = Services.scriptSecurityManager.createContentPrincipal(this.uri, originAttributes);
    for (const b of this.views) b.fixupAndLoadURIString(this.uri.spec, { triggeringPrincipal });
  }
  async capture() {
    const shots = await Promise.all(this.views.map((b) => b.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, "rgb(255,255,255)")));
    const gap = 40;
    const canvas = this.host.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    canvas.width = shots.reduce((n, s) => n + s.width + gap, gap);
    canvas.height = Math.max(...shots.map((s) => s.height)) + gap * 2 + 30;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#111113";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = "600 22px system-ui";
    let x = gap;
    shots.forEach((s, i) => {
      ctx.fillStyle = "#c9c9d0";
      ctx.fillText(`${parseInt(this.views[i].style.width)} px`, x, gap + 12);
      ctx.drawImage(s, x, gap + 30);
      x += s.width + gap;
      s.close();
    });
    return canvas.toDataURL("image/png");
  }
  close() {
    if (!this.layer) return;
    this.layer.remove();
    this.layer = null;
    this.views = [];
    if (!--screensOpen) ChromeUtils.unregisterWindowActor("PouleyEcrans");
  }
}

this.pouleyPrivate = class extends ExtensionAPI {
  onShutdown() {}

  getAPI(context) {
    const { extension } = context;
    const tabManager = extension.tabManager;
    let errorWatch = null;
    context.callOnClose({ close() { errorWatch?.stop(); } });
    let screens = null;
    context.callOnClose({ close() { screens?.close(); } });

    // Chaque nouvelle fenêtre reçoit la barre PouleyPwolu.
    const onWindow = {
      observe(subject, topic) {
        if (topic !== "browser-delayed-startup-finished") return;
        prepareWindow(subject);
        if (topic === "browser-delayed-startup-finished") lazy.setTimeout(() => adoptLostFloat(subject), 1500);
      },
    };

    return {
      pouleyPrivate: {
        onBrowserCommand: new ExtensionCommon.EventManager({
          context,
          name: "pouleyPrivate.onBrowserCommand",
          register(fire) {
            const observer = (win, topic, name) => {
              let id = -1;
              try { id = extension.windowManager.getWrapper(win).id; } catch {}
              fire.async(name, id);
            };
            Services.obs.addObserver(observer, COMMAND_TOPIC);
            return () => Services.obs.removeObserver(observer, COMMAND_TOPIC);
          },
        }).api(),

        // chrome.tabs ne donne pas l'historique. Écouteur à part de celui des scènes réseau :
        // celui-là ignore les changements dans la page (pushState, ancres) et la fenêtre flottante.
        onHistoryState: new ExtensionCommon.EventManager({
          context,
          name: "pouleyPrivate.onHistoryState",
          register(fire) {
            let active = true;
            const sent = new WeakMap(); // <browser> -> dernier état envoyé
            const send = (browser) => {
              // Ce moteur n'a plus browser.ownerGlobal.
              const tab = active && browser.ownerDocument?.defaultView?.gBrowser?.getTabForBrowser(browser);
              if (!tab || tab.closing) return;
              const { canGoBack, canGoForward } = historyState(tab);
              const key = `${canGoBack},${canGoForward}`;
              if (sent.get(browser) === key) return;
              sent.set(browser, key);
              const id = tabManager.getWrapper(tab)?.id;
              if (id != null) fire.async(id, canGoBack, canGoForward);
            };
            // L'index de l'historique peut suivre l'adresse d'un tour : relu au tour suivant
            // et en fin de chargement. Une valeur inchangée n'est pas renvoyée.
            const check = (browser) => { send(browser); lazy.setTimeout(() => send(browser), 0); };
            const { STATE_STOP, STATE_IS_WINDOW } = Ci.nsIWebProgressListener;
            const progress = {
              onLocationChange: (browser) => check(browser),
              onStateChange(browser, webProgress, request, flags) {
                if (webProgress.isTopLevel && flags & STATE_STOP && flags & STATE_IS_WINDOW) check(browser);
              },
            };
            // Toutes les fenêtres, flottante comprise ; pas les privées, absentes de la barre.
            const watch = (win) => {
              if (!lazy.PrivateBrowsingUtils.isWindowPrivate(win)) win.gBrowser?.addTabsProgressListener(progress);
            };
            for (const win of browserWindows()) if (win.gBrowserInit?.delayedStartupFinished) watch(win);
            Services.obs.addObserver(watch, "browser-delayed-startup-finished");
            return () => {
              active = false;
              Services.obs.removeObserver(watch, "browser-delayed-startup-finished");
              for (const win of browserWindows()) win.gBrowser?.removeTabsProgressListener(progress);
            };
          },
        }).api(),

        async toggleAssistant(windowId, url) {
          const win = oneWindow(context, windowId);
          if (!win.document.documentElement.hasAttribute("pouley-bar") || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) return false;
          const sc = win.SidebarController;
          if (!sc?.sidebars.get("viewGenaiChatSidebar")?.visible) return false;
          if (sc.isOpen && sc.currentID === "viewGenaiChatSidebar") {
            sc.hide();
            return true;
          }
          if (!Services.io.newURI(url).schemeIs("https")) return false;
          Services.prefs.setStringPref("browser.ml.chat.provider", url);
          await sc.show("viewGenaiChatSidebar");
          return sc.currentID === "viewGenaiChatSidebar";
        },

        async setBrowsingOptions(autoPip, compactLinks, quietRequests) {
          const prefs = Services.prefs;
          const defaults = prefs.getDefaultBranch("");
          defaults.setIntPref("permissions.default.desktop-notification", quietRequests ? 2 : 0);
          defaults.setBoolPref("media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled", autoPip);
          defaults.setIntPref("browser.link.open_newwindow.override.external", compactLinks ? 2 : -1);
          prefs.setBoolPref("pouleypwolu.compactLinks", compactLinks);
        },

        // Requête native sur la boucle locale uniquement. L’origine d’une page
        // d’extension ne fait pas partie des origines web acceptées par Ollama.
        async localChat(model, prompt) {
          if (localGeneration || prompt.length > 12000 || !model || /cloud/i.test(model))
            throw new Error("Génération indisponible");
          const win = anyWindow();
          const controller = localGeneration = new win.AbortController();
          const timeout = win.setTimeout(() => controller.abort(), 300000);
          const endpoint = "http://127.0.0.1:11434/api/";
          const options = { signal: controller.signal, credentials: "omit", redirect: "error", cache: "no-store" };
          try {
            const tags = await win.fetch(endpoint + "tags", options);
            if (!tags.ok || !(await tags.json()).models.some(m => m.name === model && m.size > 0 && !m.remote_model && !m.remote_host))
              throw new Error("Modèle absent");
            const response = await win.fetch(endpoint + "chat", {
              ...options, method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }],
                stream: false, keep_alive: 0, options: { num_ctx: 4096, num_predict: 1536 } }),
            });
            if (!response.ok) throw new Error("Ollama indisponible");
            const answer = (await response.json()).message?.content?.trim();
            if (!answer) throw new Error("Réponse vide");
            return answer.slice(0, 32000);
          } finally {
            win.clearTimeout(timeout);
            localGeneration = null;
          }
        },

        async stopLocalChat() { localGeneration?.abort(); },

        async mcpPath() {
          return PathUtils.join(Services.dirsvc.get("GreBinD", Ci.nsIFile).path, "pouleypwolu-mcp.mjs");
        },

        async shareProject(client, text) {
          if (!["codex", "claude"].includes(client) || text.length > 12000 ||
              Services.prefs.getBoolPref("pouleypwolu.mcp", false)) throw new Error("Partage indisponible");
          const dir = sharedDir();
          const file = PathUtils.join(dir, "projet-" + client + ".json");
          if (!text) {
            await IOUtils.remove(file, { ignoreAbsent: true });
            return;
          }
          await IOUtils.makeDirectory(dir, { createAncestors: true });
          const expires = Date.now() + 3600000;
          await IOUtils.writeJSON(file, { text, expires }, { tmpPath: file + ".tmp" });
          expireProject(file).catch(() => {});
          return expires;
        },

        async getAccessLog() {
          const dir = auditDir();
          if (!await IOUtils.exists(dir)) return [];
          const files = (await IOUtils.getChildren(dir)).filter(f => /^(mcp|gecko)-\d{4}-\d{2}\.jsonl$/.test(PathUtils.filename(f)));
          const entries = [];
          for (const file of files) {
            const size = (await IOUtils.stat(file)).size;
            const data = await IOUtils.read(file, { offset: Math.max(0, size - 256000) });
            for (const row of decode(data).split("\n")) {
              if (row) try { entries.push(JSON.parse(row)); } catch {}
            }
          }
          return entries.sort((a, b) => String(b.time).localeCompare(String(a.time))).slice(0, 500);
        },

        async isSecurePage(tabId, url) {
          const b = tabManager.get(tabId).nativeTab.linkedBrowser;
          return b.currentURI?.spec === url && b.documentURI?.scheme === "https" &&
            !!(b.securityUI?.state & Ci.nsIWebProgressListener.STATE_IS_SECURE);
        },

        async finishNetworkScene(id, retry, auto) {
          networkScene(id)?.finish(retry, auto);
        },

        async probeNetworkScene(id) {
          return networkScene(id)?.probe() ?? { up: false, auto: false };
        },

        // Un seul échange local à la demande. Aucune commande ne vient de la page web.
        async spotifySession(action) {
          if (extension.id !== ADDON_ID || Services.appinfo.OS !== "WINNT" ||
              Services.prefs.getBoolPref("pouleypwolu.mcp", false) ||
              !["state", "toggle", "next", "prev"].includes(action)) return "";
          const win = anyWindow();
          const source = await win.fetch(extension.baseURI.resolve("data/system-media.ps1"));
          if (!source.ok) return "";
          const { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
          const proc = await Subprocess.call({
            command: PathUtils.join(Services.dirsvc.get("SysD", Ci.nsIFile).path, "WindowsPowerShell", "v1.0", "powershell.exe"),
            arguments: ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "& {\n" + await source.text() + "\n} spotify-only"],
            stderr: "pipe",
          });
          const timer = win.setTimeout(() => proc.kill(), 6500);
          try {
            await proc.stdin.write(action + "\nquit\n");
            await proc.stdin.close();
            let output = "", chunk;
            while ((chunk = await proc.stdout.readString())) output += chunk;
            return output.trim();
          } finally {
            win.clearTimeout(timer);
            await proc.kill();
          }
        },

        async isMcpSession() {
          return Services.prefs.getBoolPref("pouleypwolu.mcp", false);
        },

        async init() {
          const FILES = "internal:fileSchemeAllowed";
          if (extension.id !== ADDON_ID) throw new context.cloneScope.Error("Réservé à PouleyPwolu");
          // Manifest V3 : Firefox n'accorde pas d'office l'accès aux sites ; l'extension
          // intégrée en a besoin pour son bouclier, son inspecteur et ses raccourcis.
          try {
            const origins = extension.manifest.host_permissions || [];
            const missing = origins.filter((o) => !extension.allowedOrigins.subsumes(new MatchPattern(o === "<all_urls>" ? "*://*/*" : o)));
            if (missing.length) {
              await lazy.ExtensionPermissions.add(extension.id, { permissions: [], origins }, extension);
            }
            // Fichiers de l'ordinateur (visionneuse JSON, raccourcis, stylo) : Firefox demande un
            // accord de plus, que l'utilisateur ne peut pas donner à une extension intégrée.
            if (!extension.hasPermission(FILES)) {
              await lazy.ExtensionPermissions.add(extension.id, { permissions: [FILES], origins: [] }, extension);
            }
            loadSheet();
            if (!Services.prefs.getBoolPref("pouleypwolu.mcp", false)) {
              for (const client of ["claude", "codex"]) expireProject(PathUtils.join(sharedDir(), "projet-" + client + ".json")).catch(() => {});
            }
            // addons.mozilla.org ne propose « Ajouter » qu'à un navigateur dont l'identité
            // contient « Firefox/ » (sinon : « Télécharger Firefox »). Réglage par défaut
            // (engine/prefs) appliqué aussi ici, pour les moteurs compilés avant lui.
            Services.prefs.getDefaultBranch("").setBoolPref("general.useragent.compatMode.firefox", true);
            Services.prefs.getDefaultBranch("").setBoolPref("sidebar.openTabsPanel.enabled", true);
            for (const win of browserWindows()) prepareWindow(win);
            superpositions().watchVideos();
            setDefaultSearch().catch(() => {});
            syncLangpacks().catch((err) => dump(`[PouleyPwolu] langues : ${err}\n`));
            Services.obs.addObserver(onWindow, "browser-delayed-startup-finished");
            const topics = ["passwordmgr-storage-changed", "passwordmgr-crypto-login", "passwordmgr-crypto-loginCanceled"];
            if (Services.prefs.getBoolPref("pouleypwolu.mcp", false)) topics.push("passwordmgr-form-submission-detected");
            const onLogin = (subject, topic, data) => {
              const action = topic === "passwordmgr-storage-changed" ? data : topic;
              if (/^[a-zA-Z-]+$/.test(action)) auditLogin(action).catch(() => {});
            };
            for (const topic of topics) Services.obs.addObserver(onLogin, topic);
            context.callOnClose({ close() {
              for (const topic of topics) Services.obs.removeObserver(onLogin, topic);
              Services.obs.removeObserver(onWindow, "browser-delayed-startup-finished");
            } });
            return true;
          } catch (err) {
            // Message lisible côté extension (sinon Firefox le remplace par « unexpected error »).
            dump(`[PouleyPwolu] init : ${err}\n${err && err.stack}\n`);
            throw new ExtensionUtils.ExtensionError(String(err && err.message || err));
          }
        },

        async setSidebar(windowId, open) {
          loadSheet();
          for (const win of windowsFor(context, windowId)) await showSidebar(win, extension, open);
        },

        async setSidebarLayout(windowId, right, width) {
          // La barre latérale de Firefox est du même côté dans toutes les fenêtres.
          Services.prefs.setBoolPref("sidebar.position_start", !right);
          const win = oneWindow(context, windowId);
          await whenReady(win);
          if (lazy.PrivateBrowsingUtils.isWindowPrivate(win)) return;
          installNavigation(win);
          const box = win.document.getElementById("pouley-sidebox");
          if (box) {
            box.style.setProperty("--pouley-sidebar-width", `${width}px`);
          }
        },

        async setTopBar(windowId, on, height) {
          loadSheet();
          const win = oneWindow(context, windowId);
          await whenReady(win);
          await setTopBar(win, extension, on, height);
        },

        async setLanguage(code) {
          try {
            return await setLanguage(code);
          } catch (err) {
            throw new ExtensionUtils.ExtensionError(String(err && err.message || err));
          }
        },

        async openNest(windowId, id, rect, options) {
          return openNest(oneWindow(context, windowId), extension, id, rect, options);
        },

        async sizeNest(id, height) { sizeNest(id, height); },

        async closeNest() { closeNest(); },

        async setDragRegions(windowId, rects, where) {
          setDragRegions(oneWindow(context, windowId), rects || [], where || "sidebar");
        },

        async startWindowDrag(windowId) {
          startWindowDrag(oneWindow(context, windowId));
        },

        async focusPage(windowId) {
          const win = oneWindow(context, windowId);
          win.gBrowser.selectedBrowser.focus();
        },

        // Une superposition : open { state, rect }, set { opacity, through, simple… }, state.
        async float(windowId, task, data = {}) {
          const win = oneWindow(context, windowId);
          const s = task === "open" ? openFloat(win, data) : superpositions().find(win);
          if (!s) return null;
          if (task === "set") {
            const { simple, ...rest } = data;
            if (simple !== undefined) s.simple = simple;
            s.f.set(rest);
            superpositions().render(s);
          }
          const { opacity, quiet, through, front } = s.f;
          // Dans une disposition, la place n'est pas celle qu'on a choisie : on ne la retient pas.
          const rect = superpositions().currentLayout() === "libre" ? { rect: s.f.rect() } : {};
          return { ...rect, opacity, quiet, through, front };
        },

        // Toutes à la fois : list, arrange (disposition), minimize, restore, dock.
        async floats(task, name) {
          const m = superpositions();
          if (task === "arrange") m.arrange(name);
          if (task === "minimize") m.minimizeAll();
          if (task === "restore") m.restoreAll();
          if (task === "dock") m.dockAll();
          return { layout: m.currentLayout(), list: m.all().map((s) => ({ kind: s.kind, title: s.title(), minimized: s.f.minimized })) };
        },

        async setWindowMaterial(material) {
          // Mica (Windows 11) : le fond de la fenêtre laisse voir le bureau, teinté.
          Services.prefs.setBoolPref("widget.windows.mica", material !== "none");
          Services.prefs.setIntPref("widget.windows.mica.toplevel-backdrop", material === "acrylic" ? 3 : 2);
        },

        async getDefaultBrowser() {
          try {
            const shell = Cc["@mozilla.org/browser/shell-service;1"].getService(Ci.nsIShellService);
            return shell.isDefaultBrowser(false, false) ? "default" : "available";
          } catch {
            return null;
          }
        },

        async setDefaultBrowser() {
          try {
            const shell = Cc["@mozilla.org/browser/shell-service;1"].getService(Ci.nsIShellService);
            shell.setDefaultBrowser(false);
            return shell.isDefaultBrowser(false, false) ? "default" : "available";
          } catch {
            return null;
          }
        },

        async canRest(tabId) {
          const tab = tabManager.get(tabId).nativeTab;
          const browser = tab.linkedBrowser;
          return !!browser && !tab.selected && !tab.pinned && !tab.closing && !tab.undiscardable &&
            !tab.splitview && !tab.pictureinpicture && !tab.soundPlaying && !tab.hasAttribute("sharing") &&
            !tab.hasAttribute("busy") && !browser.browsingContext?.currentWindowGlobal?.hasActivePeerConnections?.();
        },

        async getHistoryState(tabId) {
          return historyState(tabManager.get(tabId).nativeTab);
        },

        async getMemoryInfo() {
          const sys = Services.sysinfo;
          const capacity = sys.getProperty("memsize");
          let available = capacity;
          try {
            // Windows : mémoire physique disponible, comme chrome.system.memory.
            const { ctypes } = ChromeUtils.importESModule("resource://gre/modules/ctypes.sys.mjs");
            const kernel = ctypes.open("kernel32.dll");
            const MEMORYSTATUSEX = new ctypes.StructType("MEMORYSTATUSEX", [
              { dwLength: ctypes.uint32_t }, { dwMemoryLoad: ctypes.uint32_t },
              { ullTotalPhys: ctypes.uint64_t }, { ullAvailPhys: ctypes.uint64_t },
              { ullTotalPageFile: ctypes.uint64_t }, { ullAvailPageFile: ctypes.uint64_t },
              { ullTotalVirtual: ctypes.uint64_t }, { ullAvailVirtual: ctypes.uint64_t },
              { ullAvailExtendedVirtual: ctypes.uint64_t },
            ]);
            const fn = kernel.declare("GlobalMemoryStatusEx", ctypes.winapi_abi, ctypes.bool, MEMORYSTATUSEX.ptr);
            const st = new MEMORYSTATUSEX();
            st.dwLength = MEMORYSTATUSEX.size;
            if (fn(st.address())) available = Number(st.ullAvailPhys.toString());
            kernel.close();
          } catch {}
          return { capacity, availableCapacity: available };
        },

        async setClearOnExit(on) {
          Services.prefs.setBoolPref("privacy.sanitize.sanitizeOnShutdown", on);
          Services.prefs.setBoolPref("privacy.clearOnShutdown_v2.cookiesAndStorage", on);
        },

        // Question posée par la fenêtre : elle marche aussi depuis la palette, qui se ferme.
        async confirm(windowId, title, text, okLabel) {
          const { prompt } = Services;
          const flags = prompt.BUTTON_POS_0 * prompt.BUTTON_TITLE_IS_STRING +
            prompt.BUTTON_POS_1 * prompt.BUTTON_TITLE_CANCEL + prompt.BUTTON_POS_1_DEFAULT;
          const answer = await prompt.asyncConfirmEx(oneWindow(context, windowId).browsingContext,
            prompt.MODAL_TYPE_INTERNAL_WINDOW, title, text, flags, okLabel, null, null, null, false);
          return answer.get("buttonNumClicked") === 0;
        },

        // Rapport de bug (core/rapport.js) : erreurs JavaScript d'un seul onglet, entre ces deux
        // appels. L'acteur n'existe que pendant ce temps et n'écoute que cet onglet.
        async watchErrors(tabId) {
          errorWatch?.stop();
          const { browserId } = tabManager.get(tabId).browser;
          const errors = [];
          const seen = (subject) => {
            const e = subject.wrappedJSObject;
            if (e.browserId === browserId && errors.length < 200) errors.push({ text: e.text, source: e.source, line: e.line });
          };
          const esModuleURI = "resource://builtin-addons/pouleypwolu/experiments/rapport-acteur.sys.mjs";
          Services.ppmm.sharedData.set("pouley:rapport", browserId);
          Services.ppmm.sharedData.flush();
          Services.obs.addObserver(seen, "pouley-rapport-erreur");
          ChromeUtils.registerWindowActor("PouleyRapport", {
            allFrames: true, safeForUntrustedWebProcess: true, matches: ["http://*/*", "https://*/*"],
            parent: { esModuleURI }, child: { esModuleURI, events: { DOMWindowCreated: {} } },
          });
          errorWatch = { errors, stop() {
            errorWatch = null;
            Services.obs.removeObserver(seen, "pouley-rapport-erreur");
            ChromeUtils.unregisterWindowActor("PouleyRapport");
            Services.ppmm.sharedData.delete("pouley:rapport");
          } };
        },
        async stopErrors() {
          const errors = errorWatch?.errors || [];
          errorWatch?.stop();
          const build = Number(Services.sysinfo.getProperty("build", 0));
          return { errors, system: `Windows ${build >= 22000 ? 11 : 10} (${build})` };
        },

        async togglePhone(tabId) {
          const tab = tabManager.get(tabId).nativeTab;
          for (const [name, size] of [["width", 390], ["height", 844]]) {
            const pref = "devtools.responsive.viewport." + name;
            if (!Services.prefs.prefHasUserValue(pref)) Services.prefs.setIntPref(pref, size);
          }
          const { require } = ChromeUtils.importESModule("resource://devtools/shared/loader/Loader.sys.mjs");
          await require("devtools/client/responsive/manager").toggle(tab.documentGlobal, tab, { trigger: "menu" });
        },

        // Services d'IA (experiments/services.sys.mjs). L'erreur revient en clair : Firefox
        // remplacerait son code par « An unexpected error occurred ».
        async services(task, data) {
          const { services } = ChromeUtils.importESModule("resource://builtin-addons/pouleypwolu/experiments/services.sys.mjs");
          try { return { value: (await services(task, data, anyWindow())) ?? null }; }
          catch (e) { if (!e.code) console.error("[services]", e); return { error: typeof e.code === "string" ? e.code : "invalid" }; }
        },

        // Traduction sur l'ordinateur (experiments/traduction.sys.mjs).
        async translation(task, data, tabId) {
          const { translation } = ChromeUtils.importESModule("resource://builtin-addons/pouleypwolu/experiments/traduction.sys.mjs");
          try { return { value: (await translation(task, data, tabId == null ? null : tabManager.get(tabId).browser)) ?? null }; }
          catch (e) { if (!e.code) console.error("[traduction]", e); return { error: typeof e.code === "string" ? e.code : "failed" }; }
        },

        async player(windowId, task, data) {
          if (task === "open") openPlayer(oneWindow(context, windowId), extension, data);
          else if (task === "close") closePlayer();
          else if (task === "size") sizePlayer(Number(data.height) || 0);
          else Cc["@mozilla.org/uriloader/external-protocol-service;1"].getService(Ci.nsIExternalProtocolService)
            .getProtocolHandlerInfo("ms-settings").launchWithURI(Services.io.newURI("ms-settings:speech"));
        },

        // Photo d'un rectangle du document, même hors de l'écran. Renvoie un PNG.
        async snapshot(tabId, rect) {
          const { browser } = tabManager.get(tabId);
          const win = browser.ownerDocument.defaultView;
          // Un canvas ne dépasse pas 16 384 px de côté : au-delà, l'image est réduite.
          const scale = Math.min(rect.dpr, 16000 / rect.width, 16000 / rect.height);
          const bmp = await browser.browsingContext.currentWindowGlobal.drawSnapshot(
            new win.DOMRect(rect.x, rect.y, rect.width, rect.height), scale, "rgb(255,255,255)");
          const canvas = win.document.createElementNS(HTML_NS, "canvas");
          canvas.width = bmp.width;
          canvas.height = bmp.height;
          canvas.getContext("2d").drawImage(bmp, 0, 0);
          bmp.close();
          return canvas.toDataURL("image/png");
        },

        // Appelé par pages/ecrans.js seulement : les vues vivent et meurent avec cette page.
        async screens(task, data) {
          if (task === "open") {
            if (!context.xulBrowser || !context.uri.filePath.endsWith("/pages/ecrans.html")) throw new ExtensionUtils.ExtensionError("Page refusée");
            screens?.close();
            screens = new Screens(context.xulBrowser, data.url, data.boxes);
          } else if (task === "close") {
            screens?.close();
            screens = null;
          } else if (screens) {
            if (task === "sync") screens.sync = !!data.on;
            if (task === "place") screens.place(data.boxes);
            if (task === "reload") screens.load();
            if (task === "capture") return screens.capture();
          }
        },

        async clearSiteCache(tabId, origin) {
          const principal = sitePrincipal(tabManager.get(tabId).nativeTab, origin);
          await clearData((done) => Services.clearData.deleteDataFromPrincipal(principal, true, siteCaches(), done));
        },

        async clearSiteData(tabId, origin) {
          const principal = sitePrincipal(tabManager.get(tabId).nativeTab, origin);
          // Stockage d'abord : un service worker encore actif pourrait reposer des cookies.
          await clearData((done) => Services.clearData.deleteDataFromPrincipal(principal, true,
            Ci.nsIClearDataService.CLEAR_DOM_QUOTA | siteCaches(), done));
          removeSiteCookies(principal);
        },

        async clearAllSiteData() {
          const C = Ci.nsIClearDataService;
          await clearData((done) => Services.clearData.deleteData(C.CLEAR_COOKIES | C.CLEAR_DOM_QUOTA | siteCaches(), done));
        },

        async openDevtools(tabId) {
          await lazy.DevToolsShim.showToolboxForTab(tabManager.get(tabId).nativeTab);
        },

        async getJavascript(origin) {
          if (!origin) return true;
          const principal = Services.scriptSecurityManager.createContentPrincipalFromOrigin(origin);
          return Services.perms.testExactPermissionFromPrincipal(principal, "pouley-javascript") !== Services.perms.DENY_ACTION;
        },

        async setJavascript(origin, allow) {
          if (!origin) return;
          const principal = Services.scriptSecurityManager.createContentPrincipalFromOrigin(origin);
          if (allow) Services.perms.removeFromPrincipal(principal, "pouley-javascript");
          else Services.perms.addFromPrincipal(principal, "pouley-javascript", Services.perms.DENY_ACTION);
          // Firefox n'a pas de réglage JavaScript par site : on l'applique aux onglets
          // de ce site (et à ceux qui y naviguent, voir content/raccourcis.js).
          for (const win of browserWindows()) {
            for (const tab of win.gBrowser.tabs) {
              const b = tab.linkedBrowser;
              let o = "";
              try { o = b.currentURI.prePath; } catch {}
              if (o === origin && b.browsingContext) {
                b.browsingContext.allowJavascript = allow;
                b.reload();
              }
            }
          }
        },

        async openInternal({ url, windowId, tabId, active }) {
          if (url === "about:logins") await auditLogin("openLogins").catch(() => {});
          const principal = Services.scriptSecurityManager.getSystemPrincipal();
          if (tabId != null) {
            const tab = tabManager.get(tabId).nativeTab;
            tab.linkedBrowser.fixupAndLoadURIString(url, { triggeringPrincipal: principal });
            if (active !== false) tab.documentGlobal.gBrowser.selectedTab = tab;
            return tabId;
          }
          const win = windowId != null ? oneWindow(context, windowId) : Services.wm.getMostRecentWindow(BROWSER_WINDOW);
          const tab = win.gBrowser.addTab(url, { triggeringPrincipal: principal, inBackground: active === false });
          if (active !== false) win.gBrowser.selectedTab = tab;
          return tabManager.getWrapper(tab).id;
        },

        async getFavicon(pageUrl, size) {
          try {
            const favicon = await lazy.PlacesUtils.favicons.getFaviconForPage(Services.io.newURI(pageUrl), size || 32);
            return favicon ? favicon.dataURI.spec : "";
          } catch {
            return "";
          }
        },

        async getExtensionPanel(windowId) {
          return openExtensionPanel(oneWindow(context, windowId));
        },

        async closeExtensionPanel(windowId) {
          const win = oneWindow(context, windowId);
          if (openExtensionPanel(win)) await win.SidebarController.hide();
        },

        async runExtensionAction({ extensionId, windowId }) {
          return runAction(oneWindow(context, windowId), extensionId);
        },

        async createSplit(tabIds) {
          const tabs = tabIds.map((id) => tabManager.get(id).nativeTab);
          const gBrowser = tabs[0].documentGlobal.gBrowser;
          if (tabs.length === 3) {
            const [a, b, c] = tabs;
            const view = a.splitview;
            if (!view || b.splitview !== view || view.tabs.length !== 2 || c.pinned || c.splitview || c.documentGlobal !== a.documentGlobal)
              throw new context.cloneScope.Error("Choisis un onglet non épinglé de la même fenêtre.");
            view.addTabs([c]);
            gBrowser.selectedTab = c;
            return view.splitViewId;
          }
          const view = gBrowser.addTabSplitView(tabs, { insertBefore: tabs[0] });
          if (!view) throw new context.cloneScope.Error("Vue côte à côte impossible");
          gBrowser.selectedTab = tabs[0];
          return view.splitViewId;
        },

        async unsplit(splitViewId) {
          for (const win of browserWindows()) {
            for (const view of win.document.querySelectorAll("tab-split-view-wrapper")) {
              if (view.splitViewId === splitViewId) view.unsplitTabs();
            }
          }
        },

        // ── Fenêtre Tor
        // Contenu d'un fichier téléchargé, pour le lecteur. Seulement un fichier de la liste des
        // téléchargements, dans un format que le lecteur ouvre.
        async readDownload(path) {
          const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
          const list = await (await Downloads.getList(Downloads.ALL)).getAll();
          if (!list.some((d) => d.succeeded && d.target.path === path) || !/\.(pdf|docx|docm|dotx|xlsx|xlsm|odt|ott|ods|rtf|csv|tsv|txt|md|markdown|log)$/i.test(path)) throw new ExtensionError("Fichier non autorisé.");
          const { size } = await IOUtils.stat(path).catch(() => { throw new ExtensionError("Ce fichier n’est plus sur l’ordinateur."); });
          if (size > 200e6) throw new ExtensionError("Ce fichier dépasse 200 Mo.");
          return (await IOUtils.read(path)).buffer;
        },

        async torStatus() {
          return { state: tor.state, progress: tor.progress, error: tor.error, windows: torWindows().length };
        },

        async getTorBridges() {
          return savedBridges();
        },

        async setTorBridges({ mode, custom }) {
          try {
            if (mode === "custom") ponts().parseBridges(custom);
          } catch (err) {
            throw new ExtensionUtils.ExtensionError(err.message);
          }
          Services.prefs.setStringPref("pouleypwolu.tor.bridges", JSON.stringify({ mode, custom }));
        },

        async openTorWindow() {
          // Sans ExtensionError, la page ne recevrait que « An unexpected error occurred ».
          await startTor().catch((err) => {
            throw new ExtensionUtils.ExtensionError(String(err && err.message || err));
          });
          tor.active = true;
          const opener = Services.wm.getMostRecentWindow(BROWSER_WINDOW);
          const win = opener.OpenBrowserWindow({ private: true });
          await new Promise((resolve) => win.addEventListener("load", resolve, { once: true }));
          win.document.documentElement.setAttribute("pouley-tor", "true");
          // Page d'accueil Tor de PouleyPwolu à la place de celle de Firefox.
          await whenReady(win);
          win.gBrowser.selectedBrowser.fixupAndLoadURIString(extension.baseURI.resolve("pages/tor-accueil.html"), {
            triggeringPrincipal: extension.principal,
          });
          // Dernière fenêtre Tor fermée : Tor s'arrête et les fenêtres privées repassent en direct.
          win.addEventListener("unload", () => {
            Services.tm.dispatchToMainThread(() => { if (!torWindows().length) stopTor(); });
          }, { once: true });
          return context.extension.windowManager.getWrapper(win).id;
        },

        async stopTor() {
          for (const win of torWindows()) win.close();
          await stopTor();
        },

        async getMigrationState() {
          const dir = MIGRATION_DIR();
          const manifestPath = PathUtils.join(dir, "manifest.json");
          if (!(await IOUtils.exists(manifestPath))) return "";
          const manifest = await IOUtils.readJSON(manifestPath);
          if (manifest.importe) return "";
          const key = dpapiUnprotect(await IOUtils.read(PathUtils.join(dir, "cle.dpapi")));
          try {
            const state = await unseal(await IOUtils.read(PathUtils.join(dir, manifest.etat || "etat.bin")), key, "pouley-migration-etat");
            if (manifest.motsDePasse) {
              const file = PathUtils.join(dir, manifest.motsDePasse);
              const csv = decode(await unseal(await IOUtils.read(file), key, "pouley-migration-mdp"));
              const { LoginHelper } = ChromeUtils.importESModule("resource://gre/modules/LoginHelper.sys.mjs");
              const logins = parseCsv(csv).filter((l) => l.origin && l.password).map((l) => {
                let origin = l.origin;
                try { origin = new (anyWindow().URL)(l.origin).origin; } catch {}
                return { origin, formActionOrigin: origin, httpRealm: null, username: l.username || "", password: l.password, usernameElement: "", passwordElement: "" };
              });
              if (logins.length) await LoginHelper.maybeImportLogins(logins);
              // Les mots de passe déchiffrables ne restent pas sur le disque.
              await IOUtils.write(file, new Uint8Array((await IOUtils.stat(file)).size));
              await IOUtils.remove(file);
            }
            return decode(state);
          } finally {
            key.fill(0);
          }
        },

        async canAutoUpdate(currentVersion) {
          if (Services.prefs.getBoolPref("pouleypwolu.mcp", false) || !installedCopy()) return false;
          cleanOldUpdates(currentVersion).catch(() => {});
          return true;
        },

        prepareUpdate(url, sha256, version) {
          return prepareUpdate(url, sha256, version);
        },

        // Installe tout de suite : l'installateur attend la fermeture puis rouvre PouleyPwolu.
        async installUpdateNow() {
          if (!pendingUpdate.file) throw new Error("Aucune mise à jour prête.");
          launchInstaller(["/S"]);
          lazy.setTimeout(() => Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit), 300);
        },

        async markMigrationImported() {
          const manifestPath = PathUtils.join(MIGRATION_DIR(), "manifest.json");
          if (!(await IOUtils.exists(manifestPath))) return;
          const manifest = await IOUtils.readJSON(manifestPath);
          manifest.importe = new Date().toISOString();
          await IOUtils.writeJSON(manifestPath, manifest);
        },

        async getExtensionBadges(windowId) {
          const win = oneWindow(context, windowId);
          const tab = win.gBrowser.selectedTab;
          const global = lazy.ExtensionParent.apiManager.global;
          const out = [];
          if (!global.browserActionFor) return out;
          for (const policy of WebExtensionPolicy.getActiveExtensions()) {
            const ext = policy.extension;
            if (!ext || ext.id === ADDON_ID) continue;
            const action = global.browserActionFor(ext);
            if (!action) continue;
            const text = action.action.getProperty(tab, "badgeText") || "";
            if (!text) continue;
            const c = action.action.getProperty(tab, "badgeBackgroundColor");
            const color = Array.isArray(c) ? `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(c[3] ?? 255) / 255})` : "";
            out.push({ extensionId: ext.id, text, color });
          }
          return out;
        },

      },
    };
  }
};
