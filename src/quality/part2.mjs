const snapshot = (row) => {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    throw new TypeError('A quality frame must be an object');
  }
  const { at, source, id, version, status, score } = row;
  return { at, source, id, version, status, score };
};

// Four raw values form a timeline anchor. No coercion, timestamps are not
// normalized, and embedded separators cannot collide across source/ID.
function anchor(index, row, create = false) {
  let level = index;
  for (const key of [row.at, row.source, row.id]) {
    if (!level.has(key)) {
      if (!create) return undefined;
      level.set(key, new Map());
    }
    level = level.get(key);
  }
  if (!level.has(row.version) && create) {
    level.set(row.version, { rows: [], cursor: 0, exact: new Map() });
  }
  return level.get(row.version);
}

function queue(group, { status, score }, create = false) {
  if (!group.exact.has(status)) {
    if (!create) return undefined;
    group.exact.set(status, new Map());
  }
  const scores = group.exact.get(status);
  if (!scores.has(score) && create) {
    scores.set(score, { rows: [], cursor: 0 });
  }
  return scores.get(score);
}

/**
 * Compare six-field simulated replay frames as a multiset. For each precise
 * at/source/id/version, consume exact status/score matches before pairing any
 * unmatched copies. A changed anchor is missed + extra, not a guessed join.
 * Wrong pairs follow expected order; their actual member is the first
 * remaining observed copy of that anchor. Extra follows observed order.
 */
export function evaluate(frames, expected) {
  if (!Array.isArray(frames) || !Array.isArray(expected)) {
    throw new TypeError('Both quality inputs must be arrays');
  }

  const index = new Map();
  const observed = [];
  for (const value of frames) {
    const row = snapshot(value);
    const entry = { row, used: false };
    observed.push(entry);
    const group = anchor(index, row, true);
    group.rows.push(entry);
    queue(group, row, true).rows.push(entry);
  }

  const unmatched = [];
  for (const value of expected) {
    const row = snapshot(value);
    const group = anchor(index, row);
    const equal = group && queue(group, row);
    if (equal && equal.cursor < equal.rows.length) {
      equal.rows[equal.cursor++].used = true;
    } else {
      unmatched.push({ row, group });
    }
  }

  const missed = [];
  const wrong = [];
  for (const { row, group } of unmatched) {
    if (group) {
      while (group.cursor < group.rows.length && group.rows[group.cursor].used) {
        group.cursor += 1;
      }
      if (group.cursor < group.rows.length) {
        const entry = group.rows[group.cursor++];
        entry.used = true;
        wrong.push({ expected: row, actual: entry.row });
        continue;
      }
    }
    missed.push(row);
  }

  const extra = observed.filter(({ used }) => !used).map(({ row }) => row);
  return { missed, extra, wrong };
}
