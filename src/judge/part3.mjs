export const STATUS = Object.freeze(['review', 'verify', 'reject', 'watch', 'closed']);
const HOUR = 3600000;
const DAY = 86400000;
const BJ = 8 * HOUR;
const NS = '[0-9零〇一二两三四五六七八九十]';
const TIME = new RegExp(
  '(?:(今天|今日|当日|本日|明天|明日|次日|后天|後天|今晚|今早)|(?:(\\d{4})\\s*[年/-]\\s*)?(\\d{1,2})\\s*[月/-]\\s*(\\d{1,2})(?:\\s*[日号])?)?' +
  '\\s*(凌晨|上午|早上|中午|午后|下午|傍晚|晚上|晚间)?\\s*(' + NS + '{1,3})\\s*(?:[:：]\\s*(' + NS + '{1,3})|[点时](?:\\s*(半|' + NS + '{1,3})(?:分)?)?)', 'gu');
const ROUTE = /报价|報價|报个价|回价|报盘|报(?:含税|含稅)?(?:的)?(?:全包|整包)?价(?:格)?|報(?:含税|含稅)?(?:的)?(?:全包|整包)?價(?:格)?|报方案|给个价|给价|含税总价|出价|递交|交标|投标|响应[文件方案]?/u;
const ENROLL = /登记|报名|领件|领取文件|领取资料|获取采购文件|资格确认|资格核验|资质审查/u;
const QUALIFICATION = /(?:需具备|必须具备|需持有|必须持有|要求有|只接受有).{0,16}(?:资质|资格|证书|许可证|业绩)|须满足.{0,12}(?:资质|资格|业绩)/u;
const NO_ENROLL = /(?:不另设|无需|不用|不需要|免于?|不必)\s*(?:(?:另外|额外|另行|再次|重新|再)\s*)?(?:登记|报名|领件|资格确认|资格核验)/u;
// A required registration can be removed by a later explicit current instruction;
 // a hypothetical or historical third-party cancellation is not an instruction.
const CANCEL_ENROLL = /(?:登记|报名|领件|资格确认|资格核验|资质审查)(?:环节|步骤|要求|安排)?(?:已|已经|现已|现|正式)?\s*(?:取消|撤销|作废|不再要求)|(?:已|已经|现已|正式)?(?:取消|撤销|作废)(?:此前|原定|原有|旧|本次)?(?:的)?(?:登记|报名|领件|资格确认|资格核验|资质审查)(?:环节|要求)?/u;
const CONDITIONAL_ENROLL = /如果|假如|假设|倘若|若|仅在|只有|尚未|未曾|并未|不取消|是否|会不会/u;
const STORAGE = /代发|仓配|仓储|常温仓|找仓|换仓|电商仓|入库|打包|分拣|拣配|交快递|揽收|發貨|发货|囤货/u;
const OUTSIDE = /全店运营|整店代运营|整店外包|主播|直播|客服|电话热线|冷冻|冷链|冷藏|危化/u;
const NO_SPLIT = /不接受只做|不可拆|不得拆|不拆(?:分|包)?|不允许(?:拆|单独)|不得单独|只(?:接受|做|收)(?:完整|全|整)包|非整包不/u;
const SPLIT = /可(?:以)?拆(?:分|包)|允许(?:单独|分开|拆)|可单独|仓配(?:单列|单独报价)/u;
const COMMON_GOODS = /日用品|生活用品|日用百货|家居日用|家庭清洁|家清用品|日用杂货/u;
const COST_ADD = /退回|退件|退货|逆向/u;
const COST_WORK = /质检|验货|检验|检查|开箱|重新入库|再入库|复检|重新上架/u;
const COST_WORD = /改价|改成|上限|限(?:价|额)|最高|最多|成本|原价|底价|按件|按单|每件|每单|元/;
const PATCH = /(?:其余照旧|在原价内|仍按原价|已改为|从.+改[成为])/u;
const PATCH_CJK = /^(?:补充|更正|修订|改为|更新|再次说明|再补充|另补|另加|变更)/u;
const QUOTE_INTENTS = new Set(['quote', 'proposal']);
const MAX_INPUT = 1000;
const MAX_TEXT = 2000;

