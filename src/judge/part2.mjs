// D1/T07-103. Part 2: deterministic eligibility and scoring, no I/O or clock.
const MIN = 60_000;
const DAY = 1_440 * MIN;
const OFFSET = 480 * MIN; // D1 operations follow the supplied Beijing calendar.
const DEFAULT_SHIFTS = [['09:00', '12:00'], ['13:00', '18:00']];
const DEFAULT_DAYS = [1, 2, 3, 4, 5];
const MAX_LOOKBACK_DAYS = 370;
const own = (o, k) => Object.hasOwn(o, k);
const positive = v => Number.isFinite(v) && v > 0;
const nonnegative = v => Number.isFinite(v) && v >= 0;
const textPresent = v => typeof v === 'string' && v.trim().length > 0;

function validDay(y, m, d) {
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  return m >= 1 && m <= 12 && d >= 1
    && d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

function instant(v) {
  if (Number.isSafeInteger(v) && Math.abs(v) <= 253_402_214_400_000) return v;
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.exec(v);
  if (!m || !validDay(+m[1], +m[2], +m[3]) || +m[4] > 23 || +m[5] > 59 || +(m[6] ?? 0) > 59) return null;
  if (m[7] !== 'Z' && (+m[7].slice(1, 3) > 23 || +m[7].slice(4) > 59)) return null;
  const n = Date.parse(v);
  return Number.isFinite(n) ? n : null;
}

function localDayKey(v) {
  const m = typeof v === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m || !validDay(+m[1], +m[2], +m[3])) return null;
  return Date.parse(v + 'T00:00:00Z') / DAY;
}

function clockMinute(v, end = false) {
  if (end && v === '24:00') return 1_440;
  const m = typeof v === 'string' && /^(\d{2}):(\d{2})$/.exec(v);
  return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
}

function toShifts(raw) {
  if (!Array.isArray(raw) || raw.length > 24) return null;
  const windows = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length !== 2) return null;
    const start = clockMinute(row[0]), end = clockMinute(row[1], true);
    if (start === null || end === null || end <= start) return null;
    windows.push([start, end]);
  }
  windows.sort((a, b) => a[0] - b[0]);
  if (windows.some((r, i) => i > 0 && r[0] < windows[i - 1][1])) return null;
  return windows;
}

const duration = windows => windows.reduce((m, v) => m + v[1] - v[0], 0);
const weekday = day => ((day + 4) % 7 + 7) % 7;
const dayOf = timestamp => Math.floor((timestamp + OFFSET) / DAY);

function setupCalendar(profile = {}) {
  if (!profile || typeof profile !== 'object') return null;
  const shifts = toShifts(own(profile, 'shifts') ? profile.shifts : DEFAULT_SHIFTS);
  const days = own(profile, 'workdays') ? profile.workdays : DEFAULT_DAYS;
  const holidays = own(profile, 'holidays') ? profile.holidays : [];
  const overrides = own(profile, 'shiftsByDate') ? profile.shiftsByDate : {};
  if (!shifts || !Array.isArray(days) || days.some(d => !Number.isInteger(d) || d < 0 || d > 6)
    || !Array.isArray(holidays) || !overrides || typeof overrides !== 'object' || Array.isArray(overrides)) return null;
  const effective = new Map();
  for (const key of holidays) {
    const day = localDayKey(key);
    if (day === null) return null;
    effective.set(day, []);
  }
  // A holiday is always closed. An override replaces the base roster on other dates.
  for (const [key, raw] of Object.entries(overrides)) {
    const day = localDayKey(key), dayShifts = toShifts(raw);
    if (day === null || !dayShifts) return null;
    if (!effective.has(day)) effective.set(day, dayShifts);
  }
  const week = new Set(days);
  return { shifts, week, effective, perDay: duration(shifts) };
}

function windowsFor(day, cal) {
  return cal.effective.get(day) ?? (cal.week.has(weekday(day)) ? cal.shifts : []);
}

