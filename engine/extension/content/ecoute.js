// Lecture à voix haute, côté page : trouve les phrases, surligne celle qui est lue et suit.
// Le surlignage passe par CSS.highlights : le document n'est jamais modifié.
(() => {
  if (self.__pouleyEcoute) return;
  const A = self.PouleyArticle;
  const NAME = 'pouley-ecoute';
  let found = []; // [{ block, start, end }]
  const speak = (t) => A.clean(t.replace(/\[\s*(?:\d+|[a-z]|note \d+|réf\.[^\]]*)\s*\]/gi, '')); // appels de note

  const cut = (blocks) => blocks.flatMap((block) => A.sentences(block.text, block.lang).map((s) => ({ block, ...s })));
  const rangeOf = ({ block, start, end }) => {
    const a = A.locate(block, start), b = A.locate(block, end);
    const r = document.createRange();
    r.setStart(a.node, a.offset);
    r.setEnd(b.node, b.offset);
    return r;
  };

  function read(from, targetId) {
    let start = 0;
    let root = null;
    if (from === 'selection') {
      const sel = getSelection();
      if (!sel.rangeCount || sel.isCollapsed) return { error: 'selection' };
      const range = sel.getRangeAt(0);
      const top = range.commonAncestorContainer;
      root = top.nodeType === 1 ? top : top.parentElement;
      if (root.closest('input, textarea, [contenteditable=""], [contenteditable="true"]')) return { error: 'field' };
      found = cut(A.blocks(root, { all: true })).flatMap((s) => {
        const r = rangeOf(s);
        if (r.compareBoundaryPoints(Range.END_TO_START, range) >= 0 || r.compareBoundaryPoints(Range.START_TO_END, range) <= 0) return [];
        // Phrase entamée ou coupée par la sélection : seule la partie choisie est lue.
        const at = (node, offset) => { const p = s.block.pieces.find((x) => x.node === node); return p ? p.at + offset : null; };
        const a = at(range.startContainer, range.startOffset), b = at(range.endContainer, range.endOffset);
        return [{ ...s, start: a === null ? s.start : Math.max(s.start, a), end: b === null ? s.end : Math.min(s.end, b) }];
      });
    } else {
      const target = targetId ? browser.menus.getTargetElement(targetId) : null;
      root = A.find(document);
      if (target && !root?.contains(target)) root = document.body;
      if (!root) return { error: 'article' };
      found = cut(A.blocks(root));
      if (target) {
        start = found.findIndex(({ block }) => target.contains(block.element) || block.element.contains(target) || target.compareDocumentPosition(block.element) & Node.DOCUMENT_POSITION_FOLLOWING);
        // Dans un long paragraphe, la première phrase du lien ou du mot en gras visé.
        const inner = found.findIndex((s) => rangeOf(s).intersectsNode(target));
        if (inner > start && found[inner].block === found[start]?.block) start = inner;
      }
    }
    found = found.filter((s) => speak(s.block.text.slice(s.start, s.end)));
    if (!found.length || start < 0) return { error: 'article' };
    return {
      title: document.title, start,
      lang: document.documentElement.lang || '',
      sentences: found.map(({ block, start: a, end }) => ({ t: speak(block.text.slice(a, end)), l: block.lang })),
    };
  }

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let current = -1;
  let follow = true;
  const scroller = (e) => {
    for (; e && e !== document.body && e !== document.documentElement; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
    return document.scrollingElement || document.documentElement;
  };
  function show(i) {
    current = i;
    const s = found[i];
    if (!s?.block.element.isConnected) return CSS.highlights.delete(NAME);
    let range;
    try { range = rangeOf(s); } catch { return CSS.highlights.delete(NAME); } // le site a changé son texte
    CSS.highlights.set(NAME, new Highlight(range));
    if (!follow) return;
    const r = range.getBoundingClientRect();
    if (r.height && r.top >= innerHeight * 0.12 && r.bottom <= innerHeight * 0.72) return;
    scroller(s.block.element).scrollBy({ top: r.top - innerHeight * 0.3, behavior: calm.matches || document.hidden ? 'instant' : 'smooth' });
  }

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'ecoute') return;
    follow = true;
    const free = () => { if (follow) { follow = false; port.postMessage({ type: 'free' }); } };
    const wheel = (e) => { if (!e.ctrlKey && Math.abs(e.deltaY) > 2) free(); };
    const key = (e) => { if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(e.key) && !e.target.closest?.('input, textarea, select, [contenteditable]')) free(); };
    const bar = (e) => { if (e.target === document.documentElement && e.clientX >= document.documentElement.clientWidth) free(); };
    const seen = () => { if (!document.hidden && current >= 0) show(current); };
    addEventListener('wheel', wheel, { passive: true, capture: true });
    addEventListener('touchmove', free, { passive: true, capture: true });
    addEventListener('keydown', key, true);
    addEventListener('mousedown', bar, true);
    document.addEventListener('visibilitychange', seen);
    port.onMessage.addListener((m) => { if (m.follow) follow = true; if (Number.isInteger(m.i)) show(m.i); });
    port.onDisconnect.addListener(() => {
      removeEventListener('wheel', wheel, true);
      removeEventListener('touchmove', free, true);
      removeEventListener('keydown', key, true);
      removeEventListener('mousedown', bar, true);
      document.removeEventListener('visibilitychange', seen);
      CSS.highlights.delete(NAME);
      current = -1;
    });
  });

  self.__pouleyEcoute = { read };
})();
