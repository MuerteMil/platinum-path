(function (PP) {
  'use strict';
  const { t, $, escapeHtml, safeUrl, fmtDate, fmtNum, timeAgo } = PP;
  const L = PP.logic;

  const TAGS = PP.tags; // built-in + custom achievement tags (tags.js)

  let current = null;       // appid being edited
  let achievements = [];
  let sets = [];            // Steam achievement sets with progress (empty when the game has none)
  let collections = [];     // being edited in "My data"
  let openSeq = 0;
  let fresh = false;        // Steam brought new data that is not on screen yet
  let edits = 0;            // notes, tags… changed in this sheet (see showFresh)
  let revealed = new Set(); // hidden achievements whose description was asked for (this visit only)
  let saved = null;         // "My data" saves itself; the values it had when loaded or saved last
  let saveTimer = null;
  let saveChain = Promise.resolve();

  const GENRES = {
    spanish: ['Plataformas', 'Plataformas de precisión', 'Metroidvania', 'Roguelike', 'Roguelite', 'Deckbuilder', 'RPG', 'Acción', 'Aventura', 'Puzzle', 'Estrategia', 'Soulslike', 'FPS', 'Simulación', 'Carreras', 'Ritmo', 'Terror', 'Indie', 'Casual'],
    english: ['Platformer', 'Precision platformer', 'Metroidvania', 'Roguelike', 'Roguelite', 'Deckbuilder', 'RPG', 'Action', 'Adventure', 'Puzzle', 'Strategy', 'Soulslike', 'FPS', 'Simulation', 'Racing', 'Rhythm', 'Horror', 'Indie', 'Casual']
  };

  function rarityClass(p) {
    if (p == null) return '';
    if (p < 5) return 'r-ultra';
    if (p < 15) return 'r-rare';
    if (p < 40) return 'r-uncommon';
    return 'r-common';
  }

  function tagsOf(a) {
    const set = new Set(Array.isArray(a.tags) ? a.tags : []);
    if (a.missable) set.add('missable');
    return TAGS.all().filter(x => set.has(x));
  }

  function fillSuggestions() {
    const set = new Set([...(GENRES[PP.getLang()] || GENRES.english), ...L.allGenres(PP.state.library)]);
    $('genreSuggestions').innerHTML = Array.from(set).map(v => `<option value="${escapeHtml(v)}"></option>`).join('');
    $('collectionSuggestions').innerHTML = L.allCollections(PP.state.library).map(v => `<option value="${escapeHtml(v)}"></option>`).join('');
  }

  // ---------- hero ----------
  function ring(p, label, done) {
    const r = 26, c = 2 * Math.PI * r;
    return `<svg class="ring ${done ? 'done' : ''}" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="${r}" class="ringBg"/>
      <circle cx="32" cy="32" r="${r}" class="ringFg" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - p / 100)).toFixed(1)}"/>
      <text x="32" y="37" text-anchor="middle">${label}%</text></svg>`;
  }

  function renderHero(g) {
    $('editTitle').textContent = g.name || `App ${g.appid}`;
    const sub = [t('edit.sub', { id: g.appid })];
    if (g.lastPlayedSec) sub.push(t('edit.lastPlayed', { d: timeAgo(g.lastPlayedSec * 1000) }));
    $('editSub').textContent = sub.join(' · ');
    $('heroCollections').innerHTML = L.collectionsOf(g).map(c => `<span class="miniChip">${escapeHtml(c)}</span>`).join('');

    const cover = $('editCover');
    cover.classList.remove('broken');
    cover.parentElement.classList.remove('noCover');
    cover.dataset.coverAppid = g.appid;
    cover.dataset.title = g.name || '';
    cover.dataset.step = '0';
    cover.src = g.coverUrl || `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.appid}/header.jpg`;
    const bg = safeUrl(g.heroUrl || g.coverUrl || '');
    $('heroBg').style.backgroundImage = bg ? `url("${bg}")` : '';

    const done = L.isDone(g);
    const has = Number(g.achTotal) > 0;
    const p = L.pct(g.achUnlocked, g.achTotal);
    const d = L.effectiveDifficulty(g);
    const h = L.hltbHours(g);
    const left = L.hltbLeft(g);
    const stats = [];
    stats.push(`<div class="hStat ringStat">${ring(has ? p : 0, L.pctInt(g.achUnlocked, g.achTotal), done)}<div><span>${escapeHtml(t('hero.progress'))}</span><b>${has ? `${Number(g.achUnlocked) || 0}/${Number(g.achTotal)}` : escapeHtml(g.noStats ? t('card.noAch') : '—')}</b></div></div>`);
    stats.push(`<div class="hStat"><span>${escapeHtml(t('hero.hours'))}</span><b>${fmtNum(L.effectiveHours(g), 1)}</b></div>`);
    stats.push(`<div class="hStat"><span>${escapeHtml(t('hero.difficulty'))}</span><b>${d.value == null ? '—' : `${d.estimated ? '~' : ''}${d.value}/10`}</b>${d.estimated ? `<small>${escapeHtml(t('hero.estimated'))}</small>` : ''}</div>`);
    if (PP.state.settings.hltbEnabled !== false || g.hltbManual) {
      const hl = h != null ? `~${fmtNum(h, 0)} h` : (g.hltb && !g.hltb.at ? '…' : '—');
      stats.push(`<div class="hStat" id="hltbStat"><span>${escapeHtml(t('hltb.label'))}</span><b>${hl}</b>${left != null ? `<small>${escapeHtml(left > 0 ? t('hltb.left', { h: fmtNum(left, 0) }) : t('hltb.over'))}</small>` : ''}</div>`);
    }
    if (Number(g.setsTotal) >= 2) stats.push(`<div class="hStat"><span>${escapeHtml(t('hero.sets'))}</span><b>${Number(g.setsDone) || 0}/${Number(g.setsTotal)}</b></div>`);
    const no = done ? PP.platinumNo(g.appid) : null;
    if (done && g.completedAtSec) stats.push(`<div class="hStat gold"><span>${escapeHtml(no ? t('plat.no', { n: fmtNum(no) }) : t('hero.completed'))}</span><b>${PP.icon('gem')} ${escapeHtml(fmtDate(g.completedAtSec * 1000, false))}</b></div>`);
    if (L.isLost(g)) stats.push(`<div class="hStat"><span>${escapeHtml(t('card.wasDone'))}</span><b>${escapeHtml(fmtDate(g.completedAtSec * 1000, false))}</b></div>`);
    $('heroStats').innerHTML = stats.join('');
    $('sharePlatBtn').hidden = !done;
    $('hltbLinkBtn').hidden = !(g.hltb && g.hltb.id);
  }

  // ---------- "My data" tab ----------
  function renderCollections() {
    const box = $('collectionChips');
    const input = $('collectionInput');
    box.querySelectorAll('.chip').forEach(c => c.remove());
    for (const c of collections) {
      const el = document.createElement('span');
      el.className = 'chip';
      el.innerHTML = `${escapeHtml(c)} <button type="button" data-remove-col="${escapeHtml(c)}" aria-label="${escapeHtml(t('edit.removeCollection', { c }))}">${PP.icon('close')}</button>`;
      box.insertBefore(el, input);
    }
  }

  function fillForm(g) {
    const values = formOf(g);
    for (const k of Object.keys(values)) setField(k, values[k]);
    $('collectionInput').value = '';
    fillHints(g);
    saved = readForm();
    setSaveState('');

    const desc = $('editDescription');
    desc.textContent = g.description || '';
    desc.hidden = !g.description;

    const alert = $('editAlert');
    if (g.newAchAlert) {
      alert.innerHTML = `<span>${PP.icon('alert')} ${escapeHtml(t('edit.newAchAlert', { n: g.newAchAlert.added || 1 }))}</span> <button class="btn small" type="button" id="dismissAlertBtn">${escapeHtml(t('edit.dismiss'))}</button>`;
      alert.hidden = false;
    } else {
      alert.hidden = true;
      alert.innerHTML = '';
    }
  }

  function fillHints(g) {
    $('estDiffHint').textContent = L.hasValue(g.estDifficulty)
      ? t('edit.estimated', { d: g.estDifficulty, p: fmtNum(g.rarestPct, 1) })
      : t('edit.noEstimate');
    $('steamHoursHint').textContent = t('edit.steamHours', { h: fmtNum(Number(g.hours) || 0, 1) });
    const c = g.hltb && g.hltb.comp100;
    $('hltbHint').textContent = c ? t('hltb.hint', { h: fmtNum(c, 1) }) : t('hltb.none');
  }

  const FIELDS = {
    status: 'editStatus', rating: 'editRating', difficulty: 'editDifficulty', manualHours: 'editManualHours', hltbManual: 'editHltbManual',
    genrePrimary: 'editGenrePrimary', genreSecondary: 'editGenreSecondary', notes: 'editNotes'
  };
  function readForm() {
    const out = { collections: collections.slice() };
    for (const [k, id] of Object.entries(FIELDS)) out[k] = $(id).value.trim();
    return out;
  }
  /** A game's values as the form shows them. */
  function formOf(g) {
    const num = (v, positive) => (L.hasValue(v) && (!positive || Number(v) > 0) ? String(v) : '');
    return {
      status: g.status || '', rating: num(g.rating), difficulty: num(g.difficulty),
      manualHours: num(g.manualHours, true), hltbManual: num(g.hltbManual, true),
      genrePrimary: g.genrePrimary || '', genreSecondary: g.genreSecondary || '', notes: g.notes || '',
      collections: L.collectionsOf(g).slice()
    };
  }
  function setField(k, value) {
    if (k === 'collections') { collections = value.slice(); renderCollections(); }
    else $(FIELDS[k]).value = value;
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** What the player changed since the form was loaded or saved. Only this is sent, so a value that
   *  arrived meanwhile (genres from the store, a status cleared by the 100%) is never undone. */
  function changedFields() {
    const form = readForm(), out = {};
    if (saved) for (const k of Object.keys(form)) if (!same(form[k], saved[k])) out[k] = form[k];
    return out;
  }
  const isDirty = () => Object.keys(changedFields()).length > 0;

  /** The library was read again with the sheet open: show new values in the fields nobody touched. */
  function refreshSheet() {
    const g = current && saved && $('editModal').open ? PP.gameById(current) : null;
    if (!g) return;
    const now = readForm(), next = formOf(g);
    for (const k of Object.keys(next)) {
      const el = k === 'collections' ? $('collectionInput') : $(FIELDS[k]);
      if (!same(now[k], saved[k]) || same(next[k], saved[k]) || document.activeElement === el) continue;
      setField(k, next[k]);
      saved[k] = readForm()[k];
    }
    fillHints(g);
  }

  function switchTab(tab) {
    document.querySelectorAll('[data-sheettab]').forEach(b => {
      const on = b.dataset.sheettab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('[data-sheetpane]').forEach(p => { p.hidden = p.dataset.sheetpane !== tab; });
  }

  // ---------- 2.0: "My data" saves itself ----------
  function setSaveState(state) {
    const el = $('saveState');
    el.className = `saveState ${state === 'ok' ? 'ok' : state === 'err' ? 'err' : ''}`;
    el.textContent = state === 'pending' ? t('edit.saving') : state === 'ok' ? `✓ ${t('edit.savedShort')}` : state === 'err' ? t('edit.saveFailed') : '';
  }
  function scheduleSave(ms = 700) {
    if (!current) return;
    if (!isDirty()) return;
    setSaveState('pending');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, ms);
  }
  /** Saves "My data" if it changed. Saves run one after another. */
  function saveNow() {
    clearTimeout(saveTimer); saveTimer = null;
    const appid = current;
    saveChain = saveChain.then(async () => {
      const g = PP.gameById(appid);
      if (!g || appid !== current) return;
      const changes = changedFields();
      if (!Object.keys(changes).length) { setSaveState(''); return; }
      const patch = { appid, ...changes };
      // Lock genres only when the user actually changed them, so the store can still
      // fill them in for a game that was saved before its details arrived.
      if ('genrePrimary' in changes || 'genreSecondary' in changes) patch.genreLocked = true;
      const res = await window.api.updateGame(patch);
      if (res && res.ok && res.game) {
        if (appid === current) Object.assign(saved, changes);
        replaceInLibrary({ ...res.game, hltb: res.game.hltb || g.hltb });
        if (appid === current) { renderHero(PP.gameById(appid)); setSaveState('ok'); }
        PP.render();
      } else if (appid === current) {
        setSaveState('err');
        PP.toast(PP.errorText(res && res.error), 'error');
      }
    }).catch(() => { if (appid === current) setSaveState('err'); });
    return saveChain;
  }
  /** Before closing: a collection still being typed is added, then everything is saved. */
  async function flushSave() {
    if (!current) return;
    if ($('collectionInput').value.trim()) addCollectionFromInput();
    if (saveTimer || isDirty()) await saveNow(); else await saveChain;
  }

  function replaceInLibrary(game) {
    const idx = PP.state.library.findIndex(x => Number(x.appid) === Number(game.appid));
    if (idx >= 0) PP.state.library[idx] = game;
  }

  async function open(appid, { tab = 'ach' } = {}) {
    const g = PP.gameById(appid);
    if (!g) return;
    // Anything typed in "My data" in the last second is saved before the sheet is refilled
    // (also when the same game is opened again, e.g. from the command palette).
    if ($('editModal').open && current) await flushSave();
    current = Number(appid);
    const seq = ++openSeq;
    if (PP.glass) PP.glass.focus(current);
    fillSuggestions();
    TAGS.fillFilterSelect($('achFilter'));
    renderHero(g);
    fillForm(g);
    switchTab(tab);
    achievements = [];
    sets = [];
    revealed = new Set();
    $('achSearch').value = '';
    $('achSet').value = 'all';
    $('achievementsList').innerHTML = `<div class="muted pad">${escapeHtml(t('common.loading'))}</div>`;
    $('nextTarget').innerHTML = '';
    $('achCount').textContent = '';
    document.body.classList.add('modalOpen');
    if (!$('editModal').open) $('editModal').showModal();
    loadHltb(seq);
    await loadAchievements(false, seq);
  }


  async function loadHltb(seq) {
    const g = PP.gameById(current);
    if (!g || PP.state.settings.hltbEnabled === false) return;
    if (g.hltb && g.hltb.at && !g.hltb.error) return; // after an error it is tried again
    const res = await window.api.hltb(current);
    if (seq !== openSeq || !res || !res.hltb) return;
    const game = PP.gameById(current);
    if (game) { game.hltb = res.hltb; renderHero(game); fillHints(game); }
  }

  /**
   * What is saved is shown at once; Steam is asked afterwards, only if it has been a while
   * (or with the Refresh button), and the list is updated when it answers.
   */
  async function loadAchievements(refresh, seq = openSeq) {
    const id = current;
    fresh = false;
    setSyncState('');
    let stale = refresh;
    if (!refresh) {
      const res = await window.api.achievements(id, { local: true }).catch(() => null);
      if (seq !== openSeq) return; // another game was opened meanwhile
      stale = !!(res && res.stale);
      takeAchievements(res);
      if (achievements.length || !stale) renderAchievements(); // nothing saved yet: "Loading…" stays
    }
    if (!stale) return;
    setSyncState('busy');
    const res = await window.api.achievements(id, { refresh: true }).catch(() => null);
    if (seq !== openSeq) return;
    setSyncState(!res || !res.ok || res.failed ? 'err' : '');
    fresh = true;
    await showFresh(seq);
  }

  function takeAchievements(res) {
    achievements = (res && res.achievements) || [];
    sets = (res && Array.isArray(res.sets)) ? res.sets : [];
    if (res && res.game) applyGame(res.game);
  }

  /** Notes, tags or links open in a row: the list is not redrawn under the player's hands. */
  const panelOpen = () => !!$('editModal').querySelector('.achTagPicker:not([hidden]), .achNoteEdit:not([hidden]), .achLinks:not([hidden])');

  /** Shows what Steam brought, now or as soon as the open panel is closed. */
  async function showFresh(seq = openSeq) {
    if (!fresh || panelOpen()) return;
    const before = edits;
    const res = await window.api.achievements(current, { local: true }).catch(() => null);
    if (seq !== openSeq || !fresh || panelOpen()) return;
    if (before !== edits) return showFresh(seq); // something was marked meanwhile: read it again
    fresh = false;
    if (!res || !res.ok) { if (!achievements.length) renderAchievements(); return; }
    const same = achievements.length && JSON.stringify([achievements, sets]) === JSON.stringify([res.achievements, res.sets]);
    takeAchievements(res);
    if (!same) keepingPlace(renderAchievements);
  }

  /** Redraws the list without moving what the player is looking at, nor the keyboard focus. */
  function keepingPlace(draw) {
    const body = $('editModal').querySelector('.sheetBody');
    const top = body.getBoundingClientRect().top;
    const key = (r) => `${r.dataset.api}|${r.classList.contains('unlocked')}`; // one just unlocked goes elsewhere
    const rows = () => [...$('achievementsList').querySelectorAll('.achRow')];
    const seen = body.scrollTop > 0 ? rows().filter(r => r.getBoundingClientRect().bottom > top).slice(0, 12).map(r => [key(r), r.getBoundingClientRect().top]) : [];
    const el = document.activeElement;
    const row = el && el.closest && el.closest('.achRow');
    const focus = row && [row.dataset.api, el.dataset.achAct];
    draw();
    const now = new Map(rows().map(r => [key(r), r]));
    const anchor = seen.find(([k]) => now.has(k));
    if (anchor) body.scrollTop += now.get(anchor[0]).getBoundingClientRect().top - anchor[1];
    if (focus && focus[1]) {
      const b = $('editModal').querySelector(`.achRow[data-api="${CSS.escape(focus[0])}"] [data-ach-act="${focus[1]}"]`);
      if (b) b.focus({ preventScroll: true });
    }
  }

  /** '' | 'busy' (asking Steam) | 'err' (it did not answer: what is shown is what was saved). */
  function setSyncState(state) {
    const box = $('achSync');
    const g = PP.gameById(current) || {};
    const text = state === 'busy' ? t('ach.refreshing')
      : state === 'err' ? (achievements.length && g.achSyncedAt ? t('ach.refreshFailedSaved', { ago: timeAgo(g.achSyncedAt) }) : t('ach.refreshFailed')) : '';
    box.className = `achSync muted ${state}`;
    box.innerHTML = text ? `${PP.icon(state === 'err' ? 'alert' : 'sync')} ${escapeHtml(text)}` : '';
    box.title = state === 'err' ? text : '';
    $('achRefreshBtn').disabled = state === 'busy';
  }

  /** New totals from the main process (after a refresh or a "does not count" change). */
  function applyGame(game) {
    const keepHltb = (PP.gameById(current) || {}).hltb;
    replaceInLibrary({ ...game, hltb: game.hltb || keepHltb });
    renderHero(PP.gameById(current));
    refreshSheet();
  }

  // ---------- achievement sets ----------
  const setById = (id) => sets.find(s => s.id === (Number(id) || 0)) || null;
  /** Show set sections only when they add something: two or more sets, or a DLC set. */
  function hasSets() { return sets.length >= 2 || sets.some(s => s.dlcAppId); }

  /** Why an achievement does not count for 100% ('' when it counts). Same rules as the main process. */
  function notCounted(a) {
    if (a.existsInCurrentSteamData === false) return 'removed';
    const s = setById(a.groupId);
    // A set Steam does not show to players (developer-only) is not in `sets`: it does not count.
    if (!s && sets.length && (Number(a.groupId) || 0) !== 0) return 'hiddenSet';
    if (a.archived || (s && s.archived)) return 'archived';
    if (s && !s.owned) return 'dlc';
    if (a.excluded) return 'user';
    return '';
  }

  function setName(s) {
    if (s.name) return s.name;
    return s.dlcAppId ? t('sets.kindDlc') : t('sets.base');
  }

  function fillSetSelect() {
    const sel = $('achSet');
    const show = hasSets();
    sel.hidden = !show;
    if (!show) { sel.value = 'all'; return; }
    const prev = sel.value;
    sel.innerHTML = `<option value="all">${escapeHtml(t('sets.all'))}</option>` +
      sets.map(s => `<option value="${s.id}">${escapeHtml(setName(s))}</option>`).join('');
    sel.value = [...sel.options].some(o => o.value === prev) ? prev : 'all';
  }

  function setHeadHTML(s, shown) {
    const done = s.total > 0 && s.unlocked >= s.total;
    const p = L.pctInt(s.unlocked, s.total);
    const kind = s.dlcAppId ? 'dlc' : 'base';
    const owned = s.dlcAppId ? `<label class="check setOwned"><input type="checkbox" data-dlc-owned="${s.dlcAppId}" ${s.owned ? 'checked' : ''}/> <span>${escapeHtml(t('sets.owned'))}</span></label>` : '';
    const state = !s.owned ? `<span class="setOff">${escapeHtml(t('sets.off'))}</span>`
      : s.archived ? `<span class="setOff">${escapeHtml(t('sets.archived'))}</span>`
      : done ? `<span class="setDone">${escapeHtml(t('sets.done'))}</span>` : '';
    return `
      <div class="setHead ${kind} ${done && s.owned ? 'done' : ''} ${!s.owned || s.archived ? 'off' : ''}">
        <div class="setTitle">
          <span class="setKind">${escapeHtml(s.dlcAppId ? t('sets.kindDlc') : t('sets.kindBase'))}</span>
          <b>${escapeHtml(setName(s))}</b>
          ${state}
          ${shown !== s.all ? `<span class="muted setShown">${escapeHtml(t('sets.shown', { n: shown, all: s.all }))}</span>` : ''}
        </div>
        <div class="setProg">
          ${s.owned && s.total ? `<div class="setBar"><i style="width:${p}%"></i></div><span>${s.unlocked}/${s.total}</span>`
            : `<span class="setCount">${escapeHtml(t('sets.count', { n: s.all }))}</span>`}
          ${owned}
        </div>
      </div>`;
  }

  // ---------- achievements ----------
  function iconFor(a) {
    return a.unlocked
      ? (a.localIconUrl || a.iconUrl || '')
      : (a.localGrayIconUrl || a.iconGrayUrl || a.localIconUrl || a.iconUrl || '');
  }

  function renderAchievements() {
    if (fresh) setTimeout(showFresh); // redrawing closed the open panels: what was waiting can be shown
    const list = $('achievementsList');
    const g = PP.gameById(current) || {};
    const live = achievements.filter(a => !notCounted(a)); // what counts for 100%, as Steam counts it
    $('achCount').textContent = live.length ? t('ach.count', { u: live.filter(a => a.unlocked).length, t: live.length }) : '';
    fillSetSelect();

    // What does not count for 100%, and why.
    const nc = { archived: 0, dlc: 0, user: 0 };
    for (const a of achievements) { const r = notCounted(a); if (r in nc) nc[r]++; }
    const parts = Object.entries(nc).filter(([, n]) => n > 0).map(([k, n]) => t(`ach.nc.${k}`, { n }));
    $('achNotice').innerHTML = parts.length ? `${PP.icon('info')} ${escapeHtml(t('ach.notCounted', { list: parts.join(' · ') }))}` : '';
    $('achNotice').hidden = !parts.length;

    const suspect = live.filter(a => !a.unlocked && L.isSuspect(a)).length;
    $('achSuspect').innerHTML = suspect ? `${PP.icon('alert')}<span>${escapeHtml(t('ach.suspect', { n: suspect }))}</span>` : '';
    $('achSuspect').hidden = !suspect;

    if (!achievements.length) {
      list.innerHTML = `<div class="muted pad">${escapeHtml(g.noStats ? t('ach.noStats') : t('ach.notSynced'))}</div>`;
      $('nextTarget').innerHTML = '';
      return;
    }

    const f = $('achFilter').value;
    const s = $('achSort').value;
    const term = L.norm($('achSearch').value).trim();
    const setSel = hasSets() ? $('achSet').value : 'all';
    let items = achievements.slice();
    if (setSel !== 'all') items = items.filter(a => (Number(a.groupId) || 0) === Number(setSel));
    if (f === 'unlocked') items = items.filter(a => a.unlocked);
    if (f === 'locked') items = items.filter(a => !a.unlocked && !notCounted(a));
    if (f === 'notCounted') items = items.filter(a => notCounted(a));
    if (f === 'hidden') items = items.filter(a => a.hidden);
    if (f.startsWith('tag:')) items = items.filter(a => tagsOf(a).includes(f.slice(4)));
    if (f === 'noted') items = items.filter(a => (a.userNote || '').trim());
    if (term) items = items.filter(a => L.norm(`${a.displayName} ${a.description} ${a.userNote || ''}`).includes(term));

    const pctOf = (a) => (a.globalPct == null ? -1 : a.globalPct);
    if (s === 'easy') items.sort((a, b) => (a.unlocked - b.unlocked) || (pctOf(b) - pctOf(a)));
    if (s === 'rare') items.sort((a, b) => (pctOf(a) < 0) - (pctOf(b) < 0) || pctOf(a) - pctOf(b));
    if (s === 'recent') items.sort((a, b) => (b.unlockTimeSec || 0) - (a.unlockTimeSec || 0));

    // Next target: same rule as the card (missable first, then the most common one).
    const pick = L.pickNext(live.filter(a => !a.unlocked && (setSel === 'all' || (Number(a.groupId) || 0) === Number(setSel))));
    const next = pick && pick.ach;
    const showNext = next && (f === 'all' || f === 'locked') && !term;
    if (showNext) items = items.filter(a => a !== next);
    $('nextTarget').innerHTML = showNext
      ? `<div class="nextTarget"><div class="nextLabel">${PP.icon(pick.missable ? 'alert' : 'target')} ${escapeHtml(t('ach.next'))} <span class="muted">— ${escapeHtml(t(pick.missable ? 'ach.nextMissable' : 'ach.nextHint'))}</span></div>${rowHTML(next, true)}</div>`
      : '';

    // Achievements that count go first; archived / not counted ones at the end of their list.
    items.sort((a, b) => (!!notCounted(a)) - (!!notCounted(b)));

    if (!items.length) {
      list.innerHTML = `<div class="muted pad">${escapeHtml(t('ach.none'))}</div>`;
      return;
    }
    if (!hasSets()) {
      list.innerHTML = items.map(a => rowHTML(a, false)).join('');
      return;
    }
    // One section per set, in Steam's order. The next target is counted in its set too.
    const html = [];
    const placed = new Set();
    for (const s of sets) {
      const inSet = items.filter(a => (Number(a.groupId) || 0) === s.id);
      inSet.forEach(a => placed.add(a));
      const shownCount = inSet.length + (showNext && (Number(next.groupId) || 0) === s.id ? 1 : 0);
      if (!inSet.length) continue;
      html.push(`<section class="achSet">${setHeadHTML(s, shownCount)}${inSet.map(a => rowHTML(a, false)).join('')}</section>`);
    }
    const rest = items.filter(a => !placed.has(a));
    if (rest.length) html.push(`<section class="achSet"><div class="setHead"><div class="setTitle"><b>${escapeHtml(t('sets.other'))}</b></div></div>${rest.map(a => rowHTML(a, false)).join('')}</section>`);
    list.innerHTML = html.join('');
  }

  function rowHTML(a, isNext) {
    const icon = safeUrl(iconFor(a));
    const fallback = safeUrl(a.unlocked ? a.iconUrl : (a.iconGrayUrl || a.iconUrl));
    // A hidden achievement still locked: its description is a spoiler, so it is shown on request.
    const secret = a.hidden && !a.unlocked && !revealed.has(a.achievementApiName);
    const known = a.description || a.hiddenDesc || '';
    const desc = secret || !known ? (a.hidden && !known ? t('ach.hiddenDesc') : '') : known;
    const reveal = secret && known ? `<button type="button" class="revealBtn" data-reveal>${PP.icon('eye')}<span>${escapeHtml(t('ach.reveal'))}</span></button>` : '';
    const tags = tagsOf(a);
    const badges = [];
    badges.push(a.unlocked
      ? `<span class="achBadge ok">${escapeHtml(t('ach.unlocked'))} · ${escapeHtml(fmtDate(a.unlockTimeSec ? a.unlockTimeSec * 1000 : a.unlockDate, false))}</span>`
      : `<span class="achBadge locked">${escapeHtml(t('ach.locked'))}</span>`);
    if (a.globalPct != null) badges.push(`<span class="achBadge ${rarityClass(a.globalPct)}">${escapeHtml(t('ach.global', { p: fmtNum(a.globalPct, 1) }))}</span>`);
    if (a.hidden) badges.push(`<span class="achBadge hid">${escapeHtml(t('ach.hidden'))}</span>`);
    const why = notCounted(a);
    if (why === 'archived') badges.push(`<span class="achBadge arch" title="${escapeHtml(t('ach.archivedHint'))}">${escapeHtml(t('ach.archived'))}</span>`);
    if (why === 'user') badges.push(`<span class="achBadge off">${escapeHtml(t('ach.excludedBadge'))}</span>`);
    for (const tg of tags) badges.push(TAGS.badgeHTML(tg));
    if (why === 'removed') badges.push(`<span class="achBadge">${escapeHtml(t('ach.removed'))}</span>`);
    const api = escapeHtml(a.achievementApiName);
    const name = a.displayName || a.achievementApiName;
    // 2.0: the tag picker and the note editor are built when opened, not for every row
    // (games with hundreds of achievements opened much slower).
    return `
      <div class="achRow ${a.unlocked ? 'unlocked' : 'locked'} ${isNext ? 'next' : ''} ${why ? 'notCounted' : ''}" data-api="${api}">
        <img class="achIcon ${!a.unlocked && !a.localGrayIconUrl && !a.iconGrayUrl ? 'noGray' : ''}" src="${icon}" ${fallback && fallback !== icon ? `data-fallback="${fallback}"` : ''} alt="" loading="lazy"/>
        <div class="achMeta">
          <div class="achName">${escapeHtml(name)}</div>
          ${desc ? `<div class="achDesc muted">${escapeHtml(desc)}</div>` : ''}${reveal}
          <div class="achBadges">${badges.join('')}</div>
          ${a.userNote ? `<div class="achNoteText">${PP.icon('note')}<span>${escapeHtml(a.userNote)}</span></div>` : ''}
          <div class="achLinks" hidden></div>
          <div class="achTagPicker" hidden></div>
          <div class="achNoteEdit" hidden></div>
        </div>
        <div class="achTools">
          <button type="button" class="achTool" data-ach-act="links" title="${escapeHtml(t('ach.links'))}" aria-label="${escapeHtml(t('ach.linksFor', { name }))}" aria-expanded="false">${PP.icon('search')}</button>
          <button type="button" class="achTool ${tags.length ? 'on' : ''}" data-ach-act="tags" title="${escapeHtml(t('ach.tags'))}" aria-label="${escapeHtml(t('ach.tagsFor', { name }))}" aria-expanded="false">${PP.icon('tag')}</button>
          <button type="button" class="achTool ${a.userNote ? 'on' : ''}" data-ach-act="note" title="${escapeHtml(t('ach.note'))}" aria-label="${escapeHtml(t('ach.noteFor', { name }))}" aria-expanded="false">${PP.icon('note')}</button>
          ${why === 'removed' || why === 'archived' ? '' : `<button type="button" class="achTool ${a.excluded ? 'on off' : ''}" data-ach-act="exclude" title="${escapeHtml(a.excluded ? t('ach.include') : t('ach.exclude'))}" aria-label="${escapeHtml(t('ach.excludeFor', { name }))}" aria-pressed="${a.excluded ? 'true' : 'false'}">${PP.icon('ban')}</button>`}
        </div>
      </div>`;
  }

  function tagPickerHTML(a) {
    const tags = tagsOf(a);
    return TAGS.all().map(tg => TAGS.toggleHTML(tg, tags.includes(tg))).join('') +
      `<button type="button" class="tagToggle addTag" data-new-tag title="${escapeHtml(t('tags.newTitle'))}">＋ ${escapeHtml(t('tags.new'))}</button>` +
      `<button type="button" class="tagToggle manageTag" data-manage-tags title="${escapeHtml(t('tags.manage'))}" aria-label="${escapeHtml(t('tags.manage'))}">${PP.icon('settings')}</button>` +
      `<span class="newTagForm" hidden>
        <input type="text" class="tagIconInput" data-new-tag-icon maxlength="16" placeholder="${escapeHtml(t('tags.iconPh'))}" title="${escapeHtml(t('tags.iconTitle'))}" aria-label="${escapeHtml(t('tags.iconTitle'))}"/>
        <input type="text" data-new-tag-name maxlength="24" placeholder="${escapeHtml(t('tags.namePh'))}" aria-label="${escapeHtml(t('tags.namePh'))}"/>
        <button type="button" class="btn small primary" data-new-tag-save>${escapeHtml(t('tags.create'))}</button>
      </span>`;
  }
  /** 2.1: where to look up how to get an achievement. The searches use the name of the game too. */
  function linksHTML(a) {
    const g = PP.gameById(current) || {};
    const name = a.displayName || a.achievementApiName;
    const q = encodeURIComponent(`${g.name || ''} "${name}" ${t('ach.linkQuery')}`.trim());
    const link = (url, label) => `<button type="button" class="btn small" data-external-url="${escapeHtml(url)}">${escapeHtml(label)} ${PP.icon('external')}</button>`;
    return link(`https://steamcommunity.com/app/${Number(current)}/guides/?searchText=${encodeURIComponent(name)}`, t('ach.linkGuides'))
      + link(`https://www.youtube.com/results?search_query=${q}`, t('ach.linkVideo'))
      + link(`https://duckduckgo.com/?q=${q}`, t('ach.linkWeb'));
  }
  function noteEditHTML(a) {
    return `<textarea data-ach-note placeholder="${escapeHtml(t('ach.notePh'))}" aria-label="${escapeHtml(t('ach.noteFor', { name: a.displayName || a.achievementApiName }))}">${escapeHtml(a.userNote || '')}</textarea>`;
  }
  /** Fills a row's picker or note editor the first time it is opened. */
  function ensurePanel(row, kind) {
    const box = row.querySelector({ tags: '.achTagPicker', links: '.achLinks', note: '.achNoteEdit' }[kind]);
    if (!box) return null;
    if (!box.dataset.ready) {
      const a = achievements.find(x => x.achievementApiName === row.dataset.api);
      if (!a) return box;
      box.innerHTML = kind === 'tags' ? tagPickerHTML(a) : kind === 'links' ? linksHTML(a) : noteEditHTML(a);
      box.dataset.ready = '1';
    }
    return box;
  }

  async function updateAch(apiName, patch) {
    const a = achievements.find(x => x.achievementApiName === apiName);
    if (!a) return;
    edits++;
    Object.assign(a, patch);
    if (patch.tags) a.missable = patch.tags.includes('missable');
    const res = await window.api.updateAchievement(current, apiName, patch);
    if (res && res.game) { applyGame(res.game); PP.render(); }
    if (res && Array.isArray(res.sets)) sets = res.sets;
    return res;
  }

  function reopenPicker(api) {
    const row = $('editModal').querySelector(`.achRow[data-api="${CSS.escape(api)}"]`);
    if (!row) return null;
    const box = ensurePanel(row, 'tags'); // keep the picker open after re-rendering
    if (box) { box.hidden = false; const b = row.querySelector('[data-ach-act="tags"]'); if (b) b.setAttribute('aria-expanded', 'true'); }
    return box;
  }

  // Creates a custom tag from the inline form of an achievement and applies it to that achievement.
  async function createTagFor(row) {
    const api = row.dataset.api;
    const nameEl = row.querySelector('[data-new-tag-name]');
    const iconEl = row.querySelector('[data-new-tag-icon]');
    if (!nameEl.value.trim()) { nameEl.focus(); return; }
    const tag = await TAGS.create(nameEl.value, iconEl.value);
    if (!tag) { nameEl.focus(); return; }
    const a = achievements.find(x => x.achievementApiName === api);
    if (a) {
      const set = new Set(tagsOf(a));
      set.add(tag.id);
      await updateAch(api, { tags: TAGS.all().filter(x => set.has(x)) });
    }
    renderAchievements();
    reopenPicker(api);
  }

  // ---------- save / delete ----------
  function addCollectionFromInput() {
    const input = $('collectionInput');
    const v = input.value.trim().slice(0, 40);
    if (v && !collections.includes(v)) collections.push(v);
    input.value = '';
    renderCollections();
  }

  async function remove() {
    const g = PP.gameById(current);
    if (!g) return;
    const name = g.name || `App ${g.appid}`;
    const ok = await PP.confirmDialog(t('edit.deleteConfirm', { name }), t('common.delete'));
    if (!ok) return;
    clearTimeout(saveTimer); saveTimer = null;
    await window.api.removeGame(current);
    saved = null;
    current = null;
    $('editModal').close();
    PP.toast(t('edit.deleted', { name }), 'ok');
    await PP.refreshLibrary();
    PP.render();
  }

  function bind() {
    $('deleteGameBtn').addEventListener('click', remove);
    $('editModal').addEventListener('close', () => { document.body.classList.remove('modalOpen'); openSeq++; });

    // Closing with Esc or ✕ saves "My data" first (2.0: there is no Save button any more).
    let closing = false;
    const closeSheet = async () => {
      if (closing) return;
      closing = true;
      try { await flushSave(); } finally { closing = false; }
      if ($('editModal').open) $('editModal').close();
    };
    $('editModal').addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
    $('editForm').addEventListener('submit', (e) => {
      if (e.submitter && e.submitter.value === 'cancel') { e.preventDefault(); closeSheet(); }
    });
    // Any change in "My data" saves after a short pause (typing in the collection box does not:
    // a collection is added with Enter or a comma).
    const dataPane = $('editModal').querySelector('[data-sheetpane="data"]');
    dataPane.addEventListener('input', (e) => { if (e.target.id !== 'collectionInput') scheduleSave(900); });
    dataPane.addEventListener('change', (e) => { if (e.target.id !== 'collectionInput') scheduleSave(200); });
    document.querySelectorAll('[data-sheettab]').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.sheettab)));
    $('achFilter').addEventListener('change', renderAchievements);
    $('achSet').addEventListener('change', renderAchievements);
    // "I have this DLC": its achievement set counts for 100% (Steam counts a DLC set only for owners).
    $('achievementsList').addEventListener('change', async (e) => {
      const box = e.target.closest('[data-dlc-owned]');
      if (!box) return;
      box.disabled = true;
      edits++;
      const res = await window.api.setDlcOwned(current, Number(box.dataset.dlcOwned), box.checked);
      if (res && res.ok) {
        if (Array.isArray(res.sets)) sets = res.sets;
        if (res.game) { applyGame(res.game); PP.render(); }
      }
      renderAchievements();
    });
    $('achSort').addEventListener('change', () => { try { localStorage.setItem('pp.achSort', $('achSort').value); } catch {} renderAchievements(); });
    $('achSearch').addEventListener('input', PP.debounce(renderAchievements, 150));
    $('achRefreshBtn').addEventListener('click', () => loadAchievements(true));
    try { const s = localStorage.getItem('pp.achSort'); if (s) $('achSort').value = s; } catch {}

    document.querySelectorAll('[data-game-link]').forEach(b => b.addEventListener('click', () => PP.openLink(b.dataset.gameLink, current)));
    $('sharePlatBtn').addEventListener('click', (e) => PP.sharePlatinum(current, e.currentTarget));
    $('hltbLinkBtn').addEventListener('click', () => {
      const g = PP.gameById(current);
      if (g && g.hltb && g.hltb.id) window.api.openExternal(`https://howlongtobeat.com/game/${Number(g.hltb.id)}`);
    });

    // Collections chip input
    $('collectionInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addCollectionFromInput(); scheduleSave(150); }
      if (e.key === 'Backspace' && !e.target.value && collections.length) { collections.pop(); renderCollections(); scheduleSave(400); }
    });
    $('collectionInput').addEventListener('change', () => { if ($('collectionInput').value.trim()) { addCollectionFromInput(); scheduleSave(150); } });
    $('collectionChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-remove-col]');
      if (b) { collections = collections.filter(c => c !== b.dataset.removeCol); renderCollections(); scheduleSave(150); return; }
      $('collectionInput').focus();
    });

    $('editAlert').addEventListener('click', async (e) => {
      if (!e.target.closest('#dismissAlertBtn')) return;
      await window.api.updateGame({ appid: current, newAchAlert: null });
      const g = PP.gameById(current);
      if (g) g.newAchAlert = null;
      $('editAlert').hidden = true;
      PP.render();
    });

    const panel = $('editModal');
    panel.addEventListener('click', async (e) => {
      const tagBtn = e.target.closest('[data-tag]');
      if (tagBtn) {
        const api = tagBtn.closest('.achRow').dataset.api;
        const a = achievements.find(x => x.achievementApiName === api);
        if (!a) return;
        const set = new Set(tagsOf(a));
        if (set.has(tagBtn.dataset.tag)) set.delete(tagBtn.dataset.tag); else set.add(tagBtn.dataset.tag);
        await updateAch(api, { tags: TAGS.all().filter(x => set.has(x)) });
        renderAchievements();
        reopenPicker(api);
        return;
      }
      if (e.target.closest('[data-manage-tags]')) { TAGS.openManager(); return; }
      const newBtn = e.target.closest('[data-new-tag]');
      if (newBtn) {
        const form = newBtn.parentElement.querySelector('.newTagForm');
        form.hidden = !form.hidden;
        if (!form.hidden) form.querySelector('[data-new-tag-name]').focus();
        return;
      }
      const saveBtn = e.target.closest('[data-new-tag-save]');
      if (saveBtn) { await createTagFor(saveBtn.closest('.achRow')); return; }
      const rev = e.target.closest('[data-reveal]');
      if (rev) {
        const api = rev.closest('.achRow').dataset.api;
        revealed.add(api);
        const at = $('editModal').querySelector('.sheetBody').scrollTop;
        renderAchievements();
        $('editModal').querySelector('.sheetBody').scrollTop = at;
        return;
      }
      const btn = e.target.closest('[data-ach-act]');
      if (!btn) return;
      const row = btn.closest('.achRow');
      if (!row) return;
      if (btn.dataset.achAct === 'exclude') {
        const a = achievements.find(x => x.achievementApiName === row.dataset.api);
        if (!a) return;
        await updateAch(a.achievementApiName, { excluded: !a.excluded });
        renderAchievements();
        return;
      }
      const box = ensurePanel(row, btn.dataset.achAct);
      if (!box) return;
      box.hidden = !box.hidden;
      btn.setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
      if (box.hidden) { showFresh(); return; }
      if (btn.dataset.achAct === 'note') box.querySelector('textarea').focus();
      if (btn.dataset.achAct === 'tags') { const first = box.querySelector('[data-tag]'); if (first) first.focus(); }
    });
    panel.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const inp = e.target.closest && e.target.closest('[data-new-tag-name], [data-new-tag-icon]');
      if (!inp) return;
      e.preventDefault();
      createTagFor(inp.closest('.achRow'));
    });
    // Custom tags renamed/deleted elsewhere: refresh the filter and the list.
    TAGS.onChange(() => {
      TAGS.fillFilterSelect($('achFilter'));
      if ($('editModal').open) {
        const openPicker = panel.querySelector('.achTagPicker:not([hidden])');
        const api = openPicker && openPicker.closest('.achRow').dataset.api;
        renderAchievements();
        if (api) reopenPicker(api);
      }
    });
    panel.addEventListener('focusout', async (e) => {
      const ta = e.target.closest && e.target.closest('textarea[data-ach-note]');
      if (!ta) return;
      const api = ta.closest('.achRow').dataset.api;
      const a = achievements.find(x => x.achievementApiName === api);
      const val = ta.value.trim();
      if (a && (a.userNote || '') !== val) {
        await updateAch(api, { userNote: val });
        renderAchievements();
      }
    });
  }

  Object.assign(PP, { openEditor: open, bindEditor: bind, refreshSheet, tagsOf, flushSheet: flushSave });
})(window.PP);
