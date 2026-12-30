// Exécuté par test-lecteur.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyLecteurTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const tabs = win.gBrowser;
  const policy = WebExtensionPolicy.getByID(ADDON_ID);
  try {
    ChromeUtils.registerWindowActor('PouleyLecteurTest', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/test-acteur.sys.mjs' },
    });
    const bar = () => (doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar')).browsingContext;
    const ask = async (where, task, sel, value) => where().currentWindowGlobal.getActor('PouleyLecteurTest').sendQuery('run', { task, sel, value });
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
    const command = name => Services.obs.notifyObservers(win, COMMAND_TOPIC, name);
    win.resizeTo(1200, 860);

    const files = __FILES__;
    const page = () => tabs.selectedBrowser.browsingContext;
    const give = (name, data = files[name]) => ask(page, 'file', null, { name, data });
    const seen = (sel, value) => until(sel + ' = ' + value, async () => (await text(page, sel)).includes(value));

    await until('Barre prête', async () => (await text(bar, '#url-text')).length);
    command('test-lecteur');
    await seen('#title', 'Dépose un document ici');
    await until('Bouton choisi', async () => await ask(page, 'focus') === 'choose');
    await shot('vide');

    await give('carnet.docx');
    await seen('.paper h1', 'Le carnet du poulailler');
    await seen('#name', 'carnet.docx');
    await until('Titre de l’onglet', async () => (await text(bar, '.tab')).some(t => t.includes('carnet.docx')));
    if (await ask(page, 'style', '.paper td[rowspan="2"]', 'borderTopWidth') !== '1px') throw new Error('Tableau sans bordure');
    await shot('word');
    if ((await text(page, '.paper a')).length !== 2) throw new Error('Liens');

    // Clavier : zoom, et Ctrl+S qui n'atteint plus la barre.
    await ask(page, 'key', null, '+');
    await seen('#level', '110 %');
    await ask(page, 'key', null, '0');
    await seen('#level', '100 %');
    if (!await ask(page, 'key', null, 's')) throw new Error('Ctrl+S non repris');
    await wait(300);
    if (!(await text(bar, '.tab')).length) throw new Error('Ctrl+S a masqué la barre');

    // Tableur : une feuille à la fois, en-têtes fixes, onglets au clavier et à la souris.
    await give('ponte.xlsx');
    await seen('.sheet td', '14/03/2026');
    await seen('#sheets button', 'Été');
    if (await ask(page, 'style', '.sheet thead th', 'position') !== 'sticky') throw new Error('En-têtes non fixes');
    await shot('tableur');
    await ask(page, 'click', '#sheets button', 'Été');
    await seen('.sheet td', 'Seule');
    await give('ete.odt');
    await seen('.paper h1', 'Été au poulailler');
    if ((await text(page, '#sheets')).length) throw new Error('Onglets restés');
    await shot('odt');
    await give('lettre.rtf');
    await seen('.paper h1', "L'été au poulailler");
    await shot('rtf');

    command('test-clair');
    await until('Thème clair', async () => await ask(page, 'style', 'body', 'backgroundColor') === 'rgb(233, 233, 236)');
    tabs.selectedBrowser.reload();
    await seen('#title', 'Dépose un document ici');
    await give('note.txt', win.btoa('Un \xe9t\xe9 au poulailler\nDeuxi\xe8me ligne'));
    await until('Texte', async () => (await text(page, '.paper pre'))[0]?.startsWith('Un été au poulailler'));
    await shot('texte-clair');
    await give('ponte.csv');
    await seen('.sheet td', 'Poule "Rousse"');
    await shot('csv-clair');
    await give('inconnu.xyz', win.btoa('abc'));
    await seen('#title', 'Ce format n’est pas encore pris en charge.');
    await seen('#rescue', 'Télécharger');
    await shot('erreur');
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 3000);
globalThis.pouleyLecteurTest = true;
