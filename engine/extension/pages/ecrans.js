// Aperçu multi-écrans : cette page dessine les cadres, le moteur pose les vraies vues dedans
// (pouleyPrivate.screens). Elles disparaissent avec la page.
const P = (globalThis.browser && browser.pouleyPrivate) || chrome.pouleyPrivate;
const $ = (id) => document.getElementById(id);
const url = URL.parse(new URLSearchParams(location.search).get('u') || '');
const GAP = 20;
const HEAD = 34;
const clamp = (n) => Math.min(3840, Math.max(240, Math.round(n) || 390));
const heightOf = (w) => (w < 600 ? 844 : w < 1100 ? 1180 : 900);

if (!url || !/^https?:$/.test(url.protocol)) {
  $('views').append(Object.assign(document.createElement('p'), { textContent: 'Ouvre un site, puis « Aperçu multi-écrans » dans la palette.' }));
  for (const id of ['reload', 'shot']) $(id).disabled = true;
} else {
  const say = (text) => { $('status').textContent = text; clearTimeout(say.t); say.t = setTimeout(() => { $('status').textContent = ''; }, 3000); };
  $('site').textContent = url.host;
  document.title = 'Écrans : ' + url.host;
  const { ecrans } = await chrome.storage.local.get('ecrans');
  const widths = Array.isArray(ecrans) && ecrans.length === 3 ? ecrans.map(clamp) : [390, 820, 1440];
  const views = widths.map((w, i) => {
    const el = Object.assign(document.createElement('section'), { className: 'view' });
    const label = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'number', min: 240, max: 3840, value: w });
    input.setAttribute('aria-label', `Largeur de la vue ${i + 1}, en pixels`);
    const size = document.createElement('span');
    const box = Object.assign(document.createElement('div'), { className: 'box' });
    input.onchange = () => {
      widths[i] = clamp(input.value);
      input.value = widths[i];
      chrome.storage.local.set({ ecrans: widths });
      place();
    };
    label.append(input, size);
    el.append(label, box);
    $('views').append(el);
    return { el, size, box };
  });

  // Une seule échelle pour les trois : les proportions entre écrans restent vraies.
  function boxes() {
    const css = getComputedStyle($('views'));
    const room = $('views').clientWidth - parseFloat(css.paddingLeft) * 2 - GAP * (widths.length - 1);
    const tall = $('views').clientHeight - parseFloat(css.paddingTop) - HEAD;
    const least = 96; // place de l'étiquette d'une vue étroite
    const fits = (s) => widths.reduce((n, w) => n + Math.max(least, w * s), 0) <= room && Math.max(...widths.map(heightOf)) * s <= tall;
    let scale = 1;
    while (scale > 0.05 && !fits(scale)) scale -= 0.005;
    views.forEach(({ el, size, box }, i) => {
      const [w, h] = [widths[i], heightOf(widths[i])];
      el.style.width = Math.max(least, w * scale) + 'px';
      box.style.width = w * scale + 'px';
      box.style.height = h * scale + 'px';
      size.textContent = `× ${h}`;
    });
    return views.map(({ box }, i) => {
      const r = box.getBoundingClientRect();
      return { left: r.left, top: r.top, width: widths[i], height: heightOf(widths[i]), scale };
    });
  }
  const place = () => P.screens('place', { boxes: boxes() });

  await document.fonts.ready;
  await P.screens('open', { url: url.href, boxes: boxes() });
  addEventListener('resize', place);
  addEventListener('pagehide', () => P.screens('close', {}));
  $('sync').onchange = () => P.screens('sync', { on: $('sync').checked });
  $('reload').onclick = () => P.screens('reload', {});
  $('shot').onclick = async () => {
    $('shot').disabled = true;
    try {
      const href = await P.screens('capture', {});
      Object.assign(document.createElement('a'), { href, download: `ecrans-${url.hostname}.png` }).click();
      say('Image enregistrée');
    } catch { say('Capture impossible'); }
    $('shot').disabled = false;
  };
}
document.documentElement.dataset.ready = '1';
