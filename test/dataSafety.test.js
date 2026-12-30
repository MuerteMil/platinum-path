'use strict';
// Data safety: removed achievements stay removed, and a data file that cannot be read or is
// damaged is never overwritten.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ach = require('../src/main/achLogic');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pp-safe-'));
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf-8'));
const corruptCopies = (dir) => fs.readdirSync(dir).filter(n => n.includes('.corrupt-'));
function freshData() {
  delete require.cache[require.resolve('../src/main/data')];
  return require('../src/main/data');
}
/** A data folder with one game, and a backup of it. */
function sample() {
  const dir = tmp();
  const data = freshData();
  data.init({ userData: dir, safeStorage: null });
  data.setSettings({ steamId: '76561198000000000', autoBackupDir: path.join(dir, 'my "copies"') });
  data.createGame(1, { name: 'One', notes: 'from backup' });
  data.setAchGame(1, { meta: {}, list: { A: { achievementApiName: 'A', userNote: 'from backup' } } });
  const backup = path.join(dir, 'backup.json');
  fs.writeFileSync(backup, JSON.stringify(data.exportPayload()));
  // What changed after the backup
  data.updateGameFromUI(1, { notes: 'newer' });
  data.updateAchievementUserData(1, 'A', { userNote: 'newer' });
  data.flushAll();
  return { dir, backup, lib: path.join(dir, 'library.json'), achFile: path.join(dir, 'achievements.json') };
}

test('an achievement Steam removed does not come back until a new schema has it', () => {
  const sch = (...n) => n.map(apiName => ({ apiName, displayName: apiName }));
  const ply = (o) => Object.entries(o).map(([apiname, achieved]) => ({ apiname, achieved, unlocktime: achieved ? 100 : 0 }));
  let list = {};
  let game = { achTotal: 0, achUnlocked: 0 };
  const sync = (schema, player, firstSync = false) => {
    const r = ach.mergeAchievements({ appid: 1, prevList: list, schema, player: ply(player), nowIso: 'x', firstSync });
    list = r.list;
    const s = ach.summarize(list, {});
    const c = ach.completionUpdate(game, s, 1e12);
    game = { ...game, ...s, ...c };
    return { total: `${s.achUnlocked}/${s.achTotal}`, just: c.justCompleted, alert: !!c.newAchAlert, changes: r.changes.map(x => x.changeType) };
  };
  assert.strictEqual(sync(sch('A', 'B', 'OLD'), { A: 1, B: 1, OLD: 0 }, true).total, '2/3');
  list.OLD.userNote = 'mine';
  assert.deepStrictEqual(sync(sch('A', 'B'), { A: 1, B: 1 }), { total: '2/2', just: true, alert: false, changes: ['removed'] });
  // Between schemas, whether or not the player's list still names it, and at the next schema: nothing happens
  const quiet = { total: '2/2', just: false, alert: false, changes: [] };
  assert.deepStrictEqual(sync(null, { A: 1, B: 1 }), quiet);
  assert.deepStrictEqual(sync(null, { A: 1, B: 1, OLD: 0 }), quiet);
  assert.deepStrictEqual(sync(sch('A', 'B'), { A: 1, B: 1 }), quiet);
  assert.strictEqual(list.OLD.preservedLocalOnly, true);
  assert.strictEqual(list.OLD.userNote, 'mine');
  // Steam puts it back
  assert.strictEqual(sync(sch('A', 'B', 'OLD'), { A: 1, B: 1, OLD: 0 }).total, '2/3');
  assert.strictEqual(list.OLD.preservedLocalOnly, false);
});

test('an empty schema does not remove the achievements of a game that has them', () => {
  const prevList = { A: { achievementApiName: 'A', displayName: 'A', unlocked: true } };
  const { list, changes } = ach.mergeAchievements({ appid: 1, prevList, schema: [], player: [{ apiname: 'A', achieved: 1, unlocktime: 5 }], nowIso: 'x', firstSync: false });
  assert.strictEqual(ach.summarize(list, {}).achTotal, 1);
  assert.deepStrictEqual(changes, []);
});

