'use strict';
// "Vitrina de platinos": data for completed games and PNG export.

const fs = require('fs');
const data = require('./data');
const { htmlToPng, COVER_FALLBACK_JS } = require('./render');
const { countingRules, exclusionReason } = require('./achLogic');

const DAY = 86400;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function effectiveHours(g) {
  const mh = Number(g.manualHours);
  return mh > 0 ? mh : (Number(g.hours) || 0);
}

function fileToDataUri(p) {
  try {
    const buf = fs.readFileSync(p);
    const isPng = buf[0] === 0x89 && buf[1] === 0x50;
    return `data:image/${isPng ? 'png' : 'jpeg'};base64,${buf.toString('base64')}`;
  } catch { return ''; }
}

/** Completed games with their numbers, newest first. */
function collect() {
  const out = [];
  for (const g of Object.values(data.getGames())) {
    const total = Number(g.achTotal) || 0;
    if (!(total > 0 && Number(g.achUnlocked) >= total)) continue;
    // Only what counts for the 100%, and only up to the day it was finished: a DLC added
    // (and completed) a year later must not turn "in 12 days" into "in 400 days".
    const ach = data.getAchGame(g.appid) || {};
    const rules = countingRules(ach.meta || {});
    const list = Object.values(ach.list || {}).filter(a => a.unlocked && !exclusionReason(a, rules));
    const allTimes = list.filter(a => a.unlockTimeSec).map(a => a.unlockTimeSec);
    const doneAt = Number(g.completedAtSec) || (allTimes.length ? Math.max(...allTimes) : null);
    const times = allTimes.filter(x => !doneAt || x <= doneAt);
    const first = times.length ? Math.min(...times) : null;
    const last = first ? doneAt : null;
    let rarest = null;
    for (const a of list) {
      if (a.globalPct == null) continue;
      if (!rarest || a.globalPct < rarest.globalPct) rarest = a;
    }
    out.push({
      appid: g.appid,
      name: g.name || `App ${g.appid}`,
      coverUrl: g.coverUrl || '',
      completedAtSec: doneAt,
      firstUnlockSec: first,
      days: first && last ? Math.max(1, Math.ceil((last - first) / DAY)) : null,
      hours: Math.round(effectiveHours(g) * 10) / 10,
      achTotal: total,
      rating: g.rating ?? null,
      difficulty: g.difficulty ?? g.estDifficulty ?? null,
      rarest: rarest ? {
        name: rarest.displayName, pct: rarest.globalPct,
        icon: require('./steam').normalizeIconUrl(rarest.iconUrl), localIcon: rarest.localIconPath || ''
      } : null
    });
  }
  // Number of each platinum, in the order they were earned (no. 1 = the first one).
  out.sort((a, b) => ((a.completedAtSec || 0) - (b.completedAtSec || 0)) || (a.appid - b.appid));
  out.forEach((g, i) => { g.no = i + 1; });
  return out.reverse();
}

/** 4 columns, more for long showcases: nothing is cut off at the image's height limit. */
function columnsFor(n) {
  if (n <= 4) return Math.max(2, n);
  let cols = n > 40 ? 6 : 4;
  while (200 + Math.ceil(n / cols) * 330 > 15000) cols++;
  return cols;
}

