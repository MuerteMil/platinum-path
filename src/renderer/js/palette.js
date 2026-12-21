(function (PP) {
  'use strict';
  // 2.0: command palette (Ctrl+K). Type to jump to any view, run an action, open a game's sheet
  // Keyboard first: ↑/↓ to choose, Enter to run, Esc to close.
  const { t, $, escapeHtml, fmtNum } = PP;
  const L = PP.logic;

  let items = [];
  let active = 0;

  const norm = L.norm;

  /** Score of a label for a query (higher is better; -1 = no match). */
  function score(label, query) {
    if (!query) return 0;
    const l = norm(label), q = norm(query);
    if (l === q) return 100;
    if (l.startsWith(q)) return 80;
    if (l.split(/[\s·:—-]+/).some(w => w.startsWith(q))) return 60;
    if (l.includes(q)) return 40;
    // all words of the query somewhere in the label
    const words = q.split(/\s+/).filter(Boolean);
    if (words.length > 1 && words.every(w => l.includes(w))) return 30;
    return -1;
  }

  function mark(label, query) {
    const safe = escapeHtml(label);
    const q = norm(query).trim();
    if (!q) return safe;
    const i = norm(label).indexOf(q);
    if (i < 0) return safe;
    return `${escapeHtml(label.slice(0, i))}<mark>${escapeHtml(label.slice(i, i + q.length))}</mark>${escapeHtml(label.slice(i + q.length))}`;
  }

  function commands() {
    const go = (mode) => () => PP.goMode(mode);
    const view = (v, mode) => () => { if (mode) { PP.state.mode = mode; PP.state.collection = null; } PP.setView(v); };
    const nav = [
      ['flag', t('nav.plan'), view('plan')],
      ['library', t('tab.all'), go('all')],
      ['todo', t('tab.todo'), go('todo')],
      ['almost', t('tab.almost'), go('almost')],
      ['gem', `${t('nav.platinum')} · ${t('hub.list')}`, view('library', 'done')],
      ['trophy', `${t('nav.platinum')} · ${t('hub.showcase')}`, view('showcase')],
      ['tiers', `${t('nav.platinum')} · ${t('tier.title')}`, view('tierlist')],
      ['play', t('status.in_progress'), go('in_progress')],
      ['target', t('status.possible_100'), go('possible_100')],
      ['pause', t('status.paused'), go('paused')],
      ['stats', `${t('stats.title')} · ${t('hub.overview')}`, view('stats')],
      ['recap', `${t('stats.title')} · ${t('recap.title')}`, view('recap')]
    ].map(([icon, label, run]) => ({ group: 'nav', icon, label, run }));
    for (const c of L.allCollections(PP.state.library)) {
      nav.push({ group: 'nav', icon: 'folder', label: `${t('nav.collections')} · ${c}`, run: () => { PP.state.collection = c; PP.savePrefs(); PP.setView('library'); } });
    }
    const act = [
      ['sync', t('sync.button'), () => $('syncBtn').click(), 'F5'],
      ['plus', t('add.button'), () => PP.openAddGames(), 'Ctrl N'],
      ['settings', t('settings.title'), () => PP.openSettings(), 'Ctrl ,'],
      ['palette', `${t('settings.title')} · ${t('settings.sec.look')}`, () => PP.openSettings('look')],
      ['database', `${t('settings.title')} · ${t('settings.sec.data')}`, () => PP.openSettings('data')],
      ['grid', t('view.grid'), () => { PP.state.viewMode = 'grid'; PP.savePrefs(); PP.setView('library'); }],
      ['list', t('view.list'), () => { PP.state.viewMode = 'list'; PP.savePrefs(); PP.setView('library'); }],
      ['download', t('backup.export'), () => $('exportBtn').click()],
      ['tag', t('tags.manage'), () => $('manageTagsBtn').click()],
      ['keyboard', t('keys.title'), () => PP.openShortcuts(), '?'],
      ['folderOpen', t('more.dataFolder'), () => window.api.openDataFolder()]
    ].map(([icon, label, run, kbd]) => ({ group: 'act', icon, label, run, kbd }));
    return [...nav, ...act];
  }

  function gameItems() {
    return PP.state.library.map(g => {
      const has = Number(g.achTotal) > 0;
      const sub = has ? `${Number(g.achUnlocked) || 0}/${Number(g.achTotal)} · ${fmtNum(L.pct(g.achUnlocked, g.achTotal), 0)}%` : '';
      return { group: 'game', game: g, label: g.name || `App ${g.appid}`, sub, run: () => PP.openEditor(Number(g.appid)) };
    });
  }

  function build(query) {
    const qy = query.trim();
    const out = [];
    const cmd = commands().map(c => ({ ...c, s: score(c.label, qy) })).filter(c => c.s >= 0);
    let games;
    if (qy) {
      games = gameItems().map(g => ({ ...g, s: score(g.label, qy) })).filter(g => g.s >= 0)
        .sort((a, b) => b.s - a.s || a.label.localeCompare(b.label)).slice(0, 8);
    } else {
      // Nothing typed: the games played most recently.
      games = gameItems().filter(g => Number(g.game.lastPlayedSec) > 0)
        .sort((a, b) => Number(b.game.lastPlayedSec) - Number(a.game.lastPlayedSec)).slice(0, 5);
    }
    if (qy) cmd.sort((a, b) => b.s - a.s);
    const navs = cmd.filter(c => c.group === 'nav');
    const acts = cmd.filter(c => c.group === 'act');
    if (games.length) out.push({ head: qy ? t('palette.games') : t('palette.recent') }, ...games);
    if (navs.length) out.push({ head: t('palette.nav') }, ...(qy ? navs : navs.slice(0, 12)));
    if (acts.length) out.push({ head: t('palette.actions') }, ...acts);
    return out;
  }

  function draw(query) {
    items = build(query);
    const runnable = items.filter(x => !x.head);
    active = Math.min(active, Math.max(0, runnable.length - 1));
    let n = -1;
    $('paletteList').innerHTML = runnable.length ? items.map(x => {
      if (x.head) return `<div class="palGroup" role="presentation">${escapeHtml(x.head)}</div>`;
      n++;
      const left = x.game ? PP.coverImg(x.game) : PP.icon(x.icon || 'arrowRight');
      const right = x.kbd ? `<kbd class="palSub">${escapeHtml(x.kbd)}</kbd>` : (x.sub ? `<span class="palSub">${escapeHtml(x.sub)}</span>` : '');
      return `<button type="button" class="palItem" role="option" id="pal-${n}" data-pal="${n}" aria-selected="${n === active}" tabindex="-1">${left}<span>${mark(x.label, query)}</span>${right}</button>`;
    }).join('') : `<div class="palEmpty">${escapeHtml(t('palette.none'))}</div>`;
    $('paletteInput').setAttribute('aria-activedescendant', runnable.length ? `pal-${active}` : '');
  }

  function setActive(i) {
    const runnable = items.filter(x => !x.head);
    if (!runnable.length) return;
    active = (i + runnable.length) % runnable.length;
    $('paletteList').querySelectorAll('.palItem').forEach(b => b.setAttribute('aria-selected', Number(b.dataset.pal) === active ? 'true' : 'false'));
    $('paletteInput').setAttribute('aria-activedescendant', `pal-${active}`);
    const el = $(`pal-${active}`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  function runActive(i = active) {
    const runnable = items.filter(x => !x.head);
    const it = runnable[i];
    if (!it) return;
    $('paletteModal').close();
    // Let the palette close before opening another dialog.
    setTimeout(() => it.run(), 0);
  }

  function open() {
    const dlg = $('paletteModal');
    if (dlg.open) { $('paletteInput').select(); return; }
    $('paletteInput').value = '';
    active = 0;
    draw('');
    dlg.showModal();
    $('paletteInput').focus();
  }

  function bind() {
    $('paletteInput').addEventListener('input', () => { active = 0; draw($('paletteInput').value); });
    $('paletteInput').addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
      else if (e.key === 'PageDown') { e.preventDefault(); setActive(active + 5); }
      else if (e.key === 'PageUp') { e.preventDefault(); setActive(active - 5); }
      else if (e.key === 'Enter') { e.preventDefault(); runActive(); }
    });
    $('paletteList').addEventListener('click', (e) => { const b = e.target.closest('[data-pal]'); if (b) runActive(Number(b.dataset.pal)); });
    $('paletteList').addEventListener('pointermove', (e) => { const b = e.target.closest('[data-pal]'); if (b && Number(b.dataset.pal) !== active) setActive(Number(b.dataset.pal)); });
    // Click outside the box closes it.
    $('paletteModal').addEventListener('click', (e) => { if (e.target === $('paletteModal')) $('paletteModal').close(); });
  }

  Object.assign(PP, { openPalette: open, bindPalette: bind, _paletteScore: score });
})(window.PP);
