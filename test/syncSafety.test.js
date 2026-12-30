'use strict';
// What the player does while a sync is running is never lost, and one game cannot stop the rest.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const steam = require('../src/main/steam');

const orig = { ...steam };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const until = async (cond) => { for (let i = 0; i < 200 && !cond(); i++) await wait(5); assert.ok(cond(), 'timed out'); };
const fail = (kind) => { throw Object.assign(new Error(kind), { kind }); };

/** A fresh app with simulated Steam: every game has achievements A (unlocked) and B (a DLC, locked). */
function setup(games, fakes = {}) {
  for (const m of ['data', 'sync']) delete require.cache[require.resolve(`../src/main/${m}`)];
  const data = require('../src/main/data');
  const sync = require('../src/main/sync');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-sync-'));
  data.init({ userData: dir, safeStorage: null });
  data.setApiKey('0123456789ABCDEF0123456789ABCDEF');
  data.setSettings({ steamId: '76561198000000000' });
  for (const id of games) data.createGame(id, { name: `Game ${id}` });
  Object.assign(steam, orig, {
    getOwnedGames: async () => [],
    getSchema: async () => ['A', 'B'].map(n => ({ apiName: n, displayName: n, icon: `https://x.test/${n}.jpg`, icongray: '' })),
    getAchievementSets: async () => ({ hash: 1, version: 1, groups: [{ id: 0, name: '', order: 0 }, { id: 1, name: 'DLC', order: 1, dlcAppId: 77 }], achievements: { A: { groupId: 0 }, B: { groupId: 1 } } }),
    getGlobalPercentages: async () => null,
    getPlayerAchievements: async () => ({ noStats: false, list: [{ apiname: 'A', achieved: 1, unlocktime: 1700000000 }, { apiname: 'B', achieved: 0, unlocktime: 0 }] }),
    downloadFile: async () => false
  }, fakes);
  const events = [];
  sync.configure({ emitter: (ch, x) => events.push([ch, x]), notifier: () => {} });
  return { dir, data, sync, events };
}
/** Something that waits until the test lets it go on. */
function gate() {
  const g = { reached: false };
  const open = new Promise(r => { g.open = r; });
  g.pass = async () => { g.reached = true; await open; };
  return g;
}

test.afterEach(() => { Object.assign(steam, orig); });

test('notes, tags, "does not count" and DLC changed during a sync are kept', async () => {
  const { data, sync } = setup([1]);
  await sync.syncGame(1);
  data.updateAchievementUserData(1, 'A', { userNote: 'old', tags: ['missable'] });
  const g = gate();
  steam.downloadFile = async () => { await g.pass(); return false; };
  const p = sync.syncGame(1);
  await until(() => g.reached);
  data.updateAchievementUserData(1, 'A', { userNote: 'new', tags: [] });
  data.updateAchievementUserData(1, 'B', { excluded: true });
  sync.setDlcOwned(1, 77, false);
  data.updateGameFromUI(1, { notes: 'mine' });
  g.open();
  await p;
  const { list, meta } = data.getAchGame(1);
  assert.deepStrictEqual([list.A.userNote, list.A.tags, list.A.missable, list.B.excluded, meta.dlcNotOwned], ['new', [], false, true, [77]]);
  assert.strictEqual(data.getGame(1).notes, 'mine');
  assert.deepStrictEqual([data.getGame(1).achUnlocked, data.getGame(1).achTotal], [1, 1], 'totals follow what the player just said');
});

test('a game removed during its sync leaves nothing behind', async () => {
  const { dir, data, sync, events } = setup([1]);
  const g = gate();
  steam.downloadFile = async (url, file) => { await g.pass(); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'x'); return true; };
  const p = sync.syncGame(1);
  await until(() => g.reached);
  data.removeGame(1);
  g.open();
  assert.strictEqual(await p, null);
  assert.deepStrictEqual(Object.keys(data.allAchievements()), []);
  assert.deepStrictEqual(data.getChanges(1), []);
  assert.ok(!fs.existsSync(path.join(dir, 'achievement-icons', '1')), 'no icons left');
  assert.deepStrictEqual(events, []);
});

