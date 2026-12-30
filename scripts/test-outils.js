// Exécuté par test-outils.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyToolsTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const main = win.gBrowser.selectedBrowser;
  let where = null; // renvoie le contexte où se trouve le champ testé
  const sent = [];
  const spy = subject => sent.push(subject.QueryInterface(Ci.nsIHttpChannel).URI.spec);
  Services.obs.addObserver(spy, 'http-on-modify-request');
  try {
    const utils = {
      window: win, document: win.document, navigator: win.navigator, KeyboardEvent: win.KeyboardEvent,
      Ci, Cc, ChromeUtils, _EU_Ci: Ci, _EU_Cc: Cc, _EU_ChromeUtils: ChromeUtils, _EU_Cu: Cu, _EU_OS: 'win',
    };
    Services.scriptloader.loadSubScript('resource://builtin-addons/pouleypwolu/EventUtils.js', utils);
    // Lecture et frappe dans la page de l'extension, par un acteur du test.
    const read = async (task, arg) => {
      const bc = where();
      if (!bc) return null;
      const actor = bc.currentWindowGlobal.getActor('PouleyToolsTest');
      return actor.sendQuery('run', { task, arg });
    };
    ChromeUtils.registerWindowActor('PouleyToolsTest', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/test-acteur.sys.mjs' },
    });
    const until = async (label, condition, tries = 160) => {
      let last;
      for (let i = 0; i < tries; i++) {
        try { last = await condition(); if (last) return last; } catch (error) { last = error; }
        await wait(50);
      }
      throw new Error(label + ' | ' + last + ' | ' + JSON.stringify(await read('state').catch(String)));
    };
    const load = url => main.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    const clip = () => {
      const t = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable);
      t.init(null); t.addDataFlavor('text/plain');
      Services.clipboard.getData(t, Ci.nsIClipboard.kGlobalClipboard);
      const out = {}; t.getTransferData('text/plain', out);
      return out.value.QueryInterface(Ci.nsISupportsString).data;
    };
    const type = text => read('type', text);
    const enter = mods => read('enter', mods || {});
    const shot = async name => {
      await wait(350);
      const bmp = await win.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'rgb(17,17,19)');
      const canvas = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
      canvas.width = bmp.width; canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await IOUtils.write(PathUtils.join(PathUtils.profileDir, 'captures', name + '.png'), new Uint8Array(await blob.arrayBuffer()));
    };
    const b64 = o => win.btoa(JSON.stringify(o)).replace(/=+$/, '');
    const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'secret-pouley', role: 'admin', exp: 4102444800 })}.c2ln`;

    win.resizeTo(1200, 800);
    load('__SITE__');
    await until('Page', () => main.contentTitle === 'PAGE');
    await wait(500);

    // Palette, par-dessus une page web.
    const frame = () => main.browsingContext.children.find(c => c.currentWindowGlobal?.documentURI.spec.includes('panel=palette'));
    const open = async () => {
      Services.obs.notifyObservers(win, COMMAND_TOPIC, 'new-tab');
      where = frame;
      await until('Palette', async () => (await read('state'))?.ready);
    };
    await open();
    await type('=');
    await until('Liste des outils', async () => (await read('state')).rows.length === 9);
    await shot('palette-liste');
    await type('=jwt ' + token);
    await until('Jeton lu', async () => { const s = await read('state'); return /secret-pouley/.test(s.rows[0]) && /Signature non vérifiée/.test(s.rows[0]) && s.rows.length === 3; });
    await shot('palette-jwt');
    await type('=b64d %%');
    await until('Erreur lisible', async () => /pas du Base64 valide/.test((await read('state')).rows[0]));
    for (const mods of [{}, { shiftKey: true }, { altKey: true }, { ctrlKey: true }]) await enter(mods);
    await wait(500);
    if (!frame() || win.gBrowser.tabs.length > 2) throw new Error('Une erreur ne doit rien ouvrir');
    await type('=uuid');
    const uuid = await until('UUID', async () => /[0-9a-f-]{36}/.exec((await read('state')).rows[0])?.[0]);
    await enter();
    await until('UUID affiché = UUID copié', () => clip() === uuid);
    await until('Palette fermée', () => !frame());

    // Nouvel onglet : même outils sous le champ.
    const policy = WebExtensionPolicy.getByID(ADDON_ID);
    load(policy.getURL('pages/newtab.html'));
    where = () => main.browsingContext;
    await until('Nouvel onglet', async () => (await read('state'))?.ready && main.currentURI.spec.endsWith('newtab.html'));
    await wait(400);
    await type('=couleur #FFE100');
    await until('Couleur', async () => (await read('state')).rows.length === 4);
    // Gecko fait la même conversion : référence indépendante de notre calcul.
    const probe = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'span');
    win.document.documentElement.append(probe);
    probe.style.color = 'oklch(from #FFE100 l c h)';
    const gecko = win.getComputedStyle(probe).color.match(/[\d.]+/g).map(Number);
    probe.remove();
    const ours = (await read('state')).rows[3].match(/oklch\(([\d.]+)% ([\d.]+) ([\d.]+)/).slice(1).map(Number);
    if (Math.abs(gecko[0] * 100 - ours[0]) > 0.1 || Math.abs(gecko[1] - ours[1]) > 0.001 || Math.abs(gecko[2] - ours[2]) > 0.2) throw new Error('OKLCH ' + gecko + ' / ' + ours);
    await shot('onglet-couleur');
    await enter();
    await until('Couleur copiée', () => clip() === '#FFE100');
    await type('=jwt' + token);
    await until('Jeton sans espace', async () => /secret-pouley/.test((await read('state')).rows[0]));
    await shot('onglet-jwt');
    await enter({ shiftKey: true });
    await wait(500);
    if (!main.currentURI.spec.endsWith('newtab.html')) throw new Error('Jeton parti vers ' + main.currentURI.prePath);
    await type('poule');
    await until('Retour à la recherche', async () => !(await read('state')).rows.length);
    const leak = sent.find(url => /=jwt|%3Djwt|eyJ|b64d|uuid|FFE100/i.test(url));
    if (leak) throw new Error('Saisie envoyée : ' + leak);
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.obs.removeObserver(spy, 'http-on-modify-request');
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 2500);
globalThis.pouleyToolsTest = true;
