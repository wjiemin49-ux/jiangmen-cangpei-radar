/**
 * Normalize a time-bounded Decision history before ranking or deciding stops.
 * Missing batches never synthesize decisions, and a terminal close cannot reopen.
 */
const STATUSES = new Set(["review", "verify", "reject", "watch", "closed"]);
const OFFSET = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/u;

function epoch(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value !== "string" || !OFFSET.test(value)) return NaN;
  const day = value.slice(0,10);
  const midnight = Date.parse(day + "T00:00:00Z");
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0,10) !== day) return NaN;
  return Date.parse(value);
}

const DECISION_FIELDS = ["score", "parts", "reasons", "quotes"];

function denseArray(value, predicate) {
  if (!Array.isArray(value)) return false;
  // Array.every skips holes. An unwritten position is not validated evidence.
  for (const entry of value) if (!predicate(entry)) return false;
  return true;
}

/** Validate the documented Decision fields without requiring nonempty evidence arrays. */
export function hasDecisionFields(decision) {
  if (!decision || typeof decision !== "object" || Array.isArray(decision)
      || !DECISION_FIELDS.every(field => Object.hasOwn(decision, field))) return false;
  const { score, parts, reasons, quotes, status } = decision;
  if (!denseArray(reasons, value => typeof value === "string")
      || !denseArray(quotes, value => typeof value === "string")
      || !Array.isArray(parts)) return false;

  // Fixed D1/C03 contract: verify the input, never assign or infer a score.
  if (score === null) return status !== "review" && parts.length === 0;
  if (!Number.isInteger(score) || score < 0 || score > 100) return false;
  if (status === "review" && score < 80) return false;
  if (status === "verify" && (score < 60 || score >= 80)) return false;
  if (status === "watch" && score >= 60) return false;
  if (status !== "review" && status !== "verify" && status !== "watch") return false;
  // D1 explicitly allows an empty parts array; retain the previously confirmed
  // review compatibility case, rather than invent an additional rejection.
  if (parts.length === 0) return status === "review";
  const caps = [30, 25, 20, 15, 10];
  return parts.length === caps.length && denseArray(parts, Number.isInteger)
    && parts.every((value, index) => value >= 0 && value <= caps[index])
    && parts.reduce((total, value) => total + value, 0) === score;
}

function isDecision(decision) {
  return decision !== null && typeof decision === "object"
    && typeof decision.source === "string" && decision.source.trim().length > 0
    && typeof decision.id === "string" && decision.id.trim().length > 0
    && Number.isSafeInteger(decision.version) && decision.version > 0
    && STATUSES.has(decision.status)
    && hasDecisionFields(decision);
}

export function prepareDigestInput(decisions, previous, now, complete) {
  const cutoff = epoch(now);
  if (!Number.isFinite(cutoff)) throw new TypeError("Digest requires an explicit, valid timestamp");
  if (!Array.isArray(decisions)) throw new TypeError("Digest decisions must be an array");
  if (!Array.isArray(previous)) throw new TypeError("Digest previous keys must be an array");

  // Same timestamp preserves source arrival order. Never sort by version: this
  // could retroactively insert a late old decision before the one it followed.
  const assessed = Array.from(decisions, (decision, index) => {
    const at = epoch(decision?.at);
    // Future rows with a known timestamp cannot decide this window.
    if (Number.isFinite(at) && at > cutoff) return null;
    // If the timestamp is invalid, there is no proof it belongs to the future.
    return { decision, index, at, valid: Number.isFinite(at) && isDecision(decision) };
  }).filter(row => row !== null);
  const ordered = assessed.filter(({ valid }) => valid)
    .sort((a, b) => a.at - b.at || a.index - b.index);

  const active = new Map();
  const history = [];
  for (const { decision, at } of ordered) {
    const key = JSON.stringify([decision.source, decision.id]);
    const prior = active.get(key);
    // An equal version is a replay here; ledger owns conflicting content.
    if (prior && (prior.status === "closed" || decision.version <= prior.version)) continue;
    active.set(key, { version: decision.version, status: decision.status });
    history.push(structuredClone(decision));
  }

  return {
    history,
    previous: [...new Set(previous.filter(key => typeof key === "string"))],
    now: new Date(cutoff).toISOString(),
    complete: complete === true && assessed.every(({ valid }) => valid),
  };
}

/** Preserve sibling ordering within a kind, but handle stopping before sending. */
export function mergeNotices(activity, stops, previous) {
  const seen = new Set(previous);
  const result = [];
  for (const notice of [...stops, ...activity]) {
    if (typeof notice?.key !== "string" || seen.has(notice.key)) continue;
    seen.add(notice.key);
    result.push(notice);
  }
  return result;
}

/** An unproven window can surface only an explicitly observed stop for a previously delivered item. */
export function finalizeDigest(complete, normal, stops, previous) {
  if (complete !== true) {
    return {
      state: "unknown",
      items: [],
      notices: mergeNotices([], stops.filter(notice => notice?.kind === "stop"), previous),
    };
  }
  return { state: normal.state, items: normal.items, notices: mergeNotices(normal.notices, stops, previous) };
}
