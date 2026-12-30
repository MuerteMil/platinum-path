'use strict';
// Opening a game's sheet: what is saved comes at once, and Steam is asked only when it is worth it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-sheet-'));
const handlers = {};
const electron = {
  app: { isPackaged: false, requestSingleInstanceLock: () => true, on() {}, setAppUserModelId() {}, setPath() {}, getPath: () => dir, getLocale: () => 'en', getVersion: () => '0', whenReady: () => ({ then() {} }) },
  ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } }
};
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? electron : load(name, ...rest));
require('../src/main.js');
Module._load = load;
const data = require('../src/main/data');
const sync = require('../src/main/sync');
const steam = require('../src/main/steam');

let asked = 0;
let answer;
Object.assign(steam, {
  downloadFile: async () => false,
  getGlobalPercentages: async () => null,
  getAchievementSets: async () => null,
  getSchema: async () => ['A', 'B'].map(n => ({ apiName: n, displayName: n, icon: '', icongray: '' })),
  getPlayerAchievements: () => { asked++; return answer(); }
});
const unlocked = (...names) => async () => ({ noStats: false, list: ['A', 'B'].map(n => ({ apiname: n, achieved: names.includes(n) ? 1 : 0, unlocktime: names.includes(n) ? 1700000000 : 0 })) });
const get = (opts) => handlers['achievements:get']({}, 1, opts);
const done = (r) => r.achievements.filter(a => a.unlocked).map(a => a.achievementApiName);
const OLD = Date.now() - 3600000;

test.before(async () => {
  data.init({ userData: dir, safeStorage: null });
  data.setApiKey('0123456789ABCDEF0123456789ABCDEF');
  data.setSettings({ steamId: '76561198000000000' });
  sync.configure({ emitter: () => {}, notifier: () => {} });
  data.createGame(1, { name: 'One' });
  answer = unlocked('A');
  await sync.syncGame(1);
});
test.beforeEach(() => { data.patchGame(1, { achSyncedAt: OLD, noStats: false }); asked = 0; });

test('what is saved comes without waiting for Steam, and says it is old', async () => {
  answer = () => new Promise(() => {}); // Steam never answers
  const r = await get({ local: true });
  assert.deepStrictEqual([r.ok, r.stale, asked, done(r)], [true, true, 0, ['A']]);
});

test('just synced: nothing to ask', async () => {
  data.patchGame(1, { achSyncedAt: Date.now() });
  assert.strictEqual((await get({ local: true })).stale, false);
  await get();
  assert.strictEqual(asked, 0);
});

test('a game without achievements is never asked for', async () => {
  data.patchGame(1, { noStats: true });
  assert.strictEqual((await get({ local: true })).stale, false);
  await get({ refresh: true });
  assert.strictEqual(asked, 0);
});

test('Steam does not answer: the saved data stays and the sheet is told', async () => {
  answer = async () => { throw new Error('down'); };
  const r = await get({ refresh: true });
  assert.deepStrictEqual([r.ok, r.failed, done(r)], [true, true, ['A']]);
  assert.strictEqual(data.getGame(1).achSyncedAt, OLD, 'it still counts as old');
});

test('a note written while Steam answers is in what the sheet reads next', async () => {
  let release;
  const steamAnswer = unlocked('A', 'B');
  answer = () => new Promise(r => { release = () => r(steamAnswer()); });
  const refresh = get({ refresh: true });
  assert.strictEqual((await handlers['achievements:update']({}, 1, 'B', { userNote: 'after the boss' })).ok, true);
  release();
  assert.strictEqual((await refresh).failed, false);
  const r = await get({ local: true });
  assert.deepStrictEqual([r.stale, done(r), r.achievements.find(a => a.achievementApiName === 'B').userNote], [false, ['A', 'B'], 'after the boss']);
});
