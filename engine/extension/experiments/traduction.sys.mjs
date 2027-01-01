// Traduction sur l'ordinateur, avec le moteur de Firefox (Bergamot). Ses boutons sont dans la
// barre de Firefox, que PouleyPwolu masque : voici les mêmes gestes pour la palette et la bulle.
// Seuls les fichiers de langue sont téléchargés, chez Mozilla ; le texte ne sort jamais.
const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  TranslationsParent: "resource://gre/actors/TranslationsParent.sys.mjs",
  Translator: "chrome://global/content/translations/Translator.mjs",
});
const base = (tag) => String(tag || "").toLowerCase().split("-")[0];
const failure = (code) => Object.assign(new Error(code), { code });

// Langues que Firefox sait lire (from) et écrire (to), avec leur nom en français.
async function languages() {
  const { sourceLanguages, targetLanguages } = await lazy.TranslationsParent.getSupportedLanguages();
  const row = (l) => ({ id: l.langTag, label: l.displayName });
  return { from: sourceLanguages.map(row), to: targetLanguages.map(row) };
}

// Un traducteur gardé un moment : la phrase suivante n'attend pas le moteur.
let kept = null;
async function translator(from, to) {
  const pair = { sourceLanguage: from, targetLanguage: to };
  if (!kept || !kept.it.matchesLanguagePair(pair)) {
    kept?.it.destroy();
    kept = null;
    const it = await lazy.Translator.create({ languagePair: pair, requestTranslationsPort: (p) => lazy.TranslationsParent.requestTranslationsPort(p) });
    kept = { it };
  }
  return kept.it;
}

export async function translation(task, { from, to, texts, on } = {}, browser) {
  const T = lazy.TranslationsParent;
  if (!T.getIsTranslationsEngineSupported()) throw failure("unsupported");
  if (task === "languages") return languages();
  if (task === "size") {
    const known = await languages();
    const has = (list, tag) => list.find((l) => l.id === tag) || list.find((l) => base(l.id) === base(tag));
    const a = has(known.from, from), b = has(known.to, to);
    if (!a || !b) throw failure("language");
    return { from: a.id, to: b.id, size: await T.getExpectedTranslationDownloadSize(a.id, b.id) };
  }
  if (task === "text") {
    const it = await translator(from, to);
    // Le moteur reçoit du texte, jamais du HTML : une balise écrite reste du texte.
    return Promise.all(texts.map((t) => (/[\p{L}\p{N}]/u.test(t) ? it.translate(t) : t)));
  }
  const actor = T.getTranslationsActor(browser);
  if (task === "page") {
    if (T.isFullPageTranslationsRestrictedForPage(browser)) throw failure("page");
    return void await actor.translate({ sourceLanguage: from, targetLanguage: to }, false);
  }
  if (task === "restore") return void actor.restorePage();
  if (task === "info") {
    const tags = await actor.getLangTags().catch(() => null);
    const pair = actor.languageState?.requestedLanguagePair;
    const doc = tags?.docLangTag || "";
    return { lang: doc, translated: pair ? { from: pair.sourceLanguage, to: pair.targetLanguage } : null,
      error: actor.languageState?.error ? String(actor.languageState.error) : "",
      never: actor.shouldNeverTranslateSite() };
  }
  if (task === "never") return actor.setNeverTranslateSitePermissions(!!on);
  throw failure("unknown");
}
