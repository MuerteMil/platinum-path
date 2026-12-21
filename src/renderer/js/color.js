(function (root) {
  'use strict';
  // Colour maths shared by the themes (2.0). Pure functions, tested in Node.
  // Rule: text on a coloured button must reach WCAG AA (4.5:1). White text is kept when it
  // reaches it; otherwise the text turns near-black, so light accents (gold, green, cyan…)
  // stay bright instead of being darkened into mud.

  const DARK_TEXT = '#14161C';
  const LIGHT_TEXT = '#FFFFFF';
  const AA = 4.5;

  function hexToRgb(hex) {
    const h = String(hex || '').replace('#', '').trim();
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  }
  function rgbToHex(rgb) { return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase(); }

  function luminance(rgb) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function contrast(a, b) {
    const la = luminance(Array.isArray(a) ? a : hexToRgb(a));
    const lb = luminance(Array.isArray(b) ? b : hexToRgb(b));
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  /**
   * Text colour for a fill made of one or more colours (a gradient's stops): white if it
   * reads at 4.5:1 on every stop, otherwise near-black if that does, otherwise whichever
   * reads better on the worst stop.
   */
  function onColor(...hexes) {
    const stops = hexes.flat().map(hexToRgb).filter(Boolean);
    if (!stops.length) return LIGHT_TEXT;
    const worst = (text) => Math.min(...stops.map(s => contrast(text, s)));
    const w = worst(LIGHT_TEXT), d = worst(DARK_TEXT);
    if (w >= AA) return LIGHT_TEXT;
    if (d >= AA) return DARK_TEXT;
    return w >= d ? LIGHT_TEXT : DARK_TEXT;
  }

  /** A colour lightened until it reads (3:1, the WCAG minimum for UI parts) on a dark background. */
  function readableOnDark(hex, bg = '#0C0D13', min = 3) {
    let rgb = hexToRgb(hex);
    if (!rgb) return hex;
    for (let i = 0; i < 20 && contrast(rgb, bg) < min; i++) rgb = rgb.map(v => v + (255 - v) * 0.12);
    return rgbToHex(rgb);
  }

  const api = { hexToRgb, rgbToHex, luminance, contrast, onColor, readableOnDark, DARK_TEXT, LIGHT_TEXT, AA };
  root.PP = root.PP || {};
  root.PP.color = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
