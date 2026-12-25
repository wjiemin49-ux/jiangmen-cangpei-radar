// D1 T07-106 test helpers only. Never imported by the product entry point.
// All source rows and recovery traces passed explicitly; no I/O, clock or model.
const MINUTES = ['find', 'check', 'handoff', 'correct', 'maintain', 'reset'];
const PHASES = ['before', 'offline', 'restored', 'replayed', 'reset'];
const NOTICES = new Set(['daily', 'urgent', 'stop']);
const STATES = new Set(['ok', 'empty', 'unknown']);
const failInput = (path) => { throw new TypeError('invalid ' + path); };
const safe = (n, name, signed = false) =>
  Number.isSafeInteger(n) && (signed || n >= 0) ? n : failInput(name);
const known = (n, name) => n === undefined || n === null ? null : safe(n, name);
const sum = (xs, name) => xs.reduce((a, b) => safe(a + b, name, true), 0);
const record = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const str = (x) => typeof x === 'string' && x.length > 0;
const positive = (x) => Number.isSafeInteger(x) && x > 0;
const clock = (s) => typeof s === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+08:00$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(Date.parse(s) + 8 * 60 * 60 * 1000).toISOString().slice(0, 19) === s.slice(0, 19);
const tuple = (x) => JSON.stringify(x);
const cny = (x, path) => { if (x?.currency !== undefined && x.currency !== 'CNY') failInput(path + '.currency'); };

function costArm(x, name) {
  if (!record(x) || !record(x.minutes)) failInput(name);
  cny(x, name);
  const minutes = Object.fromEntries(MINUTES.map((k) => [k, safe(x.minutes[k], name + '.minutes.' + k)]));
  const totalMinutes = sum(Object.values(minutes), name + '.minutes');
  const cashOutFen = safe(x.cashOutFen, name + '.cashOutFen');
  const settledNetBeforeToolFen = safe(x.settledNetBeforeToolFen, name + '.settledNetBeforeToolFen', true);
  return { minutes, totalMinutes, cashOutFen, settledNetBeforeToolFen,
    netCashFen: sum([settledNetBeforeToolFen, -cashOutFen], name + '.netCashFen'),
    qualified: safe(x.qualified, name + '.qualified') };
}

export function summarizeTrialCost(actual = null, simulated = null) {
  if (actual !== null && !record(actual)) failInput('actual');
  cny(actual, 'actual');
  const elapsedMs = known(actual?.elapsedMs, 'actual.elapsedMs');
  const modelCalls = known(actual?.modelCalls, 'actual.modelCalls');
  const modelFeeFen = known(actual?.modelFeeFen, 'actual.modelFeeFen');
  if (modelCalls === 0 && modelFeeFen !== null && modelFeeFen !== 0) failInput('actual.modelFeeFen with zero calls');
  const observed = { elapsedMs, modelCalls, modelFeeFen, currency: 'CNY' };
  if (simulated === null) return { actual: observed, simulated: null };
  if (!record(simulated)) failInput('simulated');
  cny(simulated, 'simulated');
  const baseline = costArm(simulated.baseline, 'simulated.baseline');
  const candidate = costArm(simulated.candidate, 'simulated.candidate');
  return {
    actual: observed,
    simulated: {
      baseline,
      candidate,
      currency: 'CNY',
      minutesSaved: baseline.totalMinutes - candidate.totalMinutes,
      netQualified: candidate.qualified - baseline.qualified,
      netCashDeltaFen: sum([candidate.netCashFen, -baseline.netCashFen], 'netCashDeltaFen'),
    },
  };
}

