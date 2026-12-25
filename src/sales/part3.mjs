// C05 packaging helpers. This file does not write the original table or send a message.
const DECISION_STATES = new Set(["review", "verify", "reject", "watch", "closed"]);
const DIGEST_STATES = new Set(["ok", "empty", "unknown"]);
const NOTICE_KINDS = new Set(["daily", "urgent", "stop"]);
const FOCUS = "data-sales-focus";
const ITEM_FOCUS = "data-sales-item-focus";

const asList = value => Array.isArray(value) ? value : [];
const nonempty = value => typeof value === "string" && value.trim().length > 0;
const isVersion = value => Number.isSafeInteger(value) && value > 0;
const hasKey = value => value && nonempty(value.source) && nonempty(value.id);
const hasVersion = value => hasKey(value) && isVersion(value.version);
const identity = value => JSON.stringify([value.source, value.id]);
const entryVersion = value => JSON.stringify([value.source, value.id, value.version]);
const buttonKey = (value, action) => JSON.stringify([value.source, value.id, value.version, action]);
const stopFocus = value => JSON.stringify(["stop", value.source, value.id, value.version]);
const same = (a, b) => hasKey(a) && hasKey(b) && a.source === b.source && a.id === b.id;
const sameVersion = (a, b) => same(a, b) && a.version === b.version;
const stringValue = value => typeof value === "string" ? value : "";

function copyDecision(value) {
  return {
    ...value,
    score: Number.isFinite(value.score) ? value.score : null,
    parts: asList(value.parts).slice(),
    reasons: asList(value.reasons).filter(s => typeof s === "string"),
    quotes: asList(value.quotes).filter(s => typeof s === "string")
  };
}

// Public view contains latest decisions. A malformed mixed batch must not make a stale
// card actionable, nor erase separate items which happen to share an ID.
export function prepareSalesView(view) {
  const raw = view && typeof view === "object" ? view : {};
  const groups = new Map();
  let incomplete = false;
  if (!Array.isArray(raw.decisions) || !Array.isArray(raw.rows) ||
      !raw.digest || !DIGEST_STATES.has(raw.digest.state) ||
      !Array.isArray(raw.digest.items) || !Array.isArray(raw.digest.notices)) incomplete = true;
  for (const decision of asList(raw.decisions)) {
    if (!hasVersion(decision) || !DECISION_STATES.has(decision.status)) {
      incomplete = true;
      continue;
    }
    const key = identity(decision);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(copyDecision(decision));
  }
  const blocked = new Set();
  const uncertainDecision = new Set();
  const decisions = [];
  for (const [key, group] of groups) {
    const latestVersion = group.reduce((max, d) => Math.max(max, d.version), 0);
    const latest = group.filter(d => d.version === latestVersion);
    const first = latest[0];
    if (latest.length !== 1 || (first.status !== "closed" && group.some(d => d.status === "closed"))) {
      blocked.add(key);
      uncertainDecision.add(key);
      decisions.push({...first, status: "verify", score: null, parts: [],
        reasons: [...first.reasons, "同一来源和编号的版本有冲突，暂不操作"]});
    } else {
      decisions.push(first);
    }
  }
  const byIdentity = new Map(decisions.map(d => [identity(d), d]));
  const versionMatches = item => hasVersion(item) && sameVersion(item, byIdentity.get(identity(item)));
  const sourceDigest = raw.digest && typeof raw.digest === "object" ? raw.digest : {};
  const stops = new Map(), regular = [];
  for (const n of asList(sourceDigest.notices)) {
    if (!hasVersion(n) || !nonempty(n.key) || !NOTICE_KINDS.has(n.kind)) continue;
    const item = {key: n.key, source: n.source, id: n.id, version: n.version, kind: n.kind};
    // The upstream stop has its own version, not the current sales card's.
    if (n.kind === "stop") {
      if (!stops.has(entryVersion(n))) stops.set(entryVersion(n), item);
    } else if (versionMatches(n)) regular.push(item);
  }
  const digest = {
    state: !incomplete && DIGEST_STATES.has(sourceDigest.state) ? sourceDigest.state : "unknown",
    items: [...new Map(asList(sourceDigest.items).filter(versionMatches)
      .filter(item => !blocked.has(identity(item)))
      .map(item => [identity(item), copyDecision(byIdentity.get(identity(item)))])).values()],
    notices: [...stops.values(), ...regular]
  };
  const rows = [];
  for (const row of asList(raw.rows)) {
    if (!hasKey(row)) continue;
    rows.push({...row});
    if (!isVersion(row.version) || !nonempty(row.rowId) ||
        typeof row.note !== "string" ||
        (row.owner != null && typeof row.owner !== "string") ||
        typeof row.state !== "string") blocked.add(identity(row));
  }
  const pendingStops = [...stops.values()].filter(n =>
    !versionMatches(n) && !hasConfirmedStop(uniqueRow(rows, n), n));
  return {view: {...raw, decisions, digest, rows, pendingStops}, blocked,
    uncertainDecision, byIdentity, stops};
}

