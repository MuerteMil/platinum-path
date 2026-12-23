'use strict';
// Drives the real UI against the simulated Steam API and saves screenshots.
const fs = require('fs');
const path = require('path');

const OUT = process.env.PP_SHOTS || '/tmp/pp-shots';
const SCENARIO = process.env.PP_SCENARIO || 'fresh';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const log = (...a) => fs.appendFileSync(path.join(OUT, 'log.txt'), a.join(' ') + '\n');

async function run({ win, app, calls }) {
  fs.mkdirSync(OUT, { recursive: true });
  const wc = win.webContents;
  wc.on('console-message', (e) => {
    const lvl = e.level, msg = e.message;
    if (lvl === 'error' || lvl === 'warning' || /error/i.test(String(msg))) log('CONSOLE', lvl, msg);
  });
  wc.on('render-process-gone', (_e, d) => log('RENDERER GONE', JSON.stringify(d)));
  await new Promise(r => wc.once('did-finish-load', r));
  win.setSize(1440, 920);
  await sleep(1200);
  const js = (code) => wc.executeJavaScript(`(async()=>{${code}})()`).catch(err => { log('JS ERROR', err.message, code.slice(0, 90)); });
  const shot = async (name) => {
    await sleep(600);
    const img = await wc.capturePage();
    fs.writeFileSync(path.join(OUT, `${SCENARIO}-${name}.png`), img.toPNG());
    log('shot', name);
  };
  const waitFor = async (code, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await js(code)) return true; await sleep(250); }
    log('TIMEOUT', code); return false;
  };
  const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);

  try {
    if (SCENARIO === 'fresh') {
      // First-run setup assistant
      await waitFor(`return document.getElementById('wizardModal').open`);
      await shot('00a-wizard-key');
      await js(`document.getElementById('wizardKey').value='short'; document.getElementById('wizardNext').click();`);
      await sleep(400);
      log('wizard bad key', await js(`return document.getElementById('wizardError').textContent`));
      await js(`document.getElementById('wizardKey').value='${'A'.repeat(32)}'; document.getElementById('wizardNext').click();`);
      await waitFor(`return !document.querySelector('[data-wstep="profile"]').hidden`);
      await js(`document.getElementById('wizardProfile').value='muertemil'; document.getElementById('wizardNext').click();`);
      await waitFor(`return document.querySelector('#wizardCheck .wResult')`, 15000);
      await shot('00b-wizard-check');
      log('wizard check', await js(`return document.getElementById('wizardCheck').textContent.replace(/\\s+/g,' ').trim()`));
      await click('#wizardNext');
      await waitFor(`return document.getElementById('addModal').open`);
      await waitFor(`return document.querySelectorAll('#ownedList .ownedCard').length > 0`);
      await js(`const a=document.getElementById('selectAllOwned'); a.checked=true; a.dispatchEvent(new Event('change'));`);
      await click('#addCheckedBtn');
      await waitFor(`return PP.state.library.filter(g=>g.achTotal>0).length >= 7 && !PP.state.syncing`, 40000);
      await sleep(6000); // enrichment (covers/genres) + now playing poll
      await waitFor(`return !!PP.state.nowPlaying`, 10000);
      await shot('01-library');
      log('covers', await js(`return [...document.querySelectorAll('.card')].map(c=>c.querySelector('.title').textContent+':'+(c.querySelector('.cover').classList.contains('noCover')?'placeholder':(c.querySelector('img').naturalWidth>0?'ok':'loading'))).join(' | ')`));

      // Sheet for Hades
      await click('.card[data-appid="1145360"]');
      await waitFor(`return document.querySelectorAll('#achievementsList .achRow').length > 5`);
      await sleep(3500); // HLTB lookup (rate limited)
      await shot('02-sheet');
      log('hltb hades', await js(`return JSON.stringify(PP.gameById(1145360).hltb)`));
      // tags
      await js(`const r=document.querySelector('#achievementsList .achRow.locked'); r.querySelector('[data-ach-act="tags"]').click();`);
      await sleep(200);
      await js(`document.querySelector('#achievementsList .achRow.locked .achTagPicker [data-tag="online"]').click()`);
      await sleep(400);
      await js(`document.querySelector('#achievementsList .achRow.locked .achTagPicker [data-tag="missable"]').click()`);
      await sleep(400);
      await shot('03-sheet-tags');
      // My data: collections
      await click('[data-sheettab="data"]');
      await js(`const i=document.getElementById('collectionInput'); i.value='Steam Deck'; i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); i.value='Favoritos'; i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));`);
      await shot('04-sheet-mydata');
      // 2.0: "My data" saves itself; closing the sheet flushes it.
      await js(`document.querySelector('#editModal [value="cancel"]').click()`);
      await sleep(800);
      await js(`await window.api.updateGame({appid:504230, collections:['Steam Deck']}); await PP.refreshLibrary(); PP.render();`);
      log('missableLeft hades', await js(`return PP.gameById(1145360).missableLeft`));

      await click('#collectionNav [data-collection="Steam Deck"]');
      await shot('05-collection');

      await click('[data-mode="all"]');
      await click('[data-viewmode="list"]');
      await shot('06-list');
      await click('#listView th[data-sort="pct"]');
      await sleep(300);
      log('list order pct', await js(`return [...document.querySelectorAll('#listView tbody tr .lName b')].map(e=>e.textContent).join('|')`));
      await click('[data-viewmode="grid"]');

      await js(`document.querySelector('[data-hub="platinum"]').click(); document.querySelector('[data-hubtab="showcase"]').click();`);
      await waitFor(`return document.querySelectorAll('.trophy').length > 0`);
      await shot('07-showcase');
      const showcase = require('../src/main/showcase');
      const png = await showcase.renderImage({ texts: { locale: 'es-ES', title: 'Vitrina de platinos', summary: 'Tus juegos al 100%', hours: 'horas', days: 'días', achievements: 'logros', rarest: 'Más raro' }, accent: '#C832A0' });
      fs.writeFileSync(path.join(OUT, `${SCENARIO}-08-showcase-export.png`), png);
      log('export bytes', png.length);

      await click('[data-view="stats"]');
      await waitFor(`return document.querySelector('#statsBody .kpis')`);
      await shot('09-stats');

      await click('[data-view="recap"]');
      await waitFor(`return document.querySelector('#recapView .showcaseHead')`);
      await shot('09b-recap-month');
      await js(`document.querySelector('[data-recap-scope="year"]').click()`);
      await sleep(600);
      await shot('09c-recap-year');
      const recapMod = require('../src/main/recap');
      const rdata = await js(`const res = await window.api.stats(); return PP.logic.buildRecap(res.unlocks, PP.state.library, { year: new Date().getFullYear(), month: null })`);
      const rpng = await recapMod.renderImage({ recap: rdata, texts: { locale: 'es-ES', heading: 'Mi año en logros', period: String(new Date().getFullYear()), tagline: 'Seguimiento de logros de Steam', unlocked: 'logros desbloqueados', completed: 'juegos al 100%', games: 'juegos con progreso', activeDays: 'días con logros', streak: 'mejor racha (días)', delta: '{d}% vs año anterior', chartYear: 'Logros por mes', monthsShort: 'ene,feb,mar,abr,may,jun,jul,ago,sep,oct,nov,dic', completedTitle: 'Juegos que completaste', andMore: 'y {n} más', topTitle: 'Donde más avanzaste', topCount: '{n} logros', rarestTitle: 'Tus logros más raros' }, accent: '#C832A0', steamName: 'MuerteMil' });
      fs.writeFileSync(path.join(OUT, `${SCENARIO}-09d-recap-export.png`), rpng);
      log('recap export bytes', rpng.length);

      // 2.0: "My data" saves itself, also when the sheet is closed right after a change
      await click('[data-mode="all"]');
      await click('.card[data-appid="1145360"]');
      await waitFor(`return document.getElementById('editModal').open`);
      await click('[data-sheettab="data"]');
      await js(`document.getElementById('editRating').value='77'`);
      await js(`document.querySelector('#editModal [value="cancel"]').click()`);
      await sleep(900);
      log('saved on close', await js(`return !document.getElementById('editModal').open && PP.gameById(1145360).rating === 77`));

      await click('[data-mode="all"]');
      await js(`PP.celebrate([{appid:504230,name:'Celeste'}])`);
      await sleep(900);
      await shot('10-celebrate');
      await js(`document.querySelector('[data-celebrate-close]').click()`);

      await click('#addGamesBtn');
      await sleep(500);
      await js(`const h=document.getElementById('ownedOnlyStats'); h.checked=false; h.dispatchEvent(new Event('change'));`);
      await sleep(300);
      await js(`document.querySelector('[data-ignore="1"]').click()`);
      await sleep(400);
      log('ignored after click', await js(`return JSON.stringify((await window.api.ignoredGames()).appids)`));
      await js(`const h=document.getElementById('ownedShowIgnored'); h.checked=true; h.dispatchEvent(new Event('change'));`);
      await shot('11-add-ignored');
      await js(`document.getElementById('addModal').close()`);

      await js(`await window.api.hltbAll()`);
      await sleep(12000);
      await js(`await PP.refreshLibrary(); PP.render();`);
      log('hltb all', await js(`return PP.state.library.map(g=>g.name+':'+(g.hltb&&g.hltb.comp100)).join(' | ')`));

      win.setSize(1000, 760);
      await sleep(600);
      await shot('12-narrow');
      win.setSize(1440, 920);
      await click('#settingsBtn');
      await sleep(500);
      await shot('13-settings');
    }
    if (SCENARIO === 'migrate') {
      await waitFor(`return PP.state.library.length > 0`);
      await sleep(5000);
      await waitFor(`return !PP.state.syncing`, 30000);
      await sleep(4000);
      await shot('01-migrated');
      log('migrated', await js(`return JSON.stringify(PP.state.library.map(g=>[g.name,g.notes,g.manualHours,g.genrePrimary,g.status,g.achUnlocked,g.achTotal]))`));
      await click('.card[data-appid="504230"]');
      await waitFor(`return document.querySelectorAll('#achievementsList .achRow').length > 0`);
      await shot('02-migrated-sheet');
    }
    if (SCENARIO === 'status') {
      // Needs a library: run the "fresh" scenario first with the same PP_USER_DATA.
      await waitFor(`return PP.state.library.length > 0`);
      await sleep(1200);
      const rightClick = (sel) => js(`const el = document.querySelector('${sel}'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 60, clientY: r.top + 80 })); return true;`);
      await rightClick('.card[data-appid="367520"]');
      await waitFor(`return !document.getElementById('statusMenu').hidden`);
      log('menu', await js(`return [...document.querySelectorAll('#statusMenu button')].map(b => b.textContent.replace(/\s+/g, ' ').trim()).join(' | ')`));
      log('focus', await js(`return document.activeElement && document.activeElement.textContent.replace(/\s+/g, ' ').trim()`));
      await shot('01-menu');
      await js(`document.querySelector('#statusMenu [data-status="paused"]').click()`);
      await waitFor(`return PP.gameById(367520).status === 'paused'`);
      await sleep(400);
      log('after', await js(`return PP.gameById(367520).status + ' | badge: ' + ((document.querySelector('.card[data-appid="367520"] .badge.status-paused') || {}).textContent || 'none') + ' | menu hidden ' + document.getElementById('statusMenu').hidden`));
      await shot('02-paused');
      // Sidebar "On hold" view shows it.
      log('paused view', await js(`return PP.state.library.filter(g => g.status === 'paused').map(g => g.name).join(', ')`));
      // Escape closes; the editor sees the same status.
      await rightClick('.card[data-appid="367520"]');
      await waitFor(`return !document.getElementById('statusMenu').hidden`);
      await js(`document.querySelector('#statusMenu button').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
      log('escape closes', await js(`return document.getElementById('statusMenu').hidden`));
      await rightClick('.card[data-appid="367520"]');
      await waitFor(`return !document.getElementById('statusMenu').hidden`);
      await js(`document.querySelector('#statusMenu [data-open]').click()`);
      await waitFor(`return document.getElementById('editModal').open`);
      log('editor status', await js(`return document.getElementById('editStatus').value`));
      await js(`document.querySelector('#editModal [value="cancel"]').click()`);
      await sleep(400);
      // List view row.
      await js(`document.querySelector('[data-viewmode="list"]').click()`);
      await waitFor(`return document.querySelector('#listView tr[data-appid]')`);
      const rowSel = '#listView tr[data-appid="588650"]';
      await rightClick(rowSel);
      await waitFor(`return !document.getElementById('statusMenu').hidden`);
      await js(`document.querySelector('#statusMenu [data-status="in_progress"]').click()`);
      await waitFor(`return PP.gameById(588650).status === 'in_progress'`);
      await sleep(300);
      log('list row', await js(`return (document.querySelector('${rowSel} .badge.status-in_progress') || {}).textContent || 'none'`));
      await shot('03-list');
      await js(`document.querySelector('[data-viewmode="grid"]').click()`);
    }
    if (SCENARIO === 'tier') {
      // Needs a library: run "fresh" first with the same PP_USER_DATA (PP_MOCK_MANY=1 for a full year).
      await waitFor(`return PP.state.library.length > 0`);
      await sleep(1500);
      await js(`document.querySelector('[data-hub="platinum"]').click(); document.querySelector('[data-hubtab="tierlist"]').click();`);
      await waitFor(`return document.querySelector('#tierView .tierTile')`);
      await sleep(800);
      const state = () => js(`const v = document.getElementById('tierView'); return [...v.querySelectorAll('[data-drop]')].map(z => (z.dataset.drop || 'pool') + ':' + [...z.querySelectorAll('.tierTile')].map(x => PP.gameById(Number(x.dataset.appid)).name.split(' ')[0]).join(',')).join(' | ')`);
      log('year', await js(`return PP.tierList.year + ' options: ' + [...document.querySelectorAll('#tierYear option')].map(o => o.textContent).join(' / ')`));
      log('start', await state());
      await shot('01-empty');
      // Real drag and drop events: pool -> S, then another one in front of it.
      const drag = (id, zoneSel, beforeId) => js(`
        const tile = document.querySelector('#tierView .tierTile[data-appid="${id}"]');
        const zone = document.querySelector('#tierView ${zoneSel}');
        const dt = new DataTransfer();
        tile.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        let x, y;
        const before = ${beforeId ? `zone.querySelector('.tierTile[data-appid="${beforeId}"]')` : 'null'};
        if (before) { const r = before.getBoundingClientRect(); x = r.left + 4; y = r.top + r.height / 2; }
        else { const r = zone.getBoundingClientRect(); x = r.right - 10; y = r.bottom - 10; }
        zone.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
        const marked = !!document.querySelector('#tierView .dropBefore, #tierView .dropInto');
        zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
        tile.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
        return marked;`);
      log('drag marks', await drag(504230, '[data-drop="S"]'));
      await sleep(400);
      await drag(1145360, '[data-drop="S"]', 504230);
      await sleep(400);
      log('after drags', await state());
      // Menu: click a cover, pick A.
      await js(`document.querySelector('#tierView .tierTile[data-appid="620"]').click()`);
      log('menu inside window', await js(`const m = document.getElementById('tierMenu').getBoundingClientRect(); return m.left >= 0 && m.top >= 0 && m.bottom <= innerHeight && m.right <= innerWidth`));
      await waitFor(`return !document.getElementById('tierMenu').hidden`);
      log('menu', await js(`return document.getElementById('tierMenu').textContent.replace(/\\s+/g, ' ').trim()`));
      await shot('02-menu');
      await js(`document.querySelector('#tierMenu [data-tier="A"]').click()`);
      await sleep(400);
      // Keyboard: focus a cover and press B / D / F.
      const key = async (id, k, extra = '') => { await js(`const el = document.querySelector('#tierView .tierTile[data-appid="${id}"]'); el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true ${extra} }))`); await sleep(350); };
      const place = { 588650: 'A', 1057090: 'S', 268910: 'B', 1092790: 'S', 553420: 'A', 1817230: 'B', 2231450: 'C', 1533420: 'B', 1244090: 'C', 413150: 'D', 40800: 'F' };
      for (const [id, k] of Object.entries(place)) await key(id, k.toLowerCase());
      log('after keys', await state());
      // Shift+Left moves Tunic in front of Portal 2 in A; Delete sends Sea of Stars back.
      await key(553420, 'ArrowLeft', ', shiftKey: true');
      await key(1244090, 'Delete');
      log('after reorder/delete', await state());
      log('count', await js(`return document.getElementById('tierCount').textContent`));
      // Hover card.
      await js(`document.querySelector('#tierView .tierTile[data-appid="1145360"]').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))`);
      await waitFor(`return document.getElementById('tierTip') && !document.getElementById('tierTip').hidden`);
      log('tip', await js(`return document.getElementById('tierTip').textContent.replace(/\\s+/g, ' ').trim()`));
      await shot('03-board');
      await js(`document.querySelector('#tierView .tierTile[data-appid="1145360"]').dispatchEvent(new PointerEvent('pointerout', { bubbles: true }))`);
      // Saved: reload the page and check it is still there.
      await js(`location.reload()`);
      await sleep(2500);
      await waitFor(`return PP.state && PP.state.library.length > 0`);
      await js(`document.querySelector('[data-hub="platinum"]').click(); document.querySelector('[data-hubtab="tierlist"]').click();`);
      await waitFor(`return document.querySelector('#tierView .tierTile')`);
      await sleep(500);
      log('after reload', await state());
      // Another year (if there is one) has its own list.
      const other = await js(`const o = [...document.querySelectorAll('#tierYear option')].map(o => Number(o.value)).find(y => y !== PP.tierList.year); return o || 0`);
      if (other) {
        await js(`const s = document.getElementById('tierYear'); s.value = '${other}'; s.dispatchEvent(new Event('change', { bubbles: true }))`);
        await sleep(700);
        log('other year', other, await state());
        await js(`const s = document.getElementById('tierYear'); s.value = s.options[0].value; s.dispatchEvent(new Event('change', { bubbles: true }))`);
        await sleep(700);
      }
      // Export image (no save dialog in tests: call main directly).
      await shot('04-final');
      const tierMod = require('../src/main/tierlist');
      const y = await js(`return PP.tierList.year`);
      const count = await js(`return document.getElementById('tierCount').textContent`);
      const tpng = await tierMod.renderImage({ year: y, texts: { locale: 'es-ES', title: 'Tier list', summary: '15 juegos al 100% en ' + y }, accent: '#C832A0' });
      fs.writeFileSync(path.join(OUT, `${SCENARIO}-05-export.png`), tpng);
      log('export bytes', tpng.length);
      log('backup tierLists', JSON.stringify(require('../src/main/data').exportPayload().tierLists).slice(0, 160));
    }
    if (SCENARIO === 'glass') {
      // Needs a library: run the "fresh" scenario first with the same PP_USER_DATA.
      await waitFor(`return PP.state.library.length > 0`);
      const accent = () => js(`const s = getComputedStyle(document.documentElement); return s.getPropertyValue('--accent').trim() + ' / ' + s.getPropertyValue('--accent-2').trim()`);
      // The game being played (Hades, red) is in view: its art behind the glass and its colours.
      await waitFor(`return document.querySelector('#ppArt i.on') && JSON.parse(localStorage.getItem('pp.accents.v1') || '{}')[1145360]`);
      await sleep(1200);
      log('class', await js(`return document.documentElement.className`));
      log('art', await js(`return document.querySelector('#ppArt i.on').style.backgroundImage`));
      log('accent hades', await accent());
      await shot('01-library');
      // A card under the pointer takes its own game's colours.
      await js(`document.querySelector('.card[data-appid="413150"]').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))`);
      await waitFor(`return document.querySelector('.card[data-appid="413150"]').dataset.own`);
      log('hover stardew', await js(`const c = document.querySelector('.card[data-appid="413150"]'); return c.dataset.own + ' ' + c.style.getPropertyValue('--own-rgb') + ' / ' + c.style.getPropertyValue('--own2-rgb')`));
      // Opening a sheet puts that game in view.
      await js(`PP.openEditor(620)`);
      await waitFor(`return document.getElementById('editModal').open && JSON.parse(localStorage.getItem('pp.accents.v1') || '{}')[620]`);
      await sleep(1500);
      log('accent portal', await accent());
      await shot('02-sheet');
      await js(`document.querySelector('#editModal [value="cancel"]').click()`);
      await sleep(900);
      log('accent after close (last opened = Portal 2, but Hades is playing)', await accent());
      await js(`document.querySelector('[data-view="stats"]').click()`);
      await sleep(1200);
      await shot('03-stats');
      await js(`document.querySelector('.navItem[data-mode]').click()`);
      await js(`document.querySelector('[data-viewmode="list"]').click()`);
      await sleep(900);
      await shot('04-list');
      await js(`document.querySelector('[data-viewmode="grid"]').click()`);
      // Settings: look and accent.
      await click('#settingsBtn');
      await sleep(600);
      await shot('05-settings');
      await js(`document.getElementById('accentMode').value = 'fixed'; document.getElementById('accentMode').dispatchEvent(new Event('change'))`);
      await click('#saveSettingsBtn');
      await sleep(900);
      log('fixed accent', await accent(), await js(`return PP.state.settings.accentMode + ' ' + PP.state.settings.themeAccent`));
      await click('#settingsBtn');
      await sleep(400);
      await js(`document.getElementById('appearance').value = 'classic'; document.getElementById('appearance').dispatchEvent(new Event('change'))`);
      log('accent row hidden in classic', await js(`return document.getElementById('accentModeWrap').hidden`));
      await click('#saveSettingsBtn');
      await sleep(900);
      log('classic', await js(`return document.documentElement.className + ' | art layer: ' + !!document.getElementById('ppArt')`));
      await shot('06-classic');
      await click('#settingsBtn');
      await sleep(400);
      await js(`document.getElementById('appearance').value = 'glass'; document.getElementById('accentMode').value = 'game';`);
      await click('#saveSettingsBtn');
      await sleep(1500);
      log('back to glass', await js(`return document.documentElement.className + ' | art layer: ' + !!document.querySelector('#ppArt i.on')`), await accent());
    }
    if (SCENARIO === 'sets') {
      // Needs a library: run the "fresh" scenario first with the same PP_USER_DATA.
      await waitFor(`return PP.state.library.length > 0`);
      await sleep(1500);
      const heads = `return [...document.querySelectorAll('#achievementsList .setHead')].map(h => h.querySelector('.setTitle b').textContent + ' ' + h.querySelector('.setProg span').textContent + (h.classList.contains('done') ? ' ✓' : '') + (h.classList.contains('off') ? ' (off)' : '')).join(' | ')`;
      // Portal 2: two base-game sets, in Steam's order.
      await click('.card[data-appid="620"]');
      await waitFor(`return document.querySelectorAll('#achievementsList .setHead').length >= 2`);
      log('portal2 sets', await js(heads));
      log('portal2 count', await js(`return document.getElementById('achCount').textContent`));
      await shot('01-portal2-sets');
      await js(`document.querySelector('#editModal [value="cancel"]').click()`);
      await sleep(500);
      // Dead Cells: two DLC sets and an archived achievement.
      await click('.card[data-appid="588650"]');
      await waitFor(`return document.querySelectorAll('#achievementsList .setHead').length >= 3`);
      log('deadcells sets', await js(heads));
      log('deadcells notice', await js(`return document.getElementById('achNotice').textContent`));
      log('deadcells hero', await js(`return document.querySelector('.ringStat b').textContent`));
      log('archived badges', await js(`return document.querySelectorAll('.achBadge.arch').length`));
      await shot('02-deadcells-sets');
      // "I own this DLC" off for Fatal Falls (6 achievements, 3 unlocked) -> 47/47, 100%.
      await js(`const b = document.querySelector('[data-dlc-owned="1309050"]'); b.checked = false; b.dispatchEvent(new Event('change', { bubbles: true }));`);
      await waitFor(`return PP.gameById(588650).achTotal === 47`);
      await sleep(400);
      log('after dlc off', await js(`const g = PP.gameById(588650); return g.achUnlocked + '/' + g.achTotal + ' sets ' + g.setsDone + '/' + g.setsTotal`), '|', await js(heads));
      log('notice', await js(`return document.getElementById('achNotice').textContent`));
      await shot('03-deadcells-dlc-off');
      // "Does not count for 100%" on one achievement, then back.
      const firstRow = `document.querySelector('#achievementsList .achRow:not(.notCounted)')`;
      const api = await js(`return ${firstRow}.dataset.api`);
      await js(`${firstRow}.querySelector('[data-ach-act="exclude"]').click()`);
      await waitFor(`return PP.gameById(588650).achTotal === 46`);
      await sleep(300);
      log('excluded', api, await js(`const g = PP.gameById(588650); return g.achUnlocked + '/' + g.achTotal`), await js(`return document.querySelector('.achRow[data-api="${api}"] .achBadge.off') ? 'badge' : 'no badge'`));
      await shot('04-excluded');
      await js(`document.querySelector('.achRow[data-api="${api}"] [data-ach-act="exclude"]').click()`);
      await waitFor(`return PP.gameById(588650).achTotal === 47`);
      // Filters: one set, and "not counted".
      await js(`const s = document.getElementById('achSet'); s.value = '1'; s.dispatchEvent(new Event('change'));`);
      await sleep(300);
      log('set filter rows', await js(`return document.querySelectorAll('#achievementsList .achRow').length + ' rows, heads ' + document.querySelectorAll('#achievementsList .setHead').length`));
      await js(`const s = document.getElementById('achSet'); s.value = 'all'; s.dispatchEvent(new Event('change')); const f = document.getElementById('achFilter'); f.value = 'notCounted'; f.dispatchEvent(new Event('change'));`);
      await sleep(300);
      log('notCounted rows', await js(`return document.querySelectorAll('#achievementsList .achRow').length`));
      await shot('05-not-counted');
      await js(`const f = document.getElementById('achFilter'); f.value = 'all'; f.dispatchEvent(new Event('change'));`);
      await js(`document.querySelector('#editModal [value="cancel"]').click()`);
      await sleep(600);
      log('card', await js(`const c = document.querySelector('.card[data-appid="588650"]'); return c ? c.textContent.replace(/\s+/g, ' ').trim().slice(0, 140) : 'none'`));
      // Spoiler wording, and a game without sets stays a flat list.
      await click('.card[data-appid="367520"]');
      await waitFor(`return document.querySelectorAll('#achievementsList .achRow').length > 3`);
      log('hollow knight', await js(`return document.querySelectorAll('#achievementsList .setHead').length + ' heads, set select hidden ' + document.getElementById('achSet').hidden + ', spoiler ' + document.querySelectorAll('.achBadge.hid').length + ' "' + (document.querySelector('.achBadge.hid') || {}).textContent + '"'`));
      await shot('06-no-sets');
      await js(`document.querySelector('#editModal [value="cancel"]').click()`);
      await sleep(400);
      await shot('07-library');
    }
    if (SCENARIO === 'tags') {
      // Needs a library: run the "fresh" scenario first with the same PP_USER_DATA.
      await waitFor(`return PP.state.library.length > 0`);
      await sleep(1500);
      await click('.card[data-appid="367520"]');
      await waitFor(`return document.querySelectorAll('#achievementsList .achRow.locked').length > 3`);
      const row = `document.querySelectorAll('#achievementsList .achRow.locked')[1]`;
      await js(`${row}.querySelector('[data-ach-act="tags"]').click()`);
      await js(`${row}.querySelector('[data-tag="bugged"]').click()`);
      await sleep(300);
      // Inline creation: open the form, type, press Enter (must not close the sheet).
      await js(`${row}.querySelector('[data-new-tag]').click()`);
      await js(`const r=${row}; r.querySelector('[data-new-tag-icon]').value='📅'; const n=r.querySelector('[data-new-tag-name]'); n.value='Por fecha'; n.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));`);
      await waitFor(`return PP.tags.all().length === 7`);
      await sleep(500);
      log('sheet still open', await js(`return document.getElementById('editModal').open`));
      await shot('01-inline-tag');
      log('row tags', await js(`return [...${row}.querySelectorAll('.achBadges .achBadge')].map(b=>b.textContent.trim()).join(' | ')`));
      log('filter options', await js(`return [...document.querySelectorAll('#achFilter option')].map(o=>o.value).join(',')`));
      await js(`const f=document.getElementById('achFilter'); f.value=f.querySelector('optgroup[data-custom-tags] option').value; f.dispatchEvent(new Event('change'));`);
      await sleep(300);
      log('filtered rows', await js(`return document.querySelectorAll('#achievementsList .achRow').length`));
      await js(`const f=document.getElementById('achFilter'); f.value='tag:bugged'; f.dispatchEvent(new Event('change'));`);
      await sleep(300);
      log('bugged rows', await js(`return document.querySelectorAll('#achievementsList .achRow').length`));
      await shot('02-filter-bugged');
      // Manager from the picker: create another, rename the first, delete the second.
      await js(`const f=document.getElementById('achFilter'); f.value='all'; f.dispatchEvent(new Event('change'));`);
      await js(`${row}.querySelector('[data-ach-act="tags"]').click()`);
      await js(`${row}.querySelector('[data-manage-tags]').click()`);
      await waitFor(`return document.getElementById('tagsModal').open`);
      await js(`document.querySelector('#tagSuggestions [data-emoji]').click(); document.getElementById('newTagName').value='Con guía'; document.getElementById('addTagBtn').click();`);
      await waitFor(`return document.querySelectorAll('#tagsList .tagRow').length === 2`);
      await js(`const i=document.querySelector('#tagsList .tagRow [data-tag-field="name"]'); i.value='Fecha especial'; i.dispatchEvent(new Event('change',{bubbles:true}));`);
      await sleep(600);
      await shot('03-manager');
      log('manager rows', await js(`return [...document.querySelectorAll('#tagsList .tagRow')].map(r=>r.querySelector('[data-tag-field="icon"]').value+' '+r.querySelector('[data-tag-field="name"]').value+' ('+r.querySelector('.tagUses').textContent+')').join(' | ')`));
      await js(`document.querySelectorAll('#tagsList [data-tag-delete]')[1].click()`);
      await waitFor(`return document.getElementById('confirmModal').open`);
      await shot('04-delete-confirm');
      await js(`document.getElementById('confirmOk').click()`);
      await waitFor(`return document.querySelectorAll('#tagsList .tagRow').length === 1`);
      await js(`document.querySelector('#tagsModal [value="cancel"]').click()`);
      await sleep(500);
      log('row tags after rename', await js(`return [...${row}.querySelectorAll('.achBadges .achBadge')].map(b=>b.textContent.trim()).join(' | ')`));
      log('difficulty unchanged', await js(`return PP.gameById(367520).difficultyEstimate ?? PP.gameById(367520).difficulty`));
      await shot('05-sheet-after');
      await js(`document.querySelector('#editModal [value="cancel"]').click()`);
      await sleep(500);
      await click('#settingsBtn');
      await waitFor(`return document.getElementById('settingsModal').open`);
      log('start label', await js(`return document.getElementById('startWithLabel').textContent`));
      await shot('06-settings');
    }
    if (SCENARIO === 'real') {
      // A library of real size (PP_MOCK_LIBRARY): loads it once, then a screenshot of every view.
      await js(`await window.api.setSettings({ steamApiKey: '${'A'.repeat(32)}', steamId: '76561198000000001', language: 'spanish', yearlyGoal: 20 }); const o = await window.api.ownedGames(); await window.api.addGames(o.games.map(g => g.appid), o.games); location.reload();`);
      await sleep(3000);
      await waitFor(`return window.PP && PP.state && PP.state.library.length > 50 && PP.state.library.every(g => g.achSyncedAt) && !PP.state.syncing`, 240000);
      await js(`if (document.getElementById('wizardModal').open) document.getElementById('wizardModal').close()`);
      const t0 = Date.now(); await js(`PP.render()`); log('render ms', Date.now() - t0);
      await shot('a-todos');
      await js(`PP.setView('plan')`); await sleep(400); await shot('a2-plan');
      for (const m of ['todo', 'almost']) { await js(`PP.goMode('${m}')`); await shot(`b-${m}`); }
      await js(`PP.goMode('done')`); await shot('c-platinos');
      await js(`PP.state.viewMode='list'; PP.render()`); await shot('d-lista');
      await js(`PP.state.viewMode='grid'; PP.setView('showcase')`); await sleep(500); await shot('e-vitrina');
      await js(`PP.setView('tierlist')`); await sleep(500); await shot('f-tier');
      await js(`PP.setView('stats')`); await sleep(700); await shot('g-stats');
      await js(`PP.setView('recap')`); await sleep(700); await shot('h-recap');
      const t1 = Date.now(); await js(`await PP.openEditor(250900)`); log('sheet 641 ach ms', Date.now() - t1);
      await sleep(500); await shot('i-ficha-641');
      await js(`document.querySelector('#editModal [value="cancel"]').click()`); await sleep(500);
      await js(`PP.celebrate([{ appid: 1145360, name: 'Hades' }])`); await sleep(900); await shot('j-celebra');
      await js(`document.querySelector('.celebrateX').click()`); await sleep(500);
      await js(`document.querySelector('#statsView').scrollIntoView(); PP.setView('stats')`); await sleep(900); await js(`window.scrollTo(0, 760)`); await sleep(300); await shot('k-stats2');
      const sc = require('../src/main/showcase');
      const T = { locale: 'es-ES', title: 'Vitrina de platinos', number: 'Platino n.º {n}', hours: 'horas', days: 'días', achievements: 'logros', rarest: 'Más raro', rating: 'mi nota' };
      fs.writeFileSync(path.join(OUT, 'real-l-one.png'), await sc.renderOne({ game: sc.collect()[1], texts: T, accent: '#C832A0' }));
      fs.writeFileSync(path.join(OUT, 'real-m-vitrina.png'), await sc.renderImage({ texts: T, accent: '#C832A0' }));
    }
    if (SCENARIO === 'v21') {
      // 2.1 tour (needs a library: "fresh" or "real" first with the same PP_USER_DATA).
      const check = (name, ok, info = '') => log(ok ? 'ok  ' : 'FAILED', name, info);
      const steam = require('../src/main/steam');
      const data = require('../src/main/data');
      const sync = require('../src/main/sync');
      await js(`await window.api.setSettings({ language: 'spanish' }); location.reload();`);
      await sleep(2500);
      await waitFor(`return window.PP && PP.state && PP.state.library.length > 0 && !PP.state.syncing`, 120000);
      await sleep(5000);
      await waitFor(`return !PP.state.syncing`, 120000);

      // 1) Nothing in the header overlaps or leaves it, in any view, at common window sizes.
      for (const w of [900, 1024, 1120, 1280, 1366, 1440, 1600]) {
        win.setSize(w, 900); await sleep(350);
        for (const [view, mode] of [['library', 'all'], ['library', 'possible_100'], ['library', 'done'], ['showcase'], ['stats'], ['plan']]) {
          await js(`${mode ? `PP.state.mode='${mode}'; PP.state.collection=null;` : ''} PP.setView('${view}')`);
          await sleep(120);
          const bad = await js(`
            const head = document.getElementById('appHeader').getBoundingClientRect();
            const els = [...document.querySelectorAll('.topbar #viewTitle, .topbar #hubTabs, .topbar select, .topbar .btn, .topbar .searchBox, .subRow .stat, #nowPlaying')].filter(e => e.offsetParent && e.offsetWidth);
            const r = els.map(e => [e.id || e.className, e.getBoundingClientRect()]); const out = [];
            for (let i = 0; i < r.length; i++) {
              if (r[i][1].right > head.right + 1 || r[i][1].bottom > head.bottom + 1) out.push('outside ' + r[i][0]);
              for (let j = i + 1; j < r.length; j++) { const a = r[i][1], b = r[j][1]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(r[i][0] + ' x ' + r[j][0]); }
            }
            if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push('page scrolls sideways');
            return out.join('; ')`);
          if (bad) check(`header ${w} ${view} ${mode || ''}`, false, bad);
        }
        if (w === 900 || w === 1120) { await js(`PP.setView('plan')`); await sleep(400); await shot(`01-plan-${w}`); await js(`PP.goMode('done')`); await sleep(300); await shot(`02-platinos-${w}`); }
      }
      log('header checked');
      win.setSize(1440, 920); await sleep(500);

      // 2) Each view keeps its own order.
      await js(`PP.goMode('done')`);
      check('platinums by date', await js(`return document.getElementById('sort').value === 'done' && document.querySelector('#grid .doneLine b').textContent`));
      await js(`PP.goMode('all'); const s=document.getElementById('sort'); s.value='hours'; s.dispatchEvent(new Event('change')); PP.goMode('almost');`);
      check('own order', await js(`const a=document.getElementById('sort').value; PP.goMode('all'); return a === 'remaining' && document.getElementById('sort').value === 'hours'`));

      // 3) The last achievement arrives while its sheet is open: it is celebrated there, once.
      const ids = await js(`return PP.logic.nextPlatinums(PP.state.library).filter(i => i.left <= 25).map(i => i.game.appid)`);
      const [A, B] = ids;
      const orig = steam.getPlayerAchievements;
      let finish = null;
      steam.getPlayerAchievements = async (o) => {
        const r = await orig(o);
        if (Number(o.appid) === finish) r.list = r.list.map(a => (Number(a.achieved) ? a : { ...a, achieved: 1, unlocktime: Math.floor(Date.now() / 1000) }));
        return r;
      };
      data.patchGame(A, { status: 'in_progress' });
      await js(`PP.openEditor(${A})`); await sleep(1500);
      finish = A;
      await js(`document.getElementById('achRefreshBtn').click()`);
      check('celebrated over the sheet', await waitFor(`return document.getElementById('celebrate').open && document.getElementById('editModal').open`, 15000));
      await sleep(900); await shot('03-celebra-sobre-ficha');
      await js(`document.getElementById('celebrateRating').value='88'; document.querySelector('[data-celebrate-tier="A"]').click()`); await sleep(500);
      check('tier from the celebration', await js(`const y=new Date().getFullYear(); return ((await window.api.tierLists()).lists[y].A || []).includes(${A})`));
      await js(`document.querySelector('.celebrateBtns [data-celebrate-close]').click()`); await sleep(1200);
      check('rating saved and status cleared', data.getGame(A).rating === 88 && data.getGame(A).status === '', JSON.stringify([data.getGame(A).rating, data.getGame(A).status]));
      check('not twice', await js(`return !document.getElementById('celebrate').open`));
      check('sheet numbered', await js(`return document.querySelector('#heroStats .gold span').textContent`).then(x => /n\.º \d+/.test(x)), await js(`return document.querySelector('#heroStats .gold span').textContent`));
      check('share button', await js(`return !document.getElementById('sharePlatBtn').hidden`));
      await js(`document.querySelector('#editModal [value="cancel"]').click()`); await sleep(600);

      // 4) With the window hidden it waits, and survives a restart of the page.
      win.hide(); await sleep(600);
      finish = B; await sync.syncGame(B); await sleep(900);
      check('hidden window', await js(`return document.hidden`));
      check('waits while hidden', await js(`return !document.getElementById('celebrate').open`));
      win.webContents.reload(); await sleep(3500);
      win.show(); 
      check('shown when the window is back, even after a restart', await waitFor(`return document.getElementById('celebrate').open`, 8000));
      await js(`document.querySelector('.celebrateX').click()`); await sleep(600);
      check('queue empty', await js(`return localStorage.getItem('pp.celebrateQueue') === '[]'`));

      // 5) A notice opens the game's sheet.
      win.webContents.send('openGame', B); 
      check('notice opens the sheet', await waitFor(`return document.getElementById('editModal').open`, 5000));
      await js(`document.querySelector('#editModal [value="cancel"]').click()`); await sleep(500);

      // 6) Sheet: missable first, spoiler on request, links, broken ones.
      const C = ids[2];
      const list = data.getAchGame(C).list;
      const locked = Object.values(list).filter(a => !a.unlocked);
      const rare = locked.sort((a, b) => a.globalPct - b.globalPct)[1];
      locked[0].globalPct = 0; 
      const hid = locked[locked.length - 1]; hid.hidden = true; hid.description = ''; hid.hiddenDesc = 'Derrota al jefe secreto.';
      const ach = data.getAchGame(C); data.setAchGame(C, { meta: ach.meta, list }); sync.recompute(C);
      await js(`await PP.refreshLibrary(); PP.openEditor(${C})`); await sleep(1500);
      await js(`const r=document.querySelector('.achRow[data-api="${rare.achievementApiName}"]'); r.querySelector('[data-ach-act="tags"]').click();`); await sleep(200);
      await js(`document.querySelector('.achRow[data-api="${rare.achievementApiName}"] [data-tag="missable"]').click()`); await sleep(700);
      check('missable is next', await js(`return document.querySelector('#nextTarget .achRow').dataset.api === '${rare.achievementApiName}' && PP.gameById(${C}).nextAch.api === '${rare.achievementApiName}' && PP.gameById(${C}).missableLeft === 1`));
      check('broken warning', await js(`return document.getElementById('achSuspect').textContent`).then(Boolean), await js(`return document.getElementById('achSuspect').textContent`));
      check('spoiler hidden', await js(`return !document.getElementById('achievementsList').textContent.includes('jefe secreto')`));
      await js(`document.querySelector('.achRow[data-api="${hid.achievementApiName}"] [data-reveal]').click()`); await sleep(300);
      check('spoiler on request', await js(`return document.querySelector('.achRow[data-api="${hid.achievementApiName}"]').textContent.includes('jefe secreto')`));
      await js(`document.querySelector('#nextTarget [data-ach-act="links"]').click()`); await sleep(300);
      check('links', await js(`return [...document.querySelectorAll('#nextTarget .achLinks [data-external-url]')].length === 3`));
      await shot('04-ficha');
      await js(`document.querySelector('#editModal [value="cancel"]').click()`); await sleep(600);

      // 7) A platinum lost to new achievements stays visible.
      const D = await js(`return PP.logic.platinums(PP.state.library)[0].game.appid`);
      data.patchGame(D, { achTotal: Number(data.getGame(D).achTotal) + 3 });
      await js(`await PP.refreshLibrary(); PP.setView('plan')`); await sleep(500);
      check('lost platinum', await js(`return [...document.querySelectorAll('.planSide h3')].some(h => h.textContent === PP.t('plan.lost'))`));
      await shot('05-plan');
      for (const m of ['short', 'easy', 'hard']) { await js(`document.querySelector('[data-mood="${m}"]').click()`); await sleep(150); }
      check('moods', await js(`return document.querySelector('[data-mood="hard"]').getAttribute('aria-pressed') === 'true' && document.activeElement.dataset.mood === 'hard'`));
      await js(`document.querySelector('.planRow').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 500, clientY: 500 }))`); await sleep(300);
      check('status menu in the planner', await js(`return !!document.querySelector('.ctxMenu:not([hidden])')`));
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
      // 8) An empty view says what it is for.
      await js(`PP.goMode('in_progress')`); await sleep(200);
      log('empty', await js(`return document.getElementById('emptyState').hidden ? '(has games)' : document.getElementById('emptyState').textContent`));
      // English, classic look
      await js(`await window.api.setSettings({ language: 'english', appearance: 'classic' }); location.reload()`); await sleep(3500);
      await js(`PP.setView('plan')`); await sleep(600); await shot('06-plan-classic-en');
      check('no raw keys', await js(`return !/\\b(plan|plat|card|stats|empty)\\.[a-z]/i.test(document.body.innerText)`));
      await js(`await window.api.setSettings({ language: 'spanish', appearance: 'glass' })`);
      steam.getPlayerAchievements = orig;
    }
    if (SCENARIO === 'v211') {
      // 2.1.1: the open sheet and Steam at the same time (needs "fresh" first with the same PP_USER_DATA).
      const check = (name, ok, info = '') => log(ok ? 'ok  ' : 'FAILED', name, info);
      const steam = require('../src/main/steam');
      const data = require('../src/main/data');
      await sleep(5000);
      await waitFor(`return PP.state.library.length > 0 && !PP.state.syncing`, 60000);
      const orig = steam.getPlayerAchievements;
      const id = 1145360;
      const open = async () => { await js(`PP.openEditor(${id})`); await waitFor(`return document.querySelectorAll('#achievementsList .achRow').length > 5`); await waitFor(`return !document.getElementById('achRefreshBtn').disabled`); };
      const close = async () => { await js(`document.querySelector('#editModal [value="cancel"]').click()`); await sleep(700); };
      const type = (el, v) => js(`const e=document.getElementById('${el}'); e.value=${JSON.stringify(v)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}))`);
      const before = JSON.parse(JSON.stringify(data.getGame(id)));

      // 1) Values that arrive with the sheet open are shown, and not undone by saving something else.
      data.patchGame(id, { genrePrimary: '', genreSecondary: '', genreLocked: false, status: 'in_progress', notes: '' });
      await js(`await PP.refreshLibrary()`); await open();
      await js(`document.getElementById('editGenrePrimary').focus()`); // not even with the cursor there
      data.patchGame(id, { genrePrimary: 'Action', genreSecondary: 'Indie', status: '' });
      await js(`await PP.refreshLibrary()`);
      check('new values shown', await js(`return document.getElementById('editGenreSecondary').value === 'Indie' && document.getElementById('editStatus').value === ''`));
      await js(`document.getElementById('editNotes').focus()`);
      await type('editNotes', 'hola'); await sleep(1500);
      let g = data.getGame(id);
      check('only what changed is saved', g.notes === 'hola' && g.genrePrimary === 'Action' && g.genreSecondary === 'Indie' && !g.genreLocked && g.status === '', JSON.stringify([g.notes, g.genrePrimary, g.genreSecondary, g.genreLocked, g.status]));
      // …what the player is typing stays, and is what gets saved
      await type('editGenreSecondary', 'Roguelike');
      data.patchGame(id, { genreSecondary: 'Other' }); await js(`await PP.refreshLibrary()`);
      check('typing is not replaced', await js(`return document.getElementById('editGenreSecondary').value === 'Roguelike'`));
      await sleep(1500); g = data.getGame(id);
      check('own genre saved and locked', g.genreSecondary === 'Roguelike' && g.genrePrimary === 'Action' && g.genreLocked === true, JSON.stringify([g.genrePrimary, g.genreSecondary, g.genreLocked]));
      await type('editNotes', ''); await close();
      check('a field can be emptied', data.getGame(id).notes === '');

      // 2) Steam is slow: the stored achievements show at once, and a note being written survives.
      steam.getPlayerAchievements = async (o) => { if (Number(o.appid) === id) await sleep(4000); return orig(o); };
      data.patchGame(id, { achSyncedAt: 1 });
      await js(`await PP.refreshLibrary()`);
      const t0 = Date.now();
      await js(`PP.openEditor(${id})`);
      await waitFor(`return document.querySelectorAll('#achievementsList .achRow').length > 5`);
      check('stored achievements at once', Date.now() - t0 < 2000, `${Date.now() - t0} ms`);
      const rows = `[...document.querySelectorAll('#achievementsList .achRow')]`;
      await js(`const r=${rows}[3]; window.__api=r.dataset.api; r.querySelector('[data-ach-act="note"]').click(); const a=r.querySelector('textarea'); a.focus(); a.value='half a no'; a.setSelectionRange(4,4); window.__old=r;`);
      const other = await js(`const r=${rows}[4]; await window.api.updateAchievement(${id}, r.dataset.api, { tags: ['online'] }); return r.dataset.api`);
      await waitFor(`return !window.__old.isConnected`, 10000);
      const api = await js(`return window.__api`);
      check('half-written note kept', await js(`const a=document.activeElement; return a.tagName === 'TEXTAREA' && a.value === 'half a no' && a.selectionStart === 4 && a.closest('.achRow').dataset.api === window.__api && !!a.closest('#achievementsList')`));
      check('not saved before time', !data.getAchGame(id).list[api].userNote);
      check('tag kept through the refresh', JSON.stringify(data.getAchGame(id).list[other].tags) === '["online"]');
      await js(`document.activeElement.value='a whole note'; document.activeElement.dispatchEvent(new Event('input',{bubbles:true})); document.activeElement.blur()`); await sleep(600);
      check('note saved when leaving it', data.getAchGame(id).list[api].userNote === 'a whole note', data.getAchGame(id).list[api].userNote);
      await shot('01-sheet');
      await close();

      // 3) Closing, or changing game, with the refresh on its way.
      data.patchGame(id, { achSyncedAt: 1 });
      await js(`PP.openEditor(${id})`); await sleep(500); await close();
      const second = await js(`return PP.state.library.find(x => x.appid !== ${id} && x.achTotal > 3).appid`);
      await js(`PP.openEditor(${second})`); await sleep(5000);
      check('another sheet is not mixed up', await js(`return document.getElementById('achRefreshBtn').disabled === false && document.querySelectorAll('#achievementsList .achRow').length === PP.gameById(${second}).achTotal`), await js(`return document.querySelectorAll('#achievementsList .achRow').length + '/' + PP.gameById(${second}).achTotal`));
      await close();
      steam.getPlayerAchievements = orig;

      // 4) A showcase too big for a data: URL.
      const { htmlToPng } = require('../src/main/render');
      const big = await htmlToPng(`<!DOCTYPE html><meta charset="utf-8"><body style="margin:0;background:#c832a0"><p>ñ</p><!--${'x'.repeat(4e6)}--></body>`, { width: 400 }).catch(e => ({ error: e.message }));
      check('4 MB page exported', Buffer.isBuffer(big) || !!(big && !big.error), big && big.error);

      // 5) "Add games" belongs to the profile it was loaded for.
      const owned = steam.getOwnedGames;
      await js(`const h=document.getElementById('ownedHideAdded'); h.checked=false; h.dispatchEvent(new Event('change')); document.getElementById('addGamesBtn').click()`);
      await waitFor(`return document.querySelectorAll('#ownedList .ownedCard').length > 2`);
      await js(`document.getElementById('addModal').close()`);
      const steamId = data.getSettings().steamId;
      steam.getOwnedGames = async (o) => (await owned(o)).slice(0, 2);
      await js(`PP.state.settings.steamId = '76561198000000002'; document.getElementById('addGamesBtn').click()`); await sleep(1500);
      check('list of the new profile', await js(`return document.querySelectorAll('#ownedList .ownedCard').length === 2`), await js(`return document.querySelectorAll('#ownedList .ownedCard').length`));
      await js(`document.getElementById('addModal').close(); PP.state.settings.steamId = '${steamId}'`);
      steam.getOwnedGames = owned;
      data.patchGame(id, before);
    }
    if (SCENARIO === 'v2') {
      // 2.0 tour (needs a library: run "fresh" first with the same PP_USER_DATA). Spanish UI.
      await waitFor(`return PP.state.library.length > 0`);
      await js(`await window.api.setSettings({ language: 'spanish' }); location.reload();`);
      await sleep(2500);
      await waitFor(`return PP.state && PP.state.library.length > 0 && PP.getLang() === 'spanish'`);
      await waitFor(`return !!PP.state.nowPlaying`, 10000);
      await sleep(1500);
      log('header height', await js(`return document.getElementById('appHeader').offsetHeight`));
      log('nav', await js(`return [...document.querySelectorAll('#sidebar .navItem')].map(b => b.textContent.trim().replace(/\s+/g,' ')).join(' | ')`));
      log('on-accent', await js(`const s=getComputedStyle(document.documentElement); return [s.getPropertyValue('--accent'), s.getPropertyValue('--on-accent'), s.getPropertyValue('--amb')].map(x=>x.trim()).join(' ')`));
      await shot('01-biblioteca');
      // Command palette
      const key = (k, o = '') => js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true ${o} }))`);
      await key('k', ', ctrlKey: true');
      await waitFor(`return document.getElementById('paletteModal').open`);
      await shot('02-paleta-vacia');
      await js(`const i=document.getElementById('paletteInput'); i.value='hol'; i.dispatchEvent(new Event('input'))`);
      await sleep(300);
      log('palette hol', await js(`return [...document.querySelectorAll('#paletteList .palItem')].map(b=>b.textContent.trim().replace(/\s+/g,' ')).slice(0,6).join(' | ')`));
      await shot('03-paleta-hol');
      await js(`document.getElementById('paletteInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
      await waitFor(`return document.getElementById('editModal').open && document.querySelectorAll('#achievementsList .achRow').length > 3`);
      log('opened from palette', await js(`return document.getElementById('editTitle').textContent`));
      log('rows with built pickers', await js(`return document.querySelectorAll('#achievementsList .achTagPicker[data-ready]').length + ' of ' + document.querySelectorAll('#achievementsList .achRow').length`));
      log('tool names', await js(`return [...document.querySelectorAll('#achievementsList .achRow:first-child .achTool')].map(b=>b.getAttribute('aria-label')).join(' | ')`));
      await js(`document.querySelector('#editModal [value="cancel"]').click()`);
      await sleep(600);
      // Platinum → List with the year filter
      await js(`document.querySelector('[data-hub="platinum"]').click(); document.querySelector('[data-hubtab="list"]').click();`);
      await sleep(700);
      log('platinum list', await js(`return document.getElementById('viewTitle').textContent + ' · year select: ' + [...document.querySelectorAll('#yearSelect option')].map(o=>o.textContent).join('/') + ' · hidden=' + document.getElementById('yearSelect').hidden + ' · cards=' + document.querySelectorAll('#grid .card').length`));
      await shot('07-platinos-lista');
      await js(`document.querySelector('[data-hubtab="tierlist"]').click()`);
      await waitFor(`return document.querySelector('#tierView .tierTile')`, 8000);
      await sleep(900);
      await shot('07b-platinos-tierlist');
      await js(`document.querySelector('[data-hubtab="showcase"]').click()`);
      await sleep(1200);
      await shot('07c-platinos-vitrina');
      // Tier list export in 16:9 and square
      const tierMod = require('../src/main/tierlist');
      for (const f of ['wide', 'square']) {
        const png = await tierMod.renderImage({ year: new Date().getFullYear(), texts: { locale: 'es-ES', title: 'Tier list', summary: 'prueba' }, accent: '#C832A0', format: f });
        fs.writeFileSync(path.join(OUT, `${SCENARIO}-tier-${f}.png`), png);
        log('tier export', f, png.length);
      }
      // Settings: sections
      await js(`PP.goMode('all')`);
      await click('#settingsBtn');
      await waitFor(`return document.getElementById('settingsModal').open`);
      await js(`document.querySelector('[data-settab="look"]').click()`);
      await sleep(400);
      await shot('08-ajustes-aspecto');
      // Gold, fixed: dark text on the buttons
      await js(`document.querySelector('#swatches [data-color="#EAB308"]').click(); document.getElementById('accentMode').value='fixed'; document.getElementById('accentMode').dispatchEvent(new Event('change'));`);
      await sleep(300);
      log('gold contrast', await js(`return document.getElementById('accentContrast').textContent`));
      await click('#saveSettingsBtn');
      await sleep(1200);
      log('gold on-accent', await js(`return getComputedStyle(document.documentElement).getPropertyValue('--on-accent').trim()`));
      await shot('09-oro-fijo');
      // Data & backups
      await click('#settingsBtn');
      await waitFor(`return document.getElementById('settingsModal').open`);
      await js(`document.querySelector('[data-settab="data"]').click()`);
      await sleep(500);
      await click('#autoBackupRun');
      await sleep(1200);
      log('backup info', await js(`return document.getElementById('autoBackupInfo').textContent + ' :: ' + document.getElementById('autoBackupDirText').textContent`));
      await shot('10-ajustes-copias');
      // Reduce transparency + bigger interface + back to ambient magenta
      await js(`document.querySelector('[data-settab="look"]').click(); document.querySelector('#swatches [data-color="#C832A0"]').click(); document.getElementById('accentMode').value='ambient'; document.getElementById('reduceTransparency').checked=true;`);
      await click('#saveSettingsBtn');
      await sleep(1200);
      log('solid', await js(`return document.documentElement.className`));
      await shot('11-sin-transparencia');
      await key('=', ', ctrlKey: true');
      await sleep(1200);
      log('scale', await js(`return PP.state.settings.uiScale + ' zoom=' + window.devicePixelRatio`));
      await shot('12-interfaz-110');
      await key('0', ', ctrlKey: true');
      await js(`await window.api.setSettings({ reduceTransparency: false }); PP.state.settings.reduceTransparency = false; PP.glass.refresh();`);
      await sleep(1000);
      // Shortcuts
      await key('?');
      await waitFor(`return document.getElementById('keysModal').open`);
      await shot('13-atajos');
      await js(`document.querySelector('#keysModal [value="cancel"]').click()`);
      // Statistics hub → Recap tab with the keyboard
      await js(`document.querySelector('[data-hub="progress"]').click()`);
      await sleep(900);
      await js(`const t=document.querySelector('#hubTabs [aria-selected="true"]'); t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
      await sleep(1200);
      log('hub after arrow', await js(`return PP.state.view + ' focus=' + (document.activeElement && document.activeElement.dataset.hubtab)`));
      await shot('14-resumen');
      // Narrow window: collapsed sidebar
      await js(`PP.goMode('all')`);
      win.setSize(1000, 760);
      await sleep(1000);
      log('narrow sidebar width', await js(`return document.getElementById('sidebar').offsetWidth`));
      await shot('15-estrecha');
      win.setSize(1440, 920);
      await sleep(600);
      // Classic look still works
      await js(`await window.api.setSettings({ appearance: 'classic', themeAccent: '#22C55E' }); const r = await window.api.getSettings(); PP.state.settings = r.settings; PP.applyTheme(r.settings.themeAccent); PP.glass.refresh(); PP.render();`);
      await sleep(900);
      log('classic', await js(`return document.documentElement.className + ' on=' + getComputedStyle(document.documentElement).getPropertyValue('--on-accent').trim()`));
      await shot('16-clasico-verde');
      await js(`await window.api.setSettings({ appearance: 'glass', themeAccent: '#C832A0', accentMode: 'ambient' });`);
    }
  } catch (err) {
    log('E2E FAILED', err.stack);
  }
  log('done');
  app.quit();
}

module.exports = { run };
