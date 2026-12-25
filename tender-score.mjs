// 公开采购统一规则评分：无需 DeepSeek 密钥即可得出可核对分项、缺项、证据与分流。
// 严格对齐 schema：只有 status==='review' 时 score/parts 才写入正式总分与分项；其他状态正式分留 null，
// 但 breakdown 保留五项参考分、上限、依据和未过门槛原因，绝不给无依据满分。
import {extractIntent} from './src/judge/part1.mjs'
import {workingMinutesBetween} from './src/judge/part2.mjs'
import {findServicePlace, extractTenderPoints, sliceQuote, shortTime, normalizePlace} from './portrait.mjs'

const FLOOR = 2.6
const WORK = {workdays: [1, 2, 3, 4, 5], shifts: [['09:00', '12:00'], ['13:00', '18:00']]}

// 原因码集中表：code → 升档提示文案（12 个 code）。code 只由最终 status 与已算定事实派生，
// 表外不再另造第二套判定；missing-info 的提示按缺项动态拼接，兜底文案取本表。
const CODE_DEF = {
  closed: '公告已结束，无法再跟进',
  expired: '已过截止，无法升档',
  'device-construction': '属设备/工程/系统建设类，不在常温代发承接范围，无法升档',
  recruiting: '用工招聘信息，不是外包采购，无法升档',
  promotion: '卖方推广信息，非买方采购，无法升档',
  conflict: '模型复核与规则初判冲突，人工核对原公告后可再评估',
  insufficient: '补充采购需求与服务内容证据后可再评估',
  'low-price': `服务单价不低于底价 ${FLOOR} 元/件后可再评估`,
  'region-mismatch': '项目落在江门承接范围后可再评估',
  'food-cold': '补齐温控/食品资质与服务内容核对后可再评估',
  ok: '条件齐全',
  'missing-info': '补齐需求数量/周期与验收标准后可再评估',
}

// 防御性一致性校验：仅在分项数量/数值越界时判不一致（降为待核），正常输入恒返回 false，
// 不改变既有判定行为。此前该函数被引用但未定义，走到 review 分支会抛 ReferenceError。
function scoreInconsistent(parts) {
  const caps = [30, 25, 20, 15, 10]
  return !Array.isArray(parts) || parts.length !== 5 || parts.some((p, i) => typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > caps[i])
}

export const TENDER_RUBRIC = [
  {label: '采购意向', cap: 30},
  {label: '需求清楚', cap: 25},
  {label: '接单匹配', cap: 20},
  {label: '时间宽裕', cap: 15},
  {label: '预算清楚', cap: 10},
]

