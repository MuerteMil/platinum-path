'use strict';
// Automatic backups (2.0): one copy of the library a day, in a folder the player can choose
// (by default <userData>/backups/auto). Only the newest N copies are kept, and only files this
// module wrote (platinum-path-auto_*.json) are ever deleted. The API key is never included
// (exportPayload leaves it out).

const fs = require('fs');
const path = require('path');
const data = require('./data');

const PREFIX = 'platinum-path-auto_';
const FILE_RE = /^platinum-path-auto_\d{4}-\d{2}-\d{2}_\d{4}(?:-\d+)?\.json$/;
const MIN_GAP = 20 * 60 * 60 * 1000;   // at most about once a day
const CHECK_EVERY = 3 * 60 * 60 * 1000;

let timer = null;
let first = null;

function defaultDir() { return path.join(data.userDataPath(), 'backups', 'auto'); }
function folder() { const s = data.getSettings(); return s.autoBackupDir || defaultDir(); }

function stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

/** Copies in a folder, newest first. Only files with this module's name pattern. */
function list(dir = folder()) {
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => FILE_RE.test(n)); } catch { return []; }
  return names.map(name => {
    let st = null;
    try { st = fs.statSync(path.join(dir, name)); } catch {}
    return st ? { name, path: path.join(dir, name), size: st.size, mtimeMs: st.mtimeMs } : null;
  }).filter(Boolean).sort((a, b) => b.name.localeCompare(a.name));
}

/** Deletes the oldest copies beyond `keep`. Returns the names deleted. */
function prune(dir, keep) {
  const removed = [];
  for (const f of list(dir).slice(Math.max(1, keep))) {
    try { fs.unlinkSync(f.path); removed.push(f.name); } catch {}
  }
  return removed;
}

/** Writes a copy now. */
function runNow(now = new Date()) {
  const dir = folder();
  try { fs.mkdirSync(dir, { recursive: true }); } catch (err) { return { ok: false, error: 'folder', dir }; }
  data.flushAll();
  let file = path.join(dir, `${PREFIX}${stamp(now)}.json`);
  for (let i = 2; fs.existsSync(file) && i < 50; i++) file = path.join(dir, `${PREFIX}${stamp(now)}-${i}.json`);
  try {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data.exportPayload(), null, 1), 'utf-8');
    fs.renameSync(tmp, file);
  } catch (err) {
    return { ok: false, error: 'write', dir };
  }
  data.setLastAutoBackup(now.getTime());
  const removed = prune(dir, data.getSettings().autoBackupKeep);
  return { ok: true, filePath: file, dir, removed: removed.length, count: list(dir).length };
}

/** Runs if enabled, the library is not empty and the last copy is older than about a day. */
function maybeRun(now = new Date()) {
  const s = data.getSettings();
  if (!s.autoBackup) return { ok: true, skipped: 'disabled' };
  if (!Object.keys(data.getGames()).length) return { ok: true, skipped: 'empty' };
  if (now.getTime() - data.getLastAutoBackup() < MIN_GAP && list().length) return { ok: true, skipped: 'recent' };
  return runNow(now);
}

function status() {
  const s = data.getSettings();
  const dir = folder();
  const files = list(dir);
  return { ok: true, enabled: !!s.autoBackup, dir, defaultDir: defaultDir(), custom: !!s.autoBackupDir, keep: s.autoBackupKeep, last: data.getLastAutoBackup(), files: files.slice(0, 20).map(({ name, size, mtimeMs }) => ({ name, size, mtimeMs })) };
}

function start() {
  stop();
  first = setTimeout(() => { try { maybeRun(); } catch {} }, 20000);
  timer = setInterval(() => { try { maybeRun(); } catch {} }, CHECK_EVERY);
  if (first.unref) first.unref();
  if (timer.unref) timer.unref();
}
function stop() { if (first) clearTimeout(first); if (timer) clearInterval(timer); first = timer = null; }

module.exports = { runNow, maybeRun, status, list, prune, folder, defaultDir, start, stop, FILE_RE };
