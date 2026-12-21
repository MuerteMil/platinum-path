'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ach = require('../src/main/achLogic');
const L = require('../src/renderer/js/logic');

test('estimateDifficulty uses the rarest achievement', () => {
  assert.strictEqual(ach.estimateDifficulty([]), null);
  assert.strictEqual(ach.estimateDifficulty([80, 60]), 1);
  assert.strictEqual(ach.estimateDifficulty([80, 5]), 6);
  assert.strictEqual(ach.estimateDifficulty([80, 0.1]), 10);
});

test('mergeAchievements keeps user notes, detects unlocks and removed achievements', () => {
  const prev = {
    A: { achievementApiName: 'A', unlocked: false, userNote: 'go left', missable: true, displayName: 'A' },
    OLD: { achievementApiName: 'OLD', unlocked: true, displayName: 'Old' }
  };
  const schema = [{ apiName: 'A', displayName: 'Alpha' }, { apiName: 'B', displayName: 'Beta' }];
  const player = [{ apiname: 'A', achieved: 1, unlocktime: 1700000000 }, { apiname: 'B', achieved: 0, unlocktime: 0 }];
  const { list, changes } = ach.mergeAchievements({ appid: 10, prevList: prev, schema, player, globalPct: { A: 50, B: 2 }, nowIso: 'x', firstSync: false });
  assert.strictEqual(list.A.userNote, 'go left');
  assert.strictEqual(list.A.missable, true);
  assert.strictEqual(list.A.unlocked, true);
  assert.strictEqual(list.A.displayName, 'Alpha');
  assert.strictEqual(list.OLD.preservedLocalOnly, true);
  const types = changes.map(c => `${c.changeType}:${c.achievementApiName}`).sort();
  assert.deepStrictEqual(types, ['added:B', 'removed:OLD', 'unlocked:A']);
  const s = ach.summarize(list);
  assert.strictEqual(s.achTotal, 2);
  assert.strictEqual(s.achUnlocked, 1);
  assert.strictEqual(s.estDifficulty, 7);
});

test('first sync does not flood the history', () => {
  const { changes } = ach.mergeAchievements({ appid: 1, prevList: {}, schema: [{ apiName: 'A' }], player: [{ apiname: 'A', achieved: 1, unlocktime: 5 }], nowIso: 'x', firstSync: true });
  assert.strictEqual(changes.length, 0);
});

test('completionUpdate detects new achievements after a 100%', () => {
  const prev = { achTotal: 10, achUnlocked: 10, completedAtSec: 100 };
  const out = ach.completionUpdate(prev, { achTotal: 12, achUnlocked: 10, lastUnlockTimeSec: 100 }, 5000);
  assert.deepStrictEqual(out.newAchAlert, { at: 5000, added: 2 });
  const done = ach.completionUpdate({ achTotal: 12, achUnlocked: 11, newAchAlert: { added: 2 } }, { achTotal: 12, achUnlocked: 12, lastUnlockTimeSec: 200 }, 6000);
  assert.strictEqual(done.newAchAlert, null);
  assert.strictEqual(done.completedAtSec, 200);
  assert.strictEqual(done.justCompleted, true);
  assert.strictEqual(done.regained, false);
  assert.strictEqual(ach.completionUpdate({ achTotal: 12, achUnlocked: 10, completedAtSec: 100 }, { achTotal: 12, achUnlocked: 12, lastUnlockTimeSec: 200 }, 6000).regained, true);
});

const lib = [
  { appid: 1, name: 'Celeste', achTotal: 32, achUnlocked: 32, hours: 40, completedAtSec: 1700000000, rating: 95 },
  { appid: 2, name: 'Hades', achTotal: 49, achUnlocked: 45, hours: 80, status: 'in_progress', estDifficulty: 6 },
  { appid: 3, name: 'Portal', achTotal: 0, achUnlocked: 0, hours: 0, notes: 'no achievements' },
  { appid: 4, name: 'Hollow Knight', achTotal: 63, achUnlocked: 10, hours: 20, difficulty: 9, priority: 1 }
];

test('query filters by mode, almost, difficulty and keeps games without values last', () => {
  assert.deepStrictEqual(L.query(lib, { mode: 'done' }).map(g => g.appid), [1]);
  assert.deepStrictEqual(L.query(lib, { mode: 'almost' }).map(g => g.appid), [2]);
  assert.deepStrictEqual(L.query(lib, { mode: 'in_progress' }).map(g => g.appid), [2]);
  assert.deepStrictEqual(L.query(lib, { filters: { ...L.emptyFilters(), diffRanges: ['9-10'] } }).map(g => g.appid), [4]);
  assert.deepStrictEqual(L.query(lib, { filters: { ...L.emptyFilters(), diffRanges: ['4-6'] } }).map(g => g.appid), [2]);
  assert.deepStrictEqual(L.query(lib, { sort: 'hours-desc' }).map(g => g.appid), [2, 1, 4, 3]);
  assert.deepStrictEqual(L.query(lib, { sort: 'hours-asc' }).map(g => g.appid), [4, 1, 2, 3]);
  assert.deepStrictEqual(L.query(lib, { sort: 'priority-asc' }).map(g => g.appid)[0], 4);
  assert.deepStrictEqual(L.query(lib, { sort: 'remaining-asc' }).map(g => g.appid).slice(0, 2), [2, 4]);
  assert.deepStrictEqual(L.query(lib, { term: 'hol' }).map(g => g.appid), [4]);
});