function integer(v) {
  if (/^[0-9]{1,4}$/u.test(v ?? '')) return Number(v);
  const m = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (v === '十') return 10;
  if (Object.hasOwn(m, v ?? '')) return m[v];
  const a = /^([一二两三四五六七八九])?十([零〇一二两三四五六七八九])?$/u.exec(v ?? '');
  return a ? (a[1] ? m[a[1]] : 1) * 10 + (a[2] ? m[a[2]] : 0) : NaN;
}

export function strictTime(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|([+-])(\d{2}):(\d{2}))$/u.exec(value);
  if (!m) return null;
  const [y, mo, d, hh, mm, ss] = m.slice(1, 7).map(Number);
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate() ||
      hh > 23 || mm > 59 || ss > 59 || Number(m[8] ?? 0) > 23 || Number(m[9] ?? 0) > 59) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function displayBeijing(ms) {
  return new Date(ms + BJ).toISOString().slice(0, 19) + '+08:00';
}

function parseSlot(m, reference, segment) {
  let [, relative, y, mo, d, period, h, colonMin, pointMin] = m;
  let hh = integer(h);
  let mm = pointMin === '半' ? 30 : integer(colonMin ?? pointMin ?? '0');
  const base = new Date(reference + BJ);
  if (!relative && !mo) {
    const direct = /(今晚|今早)/u.exec(segment);
    if (!direct) return null; // only a time of day does not establish the day
    relative = direct[0];
  }
  if (relative === '今晚' && !period) period = '晚上';
  if (relative === '今早' && !period) period = '早上';
  if (period && /午后|下午|傍晚|晚上|晚间/u.test(period) && hh < 12) hh += 12;
  if (period === '中午' && hh > 0 && hh < 11) hh += 12;
  if (period && /凌晨|早上|上午/u.test(period) && hh === 12) hh = 0;
  if (!(Number.isInteger(hh) && Number.isInteger(mm) && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59)) return null;
  if (relative) {
    const offset = /明天|明日|次日/u.test(relative) ? 1 : /后天|後天/u.test(relative) ? 2 : 0;
    return Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + offset, hh, mm) - BJ;
  }
  y = y ? Number(y) : base.getUTCFullYear();
  mo = Number(mo); d = Number(d);
  if (!(y >= 1900 && mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate())) return null;
  return Date.UTC(y, mo - 1, d, hh, mm) - BJ;
}

function inferDeadlineKind(clause, match, prev, next) {
  const before = clause.slice(prev, match.index);
  // Prefer the verb adjacent to a clock; simultaneous contradictory clocks are treated separately.
  const after = clause.slice(match.index + match[0].length, next);
  const bR = ENROLL.test(before) && !NO_ENROLL.test(before);
  const bQ = ROUTE.test(before);
  const aR = ENROLL.test(after) && !NO_ENROLL.test(after);
  const aQ = ROUTE.test(after);
  if (bR && !bQ && aQ && !aR) return null;
  if (bQ && !bR && aR && !aQ) return null;
  if ((aR || bR) && !(aQ || bQ)) return 'registrationDeadline';
  if ((aQ || bQ) && !(aR || bR)) return 'quoteDeadline';
  return null;
}

