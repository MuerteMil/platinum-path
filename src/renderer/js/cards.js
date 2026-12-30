(function (PP) {
  'use strict';
  const { t, $, escapeHtml, safeUrl, fmtNum, timeAgo } = PP;
  const L = PP.logic;

  function statusLabel(code) { return code ? t(`statusOne.${code}`) : ''; }

  function diffText(g) {
    const d = L.effectiveDifficulty(g);
    if (d.value == null) return { html: '—', title: '' };
    return d.estimated
      ? { html: `~${d.value}<small>/10</small>`, title: t('card.estimated') }
      : { html: `${d.value}<small>/10</small>`, title: '' };
  }

  function cardHTML(g, draggable) {
    const done = L.isDone(g);
    const hasAch = Number(g.achTotal) > 0;
    const p = L.pct(g.achUnlocked, g.achTotal);
    const left = L.remaining(g);
    const almost = L.isAlmost(g);
    const diff = diffText(g);
    const name = g.name || `App ${g.appid}`;

    const badges = [];
    if (done) badges.push(`<span class="badge gold">${PP.icon('gem')} 100%</span>`);
    if (L.isLost(g)) badges.push(`<span class="badge warn" title="${escapeHtml(t('card.wasDoneTitle', { d: PP.fmtDate(g.completedAtSec * 1000, false) }))}">${PP.icon('gem')} ${escapeHtml(t('card.wasDone'))}</span>`);
    else if (g.newAchAlert) badges.push(`<span class="badge warn">${PP.icon('alert')} ${escapeHtml(t('card.newAch'))}</span>`);
    if (!done && almost) badges.push(`<span class="badge almost">${escapeHtml(t('card.almost'))}</span>`);
    if (g.status) badges.push(`<span class="badge status-${escapeHtml(g.status)}">${escapeHtml(statusLabel(g.status))}</span>`);
    if (g.syncError) badges.push(`<span class="badge err" title="${escapeHtml(t('card.syncError'))}">!</span>`);

    const genres = [g.genrePrimary, g.genreSecondary].filter(Boolean).join(' · ');
    const cols = L.collectionsOf(g);
    const progressText = hasAch
      ? `<b>${Number(g.achUnlocked) || 0}</b>/${Number(g.achTotal) || 0} · ${L.pctInt(g.achUnlocked, g.achTotal)}%${!done && left ? ` · ${escapeHtml(t('card.left', { n: left }))}` : ''}`
      : (g.noStats ? escapeHtml(t('card.noAch')) : '—');

    return `
      <article class="card ${done ? 'done' : ''} ${g.status ? 'st-' + escapeHtml(g.status) : ''} ${g.newAchAlert ? 'alerted' : ''}"
        data-appid="${Number(g.appid)}" tabindex="0" ${draggable ? 'draggable="true"' : ''} aria-label="${escapeHtml(name)}">
        <div class="cover">
          ${PP.coverImg(g)}
          <div class="coverBadges">${badges.join('')}</div>
          <div class="cardActions">
            <button type="button" class="cardBtn" data-act="play" title="${escapeHtml(t('card.play'))}" aria-label="${escapeHtml(t('card.playName', { name }))}">${PP.icon('play')}</button>
            <button type="button" class="cardBtn" data-act="edit" title="${escapeHtml(t('card.edit'))}" aria-label="${escapeHtml(t('card.editName', { name }))}">${PP.icon('note')}</button>
          </div>
          ${draggable ? '<span class="dragHandle" aria-hidden="true">⠿</span>' : ''}
        </div>
        <div class="body">
          <div class="title" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
          <div class="progress ${done ? 'full' : ''}" role="progressbar" aria-valuenow="${L.pctInt(g.achUnlocked, g.achTotal)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${hasAch ? p.toFixed(1) : 0}%"></i></div>
          <div class="progressText muted">${progressText}</div>
          <div class="meta muted">
            <span title="${escapeHtml(t('card.hours'))}"><b>${fmtNum(L.effectiveHours(g), 1)}</b> h</span>
            <span title="${escapeHtml(diff.title)}">${escapeHtml(t('card.difficulty'))} <b>${diff.html}</b></span>
            ${L.hasValue(g.rating) ? `<span>${escapeHtml(t('card.rating'))} <b>${Number(g.rating)}</b></span>` : ''}
          </div>
          ${done ? doneLine(g) : nextLine(g, done)}
          ${hltbLine(g)}
          ${genres || cols.length ? `<div class="cardFoot">${genres ? `<span class="genres muted">${escapeHtml(genres)}</span>` : ''}${cols.map(c => `<span class="miniChip">${escapeHtml(c)}</span>`).join('')}</div>` : ''}
          ${g.notes ? `<div class="notes muted">${escapeHtml(g.notes)}</div>` : ''}
        </div>
      </article>`;
  }

  function hltbLine(g) {
    const h = L.hltbHours(g);
    if (h == null || L.isDone(g)) return '';
    const left = L.hltbLeft(g);
    return `<div class="hltbLine muted">${PP.icon('clock')} ${escapeHtml(t('hltb.label'))}: <b>~${fmtNum(h, 0)} h</b>${left != null ? ` · ${escapeHtml(left > 0 ? t('hltb.left', { h: fmtNum(left, 0) }) : t('hltb.over'))}` : ''}</div>`;
  }

  /** 2.1: which platinum it was, and when. */
  let numbers = new Map();
  function doneLine(g) {
    const n = numbers.get(Number(g.appid));
    if (!n) return '';
    return `<div class="doneLine">${PP.icon('trophy')}<b>${escapeHtml(t('plat.no', { n: fmtNum(n) }))}</b>${g.completedAtSec ? `<span>${escapeHtml(PP.fmtDate(g.completedAtSec * 1000, false))}</span>` : ''}</div>`;
  }

  /** 2.0: the next achievement to go for (the most common one still locked). Spoilers stay hidden. */
  function nextLine(g, done) {
    const n = g.nextAch;
    if (done || !n || !(Number(g.achTotal) > 0)) return '';
    const name = n.hidden ? t('card.nextSpoiler') : n.name;
    return `<div class="nextLine ${n.missable ? 'miss' : ''}" title="${escapeHtml(t(n.missable ? 'ach.nextMissable' : 'card.nextTitle'))}">${PP.icon(n.missable ? 'alert' : 'target')}<span class="vh">${escapeHtml(t('card.next'))}</span><b>${escapeHtml(name)}</b>${n.pct != null ? `<span>· ${fmtNum(n.pct, 1)}%</span>` : ''}</div>`;
  }

  function renderStatsBar(list) {
    const s = L.summary(list);
    const st = PP.state;
    const year = new Date().getFullYear();
    const goal = Number(st.settings.yearlyGoal) || 0;
    // Among platinums, "67/67 at 100%" says nothing: show what they cost instead.
    const parts = st.mode === 'done' && !st.collection ? [
      `<div class="stat"><b>${fmtNum(s.count)}</b> ${escapeHtml(t('bar.platinums', { n: s.count }))}</div>`,
      `<div class="stat"><b>${fmtNum(s.hours, 0)}</b> ${t('bar.hours')}</div>`,
      `<div class="stat"><b>${fmtNum(s.count ? s.hours / s.count : 0, 1)}</b> ${t('bar.avgHours')}</div>`,
      `<div class="stat"><b>${fmtNum(s.unlockedAch)}</b> ${t('bar.achievements')}</div>`
    ] : [
      `<div class="stat"><b>${fmtNum(s.count)}</b> ${t('bar.games')}</div>`,
      `<div class="stat"><b>${fmtNum(s.hours, 1)}</b> ${t('bar.hours')}</div>`,
      `<div class="stat" title="${escapeHtml(t('bar.achTitle'))}"><b>${fmtNum(s.unlockedAch)}</b>/<b>${fmtNum(s.totalAch)}</b> ${t('bar.achievements')}</div>`,
      `<div class="stat"><b>${fmtNum(s.p, 1)}%</b> ${t('bar.progress')}</div>`,
      `<div class="stat"><b>${s.completed}</b>/<b>${s.count}</b> ${t('bar.done')}</div>`
    ];
    if (goal > 0) {
      const done = L.completedInYear(st.library, year);
      const gp = Math.min(100, (done / goal) * 100);
      parts.push(`<div class="stat goal" title="${escapeHtml(t('stats.goal', { year, done, goal }))}">${escapeHtml(t('bar.goal', { year }))}: <b>${done}</b>/<b>${goal}</b><span class="miniBar"><i style="width:${gp.toFixed(0)}%"></i></span></div>`);
    }
    // 2.0: "last sync" is always in the Sync button's tooltip; as a chip only when it is old
    // (more than 2 hours, or never), which is when it is worth noticing. One header row less.
    const ago = `${t('bar.lastSync')}: ${timeAgo(st.lastSync)}`;
    $('syncBtn').title = ago;
    if (!st.lastSync || Date.now() - st.lastSync > 2 * 3600 * 1000) parts.push(`<div class="stat syncAgo warnStale">${t('bar.lastSync')}: <b>${escapeHtml(timeAgo(st.lastSync))}</b></div>`);
    $('statsBar').innerHTML = parts.join('');
  }

  // ---------- 2.0: hubs ----------
  // Platinum: the 100% games as a list, a showcase or a tier list. Statistics: overview or recap.
  const HUBS = {
    platinum: [
      { id: 'list', view: 'library', mode: 'done', icon: 'list', label: 'hub.list' },
      { id: 'showcase', view: 'showcase', icon: 'trophy', label: 'hub.showcase' },
      { id: 'tierlist', view: 'tierlist', icon: 'tiers', label: 'tier.title' }
    ],
    progress: [
      { id: 'stats', view: 'stats', icon: 'stats', label: 'hub.overview' },
      { id: 'recap', view: 'recap', icon: 'recap', label: 'recap.title' }
    ]
  };
  function hubOf(st) {
    if (st.view === 'showcase' || st.view === 'tierlist' || (st.view === 'library' && st.mode === 'done' && !st.collection)) return 'platinum';
    if (st.view === 'stats' || st.view === 'recap') return 'progress';
    return null;
  }
  function hubTabActive(tab, st) { return tab.view === st.view && (!tab.mode || tab.mode === st.mode); }

  function viewTitle() {
    const st = PP.state;
    const hub = hubOf(st);
    if (hub === 'platinum') return t('nav.platinum');
    if (hub === 'progress') return t('stats.title');
    if (st.view === 'plan') return t('nav.plan');
    if (st.collection) return st.collection;
    return { all: t('tab.all'), almost: t('tab.almost'), done: t('nav.platinum'), todo: t('tab.todo'), year: t('nav.platinum') }[st.mode] || t(`status.${st.mode}`);
  }

  function navCounts(lib) {
    const c = { all: lib.length, todo: 0, almost: 0, done: 0, in_progress: 0, possible_100: 0, paused: 0 };
    for (const g of lib) {
      if (L.isDone(g)) c.done++; else c.todo++;
      if (L.isAlmost(g)) c.almost++;
      if (g.status && g.status in c) c[g.status]++;
    }
    return c;
  }

  function updateNav() {
    const st = PP.state;
    if (st.mode === 'year') st.mode = 'done'; // 1.x "By year" is now the year filter of Platinum → List
    // Collections in the sidebar
    const cols = L.allCollections(st.library);
    if (st.collection && !cols.includes(st.collection)) st.collection = null;
    const colCount = (c) => st.library.filter(g => L.collectionsOf(g).includes(c)).length;
    setHTML($('collectionNav'), cols.length
      ? cols.map(c => `<button class="navItem" type="button" data-collection="${escapeHtml(c)}"><i>${PP.icon('folder')}</i><span>${escapeHtml(c)}</span><em class="navCount">${colCount(c)}</em></button>`).join('')
      : `<div class="navEmpty muted">${escapeHtml(t('nav.noCollections'))}</div>`);
    const counts = navCounts(st.library);
    document.querySelectorAll('#sidebar [data-count]').forEach(el => {
      const n = counts[el.dataset.count] || 0;
      el.textContent = st.library.length ? fmtNum(n) : '';
      el.classList.toggle('zero', n === 0);
    });
    const hub = hubOf(st);
    const mark = (b, on) => { b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); };
    document.querySelectorAll('#sidebar [data-mode]').forEach(b => mark(b, b.dataset.hub === 'platinum' ? hub === 'platinum' : (st.view === 'library' && !st.collection && b.dataset.mode === st.mode)));
    document.querySelectorAll('#sidebar [data-collection]').forEach(b => mark(b, st.view === 'library' && b.dataset.collection === st.collection));
    document.querySelectorAll('#sidebar [data-view]').forEach(b => mark(b, b.dataset.hub ? hub === b.dataset.hub : st.view === b.dataset.view));
    $('viewTitle').textContent = viewTitle();
    // Hub tabs in the header
    const tabs = $('hubTabs');
    if (hub) {
      // Rebuilt only when the hub (or the language) changes, so keyboard focus survives a sync.
      const sig = `${hub}|${PP.getLang()}`;
      if (tabs.dataset.sig !== sig) {
        tabs.innerHTML = HUBS[hub].map(tb =>
          `<button type="button" role="tab" class="hubTab" data-hubtab="${tb.id}" data-view="${tb.view}" ${tb.mode ? `data-hubmode="${tb.mode}"` : ''}>${PP.icon(tb.icon)}<span>${escapeHtml(t(tb.label))}</span></button>`).join('');
        tabs.dataset.sig = sig;
      }
      HUBS[hub].forEach(tb => {
        const b = tabs.querySelector(`[data-hubtab="${tb.id}"]`);
        const on = hubTabActive(tb, st);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
      tabs.setAttribute('aria-label', viewTitle());
    } else tabs.dataset.sig = '';
    tabs.hidden = !hub;
    // Tooltips for the collapsed (icon-only) sidebar
    document.querySelectorAll('#sidebar .navItem').forEach(b => { const s = b.querySelector('span'); if (s) b.title = s.textContent; });
    const lib = st.view === 'library';
    $('libraryControls').hidden = !lib;
    $('addGamesBtn').classList.toggle('primary', lib); // elsewhere the view has its own main action
    $('statsBar').hidden = !lib;
    $('libraryView').hidden = !lib;
    $('planView').hidden = st.view !== 'plan';
    // The list of platinums also has the tabs and the year: its search goes on a second line.
    $('appHeader').classList.toggle('twoRows', lib && !!hub);
    $('showcaseView').hidden = st.view !== 'showcase';
    $('tierView').hidden = st.view !== 'tierlist';
    $('statsView').hidden = st.view !== 'stats';
    $('recapView').hidden = st.view !== 'recap';
    document.querySelectorAll('[data-viewmode]').forEach(b => { const on = b.dataset.viewmode === st.viewMode; b.classList.toggle('primary', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    // Year filter of Platinum → List ("All years" + each year with 100% games)
    const ys = $('yearSelect');
    const years = Array.from(new Set(PP.state.library.filter(L.isDone).map(L.completedYear).filter(Boolean))).sort((a, b) => b - a);
    if (PP.state.year != null && !years.includes(Number(PP.state.year))) PP.state.year = null;
    const ysig = `${PP.getLang()}|${years.join(',')}`;
    if (ys.dataset.sig !== ysig) { // keep focus and the open list when nothing changed
      ys.innerHTML = `<option value="">${escapeHtml(t('hub.allYears'))}</option>` + years.map(y => `<option value="${y}">${y}</option>`).join('');
      ys.dataset.sig = ysig;
    }
    ys.value = PP.state.year ? String(PP.state.year) : '';
    ys.hidden = !(lib && st.mode === 'done' && !st.collection && years.length);
  }

  function updateFilterBadge() {
    const n = L.activeFilterCount(PP.state.filters);
    const el = $('filterCount');
    el.hidden = n === 0;
    el.textContent = String(n);
  }

  function setHTML(el, html) {
    if (el._ppHtml === html) return;
    el._ppHtml = html;
    el.innerHTML = html;
  }

  function emptyView(st) {
    if (st.collection) return '';
    if (['almost', 'done', 'todo'].includes(st.mode)) return t(`empty.${st.mode}`);
    return ['in_progress', 'possible_100', 'paused'].includes(st.mode) ? t('empty.status', { s: t(`status.${st.mode}`) }) : '';
  }

  function isPriorityMode() { return PP.state.sort === 'priority-asc'; }

  function render() {
    const st = PP.state;
    updateNav();
    updateFilterBadge();
    numbers = L.platinumNumbers(st.library);
    PP.renderNewAch();
    if (st.view === 'plan') { PP.renderPlan(); return; }
    if (st.view === 'showcase') { PP.renderShowcase(); return; }
    if (st.view === 'tierlist') { PP.renderTierList(); return; }
    if (st.view === 'stats') { PP.renderStats(); return; }
    if (st.view === 'recap') { PP.renderRecap(); return; }
    const [sortKey, sortDir] = st.sort.split('-');
    $('sort').value = sortKey;
    if ($('sort').value !== sortKey) { st.sort = 'name-asc'; $('sort').value = 'name'; }
    $('sortDirBtn').innerHTML = PP.icon(sortDir === 'desc' ? 'down' : 'up');
    $('sortDirBtn').setAttribute('aria-label', t(sortDir === 'desc' ? 'sort.desc' : 'sort.asc'));
    const list = L.query(st.library, { term: st.term, mode: st.collection ? 'all' : st.mode, year: st.year, filters: st.filters, sort: st.sort, collection: st.collection });
    renderStatsBar(list);
    const isList = st.viewMode === 'list';
    const drag = isPriorityMode() && !isList;
    $('grid').hidden = isList;
    $('listView').hidden = !isList;
    // Only touch the DOM when something changed: periodic refreshes (every minute,
    // after each sync) would otherwise rebuild every card and reload every cover.
    if (isList) { PP.renderList(list); setHTML($('grid'), ''); }
    else { setHTML($('grid'), list.map(g => cardHTML(g, drag)).join('')); setHTML($('listView'), ''); }
    $('grid').classList.toggle('dragMode', drag);

    const empty = $('emptyState');
    if (!list.length) {
      let msg, btn = '';
      if (!st.settings.hasApiKey || !st.settings.steamId) { msg = t('empty.noSetup'); btn = `<button class="btn primary" type="button" data-empty="settings">${escapeHtml(t('empty.openSettings'))}</button>`; }
      else if (!st.library.length) { msg = t('empty.noGames'); btn = `<button class="btn primary" type="button" data-empty="add">${escapeHtml(t('add.button'))}</button>`; }
      else if (!st.term.trim() && !L.activeFilterCount(st.filters) && !st.year && emptyView(st)) {
        // Nothing was filtered out: this view is simply empty, so say what will appear here.
        msg = emptyView(st);
        if (['almost', 'done'].includes(st.mode) && st.library.some(g => !L.isDone(g))) btn = `<button class="btn" type="button" data-empty="plan">${escapeHtml(t('empty.goPlan'))}</button>`;
      }
      else { msg = t('empty.noResults'); btn = `<button class="btn" type="button" data-empty="clear">${escapeHtml(t('empty.clearFilters'))}</button>`; }
      empty.innerHTML = `<p>${escapeHtml(msg)}</p>${btn}`;
      empty.hidden = false;
    } else {
      empty.hidden = true;
      if (drag) empty.hidden = true;
    }
    if (drag && list.length) PP.toastOnce('dragHint', t('card.dragHint'));
    else if (list.length) PP.toastOnce('statusMenuHint', t('statusMenu.hint'));
  }

  // ---------- events ----------
  function bind() {
    const grid = $('grid');
    grid.addEventListener('click', (e) => {
      const card = e.target.closest('.card');
      if (!card) return;
      const appid = Number(card.dataset.appid);
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'play') { PP.openLink('play', appid); return; }
      PP.openEditor(appid);
    });
    grid.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const card = e.target.closest('.card');
      if (card && e.target === card) PP.openEditor(Number(card.dataset.appid));
    });

    $('emptyState').addEventListener('click', (e) => {
      const b = e.target.closest('[data-empty]');
      if (!b) return;
      if (b.dataset.empty === 'settings') PP.openWizard();
      if (b.dataset.empty === 'add') PP.openAddGames();
      if (b.dataset.empty === 'plan') PP.setView('plan');
      if (b.dataset.empty === 'clear') { PP.state.filters = L.emptyFilters(); PP.state.term = ''; $('q').value = ''; PP.state.mode = 'all'; PP.state.collection = null; PP.savePrefs(); render(); }
    });

    // Drag & drop priority ordering
    let dragId = null;
    grid.addEventListener('dragstart', (e) => {
      const card = e.target.closest('.card');
      if (!card || !isPriorityMode()) return;
      dragId = Number(card.dataset.appid);
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(dragId));
    });
    grid.addEventListener('dragend', (e) => {
      const card = e.target.closest('.card');
      if (card) card.classList.remove('dragging');
      grid.querySelectorAll('.dropBefore,.dropAfter').forEach(el => el.classList.remove('dropBefore', 'dropAfter'));
      dragId = null;
    });
    grid.addEventListener('dragover', (e) => {
      if (dragId == null) return;
      const card = e.target.closest('.card');
      if (!card || Number(card.dataset.appid) === dragId) return;
      e.preventDefault();
      const r = card.getBoundingClientRect();
      const after = (e.clientX - r.left) > r.width / 2;
      grid.querySelectorAll('.dropBefore,.dropAfter').forEach(el => el.classList.remove('dropBefore', 'dropAfter'));
      card.classList.add(after ? 'dropAfter' : 'dropBefore');
    });
    grid.addEventListener('drop', async (e) => {
      if (dragId == null) return;
      const card = e.target.closest('.card');
      if (!card) return;
      e.preventDefault();
      const targetId = Number(card.dataset.appid);
      const after = card.classList.contains('dropAfter');
      const order = L.query(PP.state.library, { sort: 'priority-asc' }).map(g => Number(g.appid)).filter(id => id !== dragId);
      let idx = order.indexOf(targetId);
      if (idx < 0) return;
      if (after) idx++;
      order.splice(idx, 0, dragId);
      order.forEach((id, i) => { const g = PP.gameById(id); if (g) g.priority = i + 1; });
      render();
      await window.api.reorderGames(order);
    });
  }

  const shownOnce = new Set();
  PP.toastOnce = (key, msg) => {
    if (shownOnce.has(key)) return;
    shownOnce.add(key);
    try { if (localStorage.getItem('pp.once.' + key)) return; localStorage.setItem('pp.once.' + key, '1'); } catch {}
    PP.toast(msg, 'info', 6000);
  };

  Object.assign(PP, { platinumNo: (id) => numbers.get(Number(id)) || L.platinumNumbers(PP.state.library).get(Number(id)) || null, render, bindCards: bind, statusLabel, diffText, hltbLine, setHTML, hubOf, navCounts });
})(window.PP);