test('buildStats counts months, streaks and completions', () => {
  const now = new Date(2026, 9, 6, 12);
  const day = (d) => Math.floor(new Date(2026, 9, d, 10).getTime() / 1000);
  const unlocks = [{ t: day(4), pct: 3 }, { t: day(5), pct: 50 }, { t: day(6), pct: 20 }, { t: day(1), pct: 1 }];
  const s = L.buildStats(unlocks, lib, now);
  assert.strictEqual(s.months[11].count, 4);
  assert.strictEqual(s.streak.current, 3);
  assert.strictEqual(s.streak.longest, 3);
  assert.strictEqual(s.rarest[0].pct, 1);
  // one achievement per game in "rarest"
  const r2 = L.buildStats([{ appid: 1, t: day(4), pct: 1 }, { appid: 1, t: day(5), pct: 2 }, { appid: 2, t: day(5), pct: 3 }], lib, now).rarest;
  assert.deepStrictEqual(r2.map(r => r.pct), [1, 3]);
  // 100% per month lists the games
  const lib2 = [{ appid: 9, name: 'X', achTotal: 1, achUnlocked: 1, completedAtSec: day(3) }, { appid: 8, name: 'Old', achTotal: 1, achUnlocked: 1, completedAtSec: 1000 }];
  const md = L.buildStats([], lib2, now).monthsDone;
  assert.strictEqual(md[11].games[0].name, 'X');
  assert.strictEqual(md.reduce((a, m) => a + m.games.length, 0), 1);
  assert.strictEqual(s.days[s.days.length - 1].count, 1);
  assert.deepStrictEqual(s.years, [{ year: 2023, count: 1 }]);
});

test('data layer migrates a 1.2 library.json without losing anything', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-'));
  const old = {
    settings: { steamApiKey: 'ABC', steamId: '76561198000000000', language: 'spanish', syncMinutes: 1, themeAccent: '#3B82F6' },
    selectedAppIds: [10, 20],
    games: { 10: { appid: 10, name: 'G10', notes: 'my note', manualHours: 5, genreLocked: true, genrePrimary: 'RPG' } },
    achievements: { 10: { A: { achievementApiName: 'A', unlocked: true, unlockTimeSec: 5 } } },
    achievementChanges: [],
    lastSync: 123
  };
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(old));
  delete require.cache[require.resolve('../src/main/data')];
  const data = require('../src/main/data');
  data.init({ userData: dir, safeStorage: null });
  assert.strictEqual(data.getGame(10).notes, 'my note');
  assert.ok(data.getGame(20)); // selected id without game object gets a stub
  assert.strictEqual(data.getApiKey(), 'ABC');
  assert.strictEqual(data.getSettings().syncMinutes, 30);
  assert.strictEqual(data.getAchGame(10).list.A.unlocked, true);
  data.flushAll();
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'library.json'), 'utf-8'));
  assert.strictEqual(saved.achievements, undefined);
  assert.strictEqual(saved.schemaVersion, 3);
  assert.ok(fs.readdirSync(dir).some(f => f.startsWith('library.backup-v2')));

  // Re-adding never overwrites
  assert.strictEqual(data.createGame(10, { name: 'X', notes: '' }), false);
  assert.strictEqual(data.getGame(10).notes, 'my note');

  // UI updates are validated
  data.updateGameFromUI(10, { rating: '150', difficulty: '7', manualHours: '0', status: 'hack', achTotal: 999 });
  const g = data.getGame(10);
  assert.strictEqual(g.rating, null);
  assert.strictEqual(g.difficulty, 7);
  assert.strictEqual(g.manualHours, null);
  assert.strictEqual(g.status, '');
  assert.notStrictEqual(g.achTotal, 999);

  // Export excludes the key; import restores games
  const payload = JSON.parse(JSON.stringify(data.exportPayload()));
  assert.strictEqual(JSON.stringify(payload).includes('ABC'), false);
  data.removeGame(10);
  assert.strictEqual(data.getGame(10), null);
  assert.strictEqual(data.getAchGame(10).list.A, undefined);
  const parsed = data.parseBackup(JSON.parse(JSON.stringify(payload)));
  assert.ok(parsed.ok);
  parsed.apply();
  assert.strictEqual(data.getGame(10).notes, 'my note');
  assert.strictEqual(data.getApiKey(), 'ABC');
  assert.strictEqual(data.getAchGame(10).list.A.unlocked, true);

  // Old v2 export format is accepted
  const v2 = data.parseBackup({ version: 2, data: old, achievements: old.achievements });
  assert.ok(v2.ok);
  assert.strictEqual(v2.summary.games, 1);
  assert.strictEqual(data.parseBackup({ foo: 1 }).ok, false);
});

