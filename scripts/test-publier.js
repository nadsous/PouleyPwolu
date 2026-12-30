// Exécuté par test-publier.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyPubTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const tabs = win.gBrowser;
  const main = tabs.selectedBrowser;
  try {
    ChromeUtils.registerWindowActor('PouleyPubTest', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/test-acteur.sys.mjs' },
    });
    const panel = name => () => tabs.selectedBrowser.browsingContext.children.find(c => c.currentWindowGlobal?.documentURI.spec.includes(name));
    const ask = async (where, task, sel, value) => where().currentWindowGlobal.getActor('PouleyPubTest').sendQuery('run', { task, sel, value });
    const text = (where, sel) => ask(where, 'text', sel);
    const until = async (label, condition, tries = 140) => {
      let last;
      for (let i = 0; i < tries; i++) {
        try { last = await condition(); if (last) return last; } catch (error) { last = error; }
        await wait(50);
      }
      throw new Error(label + ' | ' + last + ' | ' + tabs.selectedBrowser.currentURI.spec);
    };
    const shot = async name => {
      await wait(350);
      const bmp = await win.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'rgb(17,17,19)');
      const canvas = doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
      canvas.width = bmp.width; canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await IOUtils.write(PathUtils.join(PathUtils.profileDir, 'captures', name + '.png'), new Uint8Array(await blob.arrayBuffer()));
    };
    const load = (browser, url) => browser.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    const command = name => Services.obs.notifyObservers(win, COMMAND_TOPIC, name);
    win.resizeTo(1200, 860);
    const audit = panel('panel=inspector');
    const list = sel => text(audit, sel);
    const start = async path => {
      load(main, '__SITE__' + path);
      await until('Page', () => main.currentURI.spec === '__SITE__' + path && main.contentTitle.startsWith('Page'));
      await wait(500);
      command('test-publier');
      await until('Bouton', async () => (await list('.audit .btn.primary'))[0] === 'Contrôler cette page');
      if ((await list('.audit-row')).length) throw new Error('Contrôle lancé sans demande');
      await ask(audit, 'click', '.audit .btn.primary');
      await until('Résultat', async () => (await list('.audit-ok li')).length);
    };
    const expect = (label, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(label + ' : ' + JSON.stringify(got)); };

    await start('/');
    expect('À corriger', await list('.audit-row.fix b'), ['Langue de la page absente', 'Image sans attribut alt', 'Champ sans nom', 'Bouton vide', 'Lien vide',
      'Contraste insuffisant', 'Description absente', 'Image de partage sans adresse complète']);
    expect('À vérifier', await list('.audit-row.check b'), ['Champ nommé seulement par son texte d’exemple', 'Niveau de titre sauté', 'Contraste à juger à l’œil',
      'Page masquée des moteurs de recherche (noindex)', 'Adresse canonique vers un autre site', 'Adresse localhost oubliée']);
    if (!(await list('.audit-row.fix small')).includes('2,3 pour 4,5 demandé : #aaaaaa sur #ffffff · « Texte trop clair »')) throw new Error('Contraste : ' + await list('.audit-row.fix small'));
    if ((await list('.audit-row.check small')).find(t => /dégradé/.test(t)) !== '2 textes sur une image, un dégradé ou un bloc superposé') throw new Error('Doutes');
    await shot('fautive');
    await ask(audit, 'click', 'button.audit-row.fix');
    const mark = () => text(() => main.browsingContext, '#pouley-repere');
    await until('Repère', async () => (await mark()).length === 1);
    await shot('repere');
    await until('Repère effacé', async () => !(await mark()).length);

    await ask(audit, 'click', '.row-actions .btn', 'Tester 4 liens du site');
    await until('Liens', async () => (await list('.audit-row b')).includes('Lien cassé (404)') && (await list('.audit-row b')).includes('Lien à ouvrir à la main (405)'));
    await ask(audit, 'click', '.row-actions .btn', 'Copier en Markdown');
    await until('Copie', async () => (await text(audit, '.toast')).some(t => /Markdown/.test(t)));
    const t = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable);
    t.init(null); t.addDataFlavor('text/plain');
    Services.clipboard.getData(t, Ci.nsIClipboard.kGlobalClipboard);
    const out = {}; t.getTransferData('text/plain', out);
    const md = out.value.QueryInterface(Ci.nsISupportsString).data;
    if (!/^# Contrôle de Page fautive/.test(md) || !/## À corriger \(9\)/.test(md) || !/\\<input id="nu"\\>/.test(md)) throw new Error('Markdown : ' + md.slice(0, 900));

    await start('/propre');
    expect('Page propre', await list('.audit-row b'), []);
    await shot('propre');
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 3000);
globalThis.pouleyPubTest = true;
