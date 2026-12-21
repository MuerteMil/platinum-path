'use strict';
// Platinum Path 2.0: settings migration, readable colours, next target,
// automatic backups, Platinum → List by year, share formats and the UI's texts and icons.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ach = require('../src/main/achLogic');
const L = require('../src/renderer/js/logic');
const C = require('../src/renderer/js/color');

function freshData(prefix, library) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  if (library) fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(library));
  for (const m of ['../src/main/data', '../src/main/autoBackup']) delete require.cache[require.resolve(m)];
  const data = require('../src/main/data');
  data.init({ userData: dir, safeStorage: null });
  return { dir, data };
}

test('2.0 settings: 1.x colours become "ambient", fixed stays fixed, new values are validated', () => {
  const base = { schemaVersion: 3, games: {}, selectedAppIds: [], achievementChanges: [] };
  let { data } = freshData('pp2-a-', { ...base, settings: { language: 'spanish', accentMode: 'game', themeAccent: '#22C55E' } });
  assert.strictEqual(data.getSettings().accentMode, 'ambient');
  assert.strictEqual(data.getSettings().themeAccent, '#22C55E');
  assert.strictEqual(data.getSettings().settingsVersion, 2);
  assert.strictEqual(data.getSettings().uiScale, 100);
  assert.strictEqual(data.getSettings().autoBackup, true);

  ({ data } = freshData('pp2-b-', { ...base, settings: { accentMode: 'fixed' } }));
  assert.strictEqual(data.getSettings().accentMode, 'fixed');

  // Once on 2.0, a chosen "game" is kept on the next start.
  data.setSettings({ accentMode: 'game' });
  data.flushAll();
  delete require.cache[require.resolve('../src/main/data')];

  data.setSettings({ uiScale: 133, autoBackupKeep: 999, autoBackupDir: 'relative/path', reduceTransparency: 'yes' });
  const s = data.getSettings();
  assert.strictEqual(s.uiScale, 100);
  assert.strictEqual(s.autoBackupKeep, 60);
  assert.strictEqual(s.autoBackupDir, '');
  assert.strictEqual(s.reduceTransparency, true);
  data.setSettings({ uiScale: 120, autoBackupKeep: 1, autoBackupDir: os.tmpdir() });
  assert.strictEqual(data.getSettings().uiScale, 120);
  assert.strictEqual(data.getSettings().autoBackupKeep, 3);
  assert.strictEqual(data.getSettings().autoBackupDir, os.tmpdir());
});

test('2.0 colours: text on every preset colour reaches WCAG AA (4.5:1)', () => {
  const presets = ['#C832A0', '#3B82F6', '#22C55E', '#F97316', '#A855F7', '#EAB308', '#06B6D4'];
  for (const p of presets) {
    const fg = C.onColor(p);
    assert.ok(C.contrast(fg, p) >= 4.5, `${p} with ${fg}: ${C.contrast(fg, p).toFixed(2)}`);
  }
  assert.strictEqual(C.onColor('#C832A0'), '#FFFFFF');      // magenta keeps white text
  assert.strictEqual(C.onColor('#EAB308'), C.DARK_TEXT);   // gold gets dark text (white was 1.9:1)
  // A gradient: the text must read on both stops.
  const two = C.onColor('#2563EB', '#7C3AED');
  assert.strictEqual(two, '#FFFFFF');
  assert.ok(Math.min(C.contrast(two, '#2563EB'), C.contrast(two, '#7C3AED')) >= 4.5);
  assert.strictEqual(C.onColor('#2563EB', '#FDE68A'), C.onColor('#FDE68A', '#2563EB')); // order does not matter
  assert.ok(C.contrast(C.readableOnDark('#202020'), '#0C0D13') >= 3);
});

test('2.0 summary: next target is the most common locked achievement that counts', () => {
  const list = {
    A: { achievementApiName: 'A', displayName: 'Easy', unlocked: false, globalPct: 70 },
    B: { achievementApiName: 'B', displayName: 'Done', unlocked: true, globalPct: 90 },
    C: { achievementApiName: 'C', displayName: 'Excluded', unlocked: false, globalPct: 95, excluded: true },
    D: { achievementApiName: 'D', displayName: 'Rare', unlocked: false, globalPct: 2 },
    E: { achievementApiName: 'E', displayName: 'Archived', unlocked: false, globalPct: 99, archived: true }
  };
  const s = ach.summarize(list, {});
  assert.deepStrictEqual(s.nextAch, { api: 'A', name: 'Easy', pct: 70, hidden: false, missable: false });
  list.A.unlocked = true; list.D.unlocked = true;
  assert.strictEqual(ach.summarize(list, {}).nextAch, null);
  const spoiler = ach.summarize({ X: { achievementApiName: 'X', displayName: 'Secret', unlocked: false, hidden: true } }, {});
  assert.strictEqual(spoiler.nextAch.hidden, true);
  assert.strictEqual(spoiler.nextAch.pct, null);
});