test('HowLongToBeat matching prefers the Steam AppID, then the closest name', () => {
  const hltb = require('../src/main/hltb');
  assert.ok(hltb._similarity('Hollow Knight', 'Hollow Knight') === 1);
  assert.ok(hltb._similarity('Celeste™', 'Celeste') === 1);
  const res = [{ game_name: 'Hades II', profile_steam: 0 }, { game_name: 'Hades', profile_steam: 1145360 }];
  assert.strictEqual(hltb._pickBest(res, 'Hades', 1145360).game_name, 'Hades');
  assert.strictEqual(hltb._pickBest([{ game_name: 'Totally different' }], 'Hades', 1), null);
});

test('generic Steam header URLs are detected so they can be replaced', () => {
  const steam = require('../src/main/steam');
  assert.ok(steam.isGenericHeader('', 10));
  assert.ok(steam.isGenericHeader('https://cdn.cloudflare.steamstatic.com/steam/apps/10/header.jpg', 10));
  assert.ok(!steam.isGenericHeader('https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/10/0123456789abcdef0123456789abcdef/header.jpg?t=1', 10));
});

test('collections, achievement tags and ignored games are stored and validated', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-'));
  delete require.cache[require.resolve('../src/main/data')];
  const data = require('../src/main/data');
  data.init({ userData: dir, safeStorage: null });
  data.createGame(5, { name: 'G' });
  data.updateGameFromUI(5, { collections: ['Steam Deck', ' Steam Deck ', '', 'Co-op'], hltbManual: '40.25' });
  assert.deepStrictEqual(data.getGame(5).collections, ['Steam Deck', 'Co-op']);
  assert.strictEqual(data.getGame(5).hltbManual, 40.3);
  data.setAchGame(5, { meta: { schemaAt: 1 }, list: { A: { achievementApiName: 'A' } } });
  data.updateAchievementUserData(5, 'A', { tags: ['online', 'missable', 'hack'] });
  assert.deepStrictEqual(data.getAchGame(5).list.A.tags, ['online', 'missable']);
  assert.strictEqual(data.getAchGame(5).list.A.missable, true);
  data.setIgnored(99, true);
  assert.deepStrictEqual(data.getIgnored(), [99]);
  data.setIgnored(99, false);
  assert.deepStrictEqual(data.getIgnored(), []);
  const L2 = require('../src/renderer/js/logic');
  assert.strictEqual(L2.hltbHours({ hltbManual: 40, hltb: { comp100: 80 } }), 40);
  assert.strictEqual(L2.hltbLeft({ hltb: { comp100: 80 }, hours: 30, achTotal: 10, achUnlocked: 3 }), 50);
  assert.deepStrictEqual(L2.query([{ appid: 1, name: 'a', collections: ['X'] }, { appid: 2, name: 'b' }], { collection: 'X' }).map(g => g.appid), [1]);
});

test('a single isolated rare achievement lowers the estimate one step', () => {
  // 0.1% alone, next one at 6%: 9 instead of 10
  assert.strictEqual(ach.estimateDifficulty([0.1, 6, 10, 20, 40]), 9);
  // two hard ones close together: no discount
  assert.strictEqual(ach.estimateDifficulty([0.2, 0.5, 10, 20, 40]), 10);
  // small games keep the plain rarest value
  assert.strictEqual(ach.estimateDifficulty([0.1, 6, 10]), 10);
  // easy games are never touched
  assert.strictEqual(ach.estimateDifficulty([10, 60, 70, 80, 90]), 5);
});