export function readDeadlines(text, arrival) {
  const reference = strictTime(arrival);
  if (typeof text !== 'string' || reference === null) throw new TypeError('invalid event text or clock');
  const issues = new Set();
  const map = { quoteDeadline: new Set(), registrationDeadline: new Set() };
  const norm = text.normalize('NFKC').replace(/\(\s*北京时间\s*\)|北京时间(?=\s*(?:凌晨|上午|早上|中午|午后|下午|傍晚|晚上|晚间)?\s*[0-9零〇一二两三四五六七八九十])/gu,'');
  let registrationRequired = false;
  let registrationCancelled = false;
  for (const clause of norm.split(/[，,。；;！？!?、\n]/u)) {
    if (!CONDITIONAL_ENROLL.test(clause) && (NO_ENROLL.test(clause) || CANCEL_ENROLL.test(clause))) {
      registrationRequired = false;
      registrationCancelled = true;
      map.registrationDeadline.clear();
      issues.delete('registrationDeadline');
      continue;
    }
    if (ENROLL.test(clause) && !NO_ENROLL.test(clause) && !CONDITIONAL_ENROLL.test(clause)) {
      registrationRequired = true;
      registrationCancelled = false;
    }
    const matches = [...clause.matchAll(TIME)];
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const start = i === 0 ? 0 : matches[i - 1].index + matches[i - 1][0].length;
      const end = i + 1 === matches.length ? clause.length : matches[i + 1].index;
      const type = inferDeadlineKind(clause, m, start, end);
      if (!type) continue;
      const tail = clause.slice(m.index + m[0].length, m.index + m[0].length + 3);
      const ms = /左右|之后|之後/u.test(tail) ? null : parseSlot(m, reference, clause);
      if (ms === null) issues.add(type);
      else map[type].add(ms);
    }
  }
  const single = (kind) => {
    const times = map[kind];
    if (times.size > 1) issues.add(kind);
    return issues.has(kind) || times.size !== 1 ? null : displayBeijing(times.values().next().value);
  };
  return { quoteDeadline: single('quoteDeadline'), registrationDeadline: single('registrationDeadline'),
    registrationRequired, deadlineConflicts: [...issues], ...(registrationCancelled ? { registrationCancelled: true } : {}) };
}

function validEventsSize(events) {
  return Array.isArray(events) && events.length > 0 && events.length <= MAX_INPUT;
}

function validKey(key) {
  return typeof key === 'string' && key.length > 0 && key.trim() === key && !/[\u0000-\u001f\u007f]/u.test(key);
}

export function selectTimeline(events, now, extract, { readText = true } = {}) {
  const limit = strictTime(now);
  if (limit === null || !validEventsSize(events) || typeof extract !== 'function') throw new TypeError('invalid assessment inputs');
  const arrived = [];
  for (const raw of events) {
    const at = raw?.at;
    const ts = strictTime(at);
    if (ts === null) throw new TypeError('invalid event arrival clock');
    if (ts > limit) continue; // do not inspect future bodies or use them as evidence
    const { source, id, version } = raw;
    const text = readText ? raw.text : '';
    if (!validKey(source) || !validKey(id) || !Number.isSafeInteger(version) || version < 1 ||
        (readText && (typeof text !== 'string' || text.length === 0 || text.length > MAX_TEXT * 2 || [...text].length > MAX_TEXT))) {
      throw new TypeError('invalid arrived event');
    }
    arrived.push({ event: { source, id, version, at, text }, ts });
  }
  if (!arrived.length) throw new RangeError('no arrived event to assess');
  const seed = arrived[0].event;
  if (arrived.some(({event:v}) => v.id !== seed.id || v.source !== seed.source)) {
    throw new TypeError('assess expects one source-and-id stream');
  }
  arrived.sort((a, b) => a.ts - b.ts || a.event.version - b.event.version);
  const accepted = [];
  let conflict = false;
  for (const {event} of arrived) {
    const prev = accepted[accepted.length - 1];
    if (prev?.closed || (prev && event.version < prev.event.version)) continue;
    if (prev && event.version === prev.event.version) {
      if (prev.event.text !== event.text) conflict = true;
      continue;
    }
    const facts = extract(event.text);
    const closed = readText && facts?.intent === 'closed';
    accepted.push({ event, facts, closed });
    conflict = false;
  }
  return { accepted, conflict };
}

