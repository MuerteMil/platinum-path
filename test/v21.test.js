'use strict';
// Platinum Path 2.1: next platinum, yearly pace, numbering, records, and the fixes of the review.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ach = require('../src/main/achLogic');
const L = require('../src/renderer/js/logic');
const sec = (...a) => Math.floor(new Date(...a).getTime() / 1000);

test('next target: missable first, broken or bugged ones last', () => {
  const a = (api, pct, x = {}) => [api, { achievementApiName: api, displayName: api, unlocked: false, globalPct: pct, ...x }];
  const s = (...l) => ach.summarize(Object.fromEntries(l), {});
  assert.strictEqual(s(a('common', 80), a('miss', 10, { tags: ['missable'] })).nextAch.api, 'miss');
  assert.strictEqual(s(a('common', 80), a('miss', 10, { tags: ['missable'] })).nextAch.missable, true);
  assert.strictEqual(s(a('bug', 80, { tags: ['bugged'] }), a('ok', 5)).nextAch.api, 'ok');
  assert.strictEqual(s(a('zero', 0), a('ok', 0.3)).nextAch.api, 'ok');
  assert.strictEqual(s(a('zero', 0)).nextAch.api, 'zero'); // nothing else left
  const r = s(a('zero', 0), a('ok', 0.3), a('m', 9, { missable: true }), a('out', 9, { missable: true, excluded: true }));
  assert.deepStrictEqual([r.missableLeft, r.suspectLeft, r.hardestLeftPct], [1, 1, 0.3]);
});

test('the 100% date comes from what counts, and goes away if it was only by leaving achievements out', () => {
  const list = {
    A: { achievementApiName: 'A', unlocked: true, unlockTimeSec: 100 },
    B: { achievementApiName: 'B', unlocked: true, unlockTimeSec: 900, excluded: true }
  };
  const s = ach.summarize(list, {});
  assert.strictEqual(s.lastCountedSec, 100);
  assert.strictEqual(s.lastUnlockTimeSec, 900);
  assert.strictEqual(ach.completionUpdate({ achTotal: 1, achUnlocked: 0 }, s, 5e6).completedAtSec, 100);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp21-'));
  for (const m of ['data', 'sync', 'showcase']) delete require.cache[require.resolve(`../src/main/${m}`)];
  const data = require('../src/main/data');
  const sync = require('../src/main/sync');
  const showcase = require('../src/main/showcase');
  data.init({ userData: dir, safeStorage: null });
  data.createGame(1, { name: 'One', achTotal: 2, achUnlocked: 1 });
  data.setAchGame(1, { meta: {}, list: {
    A: { achievementApiName: 'A', displayName: 'A', unlocked: true, unlockTimeSec: 86400, globalPct: 40 },
    B: { achievementApiName: 'B', displayName: 'Broken', unlocked: false, globalPct: 0 }
  } });
  data.updateAchievementUserData(1, 'B', { excluded: true });
  assert.strictEqual(sync.recompute(1, { countingChanged: true }).completedAtSec, 86400);
  // Showcase: the rarest is one the player has, never the broken one that was left out
  assert.strictEqual(showcase.collect()[0].rarest.name, 'A');
  assert.strictEqual(showcase.collect()[0].no, 1);
  data.updateAchievementUserData(1, 'B', { excluded: false });
  const back = sync.recompute(1, { countingChanged: true });
  assert.strictEqual(back.completedAtSec, null);
  assert.strictEqual(L.isLost(back), false);

  // A DLC finished a year later does not change how long the platinum took
  data.createGame(2, { name: 'Two', achTotal: 3, achUnlocked: 3, completedAtSec: 86400 * 11 });
  data.setAchGame(2, { meta: {}, list: {
    A: { achievementApiName: 'A', unlocked: true, unlockTimeSec: 86400 }, B: { achievementApiName: 'B', unlocked: true, unlockTimeSec: 86400 * 11 },
    C: { achievementApiName: 'C', unlocked: true, unlockTimeSec: 86400 * 400 } } });
  assert.strictEqual(showcase.collect().find(g => g.appid === 2).days, 10);
});

