'use strict';
// New achievements on a finished game: how many, and whether they belong to a DLC the player may not have.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const steam = require('../src/main/steam');

const orig = { ...steam };
test.afterEach(() => { Object.assign(steam, orig); });

/** A game Steam describes as { name: [set, unlocked] }; sets 1 and 2 are DLCs 71 and 72. */
async function finished(world) {
  for (const m of ['data', 'sync']) delete require.cache[require.resolve(`../src/main/${m}`)];
  const data = require('../src/main/data');
  const sync = require('../src/main/sync');
  data.init({ userData: fs.mkdtempSync(path.join(os.tmpdir(), 'pp-new-')), safeStorage: null });
  data.setApiKey('0123456789ABCDEF0123456789ABCDEF');
  data.setSettings({ steamId: '76561198000000000' });
  const s = { world, setsDown: false, notes: [] };
  Object.assign(steam, {
    downloadFile: async () => false,
    getGlobalPercentages: async () => null,
    getSchema: async () => Object.keys(s.world).map(n => ({ apiName: n, displayName: n, icon: '', icongray: '' })),
    getPlayerAchievements: async () => ({ noStats: false, list: Object.entries(s.world).map(([n, [, u]]) => ({ apiname: n, achieved: u, unlocktime: u ? 1700000000 : 0 })) }),
    getAchievementSets: async () => (s.setsDown ? null : {
      hash: 1, version: 1,
      groups: [{ id: 0, name: '', order: 0 }, { id: 1, name: 'First DLC', order: 1, dlcAppId: 71 }, { id: 2, name: 'Second DLC', order: 2, dlcAppId: 72 }],
      achievements: Object.fromEntries(Object.entries(s.world).map(([n, [set]]) => [n, { groupId: set }]))
    })
  });
  sync.configure({ emitter: () => {}, notifier: (n) => s.notes.push(n.kind) });
  data.createGame(1, { name: 'One' });
  const run = async (w) => { if (w) s.world = w; await new Promise(r => setTimeout(r, 3)); await sync.syncGame(1); return data.getGame(1); };
  assert.ok(!(await run()).newAchAlert, 'nothing is new the first time');
  return { s, data, sync, run, alert: () => data.getGame(1).newAchAlert };
}
const dlcs = (a) => a.dlc.map(d => d.appid);

test('new achievements of the base game: how many, and no DLC to ask about', async () => {
  const x = await finished({ A: [0, 1] });
  await x.run({ A: [0, 1], B: [0, 0], C: [0, 0] });
  assert.deepStrictEqual([x.alert().added, x.alert().dlc], [2, []]);
  assert.deepStrictEqual(x.s.notes, ['newAch']);
  // more arrive before the player has dealt with it: they add up
  const at = x.alert().at;
  await x.run({ A: [0, 1], B: [0, 0], C: [0, 0], D: [0, 0] });
  assert.deepStrictEqual([x.alert().added, x.alert().at], [3, at]);
  // closed by the player: it does not come back on its own
  x.data.updateGameFromUI(1, { newAchAlert: null });
  await x.run();
  assert.strictEqual(x.alert(), null);
});

test('new achievements of a DLC: saying "I do not have it" gives the 100% back', async () => {
  const x = await finished({ A: [0, 1] });
  const date = x.data.getGame(1).completedAtSec;
  await x.run({ A: [0, 1], B: [1, 0], C: [1, 0] });
  assert.deepStrictEqual(x.alert().dlc, [{ appid: 71, name: 'First DLC' }]);
  const g = x.sync.setDlcOwned(1, 71, false);
  assert.deepStrictEqual([g.achUnlocked, g.achTotal, g.newAchAlert, g.completedAtSec], [1, 1, null, date]);
  await x.run();
  assert.strictEqual(x.alert(), null);
  assert.deepStrictEqual(x.s.notes, ['newAch'], 'no celebration for it');
});

test('two DLCs and the base game at once: the count follows what the player says', async () => {
  const x = await finished({ A: [0, 1] });
  await x.run({ A: [0, 1], B: [0, 0], C: [1, 0], D: [1, 0], E: [2, 0] });
  assert.deepStrictEqual([x.alert().added, dlcs(x.alert())], [4, [71, 72]]);
  x.sync.setDlcOwned(1, 71, false);
  assert.deepStrictEqual([x.alert().added, dlcs(x.alert())], [2, [72]]);
  await x.run();
  assert.deepStrictEqual([x.alert().added, dlcs(x.alert())], [2, [72]]);
});

test('a DLC the player clearly has is not asked about', async () => {
  const x = await finished({ A: [0, 1], B: [1, 1] });
  await x.run({ A: [0, 1], B: [1, 1], C: [1, 0], D: [2, 1], E: [2, 0] });
  assert.deepStrictEqual([x.alert().added, x.alert().dlc], [3, []]);
});

test('if Steam does not say the sets at first, the DLC is known later', async () => {
  const x = await finished({ A: [0, 1] });
  x.s.setsDown = true;
  await x.run({ A: [0, 1], B: [1, 0] });
  assert.deepStrictEqual(x.alert().dlc, []);
  x.s.setsDown = false;
  await x.sync.syncGame(1, { forceSchema: true });
  assert.deepStrictEqual(dlcs(x.alert()), [71]);
  assert.strictEqual(x.alert().added, 1);
});
