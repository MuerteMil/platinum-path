(function (PP) {
  'use strict';
  // 100% celebration: confetti + a card with the platinum (number, cost, rarest achievement),
  // where it can also be rated, placed in the year's tier list and saved as an image.
  const { t, $, escapeHtml, fmtNum } = PP;
  const L = PP.logic;

  const queue = [];
  let running = false;

  function confetti(ms = 3800) {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const c = $('confetti');
    const ctx = c.getContext('2d');
    c.hidden = false;
    try { if (!c.matches(':popover-open')) c.showPopover(); } catch {} // above the open dialog
    const W = c.width = window.innerWidth, H = c.height = window.innerHeight;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#C832A0';
    const colors = [accent, '#FFCD3C', '#FFFFFF', '#7CC4FF', '#7BE495'];
    const parts = Array.from({ length: 180 }, () => ({
      x: W / 2 + (Math.random() - 0.5) * 200, y: H * 0.35,
      vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 14 - 4,
      w: 6 + Math.random() * 6, h: 8 + Math.random() * 8,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));
    const start = performance.now();
    const step = (now) => {
      const el = now - start;
      ctx.clearRect(0, 0, W, H);
      for (const p of parts) {
        p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - el / ms);
        ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (el < ms) requestAnimationFrame(step);
      else { ctx.clearRect(0, 0, W, H); c.hidden = true; try { c.hidePopover(); } catch {} }
    };
    requestAnimationFrame(step);
  }

  // What still has to be celebrated is kept until it is seen, even if the app is closed first.
  const KEY = 'pp.celebrateQueue';
  function store() { try { localStorage.setItem(KEY, JSON.stringify(shown ? [shown, ...queue] : queue)); } catch {} }

  const TIERS = ['S', 'A', 'B', 'C', 'D', 'F'];
  let shown = null;      // { appid, name } on screen
  let shownYear = null;  // tier list it belongs to

  function cardHTML(g, p, tiers, again) {
    const n = p ? p.no : 0;
    const badge = again ? t('celebrate.again') : n === 1 ? t('plat.first') : L.isMilestone(n) ? t('plat.milestone', { n: fmtNum(n) }) : '';
    const cells = p ? [
      [fmtNum(p.hours, 1), t('showcase.hours')], [p.days != null ? fmtNum(p.days) : '—', t('showcase.days')], [fmtNum(p.achTotal), t('showcase.achievements')]
    ] : [];
    const icon = p && p.rarest ? PP.safeUrl(p.rarest.icon) : '';
    return `<div class="celebrateCard">
      <button type="button" class="iconbtn celebrateX" data-celebrate-close aria-label="${escapeHtml(t('common.close'))}">${PP.icon('close')}</button>
      <div class="celebrateCover">${PP.coverImg(g)}</div>
      <div class="celebrateTitle">${PP.icon('gem', 'celebrateGem')} ${escapeHtml(n ? t('plat.no', { n: fmtNum(n) }) : t('celebrate.title'))}</div>
      <div class="celebrateName" id="celebrateName">${escapeHtml(g.name || '')}</div>
      ${badge ? `<div class="celebrateBadge">${PP.icon('trophy')} ${escapeHtml(badge)}</div>` : ''}
      ${cells.length ? `<div class="trophyNums">${cells.map(([v, l]) => `<div><b>${escapeHtml(v)}</b><span>${escapeHtml(l)}</span></div>`).join('')}</div>` : ''}
      ${p && p.rarest ? `<div class="trophyRare">${icon ? `<img src="${icon}" alt=""/>` : ''}<div><div class="rn">${escapeHtml(p.rarest.name)}</div><div class="rp">${escapeHtml(t('showcase.rarest'))} · ${fmtNum(p.rarest.pct, 1)}%</div></div></div>` : ''}
      ${p ? `<div class="celebrateRate">
        <label for="celebrateRating">${escapeHtml(t('celebrate.rate'))}</label>
        <input id="celebrateRating" type="number" min="1" max="100" value="${L.hasValue(p.rating) ? Number(p.rating) : ''}"/>
        <span>${escapeHtml(t('celebrate.tier', { y: shownYear }))}</span>
        <div class="celebrateTiers" role="group" aria-label="${escapeHtml(t('celebrate.tier', { y: shownYear }))}">${TIERS.map(k => `<button type="button" data-celebrate-tier="${k}" class="t${k}" aria-pressed="${(tiers[k] || []).map(Number).includes(Number(g.appid))}">${k}</button>`).join('')}</div>
      </div>` : ''}
      <div class="celebrateBtns">
        ${p ? `<button class="btn" type="button" data-celebrate-share>${PP.icon('camera')}<span>${escapeHtml(t('celebrate.share'))}</span></button>
        <button class="btn" type="button" data-celebrate-sheet>${escapeHtml(t('celebrate.sheet'))}</button>` : ''}
        <button class="btn primary" type="button" data-celebrate-close>${escapeHtml(t('celebrate.close'))}</button>
      </div>
    </div>`;
  }

  // Shown only when the window can be seen: if the 100% arrives while you play (window hidden
  // in the tray or minimised), it waits for you. It stays until you close it.
  async function showNext() {
    if (running || !queue.length || document.hidden) return;
    running = true;
    shown = queue.shift();
    const { appid, name } = shown;
    let p = null, tiers = {};
    try {
      const [r, tl] = await Promise.all([window.api.platinum(appid), window.api.tierLists()]);
      if (r && r.ok) p = r.game;
      shownYear = p && p.completedAtSec ? new Date(p.completedAtSec * 1000).getFullYear() : new Date().getFullYear();
      tiers = (tl && tl.lists && tl.lists[shownYear]) || {};
    } catch {}
    const box = $('celebrate');
    box.innerHTML = cardHTML(PP.gameById(appid) || { appid, name }, p, tiers, shown.again);
    box.showModal(); // above anything else that is open; Esc, Tab and focus come with it
    const btn = box.querySelector('.celebrateBtns [data-celebrate-close]');
    if (btn) btn.focus({ preventScroll: true });
    confetti();
  }

  async function saveRating() {
    const el = $('celebrateRating');
    if (!el || !shown || el.value === el.defaultValue) return;
    const n = Number(el.value);
    if (el.value !== '' && !(n >= 1 && n <= 100)) return;
    el.defaultValue = el.value;
    const res = await window.api.updateGame({ appid: shown.appid, rating: el.value });
    if (res && res.ok) { await PP.refreshLibrary(); PP.render(); }
  }

  async function close() {
    const cur = shown;
    if (!cur) return;
    await saveRating();
    if (shown !== cur) return; // closed twice
    const box = $('celebrate');
    if (box.open) box.close();
    box.innerHTML = '';
    shown = null; running = false;
    store();
    setTimeout(showNext, 300);
  }

  async function setTier(k) {
    const id = Number(shown.appid), y = shownYear;
    const tl = await window.api.tierLists();
    const cur = (tl && tl.lists && tl.lists[y]) || {};
    const was = (cur[k] || []).map(Number).includes(id);
    const next = {};
    for (const x of TIERS) next[x] = (cur[x] || []).map(Number).filter(a => a !== id);
    if (!was) next[k].push(id); // pressing the same row again takes it out
    const res = await window.api.setTierList(y, next);
    if (!res || !res.ok) { PP.toast(t('sync.err.unexpected'), 'error'); return; }
    $('celebrate').querySelectorAll('[data-celebrate-tier]').forEach(b => b.setAttribute('aria-pressed', String(!was && b.dataset.celebrateTier === k)));
    if (PP.state.view === 'tierlist') PP.render();
  }

  /** Saves the image of one platinum (from the celebration or its sheet). */
  async function sharePlatinum(appid, btn) {
    if (btn) btn.disabled = true;
    PP.toast(t('showcase.exporting'), 'info', 2500);
    try {
      const res = await window.api.exportPlatinum(appid, {
        locale: PP.locale(), number: t('plat.no', { n: '{n}' }), hours: t('showcase.hours'), days: t('showcase.days'),
        achievements: t('showcase.achievements'), rating: t('share.rating'), rarest: t('showcase.rarest')
      });
      if (res && res.ok) PP.toast(t('showcase.exported', { path: res.filePath }), 'ok', 6000);
      else if (res && !res.canceled) PP.toast(t('sync.err.unexpected'), 'error');
    } finally { if (btn) btn.disabled = false; }
  }

  // The same 100% can arrive twice (two refreshes in a row): celebrate it once.
  const recent = new Map();
  function celebrate(items) {
    const now = Date.now();
    for (const it of items || []) {
      if (!it || !it.appid) continue;
      if (now - (recent.get(it.appid) || 0) < 120000) continue;
      recent.set(it.appid, now);
      queue.push({ appid: Number(it.appid), name: it.name || '', again: !!it.again });
    }
    store();
    showNext();
  }

  function bind() {
    const box = $('celebrate');
    box.addEventListener('click', async (e) => {
      if (!shown) return;
      const id = shown.appid;
      if (e.target === box || e.target.closest('[data-celebrate-close]')) { e.preventDefault(); close(); return; }
      const tier = e.target.closest('[data-celebrate-tier]');
      if (tier) { setTier(tier.dataset.celebrateTier); return; }
      const sh = e.target.closest('[data-celebrate-share]');
      if (sh) { await saveRating(); sharePlatinum(id, sh); return; }
      if (e.target.closest('[data-celebrate-sheet]')) { await close(); PP.openEditor(id); }
    });
    box.addEventListener('change', (e) => { e.stopPropagation(); if (e.target.id === 'celebrateRating') saveRating(); });
    box.addEventListener('cancel', (e) => { e.preventDefault(); close(); }); // Esc: save the rating too
    box.addEventListener('close', () => { if (shown) close(); });
    document.addEventListener('visibilitychange', showNext);
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '[]');
      for (const it of Array.isArray(saved) ? saved : []) if (it && Number(it.appid) > 0) queue.push({ appid: Number(it.appid), name: String(it.name || ''), again: !!it.again });
    } catch {}
    if (queue.length) setTimeout(() => { for (let i = queue.length - 1; i >= 0; i--) if (!PP.gameById(queue[i].appid)) queue.splice(i, 1); store(); showNext(); }, 1500);
  }

  Object.assign(PP, { celebrate, sharePlatinum, bindCelebrate: bind });
})(window.PP);