function buildHtml({ games, texts, accent }) {
  const locale = texts.locale || 'es-ES';
  const date = (sec) => (sec ? new Date(sec * 1000).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const num = (n, d = 0) => Number(n || 0).toLocaleString(locale, { maximumFractionDigits: d, minimumFractionDigits: d });
  const cols = columnsFor(games.length);
  const width = 72 + cols * 290 + (cols - 1) * 16;
  const totalHours = games.reduce((a, g) => a + (g.hours || 0), 0);
  const totalAch = games.reduce((a, g) => a + (g.achTotal || 0), 0);
  const cards = games.map(g => {
    const icon = g.rarest ? (g.rarest.localIcon ? fileToDataUri(g.rarest.localIcon) : g.rarest.icon) : '';
    return `<div class="card">
      <div class="cover"><img src="${esc(g.coverUrl || `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.appid}/header.jpg`)}" data-appid="${Number(g.appid)}" data-name="${esc(g.name)}"/><span class="badge">💎 100%</span></div>
      <div class="body">
        <div class="name">${esc(g.name)}</div>
        <div class="date">${g.no ? `<b>${esc(String(texts.number || '#{n}').replace('{n}', num(g.no)))}</b> · ` : ''}${esc(date(g.completedAtSec))}</div>
        <div class="nums">
          <div><b>${num(g.hours, 1)}</b><span>${esc(texts.hours || 'h')}</span></div>
          <div><b>${g.days != null ? num(g.days) : '—'}</b><span>${esc(texts.days || 'days')}</span></div>
          <div><b>${num(g.achTotal)}</b><span>${esc(texts.achievements || 'ach.')}</span></div>
        </div>
        ${g.rarest ? `<div class="rare">${icon ? `<img src="${esc(icon)}"/>` : ''}<div><div class="rn">${esc(g.rarest.name)}</div><div class="rp">${esc(texts.rarest || 'Rarest')} · ${num(g.rarest.pct, 1)}%</div></div></div>` : ''}
      </div></div>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box} body{margin:0;background:#0e1116;color:#e3e3e8;font-family:"Segoe UI",system-ui,Arial,sans-serif;width:${width}px}
    .wrap{padding:36px;background:radial-gradient(900px 500px at 20% 0%, ${esc(accent)}33, transparent 60%)}
    h1{margin:0;font-size:30px} .sub{color:#9aa4b2;margin-top:6px;font-size:15px}
    .grid{display:grid;grid-template-columns:repeat(${cols},1fr);gap:16px;margin-top:26px}
    .card{background:#151b24;border:1px solid rgba(255,205,60,.45);border-radius:16px;overflow:hidden}
    .cover{position:relative;aspect-ratio:460/215;background:#222} .cover img{width:100%;height:100%;object-fit:cover;display:block}
    .cover.noimg{background:linear-gradient(135deg,${esc(accent)}55,#151b24)} .cover.noimg::after{content:attr(data-name);position:absolute;inset:0;display:grid;place-items:center;padding:12px;text-align:center;font-weight:800;font-size:16px;color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.6)}
    .badge{position:absolute;left:8px;bottom:8px;background:rgba(14,17,22,.85);color:#ffcd3c;border:1px solid rgba(255,205,60,.6);border-radius:999px;font-size:11px;font-weight:700;padding:3px 8px}
    .body{padding:12px} .name{font-weight:800;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis} .date{color:#9aa4b2;font-size:12px;margin-top:2px}
    .nums{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:10px} .nums div{background:#0e1116;border-radius:10px;padding:6px 8px}
    .nums b{display:block;font-size:15px} .nums span{color:#9aa4b2;font-size:10px;text-transform:uppercase}
    .rare{display:flex;gap:8px;align-items:center;margin-top:10px} .rare img{width:34px;height:34px;border-radius:6px}
    .rn{font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px} .rp{font-size:11px;color:#ffe7a3}
    .foot{margin-top:24px;color:#9aa4b2;font-size:12px;display:flex;justify-content:space-between}
  </style></head><body><div class="wrap">
    <h1>💎 ${esc(texts.title || 'Platinum showcase')}${texts.steamName ? ` · ${esc(texts.steamName)}` : ''}</h1>
    <div class="sub">${esc(texts.summary || `${num(games.length)} · ${num(totalHours)} h · ${num(totalAch)}`)}</div>
    <div class="grid">${cards}</div>
    <div class="foot"><span>Platinum Path</span><span>${esc(new Date().toLocaleDateString(locale))}</span></div>
  </div><script>${COVER_FALLBACK_JS}</script></body></html>`;
}

async function renderImage({ texts, accent, steamName }) {
  const games = collect();
  const name = steamName || (data.getProfile() || {}).personaName || '';
  const html = buildHtml({ games, texts: { ...texts, steamName: name }, accent: /^#[0-9a-f]{6}$/i.test(accent || '') ? accent : '#C832A0' });
  const cols = columnsFor(games.length);
  const width = 72 + cols * 290 + (cols - 1) * 16;
  const rows = Math.max(1, Math.ceil(games.length / cols));
  return htmlToPng(html, { width, height: 200 + rows * 330 });
}

/** One platinum as a 1200×630 card (the size chats and social networks show whole). */
function buildOneHtml({ game: g, texts, accent, steamName }) {
  const locale = texts.locale || 'es-ES';
  const num = (n, d = 0) => Number(n || 0).toLocaleString(locale, { maximumFractionDigits: d });
  const date = g.completedAtSec ? new Date(g.completedAtSec * 1000).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const cover = g.coverUrl || `https://cdn.cloudflare.steamstatic.com/steam/apps/${Number(g.appid)}/header.jpg`;
  const icon = g.rarest ? (g.rarest.localIcon ? fileToDataUri(g.rarest.localIcon) : g.rarest.icon) : '';
  const cells = [
    [num(g.hours, 1), texts.hours], [g.days != null ? num(g.days) : '—', texts.days], [num(g.achTotal), texts.achievements],
    ...(g.rating != null ? [[num(g.rating), texts.rating]] : [])
  ];
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box} html,body{margin:0;width:1200px;height:630px;overflow:hidden;background:#0a0c12;color:#eef1f8;font-family:"Segoe UI",system-ui,Arial,sans-serif}
    .bg{position:absolute;inset:-60px;filter:blur(46px) saturate(1.3) brightness(.42)} .bg img{width:100%;height:100%;object-fit:cover}
    .bg.noimg{background:linear-gradient(135deg,${esc(accent)}66,#0a0c12)}
    .wrap{position:relative;height:630px;padding:52px 56px 40px;display:flex;flex-direction:column;justify-content:space-between}
    .top{display:flex;gap:44px;align-items:center}
    .cover{width:500px;aspect-ratio:460/215;border-radius:18px;overflow:hidden;flex:none;border:2px solid rgba(255,205,60,.75);box-shadow:0 24px 60px rgba(0,0,0,.55);position:relative;background:#1a202b}
    .cover img{width:100%;height:100%;object-fit:cover;display:block} .cover.noimg::after{content:attr(data-name);position:absolute;inset:0;display:grid;place-items:center;padding:16px;text-align:center;font-weight:800;font-size:28px}
    .no{color:#ffcd3c;font-weight:800;font-size:26px} h1{margin:10px 0 10px;font-size:${g.name.length > 34 ? 36 : 46}px;line-height:1.1;letter-spacing:-.01em;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
    .date{color:#b9c0cf;font-size:21px}
    .nums{display:flex;gap:16px} .nums div{flex:1;background:rgba(10,12,18,.62);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:16px 20px}
    .nums b{display:block;font-size:38px;line-height:1.1} .nums span{color:#b9c0cf;font-size:17px}
    .rare{display:flex;gap:16px;align-items:center;font-size:19px} .rare img{width:56px;height:56px;border-radius:10px} .rare b{display:block;font-size:22px} .rare span{color:#ffe7a3}
    .foot{display:flex;justify-content:space-between;align-items:flex-end;gap:30px} .by{color:#b9c0cf;font-size:17px;white-space:nowrap}
  </style></head><body><div class="bg"><img src="${esc(cover)}" data-appid="${Number(g.appid)}"/></div><div class="wrap">
    <div class="top"><div class="cover"><img src="${esc(cover)}" data-appid="${Number(g.appid)}" data-name="${esc(g.name)}"/></div>
      <div><div class="no">💎 ${esc(String(texts.number || '#{n}').replace('{n}', num(g.no)))}</div><h1>${esc(g.name)}</h1><div class="date">${esc(date)}</div></div></div>
    <div class="nums">${cells.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l || '')}</span></div>`).join('')}</div>
    <div class="foot">${g.rarest ? `<div class="rare">${icon ? `<img src="${esc(icon)}"/>` : ''}<div><b>${esc(g.rarest.name)}</b><span>${esc(texts.rarest || '')} · ${num(g.rarest.pct, 1)} %</span></div></div>` : '<div></div>'}
      <div class="by">${steamName ? `${esc(steamName)} · ` : ''}Platinum Path</div></div>
  </div><script>${COVER_FALLBACK_JS}</script></body></html>`;
}

async function renderOne({ game, texts, accent }) {
  const html = buildOneHtml({
    game, texts: texts || {}, steamName: (data.getProfile() || {}).personaName || '',
    accent: /^#[0-9a-f]{6}$/i.test(accent || '') ? accent : '#C832A0'
  });
  return htmlToPng(html, { width: 1200, height: 630, fixed: true });
}

module.exports = { collect, renderImage, renderOne, columnsFor, _buildHtml: buildHtml, _buildOneHtml: buildOneHtml };