function validEntry(x) {
  return record(x) && str(x.source) && str(x.id) && positive(x.version);
}
function validItem(x) {
  return validEntry(x) && str(x.status);
}
function validNotice(x) {
  return validEntry(x) && str(x.key) && NOTICES.has(x.kind);
}
function validRow(x) {
  return validEntry(x) && str(x.rowId) && str(x.state) &&
    typeof x.note === 'string' && typeof x.owner === 'string';
}
function validPhase(p) {
  return record(p) && clock(p.at) && typeof p.complete === 'boolean' &&
    (p.cursor === null || str(p.cursor)) && record(p.digest) && STATES.has(p.digest.state) &&
    Array.isArray(p.digest.items) && p.digest.items.every(validItem) &&
    Array.isArray(p.published) && p.published.every(validNotice) &&
    Array.isArray(p.rows) && p.rows.every(validRow);
}
const asItem = (x) => [x.source, x.id, x.version, x.status];
const asNotice = (x) => [x.source, x.id, x.version, x.kind, x.key];
const asRow = (x) => [x.source, x.id, x.version, x.rowId, x.state, x.owner, x.note];
const asBag = (xs, project) => xs.map((x) => tuple(project(x))).sort();

// "published" records confirmed LOCAL receipts generated since the previous snapshot,
// not unsent digest intents, not delivery to any real destination. Reset is in a new session.
export function verifyRecovery(actual, expected) {
  const missing = [];
  const issues = [];
  const checkedPhases = [];
  const keys = new Set();
  const sameReceipt = new Set();
  const compare = (path, a, b) => {
    if (tuple(a) !== tuple(b)) issues.push({ check: path, expected: b, actual: a });
  };
  let last = null;
  for (const phase of PHASES) {
    const a = actual?.[phase];
    const e = expected?.[phase];
    if (!validPhase(a)) missing.push('actual.' + phase);
    if (!validPhase(e)) missing.push('expected.' + phase);
    if (!validPhase(a) || !validPhase(e)) continue;
    checkedPhases.push(phase);
    if (last !== null && a.at <= last) issues.push({ check: phase + '.at', expected: 'strictly increasing +08:00 observation', actual: a.at });
    last = a.at;
    for (const k of ['at', 'complete', 'cursor']) compare(phase + '.' + k, a[k], e[k]);
    compare(phase + '.digest.state', a.digest.state, e.digest.state);
    compare(phase + '.digest.items', asBag(a.digest.items, asItem), asBag(e.digest.items, asItem));
    compare(phase + '.published', asBag(a.published, asNotice), asBag(e.published, asNotice));
    compare(phase + '.rows', asBag(a.rows, asRow), asBag(e.rows, asRow));

    if (phase === 'before' && (a.cursor === null || a.rows.length === 0 || a.published.length === 0)) {
      missing.push('actual.before established cursor/row/prior receipt');
    }
    compare(phase + '.windowComplete', a.complete, phase !== 'offline');
    if (phase === 'offline') {
      compare('offline.unknownNotEmpty', a.digest.state, 'unknown');
      compare('offline.noNewAdmissions', a.digest.items.length, 0);
      compare('offline.noNewReceipt', a.published.filter((n) => n.kind !== 'stop').length, 0);
    }
    if (phase === 'restored' || phase === 'replayed') compare(phase + '.validCompleteView', a.digest.state === 'unknown', false);
    if (phase === 'reset') {
      compare('reset.cleared', [
        a.cursor, a.digest.state, a.digest.items.length, a.published.length, a.rows.length,
      ], [null, 'empty', 0, 0, 0]);
      continue;
    }
    for (const n of a.published) {
      const id = tuple([n.source, n.id, n.version, n.kind,
        n.kind === 'stop' ? null : a.at.slice(0, 10)]);
      if (keys.has(n.key) || sameReceipt.has(id)) issues.push({
        check: phase + '.duplicateReceipt', expected: 'one confirmed receipt per key and event', actual: asNotice(n),
      });
      keys.add(n.key);
      sameReceipt.add(id);
    }
  }
  return {
    verdict: issues.length ? 'fail' : (missing.length ? 'incomplete' : 'pass'),
    checkedPhases, missing, issues,
  };
}
