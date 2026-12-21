(function (PP) {
  'use strict';
  const { t, $, escapeHtml } = PP;

  const PRESETS = [
    ['#C832A0', 'Magenta'], ['#3B82F6', 'Azul / Blue'], ['#22C55E', 'Verde / Green'],
    ['#F97316', 'Naranja / Orange'], ['#A855F7', 'Morado / Purple'], ['#EAB308', 'Oro / Gold'], ['#06B6D4', 'Cian / Cyan']
  ];
  let pendingAccent = null;

  /** Fixed colour everywhere (Classic look, and the starting point of Glass). */
  function applyTheme(accent) {
    const hex = String(accent || '#C832A0').replace('#', '').toUpperCase();
    if (!/^[0-9A-F]{6}$/.test(hex)) return;
    const root = document.documentElement;
    const rgb = `${parseInt(hex.slice(0, 2), 16)},${parseInt(hex.slice(2, 4), 16)},${parseInt(hex.slice(4, 6), 16)}`;
    for (const p of ['accent', 'accent-2', 'amb', 'amb-2']) {
      root.style.setProperty(`--${p}`, `#${hex}`);
      root.style.setProperty(`--${p}-rgb`, rgb);
    }
    // 2.0: text on the colour is white or near-black, whichever reaches 4.5:1 (gold, green, cyan…).
    root.style.setProperty('--on-accent', PP.color.onColor(`#${hex}`));
  }

  function renderSwatches(current) {
    const cur = String(current || '').toUpperCase();
    const isPreset = PRESETS.some(([c]) => c === cur);
    $('swatches').innerHTML = PRESETS.map(([c, name]) =>
      `<button type="button" class="swatch ${c === cur ? 'on' : ''}" data-color="${c}" title="${escapeHtml(name)}" style="--c:${c}"></button>`
    ).join('') + `<label class="swatch custom ${!isPreset ? 'on' : ''}" title="${escapeHtml(t('settings.custom'))}" style="--c:${isPreset ? '#888888' : cur}">
      <input type="color" id="customColor" value="${isPreset ? '#C832A0' : cur.toLowerCase()}"/><span>＋</span></label>`;
  }

  // ---------- sections (2.0) ----------
  const SECTIONS = ['account', 'sync', 'look', 'tags', 'data', 'about'];
  let section = 'account';
  function showSection(sec) {
    section = SECTIONS.includes(sec) ? sec : 'account';
    document.querySelectorAll('#settingsModal [data-settab]').forEach(b => {
      const on = b.dataset.settab === section;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    document.querySelectorAll('#settingsModal [data-setpane]').forEach(p => { p.hidden = p.dataset.setpane !== section; });
    if (section === 'data') refreshBackupInfo();
  }

  // The fixed colour is what the app uses for buttons (Glass: "ambient" and "fixed"), and
  // everywhere when no game is in view.
  function syncAccentHint() {
    const glass = $('appearance').value !== 'classic';
    $('accentModeWrap').hidden = !glass;
    const m = $('accentMode').value;
    $('accentModeHint').textContent = glass ? t(`settings.accentHint.${m}`) : '';
    $('colorHint').textContent = glass && m !== 'fixed' ? t('settings.colorHintGame') : '';
    const fg = PP.color.onColor(pendingAccent || '#C832A0');
    const ratio = PP.color.contrast(fg, pendingAccent || '#C832A0');
    $('accentContrast').textContent = t('settings.contrast', { r: ratio.toFixed(1), ok: ratio >= 4.5 ? '✓ AA' : '' });
  }

  function updateText(st) {
    const s = st || {};
    const map = {
      checking: t('update.checking'), latest: t('update.latest'), error: t('update.error'), dev: t('update.dev'),
      available: t('update.available', { v: s.version }), downloading: t('update.downloading', { p: s.percent || 0 }),
      ready: t('update.ready', { v: s.version })
    };
    return map[s.state] || '';
  }

  function setUpdateStatus(st) {
    const el = $('updateText');
    if (el) el.textContent = updateText(st);
    PP.showUpdateBanner(st);
  }

  // ---------- automatic backups ----------
  let pendingBackupDir = null; // null = unchanged, '' = default folder
  async function refreshBackupInfo() {
    const st = await window.api.autoBackupStatus();
    if (!st || !st.ok) return;
    const dir = pendingBackupDir == null ? st.dir : (pendingBackupDir || st.defaultDir);
    $('autoBackupDirText').textContent = dir;
    $('autoBackupDefault').hidden = pendingBackupDir == null ? !st.custom : !pendingBackupDir;
    const last = st.files && st.files[0];
    $('autoBackupInfo').textContent = last
      ? t('backup.lastCopy', { d: PP.fmtDate(last.mtimeMs, true), n: st.files.length })
      : t('backup.noCopies');
  }

  async function open(sec) {
    const res = await window.api.getSettings();
    const s = (res && res.settings) || {};
    $('steamApiKey').value = '';
    $('apiKeyHint').textContent = s.hasApiKey
      ? t('settings.keySaved', { enc: s.keyEncrypted ? t('settings.keyEncrypted') : '' })
      : t('settings.keyMissing');
    $('steamApiKey').placeholder = s.hasApiKey ? '••••••••••••••••••••••••••••••••' : '';
    $('clearKeyWrap').hidden = !s.hasApiKey;
    $('clearApiKey').checked = false;
    $('steamId').value = s.steamId || '';
    $('language').value = s.language || 'spanish';
    $('achLanguage').value = s.achLanguage || 'auto';
    $('syncMinutes').value = s.syncMinutes || 30;
    $('yearlyGoal').value = s.yearlyGoal || '';
    $('notifications').checked = s.notifications !== false;
    $('closeToTray').checked = s.closeToTray !== false;
    $('startWithWindows').checked = !!s.startWithWindows;
    $('hltbEnabled').checked = s.hltbEnabled !== false;
    $('appearance').value = s.appearance === 'classic' ? 'classic' : 'glass';
    $('accentMode').value = ['ambient', 'game', 'fixed'].includes(s.accentMode) ? s.accentMode : 'ambient';
    $('uiScale').value = String(s.uiScale || 100);
    $('reduceTransparency').checked = !!s.reduceTransparency;
    $('autoBackup').checked = s.autoBackup !== false;
    $('autoBackupKeep').value = s.autoBackupKeep || 10;
    pendingBackupDir = null;
    pendingAccent = s.themeAccent || '#C832A0';
    renderSwatches(pendingAccent);
    syncAccentHint();
    $('settingsError').hidden = true;
    const info = await window.api.appInfo();
    const startKey = info && info.platform && info.platform !== 'win32' ? 'settings.startWithSystem' : 'settings.startWithWindows';
    $('startWithLabel').dataset.i18n = startKey;
    $('startWithLabel').textContent = t(startKey);
    $('appVersion').textContent = info ? `v${info.version}` : '';
    $('settingsFootHint').textContent = t('settings.footHint');
    setUpdateStatus(info && info.update);
    showSection(typeof sec === 'string' ? sec : section);
    $('settingsModal').showModal();
    const first = $('settingsModal').querySelector(`[data-settab="${section}"]`);
    if (first) first.focus();
  }

  async function save() {
    const btn = $('saveSettingsBtn');
    btn.disabled = true;
    const patch = {
      steamApiKey: $('steamApiKey').value.trim(),
      clearApiKey: $('clearApiKey').checked,
      steamId: $('steamId').value.trim(),
      language: $('language').value,
      achLanguage: $('achLanguage').value,
      syncMinutes: Number($('syncMinutes').value) || 30,
      yearlyGoal: Number($('yearlyGoal').value) || 0,
      notifications: $('notifications').checked,
      closeToTray: $('closeToTray').checked,
      startWithWindows: $('startWithWindows').checked,
      hltbEnabled: $('hltbEnabled').checked,
      appearance: $('appearance').value,
      accentMode: $('accentMode').value,
      themeAccent: pendingAccent,
      uiScale: Number($('uiScale').value) || 100,
      reduceTransparency: $('reduceTransparency').checked,
      autoBackup: $('autoBackup').checked,
      autoBackupKeep: Number($('autoBackupKeep').value) || 10
    };
    if (pendingBackupDir != null) patch.autoBackupDir = pendingBackupDir;
    const res = await window.api.setSettings(patch);
    btn.disabled = false;
    if (!res || !res.ok) {
      const err = $('settingsError');
      const key = `err.${res && res.error}`;
      err.textContent = t(key) === key ? PP.errorText(res && res.error) : t(key);
      err.hidden = false;
      // The key and profile live in the first section: show it if that is where the error is.
      if (['invalid_key_format', 'need_key_for_vanity', 'profile_not_found'].includes(res && res.error)) showSection('account');
      return;
    }
    const langChanged = PP.state.settings.language !== res.settings.language;
    const credsChanged = PP.state.settings.steamId !== res.settings.steamId || PP.state.settings.hasApiKey !== res.settings.hasApiKey || !!$('steamApiKey').value.trim();
    PP.state.settings = res.settings;
    applyTheme(res.settings.themeAccent);
    PP.glass.refresh();
    if (langChanged) { PP.setLang(res.settings.language); PP.applyI18n(); }
    $('settingsModal').close();
    PP.toast(t('settings.saved'), 'ok', 2000);
    PP.render();
    if (credsChanged && res.settings.hasApiKey && res.settings.steamId) PP.runSync(false);
  }

  /** Interface size from the keyboard (Ctrl + / Ctrl − / Ctrl 0): saved at once. */
  async function stepScale(dir) {
    const steps = [80, 90, 100, 110, 120, 130, 140, 150];
    const cur = Number(PP.state.settings.uiScale) || 100;
    let i = steps.indexOf(cur); if (i < 0) i = 2;
    const next = dir === 0 ? 100 : steps[Math.max(0, Math.min(steps.length - 1, i + dir))];
    if (next === cur) return;
    const res = await window.api.setSettings({ uiScale: next });
    if (res && res.ok) { PP.state.settings = res.settings; PP.toast(t('settings.scaleNow', { p: next }), 'info', 1600); }
  }

  function bind() {
    $('settingsBtn').addEventListener('click', () => open());
    $('saveSettingsBtn').addEventListener('click', save);
    $('settingsModal').addEventListener('close', () => { applyTheme(PP.state.settings.themeAccent); PP.glass.refresh(); });
    $('accentMode').addEventListener('change', syncAccentHint);
    $('appearance').addEventListener('change', syncAccentHint);
    const tabs = $('settingsModal').querySelector('.setNav');
    tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-settab]'); if (b) showSection(b.dataset.settab); });
    tabs.addEventListener('keydown', (e) => {
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      let i = SECTIONS.indexOf(section);
      if (e.key === 'Home') i = 0; else if (e.key === 'End') i = SECTIONS.length - 1;
      else i = (i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + SECTIONS.length) % SECTIONS.length;
      showSection(SECTIONS[i]);
      tabs.querySelector(`[data-settab="${section}"]`).focus();
    });
    $('swatches').addEventListener('click', (e) => {
      const b = e.target.closest('button.swatch');
      if (!b) return;
      pendingAccent = b.dataset.color;
      renderSwatches(pendingAccent);
      applyTheme(pendingAccent);
      syncAccentHint();
    });
    $('swatches').addEventListener('input', (e) => {
      if (e.target.id !== 'customColor') return;
      pendingAccent = e.target.value.toUpperCase();
      applyTheme(pendingAccent);
      const lab = e.target.closest('.swatch');
      $('swatches').querySelectorAll('.swatch').forEach(s => s.classList.remove('on'));
      lab.classList.add('on');
      lab.style.setProperty('--c', pendingAccent);
      syncAccentHint();
    });
    $('checkUpdateBtn').addEventListener('click', async () => { setUpdateStatus({ state: 'checking' }); setUpdateStatus(await window.api.checkUpdate()); });
    window.api.on('update:status', setUpdateStatus);

    // Automatic backups
    $('autoBackupChoose').addEventListener('click', async () => {
      const r = await window.api.autoBackupChooseDir();
      if (r && r.ok) { pendingBackupDir = r.dir; refreshBackupInfo(); }
    });
    $('autoBackupDefault').addEventListener('click', () => { pendingBackupDir = ''; refreshBackupInfo(); });
    $('autoBackupRun').addEventListener('click', async () => {
      if (pendingBackupDir != null) { PP.toast(t('backup.saveFirst'), 'info', 4000); return; }
      const r = await window.api.autoBackupRun();
      if (r && r.ok) { PP.toast(t('backup.done', { path: r.filePath }), 'ok', 5000); refreshBackupInfo(); }
      else PP.toast(t('backup.failed'), 'error');
    });
    $('autoBackupOpen').addEventListener('click', () => window.api.autoBackupOpenDir());
    // Buttons that do the same as an entry of the ⋯ menu.
    $('settingsModal').addEventListener('click', (e) => {
      const b = e.target.closest('[data-menu-proxy]');
      if (b) $(b.dataset.menuProxy).click();
    });
  }

  Object.assign(PP, { openSettings: open, bindSettings: bind, applyTheme, stepScale });
})(window.PP);
