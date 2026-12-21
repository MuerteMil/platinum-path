(function (PP) {
  'use strict';
  // "Glass" look (inspired by the Glass Dusk Steam theme): smoked glass over the blurred art of
  // the game in view, and two accent colours taken from that art. Each game keeps its own pair.
  const { $ } = PP;
  const CACHE_KEY = 'pp.accents.v1';
  const LAST_KEY = 'pp.lastArtGame';
  const MAX_CACHED = 400;
  const CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';

  let palettes = {};          // appid -> [hex1, hex2] | 0 (art without colour)
  let focusId = null;         // game whose sheet is open
  let shownId = null;         // game whose art is behind the glass
  let artSeq = 0;
  const pending = new Map();  // appid -> Promise of a palette

  try { palettes = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch { palettes = {}; }
  function savePalettes() {
    const ids = Object.keys(palettes);
    if (ids.length > MAX_CACHED) for (const id of ids.slice(0, ids.length - MAX_CACHED)) delete palettes[id];
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(palettes)); } catch {}
  }

  const settings = () => (PP.state && PP.state.settings) || {};
  const isGlass = () => settings().appearance !== 'classic';
  // 2.0: 'ambient' (default) = the game's colours tint only the background, edges, bars and glows;
  // 'game' = also buttons and the open view (1.7); 'fixed' = the chosen colour everywhere.
  const mode = () => (['ambient', 'game', 'fixed'].includes(settings().accentMode) ? settings().accentMode : 'ambient');
  const fromArt = () => mode() !== 'fixed';

  // ---------- colour ----------
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return [h, max ? d / max : 0, max];
  }
  function hslToRgb(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [r, g, b].map(v => Math.round((v + m) * 255));
  }
  const lum = (rgb) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  };
  const hex = (rgb) => '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

  /**
   * Two colours from a picture: its strongest hue, and the next strongest one 26°–50° away
   * (or that hue turned 34° when there is none), both at the same lightness, dark enough for
   * white text. null when the picture has no real colour.
   */
  function paletteFromImage(img) {
    const W = 64, H = 32;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;
    const BINS = 36;
    const weight = new Float64Array(BINS), sat = new Float64Array(BINS);
    let total = 0;
    for (let i = 0; i < px.length; i += 4) {
      const [h, s, v] = rgbToHsv(px[i], px[i + 1], px[i + 2]);
      if (v < 0.2 || s < 0.25) continue;
      const w = s * s * Math.pow(v, 1.2);
      const b = Math.floor(h / 10) % BINS;
      weight[b] += w; sat[b] += s * w; total += w;
    }
    if (total < 6) return null;
    const smooth = Array.from(weight, (w, i) => w + 0.5 * (weight[(i + 1) % BINS] + weight[(i + BINS - 1) % BINS]));
    let b1 = 0;
    for (let i = 1; i < BINS; i++) if (smooth[i] > smooth[b1]) b1 = i;
    const h1 = b1 * 10 + 5;
    let b2 = -1;
    for (let i = 0; i < BINS; i++) {
      const gap = hueGap(i * 10 + 5, h1);
      if (gap >= 26 && gap <= 50 && smooth[i] > 0.12 * smooth[b1] && (b2 < 0 || smooth[i] > smooth[b2])) b2 = i;
    }
    let h2;
    if (b2 >= 0) h2 = b2 * 10 + 5;
    else {
      const up = smooth[(b1 + 3) % BINS], down = smooth[(b1 + BINS - 3) % BINS];
      h2 = (h1 + (up >= down ? 34 : -34) + 360) % 360;
    }
    const s = Math.min(0.85, Math.max(0.5, (weight[b1] ? sat[b1] / weight[b1] : 0.6) * 1.05));
    // Same lightness for both, the highest at which white text still reads on either.
    let l = 0.62;
    while (l > 0.3 && Math.min(1.05 / (lum(hslToRgb(h1, s, l)) + 0.05), 1.05 / (lum(hslToRgb(h2, s, l)) + 0.05)) < 3.4) l -= 0.02;
    return [hex(hslToRgb(h1, s, l)), hex(hslToRgb(h2, s, l))];
  }

  const loadImage = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

  function coverOf(g) { return (g && g.coverUrl) || `${CDN}/${g ? g.appid : 0}/header.jpg`; }

  /** The game's two colours (cached). Works from its cover, read through the main process. */
  function paletteFor(appid) {
    const id = Number(appid);
    if (id in palettes) return Promise.resolve(palettes[id] || null);
    if (pending.has(id)) return pending.get(id);
    const g = PP.gameById(id);
    if (!g) return Promise.resolve(null);
    const p = (async () => {
      try {
        const dataUrl = await window.api.artImage(coverOf(g));
        if (!dataUrl || typeof dataUrl !== 'string') return null;
        const pal = paletteFromImage(await loadImage(dataUrl));
        palettes[id] = pal || 0;
        savePalettes();
        return pal;
      } catch {
        return null;
      } finally {
        pending.delete(id);
      }
    })();
    pending.set(id, p);
    return p;
  }

  const toRgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(',');
  const root = () => document.documentElement;
  function setVars(prefix, a, b) {
    const r = root();
    r.style.setProperty(`--${prefix}`, a);
    r.style.setProperty(`--${prefix}-rgb`, toRgb(a));
    r.style.setProperty(`--${prefix}-2`, b);
    r.style.setProperty(`--${prefix}-2-rgb`, toRgb(b));
  }
  /** Text colour on the action colour (white or near-black, WCAG AA on both gradient stops). */
  function setOnAccent() {
    const cs = getComputedStyle(root());
    const a = cs.getPropertyValue('--accent').trim(), b = cs.getPropertyValue('--accent-2').trim() || a;
    root().style.setProperty('--on-accent', PP.color.onColor(a, b));
  }
  /** Fixed colour (Settings → colour), normalised to #RRGGBB. */
  function fixedColour() {
    const h = String(settings().themeAccent || '#C832A0').toUpperCase();
    return /^#[0-9A-F]{6}$/.test(h) ? h : '#C832A0';
  }

  /**
   * Applies the colours. `pair` = the game's two colours (or null when there is no game in view
   * or its art has no colour).
   *   fixed:   action = ambient = fixed colour
   *   ambient: action = fixed colour; ambient = the game's pair
   *   game:    action = ambient = the game's pair (1.7 behaviour)
   */
  function setAccent(pair) {
    const fixed = fixedColour();
    const m = mode();
    const game = pair && fromArt() ? pair : null;
    if (m === 'game' && game) setVars('accent', game[0], game[1]);
    else setVars('accent', fixed, fixed);
    if (game) setVars('amb', game[0], game[1]);
    else setVars('amb', fixed, fixed);
    setOnAccent();
  }

  // ---------- the art behind the glass ----------
  function artLayer() {
    let el = $('ppArt');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ppArt';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<i></i><i></i>';
      document.body.prepend(el);
    }
    return el;
  }

  async function showArt(g) {
    const layer = artLayer();
    const seq = ++artSeq;
    if (!g) { layer.querySelectorAll('i').forEach(i => i.classList.remove('on')); return; }
    const candidates = [`${CDN}/${g.appid}/library_hero.jpg`, g.heroUrl, coverOf(g)].filter(Boolean);
    let src = null;
    for (const url of candidates) {
      try { await loadImage(url); src = url; break; } catch {}
      if (seq !== artSeq) return;
    }
    if (seq !== artSeq || !src) return;
    const [a, b] = layer.querySelectorAll('i');
    const next = a.classList.contains('on') ? b : a;
    const prev = next === a ? b : a;
    next.style.backgroundImage = `url("${src.replace(/"/g, '%22')}")`;
    next.classList.add('on');
    prev.classList.remove('on');
  }

  /** The game in view: its open sheet, else the one being played, else the last one opened. */
  function gameInView() {
    const lib = (PP.state && PP.state.library) || [];
    const byId = (id) => id ? lib.find(x => Number(x.appid) === Number(id)) : null;
    let last = null;
    try { last = Number(localStorage.getItem(LAST_KEY)) || null; } catch {}
    const np = PP.state && PP.state.nowPlaying;
    return byId(focusId) || byId(np && np.appid) || byId(last)
      || lib.slice().sort((x, y) => (Number(y.lastUnlockTimeSec) || 0) - (Number(x.lastUnlockTimeSec) || 0))[0] || null;
  }

  async function refresh() {
    const r = root();
    r.classList.toggle('glass', isGlass());
    // Reduced transparency: the setting, or the system's own preference (CSS handles that one too).
    r.classList.toggle('solid', !!settings().reduceTransparency);
    if (!isGlass()) {
      shownId = null;
      PP.applyTheme(settings().themeAccent);
      const el = $('ppArt'); if (el) el.remove();
      return;
    }
    const g = gameInView();
    const id = g ? Number(g.appid) : null;
    if (id !== shownId) { shownId = id; showArt(g); }
    if (!fromArt() || !g) { setAccent(null); return; }
    const pal = await paletteFor(id);
    if (shownId === id) setAccent(pal);
  }

  function focus(appid) {
    focusId = appid ? Number(appid) : null;
    if (focusId) { try { localStorage.setItem(LAST_KEY, String(focusId)); } catch {} }
    refresh();
  }

  // Each card wears its own game's colours under the pointer.
  let hoverTimer = null;
  function onOver(e) {
    if (!isGlass()) return;
    const el = e.target.closest('.card[data-appid], tr[data-appid]');
    if (!el || el.dataset.own) return;
    const id = Number(el.dataset.appid);
    const apply = (pal) => {
      el.dataset.own = pal ? '1' : '0';
      if (pal) { el.style.setProperty('--own-rgb', toRgb(pal[0])); el.style.setProperty('--own2-rgb', toRgb(pal[1])); }
    };
    if (id in palettes) { apply(palettes[id] || null); return; }
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => paletteFor(id).then(apply), 180);
  }

  function bind() {
    document.addEventListener('pointerover', onOver);
    $('editModal').addEventListener('close', () => focus(null));
  }

  PP.glass = { refresh, focus, paletteFor, paletteFromImage, setAccent, mode };
  PP.bindGlass = bind;
})(window.PP);
