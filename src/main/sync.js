'use strict';
// Sync engine.
// - Only one sync runs at a time (manual + automatic can't overlap).
// - 1 GetOwnedGames call per run, then only games that changed (playtime moved,
//   never synced, or stale > 24 h) get their achievements refreshed.
// - Schema cached 7 days, global % cached 3 days.
// - Emits progress / done events to the renderer.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const data = require('./data');
const steam = require('./steam');
const { SUMMARY_V, mergeAchievements, summarize, completionUpdate, setProgress } = require('./achLogic');

const DAY = 24 * 60 * 60 * 1000;
const SCHEMA_TTL = 7 * DAY;
const PCT_TTL = 3 * DAY;
const STALE_GAME = DAY;
const SETS_V = 2; // 2.1 also keeps what hidden achievements ask for: read once again for older data

const PRIVATE_LIMIT = 3; // private games in a row before deciding that it is the whole profile

let running = null;
const addedMeanwhile = new Set(); // games added while a sync was running
let languageMeanwhile = false;  // the language of the names was changed during a run
let emit = () => {};
let notify = () => {};
let timer = null;

function configure({ emitter, notifier }) {
  if (emitter) emit = emitter;
  if (notifier) notify = notifier;
}

function isRunning() { return !!running; }

function credentials() {
  const s = data.getSettings();
  return { key: data.getApiKey(), steamId: String(s.steamId || '').trim(), language: data.steamLanguage() };
}

// ---------- icons ----------
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i; // not valid file names on Windows

/** Fix stored icon addresses (old host, empty gray icon) in place. */
function normalizeIcons(list) {
  for (const a of Object.values(list || {})) {
    if (!a || typeof a !== 'object') continue;
    a.iconUrl = steam.normalizeIconUrl(a.iconUrl);
    a.iconGrayUrl = steam.normalizeIconUrl(a.iconGrayUrl);
  }
}

