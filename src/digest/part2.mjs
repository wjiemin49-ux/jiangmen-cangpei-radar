// T07-104 part2: pure notice identities and stop proposals.
// Only the caller can record a delivered notice or a person's acknowledgement.
const asVersion = (n) => Number.isSafeInteger(n) && n > 0;
const hasText = (s) => typeof s === 'string' && s.trim().length > 0;
const asIdentity = (source, id, version) =>
  hasText(source) && hasText(id) && asVersion(version);
const decisionStates = new Set(['review', 'verify', 'reject', 'watch', 'closed']);

function validDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const instant = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(instant) && new Date(instant).toISOString().slice(0, 10) === day;
}

function instant(at) {
  if (typeof at !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(at) ||
      !validDay(at.slice(0, 10))) return NaN;
  return Date.parse(at);
}

export function noticeKey(kind, source, id, version, day) {
  const row = asIdentity(source, id, version);
  if (kind === 'stop' && row) return JSON.stringify([kind, source, id, version]);
  const dailySentinel = kind === 'daily' && source === '' && id === '' && version === 0;
  if ((kind === 'urgent' || kind === 'daily') && (row || dailySentinel) && validDay(day)) {
    return JSON.stringify([kind, source, id, version, day]);
  }
  throw new TypeError('Invalid notice identity');
}

function previousRows(previous, day) {
  const rows = new Map();
  for (const key of previous) {
    if (typeof key !== 'string') continue;
    let tuple;
    try {
      tuple = JSON.parse(key);
    } catch {
      continue;
    }
    if (!Array.isArray(tuple)) continue;
    const [kind, source, id, version, sentDay] = tuple;
    if (!asIdentity(source, id, version)) continue; // The whole-digest sentinel isn't a row receipt.
    if (kind !== 'stop' && (typeof sentDay !== 'string' || sentDay > day)) continue;
    try {
      if (noticeKey(kind, source, id, version, sentDay) !== key) continue;
    } catch {
      continue;
    }
    const row = JSON.stringify([source, id]);
    const entry = rows.get(row) ?? { review: 0, stop: 0 };
    const field = kind === 'stop' ? 'stop' : 'review';
    entry[field] = Math.max(entry[field], version);
    rows.set(row, entry);
  }
  return rows;
}

export function stopNotices(decisions, previous, now, _complete) {
  const cutoff = instant(now);
  if (!Array.isArray(decisions) || !Array.isArray(previous) || !Number.isFinite(cutoff)) return [];
  const day = new Date(cutoff + 8 * 3600000).toISOString().slice(0, 10);
  const sent = previousRows(previous, day);
  const latest = new Map();
  const pendingStops = new Map();
  // Caller provides only observed history; reject future timestamps, stale/duplicate revisions
  // and any newer review after an observed terminal close. Equal-version conflicts belong to merge.
  for (const d of decisions) {
    if (!d || !asIdentity(d.source, d.id, d.version) || !decisionStates.has(d.status)) continue;
    const at = instant(d.at);
    if (!Number.isFinite(at) || at > cutoff) continue;
    const row = JSON.stringify([d.source, d.id]);
    const receipt = sent.get(row);
    if (!receipt?.review) continue;
    const last = latest.get(row);
    if (last && (last.status === 'closed' || d.version <= last.version)) continue;
    latest.set(row, d);
    // A newer review can be visible in history without having reached sales.
    // Only a delivered review supersedes stops older than that actual revision.
    if (d.status !== 'review' && d.version > receipt.review) pendingStops.set(row, d);
  }

  const notices = [];
  for (const [row, d] of pendingStops) {
    const receipt = sent.get(row);
    if (receipt.stop >= d.version) continue;
    // A further non-review update doesn't repeat an already delivered soft stop for
    // the same review episode. An explicit withdrawal can still issue a terminal stop.
    if (d.status !== 'closed' && receipt.stop > receipt.review) continue;
    const { source, id, version } = d;
    notices.push({ key: noticeKey('stop', source, id, version), source, id, version, kind: 'stop' });
  }
  // A missing row or incomplete batch does not itself mean removal. Conversely an
  // explicitly observed, newer removal remains actionable even in an incomplete batch.
  return notices;
}
