const statuses = new Set(["review", "verify", "reject", "watch", "closed"]);
const returnable = new Set(["review", "verify", "watch"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function hasVersion(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function hasDecision(decision) {
  return isRecord(decision) && hasText(decision.source) && hasText(decision.id) &&
    hasVersion(decision.version) && statuses.has(decision.status);
}

function sameKey(left, right) {
  return left.source === right.source && left.id === right.id;
}

function hasRowId(value) {
  return hasText(value) || (Number.isSafeInteger(value) && value >= 0);
}

function isOptionalText(value) {
  return value == null || typeof value === "string";
}

function snapshot(row) {
  return {
    source: row.source, id: row.id, version: row.version,
    rowId: row.rowId, note: row.note, owner: row.owner, state: row.state,
  };
}

function unavailable(conflict) {
  return { before: null, after: null, conflict };
}

/**
 * Models a change, never writes a row. Only the exact source/text ID selects
 * a row. The projected state is not a sales or old-table receipt.
 */
export function preview(rows, decision) {
  if (!Array.isArray(rows) || !hasDecision(decision)) return unavailable(true);

  let match = null;
  for (const row of rows) {
    if (!isRecord(row) || !sameKey(row, decision)) continue;
    if (match !== null || !hasVersion(row.version) || !hasRowId(row.rowId) ||
        !isOptionalText(row.note) || !isOptionalText(row.owner) || !isOptionalText(row.state)) {
      return unavailable(true);
    }
    match = row;
  }
  if (match === null) return unavailable(false);

  const before = snapshot(match);
  if (decision.version < before.version) return { before, after: null, conflict: true };

  const after = { ...before, version: decision.version };
  if (decision.status === "closed") {
    after.state = "awaiting-stop";
  } else if (decision.version > before.version) {
    // The previous version's owner and notes remain, not its confirmation.
    after.state = "awaiting-update";
  }
  return { before, after, conflict: false };
}

function isStopNotice(notice) {
  return isRecord(notice) && notice.kind === "stop" &&
    hasText(notice.source) && hasText(notice.id) && hasVersion(notice.version) &&
    hasText(notice.key);
}

/**
 * Internal entry point for a pending stop from the host's validated digest.
 * It works even when no current decision exists for this item. The host must
 * check that the notice is still active; this builds an intent, not a receipt.
 */
export function buildStopAction(notice, note = "") {
  if (!isStopNotice(notice) || typeof note !== "string") return null;

  const { source, id, version } = notice;
  return { source, id, version, action: "ack", note };
}

/**
 * decision is the latest host-validated decision for this source/text ID.
 * An older pending stop blocks claim/return here and is acked independently
 * using buildStopAction, never by changing the decision's version.
 */
export function buildAction(decision, action, note = "", stopNotice = null) {
  if (!hasDecision(decision) || typeof note !== "string") return null;

  const stop = isStopNotice(stopNotice) && sameKey(decision, stopNotice) &&
    stopNotice.version <= decision.version ? stopNotice : null;

  if (action === "ack") {
    if (stop?.version === decision.version) return buildStopAction(stop, note);
    // A bad or older explicit notice must not silently become a latest-version ack.
    if (stopNotice != null || decision.status !== "closed") return null;
  } else {
    // 过期线索与已关闭线索一样不可认领/退回：过期由宿主决策层判定后透传到这里。
    if (stop || decision.status === "closed" || decision.expired) return null;
    const allowed = (action === "claim" && decision.status === "review") ||
      (action === "return" && returnable.has(decision.status));
    if (!allowed) return null;
  }

  const { source, id, version } = decision;
  return { source, id, version, action, note };
}