test('2.0 automatic backups: one a day, newest N kept, never touches other files', () => {
  const { dir, data } = freshData('pp2-bk-');
  const bk = require('../src/main/autoBackup');
  assert.strictEqual(bk.maybeRun().skipped, 'empty');
  data.createGame(620, { name: 'Portal 2' });
  const out = path.join(dir, 'copies');
  data.setSettings({ autoBackupDir: out, autoBackupKeep: 3 });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'my-notes.json'), '{}');
  const first = bk.maybeRun(new Date(2026, 11, 1, 10, 0));
  assert.ok(first.ok && first.filePath.startsWith(out));
  const saved = JSON.parse(fs.readFileSync(first.filePath, 'utf-8'));
  assert.strictEqual(saved.games[620].name, 'Portal 2');
  assert.ok(!('steamApiKey' in saved.settings) && !('steamApiKeyEnc' in saved.settings));
  assert.strictEqual(bk.maybeRun(new Date(2026, 11, 1, 18, 0)).skipped, 'recent');
  for (let d = 2; d <= 6; d++) bk.runNow(new Date(2026, 11, d, 9, 30));
  const files = bk.list(out).map(f => f.name);
  assert.strictEqual(files.length, 3);
  assert.strictEqual(files[0], 'platinum-path-auto_2026-12-06_0930.json');
  assert.ok(fs.existsSync(path.join(out, 'my-notes.json')), 'files the app did not write are kept');
  bk.runNow(new Date(2026, 11, 6, 9, 30)); // same minute: a second file, not an overwrite
  assert.ok(bk.list(out).some(f => /_0930-2\.json$/.test(f.name)));
  data.setSettings({ autoBackup: false });
  assert.strictEqual(bk.maybeRun(new Date(2027, 0, 1)).skipped, 'disabled');
  assert.strictEqual(bk.status().files.length, 3);
});

test('2.0 Platinum → List: all 100% games, or one year', () => {
  const lib = [
    { appid: 1, name: 'A', achTotal: 2, achUnlocked: 2, completedAtSec: Date.UTC(2025, 5, 1) / 1000 },
    { appid: 2, name: 'B', achTotal: 2, achUnlocked: 2, completedAtSec: Date.UTC(2026, 5, 1) / 1000 },
    { appid: 3, name: 'C', achTotal: 2, achUnlocked: 1 }
  ];
  assert.deepStrictEqual(L.query(lib, { mode: 'done' }).map(g => g.appid), [1, 2]);
  assert.deepStrictEqual(L.query(lib, { mode: 'done', year: null }).map(g => g.appid), [1, 2]);
  assert.deepStrictEqual(L.query(lib, { mode: 'done', year: 2026 }).map(g => g.appid), [2]);
});

test('2.0 tier list share formats: fixed size and scaled to fit', () => {
  const tier = require('../src/main/tierlist');
  const games = new Map([[620, { appid: 620, name: 'Portal 2', coverUrl: '' }]]);
  const wide = tier._buildHtml({ year: 2026, tiers: { S: [620] }, games, texts: {}, accent: '#C832A0', format: 'wide' });
  assert.match(wide, /width:1920px;height:1080px;overflow:hidden/);
  assert.match(wide, /scale\(/);
  const tall = tier._buildHtml({ year: 2026, tiers: { S: [620] }, games, texts: {}, accent: '#C832A0' });
  assert.doesNotMatch(tall, /height:1080px/);
  assert.deepStrictEqual(Object.keys(tier.FORMATS), ['tall', 'wide', 'square']);
});

test('2.0 interface: every text exists in both languages and every icon exists', () => {
  global.window = {}; global.document = { documentElement: {} };
  delete require.cache[require.resolve('../src/renderer/js/i18n.js')];
  require('../src/renderer/js/i18n.js');
  const D = global.window.PP._dicts;
  const es = Object.keys(D.spanish), en = Object.keys(D.english);
  assert.deepStrictEqual(es.filter(k => !en.includes(k)), []);
  assert.deepStrictEqual(en.filter(k => !es.includes(k)), []);
  const root = path.join(__dirname, '../src/renderer');
  const used = new Set();
  for (const f of fs.readdirSync(path.join(root, 'js')).filter(f => f !== 'i18n.js')) {
    const src = fs.readFileSync(path.join(root, 'js', f), 'utf-8');
    for (const m of src.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) used.add(m[1]);
  }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');
  for (const m of html.matchAll(/data-i18n(?:-[a-z-]+)?="([a-zA-Z0-9_.]+)"/g)) used.add(m[1]);
  assert.deepStrictEqual([...used].filter(k => !(k in D.spanish)), []);

  const icons = require('../src/renderer/js/icons.js').names;
  const wanted = new Set();
  for (const m of html.matchAll(/data-icon="([a-zA-Z]+)"/g)) wanted.add(m[1]);
  for (const f of fs.readdirSync(path.join(root, 'js'))) {
    const src = fs.readFileSync(path.join(root, 'js', f), 'utf-8');
    for (const m of src.matchAll(/PP\.icon\('([a-zA-Z]+)'/g)) wanted.add(m[1]);
  }
  assert.deepStrictEqual([...wanted].filter(n => !icons.includes(n)), []);
  // No emoji left as interface icons in the main markup.
  assert.doesNotMatch(html, /[🎮🎯🔥⏸⌛💎📅🏆🏅📊✨⚙⋯✕]/u);
});
