(function (PP) {
  'use strict';
  // Shared UI state. View preferences (tab, sort, filters) are remembered between sessions.
  const PREFS_KEY = 'pp.viewPrefs.v1';

  // 2.1: each view remembers its own order, and starts with the one that makes sense there
  // (platinums by date, "almost" by what is left…) instead of sharing one for everything.
  const SORT_DEFAULT = { done: 'done-desc', almost: 'remaining-asc', todo: 'pct-desc', in_progress: 'played-desc', possible_100: 'remaining-asc', paused: 'pct-desc' };
  const sorts = {};
  const sortCtx = () => (state.collection ? 'collection' : state.mode);

  const state = {
    library: [],
    lastSync: 0,
    settings: {},
    syncing: false,
    mode: 'all',
    view: 'library',       // library | plan | showcase | tierlist | stats | recap
    lastHub: { platinum: 'library', progress: 'stats' }, // last tab of each hub (2.0)
    viewMode: 'grid',      // grid | list
    collection: null,
    nowPlaying: null,
    year: null,
    get sort() { return sorts[sortCtx()] || SORT_DEFAULT[sortCtx()] || 'name-asc'; },
    set sort(v) { sorts[sortCtx()] = String(v); },
    term: '',
    filters: PP.logic.emptyFilters()
  };

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
      if (!p) return;
      if (typeof p.mode === 'string') state.mode = p.mode === 'year' ? 'done' : p.mode; // 1.x "By year" → Platinum
      if (p.lastHub && typeof p.lastHub === 'object') state.lastHub = { ...state.lastHub, ...p.lastHub };
      if (p.sorts && typeof p.sorts === 'object') Object.assign(sorts, p.sorts);
      else if (typeof p.sort === 'string') sorts.all = p.sort; // up to 2.0 there was a single order
      if (p.viewMode === 'list' || p.viewMode === 'grid') state.viewMode = p.viewMode;
      if (typeof p.collection === 'string') state.collection = p.collection;
      if (p.filters && typeof p.filters === 'object') state.filters = { ...PP.logic.emptyFilters(), ...p.filters };
    } catch {}
  }

  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ mode: state.mode, sorts, filters: state.filters, viewMode: state.viewMode, collection: state.collection, lastHub: state.lastHub })); } catch {}
  }

  async function refreshLibrary() {
    const res = await window.api.listLibrary();
    if (res && res.ok !== false) {
      state.library = res.games || [];
      state.lastSync = res.lastSync || 0;
      state.syncing = !!res.syncing;
      if (PP.refreshSheet) PP.refreshSheet(); // the sheet may be open on one of them
    }
    return state.library;
  }

  function gameById(appid) { return state.library.find(g => Number(g.appid) === Number(appid)) || null; }

  PP.state = state;
  Object.assign(PP, { loadPrefs, savePrefs, refreshLibrary, gameById });
})(window.PP);
