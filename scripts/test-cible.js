await t.load('/cartes');
// Dernière image remise au presse-papiers ou enregistrée : interceptée dans le fond.
await t.back(() => {
  window.shots = [];
  chrome.downloads.download = async (o) => { window.shots.push(o); return 1; };
});
const where = (id) => t.page((i) => { const e = document.getElementById(i); const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, id);
const picking = () => t.page(() => [...document.documentElement.children].some((e) => e.localName === 'div' && e.style.cursor === 'crosshair'));
const take = async (act, mode = 'element') => {
  const n = await t.back(() => window.shots.length);
  const done = t.cmd('shot.capture', { mode });
  await t.until('Sélecteur affiché', picking);
  await t.wait(200);
  await act();
  await done;
  await t.until('Sélecteur retiré', async () => !await picking());
  return t.back(async (from) => {
    const o = window.shots[from];
    if (!o) return null;
    const bmp = await createImageBitmap(await (await fetch(o.url)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
    c.drawImage(bmp, 0, 0);
    const at = (x, y) => [...c.getImageData(x, y, 1, 1).data];
    return { w: bmp.width, h: bmp.height, coin: at(0, 0), centre: at(bmp.width >> 1, bmp.height >> 1), bas: at(bmp.width >> 1, bmp.height - 3) };
  }, n);
};
const aim = async (id, dx = 6, dy = 30) => { const r = await where(id); t.mouse(r.x + dx, r.y + dy, { type: 'mousemove' }); await t.wait(150); return r; };
const clean = await t.page(() => document.documentElement.outerHTML);

// Carte aux coins arrondis, fond transparent.
let card = await where('carte');
let s = await take(async () => { await aim('carte'); await t.shot('choix-element'); t.key('KEY_Enter'); });
t.ok(s && s.coin[3] === 0, 'Coin transparent : ' + JSON.stringify(s));
t.ok(s.w >= card.w && s.w < card.w + 120, 'Largeur : ' + s.w + ' / ' + card.w);
// Un clic choisit l'élément sans atteindre le bouton du site.
s = await take(async () => { const r = await where('carte'); const b = await t.page(() => { const q = document.querySelector('button').getBoundingClientRect(); return { x: q.left + 5, y: q.top + 5, w: q.width }; }); t.mouse(b.x, b.y, { type: 'mousemove' }); await t.wait(120); t.mouse(b.x, b.y); });
t.ok(s && s.w < 260 && t.main().contentTitle === 'CARTES', 'Le site ne doit pas recevoir le clic : ' + t.main().contentTitle + JSON.stringify(s));
// Flèche haut : le parent. Le bouton devient la carte.
s = await take(async () => { const b = await t.page(() => { const q = document.querySelector('button').getBoundingClientRect(); return { x: q.left + 5, y: q.top + 5 }; }); t.mouse(b.x, b.y + 1, { type: 'mousemove' }); await t.wait(120); t.key('KEY_ArrowUp'); t.key('KEY_Enter'); });
t.ok(s.w >= card.w, 'Parent : ' + s.w);
// Plus grand que l'écran, avec un zoom de 150 %.
win.FullZoom.setZoom(1.5, t.main());
await t.wait(400);
s = await take(async () => { await t.page(() => document.getElementById('grand').scrollIntoView()); await t.wait(200); const r = await where('grand'); t.mouse(200, 200, { type: 'mousemove' }); await t.wait(150); t.key('KEY_Enter'); });
const dpr = await t.page(() => devicePixelRatio);
t.ok(Math.abs(s.h - 2600 * dpr) < 4 && s.bas[2] > 220 && s.bas[0] < 40, `Bloc entier à ${dpr} : ` + JSON.stringify(s));
win.FullZoom.setZoom(1, t.main());
await t.page(() => scrollTo(0, 0));
await t.wait(400);
// Élément collant, puis shadow DOM fermé.
await t.page(() => scrollTo(0, 500));
s = await take(async () => { await t.wait(150); t.mouse(20, 20, { type: 'mousemove' }); await t.wait(150); t.key('KEY_Enter'); });
t.ok(s.w === 200 && s.h === 60 && s.centre[1] > 150 && s.centre[0] < 20, 'Collant : ' + JSON.stringify(s));
await t.page(() => scrollTo(0, 0));
s = await take(async () => { await aim('ombre', 20, 20); t.key('KEY_Enter'); });
t.ok(s.w === 150 && s.h === 50 && s.centre[0] > 150 && s.centre[2] > 150, 'Shadow DOM : ' + JSON.stringify(s));
// Échap : rien.
s = await take(async () => { await aim('carte'); t.key('KEY_Escape'); });
t.ok(s === null, 'Échap annule');
t.ok(await t.page(() => document.documentElement.outerHTML) === clean, 'La page doit rester identique');

// S'inspirer : fiche sans contenu privé, recréée à l'identique.
const before = win.gBrowser.tabs.length;
t.cmd('style.pick').catch(() => {});
await t.until('Sélecteur de la fiche', picking);
await t.wait(200);
await aim('carte');
t.key('KEY_Enter');
await t.until('Page de la fiche', () => win.gBrowser.tabs.length > before && t.main().currentURI.spec.includes('fiche.html') && t.page(() => document.documentElement.dataset.ready === '1'));
const text = await t.page(() => { const out = {}; for (const id of ['t-md', 't-html', 't-css']) { document.getElementById(id).click(); out[id] = document.getElementById('text').textContent; } return out; });
await IOUtils.writeUTF8(PathUtils.join(PathUtils.profileDir, 'captures', 'fiche.md'), text['t-md']);
const all = text['t-md'];
for (const secret of ['Nadir', 'nadir@', 'SECRET', '1234', 'motdepasse', 'abc123', 'photo privée', 'Acheter', 'base64', 'secret']) t.ok(!all.includes(secret), 'La fiche contient « ' + secret + ' »');
t.ok(!/transform: matrix/.test(all), 'La carte ne doit pas être lue pendant le survol');
for (const need of ['border-radius: 24px', ':hover', 'translateY(-4px)', ':active', 'scale(0.97)', '@keyframes pouls', 'max-width: 600px', '`--bleu`', 'Arial', 'rgb(21, 101, 216)']) t.ok(all.includes(need), 'Manque « ' + need + ' » dans :\n' + all.slice(0, 1500));
await t.page(() => { document.getElementById('vars').click(); });
t.ok(/--couleur-1: /.test(await t.page(() => document.getElementById('text').textContent)), 'Variables CSS');
await t.page(() => { document.getElementById('t-md').click(); scrollTo(0, 0); });
await t.shot('fiche');

// Page de connexion : rien n'est lu.
const tabs = win.gBrowser.tabs.length;
await t.load('/login');
await t.cmd('style.pick');
await t.wait(400);
t.ok(!await picking() && win.gBrowser.tabs.length === tabs, 'Une page de mot de passe ne donne rien');