test('recap summarises a month and a year', () => {
  const at = (y, m, d) => Math.floor(new Date(y, m, d, 12).getTime() / 1000);
  const lib3 = [
    { appid: 1, name: 'A', achTotal: 2, achUnlocked: 2, completedAtSec: at(2026, 9, 5) },
    { appid: 2, name: 'B', achTotal: 10, achUnlocked: 4 }
  ];
  const unlocks = [
    { appid: 1, t: at(2026, 9, 4), pct: 30, name: 'a1', game: 'A' },
    { appid: 1, t: at(2026, 9, 5), pct: 2, name: 'a2', game: 'A' },
    { appid: 2, t: at(2026, 9, 5), pct: 50, name: 'b1', game: 'B' },
    { appid: 2, t: at(2026, 9, 9), pct: 1, name: 'b2', game: 'B' },
    { appid: 2, t: at(2026, 8, 20), pct: 40, name: 'b0', game: 'B' }
  ];
  const r = L.buildRecap(unlocks, lib3, { year: 2026, month: 9 });
  assert.strictEqual(r.total, 4);
  assert.strictEqual(r.prevTotal, 1);
  assert.strictEqual(r.games, 2);
  assert.strictEqual(r.activeDays, 3);
  assert.strictEqual(r.streak, 2);
  assert.deepStrictEqual(r.bestDay, { key: '2026-10-05', count: 2 });
  assert.strictEqual(r.perUnit.length, 31);
  assert.strictEqual(r.perUnit[4], 2);
  assert.deepStrictEqual(r.completed.map(g => g.appid), [1]);
  assert.deepStrictEqual(r.rarest.map(a => a.name), ['b2', 'a2']);
  assert.strictEqual(r.topGames[0].count, 2);
  const y = L.buildRecap(unlocks, lib3, { year: 2026, month: null });
  assert.strictEqual(y.total, 5);
  assert.strictEqual(y.perUnit.length, 12);
  assert.deepStrictEqual(y.bestMonth, { month: 9, count: 4 });
  const periods = L.recapPeriods(unlocks, lib3);
  assert.deepStrictEqual(periods.years, [2026]);
  assert.deepStrictEqual(periods.months.map(m => m.month), [9, 8]);
});

test('a game refresh runs once at a time and notifies new achievements and 100%', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-'));
  delete require.cache[require.resolve('../src/main/data')];
  delete require.cache[require.resolve('../src/main/sync')];
  const data = require('../src/main/data');
  const steam = require('../src/main/steam');
  const sync = require('../src/main/sync');
  data.init({ userData: dir, safeStorage: null });
  data.setApiKey('0123456789ABCDEF0123456789ABCDEF');
  data.setSettings({ steamId: '76561198000000000' });
  data.createGame(7, { name: 'Seven', achTotal: 2, achUnlocked: 0, status: 'in_progress' });
  data.setAchGame(7, { meta: { schemaAt: Date.now(), pctAt: Date.now(), lang: 'english' }, list: {
    A: { achievementApiName: 'A', displayName: 'A', unlocked: false },
    B: { achievementApiName: 'B', displayName: 'B', unlocked: false }
  } });
  const orig = { ...steam };
  let calls = 0;
  let achieved = { A: 1, B: 0 };
  steam.getPlayerAchievements = async () => { calls++; await new Promise(r => setTimeout(r, 30)); return { noStats: false, list: Object.entries(achieved).map(([k, v]) => ({ apiname: k, achieved: v, unlocktime: v ? 1700000000 : 0 })) }; };
  steam.getSchema = async () => [{ apiName: 'A', displayName: 'A' }, { apiName: 'B', displayName: 'B' }];
  steam.getGlobalPercentages = async () => null;
  steam.downloadFile = async () => false;
  const notes = [];
  const events = [];
  sync.configure({ emitter: (ch, x) => events.push([ch, x]), notifier: (n) => notes.push(n) });
  try {
    const [r1, r2] = await Promise.all([sync.syncGame(7), sync.syncGame(7)]);
    assert.strictEqual(calls, 1);          // second call reused the first
    assert.strictEqual(r1, r2);
    assert.strictEqual(data.getChanges(7).filter(c => c.changeType === 'unlocked').length, 1);
    assert.deepStrictEqual(notes.map(n => n.kind), ['unlocked']);
    achieved = { A: 1, B: 1 };
    const r3 = await sync.syncGame(7);
    assert.strictEqual(r3.completed, true);
    assert.deepStrictEqual(notes.map(n => n.kind), ['unlocked', 'completed']);
    // 2.1: the window is told from here, whoever asked for the refresh; notices name the achievement
    assert.deepStrictEqual(events.filter(e => e[0] === 'celebrate').map(e => e[1]), [{ appid: 7, name: 'Seven', again: false }]);
    assert.deepStrictEqual(events.filter(e => e[0] === 'unlocked').map(e => e[1]), [{ appid: 7, count: 1, name: 'A', pct: null, game: 'Seven' }]);
    assert.strictEqual(notes[0].appid, 7);
    assert.strictEqual(data.getGame(7).status, ''); // a finished game is no longer "playing"
    // quiet refresh (no notification) when asked
    achieved = { A: 1, B: 1 };
    await sync.syncGame(7, { notify: false });
    assert.strictEqual(notes.length, 2);
    // 2.1: a "no stats" answer never wipes the progress of a game that has achievements
    steam.getPlayerAchievements = async () => ({ noStats: true, list: [] });
    await sync.syncGame(7);
    assert.strictEqual(data.getGame(7).achTotal, 2);
    assert.strictEqual(data.getGame(7).achUnlocked, 2);
  } finally {
    Object.assign(steam, orig);
  }
});

