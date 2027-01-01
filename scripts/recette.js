// Exécuté par scripts/recette.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyRecette) { globalThis.pouleyRecette = true; win.setTimeout(async () => {
  const site = '__SITE__';
  const wait = (ms) => new Promise((resolve) => win.setTimeout(resolve, ms));
  const note = (text) => console.log('POULEY_NOTE ' + text);
  const ok = (value, label) => { if (!value) throw new Error(label); };
  const main = () => win.gBrowser.selectedBrowser;
  const extension = () => WebExtensionPolicy.getByID(ADDON_ID).extension;
  // Exécute fn(...args) dans une page, une page de l'extension ou son fond.
  const run = async (bc, fn, ...args) => {
    const text = await bc.currentWindowGlobal.getActor('PouleyRecette').sendQuery('run', { code: String(fn), args: JSON.stringify(args) });
    const r = JSON.parse(text);
    if (r?.__erreur) throw new Error(r.__erreur);
    return r;
  };
  const page = (fn, ...args) => run(main().browsingContext, fn, ...args);
  const back = (fn, ...args) => run(extension().backgroundContext.xulBrowser.browsingContext, fn, ...args);
  const cmd = (name, arg) => back(async (n, a) => (await T.ready, await T.commands[n](a)) ?? null, name, arg);
  const until = async (label, condition, tries = 160) => {
    let last;
    for (let i = 0; i < tries; i++) {
      try { last = await condition(); if (last) return last; } catch (error) { last = error; }
      await wait(50);
    }
    throw new Error(label + ' | ' + last);
  };
  const load = async (url) => {
    const full = url.startsWith('/') ? site + url : url;
    main().fixupAndLoadURIString(full, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    await until('Chargement de ' + url, () => main().currentURI.spec.startsWith(full.split('#')[0]) && !main().webProgress?.isLoadingDocument);
    await wait(150);
  };
  const shot = async (name, where = win) => {
    await wait(300);
    const bmp = await where.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'rgb(17,17,19)');
    const canvas = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
    canvas.width = bmp.width; canvas.height = bmp.height;
    canvas.getContext('2d').drawImage(bmp, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve));
    await IOUtils.write(PathUtils.join(PathUtils.profileDir, 'captures', name + '.png'), new Uint8Array(await blob.arrayBuffer()));
  };
  const clip = (type = 'text/plain') => {
    const tr = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable);
    tr.init(null); tr.addDataFlavor(type);
    Services.clipboard.getData(tr, Ci.nsIClipboard.kGlobalClipboard);
    const out = {}; tr.getTransferData(type, out);
    return out.value.QueryInterface(Ci.nsISupportsString).data;
  };
  const utils = {
    window: win, document: win.document, navigator: win.navigator, KeyboardEvent: win.KeyboardEvent,
    Ci, Cc, ChromeUtils, _EU_Ci: Ci, _EU_Cc: Cc, _EU_ChromeUtils: ChromeUtils, _EU_Cu: Cu, _EU_OS: 'win',
  };
  Services.scriptloader.loadSubScript('resource://builtin-addons/pouleypwolu/EventUtils.js', utils);
  const key = (k, mods = {}, where = win) => utils.synthesizeKey(k, mods, where);
  // Vrai clic (ou mouvement) de souris, en pixels de la page affichée.
  const mouse = (x, y, event = {}) => {
    const r = main().getBoundingClientRect();
    utils.synthesizeMouseAtPoint(r.left + x, r.top + y, event, win);
  };
  const t = { site, wait, note, ok, main, run, page, back, cmd, until, load, shot, clip, key, mouse, utils, extension };
  try {
    ChromeUtils.registerWindowActor('PouleyRecette', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/recette-acteur.sys.mjs' },
    });
    win.resizeTo(1200, 800);
    await until('Extension prête', () => back(async () => { await T.ready; return true; }));
    await back(() => { T.store.state.onboarded = true; });
    await (async () => {
/* SONDE */
    })();
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.log('POULEY_TEST_ERROR ' + error + '\n' + (error.stack || ''));
  }
  Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
}, 1500); }