async function downloadIcons(appid, list) {
  const dir = data.achievementIconDir(appid);
  const jobs = [];
  const used = new Set(); // Windows file names are case-insensitive
  for (const a of Object.values(list)) {
    let base = String(a.achievementApiName || '').replace(/[^\w.-]/g, '_');
    if (!base) continue;
    if (RESERVED.test(base)) base = `_${base}`;
    while (used.has(base.toLowerCase())) base += '_';
    used.add(base.toLowerCase());
    for (const [urlKey, pathKey, suffix] of [['iconUrl', 'localIconPath', ''], ['iconGrayUrl', 'localGrayIconPath', '_gray']]) {
      const file = path.join(dir, `${base}${suffix}.jpg`);
      const legacy = path.join(dir, `${base}${suffix}.png`); // 1.x saved jpg data with .png name
      if (exists(file)) { a[pathKey] = file; continue; }
      if (exists(legacy)) { a[pathKey] = legacy; continue; }
      if (!a[urlKey]) continue;
      jobs.push({ urls: steam.iconCandidates(a[urlKey]), file, a, pathKey });
    }
  }
  if (!jobs.length) return;
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  let i = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const j = jobs[i++];
      for (const url of j.urls) {
        if (await steam.downloadFile(url, j.file, fs)) { j.a[j.pathKey] = j.file; break; }
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}
function exists(f) { try { return fs.statSync(f).size > 0; } catch { return false; } }

// ---------- one game ----------
// Only one refresh per game at a time: the "now playing" refresh and a full sync
// could otherwise read the same old data and record the same unlock twice.
const inFlight = new Map();

/**
 * Refresh one game. Notifications (new achievements, 100%, new achievements added
 * to a finished game) are sent from here, so they also fire when the refresh comes
 * from "now playing" and not only from a full sync.
 */
function syncGame(appid, opts = {}) {
  const id = Number(appid);
  if (inFlight.has(id)) return inFlight.get(id);
  const p = doSyncGame(id, opts)
    .then((r) => { if (r && opts.notify !== false) notifyResult(r); return r; })
    .finally(() => inFlight.delete(id));
  inFlight.set(id, p);
  return p;
}

/** What the player wrote or marked while Steam was answering wins over what was read before. */
function keepUserChanges(list, meta, current) {
  for (const [apiName, now] of Object.entries(current.list || {})) {
    const a = list[apiName];
    if (!a || !now) continue;
    a.userNote = now.userNote || '';
    a.missable = !!now.missable;
    a.excluded = !!now.excluded;
    if (Array.isArray(now.tags)) a.tags = now.tags;
  }
  if (current.meta && current.meta.dlcNotOwned) meta.dlcNotOwned = current.meta.dlcNotOwned;
}

/**
 * The "new achievements" notice of a finished game: how many arrived since it was at 100%, and
 * which DLCs they may come from. `alert` is what this sync says: a new one, null (100% again) or nothing.
 */
function newAchNotice(game, alert, summary, list, meta) {
  const open = game.newAchAlert;
  if (alert === undefined && open) {
    alert = { at: open.at, added: (Number(open.added) || 0) + Math.max(0, summary.achTotal - (Number(game.achTotal) || 0)) };
  }
  if (!alert) return alert;
  // Only a DLC that is all new and has nothing unlocked: otherwise the player clearly has it.
  const since = new Date(alert.at).toISOString();
  const dlc = new Map();
  for (const s of setProgress(list, meta)) {
    if (!s.dlcAppId || !s.owned || !s.total) continue;
    const isNew = !s.unlocked && Object.values(list).every(a => (Number(a.groupId) || 0) !== s.id || a.firstSeenAt >= since);
    if (!isNew) dlc.set(s.dlcAppId, null);
    else if (!dlc.has(s.dlcAppId)) dlc.set(s.dlcAppId, { appid: s.dlcAppId, name: s.name || '' });
  }
  return { ...alert, dlc: [...dlc.values()].filter(Boolean) };
}

async function doSyncGame(appid, { forceSchema = false } = {}) {
  const id = Number(appid);
  const game = data.getGame(id);
  if (!game) return null;
  const cred = credentials();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const ach = data.getAchGame(id);
  const meta = { ...(ach.meta || {}) };
  const prevList = ach.list || {};
  // Also treat data migrated from 1.x (no schema timestamp yet) as a first sync,
  // so the history/notifications are not flooded with old unlocks.
  const firstSync = Object.keys(prevList).length === 0 || !meta.schemaAt;

  // 1) Player achievements (one call). Errors like 'auth'/'private' bubble up.
  const player = await steam.getPlayerAchievements({ key: cred.key, steamId: cred.steamId, appid: id, language: cred.language });
  if (data.getGame(id) !== game) return null; // removed, or a backup was restored, while waiting
  if (player.noStats && Number(game.achTotal) > 0) {
    // Steam sometimes says "no stats" for a game that does have achievements (outages, games
    // being updated). Never throw away progress we already have because of that.
    data.patchGame(id, { achSyncedAt: now, syncError: null });
    return { appid: id, newlyUnlocked: [], completed: false };
  }
  if (player.noStats) {
    data.patchGame(id, { noStats: true, achTotal: 0, achUnlocked: 0, achSyncedAt: now, syncError: null });
    return { appid: id, newlyUnlocked: [], completed: false };
  }

  // 2) Schema only when needed.
  const unknown = player.list.some(p => !prevList[p.apiname]);
  let schema = null;
  const needSchema = forceSchema || firstSync || unknown || meta.lang !== cred.language || !meta.schemaAt || now - meta.schemaAt > SCHEMA_TTL;
  if (needSchema) {
    try {
      schema = await steam.getSchema({ key: cred.key, appid: id, language: cred.language });
      meta.schemaAt = now;
      meta.lang = cred.language;
    } catch (err) {
      if (err.kind === 'auth') throw err;
      schema = null; // keep local data
    }
  }

  // 2b) Achievement sets (no key needed). Refreshed together with the schema; if Steam
  // does not answer, the previous sets are kept and it is tried again a day later.
  const hadSets = !!(meta.sets && Array.isArray(meta.sets.groups));
  let sets = null;
  const needSets = needSchema || !meta.setsAt || meta.setsV !== SETS_V || meta.setsLang !== cred.language;
  if (needSets && (needSchema || !meta.setsTriedAt || now - meta.setsTriedAt > DAY)) {
    meta.setsTriedAt = now;
    sets = await steam.getAchievementSets({ appid: id, language: cred.language });
    if (sets) {
      meta.sets = { hash: sets.hash, version: sets.version, groups: sets.groups };
      meta.setsAt = now;
      meta.setsV = SETS_V;
      meta.setsLang = cred.language;
    }
  }
  // The first time sets arrive, totals can change (archived achievements stop counting):
  // that must not show a "100%!" celebration for something the player did long ago.
  const firstSets = !hadSets && !!sets;

  // 3) Global % (rarity) when stale.
  let globalPct = null;
  if (!meta.pctAt || now - meta.pctAt > PCT_TTL || firstSync) {
    globalPct = await steam.getGlobalPercentages(id);
    if (globalPct) meta.pctAt = now;
  }

  const { list, changes } = mergeAchievements({
    appid: id, prevList, schema, player: player.list, globalPct, nowIso, firstSync, sets
  });

  normalizeIcons(list);
  await downloadIcons(id, list);
  // Nothing below waits: from here to the last write, nobody else can change the data.
  if (data.getGame(id) !== game) {
    if (!data.hasGame(id)) { try { fs.rmSync(data.achievementIconDir(id), { recursive: true, force: true }); } catch {} }
    return null;
  }
  keepUserChanges(list, meta, data.getAchGame(id));
  data.setAchGame(id, { meta, list });
  data.pushChanges(changes);

  const summary = summarize(list, meta);
  const comp = completionUpdate(game, summary, now);
  const { justCompleted, justCompletedFirst, regained, ...compPatch } = comp;
  const hadNotice = game.newAchAlert;
  const notice = newAchNotice(game, compPatch.newAchAlert, summary, list, meta);
  if (notice !== undefined) compPatch.newAchAlert = notice;
  // A finished game is no longer "playing", "100% target" or "on hold".
  if (justCompleted && game.status) compPatch.status = '';
  data.patchGame(id, {
    ...summary,
    ...compPatch,
    noStats: false,
    achSyncedAt: now,
    playtimeAtSync: game.playtimeMinutes ?? null,
    syncError: null
  });

  const newlyUnlocked = changes.filter(c => c.changeType === 'unlocked');
  // The rarest one goes in the notice, with its name (it is unlocked: no spoiler any more).
  const best = newlyUnlocked.map(c => list[c.achievementApiName]).filter(Boolean)
    .sort((a, b) => (a.globalPct ?? 101) - (b.globalPct ?? 101))[0];
  return {
    appid: id,
    name: game.name,
    newlyUnlocked,
    best: best ? { name: best.displayName, pct: best.globalPct ?? null } : null,
    added: changes.filter(c => c.changeType === 'added').length,
    completed: justCompleted && !firstSync && !firstSets, // no celebrations for old data or new counting rules
    regained,
    newAchAlert: !!notice && notice.added > (hadNotice ? Number(hadNotice.added) || 0 : 0)
  };
}

// ---------- full run ----------
/**
 * @param {object} opts
 * @param {boolean} opts.force     refresh every game (manual "Sync now")
 * @param {number[]} opts.only     restrict to these appids (e.g. just added)
 */
function syncAll(opts = {}) {
  if (running) {
    for (const id of opts.only || []) addedMeanwhile.add(Number(id));
    if (opts.reason === 'language') languageMeanwhile = true;
    return running;
  }
  running = doSync(opts)
    .finally(() => { running = null; })
    .then((res) => { syncMeanwhile(res); return res; });
  return running;
}

/** Games added, or a language chosen, during the last run. If it failed they wait for the next one. */
function syncMeanwhile(res) {
  const language = languageMeanwhile;
  languageMeanwhile = false;
  const only = [...addedMeanwhile].filter(id => { const g = data.getGame(id); return g && !g.achSyncedAt; });
  addedMeanwhile.clear();
  if (res.ok && language) syncAll({ force: true, reason: 'language' }).catch(() => {}); // every game, the new ones too
  else if (res.ok && only.length) syncAll({ only, reason: 'added' }).catch(() => {});
}

async function doSync({ force = false, only = null, reason = 'manual' } = {}) {
  const cred = credentials();
  if (!cred.key || !cred.steamId) {
    const res = { ok: false, error: 'missing_credentials', synced: 0 };
    emit('sync:done', res);
    return res;
  }
  emit('sync:start', { reason });

  // Refresh names / hours / covers for all games with a single call.
  let owned = [];
  try {
    owned = await steam.getOwnedGames(cred);
  } catch (err) {
    const res = { ok: false, error: err.kind || 'network', synced: 0 };
    emit('sync:done', res);
    return res;
  }
  const ownedMap = new Map(owned.map(g => [g.appid, g]));
  const now = Date.now();
  const toSync = [];
  const ids = only ? only.map(Number) : data.getSelected();

  for (const id of ids) {
    const g = data.getGame(id);
    if (!g) continue;
    const og = ownedMap.get(id);
    if (og) {
      data.patchGame(id, {
        name: og.name,
        hours: og.playtimeMinutes / 60,
        playtimeMinutes: og.playtimeMinutes,
        lastPlayedSec: og.lastPlayedSec || g.lastPlayedSec || 0,
        coverUrl: g.coverUrl || og.coverUrl,
        owned: true
      });
    }
    const playtimeChanged = og && og.playtimeMinutes !== g.playtimeAtSync;
    const stale = !g.achSyncedAt || now - g.achSyncedAt > STALE_GAME;
    // Steam updates playtime only when a session ends, so also refresh games
    // played in the last 3 days and the ones marked "in progress".
    const lastPlayed = (og && og.lastPlayedSec) || g.lastPlayedSec || 0;
    const recentlyPlayed = lastPlayed && now - lastPlayed * 1000 < 3 * DAY;
    const active = g.status === 'in_progress';
    if (force || only || stale || playtimeChanged || recentlyPlayed || active) toSync.push(id);
  }

  const result = { ok: true, synced: 0, errors: 0, newlyUnlocked: 0, completed: [], newAch: [] };
  let fatal = null;
  let privateInARow = 0;
  for (let i = 0; i < toSync.length; i++) {
    const id = toSync[i];
    const g = data.getGame(id);
    emit('sync:progress', { done: i, total: toSync.length, name: (g && g.name) || `App ${id}` });
    try {
      const r = await syncGame(id);
      result.synced++;
      privateInARow = 0;
      if (r) {
        result.newlyUnlocked += r.newlyUnlocked.length;
        if (r.completed) result.completed.push({ appid: r.appid, name: r.name });
        if (r.newAchAlert) result.newAch.push(r.name);
      }
    } catch (err) {
      result.errors++;
      data.patchGame(id, { syncError: err.kind || 'error' });
      // One private game is only that game; several in a row are the profile.
      privateInARow = err.kind === 'private' ? privateInARow + 1 : 0;
      if (err.kind === 'auth' || err.kind === 'ratelimit' || privateInARow >= PRIVATE_LIMIT) { fatal = err.kind; break; }
    }
  }

  if (fatal) { result.ok = false; result.error = fatal; }
  const worked = !fatal && (result.synced > 0 || !result.errors);
  if (worked && (!only || !data.getLastSync())) data.setLastSync(Date.now());
  result.at = data.getLastSync();
  result.checked = ids.length;

  emit('sync:done', result);
  return result;
}

let unlockNotifs = 0;
function notifyResult(r) {
  // Every 100% is celebrated from here, wherever the refresh came from (a full sync, "now
  // playing", closing the game or opening its sheet). Before 2.1 the last two lost it.
  if (r.completed) { emit('celebrate', { appid: r.appid, name: r.name, again: !!r.regained }); notify({ kind: 'completed', body: r.name, appid: r.appid }); }
  else if (r.newlyUnlocked && r.newlyUnlocked.length) notifyUnlocks(r);
  if (r.newAchAlert) notify({ kind: 'newAch', body: r.name, appid: r.appid });
}
function notifyUnlocks(r) {
  if (unlockNotifs > 5) return; // avoid flooding after a long time offline
  unlockNotifs++;
  const tm = setTimeout(() => { unlockNotifs = Math.max(0, unlockNotifs - 1); }, 60000);
  if (tm.unref) tm.unref();
  const info = { appid: r.appid, count: r.newlyUnlocked.length, name: r.best ? r.best.name : '', pct: r.best ? r.best.pct : null };
  emit('unlocked', { ...info, game: r.name });
  notify({ kind: 'unlocked', body: r.name, ...info });
}

// ---------- scheduling ----------
function schedule() {
  if (timer) clearInterval(timer);
  const minutes = Math.max(data.MIN_SYNC_MINUTES, Number(data.getSettings().syncMinutes) || 30);
  timer = setInterval(() => { syncAll({ reason: 'auto' }).catch(() => {}); }, minutes * 60000);
}

function stop() { if (timer) clearInterval(timer); timer = null; }

/**
 * Recalculate a game's totals from its stored achievements (after the player marks an
 * achievement as "does not count" or says they do not have a DLC). No Steam calls.
 */
function recompute(appid, { countingChanged = false } = {}) {
  const id = Number(appid);
  const game = data.getGame(id);
  if (!game) return null;
  const ach = data.getAchGame(id);
  const summary = summarize(ach.list || {}, ach.meta || {});
  const patch = { ...summary };
  const done = summary.achTotal > 0 && summary.achUnlocked >= summary.achTotal;
  if (done && !game.completedAtSec) {
    patch.completedAtSec = summary.lastCountedSec || summary.lastUnlockTimeSec || Math.floor(Date.now() / 1000);
    patch.completedByRules = countingChanged; // 100% only thanks to "does not count" / "I don't have this DLC"
  }
  // …and if the player changes their mind it was never finished: no date, no "lost 100%".
  if (countingChanged && !done && game.completedByRules) { patch.completedAtSec = null; patch.completedByRules = false; }
  if (done && game.newAchAlert) patch.newAchAlert = null;
  data.patchGame(id, patch);
  return data.getGame(id);
}

/** The player says whether they have a DLC whose achievement set Steam lists for this game. */
function setDlcOwned(appid, dlcAppId, owned) {
  const id = Number(appid);
  const dlc = Number(dlcAppId);
  if (!data.getGame(id) || !(dlc > 0)) return null;
  const ach = data.getAchGame(id);
  const meta = { ...(ach.meta || {}) };
  const notOwned = new Set((meta.dlcNotOwned || []).map(Number));
  if (owned) notOwned.delete(dlc); else notOwned.add(dlc);
  meta.dlcNotOwned = [...notOwned];
  data.setAchGame(id, { ...ach, meta });
  const game = data.getGame(id);
  const notice = game.newAchAlert;
  if (!owned && notice && (notice.dlc || []).some(d => d.appid === dlc)) {
    const gone = game.achTotal - summarize(ach.list || {}, meta).achTotal;
    data.patchGame(id, { newAchAlert: { ...notice, added: Math.max(1, notice.added - gone), dlc: notice.dlc.filter(d => d.appid !== dlc) } });
  }
  return recompute(id, { countingChanged: true });
}

/** Set progress for the UI (empty when the game has no sets). */
function setsForUI(appid) {
  const ach = data.getAchGame(appid);
  return setProgress(ach.list || {}, ach.meta || {});
}

/** Icon addresses for the UI: Steam's current host, plus file:// URLs for cached icons. */
function iconUrls(a) {
  return {
    iconUrl: steam.normalizeIconUrl(a.iconUrl),
    iconGrayUrl: steam.normalizeIconUrl(a.iconGrayUrl),
    localIconUrl: a.localIconPath && exists(a.localIconPath) ? pathToFileURL(a.localIconPath).href : '',
    localGrayIconUrl: a.localGrayIconPath && exists(a.localGrayIconPath) ? pathToFileURL(a.localGrayIconPath).href : ''
  };
}

/** Achievements for the UI, with file:// URLs for cached icons. */
function achievementsForUI(appid) {
  const ach = data.getAchGame(appid);
  return Object.values(ach.list || {}).map(a => ({ ...a, ...iconUrls(a) }));
}

/**
 * 2.0: games synced before "next target" existed get their summary filled in from the stored
 * achievements (no Steam calls), so their cards can show it at once.
 */
function backfillSummaries() {
  let n = 0;
  for (const g of Object.values(data.getGames())) {
    if (!g || !(Number(g.achTotal) > 0) || Number(g.summaryV) === SUMMARY_V) continue;
    if (!Object.keys((data.getAchGame(g.appid) || {}).list || {}).length) continue; // nothing to work from yet
    try { recompute(g.appid); n++; } catch {}
  }
  return n;
}

module.exports = { configure, syncAll, syncGame, schedule, stop, isRunning, achievementsForUI, iconUrls, recompute, setDlcOwned, setsForUI, backfillSummaries };