test('achievement icons use Steam\'s current image host, with fallbacks', () => {
  const steam = require('../src/main/steam');
  const old = 'https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/3812600/f1104a071ccbfd8ef6717b26462c53515ab7270e.jpg';
  assert.strictEqual(steam.normalizeIconUrl(old), 'https://shared.fastly.steamstatic.com/community_assets/images/apps/3812600/f1104a071ccbfd8ef6717b26462c53515ab7270e.jpg');
  // no gray icon: Steam returns the folder only
  assert.strictEqual(steam.normalizeIconUrl('https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/367520/'), '');
  assert.strictEqual(steam.normalizeIconUrl(''), '');
  const c = steam.iconCandidates(old);
  assert.strictEqual(c[0], steam.normalizeIconUrl(old));
  assert.ok(c.includes(old));
  assert.strictEqual(c.length, 4);
  assert.deepStrictEqual(steam.iconCandidates('https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/367520/'), []);
  assert.strictEqual(steam.normalizeIconUrl(steam.normalizeIconUrl(old)), steam.normalizeIconUrl(old));
});

test('custom achievement tags: create, reuse, rename, delete and backup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-'));
  delete require.cache[require.resolve('../src/main/data')];
  const data = require('../src/main/data');
  data.init({ userData: dir, safeStorage: null });
  data.createGame(7, { name: 'G' });
  data.setAchGame(7, { meta: { schemaAt: 1 }, list: { A: { achievementApiName: 'A' }, B: { achievementApiName: 'B' } } });

  // 'bugged' is a built-in tag and changes nothing else.
  data.updateAchievementUserData(7, 'A', { tags: ['bugged'] });
  assert.deepStrictEqual(data.getAchGame(7).list.A.tags, ['bugged']);
  assert.strictEqual(data.getAchGame(7).list.A.missable, false);

  const c = data.createCustomTag({ name: '  Por   fecha ', icon: '📅 extra' });
  assert.ok(c.ok);
  assert.match(c.tag.id, /^c_[a-z0-9]+$/);
  assert.strictEqual(c.tag.name, 'Por fecha');
  assert.strictEqual(c.tag.icon, '📅');
  assert.strictEqual(data.createCustomTag({ name: 'por FECHA' }).tag.id, c.tag.id, 'same name is reused');
  assert.strictEqual(data.createCustomTag({ name: '   ' }).error, 'tag_name_required');
  assert.strictEqual(data.createCustomTag({ name: 'Sin icono' }).tag.icon, '🏷️');

  data.updateAchievementUserData(7, 'A', { tags: ['bugged', c.tag.id, 'c_doesnotexist'] });
  data.updateAchievementUserData(7, 'B', { tags: [c.tag.id] });
  assert.deepStrictEqual(data.getAchGame(7).list.A.tags, ['bugged', c.tag.id]);
  assert.strictEqual(data.tagUsage()[c.tag.id], 2);

  assert.strictEqual(data.updateCustomTag(c.tag.id, { name: 'Sin icono' }).error, 'tag_exists');
  assert.ok(data.updateCustomTag(c.tag.id, { name: 'Fecha', icon: '⏰' }).ok);
  assert.deepStrictEqual(data.getCustomTags().find(t => t.id === c.tag.id), { id: c.tag.id, name: 'Fecha', icon: '⏰' });

  // Backups carry the custom tags.
  const payload = JSON.parse(JSON.stringify(data.exportPayload()));
  assert.strictEqual(payload.customTags.length, 2);

  const del = data.deleteCustomTag(c.tag.id);
  assert.deepStrictEqual(del, { ok: true, removed: 2 });
  assert.deepStrictEqual(data.getAchGame(7).list.A.tags, ['bugged']);
  assert.deepStrictEqual(data.getAchGame(7).list.B.tags, []);

  const parsed = data.parseBackup(payload);
  assert.ok(parsed.ok);
  parsed.apply();
  assert.strictEqual(data.getCustomTags().length, 2);
  assert.deepStrictEqual(data.getAchGame(7).list.A.tags, ['bugged', c.tag.id]);
  // Invalid entries in a backup are dropped.
  assert.deepStrictEqual(data.sanitizeCustomTags([{ id: 'bad id', name: 'x' }, { id: 'c_abcd1234', name: '' }, null]), []);
});

