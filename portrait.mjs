// 统一买家画像与原文时限工具：所有字段都来自原文或明确的公告时点字段，读不到为 null（显示未知）。
import {extractIntent} from './src/judge/part1.mjs'
import {readDeadlines} from './src/judge/part3.mjs'

export function isNoTransfer(text = '') {
  return /未经(?:本人|买方|商家|客户|发布人|贵司)?授权|未经同意.{0,4}(?:转交|外发)|请勿转交|禁止转交|不得转交|不允许转交|无权转交/u.test(String(text))
}

const pad = (n, len = 2) => String(n).padStart(len, '0')

export function parseCnDateTime(raw) {
  if (!raw) return null
  const m = String(raw).match(/(20\d{2})\s*[-年/]\s*(\d{1,2})\s*[-月/]\s*(\d{1,2})\s*[日号]?\s*(?:\d{1,2}\s*[:：]\s*\d{2}|\d{1,2}\s*[时点]\s*\d{0,2})?/)
  if (!m) return null
  const rest = m[0].slice(m[0].indexOf(m[3]) + m[3].length)
  const t = rest.match(/(\d{1,2})\s*[:：]\s*(\d{2})|(\d{1,2})\s*[时点]\s*(\d{1,2})?/)
  const hh = t ? (t[1] ?? t[3]) : '09'
  const mm = t ? (t[2] ?? (t[4] || '00')) : '00'
  const h = Number(hh)
  if (h > 23 || Number(mm) > 59 || Number(m[2]) > 12 || Number(m[3]) > 31) return null
  return `${m[1]}-${pad(m[2])}-${pad(m[3])}T${pad(h)}:${pad(mm)}:00+08:00`
}

export function extractTenderPoints(title = '', text = '', dateField = '') {
  const all = [title, text, dateField].filter(Boolean).join(' ')
  const pick = (labels) => {
    for (const label of labels) {
      const m = all.match(new RegExp(`(?:${label})[^0-9]{0,10}((?:20\\d{2}\\s*[-年/]\\s*\\d{1,2}\\s*[-月/]\\s*\\d{1,2}[^0-9]{0,4}\\d{1,2}\\s*[:：时]\\s*\\d{1,2})|(?:20\\d{2}-\\d{2}-\\d{2}\\s+\\d{2}:\\d{2}))`, 'u'))
      if (m) {
        const at = parseCnDateTime(m[1])
        if (at) return at
      }
    }
    return null
  }
  return {
    docClose: pick(['获取文件截至', '获取文件截止', '招标文件获取', '下载截止', '领购截止', '领取文件']),
    signupClose: pick(['报名截止', '登记截止', '资格预审截止']),
    bidClose: pick(['投标截止', '递交截止', '提交投标文件截止', '报价截止']),
    openAt: pick(['开标时间', '开标']),
  }
}

export function messageDeadline(e) {
  if (e?.closes && Number.isFinite(Date.parse(e.closes))) return {at: e.closes, kind: e.deadlineType || '办理截止'}
  if (!e?.text || !e?.at) return {at: null, kind: '报价截止'}
  try {
    const w = readDeadlines(e.text, e.at)
    if (w.quoteDeadline) return {at: w.quoteDeadline, kind: '报价截止', conflicts: w.deadlineConflicts}
    if (w.registrationDeadline) return {at: w.registrationDeadline, kind: '登记/报名截止', conflicts: w.deadlineConflicts}
  } catch {}
  return {at: null, kind: '报价截止'}
}

export function shortTime(iso) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '未知'
  const d = new Date(Date.parse(iso) + 8 * 3600e3)
  return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

const PLACES = [
  '北京', '上海', '天津', '重庆', '广东', '广西', '江苏', '浙江', '山东', '福建', '江西', '湖北', '湖南', '河南', '河北', '安徽', '四川', '贵州', '云南', '陕西', '山西', '辽宁', '吉林', '黑龙江', '海南', '甘肃', '青海', '内蒙古', '新疆', '西藏', '宁夏',
  '广州', '深圳', '珠海', '汕头', '佛山', '韶关', '湛江', '肇庆', '江门', '茂名', '惠州', '梅州', '汕尾', '河源', '阳江', '清远', '东莞', '中山', '潮州', '揭阳', '云浮',
  '威海', '荣成', '绍兴', '柯桥', '德州', '菏泽', '阜阳', '萍乡', '上高', '哈尔滨', '大亚湾',
]

export function normalizePlace(raw) {
  if (!raw) return null
  const s = String(raw).trim().replace(/[（(][^）)]*[）)]/g, '')
  for (const p of PLACES) {
    if (s.includes(p)) return p
  }
  return s.replace(/(?:省|市|县|区)$/u, '').slice(0, 12) || null
}

