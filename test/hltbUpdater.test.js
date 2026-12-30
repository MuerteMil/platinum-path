'use strict';
// HowLongToBeat retries, and telling the portable ZIP from the installed app.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const data = require('../src/main/data');
const hltb = require('../src/main/hltb');
const updater = require('../src/main/updater');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pp-misc-'));

test('HowLongToBeat: a failed lookup is tried again when the player asks, or an hour later', async (t) => {
  data.init({ userData: tmp(), safeStorage: null });
  data.createGame(1, { name: 'G1' });
  t.after(() => hltb._setFetch((...a) => fetch(...a)));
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