// ---------- Steam achievement sets (1.6) ----------
const FIX = require('./fixtures/achievementSets');
function fakeFetch(body) { return async () => ({ status: 200, ok: true, json: async () => body }); }
function listFrom(fixture, unlocked = []) {
  const list = {};
  for (const a of fixture.response.achievements) {
    list[a.internal_name] = { achievementApiName: a.internal_name, unlocked: unlocked.includes(a.internal_name), globalPct: Number(a.player_percent_unlocked), groupId: a.groupid, archived: a.archived };
  }
  return list;
}

test('achievement sets are read from Steam\'s GetGameAchievements answer', async () => {
  const steam = require('../src/main/steam');
  try {
    steam._setFetch(fakeFetch(FIX.ets2));
    const s = await steam.getAchievementSets({ appid: 227300, language: 'english' });
    assert.strictEqual(s.hash, 3529575084);
    assert.deepStrictEqual(s.groups.find(g => g.id === 1), { id: 1, name: 'Greece Map Expansion Achievements', order: 0, archived: false, dlcAppId: 2604420, developerOnly: false, isPublic: true });
    assert.deepStrictEqual(s.achievements.st_first_cargo, { groupId: 2, archived: false });
    steam._setFetch(fakeFetch(FIX.tf2));
    const tf = await steam.getAchievementSets({ appid: 440 });
    assert.strictEqual(tf.achievements.TF_REPLAY_YOUTUBE_VIEWS_TIER1.archived, true);
    // Anything unexpected means "no sets", never an error for the sync.
    steam._setFetch(fakeFetch({ response: {} }));
    assert.strictEqual(await steam.getAchievementSets({ appid: 1 }), null);
    steam._setFetch(async () => { throw new Error('offline'); });
    assert.strictEqual(await steam.getAchievementSets({ appid: 1 }), null);
  } finally {
    steam._setFetch((...args) => fetch(...args));
  }
});

test('archived achievements, DLC you do not have and your own choice do not count for 100%', async () => {
  const steam = require('../src/main/steam');
  const sets = (fx) => { steam._setFetch(fakeFetch(fx)); return steam.getAchievementSets({ appid: 1 }); };
  try {
    // TF2: 2 archived achievements stop counting, like Steam's completion_achievements.
    const tf = await sets(FIX.tf2);
    const tfList = listFrom(FIX.tf2, ['TF_REPLAY_YOUTUBE_VIEWS_TIER1']);
    let s = ach.summarize(tfList, { sets: tf });
    assert.strictEqual(s.achTotal, 3);
    assert.strictEqual(s.achUnlocked, 0, 'an archived achievement you have does not add to the count');
    assert.deepStrictEqual(s.achNotCounted, { archived: 2, dlc: 0, user: 0 });
    assert.strictEqual(s.rarestPct, 11.6, 'rarity ignores archived achievements');
    assert.strictEqual(s.setsTotal, 3);

    // ETS2: a DLC set counts until the player says they do not have that DLC.
    const ets = await sets(FIX.ets2);
    const etsList = listFrom(FIX.ets2, ['use_train', 'map_discover_100', 'aca_first']);
    s = ach.summarize(etsList, { sets: ets });
    assert.strictEqual(s.achTotal, 5);
    s = ach.summarize(etsList, { sets: ets, dlcNotOwned: [2604420, 558245] });
    assert.strictEqual(s.achTotal, 3);
    assert.strictEqual(s.achUnlocked, 3);
    assert.deepStrictEqual(s.achNotCounted, { archived: 0, dlc: 2, user: 0 });
    assert.strictEqual(s.setsDone, 2, 'base game and Driving Academy are complete');
    // "Does not count for 100%" set by the player.
    etsList.use_train.excluded = true;
    s = ach.summarize(etsList, { sets: ets, dlcNotOwned: [2604420, 558245] });
    assert.strictEqual(s.achTotal, 2);
    assert.strictEqual(s.achNotCounted.user, 1);

    // Portal 2: Steam's order (base set first, then `order`), empty sets hidden.
    const p2 = await sets(FIX.portal2);
    const prog = ach.setProgress(listFrom(FIX.portal2, ['ACH.WAKE_UP']), { sets: p2 });
    assert.deepStrictEqual(prog.map(x => [x.name, x.unlocked, x.total]), [['Single Player', 1, 3], ['Cooperative', 0, 2]]);
    // A game without sets keeps working exactly as before.
    s = ach.summarize({ A: { achievementApiName: 'A', unlocked: true }, B: { achievementApiName: 'B' } });
    assert.deepStrictEqual([s.achTotal, s.achUnlocked, s.setsTotal], [2, 1, null]);
  } finally {
    steam._setFetch((...args) => fetch(...args));
  }
});

