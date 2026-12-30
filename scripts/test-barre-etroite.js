// Exécuté par test-barre-etroite.py dans la fenêtre Gecko de la copie de test uniquement.
win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  try {
    const bar = () => doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar');
    const now = () => JSON.parse(bar().contentTitle);
    const until = async (label, condition, tries = 160) => {
      for (let i = 0; i < tries; i++) {
        try { if (condition()) return; } catch {}
        await wait(50);
      }
      throw new Error(label + ' | ' + bar()?.contentTitle);
    };
    const send = name => Services.obs.notifyObservers(win, COMMAND_TOPIC, name);
    const shot = async name => {
      const bmp = await win.browsingContext.currentWindowGlobal.drawSnapshot(null, 1.5, 'rgb(17,17,19)');
      const canvas = doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
      const right = bar().getBoundingClientRect().left > 200;
      canvas.width = Math.min(bmp.width, 1100); canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, right ? canvas.width - bmp.width : 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await IOUtils.write(PathUtils.join(PathUtils.profileDir, 'captures', name + '.png'), new Uint8Array(await blob.arrayBuffer()));
    };
    const faults = [];
    const check = (ok, text) => { if (!ok) faults.push(text); };

    win.gBrowser.selectedBrowser.fixupAndLoadURIString('PAGE_URL', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    await until('Page et faux onglets', () => now().host?.startsWith('tableau-de-bord') && now().favs === 8);
    // 1366 × 768 à 100 % et 1920 × 1080 à 150 % (1280 × 720 en pixels CSS).
    for (const [w, h] of [[1366, 768], [1280, 720]]) {
      win.resizeTo(w, h);
      for (const side of [200, 264, 380]) {
        send('test-w' + side);
        await until('Largeur ' + side, () => Math.abs(now().width - side) <= 12 && Math.abs(now().height - win.innerHeight) <= 24);
        await wait(300);
        const s = now();
        const at = `${w}x${h} barre ${side}`;
        console.log(`POULEY_BARRE ${at} : adresse ${Math.round(s.room)}/${Math.round(s.label)}/${Math.round(s.whole)} px, ${s.perRow} favoris par rangée, ${s.tabs} onglets visibles, ${s.overlap} superposés`);
        check(!s.overlap, at + ' : onglet sous « Nouvel onglet »');
        check(s.room >= s.label, at + ' : début du domaine coupé');
        check(side === 200 || s.perRow >= 6, at + ' : moins de six favoris par rangée');
        check(s.favs === 8 && !s.favOut && !s.wide, at + ' : favori ou bouton hors de la barre');
        await shot(`${w}x${h}-${side}`);
      }
    }
    if (faults.length) throw new Error(faults.join(' ; '));

    const utils = {
      window: win, document: doc, navigator: win.navigator, KeyboardEvent: win.KeyboardEvent,
      Ci, Cc, ChromeUtils, _EU_Ci: Ci, _EU_Cc: Cc, _EU_ChromeUtils: ChromeUtils, _EU_Cu: Cu, _EU_OS: 'win',
    };
    Services.scriptloader.loadSubScript('resource://builtin-addons/pouleypwolu/EventUtils.js', utils);
    const at = ([x, y], event = {}) => {
      const host = bar().getBoundingClientRect();
      utils.synthesizeMouseAtPoint(host.left + x, host.top + y, event, win);
    };
    send('test-w264');
    await until('Largeur 264', () => Math.abs(now().width - 264) <= 12);

    // Les outils cachés restent dans le menu « … ».
    at(now().more);
    await until('Menu', () => ['Écrire', 'Masquer', 'Superposition', 'Côte à côte'].every(t => now().menu.some(m => m.includes(t))));
    if (now().menuWide) throw new Error('Texte coupé dans le menu');
    await shot('menu');
    utils.synthesizeKey('KEY_Escape', {}, win);
    await until('Menu fermé', () => !now().menu.length);

    // Flèche des Nids : cachée au repos, visible dès que le clavier y arrive.
    at(now().fold, { type: 'mousemove' });
    await until('Flèche cachée', () => Number(now().chevron) === 0);
    const count = now().tabs;
    at(now().fold);
    await until('Favoris repliés', () => now().favs === 0 && now().tabs > count);
    await shot('replie');
    at(now().fold);
    await until('Favoris affichés', () => now().favs === 8);
    utils.synthesizeKey('KEY_Tab', {}, win);
    utils.synthesizeKey('KEY_Tab', {}, win);
    await until('Flèche au clavier', () => now().focus === 'nest-trigger' && Number(now().chevron) === 1);
    await shot('clavier');

    for (const [side, theme] of [['right', 'light'], ['top', 'nads']]) {
      send('test-' + side);
      send('test-' + theme);
      await until('Barre ' + side, () => now().side === side && now().favs === 8);
      await wait(500);
      if (now().overlap && side !== 'top') throw new Error('Onglets superposés, barre ' + side);
      await shot(side);
    }
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 2500);
