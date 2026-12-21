(function (PP) {
  'use strict';
  // Tier list of the year's 100% games: drag each cover to a row (S … F). One list per year,
  // saved in the library (and in backups). Click a cover for a menu, hover it for its numbers.
  const { t, $, escapeHtml, fmtNum, fmtDate } = PP;
  const L = PP.logic;
  const TIERS = ['S', 'A', 'B', 'C', 'D', 'F'];
  const COLORS = { S: '#ff7f7f', A: '#ffbf7f', B: '#ffdf7f', C: '#ffff7f', D: '#bfff7f', F: '#7fbfff' };

  let year = null;           // year on screen
  let lists = {};            // year -> { S: [appid…], … }
  let games = new Map();     // appid -> completed game of `year` (showcase data)
  let byYear = new Map();    // year -> count of completed games
  let seq = 0;
  let saving = Promise.resolve(); // saves run one after another; loads wait for them
  let allGames = [];
  let dragId = null;
  let menu = null, menuId = null, menuFrom = null;
  let exportFormat = 'tall'; // 2.0: tall (as before), wide 16:9 or square
  try { const f = localStorage.getItem('pp.tierFormat'); if (['tall', 'wide', 'square'].includes(f)) exportFormat = f; } catch {}

  const yearOf = (g) => (g.completedAtSec ? new Date(g.completedAtSec * 1000).getFullYear() : null);
  const empty = () => Object.fromEntries(TIERS.map(k => [k, []]));
  /** The year's tiers, only with games that are still 100% in that year. */
  function board() {
    const src = lists[year] || empty();
    const out = {};
    for (const k of TIERS) out[k] = (src[k] || []).map(Number).filter(id => games.has(id));
    return out;
  }
  function tierOf(id) { const b = board(); return TIERS.find(k => b[k].includes(id)) || ''; }
  function pool() {
    const b = board();
    const placed = new Set(TIERS.flatMap(k => b[k]));
    return [...games.values()].filter(g => !placed.has(Number(g.appid)))
      .sort((a, b2) => (a.completedAtSec || 0) - (b2.completedAtSec || 0)).map(g => Number(g.appid));
  }

  // ---------- render ----------
  function tile(id) {
    const g = games.get(id);
    return `<div class="tierTile" draggable="true" tabindex="0" role="listitem" data-appid="${id}" aria-label="${escapeHtml(g.name)}">${PP.coverImg(g)}</div>`;
  }
  function rowHTML(k, ids) {
    return `<div class="tierRow" data-tier="${k}">
      <div class="tierLabel" style="--tc:${COLORS[k]}">${k}</div>
      <div class="tierItems" data-drop="${k}" role="list" aria-label="${escapeHtml(t('tier.rowLabel', { t: k }))}">${ids.map(tile).join('')}</div>
    </div>`;
  }

  /** Loads games and saved lists from the app, then draws. */
  async function render() {
    const my = ++seq;
    await saving;
    const [sc, tl] = await Promise.all([window.api.showcase(), window.api.tierLists()]);
    if (my !== seq || PP.state.view !== 'tierlist') return;
    allGames = (sc && sc.games) || [];
    lists = (tl && tl.lists) || {};
    draw();
  }

  /** Draws from what is in memory (after a move, without asking the app again). */
  function draw() {
    const box = $('tierView');
    const all = allGames;
    byYear = new Map();
    for (const g of all) { const y = yearOf(g); if (y) byYear.set(y, (byYear.get(y) || 0) + 1); }
    const years = [...byYear.keys()].sort((a, b) => b - a);
    const now = new Date().getFullYear();
    if (!years.includes(year)) year = years.includes(now) ? now : (years[0] || now);
    games = new Map(all.filter(g => yearOf(g) === year).map(g => [Number(g.appid), g]));
    if (!years.length) {
      box.innerHTML = `<div class="empty"><p>${escapeHtml(t('tier.noneAtAll'))}</p></div>`;
      return;
    }
    const b = board();
    const rest = pool();
    const placed = games.size - rest.length;
    box.innerHTML = `
      <div class="showcaseHead">
        <div>
          <div class="showcaseSummary">${escapeHtml(t('tier.summary', { y: year }))}</div>
          <div class="muted" id="tierCount">${escapeHtml(t('tier.count', { p: fmtNum(placed), n: fmtNum(games.size) }))}</div>
        </div>
        <div class="row">
          <select id="tierYear" aria-label="${escapeHtml(t('tier.year'))}">
            ${years.map(y => `<option value="${y}" ${y === year ? 'selected' : ''}>${y} · ${escapeHtml(t('tier.yearGames', { n: byYear.get(y) }))}</option>`).join('')}
          </select>
          <button class="btn" type="button" id="tierReset" ${placed ? '' : 'disabled'}>${escapeHtml(t('tier.reset'))}</button>
          <select id="tierFormat" class="exportFmt" aria-label="${escapeHtml(t('tier.format'))}" title="${escapeHtml(t('tier.format'))}">
            ${['tall', 'wide', 'square'].map(f => `<option value="${f}" ${f === exportFormat ? 'selected' : ''}>${escapeHtml(t(`tier.fmt.${f}`))}</option>`).join('')}
          </select>
          <button class="btn primary" type="button" id="tierExport" ${placed ? '' : 'disabled'}>${PP.icon('camera')}<span>${escapeHtml(t('showcase.export'))}</span></button>
        </div>
      </div>
      ${games.size ? `
        <div class="tierBoard">${TIERS.map(k => rowHTML(k, b[k])).join('')}</div>
        <div class="tierPoolHead"><b>${escapeHtml(t('tier.pool'))}</b> <span class="muted">${fmtNum(rest.length)}</span></div>
        <div class="tierItems tierPool" data-drop="" role="list" aria-label="${escapeHtml(t('tier.pool'))}">${rest.map(tile).join('') || `<div class="tierPoolDone muted">${escapeHtml(t('tier.allPlaced'))}</div>`}</div>
        <p class="muted tierHelp">${escapeHtml(t('tier.help'))}</p>`
        : `<div class="empty"><p>${escapeHtml(t('tier.noneThisYear', { y: year }))}</p></div>`}`;
  }

  // ---------- changes ----------
  async function move(id, tier, beforeId = null) {
    const all = { ...empty(), ...(lists[year] || {}) };
    for (const k of TIERS) all[k] = (all[k] || []).map(Number).filter(x => x !== id);
    if (tier) {
      const list = all[tier];
      const at = beforeId != null ? list.indexOf(Number(beforeId)) : -1;
      if (at >= 0) list.splice(at, 0, id); else list.push(id);
    }
    lists[year] = all;
    const focusAfter = document.activeElement && document.activeElement.dataset && Number(document.activeElement.dataset.appid) === id;
    seq++; // a load already on its way must not draw over this change
    draw();
    if (focusAfter) { const el = $('tierView').querySelector(`.tierTile[data-appid="${id}"]`); if (el) el.focus(); }
    save(year, all);
  }

  function save(y, tiers) {
    const snapshot = JSON.parse(JSON.stringify(tiers));
    saving = saving.then(() => window.api.setTierList(y, snapshot)).then((res) => {
      if (!res || !res.ok) PP.toast(t('sync.err.unexpected'), 'error');
    }, () => PP.toast(t('sync.err.unexpected'), 'error'));
    return saving;
  }

  async function reset() {
    if (!(await PP.confirmDialog(t('tier.resetConfirm', { y: year }), t('tier.reset')))) return;
    lists[year] = empty();
    seq++;
    draw();
    save(year, lists[year]);
  }

  async function exportImage() {
    const btn = $('tierExport');
    btn.disabled = true;
    PP.toast(t('showcase.exporting'), 'info', 2500);
    const res = await window.api.exportTierList(year, {
      locale: PP.locale(), title: t('tier.title'),
      summary: t('tier.exportSummary', { n: fmtNum(games.size), y: year })
    }, exportFormat);
    btn.disabled = false;
    if (res && res.ok) PP.toast(t('showcase.exported', { path: res.filePath }), 'ok', 6000);
    else if (res && !res.canceled) PP.toast(t('sync.err.unexpected'), 'error');
  }

  // ---------- drag and drop ----------
  function clearMarks() {
    $('tierView').querySelectorAll('.dropBefore, .dropInto').forEach(el => el.classList.remove('dropBefore', 'dropInto'));
  }
  /** The tile the dragged cover would land in front of (null = at the end). */
  function tileBefore(zone, x, y) {
    for (const el of zone.querySelectorAll('.tierTile')) {
      if (Number(el.dataset.appid) === dragId) continue;
      const r = el.getBoundingClientRect();
      if (y < r.top) return el;
      if (y <= r.bottom && x < r.left + r.width / 2) return el;
    }
    return null;
  }
  function onDragStart(e) {
    const el = e.target.closest('.tierTile');
    if (!el) return;
    dragId = Number(el.dataset.appid);
    hideTip();
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(dragId));
    requestAnimationFrame(() => el.classList.add('dragging'));
  }
  function onDragOver(e) {
    const zone = e.target.closest('[data-drop]');
    if (dragId == null || !zone) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearMarks();
    const before = tileBefore(zone, e.clientX, e.clientY);
    if (before) before.classList.add('dropBefore'); else zone.classList.add('dropInto');
  }
  function onDrop(e) {
    const zone = e.target.closest('[data-drop]');
    if (dragId == null || !zone) return;
    e.preventDefault();
    const before = tileBefore(zone, e.clientX, e.clientY);
    const id = dragId;
    dragId = null;
    clearMarks();
    move(id, zone.dataset.drop, before ? Number(before.dataset.appid) : null);
  }
  function onDragEnd() {
    dragId = null;
    clearMarks();
    $('tierView').querySelectorAll('.dragging').forEach(el => el.classList.remove('dragging'));
  }

  // ---------- keyboard ----------
  function onKey(e) {
    const el = e.target.closest('.tierTile');
    if (!el || e.ctrlKey || e.metaKey || e.altKey) return;
    const id = Number(el.dataset.appid);
    const key = e.key.toUpperCase();
    if (TIERS.includes(key) && !e.shiftKey) { e.preventDefault(); move(id, key); return; }
    if (e.key === 'Delete' || e.key === 'Backspace' || e.key === '0') { e.preventDefault(); move(id, ''); return; }
    if (e.key === 'Enter') { e.preventDefault(); PP.openEditor(id); return; }
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); const r = el.getBoundingClientRect(); openMenu(id, r.left + 20, r.bottom - 10, el); return; }
    const sibs = [...el.parentElement.querySelectorAll('.tierTile')];
    const i = sibs.indexOf(el);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const next = sibs[i + (e.key === 'ArrowLeft' ? -1 : 1)];
      if (!next) return;
      if (e.shiftKey && el.parentElement.dataset.drop) {
        // Shift+arrows reorder inside a row.
        const tier = el.parentElement.dataset.drop;
        const ids = sibs.map(s => Number(s.dataset.appid));
        const target = e.key === 'ArrowLeft' ? ids[i - 1] : (ids[i + 2] ?? null);
        move(id, tier, target);
      } else next.focus();
    }
  }

  // ---------- menu ----------
  function ensureMenu() {
    if (menu) return menu;
    menu = document.createElement('div');
    menu.id = 'tierMenu';
    menu.className = 'menu ctxMenu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    document.body.appendChild(menu);
    menu.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn || menuId == null) return;
      const id = menuId;
      closeMenu(false);
      if ('open' in btn.dataset) PP.openEditor(id);
      else move(id, btn.dataset.tier);
    });
    menu.addEventListener('keydown', (e) => {
      const items = [...menu.querySelectorAll('button')];
      const i = items.indexOf(document.activeElement);
      const key = e.key.toUpperCase();
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (TIERS.includes(key)) { e.preventDefault(); const id = menuId; closeMenu(false); move(id, key); }
    });
    return menu;
  }
  function openMenu(id, x, y, from) {
    const g = games.get(id);
    if (!g) return;
    ensureMenu();
    hideTip();
    menuId = id; menuFrom = from || null;
    const cur = tierOf(id);
    menu.innerHTML = `<div class="ctxTitle">${escapeHtml(g.name)}</div>
      <div class="tierMenuRow">${TIERS.map(k => `<button type="button" role="menuitemradio" aria-checked="${k === cur}" data-tier="${k}" class="tierPick ${k === cur ? 'on' : ''}" style="--tc:${COLORS[k]}">${k}</button>`).join('')}</div>
      <button type="button" role="menuitemradio" aria-checked="${!cur}" data-tier="" class="${cur ? '' : 'on'}"><span class="ctxIcon">${PP.icon('down')}</span><span>${escapeHtml(t('tier.pool'))}</span><span class="ctxCheck">${cur ? PP.icon('check') : ''}</span></button>
      <div class="ctxSep"></div>
      <button type="button" role="menuitem" data-open><span class="ctxIcon">${PP.icon('external')}</span><span>${escapeHtml(t('statusMenu.open'))}</span><span class="ctxCheck"></span></button>`;
    menu.hidden = false;
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - r.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - r.height - 8))}px`;
    (menu.querySelector('button.on') || menu.querySelector('button')).focus();
  }
  function closeMenu(restoreFocus) {
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    menuId = null;
    if (restoreFocus && menuFrom && document.contains(menuFrom)) menuFrom.focus();
    menuFrom = null;
  }

  // ---------- hover card ----------
  let tip = null, tipTimer = null;
  function showTip(el) {
    const id = Number(el.dataset.appid);
    const g = games.get(id);
    if (!g || dragId != null || (menu && !menu.hidden)) return;
    if (!tip) { tip = document.createElement('div'); tip.id = 'tierTip'; tip.className = 'tierTip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
    const lib = PP.gameById(id);
    const d = lib ? L.effectiveDifficulty(lib) : { value: null };
    const diff = d.value == null ? '—' : `${d.estimated ? '~' : ''}${d.value}/10`;
    const tier = tierOf(id);
    tip.innerHTML = `<div class="ttName">${escapeHtml(g.name)}${tier ? ` <span class="ttTier" style="--tc:${COLORS[tier]}">${tier}</span>` : ''}</div>
      <div class="ttDate">${PP.icon('gem')} ${escapeHtml(fmtDate(g.completedAtSec * 1000, false))}${g.days ? ` · ${escapeHtml(t('showcase.took', { d: fmtNum(g.days) }))}` : ''}</div>
      <div class="ttNums">
        <div><b>${fmtNum(g.hours, 1)}</b><span>${escapeHtml(t('showcase.hours'))}</span></div>
        <div><b>${escapeHtml(diff)}</b><span>${escapeHtml(t('card.difficulty'))}</span></div>
        <div><b>${fmtNum(g.achTotal)}</b><span>${escapeHtml(t('showcase.achievements'))}</span></div>
      </div>
      ${g.rarest ? `<div class="ttRare">${escapeHtml(t('showcase.rarest'))}: <b>${escapeHtml(g.rarest.name)}</b> · ${fmtNum(g.rarest.pct, 1)}%</div>` : ''}`;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    let left = r.left + r.width / 2 - tr.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - tr.width - 8));
    let top = r.bottom + 8;
    if (top + tr.height > window.innerHeight - 8) top = r.top - tr.height - 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(8, top)}px`;
  }
  function hideTip() { clearTimeout(tipTimer); if (tip) tip.hidden = true; }

  function bind() {
    const v = $('tierView');
    v.addEventListener('dragstart', onDragStart);
    v.addEventListener('dragover', onDragOver);
    v.addEventListener('dragleave', (e) => { if (!v.contains(e.relatedTarget)) clearMarks(); });
    v.addEventListener('drop', onDrop);
    v.addEventListener('dragend', onDragEnd);
    v.addEventListener('keydown', onKey);
    v.addEventListener('click', (e) => {
      const el = e.target.closest('.tierTile');
      if (el) {
        let { clientX: x, clientY: y } = e;
        if (!x && !y) { const r = el.getBoundingClientRect(); x = r.left + 20; y = r.bottom - 10; } // not from the mouse
        openMenu(Number(el.dataset.appid), x, y, el);
        return;
      }
      if (e.target.closest('#tierReset')) reset();
      else if (e.target.closest('#tierExport')) exportImage();
    });
    v.addEventListener('dblclick', (e) => { const el = e.target.closest('.tierTile'); if (el) { closeMenu(false); PP.openEditor(Number(el.dataset.appid)); } });
    v.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('.tierTile');
      if (!el) return;
      e.preventDefault();
      openMenu(Number(el.dataset.appid), e.clientX, e.clientY, el);
    });
    v.addEventListener('change', (e) => {
      if (e.target.id === 'tierYear') { year = Number(e.target.value); seq++; draw(); }
      if (e.target.id === 'tierFormat') { exportFormat = e.target.value; try { localStorage.setItem('pp.tierFormat', exportFormat); } catch {} }
    });
    v.addEventListener('pointerover', (e) => {
      const el = e.target.closest('.tierTile');
      if (!el || (e.relatedTarget && el.contains(e.relatedTarget))) return;
      clearTimeout(tipTimer);
      tipTimer = setTimeout(() => showTip(el), 260);
    });
    v.addEventListener('pointerout', (e) => {
      const el = e.target.closest('.tierTile');
      if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) hideTip();
    });
    v.addEventListener('focusin', (e) => { const el = e.target.closest('.tierTile'); if (el && el.matches(':focus-visible')) showTip(el); });
    v.addEventListener('focusout', hideTip);
    document.addEventListener('mousedown', (e) => { if (menu && !menu.hidden && !menu.contains(e.target)) closeMenu(false); }, true);
    window.addEventListener('blur', () => { closeMenu(false); hideTip(); });
    document.addEventListener('scroll', () => { closeMenu(false); hideTip(); }, true);
  }

  Object.assign(PP, { renderTierList: render, bindTierList: bind, tierList: { move, get year() { return year; } } });
})(window.PP);
