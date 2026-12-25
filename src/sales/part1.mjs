const STATE_LABEL = Object.freeze({
  review: '待人工', verify: '待补信息', reject: '暂不匹配',
  watch: '先观察', closed: '已撤回',
});
const STATE_KEYS = new Set(Object.keys(STATE_LABEL));
const ROW_STATE_LABEL = Object.freeze({
  open: '待接手', claimed: '已接手', returned: '已退回',
  'awaiting-update': '待核版本', 'awaiting-stop': '待确认停止',
  'seller-stopped': '等负责人', 'stop-confirmed': '已确认停止',
});
const ownArray = (value) => Array.isArray(value) ? value : [];
const identity = (entry) =>
  typeof entry?.source === 'string' && entry.source.length > 0 &&
  typeof entry?.id === 'string' && entry.id.length > 0
    ? JSON.stringify([entry.source, entry.id])
    : null;
const validVersion = (version) => Number.isSafeInteger(version) && version > 0;

function node(doc, tag, classes = '', value) {
  const el = doc.createElement(tag);
  if (classes) el.className = classes;
  if (typeof value === 'string') el.textContent = value;
  return el;
}
function wrap(el) {
  el.style.overflowWrap = 'anywhere';
  el.style.minWidth = '0';
  return el;
}
function info(doc, container, label, value) {
  container.append(node(doc, 'dt', 'text-secondary', label),
    wrap(node(doc, 'dd', 'mb-2', typeof value === 'string' && value ? value : '未提供')));
}
function listEvidence(doc, container, heading, values, fallback) {
  container.append(node(doc, 'h4', 'h5 mt-3 mb-1', heading));
  const lines = ownArray(values).filter((value) => typeof value === 'string' && value.length > 0);
  if (lines.length === 0) {
    container.append(node(doc, 'p', 'text-secondary mb-1', fallback));
    return;
  }
  const list = node(doc, 'ul', 'ps-3 mb-1');
  for (const line of lines) {
    const li = wrap(node(doc, 'li', 'mb-1', line));
    li.style.whiteSpace = 'pre-wrap';
    list.append(li);
  }
  container.append(list);
}

/**
 * D1 T07-105: paint the latest decision list and source-coverage state.
 * renderItem(article, decision, row|null, context) is an optional composition hook
 * for the C05 entry. renderStop(body, notice) handles an independently prepared
 * cross-version stop. These hooks are not public onAction. The render layer neither
 * creates notices nor mutates input.
 */