export function stopNoticeFor(notices, decision) {
  return asList(notices).find(n => n?.kind === "stop" && sameVersion(n, decision)) ?? null;
}

function uniqueRow(rows, target) {
  const matching = rows.filter(row => same(row, target));
  return matching.length === 1 ? matching[0] : null;
}

const receiptState = {claim: "claimed", return: "returned", ack: "stop-confirmed"};
function hasHostReceipt(row, action, target, waiting = null) {
  // Historical rows are valid without an active request. For a pending
  // claim/return, the host must read back the note sent with that request.
  return sameVersion(row, target) && nonempty(row.rowId) && nonempty(row.owner) &&
    row.state === receiptState[action] &&
    (!waiting || action === "ack" || row.note === waiting.note);
}

export function hasConfirmedStop(row, target) {
  return hasHostReceipt(row, "ack", target);
}

function element(doc, tag, text) {
  const node = doc.createElement(tag);
  if (typeof text === "string") node.textContent = text;
  return node;
}

function appendText(parent, tag, text) {
  const node = element(parent.ownerDocument, tag, text);
  parent.appendChild(node);
  return node;
}

function appendPreview(parent, projection) {
  if (!projection || (!projection.before && !projection.after)) return;
  const pol = element(parent.ownerDocument, "details");
  pol.className = "mt-2";
  appendText(pol, "summary", "查看表格改动（只预览）");
  for (const [label, row] of [["原行", projection.before], ["拟更新", projection.after]]) {
    if (!row) continue;
    const line = appendText(pol, "p",
      label + "：" + stringValue(row.rowId) + " · v" + row.version +
      " · 当前状态：" + stringValue(row.state) +
      " · 现有备注：" + stringValue(row.note));
    line.style.overflowWrap = "anywhere";
    line.style.whiteSpace = "pre-wrap";
  }
  parent.appendChild(pol);
}

function captureFocus(root) {
  const node = root.ownerDocument.activeElement;
  if (!node || !root.contains(node)) return null;
  const item = node.closest?.("[" + ITEM_FOCUS + "]");
  return {key: node.getAttribute?.(FOCUS), item: item?.getAttribute(ITEM_FOCUS) ?? null};
}

function focusAfter(root, snapshot, outlet) {
  if (!snapshot) return;
  const doc = root.ownerDocument;
  const active = doc.activeElement;
  if (active && active !== doc.body && active !== doc.documentElement &&
      active !== root && !root.contains(active)) return;
  const focusable = Array.from(root.querySelectorAll("[" + FOCUS + "]"));
  let target = snapshot.key
    ? focusable.find(n => n.getAttribute(FOCUS) === snapshot.key)
    : null;
  if (!target && snapshot.item) {
    target = Array.from(root.querySelectorAll("[" + ITEM_FOCUS + "]"))
      .find(n => n.getAttribute(ITEM_FOCUS) === snapshot.item);
  }
  if (!target) {
    target = outlet.querySelector("h1, h2, h3") ?? outlet;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  }
  target.focus?.({preventScroll: true});
}