test('merging keeps the player\'s "does not count" choice and takes sets from Steam', () => {
  const prevList = { A: { achievementApiName: 'A', excluded: true, groupId: 3 }, B: { achievementApiName: 'B' } };
  const schema = [{ apiName: 'A' }, { apiName: 'B' }];
  const sets = { achievements: { B: { groupId: 2, archived: true } } };
  const { list } = ach.mergeAchievements({ appid: 1, prevList, schema, player: [], nowIso: 'x', firstSync: false, sets });
  assert.strictEqual(list.A.excluded, true);
  assert.strictEqual(list.A.groupId, 3, 'kept when Steam does not say');
  assert.deepStrictEqual([list.B.groupId, list.B.archived], [2, true]);
  const again = ach.mergeAchievements({ appid: 1, prevList: list, schema, player: [], nowIso: 'y', firstSync: false });
  assert.deepStrictEqual([again.list.B.groupId, again.list.B.archived], [2, true], 'kept when sets were not fetched');
});

test('sync stores sets, never celebrates a 100% that only comes from the new rules, and recalculates on demand', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-'));
  delete require.cache[require.resolve('../src/main/data')];
  delete require.cache[require.resolve('../src/main/sync')];
  const data = require('../src/main/data');
  const steam = require('../src/main/steam');
  const sync = require('../src/main/sync');
  data.init({ userData: dir, safeStorage: null });
  data.setApiKey('0123456789ABCDEF0123456789ABCDEF');
  data.setSettings({ steamId: '76561198000000000' });
  data.createGame(440, { name: 'TF2', achTotal: 5, achUnlocked: 3 });
  const names = FIX.tf2.response.achievements.map(a => a.internal_name);
  const have = ['TF_PLAY_GAME_EVERYCLASS', 'TF_REPLAY_SAVE_REPLAY', 'TF_CHRISTMAS_COLLECT_GIFTS'];
  data.setAchGame(440, { meta: { schemaAt: Date.now(), pctAt: Date.now(), lang: 'english' }, list: Object.fromEntries(names.map(n => [n, { achievementApiName: n, unlocked: have.includes(n) }])) });
  const orig = { ...steam };
  let setsCalls = 0;
  steam.getPlayerAchievements = async () => ({ noStats: false, list: names.map(n => ({ apiname: n, achieved: have.includes(n) ? 1 : 0, unlocktime: have.includes(n) ? 1700000000 : 0 })) });
  steam.getSchema = async () => names.map(n => ({ apiName: n, displayName: n }));
  steam.getGlobalPercentages = async () => null;
  steam.downloadFile = async () => false;
  steam._setFetch(fakeFetch(FIX.tf2));
  const realSets = orig.getAchievementSets;
  steam.getAchievementSets = async (o) => { setsCalls++; return realSets(o); };
  const notes = [];
  sync.configure({ emitter: () => {}, notifier: (n) => notes.push(n) });
  try {
    const r = await sync.syncGame(440);
    let g = data.getGame(440);
    assert.strictEqual(setsCalls, 1);
    assert.deepStrictEqual([g.achUnlocked, g.achTotal], [3, 3], 'the 2 archived ones no longer count');
    assert.strictEqual(r.completed, false, 'no celebration for a 100% caused by the new rules');
    assert.ok(g.completedAtSec, 'but the game is recorded as completed');
    assert.deepStrictEqual(notes.map(n => n.kind), []);
    // Sets are not asked for again on every sync.
    await sync.syncGame(440, { notify: false });
    assert.strictEqual(setsCalls, 1);
    // The player excludes an achievement / marks a DLC as not owned: totals change right away.
    data.updateAchievementUserData(440, 'TF_CHRISTMAS_COLLECT_GIFTS', { excluded: true });
    g = sync.recompute(440);
    assert.deepStrictEqual([g.achUnlocked, g.achTotal, g.achNotCounted.user], [2, 2, 1]);
    const ui = sync.setsForUI(440);
    assert.deepStrictEqual(ui.map(s => [s.name || 'base', s.unlocked, s.total, s.all]), [['base', 1, 1, 1], ['Replay', 1, 1, 3], ['Christmas', 0, 0, 1]]);
    assert.strictEqual(sync.setDlcOwned(440, 0, false), null, 'a set without a DLC id cannot be switched off');
  } finally {
    Object.assign(steam, orig);
    steam._setFetch((...args) => fetch(...args));
  }
});

