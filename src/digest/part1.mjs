// T07-104 candidate. Side-effect-free: the caller owns delivery and its durable acknowledgement.
const STATUSES = new Set(['review', 'verify', 'reject', 'watch', 'closed']);
const CST_MS = 8 * 60 * 60 * 1000;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function time(value) {
  return typeof value === 'string' && ISO.test(value) ? Date.parse(value) : NaN;
}
function civil(ms) {
  const utcShifted = new Date(ms + CST_MS);
  return { day: utcShifted.toISOString().slice(0, 10), afterNine: utcShifted.getUTCHours() >= 9 };
}
function rows(decisions, cutoff) {
  return (Array.isArray(decisions) ? decisions : [])
    .map((d, index) => ({ d, index, ms: time(d?.at) }))
    .filter(({ d, ms }) => Number.isFinite(ms) && ms <= cutoff &&
      typeof d.source === 'string' && d.source !== '' && typeof d.id === 'string' && d.id !== '' &&
      Number.isSafeInteger(d.version) && d.version > 0 && STATUSES.has(d.status))
    .sort((a, b) => a.ms - b.ms || a.index - b.index);
}
function identity(d) {
  return JSON.stringify([d.source, d.id]);
}
function isUrgent(d) {
  // Part 4 defines 5 as less than one work hour and 80 as the review floor.
  // D1 daily policy sets 90 as the threshold for a new high-priority review.
  return d.status === 'review' && Number.isFinite(d.score) && d.score >= 80 &&
    (d.score >= 90 || (Array.isArray(d.parts) && d.parts[3] === 5));
}
// D1 §04 and the upstream Decision contract: consume, never rescore.
// This guards normal dispatch independently of part3; stopping stays in part2.
const SCORE_CAPS = [30, 25, 20, 15, 10];
function hasDecisionScoreFields(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d) || !STATUSES.has(d.status) ||
      !['score', 'parts', 'reasons', 'quotes'].every(k => Object.hasOwn(d, k))) return false;
  const strings = value => Array.isArray(value) && [...value].every(x => typeof x === 'string');
  if (!Array.isArray(d.parts) || !strings(d.reasons) || !strings(d.quotes)) return false;
  const {status, score, parts} = d;
  if (score === null) return status !== 'review' && parts.length === 0;
  if (!Number.isInteger(score) || score < 0 || score > 100 ||
      status === 'reject' || status === 'closed') return false;
  if ((status === 'review' && score < 80) ||
      (status === 'verify' && (score < 60 || score >= 80)) ||
      (status === 'watch' && score >= 60)) return false;
  // Preserve D1's explicit empty-parts review compatibility, not an inferred score.
  // Actual scored C03 output has five parts; non-review scoring requires all five.
  if (parts.length === 0) return status === 'review';
  return parts.length === SCORE_CAPS.length &&
    [...parts].every((n, i) => Number.isInteger(n) && n >= 0 && n <= SCORE_CAPS[i]) &&
    parts.reduce((total, n) => total + n, 0) === score;
}
function hasArrivedIncompleteDecision(decisions, cutoff) {
  return (Array.isArray(decisions) ? Array.from(decisions) : []).some(d => {
    const at = time(d?.at);
    return (!Number.isFinite(at) || at <= cutoff) && !hasDecisionScoreFields(d);
  });
}
function byCurrent(decisions, cutoff) {
  const current = new Map();
  for (const { d, ms } of rows(decisions, cutoff)) {
    const id = identity(d);
    const old = current.get(id);
    if (old && (old.d.status === 'closed' || d.version < old.d.version)) continue;
    current.set(id, {
      d,
      ms,
      urgentSince: isUrgent(d) ? (old?.urgentSince ?? ms) : null,
    });
  }
  return [...current.values()];
}
function clone(d) {
  const copy = {};
  for (const field of ['source', 'id', 'version', 'at', 'status', 'score', 'parts', 'reasons', 'quotes']) {
    if (Object.hasOwn(d, field)) copy[field] = Array.isArray(d[field]) ? [...d[field]] : d[field];
  }
  return copy;
}
export function currentDecisions(decisions, now) {
  const ms = time(now);
  return Number.isFinite(ms) ? byCurrent(decisions, ms).map(({ d }) => clone(d)) : [];
}
function dailyKey(kind, source, id, version, day) {
  return JSON.stringify([kind, source, id, version, day]);
}
function sentOnDay(previous, day) {
  const sent = new Set();
  const urgent = new Set();
  let batchDone = false;
  let hasDailyRows = false;
  for (const value of (Array.isArray(previous) ? previous : [])) {
    if (typeof value !== 'string') continue;
    let tuple;
    try { tuple = JSON.parse(value); } catch { continue; }
    if (!Array.isArray(tuple) || tuple.length !== 5) continue;
    const [kind, source, id, version, date] = tuple;
    if (typeof date !== 'string' || !DAY.test(date) || date !== day) continue;
    if (kind !== 'daily' && kind !== 'urgent') continue;
    const empty = kind === 'daily' && source === '' && id === '' && version === 0;
    if (!empty && (typeof source !== 'string' || source === '' || typeof id !== 'string' ||
      id === '' || !Number.isSafeInteger(version) || version <= 0)) continue;
    sent.add(dailyKey(kind, source, id, version, day));
    if (empty) batchDone = true;
    else if (kind === 'daily') hasDailyRows = true;
    else urgent.add(identity({ source, id }));
  }
  return { sent, urgent, batchDone, hasDailyRows };
}
function notice(kind, d, day) {
  return {
    key: dailyKey(kind, d.source, d.id, d.version, day),
    id: d.id, source: d.source, version: d.version, kind,
  };
}
function compareText(a, b) {
  return a < b ? -1 : (a > b ? 1 : 0);
}
function priority(a, b) {
  return (b.d.score ?? -Infinity) - (a.d.score ?? -Infinity) ||
    a.ms - b.ms || compareText(a.d.source, b.d.source) || compareText(a.d.id, b.d.id);
}