export function renderSales(root, view, { renderItem, renderStop } = {}) {
  const doc = root.ownerDocument;
  const page = wrap(node(doc, 'section', 'container-xl py-3'));
  page.setAttribute('aria-label', '线索处理');
  page.append(node(doc, 'h2', 'h1 mb-1', '线索处理'));
  page.append(node(doc, 'p', 'text-secondary mb-3',
    '先看依据和表格，再决定是否接手。不会替你发报价。'));

  const digest = view?.digest;
  const digestState = digest?.state === 'empty' || digest?.state === 'ok' ? digest.state : 'unknown';
  const decisions = new Map();
  const duplicates = new Set();
  let invalid = 0;
  for (const dec of ownArray(view?.decisions)) {
    const key = identity(dec);
    if (key === null || !validVersion(dec.version) || !STATE_KEYS.has(dec.status)) {
      invalid++;
      continue;
    }
    if (decisions.has(key)) duplicates.add(key);
    else decisions.set(key, dec);
  }
  const ready = [];
  const historic = [];
  for (const [key, dec] of decisions) {
    if (duplicates.has(key)) continue;
    (dec.status === 'review' ? ready : historic).push([key, dec]);
  }
  const completeness = wrap(node(doc, 'p', 'alert alert-secondary', 
    digestState === 'unknown'
      ? '收件来源未齐，暂不能判断今天有没有合适线索。这里只显示已收到的记录。'
      : digestState === 'empty'
        ? (ready.length ? '汇总为空，但还有待人工处理的线索，请核对。' : '今天的记录已核齐，没有待处理线索。')
        : '今天的记录已核齐。待人工：' + ready.length + ' 条。'));
  completeness.setAttribute('role', 'status');
  page.append(completeness);
  if (invalid || duplicates.size) {
    page.append(node(doc, 'p', 'alert alert-warning', '部分编号、版本或状态对不上，请先核对原件。'));
  }
  if (digestState === 'empty' && ready.length !== 0) {
    page.append(node(doc, 'p', 'alert alert-warning', '汇总结果与最新判断不一致，待处理线索已暂停。'));
  }

  // Match the original table by the pair of exact strings, never by a number or bare ID.
  const oldRows = new Map();
  for (const row of ownArray(view?.rows)) {
    const key = identity(row);
    if (key === null) continue;
    oldRows.set(key, oldRows.has(key) ? null : row);
  }
  const stopNotices = new Set();
  for (const notice of ownArray(digest?.notices)) {
    const key = identity(notice);
    if (key !== null && notice.kind === 'stop' && validVersion(notice.version)) {
      stopNotices.add(JSON.stringify([key, notice.version]));
    }
  }

  // The entry supplies authoritative, unconfirmed cross-version stops separately.
  // Do not derive a stop from a decision, old row, or cached render.
  const olderStops = new Map();
  for (const notice of ownArray(view?.pendingStops)) {
    const key = identity(notice);
    if (key === null || notice.kind !== 'stop' || !validVersion(notice.version)) continue;
    const latest = decisions.get(key);
    if (latest && notice.version === latest.version) continue;
    const stopKey = JSON.stringify([key, notice.version]);
    if (!olderStops.has(stopKey)) olderStops.set(stopKey, notice);
  }
  const olderIdentities = new Set([...olderStops.values()].map(identity));
  if (olderStops.size > 0) {
    const stops = wrap(node(doc, 'section', 'mt-3'));
    stops.setAttribute('aria-label', '旧版处理');
    stops.append(node(doc, 'h3', 'h2 mb-2', '旧版处理'));
    stops.append(node(doc, 'p', 'text-secondary', '这里只确认指定旧版，不能代表新版已停止。'));
    const list = wrap(node(doc, 'ul', 'list-unstyled mb-0'));
    for (const notice of olderStops.values()) {
      const card = wrap(node(doc, 'li', 'card mb-2'));
      const body = wrap(node(doc, 'div', 'card-body'));
      body.append(wrap(node(doc, 'h4', 'h3 mb-1', notice.id)));
      body.append(wrap(node(doc, 'p', 'mb-1', '来源：' + notice.source + ' · 待停止版本 ' + notice.version)));
      body.append(node(doc, 'p', 'mb-1', '还需销售和表格负责人确认停止。'));
      if (typeof renderStop === 'function') renderStop(body, notice);
      card.append(body);
      list.append(card);
    }
    stops.append(list);
    page.append(stops);
  }

  function group(title, entries) {
    if (!entries.length) return;
    page.append(node(doc, 'h3', 'h2 mt-4 mb-2', title));
    const grid = node(doc, 'div', 'row g-3');
    for (const [key, dec] of entries) {
      const col = wrap(node(doc, 'div', 'col-12 col-lg-6'));
      const article = wrap(node(doc, 'article', 'card h-100'));
      const body = wrap(node(doc, 'div', 'card-body'));
      const state = STATE_LABEL[dec.status];
      const pendingStop = stopNotices.has(JSON.stringify([key, dec.version]));
      const pendingOlderStop = olderIdentities.has(key);
      body.append(node(doc, 'p', 'text-secondary mb-1', state));
      body.append(wrap(node(doc, 'h4', 'h3 mb-1', dec.id)));
      body.append(wrap(node(doc, 'p', 'text-secondary mb-2', dec.source + ' · 版本 ' + dec.version)));
      if (pendingStop) {
        body.append(node(doc, 'p', 'alert alert-warning', '收到停止提醒，还需双方确认。'));
      }
      if (pendingOlderStop && dec.status === 'review') {
        body.append(node(doc, 'p', 'alert alert-warning', '另一版还没确认停止，暂不能接手当前版。'));
      }
      const score = typeof dec.score === 'number' && Number.isFinite(dec.score)
        ? String(dec.score)
        : '未给分';
      body.append(node(doc, 'p', 'fw-bold mb-2', '评分：' + score));
      listEvidence(doc, body, '判断依据', dec.reasons, '暂时没有判断说明。');
      listEvidence(doc, body, '原话摘录', dec.quotes, '暂时没有可核对的原话。');

      const row = oldRows.get(key) ?? null;
      body.append(node(doc, 'h4', 'h5 mt-3 mb-1', '表格记录（模拟）'));
      if (oldRows.has(key) && row === null) {
        body.append(node(doc, 'p', 'text-secondary', '匹配到多条表格记录，暂不判断。'));
      } else if (row === null) {
        body.append(node(doc, 'p', 'text-secondary', '没有找到对应的表格记录。'));
      } else {
        const fields = node(doc, 'dl', 'mb-1');
        info(doc, fields, '表格行号', row.rowId);
        info(doc, fields, '负责人', row.owner);
        info(doc, fields, '当前状态', ROW_STATE_LABEL[row.state] || row.state);
        info(doc, fields, '备注', row.note);
        body.append(fields);
        if (row.version !== dec.version) {
          body.append(node(doc, 'p', 'alert alert-warning', '表格记录版本不同，不能确认当前版本。'));
        }
      }
      const blocked = (digestState === 'empty' && dec.status === 'review') ||
        (oldRows.has(key) && row === null) || (pendingOlderStop && dec.status === 'review');
      if (typeof renderItem === 'function') renderItem(body, dec, row,
        { digestState, pendingStop, pendingOlderStop, blocked });
      article.append(body);
      col.append(article);
      grid.append(col);
    }
    page.append(grid);
  }
  group('待人工处理', ready);
  group('其他记录', historic);
  root.replaceChildren(page);
}
