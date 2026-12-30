(function (PP) {
  'use strict';
  // 2.1: "Next platinum". Answers one question, "which 100% do I go for now?", with what the
  // library already knows: what is left, how hard it is and how long it takes. Also the pace of
  // the yearly goal, the next milestone, and the games that used to be at 100%.
  const { t, $, escapeHtml, fmtNum, fmtDate, timeAgo } = PP;
  const L = PP.logic;

  const MOODS = ['near', 'short', 'easy', 'hard'];
  const FEW = 6;
  let mood = 'near';
  let all = false;
  try { const m = localStorage.getItem('pp.planMood'); if (MOODS.includes(m)) mood = m; } catch {}

  const chip = (text, cls = '', icon = '') => `<span class="planChip ${cls}">${icon ? PP.icon(icon) : ''}${escapeHtml(text)}</span>`;

  /** Why this game is here, in the player's terms. The first ones are the ones that weigh most. */
  function reasons(it) {
    const g = it.game;
    const out = [chip(t('plan.left', { n: it.left }), 'strong')];
    if (it.hoursKnown) out.push(it.over ? chip(t('plan.over'), '', 'clock') : chip(t('plan.hours', { h: fmtNum(Math.max(1, it.hours), 0) }), '', 'clock'));
    if (g.hardestLeftPct != null) out.push(chip(t('plan.hardest', { p: fmtNum(g.hardestLeftPct, 1) }), Number(g.hardestLeftPct) < 2 ? 'hot' : ''));
    if (Number(g.missableLeft)) out.push(chip(t('plan.missable', { n: g.missableLeft }), 'warn', 'alert'));
    if (Number(g.suspectLeft)) out.push(chip(t('plan.suspect', { n: g.suspectLeft }), 'warn', 'ban'));
    const np = PP.state.nowPlaying;
    if (np && Number(np.appid) === Number(g.appid)) out.push(chip(t('plan.playing'), 'ok', 'play'));
    else if (g.status === 'in_progress') out.push(chip(PP.statusLabel('in_progress'), 'ok', 'play'));
    else if (g.status === 'possible_100') out.push(chip(t('plan.target'), '', 'target'));
    else if (Number(g.lastPlayedSec) > Date.now() / 1000 - 14 * 86400) out.push(chip(t('plan.recent')));
    if (!it.started) out.push(chip(t('plan.notStarted')));
    return out.join('');
  }

  function nextOf(g) {
    const n = g.nextAch;
    if (!n) return '';
    return `<div class="planNext">${PP.icon(n.missable ? 'alert' : 'target')}<span>${escapeHtml(t(n.missable ? 'plan.nextMissable' : 'plan.next'))}:</span>
      <b>${escapeHtml(n.hidden ? t('card.nextSpoiler') : n.name)}</b>${n.pct != null ? `<span class="muted">${fmtNum(n.pct, 1)}%</span>` : ''}</div>`;
  }

  function bar(it) {
    return `<div class="planBar"><div class="progress"><i style="width:${it.pct.toFixed(1)}%"></i></div><span>${Number(it.game.achUnlocked) || 0}/${Number(it.game.achTotal)}</span></div>`;
  }

  function heroHTML(it) {
    const g = it.game, id = Number(g.appid);
    return `<article class="planHero" data-appid="${id}">
      <button type="button" class="planCover" data-open-game="${id}" tabindex="-1" aria-hidden="true">${PP.coverImg(g)}</button>
      <div class="planInfo">
        <div class="planKicker">${escapeHtml(t('plan.first'))}</div>
        <h2>${escapeHtml(g.name || `App ${id}`)}</h2>
        ${bar(it)}
        <div class="planChips">${reasons(it)}</div>
        ${nextOf(g)}
        <div class="planBtns">
          <button type="button" class="btn primary" data-plan-play="${id}">${PP.icon('play')}<span>${escapeHtml(t('plan.play'))}</span></button>
          <button type="button" class="btn" data-open-game="${id}">${escapeHtml(t('plan.open'))}</button>
        </div>
      </div>
    </article>`;
  }

  function rowHTML(it) {
    const g = it.game, id = Number(g.appid);
    return `<button type="button" class="planRow" data-appid="${id}" data-open-game="${id}">
      <span class="planThumb">${PP.coverImg(g)}</span>
      <span class="planRowMain"><b>${escapeHtml(g.name || `App ${id}`)}</b><span class="planChips">${reasons(it)}</span></span>
      ${bar(it)}
    </button>`;
  }

  function smallRow(g, note) {
    const id = Number(g.appid);
    return `<button type="button" class="planMini" data-appid="${id}" data-open-game="${id}">
      <span class="planThumb">${PP.coverImg(g)}</span>
      <span><b>${escapeHtml(g.name || `App ${id}`)}</b><span class="muted">${escapeHtml(note)}</span></span>
    </button>`;
  }

  // ---------- side: goal, milestone, lost, stalled ----------
  function goalHTML(lib) {
    const goal = Number(PP.state.settings.yearlyGoal) || 0;
    const p = L.goalPace(lib, goal, new Date());
    if (!goal) {
      return `<section class="planBox"><h3>${escapeHtml(t('plan.goalTitle', { year: p.year }))}</h3>
        <p>${escapeHtml(t('plan.goalNone'))}</p><button type="button" class="btn small" data-plan-goal>${escapeHtml(t('plan.goalSet'))}</button></section>`;
    }
    const lines = [];
    if (!p.left) lines.push(t('plan.goalDone', { done: p.done, goal }));
    else {
      // In January one platinum would "project" a hundred: the pace needs a month to mean something.
      if (p.passed >= 30) lines.push(t(p.projected >= goal ? 'plan.goalOn' : 'plan.goalBehind', { p: fmtNum(p.projected) }));
      lines.push(t('plan.goalNeed', { n: p.left, d: p.daysLeft }));
      if (p.everyDays >= 2) lines.push(t('plan.goalEvery', { e: fmtNum(Math.floor(p.everyDays)) }));
    }
    const mark = Math.min(100, (p.expected / goal) * 100);
    return `<section class="planBox"><h3>${escapeHtml(t('plan.goalTitle', { year: p.year }))}</h3>
      <div class="planGoal"><b>${p.done}</b><span>/ ${goal}</span></div>
      <div class="goalTrack"><i style="width:${Math.min(100, (p.done / goal) * 100).toFixed(1)}%"></i>${p.left ? `<em style="left:${mark.toFixed(1)}%"></em>` : ''}</div>
      ${lines.map(x => `<p>${escapeHtml(x)}</p>`).join('')}</section>`;
  }

  function milestoneHTML(lib) {
    const n = lib.filter(L.isDone).length;
    const m = L.nextMilestone(n);
    return `<section class="planBox"><h3>${escapeHtml(t('plan.milestone'))}</h3>
      <div class="planGoal"><b>${fmtNum(n)}</b><span>→ ${fmtNum(m)}</span></div>
      <p>${escapeHtml(t('plan.milestoneText', { n: m - n, m }))}</p></section>`;
  }

  function listBox(title, hint, rows) {
    return rows.length ? `<section class="planBox"><h3>${escapeHtml(title)}</h3><p class="muted">${escapeHtml(hint)}</p><div class="planMinis">${rows.join('')}</div></section>` : '';
  }

  function render() {
    const lib = PP.state.library;
    const withAch = lib.filter(g => Number(g.achTotal) > 0);
    const items = L.nextPlatinums(lib, { mood });
    const lost = lib.filter(L.isLost).sort((a, b) => L.remaining(a) - L.remaining(b));
    const shown = new Set(items.slice(0, 1 + (all ? items.length : FEW)).map(i => Number(i.game.appid)));
    const stalled = L.stalled(lib).filter(g => g.status === 'paused' || !shown.has(Number(g.appid))).slice(0, 4);
    const noHours = PP.state.settings.hltbEnabled === false ? 0 : items.filter(i => !i.hoursKnown && !(i.game.hltb && i.game.hltb.at && !i.game.hltb.error)).length;

    let main;
    if (!withAch.length && lib.some(g => !g.achSyncedAt && !g.syncError)) {
      main = `<div class="empty"><p>${escapeHtml(t('plan.loading'))}</p></div>`;
    } else if (!withAch.length) {
      main = `<div class="empty"><p>${escapeHtml(t('empty.noGames'))}</p><button class="btn primary" type="button" data-plan-add>${escapeHtml(t('add.button'))}</button></div>`;
    } else if (!items.length) {
      main = `<div class="empty"><p>${escapeHtml(t(lib.some(g => g.status === 'paused' && !L.isDone(g)) ? 'plan.emptyPaused' : 'plan.empty'))}</p></div>`;
    } else {
      const rest = items.slice(1);
      const vis = all ? rest : rest.slice(0, FEW);
      main = `
        <div class="planHead">
          <p>${escapeHtml(t(`plan.moodHint.${mood}`))}</p>
          <div class="hubTabs planMoods" role="group" aria-label="${escapeHtml(t('plan.mood'))}">${MOODS.map(m => `<button type="button" class="hubTab" data-mood="${m}" aria-pressed="${m === mood}">${escapeHtml(t(`plan.${m}`))}</button>`).join('')}</div>
        </div>
        ${heroHTML(items[0])}
        ${noHours ? `<div class="planNote">${PP.icon('clock')}<span>${escapeHtml(t('plan.hltbMissing', { n: noHours }))}</span><button type="button" class="btn small" data-plan-hltb>${escapeHtml(t('plan.hltbGet'))}</button></div>` : ''}
        ${rest.length ? `<h3 class="planH3">${escapeHtml(t('plan.rest'))}</h3><div class="planRows">${vis.map(rowHTML).join('')}</div>` : ''}
        ${rest.length > FEW ? `<button type="button" class="btn planMore" data-plan-more>${escapeHtml(all ? t('plan.showLess') : t('plan.showMore', { n: rest.length - FEW }))}</button>` : ''}`;
    }
    const side = [
      goalHTML(lib),
      milestoneHTML(lib),
      listBox(t('plan.lost'), t('plan.lostHint'), lost.slice(0, 5).map(g => smallRow(g, t('plan.left', { n: L.remaining(g) })))),
      listBox(t('plan.stalled'), t('plan.stalledHint'), stalled.map(g => smallRow(g, `${L.pctInt(g.achUnlocked, g.achTotal)}% · ${t('plan.lastPlayed', { d: g.lastPlayedSec ? timeAgo(g.lastPlayedSec * 1000) : fmtDate(null) })}`)))
    ].join('');
    PP.setHTML($('planView'), `<div class="planLayout"><div class="planMain">${main}</div><aside class="planSide">${side}</aside></div>`);
  }

  function bind() {
    $('planView').addEventListener('click', async (e) => {
      const hit = (sel) => e.target.closest(sel);
      const m = hit('[data-mood]');
      if (m) {
        mood = m.dataset.mood; all = false;
        try { localStorage.setItem('pp.planMood', mood); } catch {}
        render();
        const again = $('planView').querySelector(`[data-mood="${mood}"]`);
        if (again) again.focus({ preventScroll: true });
        return;
      }
      if (hit('[data-plan-more]')) { all = !all; render(); return; }
      if (hit('[data-plan-goal]')) { PP.openSettings('sync'); return; }
      if (hit('[data-plan-add]')) { PP.openAddGames(); return; }
      const h = hit('[data-plan-hltb]');
      if (h) {
        h.disabled = true;
        const res = await window.api.hltbAll({ unfinished: true });
        if (res && res.total != null) PP.toast(t('hltb.allStarted', { n: res.total }), 'info', 4000);
        return;
      }
      const play = hit('[data-plan-play]');
      if (play) { PP.openLink('play', Number(play.dataset.planPlay)); return; }
      const g = hit('[data-open-game]');
      if (g) PP.openEditor(Number(g.dataset.openGame));
    });
  }

  Object.assign(PP, { renderPlan: render, bindPlan: bind });
})(window.PP);
