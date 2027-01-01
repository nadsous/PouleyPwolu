// Vue simplifiée de la superposition : seulement la vidéo ou l'article. On ne déplace rien et
// on n'enlève rien : une feuille de style cache le reste, et la retirer rend la page intacte.
(() => {
  const MARK = 'data-pouley-simple';
  const style = document.getElementById('pouley-simple');
  if (style) {
    style.remove();
    for (const e of document.querySelectorAll(`[${MARK}]`)) e.removeAttribute(MARK);
    return 'off';
  }
  const area = (e) => { const r = e.getBoundingClientRect(); return r.width * r.height; };
  const videos = [...document.querySelectorAll('video')].filter((v) => area(v) > 40000).sort((a, b) => (a.paused - b.paused) || area(b) - area(a));
  const article = self.PouleyArticle.find(document);
  // Une vidéo en lecture, ou la grande vidéo d'une page sans article.
  const video = videos.find((v) => !v.paused) || (!article && videos[0]) || null;
  const target = video || article;
  if (!target) return 'none';
  target.setAttribute(MARK, 'cible');
  for (let e = target.parentElement; e; e = e.parentElement) e.setAttribute(MARK, 'chemin');
  const sheet = document.createElement('style');
  sheet.id = 'pouley-simple';
  sheet.textContent = `
    [${MARK}="chemin"] > :not([${MARK}]) { display: none !important; }
    [${MARK}="chemin"] { display: block !important; position: static !important; transform: none !important; filter: none !important; contain: none !important;
      width: auto !important; max-width: none !important; min-width: 0 !important; margin: 0 !important; padding: 0 !important; border: 0 !important; overflow: visible !important; }
    ${video ? `html[${MARK}] { overflow: hidden !important; background: #000 !important; }
      [${MARK}="cible"] { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important;
        margin: 0 !important; transform: none !important; object-fit: contain !important; background: #000 !important; z-index: 2147483646 !important; }`
    : `[${MARK}="cible"] { width: auto !important; max-width: 68ch !important; margin: 0 auto !important; padding: 44px 18px 32px !important; float: none !important; }
      [${MARK}="cible"] :is(nav, aside, footer, form, [role="complementary"], [role="navigation"]) { display: none !important; }
      [${MARK}="cible"] :is(img, video, table, pre) { max-width: 100% !important; height: auto; overflow: auto; }`}`;
  document.head.append(sheet);
  return 'on';
})();