test('a backup restored during a sync is not overwritten with older data', async () => {
  const { data, sync } = setup([1]);
  await sync.syncGame(1);
  data.updateAchievementUserData(1, 'A', { userNote: 'from backup' });
  const backup = data.parseBackup(JSON.parse(JSON.stringify(data.exportPayload())));
  data.updateAchievementUserData(1, 'A', { userNote: 'later' });
  const g = gate();
  steam.downloadFile = async () => { await g.pass(); return false; };
  const p = sync.syncGame(1);
  await until(() => g.reached);
  backup.apply();
  g.open();
  assert.strictEqual(await p, null);
  assert.strictEqual(data.getAchGame(1).list.A.userNote, 'from backup');
});

test('one private game does not stop the others', async () => {
  const { data, sync } = setup([1, 2, 3, 4, 5]);
  const ok = steam.getPlayerAchievements;
  const priv = [1, 2, 4];
  steam.getPlayerAchievements = async (o) => (priv.includes(o.appid) ? fail('private') : ok(o));
  const r = await sync.syncAll({ force: true });
  assert.deepStrictEqual([r.ok, r.synced, r.errors], [true, 2, 3]);
  assert.deepStrictEqual([1, 2, 3, 4, 5].map(id => data.getGame(id).syncError || null), ['private', 'private', null, 'private', null]);
});

test('three private games in a row mean the profile is private: the sync stops', async () => {
  const { sync } = setup([1, 2, 3, 4, 5]);
  let calls = 0;
  steam.getPlayerAchievements = async () => { calls++; fail('private'); };
  const r = await sync.syncAll({ force: true });
  assert.deepStrictEqual([r.ok, r.error, calls], [false, 'private', 3]);
});

test('a wrong API key still stops the sync at the first game', async () => {
  const { sync } = setup([1, 2]);
  let calls = 0;
  steam.getPlayerAchievements = async () => { calls++; fail('auth'); };
  const r = await sync.syncAll({ force: true });
  assert.deepStrictEqual([r.ok, r.error, calls], [false, 'auth', 1]);
});

test('games added during a sync are synced right after it', async () => {
  const { data, sync, events } = setup([1]);
  const ok = steam.getPlayerAchievements;
  const g = gate();
  const asked = [];
  steam.getPlayerAchievements = async (o) => { asked.push(o.appid); if (o.appid === 1) await g.pass(); return ok(o); };
  const p = sync.syncAll({ force: true });
  await until(() => g.reached);
  data.createGame(2, { name: 'Two' });
  data.createGame(3, { name: 'Three' });
  sync.syncAll({ only: [2], reason: 'added' });
  sync.syncAll({ only: [3], reason: 'added' });
  data.removeGame(3); // and one of them is removed again
  g.open();
  await p;
  await until(() => events.filter(e => e[0] === 'sync:done').length === 2);
  assert.deepStrictEqual(asked, [1, 2]);
  assert.strictEqual(data.getGame(2).achTotal, 2);
  assert.strictEqual(sync.isRunning(), false);
});

test('a language chosen during a sync reaches every game', async () => {
  const { data, sync, events } = setup([1, 2]);
  const ok = steam.getPlayerAchievements;
  const g = gate();
  let first = true;
  steam.getPlayerAchievements = async (o) => { if (o.appid === 2 && first) { first = false; await g.pass(); } return ok(o); };
  const p = sync.syncAll({ force: true });
  await until(() => g.reached); // game 1 is done, in English
  data.setSettings({ language: 'spanish' });
  sync.syncAll({ force: true, reason: 'language' });
  g.open();
  await p;
  await until(() => events.filter(e => e[0] === 'sync:done').length === 2);
  assert.deepStrictEqual([1, 2].map(id => data.getAchGame(id).meta.lang), ['spanish', 'spanish']);
});

test('a sync in which nothing could be refreshed is not the last sync', async () => {
  const { data, sync } = setup([1, 2]);
  const ok = steam.getPlayerAchievements;
  for (const kind of ['auth', 'private', 'network']) {
    steam.getPlayerAchievements = async () => fail(kind);
    await sync.syncAll({ force: true });
    assert.ok(!data.getLastSync(), kind);
  }
  steam.getPlayerAchievements = async (o) => (o.appid === 1 ? fail('private') : ok(o));
  await sync.syncAll({ force: true });
  assert.ok(data.getLastSync() > 0);
});