test('"no stats" is only what Steam says is "no stats"', async () => {
  const steam = require('../src/main/steam');
  const answer = (status, body) => steam._setFetch(async () => ({ ok: status < 400, status, json: async () => body }));
  const call = () => steam.getPlayerAchievements({ key: 'k', steamId: '1', appid: 1 });
  try {
    answer(400, { playerstats: { error: 'Requested app has no stats', success: false } });
    assert.strictEqual((await call()).noStats, true);
    answer(400, { playerstats: { error: 'Internal problem', success: false } });
    await assert.rejects(call(), { kind: 'http' });
    answer(200, { playerstats: { error: 'Something else', success: false } });
    await assert.rejects(call(), { kind: 'http' });
    answer(200, { playerstats: { error: 'Profile is not public', success: false } });
    await assert.rejects(call(), { kind: 'private' });
    answer(200, { response: { achievements: [{ internal_name: 'H', hidden: true, localized_desc: ' Beat the boss ' }, { internal_name: 'V', localized_desc: 'x' }] } });
    const s = await steam.getAchievementSets({ appid: 1 });
    assert.strictEqual(s.achievements.H.desc, 'Beat the boss');
    assert.ok(!('desc' in s.achievements.V));
  } finally { steam._setFetch((...args) => fetch(...args)); }
});

