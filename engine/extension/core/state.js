// État PouleyPwolu : onglets, favoris, poulaillers et réglages. Même forme que dans la
// version Electron (src/main/store.js), gardé dans chrome.storage.local.
import { DEFAULT_SITES } from './focus.js';

export const DEFAULT_STATE = {
  version: 2,
  onboarded: false,
  settings: {
    ai: 'claude',
    searchEngine: 'duckduckgo',
    searchEngine2: 'duckduckgo',
    sidebarPosition: 'left',
    sidebarAutoHide: false,
    browserLanguage: 'fr', // langue des menus et des sites (pouleyPrivate.setLanguage)
    torWarned: false, // avertissement de la fenêtre Tor déjà lu (pages/tor.html)
    defaultAsked: false,
    newTabPosition: 'start', // start | end | next
    sidebarWidth: 264,
    swipePoulaillers: false,
    autoGroupTabs: true,
    windowMaterial: 'acrylic',
    chromeOpacity: 0.55,
    autoPip: false,
    compactLinks: false,
    floatQuiet: false, // superposition : transparente au repos, nette au survol
    mediaPlayer: true,
    mediaSystem: true,
    favHoverPreview: true,
    favoritesFolded: false,
    nests: true,
    nestMailCount: '5',
    autoUpdate: true,
    playSounds: false,
    privacyAlerts: false,
    quietRequests: true,
    downloadAlerts: false,
    openDocuments: true, // PDF et documents du web dans le lecteur (core/lecteur.js)
    notifVolume: 0.6,
    theme: 'nads', // nads | light
    shieldLevel: 'strict', // off | standard | strict
    httpsOnly: true,
    blockThirdPartyCookies: true,
    sendGpc: true,
    clearOnExit: false,
    memoryMode: 'equilibre', // econome | equilibre | performance | perso
    wipeCacheOnExit: true,
    vaultOffer: true,
    vaultAutoLockMinutes: 15,
    vaultNever: [],
    sleepAfterMinutes: 60,
    archiveAfterHours: 12,
    focusEnabled: true,
    focusNudge: false,
    focusSites: DEFAULT_SITES,
    pen: { tool: 'pen', color: '#EF3E36', size: 4, pens: [] },
    // Développeurs
    jsonViewer: true,
    customSearchName: '',
    customSearchUrl: '', // adresse avec %s à la place de la recherche
  },
  activePoulailler: null,
  poulaillers: [],
  favorites: [],
};

export const uid = (p) => p + Math.random().toString(36).slice(2, 10);

export function makePoulailler(name, color, icon) {
  return { id: uid('p'), name, color, icon, pinned: [], tabs: [], activeTab: null, isolated: false };
}

export class Store {
  constructor() {
    this.state = null;
    this.timer = null;
    this.firstDirty = null;
  }

  async load() {
    const { state: data } = await chrome.storage.local.get('state');
    const state = structuredClone(DEFAULT_STATE);
    if (data && typeof data === 'object') {
      Object.assign(state, data);
      state.settings = { ...DEFAULT_STATE.settings, ...(data.settings || {}) };
      if (data.settings?.playSounds === undefined) state.settings.focusNudge = false;
      delete state.settings.notifSound;
    }
    if (!Array.isArray(state.poulaillers) || state.poulaillers.length === 0) {
      const p = makePoulailler('Perso', '#FFE100', 'poule');
      state.poulaillers = [p];
      state.activePoulailler = p.id;
    }
    if (!state.poulaillers.some((p) => p.id === state.activePoulailler)) state.activePoulailler = state.poulaillers[0].id;
    this.state = state;
    return state;
  }

  // Écriture groupée : 600 ms après le dernier changement, et au plus tard 3 s après le
  // premier. Pendant que dix fenêtres chargent leurs pages, les titres changent sans
  // cesse : l'état complet n'est plus réécrit à chaque titre.
  save() {
    clearTimeout(this.timer);
    this.firstDirty ??= Date.now();
    const wait = Math.max(0, Math.min(600, this.firstDirty + 3000 - Date.now()));
    this.timer = setTimeout(() => this.flush(), wait);
  }

  flush() {
    clearTimeout(this.timer);
    this.firstDirty = null;
    return chrome.storage.local.set({ state: this.state }).catch((err) => console.error('[état] écriture impossible', err));
  }
}