function latestStart(due, minutes, cal) {
  let needed = minutes * MIN;
  const first = dayOf(due);
  for (let day = first; day >= first - MAX_LOOKBACK_DAYS; day -= 1) {
    const midnight = day * DAY - OFFSET;
    const shifts = windowsFor(day, cal);
    for (let i = shifts.length - 1; i >= 0; i -= 1) {
      const [left, right] = shifts[i];
      const start = midnight + left * MIN;
      const end = Math.min(due, midnight + right * MIN);
      if (end < start || (end === start && needed > 0)) continue;
      if (needed <= end - start) return end - needed;
      needed -= end - start;
    }
  }
  return null;
}

function requirementsStart(requirements, cal) {
  if (!Array.isArray(requirements) || !requirements.length) return null;
  let result = Infinity;
  for (const r of requirements) {
    const due = instant(r?.due);
    if (due === null || !Number.isSafeInteger(r?.minutes) || r.minutes < 0) return null;
    const start = latestStart(due, r.minutes, cal);
    if (start === null) return null;
    result = Math.min(result, start);
  }
  return result;
}

// Return epoch ms, or null for a malformed or infeasible calendar/requirement.
// Requirements are independent clocks; no promise of an available sales owner.
export function latestHandoff(requirements, profile = {}) {
  const cal = setupCalendar(profile);
  return cal ? requirementsStart(requirements, cal) : null;
}

function overlap(day, from, to, cal) {
  const midnight = day * DAY - OFFSET;
  return windowsFor(day, cal).reduce((sum, [left, right]) => {
    const start = Math.max(from, midnight + left * MIN);
    const end = Math.min(to, midnight + right * MIN);
    return sum + Math.max(0, end - start);
  }, 0) / MIN;
}

function workingBetween(from, to, cal) {
  if (to <= from) return 0;
  const first = dayOf(from), last = dayOf(to);
  if (first === last) return overlap(first, from, to, cal);
  const count = last - first - 1;
  const weeks = Math.floor(count / 7);
  let minutes = overlap(first, from, to, cal) + overlap(last, from, to, cal)
    + weeks * cal.week.size * cal.perDay;
  for (let day = first + 1 + weeks * 7; day < last; day += 1) {
    if (cal.week.has(weekday(day))) minutes += cal.perDay;
  }
  for (const [day, windows] of cal.effective) {
    if (day > first && day < last) {
      minutes += duration(windows) - (cal.week.has(weekday(day)) ? cal.perDay : 0);
    }
  }
  return minutes;
}

export function workingMinutesBetween(from, to, profile = {}) {
  const start = instant(from), end = instant(to), cal = setupCalendar(profile);
  return start === null || end === null || !cal ? null : workingBetween(start, end, cal);
}

const stop = (status, ...reasons) => ({ status, score: null, parts: [], reasons });
const normalizedCity = value => textPresent(value) ? value.trim().replace(/市$/, '') : null;
// These are effective, internally extracted/merged evidence flags, not hints or
// caller authorizations. A missing optional field preserves the D1 legacy contract.
const effectiveFlag = (facts, key) => facts[key] === true || facts.flags?.[key] === true;
const PRICE_BASES = new Set(['order', 'item', 'ticket', 'parcel', 'portion']);
function unclearPriceBasis(facts) {
  const basis = facts.priceBasis, rawBasis = facts.flags?.priceBasis;
  return effectiveFlag(facts, 'priceBasisChanged') || effectiveFlag(facts, 'priceBasisAmbiguous')
    || (basis != null && !PRICE_BASES.has(basis)) || (rawBasis != null && !PRICE_BASES.has(rawBasis))
    || (basis != null && rawBasis != null && basis !== rawBasis);
}

// Names the specific blocker behind a weak verdict, from evidence the extractor
// already recorded. The verdict and every gate above stay exactly as they were;
// this only replaces the one catch-all sentence that misdescribed priced quote
// requests as having no paid purchase in them.
function weakReason(facts) {
  const flags = facts?.flags && typeof facts.flags === 'object' ? facts.flags : {};
  const spans = Array.isArray(facts?.spans) ? facts.spans : [];
  const has = kind => spans.some(s => s?.kind === kind);
  if (has('negative') || facts?.reasons?.includes('no-positive-purchase')) return '未明确提出有偿采购：正文已明确不收报价或不做采购';
  if (flags.referred === true || has('reported-speech')) return '未明确提出有偿采购：转述或历史消息，买方身份未核';
  if (flags.revision === true || has('revision')) return '未明确提出有偿采购：只是对旧条件的变更，不构成新的采购';
  if (['seller', 'seller-role', 'seller-offer'].some(has)) return '未明确提出有偿采购：供方自述有仓或可接单，不是买方采购';
  if (has('quote-action')) {
    if (!textPresent(facts?.delivery?.item)) return '未明确提出有偿采购：求报价但未说明要承接的服务';
    if (!facts?.budget) return '未明确提出有偿采购：求报价但未给可比较的单价';
    return '未明确提出有偿采购：已求报价并给出单价，但未确认这句话出自买方';
  }
  return '未明确提出有偿采购';
}

