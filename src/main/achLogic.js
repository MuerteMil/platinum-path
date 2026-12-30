'use strict';
// Pure achievement logic (no Electron, no I/O) so it can be unit-tested.

// Rules shared with the interface (one place, so the card, the sheet and the planner agree).
const { stepFor, isMissable, isSuspect, pickNext } = require('../renderer/js/logic');

/**
 * Estimated 100% difficulty (1–10) from global unlock percentages.
 * The rarest achievement usually decides how hard a 100% is, but a single isolated
 * outlier (a bugged achievement, or one only cheaters have) should not push a game
 * to 10/10 on its own: when the rarest one is 4× rarer than the next and the game has
 * at least 5 achievements, the estimate goes down one step.
 */
function estimateDifficulty(percentages) {
  const vals = (percentages || []).map(Number).filter(n => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (!vals.length) return null;
  let d = stepFor(vals[0]);
  const isolated = vals.length >= 5 && vals[1] >= vals[0] * 4 && stepFor(vals[1]) < d;
  if (isolated && d >= 7) d -= 1;
  return d;
}

/**
 * Merge Steam data into the locally stored achievement list.
 * - Keeps achievements Steam no longer reports (marked preservedLocalOnly).
 * - Keeps user fields (userNote, missable).
 * - Returns the list of changes (unlocked / added / removed / relocked).
 */
function mergeAchievements({ appid, prevList, schema, player, globalPct, nowIso, firstSync, sets }) {
  const setMap = sets && sets.achievements ? sets.achievements : null;
  const list = {};
  const changes = [];
  const playerMap = new Map((player || []).map(a => [a.apiname, a]));
  // An empty schema for a game that has achievements is a failed answer, not "all were removed".
  const schemaList = Array.isArray(schema) && (schema.length || !Object.keys(prevList || {}).length) ? schema : null;
  const wasRemoved = (apiName) => !!(prevList || {})[apiName] && prevList[apiName].existsInCurrentSteamData === false;

  // Base set of names: schema when available, otherwise what we had + what the player API reports.
  // Only a new schema can bring back an achievement Steam removed (it is kept as it was, below).
  const names = schemaList
    ? schemaList.map(s => s.apiName)
    : Array.from(new Set([...Object.keys(prevList || {}), ...playerMap.keys()])).filter(n => !wasRemoved(n));
  const schemaMap = new Map((schemaList || []).map(s => [s.apiName, s]));

  for (const apiName of names) {
    const sch = schemaMap.get(apiName) || {};
    const prev = (prevList || {})[apiName] || {};
    const p = playerMap.get(apiName);
    const havePlayer = !!player;
    const unlocked = havePlayer ? (p ? Number(p.achieved) === 1 : !!prev.unlocked) : !!prev.unlocked;
    const t = havePlayer && p ? Number(p.unlocktime) : 0;
    const unlockTimeSec = unlocked ? (t > 0 ? t : (prev.unlockTimeSec || null)) : null;
    const pct = globalPct && apiName in globalPct ? globalPct[apiName] : (prev.globalPct ?? null);
    const setInfo = setMap && setMap[apiName] ? setMap[apiName] : null;

    const next = {
      appId: Number(appid),
      achievementApiName: apiName,
      displayName: sch.displayName || prev.displayName || (p && p.name) || apiName,
      description: sch.description || prev.description || (p && p.description) || '',
      hidden: typeof sch.hidden === 'boolean' ? sch.hidden : !!prev.hidden,
      // 2.1: what a hidden achievement asks for, when Steam gives it (shown only on request).
      hiddenDesc: (setInfo && setInfo.desc) || prev.hiddenDesc || '',
      unlocked,
      unlockTimeSec,
      unlockDate: unlockTimeSec ? new Date(unlockTimeSec * 1000).toISOString() : null,
      iconUrl: sch.icon || prev.iconUrl || '',
      iconGrayUrl: sch.icongray || prev.iconGrayUrl || '',
      localIconPath: prev.localIconPath || '',
      localGrayIconPath: prev.localGrayIconPath || '',
      globalPct: pct,
      userNote: prev.userNote || '',
      missable: !!prev.missable,
      tags: Array.isArray(prev.tags) ? prev.tags : (prev.missable ? ['missable'] : []),
      excluded: !!prev.excluded,                       // user: "does not count for 100%"
      groupId: setInfo ? setInfo.groupId : (Number(prev.groupId) || 0), // Steam achievement set
      archived: setInfo ? setInfo.archived : !!prev.archived,          // retired by the developer
      firstSeenAt: prev.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
      lastSyncedAt: nowIso,
      existsInCurrentSteamData: true,
      preservedLocalOnly: false
    };
    list[apiName] = next;

    const existedBefore = !!(prevList && prevList[apiName]);
    if (!existedBefore && !firstSync) {
      changes.push(change(appid, apiName, 'added', null, next.displayName, nowIso));
    }
    if (existedBefore && !prev.unlocked && unlocked) {
      changes.push(change(appid, apiName, 'unlocked', false, true, nowIso, unlockTimeSec));
    } else if (existedBefore && prev.unlocked && !unlocked && havePlayer) {
      changes.push(change(appid, apiName, 'relocked', true, false, nowIso));
    } else if (!existedBefore && firstSync === false && unlocked) {
      changes.push(change(appid, apiName, 'unlocked', false, true, nowIso, unlockTimeSec));
    }
  }

  // Achievements Steam removed (now or in an earlier sync): keep them locally, flagged.
  for (const [apiName, old] of Object.entries(prevList || {})) {
    if (list[apiName] || !old || typeof old !== 'object') continue;
    list[apiName] = { ...old, lastSyncedAt: nowIso, existsInCurrentSteamData: false, preservedLocalOnly: true };
    if (old.existsInCurrentSteamData !== false) changes.push(change(appid, apiName, 'removed', true, false, nowIso));
  }
  return { list, changes };
}

function change(appId, apiName, type, oldValue, newValue, changedAt, unlockTimeSec) {
  const c = { appId: Number(appId), achievementApiName: apiName, changeType: type, oldValue, newValue, changedAt };
  if (unlockTimeSec) c.unlockTimeSec = unlockTimeSec;
  return c;
}

// ---------- achievement sets ----------
/** Steam's order: the base game set (id 0) first, then by `order`, then by id. */
function orderedGroups(groups) {
  return (Array.isArray(groups) ? groups : []).slice().sort((a, b) =>
    ((a.id === 0 ? -1 : 0) - (b.id === 0 ? -1 : 0)) || (a.order - b.order) || (a.id - b.id));
}

/** What decides whether an achievement counts for 100%, from the game's stored meta. */
function countingRules(meta) {
  const groups = (meta && meta.sets && Array.isArray(meta.sets.groups)) ? meta.sets.groups : [];
  const notOwned = new Set(((meta && meta.dlcNotOwned) || []).map(Number));
  return { groupById: new Map(groups.map(g => [Number(g.id), g])), notOwned, groups };
}

/** Why an achievement does not count for 100% ('' when it counts). Mirrors Steam's rules. */
function exclusionReason(a, rules) {
  if (!a || a.existsInCurrentSteamData === false) return 'removed';
  const g = rules && rules.groupById.get(Number(a.groupId) || 0);
  if (a.archived || (g && g.archived)) return 'archived';
  if (g && (g.developerOnly || g.isPublic === false)) return 'hiddenSet';
  if (g && g.dlcAppId && rules.notOwned.has(Number(g.dlcAppId))) return 'dlc';
  if (a.excluded) return 'user';
  return '';
}

/** Version of the stored summary: games with an older one are recalculated at start (no Steam calls). */
const SUMMARY_V = 2;

/**
 * Game-level summary from the merged list. Only achievements that count are used:
 * still on Steam, not archived, not in a DLC set the player does not have, and not
 * marked by the player as "does not count". This matches Steam's own totals.
 */
function summarize(list, meta) {
  const rules = countingRules(meta);
  const live = Object.values(list || {}).filter(a => a && a.existsInCurrentSteamData !== false);
  const counted = live.filter(a => !exclusionReason(a, rules));
  const total = counted.length;
  const unlocked = counted.filter(a => a.unlocked).length;
  let last = null;
  for (const a of live) if (a.unlocked && a.unlockTimeSec) last = Math.max(last || 0, a.unlockTimeSec);
  let lastCounted = null; // the 100% date must not move with an achievement that does not count
  for (const a of counted) if (a.unlocked && a.unlockTimeSec) lastCounted = Math.max(lastCounted || 0, a.unlockTimeSec);
  const pcts = counted.map(a => a.globalPct).filter(p => p != null);
  const reasons = { archived: 0, dlc: 0, user: 0 };
  for (const a of live) { const r = exclusionReason(a, rules); if (r in reasons) reasons[r]++; }

  // Sets with at least one achievement that counts.
  const bySet = new Map();
  for (const a of counted) {
    const id = Number(a.groupId) || 0;
    const s = bySet.get(id) || { total: 0, unlocked: 0 };
    s.total++; if (a.unlocked) s.unlocked++;
    bySet.set(id, s);
  }
  const hasSets = rules.groups.length > 0 && bySet.size >= 2;
  const setsDone = hasSets ? [...bySet.values()].filter(s => s.total > 0 && s.unlocked >= s.total).length : null;

  const locked = counted.filter(a => !a.unlocked);
  const next = pickNext(locked);
  const doable = locked.filter(a => !isSuspect(a) && a.globalPct != null).map(a => Number(a.globalPct));

  return {
    achTotal: total,
    achUnlocked: unlocked,
    summaryV: SUMMARY_V,
    lastUnlockTimeSec: last,
    lastCountedSec: lastCounted,
    rarestPct: pcts.length ? Math.min(...pcts) : null,
    estDifficulty: estimateDifficulty(pcts),
    achNotCounted: reasons,           // { archived, dlc, user }
    setsTotal: hasSets ? bySet.size : null,
    setsDone,
    nextAch: next ? {
      api: next.ach.achievementApiName,
      name: next.ach.displayName || next.ach.achievementApiName,
      pct: next.pct,
      hidden: !!next.ach.hidden,          // a spoiler: the card does not show its name
      missable: next.missable
    } : null,
    // 2.1, for "Next platinum": what is left, not the whole game
    missableLeft: locked.filter(isMissable).length,
    suspectLeft: locked.filter(isSuspect).length,
    hardestLeftPct: doable.length ? Math.min(...doable) : null
  };
}

/** Per-set progress for the UI, in Steam's order (only sets with achievements still on Steam). */
function setProgress(list, meta) {
  const rules = countingRules(meta);
  const out = [];
  for (const g of orderedGroups(rules.groups)) {
    if (g.developerOnly || g.isPublic === false) continue;
    const inSet = Object.values(list || {}).filter(a => a && a.existsInCurrentSteamData !== false && (Number(a.groupId) || 0) === g.id);
    if (!inSet.length) continue;
    const counted = inSet.filter(a => !exclusionReason(a, rules));
    out.push({
      id: g.id, name: g.name, dlcAppId: g.dlcAppId || 0, archived: !!g.archived,
      owned: !(g.dlcAppId && rules.notOwned.has(g.dlcAppId)),
      total: counted.length, unlocked: counted.filter(a => a.unlocked).length, all: inSet.length
    });
  }
  return out;
}

/**
 * Decide game-level completion state after a sync.
 * Detects "you had 100% and Steam added new achievements".
 */
function completionUpdate(prevGame, summary, nowMs) {
  const prevTotal = Number(prevGame.achTotal) || 0;
  const prevUnlocked = Number(prevGame.achUnlocked) || 0;
  const wasDone = prevTotal > 0 && prevUnlocked >= prevTotal;
  const isDone = summary.achTotal > 0 && summary.achUnlocked >= summary.achTotal;
  const out = {};
  if (isDone) {
    if (!prevGame.completedAtSec) out.completedAtSec = summary.lastCountedSec || summary.lastUnlockTimeSec || Math.floor(nowMs / 1000);
    if (prevGame.newAchAlert) out.newAchAlert = null;
  } else if (wasDone && summary.achTotal > prevTotal) {
    out.newAchAlert = { at: nowMs, added: summary.achTotal - prevTotal };
  }
  out.justCompleted = isDone && !wasDone && prevTotal > 0;
  out.justCompletedFirst = isDone && !wasDone;
  out.regained = out.justCompleted && !!prevGame.completedAtSec; // it was 100% before new achievements came
  return out;
}

module.exports = { SUMMARY_V, pickNext, isMissable, isSuspect, estimateDifficulty, mergeAchievements, summarize, completionUpdate, orderedGroups, countingRules, exclusionReason, setProgress };