export function assessTender(item, cloud = null, nowMs = Date.now()) {
  const nowIso = new Date(nowMs).toISOString()
  const text = String(item.text || '').trim()
  const title = String(item.title || '').trim()
  const combined = `${title} ${text}`.trim()
  const facts = text ? extractIntent(text) : {delivery: {}, flags: {}}
  const pts = extractTenderPoints(title, text, item.date || '')

  // 时点：取文件截止 / 报名截止 / 投标截止是不同动作时点，开标是里程碑。
  const actionCandidates = [
    ['获取文件截止', item.docClose || pts.docClose],
    ['报名截止', item.signupClose || pts.signupClose],
    ['投标/递交截止', item.bidClose || pts.bidClose],
  ].filter(([, v]) => v && Number.isFinite(Date.parse(v)))
  actionCandidates.sort((a, b) => Date.parse(a[1]) - Date.parse(b[1]))
  const openAt = item.openAt || pts.openAt || null
  const earliestAction = actionCandidates[0] || null
  const fallbackClose = item.closes && Number.isFinite(Date.parse(item.closes)) ? item.closes : null
  const closes = earliestAction?.[1] || fallbackClose || null
  const deadlineKind = earliestAction?.[0] || (fallbackClose ? '公告截止' : '办理截止')

  const conflicts = []
  if (earliestAction && openAt && Date.parse(earliestAction[1]) > Date.parse(openAt)) {
    conflicts.push(`获取/报名截止（${shortTime(earliestAction[1])}）晚于开标时间（${shortTime(openAt)}）`)
  }
  if (item.closes && closes && item.closes !== closes && Date.parse(item.closes) !== Date.parse(closes)) {
    // 记录但不重复报错
  }
  const promptClose = conflicts.length && openAt ? (Date.parse(openAt) < Date.parse(closes || openAt) ? openAt : closes) : closes

  const isFoodCold = /食材|食堂|猪肉|生鲜|冷链|鲜冻|肉类|蔬菜|水果|粮油|伙食|冻品|水产|禽蛋/u.test(combined)
  const isConstructionOrDevice = /(?:设备购置|设备采购|系统建设|信息化建设|软件开发|改造工程|建设工程|房屋修缮|医用设备|医疗设备|实验室设备|仪器仪表)/u.test(combined) &&
    !/仓储服务|代发服务|物流服务采购|快递服务/.test(combined)
  const shippingPriceMatch = combined.match(/\d+(?:\.\d+)?\s*元包邮/u)
  const commodityPriceTrap = Boolean(shippingPriceMatch)
  const unitPriceMatch = combined.match(/(\d+(?:\.\d+)?)\s*元\s*(?:\/|每)\s*(?:件|单|票)/u)
  const unitPrice = unitPriceMatch ? Number(unitPriceMatch[1]) : null
  const rawBudget = combined.match(/(?:预算|最高控制价|最高限额|限价)[^0-9]{0,10}(\d+(?:[,，]\d{3})*(?:\.\d+)?)\s*(万元|元)/u)
  const budgetTotalMatch = rawBudget && [rawBudget[0], String(Number(rawBudget[1].replace(/[,，]/g,''))/(rawBudget[2]==='元'?10000:1))]

  const perIssue = text.match(/每期约?\s*(\d+(?:\.\d+)?)\s*万份/u) || text.match(/每期约?\s*(\d+)\s*份/u)
  const servicePlace = item.servicePlace || findServicePlace(title, text)
  const provinces = new Set(['北京', '上海', '天津', '重庆', '广东', '广西', '江苏', '浙江', '山东', '福建', '江西', '湖北', '湖南', '河南', '河北', '安徽', '四川', '贵州', '云南', '陕西', '山西', '辽宁', '吉林', '黑龙江', '海南', '甘肃', '青海', '内蒙古', '新疆', '西藏', '宁夏'])
  const regionUnknown = !servicePlace || (servicePlace === '广东' && !/江门/.test(title + text))
  const regionMismatch = Boolean(servicePlace && servicePlace !== '江门' && !(servicePlace === '广东'))

  // 服务描述抽取（全部来自原文子串）
  let serviceText = null
  const serviceMatch = text.match(/(?:承担|提供|采购|主要内容为|包括|负责)([^。]{4,70}?(?:快递|物流|仓储|配送|代发|打包|分拣)[^。]{0,30})/u)
  if (serviceMatch) serviceText = serviceMatch[0]
  else if (/物流|快递|仓配|代发|仓储/.test(title)) serviceText = title.replace(/公开招标公告|招标公告|公开征集公告|框架协议.*$/u, '').slice(0, 60)

  const periodMatch = combined.match(/20\d{2}\s*年\s*[-—至]\s*20\d{2}\s*年|服务期限[^。；]{2,24}|合同期[^。；]{2,24}/u)
  const volumeText = perIssue ? perIssue[0] : (facts.dailyUnits ? `${facts.dailyUnits} 单/天` : (periodMatch ? periodMatch[0] : null))

  // 云复核只作证据或否决提示，不单独改变阈值；无云复核时用规则意图。
  const ruleIntent = /终止|废标|撤回|取消招标|流标/u.test(combined) ? '已结束'
    : /中标|成交结果|结果公告|合同公告/u.test(title) ? '已结束'
    : /招聘|诚聘|岗位/u.test(title) ? '招聘'
    : /招标|采购|征集|询价|竞争性谈判|竞争性磋商/u.test(title) && !isConstructionOrDevice ? '采购询价' : '无法判断'
  const effectiveIntent = cloud?.intent || ruleIntent
  const intentConflict = cloud?.intent === '采购询价' && ruleIntent !== '采购询价' && ruleIntent !== '无法判断'

  const parts = [0, 0, 0, 0, 0]
  const breakdownNotes = ['', '', '', '', '']
  const reasons = []
  const pending = []
  const evidenceQuotes = []
  const pushQ = (q) => { if (q && text.includes(q) && !evidenceQuotes.includes(q) && evidenceQuotes.length < 4) evidenceQuotes.push(q) }

  // P1 采购动作（30）
  parts[0] = effectiveIntent === '采购询价' ? 30 : (effectiveIntent === '无法判断' ? 15 : 0)
  breakdownNotes[0] = cloud ? `DeepSeek 原文复核为「${cloud.intent}」` : `规则识别为「${ruleIntent}」（未做付费复核）`
  const scopeClause = text ? text.split('。').find(c => /采购需求|主要承担|主要内容为|项目通过/.test(c)) : null
  pushQ(sliceQuote(text, scopeClause || text.slice(0, 24)))
  if (cloud?.quotes?.length) for (const q of cloud.quotes) pushQ(q)

  // P2 需求清楚（25）= 交付物10 + 数量/周期10 + 验收/标准5
  const hasServiceItem = Boolean(serviceText || facts.delivery?.item)
  const itemPart = hasServiceItem ? 10 : 0
  let qtyPart = 0
  if (facts.dailyUnits || (periodMatch && !perIssue)) qtyPart = 10
  else if (perIssue) qtyPart = 5
  const hasStandard = /当天|当日|次日|24\s*小时|准时|按时|门到门|卸货入库|分拣打包|打包|揽收|配送服务|配送上门|封闭式框架协议/u.test(text)
  const accPart = hasStandard ? 5 : 0
  parts[1] = itemPart + qtyPart + accPart
  breakdownNotes[1] = `交付物 ${itemPart}/10；数量或周期 ${qtyPart}/10${perIssue ? '（每期量非日单量）' : ''}；验收/服务标准 ${accPart}/5`

  // P3 接单匹配（20）
  parts[2] = regionMismatch ? 5 : (isFoodCold ? 5 : (regionUnknown ? 12 : (hasServiceItem ? 20 : 8)))
  breakdownNotes[2] = regionMismatch ? `服务/始发地在${servicePlace}，非江门本地仓` : (isFoodCold ? '食材/冷链类需专项资质与温控能力，按非常温代发待核' : (regionUnknown ? '服务地域未在正文写明，地域未核前能力匹配不给满分' : (hasServiceItem ? '服务内容属物流/配送类，未见特殊排除条件' : '具体服务内容摘录不足')))

  // P4 报价时间（15）
  if (promptClose && Date.parse(promptClose) > nowMs) {
    const minutes = workingMinutesBetween(nowIso, promptClose, WORK)
    parts[3] = minutes >= 120 ? 15 : minutes >= 60 ? 10 : 5
    breakdownNotes[3] = `距${deadlineKind}（${shortTime(promptClose)}）剩余充足工作时间`
  } else {
    parts[3] = 0
    breakdownNotes[3] = promptClose ? `已过${deadlineKind}（${shortTime(promptClose)}）` : '缺少明确办理截止时间'
  }

  // P5 预算条件（10）
  if (commodityPriceTrap) {
    parts[4] = 0
    breakdownNotes[4] = `${shippingPriceMatch[0]} 为商品包邮价，不是仓配服务单价`
  } else if (unitPrice !== null) {
    parts[4] = unitPrice >= FLOOR ? 10 : 0
    breakdownNotes[4] = `服务单价 ${unitPrice} 元/件（底价 ${FLOOR} 元）`
  } else if (budgetTotalMatch) {
    parts[4] = 5
    breakdownNotes[4] = `总预算 ${budgetTotalMatch[1]} 万元（非单票可比单价）`
  } else {
    parts[4] = 5
    breakdownNotes[4] = '公开预算资金采购（明确有偿），未披露单票单价'
  }

  const labels = TENDER_RUBRIC.map((r, i) => ({label: r.label, points: parts[i], cap: r.cap, note: breakdownNotes[i]}))
  const referenceScore = parts.reduce((a, b) => a + b, 0)

  // 硬分流判断
  let status = null
  let intentLabel = '采购询价'
  if (item.withdrawn || effectiveIntent === '已结束') {
    status = 'closed'
    intentLabel = '已撤回/终止'
    reasons.push(item.withdrawn ? '来源确认撤回/终止，已停止跟进并进入停办回执流程。' : '公告为终止/结果信息，采购已结束。')
  } else if (isConstructionOrDevice) {
    status = 'reject'
    reasons.push('非物流代发采购（设备、工程或系统建设类），不进销售推荐。')
  } else if (effectiveIntent === '招聘') {
    status = 'reject'
    reasons.push('招聘用工信息，不是外包采购。')
  } else if (effectiveIntent === '服务推广') {
    status = 'reject'
    reasons.push('模型复核为服务推广（卖方广告），不是买方采购。')
  } else if (intentConflict) {
    status = 'verify'
    reasons.push(`AI 判断（${cloud.intent}）与规则初判（${ruleIntent}）冲突，保留证据转人工待核。`)
  } else if (effectiveIntent === '无法判断') {
    status = 'verify'
    reasons.push('采购意图证据不足，待人工核对原文。')
  }

  const expired = Boolean(promptClose && Date.parse(promptClose) <= nowMs)
  if (!status && expired) {
    status = 'reject'
    reasons.push(`已过${deadlineKind}（${shortTime(promptClose)}），不再推荐跟进。`)
  }
  if (!status && unitPrice !== null && unitPrice < FLOOR) {
    status = 'reject'
    reasons.push(`原文服务单价 ${unitPrice} 元低于底价 ${FLOOR} 元，利润不可行。`)
  }
  if (!status && regionMismatch && !isFoodCold) {
    status = 'reject'
    reasons.push(`服务地区不匹配：服务地/快递始发地为${servicePlace}，不在江门承接范围${item.source ? '（' + item.source + '）' : ''}。`)
  }

  if (commodityPriceTrap) {
    reasons.push(`${shippingPriceMatch[0]}是商品包邮价，不能当成仓储代发单价比较。`)
    pending.push('可比服务单价')
  }
  if (perIssue) {
    reasons.push(`原文数量是「${perIssue[0]}」（单期印量），不是每日订单量。`)
  }
  if (isFoodCold) {
    reasons.push('属于食材/生鲜/冷链或食堂供货配送，不自动按常温小件代发处理；需核查温控、食品资质与具体服务内容。')
    pending.push('冷链/食品资质待核')
  }
  if (regionUnknown) {
    reasons.push('服务地区未在已读正文中明确写出（不能仅凭采购人名称或猜测推定为江门），需人工核查服务地点。')
    pending.push('服务地点')
  } else if (servicePlace && servicePlace !== '江门' && isFoodCold) {
    reasons.push(`项目地点在${servicePlace}（非江门），且非普通常温代发。`)
  }
  if (conflicts.length) {
    reasons.push(`时点冲突需核实：${conflicts.join('；')}；现按较早动作时点 ${shortTime(promptClose || closes)} 提示。`)
    pending.push('时点冲突待核')
  }
  if (!text) {
    reasons.push('目前只读到公告标题，未读到采购需求正文；服务范围、预算口径和履约地均待补。')
    pending.push('公告正文')
  } else if (/详见招标文件|具体采购需求见附件|详见附件/u.test(text)) {
    reasons.push('正文摘录写明“详见招标文件/附件”，完整服务明细需打开原公告附件核对。')
    pending.push('完整服务明细（附件）')
  }
  if (facts.budget == null && !budgetTotalMatch && !commodityPriceTrap) {
    reasons.push('摘录未给出预算数值；仅确认为有偿公开采购，未给满分预算分。')
  }
  reasons.push(breakdownNotes[0] + '。')

  if (!status) {
    if (pending.length > 0 || parts[1] < 20) status = 'verify'
    else if (referenceScore >= 80) status = 'review'
    else status = 'verify'
  }

  if (status === 'review' && scoreInconsistent(parts)) status = 'verify'
  if (status === 'review') {
    reasons.unshift(`规则可接参考：五项硬证据齐全，正式参考分 ${referenceScore} 分（非满分，仍有原公告附件以人工最终核对为准）。`)
  }

  // 原因码与升档提示：code 由最终 status + 已算定事实派生，与状态分流链保持一致。
  // 一致性约束：reject 只挂否决码，verify 只挂待核码；region-mismatch 先于 food-cold，
  // 非江门冷链线索先报地域不匹配，不被 food-cold 掩盖。
  let reasonCode
  if (status === 'closed') {
    reasonCode = 'closed'
  } else if (status === 'review') {
    reasonCode = 'ok'
  } else if (status === 'reject') {
    if (expired) reasonCode = 'expired'
    else if (isConstructionOrDevice) reasonCode = 'device-construction'
    else if (effectiveIntent === '招聘') reasonCode = 'recruiting'
    else if (effectiveIntent === '服务推广') reasonCode = 'promotion'
    else if (unitPrice !== null && unitPrice < FLOOR) reasonCode = 'low-price'
    else if (regionMismatch) reasonCode = 'region-mismatch'
    else reasonCode = 'missing-info'
  } else {
    if (intentConflict) reasonCode = 'conflict'
    else if (effectiveIntent === '无法判断') reasonCode = 'insufficient'
    else if (regionMismatch) reasonCode = 'region-mismatch'
    else if (isFoodCold) reasonCode = 'food-cold'
    else reasonCode = 'missing-info'
  }

  let upgradeHint
  if (reasonCode === 'missing-info') {
    const missingHints = []
    if (!text) missingHints.push('公告正文')
    if (regionUnknown) missingHints.push('服务地点')
    if (!promptClose && !closes) missingHints.push('截止时点')
    if (unitPrice === null && !budgetTotalMatch && !commodityPriceTrap) missingHints.push('可比服务单价')
    if (!facts.dailyUnits && !periodMatch && !perIssue) missingHints.push('日单量/服务周期')
    if (/详见招标文件|具体采购需求见附件|详见附件/u.test(text)) missingHints.push('完整服务明细（附件）')
    upgradeHint = missingHints.length ? `补齐：${missingHints.join('、')}后可再评估` : CODE_DEF['missing-info']
  } else {
    upgradeHint = CODE_DEF[reasonCode]
  }

  const at = item.at || item.capturedAt || new Date(nowMs).toISOString()
  const decision = {
    source: item.source || '公开采购',
    id: String(item.id),
    version: Number.isSafeInteger(item.version) && item.version > 0 ? item.version : 1,
    at,
    status,
    score: status === 'review' ? referenceScore : null,
    parts: status === 'review' ? parts.slice() : [],
    reasons: reasons.slice(0, 8),
    quotes: evidenceQuotes.length ? evidenceQuotes : [title || combined.slice(0, 40)],
    referenceScore,
    breakdown: labels,
    pendingItems: pending,
    sourceType: 'public',
    frozen: false,
    sourceLabel: `公开采购 · ${item.source || '公开公告'}`,
    simulated: false,
    url: item.url || null,
    title,
    servicePlace,
    commodityPriceTrap,
    isFoodCold,
    timeConflict: conflicts.length > 0,
    timeConflictDetail: conflicts.join('；') || null,
    closes: promptClose || closes || null,
    quoteDeadline: promptClose || closes || null,
    deadlineType: deadlineKind,
    deadlineKind,
    docClose: item.docClose || pts.docClose || null,
    signupClose: item.signupClose || pts.signupClose || null,
    bidClose: item.bidClose || pts.bidClose || null,
    openAt: openAt || null,
    publishedAt: item.publishedAt || item.publishedDate || null,
    fetchedAt: item.fetchedAt || item.capturedAt || item.stamp || null,
    allowVerifyClaim: status === 'verify', // 只有待核公告可“认领核查”，不等于可报价
    withdrawn: Boolean(item.withdrawn || status === 'closed'),
    profile: {
      who: (title.split(/(?:20\d{2}|公开招标|招标公告|框架协议|采购项目)/u)[0] || '').trim() || `${item.source}采购人`,
      goods: item.goods || (combined.match(/(杂志|盐商品|盐|五金配件|猪肉|食材|蔬菜|粮油|快递|物流|仓储)/u)?.[1] || null),
      origin: item.origin || (combined.match(/始发地[为是：:]?\s*([^，。,;\s]+)/u)?.[1] || servicePlace),
      dest: text.match(/目的地[为是：:]?\s*([^，。,;\s]+)/u)?.[1] || '未在摘录写明',
      city: servicePlace,
      servicePlace,
      dailyVolume: perIssue ? `${perIssue[0]}（单期数量，非日单量）` : (facts.dailyUnits ? `${facts.dailyUnits} 单/天` : (budgetTotalMatch ? null : null)),
      volumeText: perIssue ? `${perIssue[0]}（单期数量）` : null,
      service: serviceText || title.slice(0, 60),
      priceUnit: unitPrice !== null ? '元/件（单）' : null,
      budget: unitPrice !== null ? `${unitPrice} 元/件` : (budgetTotalMatch ? `${budgetTotalMatch[1]} 万元（总预算）` : (commodityPriceTrap ? null : null)),
      budgetRaw: commodityPriceTrap ? `${shippingPriceMatch[0]}（商品包邮价，非服务单价）` : null,
      deadlineAt: promptClose || closes || null,
      deadlineKind,
      intentLabel,
      missing: pending,
      evidence: evidenceQuotes,
      simulated: false,
      sourceType: 'public',
      url: item.url || null,
      publishedAt: item.publishedAt || item.publishedDate || null,
      fetchedAt: item.fetchedAt || item.capturedAt || item.stamp || null,
      volumeNote: perIssue ? `${perIssue[0]}（每期量，非日单量）` : null,
    },
  }
  if (cloud && cloud.intent) decision.aiReview = {intent: cloud.intent, question: cloud.question || '', model: cloud.model || 'deepseek', at: cloud.at || null}
  // 末尾追加三个确定性分流字段：expired/reasonCode/upgradeHint，不改动既有字段与顺序。
  decision.expired = expired
  decision.reasonCode = reasonCode
  decision.upgradeHint = upgradeHint
  return decision
}