export function evaluateFit(facts, profile, now) {
  if (!facts || typeof facts !== 'object' || !profile || typeof profile !== 'object') {
    return stop('verify', '证据或客户条件不完整');
  }
  if (facts.intent === 'closed' || facts.closed === true) return stop('closed', '原采购已停止，待办应停止');
  if (facts.sourceAllowed === false || facts.transferAllowed === false || profile.authorized === false) {
    return stop('reject', '来源或当前用途未授权，不能转交');
  }
  if (profile.simulated === false) return stop('reject', 'D1只处理隔离模拟，不处理真实输入');
  if (profile.authorized !== true || profile.simulated !== true) {
    return stop('verify', '当前入口的授权或模拟范围未确认');
  }
  if (facts.intent === 'advertisement' || facts.intent === 'recruitment') {
    return stop('reject', facts.intent === 'advertisement' ? '供方招揽，不是买家采购' : '招聘用工，不是外包采购');
  }
  if (profile.alreadyKnown === true || profile.nativeDelivered === true
    || profile.newPaidRequest === false || facts.newPaidRequest === false) {
    return stop('watch', '已有客户或平台原生先送，另行处理');
  }
  // The extractor can identify a direct buyer asking whether anyone can take the job,
  // without having enough paid intent to promote it to quote/proposal.
  const provisional = facts.intent === 'weak' && facts.flags?.provisionalInquiry === true
    && facts.flags?.referred !== true;
  if (facts.intent === 'weak' && !provisional) return stop('watch', weakReason(facts));
  if (!provisional && !['quote', 'proposal'].includes(facts.intent)) return stop('verify', '采购动作待核');

  const locationInvalidated = effectiveFlag(facts, 'locationInvalidated');
  const place = locationInvalidated ? null : normalizedCity(facts.city), served = normalizedCity(profile.city);
  const cap = profile.dailyCapacity, daily = facts.dailyUnits;
  const amount = facts.budget, floor = profile.floor;
  const basisUnclear = unclearPriceBasis(facts);
  // Never compare a formerly normalized number across an unresolved change of
  // denominator. With no change, the original D1 per_order evidence still applies.
  const perOrder = !basisUnclear && amount?.unit === 'per_order' && nonnegative(amount.value);
  const time = instant(now), quoteDue = instant(facts.quoteDeadline);
  // A cancellation denotes the *old* registration only. A genuinely new
  // mandatory registration must clear this flag in the event-merging layer.
  // If effective facts contradict themselves, hold rather than guessing a deadline.
  const registrationCancelled = effectiveFlag(facts, 'registrationCancelled');
  const registrationConflict = registrationCancelled && facts.registrationRequired === true;
  const registrationDue = registrationCancelled ? null : instant(facts.registrationDeadline);
  const registration = !registrationCancelled && (facts.registrationRequired === true || registrationDue !== null);

  if (facts.serviceMatch === 'incompatible') return stop('reject', '不符合承接的服务范围或买方禁止拆单');
  if (place && served && place !== served) return stop('reject', '服务地区不匹配');
  if (profile.qualified === false) return stop('reject', '接单资格不匹配');
  if (positive(cap) && positive(daily) && daily > cap) return stop('reject', '日单量超过可用仓容');
  if (nonnegative(cap) && cap === 0) return stop('reject', '没有可用仓容');
  if (positive(floor) && perOrder && amount.value < floor) return stop('reject', '变更后或当前报价低于底价，停止旧报价');
  if (time !== null && ((quoteDue !== null && time >= quoteDue)
    || (registration && registrationDue !== null && time >= registrationDue))) {
    return stop('reject', '已错过报价或更早的登记时限');
  }

  const quoteMinutes = own(profile, 'quoteMinutes') ? profile.quoteMinutes : 120;
  const registrationMinutes = own(profile, 'registrationMinutes') ? profile.registrationMinutes : 40;
  const quoteKnown = quoteDue !== null && Number.isSafeInteger(quoteMinutes) && quoteMinutes >= 0;
  const registrationKnown = registration && registrationDue !== null
    && Number.isSafeInteger(registrationMinutes) && registrationMinutes >= 0;
  const cal = setupCalendar(profile);
  const requirements = [];
  if (quoteKnown) requirements.push({ due: quoteDue, minutes: quoteMinutes });
  if (registrationKnown) requirements.push({ due: registrationDue, minutes: registrationMinutes });
  const last = cal && requirements.length ? requirementsStart(requirements, cal) : null;
  if (cal && requirements.length && (last === null || (time !== null && time > last))) {
    return stop('reject', '按工作班次倒推，来不及完成必要动作');
  }

  // Other independently established hard rejections above still take priority.
  // No weight or implied old price is earned while required facts are unresolved.
  const holds = [];
  if (basisUnclear) holds.push('计价单位有变或口径未核，底价不可直接比较，先暂停旧报价');
  if (effectiveFlag(facts, 'extraCostUnknown')) holds.push('有新增或未核成本，先暂停旧报价');
  if (registrationConflict) holds.push('登记取消与当前必办要求不一致，先核实有效登记');
  if (locationInvalidated) holds.push('原履约地区已变或新地区未核');
  if (effectiveFlag(facts, 'termsChanged')) holds.push('采购条件有变，先暂停旧报价并复核新条件');
  if (holds.length) return stop('verify', ...holds);
  // Even if extra structured fields suggest a score, an unpaid provisional inquiry never receives one.
  if (provisional) return stop('verify', '买方主动询问仓配承接，有偿和能否接单仍待确认');

  const pending = [];
  if (profile.buyerVerified === false || (facts.flags?.referred === true && profile.buyerVerified !== true)) {
    pending.push('买家或代理权限未核');
  }
  if (!place || !served) pending.push('服务地区未核');
  if (!['full', 'allowed_partial'].includes(facts.serviceMatch)) pending.push('服务范围或拆单许可未核');
  if (!positive(cap) || !positive(daily)) pending.push('缺可比较的日容量证据，月量不作日量');
  if (facts.requiresQualification === true && profile.qualified !== true) pending.push('所需资格未核');
  if (facts.flags?.paid !== true && !(amount && positive(amount.value))) pending.push('有偿采购未核');
  if (!positive(floor) || (amount != null && !perOrder)) pending.push('底价或计价范围不可比较');
  if (!cal || time === null || !quoteKnown || (registration && !registrationKnown) || last === null) {
    pending.push('报价时限、登记或班次证据不完整');
  }
  if (pending.length) return stop('verify', ...pending);

  const delivery = facts.delivery ?? {};
  const timeLeft = workingBetween(time, last, cal);
  const parts = [
    facts.intent === 'quote' ? 30 : 20,
    (textPresent(delivery.item) ? 10 : 0)
      + (textPresent(delivery.quantityOrPeriod) ? 10 : 0)
      + (textPresent(delivery.acceptance) ? 5 : 0),
    facts.serviceMatch === 'full' ? 20 : 10,
    timeLeft >= 120 ? 15 : timeLeft >= 60 ? 10 : 5,
    perOrder ? 10 : 5,
  ];
  const score = parts.reduce((n, item) => n + item, 0);
  const status = score >= 80 ? 'review' : score >= 60 ? 'verify' : 'watch';
  return { status, score, parts, reasons: [
    facts.intent === 'quote' ? '原文明确求报价' : '原文明确征集付费方案',
    parts[2] === 20 ? '整包服务可接' : '买家明许拆包且该标段可接',
    parts[3] === 15 ? '剩至少2个工作小时'
      : parts[3] === 10 ? '剩1至不足2个工作小时' : '剩不足1个工作小时，不能等次日',
    perOrder ? '核对单价覆盖底价' : '已明确有偿，未给单价',
    status === 'review' ? '进入人工审核，不自动联系或承诺'
      : status === 'verify' ? '分数不足以送审，先补证' : '分数不足，暂缓',
  ] };
}
