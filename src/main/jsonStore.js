'use strict';
// Small JSON file store with atomic, debounced writes.
// Replaces electron-store: same file location/format (userData/<name>.json),
// but data lives in memory and is written at most once every `delay` ms,
// instead of rewriting the whole file on every single change.

const fs = require('fs');
const path = require('path');

const READ_TRIES = 6;
const READ_WAIT_MS = 300;
/** Blocks for a moment. Only used at start, before there is a window, while a file is locked. */
function wait(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

/** The file is there but cannot be read (locked, no permission). Going on would overwrite it. */
class StoreUnreadableError extends Error {
  constructor(file, cause) {
    super(`Could not read ${file}: ${cause && cause.message}`);
    this.kind = 'store_unreadable';
    this.file = file;
    this.cause = cause;
  }
}

class JsonStore {
  constructor(file, defaults = {}, { delay = 400 } = {}) {
    this.file = file;
    this.defaults = defaults;
    this.delay = delay;
    this.timer = null;
    this.damaged = null; // text of a file that could not be parsed, until it is replaced
    this.data = this._load();
  }

  _load() {
    let raw = null;
    for (let i = 1; raw === null; i++) {
      try {
        raw = fs.readFileSync(this.file, 'utf-8');
      } catch (err) {
        if (err.code === 'ENOENT') return structuredClone(this.defaults); // first run
        if (i >= READ_TRIES) throw new StoreUnreadableError(this.file, err);
        wait(READ_WAIT_MS); // e.g. an antivirus or a sync tool has it open
      }
    }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      return { ...structuredClone(this.defaults), ...parsed };
    } catch (err) {
      this.damaged = raw;
      console.error('[store] could not parse %s (%s)', this.file, err.message);
      return structuredClone(this.defaults);
    }
  }

  get(key) { return this.data[key]; }

  set(key, value) {
    this.data[key] = value;
    this.save();
  }

  replaceAll(next) {
    this.data = { ...structuredClone(this.defaults), ...(next || {}) };
    this.save();
  }

  /** Schedule a debounced write. */
  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, this.delay);
  }

  /** Write now (atomic: temp file + rename). */
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const tmp = `${this.file}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      if (this.damaged !== null) {
        // Never lose a damaged file: it is replaced only once there is a copy next to it.
        fs.copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`);
        this.damaged = null;
      }
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, '\t'), 'utf-8');
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('[store] write failed for %s: %s', this.file, err.message);
    }
  }
}

module.exports = { JsonStore, StoreUnreadableError };
