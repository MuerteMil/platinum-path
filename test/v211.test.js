'use strict';
// Platinum Path 2.1.1: nothing the player wrote is lost, and one failure does not stop the rest.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const data = require('../src/main/data');
const steam = require('../src/main/steam');
const sync = require('../src/main/sync');
const hltb = require('../src/main/hltb');
const updater = require('../src/main/updater');
const { JsonStore } = require('../src/main/jsonStore');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pp211-'));
const N = 5; // achievements of every game; the first 3 are unlocked

/** A Steam where each answer can be made slow, empty or private. */
let world;
function fakeSteam() {
  world = { playerMs: 0, iconMs: 0, emptySchema: false, private: new Set(), badKey: false, language: [] };
  const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, headers: { get: () => '' }, arrayBuffer: async () => new ArrayBuffer(4) });
  const names = Array.from({ length: N }, (_, i) => `A${i}`);
  steam._setFetch(async (url) => {
    const u = String(url);
    const id = Number((u.match(/[?&](?:appid|gameid)=(\d+)/) || [])[1]);
    if (u.includes('GetOwnedGames')) return reply({ response: { game_count: 3, games: [1, 2, 3].map(appid => ({ appid, name: `G${appid}`, playtime_forever: 60, has_community_visible_stats: true })) } });
    if (u.includes('GetPlayerAchievements')) {
      if (world.playerMs) await sleep(world.playerMs);
      if (world.badKey) return reply({}, 401);
      if (world.private.has(id)) return reply({ playerstats: { success: false, error: 'Profile is not public' } }, 403);
      return reply({ playerstats: { success: true, achievements: names.map((apiname, i) => ({ apiname, achieved: i < 3 ? 1 : 0, unlocktime: i < 3 ? 1700000000 + i : 0 })) } });
    }
    if (u.includes('GetSchemaForGame')) {
      world.language.push(new URL(u).searchParams.get('l'));
      return reply({ game: world.emptySchema ? {} : { availableGameStats: { achievements: names.map(name => ({ name, displayName: name, icon: `https://x/icon-${name}.jpg` })) } } });
    }
    if (u.includes('/icon-')) { if (world.iconMs) await sleep(world.iconMs); return reply({}, 404); }
    return reply({ response: {} });
  });
}
function start(...ids) {
  const dir = tmp();
  fakeSteam();
  data.init({ userData: dir, safeStorage: null });
  data.setApiKey('A'.repeat(32));
  data.setSettings({ steamId: '76561198000000000' });
  ids.forEach(id => data.createGame(id, { name: `G${id}` }));
  return dir;
}
const totals = (id) => { const g = data.getGame(id); return [g.achUnlocked, g.achTotal]; };
test.after(() => { steam._setFetch((...a) => fetch(...a)); hltb._setFetch((...a) => fetch(...a)); });

test('what the player changes while a game is refreshed is kept', async () => {
  start(1);
  await sync.syncGame(1);

  world.playerMs = 60;
  let p = sync.syncGame(1);
  await sleep(20);
  data.updateAchievementUserData(1, 'A4', { userNote: 'behind the door', tags: ['missable'] });
  sync.setDlcOwned(1, 999, false);
  await p;
  world.playerMs = 0;
  assert.strictEqual(data.getAchGame(1).list.A4.userNote, 'behind the door');
  assert.deepStrictEqual(data.getAchGame(1).list.A4.tags, ['missable']);
  assert.deepStrictEqual(data.getAchGame(1).meta.dlcNotOwned, [999]);

  // The icons come last and can take long
  world.iconMs = 60;
  p = sync.syncGame(1);
  await sleep(40);
  data.updateAchievementUserData(1, 'A3', { userNote: 'two players' });
  await p;
  assert.strictEqual(data.getAchGame(1).list.A3.userNote, 'two players');
});

test('a game removed, or a library restored, during a refresh is left alone', async () => {
  start(1);
  world.playerMs = 40;
  let p = sync.syncGame(1);
  await sleep(10);
  data.removeGame(1);
  assert.strictEqual(await p, null);
  assert.deepStrictEqual(Object.keys(data.allAchievements()), []);

  start(1);
  await sync.syncGame(1);
  data.updateAchievementUserData(1, 'A4', { userNote: 'from the backup' });
  const backup = JSON.parse(JSON.stringify(data.exportPayload()));
  data.updateAchievementUserData(1, 'A4', { userNote: 'later' });
  world.playerMs = 40;
  p = sync.syncGame(1);
  await sleep(10);
  data.parseBackup(backup).apply();
  assert.strictEqual(await p, null);
  assert.strictEqual(data.getAchGame(1).list.A4.userNote, 'from the backup');
});