test('a locked data file: tried again, and never overwritten if it stays locked', () => {
  for (const which of ['library.json', 'achievements.json']) {
    const { dir } = sample();
    const before = fs.readFileSync(path.join(dir, which), 'utf-8');
    const names = fs.readdirSync(dir).sort();
    const read = fs.readFileSync;
    let locked = Infinity;
    fs.readFileSync = (f, ...a) => {
      if (path.basename(String(f)) === which && locked-- > 0) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
      return read(f, ...a);
    };
    try {
      const data = freshData();
      assert.throws(() => data.init({ userData: dir, safeStorage: null }), (e) => e.kind === 'store_unreadable' && path.basename(e.file) === which);
      data.flushAll(); // what the app does when it closes
      locked = 0;
      assert.strictEqual(fs.readFileSync(path.join(dir, which), 'utf-8'), before);
      assert.deepStrictEqual(fs.readdirSync(dir).sort(), names);
      locked = 2; // free again after a moment
      const later = freshData();
      assert.strictEqual(later.init({ userData: dir, safeStorage: null }), true);
      assert.strictEqual(later.getGame(1).name, 'One');
    } finally { fs.readFileSync = read; }
  }
});

test('a damaged library: quitting changes nothing, restoring keeps the newer achievements', () => {
  const s = sample();
  const broken = fs.readFileSync(s.lib, 'utf-8').slice(0, -20);
  fs.writeFileSync(s.lib, broken);
  const names = fs.readdirSync(s.dir).sort();

  let info = null;
  let data = freshData();
  assert.strictEqual(data.init({ userData: s.dir, safeStorage: null, onDamaged: (i) => { info = i; return false; } }), false);
  data.flushAll();
  assert.deepStrictEqual([info.library, info.achievements], [true, false]);
  assert.strictEqual(info.backupDir, path.join(s.dir, 'my "copies"')); // read from the damaged text
  assert.strictEqual(fs.readFileSync(s.lib, 'utf-8'), broken);
  assert.deepStrictEqual(fs.readdirSync(s.dir).sort(), names);

  // A backup that is damaged too is skipped
  const bad = path.join(s.dir, 'bad.json');
  fs.writeFileSync(bad, '{');
  data = freshData();
  const copy = data.firstUsableBackup([bad, path.join(s.dir, 'missing.json'), s.backup]);
  assert.deepStrictEqual([copy.file, copy.games], [s.backup, 1]);
  assert.strictEqual(data.firstUsableBackup([bad]), null);

  assert.strictEqual(data.init({ userData: s.dir, safeStorage: null, onDamaged: () => copy.json }), true);
  assert.strictEqual(data.getGame(1).notes, 'from backup');
  assert.strictEqual(data.getAchGame(1).list.A.userNote, 'newer');
  assert.strictEqual(data.getSettings().autoBackupDir, path.join(s.dir, 'my "copies"'));
  assert.strictEqual(readJson(s.lib).games[1].notes, 'from backup');
  assert.strictEqual(corruptCopies(s.dir).length, 1);
  assert.strictEqual(fs.readFileSync(path.join(s.dir, corruptCopies(s.dir)[0]), 'utf-8'), broken);
});

test('damaged achievements: restored from the backup, the library stays as it was', () => {
  const s = sample();
  fs.writeFileSync(s.achFile, '\0\0\0\0');
  const data = freshData();
  data.init({ userData: s.dir, safeStorage: null, onDamaged: (i) => { assert.deepStrictEqual([i.library, i.achievements], [false, true]); return readJson(s.backup); } });
  assert.strictEqual(data.getGame(1).notes, 'newer');
  assert.strictEqual(data.getAchGame(1).list.A.userNote, 'from backup');
  assert.strictEqual(readJson(s.achFile).games[1].list.A.userNote, 'from backup');
  assert.strictEqual(corruptCopies(s.dir).length, 1);
});

test('a damaged library can be left behind: the app starts empty and keeps the damaged file', () => {
  const s = sample();
  fs.writeFileSync(s.lib, '{"games":');
  const data = freshData();
  assert.strictEqual(data.init({ userData: s.dir, safeStorage: null, locale: 'es-ES', onDamaged: () => null }), true);
  assert.strictEqual(Object.keys(data.getGames()).length, 0);
  assert.strictEqual(data.getSettings().language, 'spanish');
  assert.strictEqual(fs.readFileSync(s.lib, 'utf-8'), '{"games":'); // not touched until there is something to save
  data.flushAll();
  assert.strictEqual(corruptCopies(s.dir).length, 1);
  assert.deepStrictEqual(readJson(s.lib).games, {});
});