// Types returned by external hints are deliberately not forwarded.
export function boundedHints(hints, activeText) {
  if (!hints || typeof hints !== 'object' || !Array.isArray(hints.quotes) ||
      !['quote','proposal','advertisement','recruitment','weak','closed'].includes(hints.intent)) return null;
  if (hints.quotes.length === 0 || hints.quotes.length > 16 ||
      !hints.quotes.every(q => typeof q === 'string' && q.trim() && q.length <= 500 && activeText.includes(q))) return null;
  return { intent: hints.intent, quotes: [...new Set(hints.quotes)] };
}

export function literalQuotes(facts, eventText) {
  if (!Array.isArray(facts?.quotes)) return [];
  return [...new Set(facts.quotes.filter(t => typeof t === 'string' && t.trim() && eventText.includes(t)))].slice(0, 16);
}

function serviceMatch(text, previous) {
  const norm = text.normalize('NFKC');
  const storage = STORAGE.test(norm);
  const out = OUTSIDE.test(norm);
  if (NO_SPLIT.test(norm) && out) return 'incompatible';
  if (out) return storage && SPLIT.test(norm) && !NO_SPLIT.test(norm) ? 'allowed_partial' : 'incompatible';
  if (storage) return COMMON_GOODS.test(norm) ? 'full' : previous === 'full' ? 'full' : 'unknown';
  return previous || 'unknown';
}

function continueBusiness(text) {
  return PATCH_CJK.test(text.trimStart()) || PATCH.test(text);
}

function asObject(value) {
  return value && typeof value === 'object' ? value : {};
}

function slots(prev, next) {
  return Object.fromEntries(['item','quantityOrPeriod','acceptance'].map(k => [k, next[k] ?? prev[k] ?? null]));
}

function firstDefined(v, p) {
  return v === null || v === undefined || v === '' ? p : v;
}

function comparableBudget(a, b) {
  return a && b && Number.isFinite(a.value) && Number.isFinite(b.value) &&
    String(a.unit ?? '') === String(b.unit ?? '');
}

// An unresolved extra cost is a set of same-transaction obligations, not a sticky
// boolean or a fresh quotation. Only the current extract's literal, scoped evidence
// can discharge the same obligation. Payer responsibility is tracked separately.
function costKeys(value) {
  return Array.isArray(value) ? value.filter(k => typeof k === 'string' &&
    /^(?:wage(?::[a-z][a-z0-9-]{0,39})?|packaging(?::[a-z][a-z0-9-]{0,39})?|return-shipping|inspection|other)$/u.test(k)) : [];
}
function costState(previous, extracted, text, closed, priorQuote) {
  const f = asObject(extracted.flags);
  const unresolved = new Set(costKeys(previous?.costPendingKinds));
  if (previous?.extraCostUnknown === true && !unresolved.size) unresolved.add('other');
  const payerUnclear = new Set(costKeys(previous?.costPayerUnclearKinds));
  const reaffirmed = new Set(costKeys(f.costReaffirmedKinds));
  // A generic repetition ("the wage still has not been settled") can maintain
  // one already named obligation, not introduce or clear a second unknown one.
  const keyForPending = k => {
    if (!reaffirmed.has(k) || !['wage','packaging'].includes(k)) return k;
    const old = [...unresolved].filter(x => x.startsWith(k + ':'));
    return old.length === 1 && !unresolved.has(k) ? old[0] : k;
  };
  const ownPending = new Set(costKeys(f.costPendingKinds).map(keyForPending));
  const ownPayer = costKeys(f.costPayerUnclearKinds).map(keyForPending);
  for (const k of ownPayer) ownPending.add(k);
  const exact = new Set(costKeys(f.costResolvedKinds));
  const namedConfirmed = new Set(costKeys(f.costConfirmedKinds));
  const legacyInspection = (COST_ADD.test(text) && COST_WORK.test(text)) || f.returnInspection === true;
  if (legacyInspection && !exact.has('inspection')) ownPending.add('inspection');
  // A legacy unidentified cost remains a separate obligation, never a guessed amount.
  if (f.extraCostUnknown === true && !ownPending.size) ownPending.add('other');
  const direct = !closed && f.attributionOnly !== true && f.injection !== true &&
    f.referred !== true && extracted.intent !== 'advertisement' && extracted.intent !== 'recruitment' &&
    (QUOTE_INTENTS.has(extracted.intent) ||
      ((priorQuote || unresolved.size > 0) &&
        (f.sameRequestContinues === true || continueBusiness(text))));
  if (direct) {
    for (const k of exact) if (!ownPending.has(k)) {
      unresolved.delete(k); payerUnclear.delete(k);
    }
    // Whole-price confirmation may settle named amount items, but not a payer
    // question, an unnamed generic obligation or another unresolved same-kind item.
    if (f.allCostsResolved === true && !ownPending.size) {
      for (const k of namedConfirmed) if (!payerUnclear.has(k)) unresolved.delete(k);
    }
  }
  for (const k of ownPending) unresolved.add(k);
  for (const k of ownPayer) payerUnclear.add(k);
  for (const k of payerUnclear) unresolved.add(k);
  return { pending: [...unresolved].sort(), payer: [...payerUnclear].sort(), newPending: ownPending.size > 0 };
}