function normalizedNote(original, addition) {
  const tail = stringValue(addition);
  if (!tail.trim()) return original;
  return original ? original + "\n" + tail : tail;
}

function trustedIntent(intent, decision, action, note) {
  if (!intent || typeof intent !== "object" ||
      Object.keys(intent).sort().join(",") !== "action,id,note,source,version" ||
      !sameVersion(intent, decision) || intent.action !== action || intent.note !== note) return null;
  return {source: decision.source, id: decision.id, version: decision.version, action, note};
}

const labels = {claim: "接手", return: "退回", ack: "确认停止"};

export function makeSalesMount(renderSales, preview, buildAction, buildStopAction = () => null) {
  if (![renderSales, preview, buildAction, buildStopAction].every(fn => typeof fn === "function")) {
    throw new TypeError("销售模块缺少已约定的内部接口");
  }
  const roots = new WeakMap();

  return function mount(root, view, onAction) {
    if (!root || !root.ownerDocument?.createElement || typeof root.replaceChildren !== "function") {
      throw new TypeError("销售台需要可用的 DOM 容器");
    }
    const snap = captureFocus(root);
    const doc = root.ownerDocument;
    let ctx = roots.get(root);
    if (!ctx) {
      const outlet = element(doc, "div");
      outlet.setAttribute("tabindex", "-1");
      outlet.style.minWidth = "0";
      const live = element(doc, "p");
      live.setAttribute("role", "status");
      live.setAttribute("aria-atomic", "true");
      live.className = "mb-2";
      live.style.overflowWrap = "anywhere";
      ctx = {outlet, live, ticket: 0, pending: new Map(), addition: new Map(), controls: new Map()};
      roots.set(root, ctx);
    }
    const generation = ++ctx.ticket;
    const {view: safe, blocked, uncertainDecision, byIdentity, stops} = prepareSalesView(view);
    const liveVersionKeys = new Set([...byIdentity.values()].map(entryVersion));
    for (const [key, old] of ctx.pending) {
      const v = entryVersion(old);
      const retained = old.action === "ack" && stops.has(v);
      const row = uniqueRow(safe.rows, old);
      const finished = hasHostReceipt(row, old.action, old, old);
      if ((!liveVersionKeys.has(v) && !retained) || finished) ctx.pending.delete(key);
      if (finished && old.action === "return") ctx.addition.delete(v);
    }
    for (const key of ctx.addition.keys()) {
      if (!liveVersionKeys.has(key)) ctx.addition.delete(key);
    }
    // Old promises can affect a refreshed DOM only for their own intent.
    ctx.controls.clear();
    if (ctx.live.parentElement !== root) root.replaceChildren(ctx.live, ctx.outlet);
    ctx.live.textContent = "";
    ctx.outlet.replaceChildren();

    function placeItem(body, focusKey) {
      const item = element(doc, "div");
      item.setAttribute(ITEM_FOCUS, focusKey);
      item.setAttribute("tabindex", "-1");
      item.style.minWidth = "0";
      item.style.maxWidth = "100%";
      item.style.overflowWrap = "anywhere";
      body.appendChild(item);
      return item;
    }

    function attachControls(item, target, choices, original, makeIntent) {
      if (typeof onAction !== "function") {
        appendText(item, "p", "只能查看；尚未连接本机确认记录。");
        return;
      }
      const allowed = [];
      for (const action of choices) {
        try {
          if (trustedIntent(makeIntent(action, original), target, action, original)) allowed.push(action);
        } catch {
          // Unavailable actions remain unrendered.
        }
      }
      if (allowed.length === 0) return;

      const versionKey = entryVersion(target);
      let note = null;
      if (allowed.includes("return")) {
        const label = element(doc, "label", "补充备注（保留原备注）");
        label.className = "form-label";
        note = element(doc, "textarea");
        note.className = "form-control";
        note.rows = 2;
        note.style.boxSizing = "border-box";
        note.style.maxWidth = "100%";
        note.setAttribute(FOCUS, buttonKey(target, "note"));
        note.value = ctx.addition.get(versionKey) ?? "";
        note.addEventListener("input", () => {
          if (generation === ctx.ticket) ctx.addition.set(versionKey, note.value);
        });
        label.appendChild(note);
        item.appendChild(label);
      }

      const controls = element(doc, "div");
      controls.setAttribute("role", "group");
      controls.setAttribute("aria-label", "本条线索操作");
      controls.style.display = "flex";
      controls.style.flexWrap = "wrap";
      controls.style.gap = "0.5rem";
      const active = new Map();
      const actionKey = a => buttonKey(target, a);
      const isWaiting = () => allowed.some(a => ctx.pending.has(actionKey(a)));
      const refresh = () => {
        for (const node of active.values()) node.setAttribute("aria-disabled", isWaiting() ? "true" : "false");
      };
      for (const action of allowed) {
        const btn = element(doc, "button", labels[action]);
        btn.type = "button";
        btn.className = action === "claim" ? "btn btn-primary" : "btn btn-outline-secondary";
        btn.setAttribute(FOCUS, buttonKey(target, action));
        btn.addEventListener("click", () => {
          if (generation !== ctx.ticket || !root.contains(btn) || isWaiting()) return;
          const intentNote = normalizedNote(original, note?.value ?? "");
          let request;
          try {
            request = trustedIntent(makeIntent(action, intentNote), target, action, intentNote);
          } catch {
            request = null;
          }
          if (!request) {
            ctx.live.textContent = "操作没提交，请重新核对当前版本。";
            return;
          }
          const dedup = actionKey(action);
          ctx.pending.set(dedup, request);
          refresh();
          const markFailed = () => {
            if (ctx.pending.get(dedup) !== request) return;
            ctx.pending.delete(dedup);
            const current = ctx.controls.get(versionKey);
            if (!current?.active.has(action)) return;
            current.refresh();
            ctx.live.textContent = "本机没收到确认（来源：" + target.source + "；编号：" +
              target.id + " v" + target.version + "）。尚未完成，请核对表格后再试。";
          };
          try {
            const result = onAction(request);
            if (result === false) {
              markFailed();
              return;
            }
            if (result && typeof result.then === "function") Promise.resolve(result)
              .then(value => { if (value === false) markFailed(); }, markFailed);
            if (ctx.pending.get(dedup) === request && ctx.controls.get(versionKey)?.active.has(action)) {
              ctx.live.textContent = "已提交，等待表格确认，暂未标记完成。";
            }
          } catch {
            markFailed();
          }
        });
        active.set(action, btn);
        controls.appendChild(btn);
      }
      ctx.controls.set(versionKey, {active, refresh, isWaiting});
      refresh();
      item.appendChild(controls);
    }

    function renderItem(body, decision, _matchingRow, state = {}) {
      if (!hasVersion(decision) || !sameVersion(decision, byIdentity.get(identity(decision)))) return;
      const item = placeItem(body, identity(decision));
      const matching = safe.rows.filter(r => same(r, decision));
      const row = matching.length === 1 ? matching[0] : null;
      const stop = stopNoticeFor(safe.digest.notices, decision);
      const needsStop = Boolean(stop) || decision.status === "closed";
      const newerRow = matching.some(r => isVersion(r.version) && r.version > decision.version);
      const canRequestStop = needsStop && !newerRow && !uncertainDecision.has(identity(decision));
      const hasOtherStop = [...stops.values()].some(n => same(n, decision) && n.version !== decision.version);
      let projection;
      try {
        projection = preview(safe.rows.map(row => ({...row})), copyDecision(decision));
      } catch {
        appendText(item, "p", "表格预览暂不可用，请负责人核对；没有改动表格。");
      }
      const blockedUpdate = state.blocked || blocked.has(identity(decision)) ||
        matching.length > 1 || !projection || projection.conflict || newerRow;
      const confirmed = !newerRow && !uncertainDecision.has(identity(decision)) &&
        hasConfirmedStop(row, decision);
      if (needsStop) appendText(item, "p", confirmed
        ? "已确认停止（本机表格回执）" : "等待确认停止；尚未标记完成");
      if (needsStop && confirmed) return;
      if (!needsStop && hasOtherStop) {
        appendText(item, "p", "另一版还没确认停止，当前版暂不能接手或退回。");
        return;
      }
      if (blockedUpdate || uncertainDecision.has(identity(decision))) {
        appendText(item, "p", canRequestStop
          ? "表格状态对不上，只能提交停止确认，不会改动表格。"
          : "表格或汇总状态需要核对，暂不能操作。");
        if (!canRequestStop) return;
      } else {
        appendPreview(item, projection);
      }
      if (!needsStop && safe.digest.state !== "ok") {
        appendText(item, "p", "当前批次暂不能开始新操作。");
        return;
      }

      const waitingClaim = ctx.pending.get(buttonKey(decision, "claim"));
      const waitingReturn = ctx.pending.get(buttonKey(decision, "return"));
      const claimRecorded = hasHostReceipt(row, "claim", decision, waitingClaim);
      const returnRecorded = hasHostReceipt(row, "return", decision, waitingReturn);
      if (!needsStop && returnRecorded) {
        appendText(item, "p", "本机表格已确认退回。");
      } else if (!needsStop && waitingReturn && hasHostReceipt(row, "return", decision)) {
        appendText(item, "p", "表格备注与本次不同，退回还没确认完成。");
      }
      const choices = needsStop ? ["ack"] :
        ["claim", "return"].filter(a => !(a === "claim" && claimRecorded) && !(a === "return" && returnRecorded));
      const original = stringValue(row?.note);
      attachControls(item, decision, choices, original,
        (action, note) => buildAction(copyDecision(decision), action, note, stop && {...stop}));
    }

    function renderStop(body, notice) {
      if (!hasVersion(notice) || notice.kind !== "stop") return;
      const exact = safe.pendingStops.find(n => sameVersion(n, notice) && n.key === notice.key);
      if (!exact) return;
      const item = placeItem(body, stopFocus(exact));
      const latest = byIdentity.get(identity(exact));
      appendText(item, "p", "等待确认停止，只处理这个旧版本。");
      if (!latest || latest.version < exact.version || uncertainDecision.has(identity(exact))) {
        appendText(item, "p", "找不到对应的新版本，暂时不能确认。");
        return;
      }
      const row = uniqueRow(safe.rows, exact);
      if (!row || !isVersion(row.version) || row.version > exact.version) {
        appendText(item, "p", "页面显示不代表旧表已更新，请负责人按编号和版本核对。");
      }
      const original = row && isVersion(row.version) && row.version <= exact.version
        ? stringValue(row.note) : "";
      attachControls(item, exact, ["ack"], original, (_action, note) => buildStopAction({...exact}, note));
    }

    try {
      renderSales(ctx.outlet, safe, {renderItem, renderStop});
      if ([...ctx.controls.values()].some(c => c.isWaiting())) {
        ctx.live.textContent = "已提交，等待表格确认，暂未标记完成。";
      }
    } catch {
      ctx.controls.clear();
      ctx.outlet.replaceChildren();
      appendText(ctx.outlet, "h2", "线索处理暂不可用");
      appendText(ctx.outlet, "p", "没有改动表格，请重新核对当前样本。");
    }
    focusAfter(root, snap, ctx.outlet);
  };
}
