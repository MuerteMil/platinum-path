(function (PP) {
  'use strict';
  const { t, $, escapeHtml } = PP;
  const DEFAULT_DIR = { done: 'desc', name: 'asc', priority: 'asc', pct: 'desc', remaining: 'asc', hours: 'desc', hltb: 'asc', diff: 'asc', rating: 'desc', played: 'desc', added: 'desc' };

  function updateStickyOffset() {
    const h = $('appHeader').offsetHeight || 0;
    document.documentElement.style.setProperty('--header-h', `${h}px`);
  }

  // ---------- now playing ----------
  function renderNowPlaying() {
    const box = $('nowPlaying');
    const np = PP.state.nowPlaying;
    if (!np || !np.appid) { box.hidden = true; box.innerHTML = ''; updateStickyOffset(); return; }
    const g = PP.gameById(np.appid);
    let info = '';
    if (g) {
      const left = PP.logic.remaining(g);
      info = Number(g.achTotal) > 0
        ? (PP.logic.isDone(g) ? `${PP.icon('gem')} 100%` : escapeHtml(t('now.pending', { n: left })))
        : '';
      const miss = Number(g.missableLeft) || 0;
      if (miss) info += ` · <span class="npMiss">${PP.icon('alert')} ${escapeHtml(t('now.missable', { n: miss }))}</span>`;
    }
    box.innerHTML = `<span class="npDot"></span><b>${escapeHtml(t('now.playing'))}:</b> <span class="npName">${escapeHtml((g && g.name) || np.name)}</span>
      ${g ? `<span class="muted">${info}</span><button class="btn small primary" type="button" data-np="open">${escapeHtml(t('now.open'))}</button>`
          : `<span class="muted">${escapeHtml(t('now.notInLib'))}</span><button class="btn small" type="button" data-np="add">${escapeHtml(t('now.add'))}</button>`}`;
    box.hidden = false;
    updateStickyOffset();
  }

  function setView(view) {
    PP.state.view = view;
    const hub = PP.hubOf(PP.state);
    if (hub) { PP.state.lastHub[hub] = view === 'library' ? 'library' : view; PP.savePrefs(); }
    PP.render();
    window.scrollTo({ top: 0 });
  }
  /** Opens a hub on the tab used last (Platinum → List / Showcase / Tier list…). */
  function openHub(hub) {
    const last = PP.state.lastHub[hub];
    if (hub === 'platinum') {
      PP.state.mode = 'done'; PP.state.collection = null;
      setView(['showcase', 'tierlist'].includes(last) ? last : 'library');
    } else setView(last === 'recap' ? 'recap' : 'stats');
  }
  /** Goes to a library view (sidebar entry). */
  function goMode(mode) {
    PP.state.mode = mode; PP.state.collection = null; PP.savePrefs(); setView('library');
  }

  // ---------- sync ----------
  function setSyncing(on) {
    PP.state.syncing = on;
    $('syncBtn').disabled = on;
    $('syncBtn').classList.toggle('running', on);
    $('syncLabel').textContent = on ? t('sync.running') : t('sync.button');
    $('syncProgress').hidden = !on;
    if (!on) $('syncProgressBar').style.width = '0%';
    updateStickyOffset();
  }

  async function runSync(force = true) {
    if (PP.state.syncing) return;
    setSyncing(true);
    await window.api.syncNow({ force });
    // UI is updated by the 'sync:done' event.
  }

  let manualSync = false;
  function bindSyncEvents() {
    window.api.on('sync:start', () => setSyncing(true));
    window.api.on('sync:progress', ({ done, total, name }) => {
      setSyncing(true);
      $('syncProgressBar').style.width = `${total ? (done / total) * 100 : 0}%`;
      $('syncProgressText').textContent = t('sync.progress', { done: done + 1, total, name });
    });
    window.api.on('sync:done', async (res) => {
      setSyncing(false);
      await PP.refreshLibrary();
      PP.render();
      if (!res) return;
      if (!res.ok) {
        // Background syncs fail silently unless credentials are the problem.
        if (manualSync || ['auth', 'private', 'missing_credentials'].includes(res.error)) PP.toast(PP.errorText(res.error), 'error', 8000);
      } else if (manualSync) {
        if (res.synced || !res.errors) PP.toast(res.synced ? t('sync.done', { n: res.synced }) : t('sync.doneNone'), 'ok', 2500);
        if (res.errors) PP.toast(t('sync.someFailed', { n: res.errors }), 'error', 6000);
      }
      // Each game says which achievement it was ('unlocked'); a total only when there are many.
      if (res.newlyUnlocked > 6) PP.toast(t('sync.newUnlocks', { n: res.newlyUnlocked }), 'ok');
      manualSync = false;
      renderNowPlaying();
    });
    window.api.on('celebrate', (c) => PP.celebrate([c]));
    window.api.on('unlocked', (u) => {
      if (!u || !u.name) return;
      const a = u.pct != null ? `${u.name} (${PP.fmtNum(u.pct, 1)}%)` : u.name;
      PP.toast(`🏆 ${t(u.count > 1 ? 'unlocked.more' : 'unlocked.one', { a, n: u.count - 1, g: u.game })}`, 'ok', 7000);
    });
    window.api.on('openGame', async (appid) => {
      const dlg = document.querySelector('dialog[open]');
      if (dlg && dlg.id !== 'editModal') return; // do not pull the player out of settings, etc.
      await PP.refreshLibrary();
      PP.openEditor(Number(appid));
    });
    window.api.on('nowPlaying', (np) => { PP.state.nowPlaying = np; renderNowPlaying(); PP.glass.refresh(); });
    window.api.on('hltb:progress', ({ done, total }) => {
      if (done === total) PP.toast(t('hltb.progress', { done, total }), 'ok', 2500);
    });
    window.api.on('library:changed', PP.debounce(async () => {
      await PP.refreshLibrary();
      if (!$('editModal').open) PP.render(); else PP.renderLater = true;
      renderNowPlaying();
    }, 600));
  }

  // ---------- update banner ----------
  function showUpdateBanner(st) {
    const b = $('banner');
    if (!st || !['available', 'downloading', 'ready'].includes(st.state)) { b.hidden = true; updateStickyOffset(); return; }
    let html = '';
    if (st.state === 'available') {
      html = `<span>${PP.icon('sparkle')} ${escapeHtml(t('update.bannerAvailable', { v: st.version }))}</span>
        ${st.canInstall ? `<button class="btn small primary" type="button" data-upd="download">${escapeHtml(t('update.download'))}</button>` : ''}
        <button class="btn small" type="button" data-upd="open" data-url="${escapeHtml(st.url || '')}">${escapeHtml(t('update.open'))}</button>`;
    } else if (st.state === 'downloading') {
      html = `<span>${escapeHtml(t('update.downloading', { p: st.percent || 0 }))}</span>`;
    } else if (st.state === 'ready') {
      html = `<span>${PP.icon('check')} ${escapeHtml(t('update.ready', { v: st.version }))}</span>
        <button class="btn small primary" type="button" data-upd="install">${escapeHtml(t('update.install'))}</button>`;
    }
    b.innerHTML = html;
    b.hidden = false;
    updateStickyOffset();
  }

  // ---------- header ----------
  function bindHeader() {
    $('q').addEventListener('input', PP.debounce(() => { PP.state.term = $('q').value; PP.render(); }, 120));
    $('sort').addEventListener('change', () => {
      const key = $('sort').value;
      PP.state.sort = `${key}-${DEFAULT_DIR[key] || 'asc'}`;
      PP.savePrefs();
      PP.render();
    });
    $('sortDirBtn').addEventListener('click', () => {
      const [key, dir] = PP.state.sort.split('-');
      PP.state.sort = `${key}-${dir === 'asc' ? 'desc' : 'asc'}`;
      PP.savePrefs();
      PP.render();
    });
    $('sidebar').addEventListener('click', (e) => {
      const hub = e.target.closest('[data-hub]');
      if (hub) { openHub(hub.dataset.hub); return; }
      const m = e.target.closest('[data-mode]');
      if (m) { goMode(m.dataset.mode); return; }
      const c = e.target.closest('[data-collection]');
      if (c) { PP.state.collection = c.dataset.collection; PP.savePrefs(); setView('library'); return; }
      const v = e.target.closest('[data-view]');
      if (v) setView(v.dataset.view);
    });
    // Hub tabs (Platinum / Statistics): click, or arrows like any tab list.
    $('hubTabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-hubtab]');
      if (!b) return;
      if (b.dataset.hubmode) { PP.state.mode = b.dataset.hubmode; PP.state.collection = null; }
      setView(b.dataset.view);
      const again = $('hubTabs').querySelector(`[data-hubtab="${b.dataset.hubtab}"]`);
      if (again && e.detail === 0) again.focus();
    });
    $('hubTabs').addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      const tabs = [...$('hubTabs').querySelectorAll('[data-hubtab]')];
      let i = tabs.findIndex(x => x.getAttribute('aria-selected') === 'true');
      i = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      e.preventDefault();
      tabs[i].click();
      const now = $('hubTabs').querySelector(`[data-hubtab="${tabs[i].dataset.hubtab}"]`);
      if (now) now.focus();
    });
    document.querySelectorAll('[data-viewmode]').forEach(b => b.addEventListener('click', () => {
      PP.state.viewMode = b.dataset.viewmode;
      PP.savePrefs();
      PP.render();
    }));
    $('nowPlaying').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-np]');
      const np = PP.state.nowPlaying;
      if (!b || !np) return;
      if (b.dataset.np === 'open') PP.openEditor(np.appid);
      if (b.dataset.np === 'add') {
        const res = await window.api.addGames([np.appid], [{ appid: np.appid, name: np.name }]);
        if (res && res.ok) { PP.toast(t('add.oneAdded', { name: np.name }), 'ok'); await PP.refreshLibrary(); PP.render(); renderNowPlaying(); }
      }
    });
    $('hltbAllBtn').addEventListener('click', async () => {
      const res = await window.api.hltbAll();
      if (res && res.total != null) PP.toast(t('hltb.allStarted', { n: res.total }), 'info', 4000);
    });
    $('yearSelect').addEventListener('change', () => { const v = $('yearSelect').value; PP.state.year = v ? Number(v) : null; PP.render(); });
    $('syncBtn').addEventListener('click', () => { manualSync = true; runSync(true); });

    // "More" menu
    const menu = $('moreMenu');
    const toggle = (show) => { menu.hidden = !show; $('moreBtn').setAttribute('aria-expanded', show ? 'true' : 'false'); };
    $('moreBtn').addEventListener('click', (e) => { e.stopPropagation(); toggle(menu.hidden); });
    document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('.menuWrap')) toggle(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggle(false); });
    menu.addEventListener('click', () => toggle(false));

    $('exportBtn').addEventListener('click', async () => {
      const res = await window.api.exportBackup();
      if (res && res.ok) PP.toast(t('backup.exported', { path: res.filePath }), 'ok', 6000);
    });
    $('importBtn').addEventListener('click', async () => {
      const res = await window.api.importBackup({
        confirm: t('backup.confirm'), detail: t('backup.confirmDetail'), ok: t('backup.ok'), cancel: t('common.cancel')
      });
      if (res && res.ok) {
        await loadSettings();
        await PP.refreshLibrary();
        PP.render();
        PP.toast(t('backup.imported', { n: res.games }), 'ok', 6000);
      } else if (res && !res.canceled) {
        PP.toast(t('backup.invalid'), 'error');
      }
    });
    $('dataFolderBtn').addEventListener('click', () => window.api.openDataFolder());
    // Closing the window keeps the app in the tray; this quits for real (needed where there is no tray icon).
    $('quitBtn').addEventListener('click', () => window.api.quit());

    $('banner').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-upd]');
      if (!b) return;
      if (b.dataset.upd === 'open') window.api.openExternal(b.dataset.url);
      if (b.dataset.upd === 'download') window.api.downloadUpdate();
      if (b.dataset.upd === 'install') window.api.installUpdate();
    });

    $('paletteBtn').addEventListener('click', () => PP.openPalette());
    $('paletteFromMenu').addEventListener('click', () => PP.openPalette());
    $('shortcutsBtn').addEventListener('click', openShortcuts);

    // Keyboard shortcuts (2.0). Typing in a field never triggers the one-key ones.
    document.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const typing = e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]');
      const dlg = document.querySelector('dialog[open]');
      if (mod && k === 'k') { e.preventDefault(); PP.openPalette(); return; }
      if (mod && (k === '=' || k === '+')) { e.preventDefault(); PP.stepScale(1); return; }
      if (mod && k === '-') { e.preventDefault(); PP.stepScale(-1); return; }
      if (mod && k === '0') { e.preventDefault(); PP.stepScale(0); return; }
      if (dlg) return;
      if (mod && k === 'f') { e.preventDefault(); focusSearch(); return; }
      if (mod && k === ',') { e.preventDefault(); PP.openSettings(); return; }
      if (mod && k === 'n') { e.preventDefault(); PP.openAddGames(); return; }
      if (e.key === 'F5') { e.preventDefault(); manualSync = true; runSync(true); return; }
      if (typing || mod || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); focusSearch(); return; }
      if (e.key === '?') { e.preventDefault(); openShortcuts(); }
    });
  }

  function focusSearch() {
    if (PP.state.view !== 'library') { PP.state.view = 'library'; PP.render(); }
    $('q').focus(); $('q').select();
  }

  // ---------- keyboard shortcuts help ----------
  const SHORTCUTS = [
    [['Ctrl', 'K'], 'keys.palette'], [['Ctrl', 'F'], 'keys.search'], [['/'], 'keys.search'],
    [['Ctrl', 'N'], 'keys.add'], [['F5'], 'keys.sync'], [['Ctrl', ','], 'keys.settings'],
    [['Ctrl', '+'], 'keys.zoomIn'], [['Ctrl', '−'], 'keys.zoomOut'], [['Ctrl', '0'], 'keys.zoomReset'],
    [['Shift', 'F10'], 'keys.menu'], [['S…F'], 'keys.tier'], [['?'], 'keys.help'], [['Esc'], 'keys.close']
  ];
  function openShortcuts() {
    $('keysList').innerHTML = SHORTCUTS.map(([keys, label]) =>
      `<div class="keys">${keys.map(x => `<kbd>${escapeHtml(x)}</kbd>`).join('')}</div><div>${escapeHtml(t(label))}</div>`).join('');
    if (!$('keysModal').open) $('keysModal').showModal();
  }

  async function loadSettings() {
    const res = await window.api.getSettings();
    PP.state.settings = (res && res.settings) || {};
    PP.setLang(PP.state.settings.language || 'spanish');
    PP.applyI18n();
    PP.applyTheme(PP.state.settings.themeAccent);
    document.documentElement.classList.toggle('glass', PP.state.settings.appearance !== 'classic');
    document.documentElement.classList.toggle('solid', !!PP.state.settings.reduceTransparency);
  }

  async function init() {
    PP.hydrateIcons();
    await loadSettings();
    await PP.tags.load();
    PP.loadPrefs();
    PP.bindCards();
    PP.bindFilters();
    PP.tags.bind();
    PP.bindEditor();
    PP.bindAddGames();
    PP.bindSettings();
    PP.bindStats();
    PP.bindList();
    PP.bindStatusMenu();
    PP.bindGlass();
    PP.bindShowcase();
    PP.bindTierList();
    PP.bindRecap();
    PP.bindWizard();
    PP.bindPalette();
    PP.bindPlan();
    PP.bindCelebrate();
    bindHeader();
    bindSyncEvents();
    $('editModal').addEventListener('close', () => { if (PP.renderLater) { PP.renderLater = false; PP.render(); } });

    await PP.refreshLibrary();
    setSyncing(PP.state.syncing);
    PP.render();
    PP.glass.refresh();
    updateStickyOffset();
    window.addEventListener('resize', PP.debounce(updateStickyOffset, 100));
    new ResizeObserver(() => requestAnimationFrame(updateStickyOffset)).observe($('appHeader'));

    // Keep "last sync: x min ago" fresh.
    setInterval(() => { if (PP.state.view === 'library' && !document.querySelector('dialog[open]')) PP.render(); }, 60000);

    const np = await window.api.nowPlaying();
    PP.state.nowPlaying = np && np.current;
    renderNowPlaying();
    PP.glass.refresh();

    const info = await window.api.appInfo();
    if (info && info.update) showUpdateBanner(info.update);

    // First run: guide the user to settings.
    if (!PP.state.settings.hasApiKey || !PP.state.settings.steamId) PP.openWizard();
  }

  Object.assign(PP, { runSync, showUpdateBanner, setView, openHub, goMode, openShortcuts, focusSearch });
  document.addEventListener('DOMContentLoaded', init);
})(window.PP);