export function currentFacts(accepted) {
  let effective = null;
  let scopedContinuationPending = false;
  for (const unit of accepted) {
    const { event, facts: raw } = unit;
    const extracted = asObject(raw);
    // All derived fields use the extractor's same actor/transaction scope.
    // Empty scope deliberately contains no affirmative transaction facts.
    const scoped = typeof extracted.scopedText === 'string' ? extracted.scopedText : event.text;
    const text = scoped.normalize('NFKC');
    const window = readDeadlines(scoped, event.at);
    const previous = effective;
    const priorQuote = Boolean(previous && QUOTE_INTENTS.has(previous.intent) &&
        extracted.intent !== 'advertisement' && extracted.intent !== 'recruitment' && !unit.closed &&
        extracted.flags?.attributionOnly !== true && extracted.flags?.injection !== true);
    // A local amendment that explicitly continues this request can preserve facts,
    // but it is not a fresh approval. selectTimeline has already fixed source/id
    // and excluded not-yet-arrived events before this bridge can run.
    const bridge = priorQuote && extracted.intent === 'weak' &&
        extracted.flags?.sameRequestContinues === true && extracted.flags?.referred !== true &&
        extracted.flags?.injection !== true && previous.flags?.referred !== true;
    const inherit = priorQuote && (continueBusiness(text) || bridge);
    const freshComparableQuote = QUOTE_INTENTS.has(extracted.intent) &&
        extracted.budget?.unit === 'per_order' && Number.isFinite(extracted.budget?.value) &&
        extracted.flags?.priceBasisAmbiguous !== true;
    const bridgeHold = bridge || (inherit && scopedContinuationPending && !freshComparableQuote);
    const prev = inherit ? previous : {};
    const explicitTerms = COST_WORD.test(text);
    const costs = costState(previous, extracted, text, unit.closed, priorQuote);
    // Current explicit risk, not historical resolved/unresolved state, feeds fresh
    // terms-change detection. Prior unresolved cost itself has its own hard hold.
    const explicitExtra = costs.newPending;
    const couldNotComparePrice = !inherit && previous && QUOTE_INTENTS.has(previous.intent) &&
      QUOTE_INTENTS.has(extracted.intent) && previous.budget && !extracted.budget && explicitTerms;
    const budgetMoved = previous && QUOTE_INTENTS.has(previous.intent) && comparableBudget(previous.budget, extracted.budget) &&
      previous.budget.value !== extracted.budget.value;
    const patchPriceRisk = inherit && explicitTerms && !(COST_ADD.test(text) && COST_WORK.test(text)) &&
      !/仍(?:按|为)原价|原价不变|价格不变/u.test(text) &&
      !comparableBudget(previous.budget, extracted.budget);
    const oldFlags = asObject(prev.flags);
    const ownFlags = asObject(extracted.flags);
    // Kept independently of normalized legacy per_order tag, which cannot
    // distinguish an item from an order; a switch alone never establishes a new floor.
    const hasPreviousQuote = Boolean(previous && QUOTE_INTENTS.has(previous.intent));
    const oldBasis = previous?.priceBasis ?? previous?.flags?.priceBasis ?? null;
    const newBasis = ownFlags.priceBasis ?? null;
    const basisAmbiguous = ownFlags.priceBasisAmbiguous === true;
    const priceBasisChanged = Boolean((hasPreviousQuote && oldBasis && newBasis && oldBasis !== newBasis) ||
      basisAmbiguous || (hasPreviousQuote && previous.priceBasisChanged === true));
    const priceBasis = basisAmbiguous ? null : newBasis ?? (inherit ? oldBasis : null);
    // Null from a superseding/invalidating location is intentional, not absent data.
    const locationInvalidated = ownFlags.locationInvalidated === true ||
      (previous?.locationInvalidated === true &&
        !(extracted.city && (QUOTE_INTENTS.has(extracted.intent) ||
          (inherit && /(?:履约|承接|新仓|代发|发货|所在地|地址|地点)/u.test(text)))));
    const currentCity = locationInvalidated ? null : firstDefined(extracted.city, prev.city ?? null);
    const regCancelledNow = window.registrationCancelled === true ||
      (ownFlags.qualificationCancelled === true && !window.registrationRequired);
    const regCancelled = regCancelledNow ||
      (inherit && prev.registrationCancelled === true && !window.registrationRequired);
    const pendingCost = costs.pending.length > 0;
    const quoteT = window.deadlineConflicts.includes('quoteDeadline') || (!window.quoteDeadline && ROUTE.test(text)) ?
      window.quoteDeadline : firstDefined(window.quoteDeadline, prev.quoteDeadline);
    const regT = regCancelled ? null :
      window.deadlineConflicts.includes('registrationDeadline') || (!window.registrationDeadline && window.registrationRequired) ?
      window.registrationDeadline : firstDefined(window.registrationDeadline, prev.registrationDeadline);
    effective = {
      ...extracted,
      intent: unit.closed ? 'closed' : inherit && !QUOTE_INTENTS.has(extracted.intent) ? prev.intent : extracted.intent,
      flags: { ...ownFlags, paid: ownFlags.paid === true || oldFlags.paid === true,
        referred: ownFlags.referred === true || oldFlags.referred === true,
        extraCostUnknown: pendingCost, costPendingKinds: costs.pending, costPayerUnclearKinds: costs.payer },
      actionStrength: Math.max(extracted.actionStrength || 0, prev.actionStrength || 0),
      dailyUnits: firstDefined(extracted.dailyUnits, prev.dailyUnits ?? null),
      delivery: slots(asObject(prev.delivery), asObject(extracted.delivery)),
      city: currentCity,
      locationInvalidated,
      priceBasis,
      priceBasisChanged,
      budget: firstDefined(extracted.budget, prev.budget ?? null),
      amount: firstDefined(extracted.amount, prev.amount ?? null),
      serviceMatch: serviceMatch(text, prev.serviceMatch),
      quoteDeadline: quoteT ?? null,
      registrationDeadline: regT ?? null,
      registrationRequired: regCancelled ? false : window.registrationRequired || prev.registrationRequired === true,
      registrationCancelled: regCancelled,
      requiresQualification: QUALIFICATION.test(text) || prev.requiresQualification === true,
      termsChanged: Boolean(bridgeHold || priceBasisChanged || (hasPreviousQuote && explicitExtra) || budgetMoved || patchPriceRisk || couldNotComparePrice),
      extraCostUnknown: pendingCost,
      costPendingKinds: costs.pending,
      costPayerUnclearKinds: costs.payer,
      continuedFromVersion: inherit ? previous.version : null,
      version: event.version,
    };
    scopedContinuationPending = bridgeHold;
  }
  return effective;
}