test('streaks survive the clock change, and one huge day does not flatten the heatmap', () => {
  const tz = process.env.TZ; process.env.TZ = 'Europe/Madrid';
  try {
    const days = [27, 28, 29, 30, 31].map(d => ({ t: sec(2026, 2, d, 12), appid: 1 })); // 29 Mar 2026: 23 hours
    assert.strictEqual(L.buildStats(days, [], new Date(2026, 3, 2)).streak.longest, 5);
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
  const many = [];
  for (let d = 1; d <= 28; d++) for (let i = 0; i < 4; i++) many.push({ t: sec(2026, 1, d, 12), appid: 1 });
  for (let i = 0; i < 60; i++) many.push({ t: sec(2026, 2, 5, 12), appid: 1 });
  const s = L.buildStats(many, [], new Date(2026, 2, 6));
  assert.strictEqual(s.maxDay, 60);
  assert.strictEqual(s.scale, 4);
});

test('search ignores accents and trademarks', () => {
  const lib = [{ appid: 1, name: 'Pokémon™ Champions' }, { appid: 2, name: 'Hades' }];
  assert.deepStrictEqual(L.query(lib, { term: 'pokemon champ' }).map(g => g.appid), [1]);
  assert.deepStrictEqual(L.query(lib, { term: 'HÁDES' }).map(g => g.appid), [2]);
});

test('platinums: numbered by date, sorted by date, milestones and lost ones', () => {
  const lib = Array.from({ length: 12 }, (_, i) => ({ appid: i + 1, name: `G${i + 1}`, achTotal: 5, achUnlocked: 5, completedAtSec: 1000 - i }));
  lib.push({ appid: 99, name: 'Lost', achTotal: 8, achUnlocked: 5, completedAtSec: 5 });
  const n = L.platinumNumbers(lib);
  assert.strictEqual(n.get(12), 1);
  assert.strictEqual(n.get(1), 12);
  assert.strictEqual(n.has(99), false);
  assert.deepStrictEqual(L.milestones(lib).map(m => m.no), [10, 1]);
  assert.strictEqual(L.nextMilestone(12), 25);
  assert.strictEqual(L.nextMilestone(0), 1);
  assert.strictEqual(L.nextMilestone(100), 150);
  assert.strictEqual(L.isLost(lib[12]), true);
  assert.deepStrictEqual(L.query(lib, { mode: 'done', sort: 'done-desc' }).map(g => g.appid).slice(0, 2), [1, 2]);
  assert.strictEqual(L.query(lib, { sort: 'done-asc' }).at(-1).appid, 99); // without the value: last
});

test('yearly pace', () => {
  const lib = Array.from({ length: 12 }, (_, i) => ({ appid: i, achTotal: 1, achUnlocked: 1, completedAtSec: sec(2026, 2, 3, 12) }));
  const p = L.goalPace(lib, 20, new Date(2026, 11, 21, 21));
  assert.deepStrictEqual([p.done, p.left, p.daysLeft, p.projected], [12, 8, 11, 12]);
  const half = L.goalPace(lib, 20, new Date(2026, 6, 2, 9));
  assert.strictEqual(half.projected, 24);
  assert.strictEqual(L.goalPace(lib, 12, new Date(2026, 6, 2)).everyDays, null);
});

test('next platinum: effort, not just percentage; on-hold games and finished ones stay out', () => {
  const now = new Date(2026, 11, 21);
  const g = (appid, name, u, t, x = {}) => ({ appid, name, achUnlocked: u, achTotal: t, ...x });
  const lib = [
    g(1, 'Almost', 28, 30, { hardestLeftPct: 25, hours: 20, hltb: { comp100: 22 } }),
    g(2, 'Endless', 600, 641, { hardestLeftPct: 0.4, hours: 300, hltb: { comp100: 900 } }),
    g(3, 'Short', 0, 10, { hardestLeftPct: 40, hours: 0, hltb: { comp100: 1.5 } }),
    g(4, 'On hold', 9, 10, { status: 'paused' }),
    g(5, 'Done', 5, 5),
    g(6, 'No achievements', 0, 0),
    g(7, 'Past HLTB', 5, 10, { hardestLeftPct: 10, hours: 80, hltb: { comp100: 40 } })
  ];
  const ids = (mood) => L.nextPlatinums(lib, { mood, now }).map(i => i.game.appid);
  assert.strictEqual(ids('near').includes(4), false);
  assert.strictEqual(ids('near').length, 4);
  assert.strictEqual(ids('near').at(-1), 2);
  assert.deepStrictEqual(ids('short').slice(0, 2), [3, 1]);
  assert.strictEqual(ids('easy')[0], 3);
  assert.strictEqual(ids('hard')[0], 2);
  const over = L.nextPlatinums(lib, { now }).find(i => i.game.appid === 7);
  assert.strictEqual(over.over, true);
  // playing it puts it first
  const two = [g(1, 'A', 5, 10, { hardestLeftPct: 20 }), g(2, 'B', 5, 10, { hardestLeftPct: 20, status: 'in_progress' })];
  assert.strictEqual(L.nextPlatinums(two, { now })[0].game.appid, 2);
  // left halfway: a third done, two months without playing
  const old = sec(2026, 5, 1);
  assert.deepStrictEqual(L.stalled([g(1, 'A', 5, 10, { lastPlayedSec: old }), g(2, 'B', 1, 10, { lastPlayedSec: old }), g(3, 'C', 5, 10, { lastPlayedSec: sec(2026, 11, 1) })], now).map(x => x.appid), [1]);
});

test('records leave out broken values, and long showcases use more columns', () => {
  const r = L.records([
    { appid: 1, hours: 0, achTotal: 12, rarest: { pct: 0 } },
    { appid: 2, hours: 3, achTotal: 10, rarest: { pct: 2 } },
    { appid: 3, hours: 200, achTotal: 100, rarest: { pct: 0.4 } }
  ]);
  assert.deepStrictEqual(Object.fromEntries(r.map(x => [x.key, x.game.appid])), { rarest: 3, fastest: 2, longest: 3, most: 3 });
  const { columnsFor } = require('../src/main/showcase');
  assert.deepStrictEqual([1, 3, 30, 67].map(columnsFor), [2, 3, 4, 6]);
  for (const n of [190, 400, 1000]) assert.ok(200 + Math.ceil(n / columnsFor(n)) * 330 <= 15000);
});

test('texts: plurals, and every generated key exists', () => {
  global.window = {}; global.document = { documentElement: {} };
  delete require.cache[require.resolve('../src/renderer/js/i18n.js')];
  require('../src/renderer/js/i18n.js');
  const PP = global.window.PP;
  PP.setLang('spanish');
  assert.strictEqual(PP.t('card.left', { n: 1 }), 'falta 1');
  assert.strictEqual(PP.t('card.left', { n: 3 }), 'faltan 3');
  assert.strictEqual(PP.t('plan.milestoneText', { n: 8, m: 75 }), 'Te faltan 8 para tus 75 platinos.');
  assert.strictEqual(PP.t('plan.milestoneText', { n: 1, m: 1 }), 'Te falta 1 para tu primer platino.');
  assert.strictEqual(PP.t('stats.gamesDone', { n: 1 }), '1 juego al 100%');
  const D = PP._dicts;
  for (const lang of Object.keys(D)) {
    const keys = ['near', 'short', 'easy', 'hard'].flatMap(m => [`plan.${m}`, `plan.moodHint.${m}`])
      .concat(['rarest', 'fastest', 'longest', 'most'].map(k => `stats.rec.${k}`), ['almost', 'done', 'todo'].map(k => `empty.${k}`));
    assert.deepStrictEqual(keys.filter(k => !(k in D[lang])), []);
    assert.deepStrictEqual(Object.entries(D[lang]).filter(([, v]) => /\(s\)/.test(v)).map(([k]) => k), []);
  }
});

test('backups from 1.x: "game" colours come in as "ambient", as when updating', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp21b-'));
  delete require.cache[require.resolve('../src/main/data')];
  const data = require('../src/main/data');
  data.init({ userData: dir, safeStorage: null });
  data.parseBackup({ version: 3, games: { 1: { name: 'A' } }, settings: { accentMode: 'game' } }).apply();
  assert.strictEqual(data.getSettings().accentMode, 'ambient');
  data.parseBackup({ version: 3, games: { 1: { name: 'A' } }, settings: { accentMode: 'game', settingsVersion: 2 } }).apply();
  assert.strictEqual(data.getSettings().accentMode, 'game');
});
