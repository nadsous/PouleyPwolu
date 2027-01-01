// Bulle de traduction, à côté du texte choisi. Calque fermé : le site ne lit pas la traduction.
(() => {
  if (self.__pouleyTraduire) return;
  const send = (task, data = {}) => chrome.runtime.sendMessage({ type: 'traduire', task, ...data });
  let close = null;

  // Le texte choisi, son cadre, et de quoi le remplacer s'il est dans un champ.
  function picked() {
    const e = document.activeElement;
    if (e && /^(input|textarea)$/.test(e.localName) && e.type !== 'password') {
      let start = null, end = null;
      try { start = e.selectionStart; end = e.selectionEnd; } catch {}
      if (start !== null && end > start) return { text: e.value.slice(start, end), rect: e.getBoundingClientRect(), lang: e.closest('[lang]')?.lang,
        replace: (t) => { e.focus(); e.setSelectionRange(start, end); return document.execCommand('insertText', false, t); } };
    }
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0).cloneRange();
    const box = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
    const host = box.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
    return { text: String(sel), rect: range.getBoundingClientRect(), lang: box.closest('[lang]')?.lang,
      replace: host && ((t) => { host.focus(); sel.removeAllRanges(); sel.addRange(range); return document.execCommand('insertText', false, t); }) };
  }

  self.__pouleyTraduire = (keyboard) => {
    close?.(true);
    const pick = picked();
    if (!pick?.text.trim()) return 'Sélectionne d’abord du texte.';
    if (pick.text.length > 20000) return 'Ce passage est trop long pour la bulle : traduis plutôt la page.';
    const texts = pick.text.trim().split(/\r?\n/);
    const host = document.createElement('div');
    host.setAttribute('style', 'all:initial;position:fixed;inset:auto;z-index:2147483647;left:0;top:0;');
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      :host{color-scheme:dark}
      .b{position:fixed;box-sizing:border-box;width:min(400px,calc(100vw - 20px));display:flex;flex-direction:column;border-radius:14px;background:#1b1b1e;color:#f4f4f5;font:14px/1.5 system-ui,sans-serif;box-shadow:0 0 0 1px rgba(255,255,255,.1),0 18px 44px -14px rgba(0,0,0,.55);
        transition:opacity 160ms cubic-bezier(.23,1,.32,1),transform 160ms cubic-bezier(.23,1,.32,1)}
      .b.from{opacity:0;transform:scale(.97)} .b.now{transition:none} .b.out{opacity:0;transform:scale(.97);pointer-events:none;transition-duration:100ms}
      header,footer{display:flex;align-items:center;gap:6px;padding:8px 10px} footer{flex-wrap:wrap;padding-top:4px}
      header span{color:#8b8b95}
      select,button{font:600 12.5px system-ui,sans-serif;height:28px;border:0;border-radius:8px;background:#26262a;color:#f4f4f5;padding:0 9px;cursor:pointer;max-width:150px}
      button{transition:background-color 140ms ease,transform 130ms cubic-bezier(.23,1,.32,1)} button:active:not(:focus-visible){transform:scale(.97)} button.main{background:#ffe100;color:#17140a} button.x{margin-left:auto;background:none;width:28px;padding:0;font-size:15px;color:#8b8b95}
      :focus-visible{outline:2px solid #ffe100;outline-offset:1px}
      p{margin:0;padding:2px 14px 8px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text} p.soft{color:#a9a9b2}
      p.busy::after{content:'';display:inline-block;width:11px;height:11px;margin-left:8px;vertical-align:-1px;border:2px solid rgba(255,255,255,.16);border-top-color:#ffe100;border-radius:50%;animation:turn .65s linear infinite}
      @keyframes turn{to{transform:rotate(1turn)}} @keyframes beat{to{opacity:.3}}
      small{color:#8b8b95;padding:0 4px}
      [hidden]{display:none!important}
      @media (hover:hover){select:hover,button:not(.main):hover{background:#33333a}}
      @media (prefers-reduced-motion:reduce){.b.from,.b.out,button:active{transform:none!important} p.busy::after{animation:beat .9s ease infinite alternate}}
    </style><div class="b from" role="dialog" aria-label="Traduction"><header><select class="from-lang" aria-label="De"></select><span>→</span><select class="to-lang" aria-label="Vers"></select><button class="x" aria-label="Fermer">✕</button></header><p class="soft busy" aria-live="polite">Traduction…</p><footer></footer></div>`;
    const $ = (s) => root.querySelector(s);
    const bubble = $('.b'), out = $('p'), foot = $('footer'), from = $('.from-lang'), to = $('.to-lang');
    document.documentElement.append(host);

    // Dessous, sinon dessus : jamais sur le passage choisi.
    const place = () => {
      const r = pick.rect, gap = 8, room = { below: innerHeight - r.bottom - gap * 2, above: r.top - gap * 2 };
      bubble.style.maxHeight = '';
      const h = bubble.offsetHeight, w = bubble.offsetWidth;
      const below = h <= room.below || room.below >= room.above;
      const max = Math.max(120, below ? room.below : room.above);
      const left = Math.max(10, Math.min(innerWidth - w - 10, r.left + r.width / 2 - w / 2));
      bubble.style.maxHeight = max + 'px';
      bubble.style.left = left + 'px';
      bubble.style.top = Math.max(10, below ? Math.min(r.bottom + gap, innerHeight - 130) : Math.max(gap, r.top - gap - Math.min(h, max))) + 'px';
      bubble.style.transformOrigin = `${r.left + r.width / 2 - left}px ${below ? -gap : Math.min(h, max) + gap}px`;
    };
    const button = (label, run, main) => { const b = document.createElement('button'); b.textContent = label; if (main) b.className = 'main'; b.onclick = () => run(b); return b; };
    const say = (text, buttons = [], soft = true, busy = false) => { out.textContent = text; out.classList.toggle('soft', soft); out.classList.toggle('busy', busy); if (!soft && !keyboard) out.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' }); foot.replaceChildren(...buttons); place(); };
    let turn = 0;
    function done(result, lang) {
      const text = result.texts.join('\n');
      const copied = (b, ok) => { b.textContent = ok ? 'Copié' : 'Copie impossible'; setTimeout(() => { b.textContent = 'Copier'; }, 1400); };
      const buttons = [button('Copier', (b) => navigator.clipboard.writeText(text).then(() => copied(b, true), () => copied(b, document.execCommand('copy')))),
        button('Écouter', () => send('listen', { text, lang }))];
      if (pick.replace) buttons.unshift(button('Remplacer', () => { const ok = pick.replace(text); if (ok) close(); else say('Ce champ refuse le remplacement : copie la traduction.', buttons); }, true));
      const note = document.createElement('small');
      note.textContent = result.by ? `par ${result.by}` : 'sur ton ordinateur';
      say(text, [...buttons, note], false);
    }
    async function translate(accepted = false) {
      const mine = ++turn;
      say(accepted ? 'Téléchargement de la langue…' : 'Traduction…', [], true, true);
      const res = await send('translate', { texts, from: from.value, to: to.value, accepted }).catch(() => ({ error: 'La traduction n’a pas abouti.' }));
      if (mine !== turn) return;
      if (res.ask) return say(res.ask, [button('Télécharger', () => translate(true), true)]);
      if (res.error) return say(res.error, res.service ? [button('Demander à ' + res.service, async () => { say('Traduction…', [], true, true); const r = await send('service', { texts, to: to.value }); if (mine !== turn) return; if (r.error) say(r.error); else done(r, to.value); })] : []);
      done(res, to.value);
    }

    const outside = (e) => { if (e.composedPath()[0] !== host && e.target !== host) close(); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(true); } };
    const resized = () => close(true);
    // Sortie plus vive que l'entrée ; immédiate au clavier.
    let gone = false;
    close = (now = false) => { gone = true; turn++; if (now) host.remove(); else { bubble.classList.add('out'); setTimeout(() => host.remove(), 110); } removeEventListener('pointerdown', outside, true); removeEventListener('keydown', key, true); removeEventListener('resize', resized); close = null; };
    addEventListener('pointerdown', outside, true);
    addEventListener('keydown', key, true);
    addEventListener('resize', resized);
    $('.x').onclick = (e) => close(!e.detail);

    place();
    if (keyboard) { bubble.classList.add('now'); bubble.classList.remove('from'); $('.x').focus(); } else { bubble.getBoundingClientRect(); bubble.classList.remove('from'); }
    (async () => {
      const [langs, guess] = await Promise.all([send('languages'), send('detect', { text: pick.text.slice(0, 3000), page: pick.lang || document.documentElement.lang })]);
      if (gone || !host.isConnected) return;
      if (langs.error) return say(langs.error);
      const short = (l) => String(l).toLowerCase().split('-')[0];
      const choose = (select, rows, value) => {
        select.append(...rows.map((r) => new Option(r.label, r.id)));
        const hit = rows.find((r) => r.id === value) || rows.find((r) => short(r.id) === short(value));
        if (!hit) select.prepend(new Option(new Intl.DisplayNames(['fr'], { type: 'language' }).of(value), value));
        select.value = hit ? hit.id : value;
      };
      choose(from, langs.from, guess);
      choose(to, langs.to, short(guess) === short(langs.target) ? (short(guess) === 'en' ? 'fr' : 'en') : langs.target);
      from.onchange = () => translate();
      to.onchange = () => { send('target', { to: to.value }); translate(); };
      translate();
    })();
    return '';
  };
})();