/**
 * The receiver persists every per-row key plus the batch-done key together. On a nonempty
 * batch, the receiver adds the batch-done key only after the whole snapshot commits.
 * The empty batch returns the batched control receipt ('' / '' / version 0), not a lead.
 * If only some row keys are known (legacy/partial), recover the still-valid 09:00 rows
 * without adding later rows. A delayed snapshot's missing items require its durable manifest.
 * Incomplete coverage or an invalid arrived Decision produces unknown, not "zero":
 * no new items, daily or urgent, even if the upstream coverage flag was true.
 * Known stops for previously delivered items are handled independently by part2.
 */
export function dailyAndUrgent(decisions, previous, now, complete) {
  const ms = time(now);
  if (complete !== true || !Number.isFinite(ms) || hasArrivedIncompleteDecision(decisions, ms)) {
    return { state: 'unknown', items: [], notices: [] };
  }
  const { day, afterNine } = civil(ms);
  const active = byCurrent(decisions, ms).filter(({ d }) => d.status === 'review').sort(priority);
  const items = active.map(({ d }) => clone(d));
  const state = items.length ? 'ok' : 'empty';
  const { sent, urgent: usedUrgent, batchDone, hasDailyRows } = sentOnDay(previous, day);
  const daily = afterNine && !batchDone;
  const notices = [];
  if (daily && !hasDailyRows) {
    if (active.length) notices.push(...active.map(({ d }) => notice('daily', d, day)));
    else notices.push(notice('daily', { source: '', id: '', version: 0 }, day));
  } else if (daily) {
    const atNine = Date.parse(day + 'T09:00:00+08:00');
    const snapshot = new Map(byCurrent(decisions, atNine).map(({ d }) => [identity(d), d]));
    for (const { d } of active) {
      const earlier = snapshot.get(identity(d));
      if (earlier?.status === 'review' && earlier.version === d.version &&
          !sent.has(dailyKey('daily', d.source, d.id, d.version, day))) {
        notices.push(notice('daily', d, day));
      }
    }
  }
  const justDaily = new Set(notices.map(n => n.key));
  // Do not duplicate the same version as urgent when it is in today's daily snapshot.
  for (const { d, urgentSince } of active) {
    if (urgentSince === null || civil(urgentSince).day !== day || usedUrgent.has(identity(d))) continue;
    const k = dailyKey('daily', d.source, d.id, d.version, day);
    if (sent.has(k) || justDaily.has(k)) continue;
    notices.push(notice('urgent', d, day));
  }
  return { state, items, notices };
}