test('an empty achievement list from Steam does not wipe the progress', async () => {
  start(1, 2);
  await sync.syncGame(1);
  assert.deepStrictEqual(totals(1), [3, 5]);
  world.emptySchema = true;
  data.getAchGame(1).meta.schemaAt = 1; // time to ask for it again
  await sync.syncGame(1);
  assert.deepStrictEqual(totals(1), [3, 5]);
  // Asked again a day later, not a month later
  const wait = 7 * 86400000 - (Date.now() - data.getAchGame(1).meta.schemaAt);
  assert.ok(wait <= 86400000, `asks again in ${wait} ms`);
  // The very first time too: the totals come from the player's own list
  await sync.syncGame(2);
  assert.deepStrictEqual(totals(2), [3, 5]);
});

test('one private game does not stop the others; a wrong key does', async () => {
  start(1, 2, 3);
  world.private.add(1);
  const r = await sync.syncAll({ force: true });
  assert.deepStrictEqual([r.ok, r.synced, r.errors], [true, 2, 1]);
  assert.deepStrictEqual([totals(2), totals(3)], [[3, 5], [3, 5]]);
  assert.strictEqual(data.getGame(1).syncError, 'private');
  assert.ok(data.getLastSync() > 0);

  start(1, 2);
  world.private = new Set([1, 2]);
  await sync.syncAll({ force: true });
  assert.ok(!data.getLastSync(), 'nothing was refreshed, so it is not the last sync');

  start(1, 2);
  world.badKey = true;
  const bad = await sync.syncAll({ force: true });
  assert.deepStrictEqual([bad.ok, bad.error, bad.errors], [false, 'auth', 1]);
  assert.ok(!data.getLastSync());
});

test('games added, or a language chosen, during a sync are done right after it', async () => {
  start(1, 2);
  world.playerMs = 40;
  const first = sync.syncAll({ force: true });
  await sleep(10);
  data.createGame(3, { name: 'G3' });
  const added = sync.syncAll({ only: [3] });
  assert.strictEqual(sync.syncAll({ reason: 'auto' }), first); // a plain one joins the one running
  await added;
  assert.deepStrictEqual(totals(3), [3, 5]);

  const again = sync.syncAll({ force: true });
  await sleep(10);
  data.setSettings({ language: 'spanish' });
  world.language = [];
  await sync.syncAll({ force: true, reason: 'language' });
  await again;
  assert.deepStrictEqual([1, 2, 3].map(id => data.getAchGame(id).meta.lang), ['spanish', 'spanish', 'spanish']);
});

test('a file that cannot be read is never taken for an empty library', (t) => {
  const dir = start(1);
  data.flushAll();
  const file = path.join(dir, 'library.json');
  const before = fs.readFileSync(file, 'utf-8');
  const read = fs.readFileSync;
  let failures = Infinity;
  t.mock.method(fs, 'readFileSync', (f, ...a) => {
    if (String(f) === file && failures-- > 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return read(f, ...a);
  });
  assert.throws(() => data.init({ userData: dir, safeStorage: null }), (e) => e.kind === 'store_unreadable' && e.file === file);
  assert.strictEqual(read(file, 'utf-8'), before);
  // Locked for a moment only: it waits, and opens normally
  failures = 2;
  data.init({ userData: dir, safeStorage: null });
  assert.strictEqual(data.getGame(1).name, 'G1');
  assert.strictEqual(data.wasDamaged(), false);
});

test('a damaged file is kept aside and reported', () => {
  const dir = start(1);
  data.flushAll();
  fs.writeFileSync(path.join(dir, 'library.json'), '{"games": {"1"');
  data.init({ userData: dir, safeStorage: null });
  assert.strictEqual(data.wasDamaged(), true);
  assert.ok(fs.readdirSync(dir).some(n => n !== 'library.json' && fs.readFileSync(path.join(dir, n), 'utf-8') === '{"games": {"1"'));
  assert.strictEqual(new JsonStore(path.join(tmp(), 'new.json'), {}).damaged, false);
});

test('HowLongToBeat: a failed lookup is tried again when the player asks, or an hour later', async () => {
  start(1);
  let calls = 0;
  hltb._setFetch(async () => { calls++; throw new Error('down'); });
  await hltb.lookup(1);
  assert.ok(data.getGame(1).hltb.error);
  const after = async (opts) => { const n = calls; await hltb.lookup(1, opts); return calls > n; };
  assert.strictEqual(await after(), false);
  assert.strictEqual(await after({ retryErrors: true }), true);
  data.getGame(1).hltb.at = Date.now() - 2 * 3600 * 1000;
  assert.strictEqual(await after(), true);
  data.patchGame(1, { hltb: { at: Date.now() - 2 * 3600 * 1000, notFound: true } });
  assert.strictEqual(await after({ retryErrors: true }), false); // not on the site: once a week is enough
});

test('the portable ZIP is told apart from the installed app', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'Platinum Path.exe'), '');
  assert.strictEqual(updater._hasUninstaller(dir), false);
  fs.writeFileSync(path.join(dir, 'Uninstall Platinum Path.exe'), '');
  assert.strictEqual(updater._hasUninstaller(dir), true);
});
