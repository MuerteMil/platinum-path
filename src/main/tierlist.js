'use strict';
// Tier list of the year's 100% games: PNG export.

const data = require('./data');
const showcase = require('./showcase');
const { htmlToPng, COVER_FALLBACK_JS } = require('./render');

// The classic tier colours (S red … D green), plus blue for F.
const TIER_COLORS = { S: '#ff7f7f', A: '#ffbf7f', B: '#ffdf7f', C: '#ffff7f', D: '#bfff7f', F: '#7fbfff' };
const WIDTH = 1180;
// 2.0: share formats. 'tall' grows with the list (as before); the others have a fixed size for
// social networks, and the board is scaled down to fit when there are many games.
const FORMATS = {
  tall: { width: WIDTH, height: null },
  wide: { width: 1920, height: 1080 },   // 16:9 (X, YouTube community, Discord)
  square: { width: 1080, height: 1080 }  // 1:1 (Instagram, Mastodon)
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Completed games of that year, by appid (from the same data as the showcase). */
function gamesOfYear(year) {
  const out = new Map();
  for (const g of showcase.collect()) {
    if (g.completedAtSec && new Date(g.completedAtSec * 1000).getFullYear() === Number(year)) out.set(Number(g.appid), g);
  }
  return out;
}

function buildHtml({ year, tiers, games, texts, accent, format = 'tall' }) {
  const F = FORMATS[format] || FORMATS.tall;
  const rows = data.TIERS.map(k => {
    const list = (tiers[k] || []).map(id => games.get(Number(id))).filter(Boolean);
    const covers = list.map(g => `<div class="cv"><img src="${esc(g.coverUrl || `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.appid}/header.jpg`)}" data-appid="${Number(g.appid)}" data-name="${esc(g.name)}"/></div>`).join('');
    return `<div class="row"><div class="lbl" style="background:${TIER_COLORS[k]}">${k}</div><div class="items">${covers}</div></div>`;
  }).join('');
  const placed = data.TIERS.reduce((a, k) => a + (tiers[k] || []).filter(id => games.has(Number(id))).length, 0);
  // Fixed formats: covers as large as the image allows (by the fullest row and by the height),
  // so a short list does not leave half the picture empty. A long list is scaled down to fit.
  let cover = 180;
  if (F.height) {
    const fullest = Math.max(1, ...data.TIERS.map(k => (tiers[k] || []).filter(id => games.has(Number(id))).length));
    const byWidth = Math.floor((F.width - 72 - 96 - 12) / fullest) - 6;
    const byHeight = Math.floor(((F.height - 210) / data.TIERS.length - 14) * 460 / 215);
    cover = Math.max(150, Math.min(byWidth, byHeight, 320));
  }
  const rowH = Math.round(cover * 215 / 460) + 12;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box} body{margin:0;background:#0e1116;color:#e3e3e8;font-family:"Segoe UI",system-ui,Arial,sans-serif;width:${F.width}px${F.height ? `;height:${F.height}px;overflow:hidden` : ''}}
    body{background:radial-gradient(900px 500px at 20% 0%, ${esc(accent)}33, transparent 60%),#0e1116}
    .wrap{padding:32px 36px;width:${F.width}px;transform-origin:top center}
    h1{margin:0;font-size:30px} .sub{color:#9aa4b2;margin-top:6px;font-size:15px}
    .board{margin-top:22px;border-radius:14px;overflow:hidden;border:1px solid rgba(255,255,255,.1)}
    .row{display:flex;min-height:${Math.max(96, rowH)}px;background:#151b24} .row + .row{border-top:2px solid #0e1116}
    .lbl{width:96px;flex:none;display:grid;place-items:center;font-size:40px;font-weight:900;color:#14161c}
    .items{flex:1;display:flex;flex-wrap:wrap;gap:6px;padding:6px;align-content:flex-start}
    .cv{width:${cover}px;aspect-ratio:460/215;border-radius:8px;overflow:hidden;background:#222;position:relative}
    .cv img{width:100%;height:100%;object-fit:cover;display:block}
    .cv.noimg{background:linear-gradient(135deg,${esc(accent)}66,#151b24)} .cv.noimg::after{content:attr(data-name);position:absolute;inset:0;display:grid;place-items:center;padding:8px;text-align:center;font-weight:800;font-size:13px;color:#fff;text-shadow:0 2px 6px rgba(0,0,0,.6)}
    .foot{margin-top:18px;color:#9aa4b2;font-size:12px;display:flex;justify-content:space-between}
  </style></head><body><div class="wrap">
    <h1>💎 ${esc(texts.title || 'Tier list')} ${Number(year)}${texts.steamName ? ` · ${esc(texts.steamName)}` : ''}</h1>
    <div class="sub">${esc(texts.summary || `${placed}`)}</div>
    <div class="board">${rows}</div>
    <div class="foot"><span>Platinum Path</span><span>${esc(new Date().toLocaleDateString(texts.locale || 'es-ES'))}</span></div>
  </div><script>${COVER_FALLBACK_JS}${F.height ? `
(function () { var w = document.querySelector('.wrap'); var s = Math.min(1, ${F.height} / w.scrollHeight);
  if (s < 1) { w.style.transform = 'scale(' + s + ')'; } else { w.style.paddingTop = Math.max(32, (${F.height} - w.scrollHeight) / 2 + 32) + 'px'; } })();` : ''}</script></body></html>`;
}

async function renderImage({ year, texts = {}, accent, format = 'tall' }) {
  const F = FORMATS[format] || FORMATS.tall;
  const tiers = data.getTierLists()[Number(year)] || {};
  const games = gamesOfYear(year);
  const steamName = (data.getProfile() || {}).personaName || '';
  const html = buildHtml({
    year, tiers, games, texts: { ...texts, steamName },
    accent: /^#[0-9a-f]{6}$/i.test(accent || '') ? accent : '#C832A0',
    format
  });
  if (F.height) return htmlToPng(html, { width: F.width, height: F.height, fixed: true });
  // Starting height close to the real one (the page is then measured): 5 covers fit per row line.
  const lines = data.TIERS.reduce((a, k) => a + Math.max(1, Math.ceil((tiers[k] || []).filter(id => games.has(Number(id))).length / 5)), 0);
  return htmlToPng(html, { width: WIDTH, height: 190 + lines * 92 });
}

module.exports = { renderImage, TIER_COLORS, FORMATS, _buildHtml: buildHtml, _gamesOfYear: gamesOfYear };