export function findServicePlace(title = '', text = '') {
  const combined = `${title}。${text || ''}`
  // 1) 快递/仓储始发地优先（例如中盐上海采购、江西仓始发）
  let m = combined.match(/(?:快递)?始发地[为是：:]?\s*([^，。,;；\s]{2,12})/u)
  if (m) {
    const p = normalizePlace(m[1])
    if (p) return p
  }
  // 2) 明确的服务地/交货地/项目所在地
  m = combined.match(/(?:服务地点|履约地点|交货地点|配送地点|实施地点|项目地点|项目所在地|服务区域)[：:为]?\s*([^，。；;\s]{2,20})/u)
  if (m) {
    const p = normalizePlace(m[1])
    if (p) return p
  }
  m = combined.match(/(?:位于|坐落于)[（(]?([^）)，。；;\s]{2,20})/u)
  if (m) {
    const p = normalizePlace(m[1])
    if (p) return p
  }
  // 3) 标题中的明确行政地名（如 深圳市财政局 / 哈尔滨工业大学（威海）/ 惠州大亚湾）
  for (const p of PLACES) if (title.includes(p)) return p
  const head = title.match(/^([^\s《》]{2,6}?)(?:市|省)/u)
  if (head) return normalizePlace(head[1])
  // 4) 正文里的明确项目位置
  m = combined.match(/本项目(?:位于|在)([^，。；;]{2,15})/u)
  if (m) return normalizePlace(m[1])
  return null
}

const sliceQuote = (text, snippet, max = 110) => {
  if (!snippet || !text) return null
  const idx = text.indexOf(snippet)
  if (idx < 0) return null
  let start = text.lastIndexOf('。', Math.max(0, idx - 1))
  start = start < 0 ? 0 : start + 1
  let end = text.indexOf('。', idx + snippet.length)
  end = end < 0 ? text.length : end + 1
  let q = text.slice(start, end).trim()
  if (q.length > max) q = text.slice(Math.max(0, idx - 12), Math.min(text.length, idx + snippet.length + 30)).trim()
  return text.includes(q) ? q : null
}

export function buildPortrait(text = '', decision = {}, extra = {}) {
  const facts = text ? extractIntent(text) : {delivery: {}}
  const dl = extra.deadlineAt !== undefined ? {at: extra.deadlineAt, kind: extra.deadlineKind || '办理截止'} : messageDeadline({...extra.event, text, closes: extra.deadlineAt || extra.closes})
  const shop = text.match(/([^\s，。；;]{2,18}(?:网店|百货|旗舰店|小店|商行|工厂|厂))/u)?.[1]
    || text.match(/([^\s，。；;]{3,24}(?:公司|局|学校|大学|海关|大队|支队|中心|政府))/u)?.[1]
    || null
  const goods = text.match(/卖([^\s，。；;]{1,14})/u)?.[1]
    || (extra.goods || null)
  const fromMatch = text.match(/从([^\s，。；;]{2,10})发/u)?.[1] || text.match(/始发地[为是：:]?\s*([^，。,;\s]{2,10})/u)?.[1] || null
  const toMatch = text.match(/目的地[为是：:]?\s*([^，。,;\s]{2,12})/u)?.[1] || null
  const city = extra.servicePlace || facts.city || null
  const budget = facts.budget
    ? `${facts.budget.value}元/${facts.budget.unit === 'per_order' ? '件（单）' : '项'}`
    : (extra.budgetText || null)
  // 缺项口径与 tender-score.mjs 的 pending 保持一致：短标签、去重、不重复造词。
  const missing = []
  const pushMissing = (label) => { if (!missing.includes(label)) missing.push(label) }
  if (!text) pushMissing('公告正文')
  if (!goods && extra.kind !== 'tender') pushMissing('货品类型')
  if (!city) pushMissing('服务地点')
  if (extra.kind !== 'tender') {
    if (!facts.dailyUnits) pushMissing('日单量')
    if (!budget) pushMissing('预算金额')
    if (!dl.at) pushMissing('截止时点')
  } else {
    if (!extra.unitPrice) pushMissing('可比服务单价')
  }
  return {
    who: shop || (extra.source ? `${extra.source}采购单位` : null),
    goods: goods || extra.goods || null,
    origin: fromMatch ? fromMatch.replace(/省$/u, '') : (city || null),
    dest: toMatch || extra.dest || null,
    city,
    servicePlace: extra.servicePlace || city,
    dailyVolume: facts.dailyUnits ? `${facts.dailyUnits} 单/天` : (extra.volumeText || null),
    service: facts.delivery?.item ? `${facts.delivery.item}${facts.delivery.acceptance ? ' · ' + facts.delivery.acceptance : ''}` : (extra.serviceText || null),
    priceUnit: extra.unitPrice ? '元/件（单）' : (facts.budget ? '元/件（单）' : (extra.priceUnit || null)),
    budget,
    deadlineAt: dl.at || null,
    deadlineKind: extra.deadlineKind || dl.kind || '办理截止',
    deadlineText: dl.at ? `${shortTime(dl.at)} · ${extra.deadlineKind || dl.kind}` : '未知',
    intentLabel: extra.intentLabel || (facts.intent === 'quote' ? '采购询价' : '规则待判'),
    missing,
    evidence: (decision.quotes || []).slice(0, 4),
    simulated: extra.simulated !== false,
    sourceType: extra.sourceType || 'synthetic',
    url: extra.url || null,
    publishedAt: extra.publishedAt || null,
    fetchedAt: extra.fetchedAt || null,
  }
}

export {sliceQuote}