test('art images: only Steam image hosts over https, only images, as data URLs', async () => {
  const steam = require('../src/main/steam');
  const seen = [];
  const reply = (type, bytes = 10) => ({ ok: true, status: 200, headers: { get: () => type }, arrayBuffer: async () => new Uint8Array(bytes).buffer });
  steam._setFetch(async (url) => { seen.push(url); return /\.html/.test(url) ? reply('text/html') : /big/.test(url) ? reply('image/jpeg', 4 * 1024 * 1024) : reply('image/jpeg; charset=binary'); });
  try {
    const ok = await steam.imageDataUrl('https://cdn.cloudflare.steamstatic.com/steam/apps/620/header.jpg');
    assert.match(ok, /^data:image\/jpeg;base64,/);
    assert.ok(await steam.imageDataUrl('https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/abc/header.jpg?t=1'));
    assert.strictEqual(await steam.imageDataUrl('http://cdn.cloudflare.steamstatic.com/steam/apps/620/header.jpg'), null);
    assert.strictEqual(await steam.imageDataUrl('https://evil.example.com/steamstatic.com/a.jpg'), null);
    assert.strictEqual(await steam.imageDataUrl('https://steamstatic.com.evil.net/a.jpg'), null);
    assert.strictEqual(await steam.imageDataUrl('file:///etc/passwd'), null);
    assert.strictEqual(await steam.imageDataUrl('https://cdn.cloudflare.steamstatic.com/page.html'), null);
    assert.strictEqual(await steam.imageDataUrl('https://cdn.cloudflare.steamstatic.com/big.jpg'), null);
    assert.strictEqual(seen.length, 4, 'refused hosts are never fetched');
  } finally {
    steam._setFetch((...a) => fetch(...a));
  }
});

test('settings: look and accent mode are validated', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-glass-'));
  delete require.cache[require.resolve('../src/main/data')];
  const data = require('../src/main/data');
  data.init({ userData: dir, safeStorage: null });
  assert.strictEqual(data.getSettings().appearance, 'glass');
  assert.strictEqual(data.getSettings().accentMode, 'ambient'); // 2.0 default
  data.setSettings({ appearance: 'classic', accentMode: 'fixed' });
  assert.strictEqual(data.getSettings().appearance, 'classic');
  assert.strictEqual(data.getSettings().accentMode, 'fixed');
  data.setSettings({ appearance: 'neon', accentMode: '<x>' }); // unknown values fall back to the defaults
  assert.strictEqual(data.getSettings().appearance, 'glass');
  assert.strictEqual(data.getSettings().accentMode, 'ambient');
  data.setSettings({ accentMode: 'game' });
  assert.strictEqual(data.getSettings().accentMode, 'game');
});

test('tier lists: one per year, each game once, kept in backups', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-tier-'));
  delete require.cache[require.resolve('../src/main/data')];
  const data = require('../src/main/data');
  data.init({ userData: dir, safeStorage: null });
  assert.deepStrictEqual(data.getTierLists(), {});
  const saved = data.setTierList(2026, { S: [620, '504230', 620, -1, 'x'], A: [504230, 40800], Z: [1], F: 'nope' });
  assert.deepStrictEqual(saved, { S: [620, 504230], A: [40800], B: [], C: [], D: [], F: [] });
  data.setTierList(2025, { D: [1] });
  assert.deepStrictEqual(Object.keys(data.getTierLists()).sort(), ['2025', '2026']);
  assert.strictEqual(data.setTierList(1700, { S: [1] }), null);
  assert.strictEqual(data.setTierList('<x>', { S: [1] }), null);
  data.setTierList(2025, {}); // an empty list is removed
  assert.deepStrictEqual(Object.keys(data.getTierLists()), ['2026']);
  const backup = JSON.parse(JSON.stringify(data.exportPayload()));
  assert.deepStrictEqual(backup.tierLists['2026'].S, [620, 504230]);
  data.setTierList(2026, {});
  const parsed = data.parseBackup({ ...backup, tierLists: { ...backup.tierLists, 99999: { S: [1] }, 2024: { S: [7, 7] } } });
  assert.ok(parsed.ok);
  parsed.apply();
  assert.deepStrictEqual(data.getTierLists()['2026'].S, [620, 504230]);
  assert.deepStrictEqual(data.getTierLists()['2024'].S, [7]);
  assert.ok(!data.getTierLists()['99999']);
});

test('tier list image: rows in order, names escaped, unknown games left out', () => {
  const { _buildHtml } = require('../src/main/tierlist');
  const games = new Map([[1, { appid: 1, name: '<b>One</b>', coverUrl: 'https://cdn.cloudflare.steamstatic.com/steam/apps/1/header.jpg' }], [2, { appid: 2, name: 'Two', coverUrl: '' }]]);
  const html = _buildHtml({ year: 2026, tiers: { S: [2], A: [1, 99], F: [] }, games, texts: { title: 'Tier list', summary: '2 de 2' }, accent: '#123456' });
  const order = ['S', 'A', 'B', 'C', 'D', 'F'].map(k => html.indexOf(`>${k}</div>`));
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])));
  assert.ok(html.includes('&lt;b&gt;One&lt;/b&gt;') && !html.includes('<b>One</b>'));
  assert.ok(html.includes('steam/apps/2/header.jpg'));
  assert.ok(!html.includes('data-appid="99"'));
  assert.ok(html.indexOf('data-appid="2"') < html.indexOf('data-appid="1"'));
});
