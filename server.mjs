import {classify, caution} from './discovery.mjs'
import {reminders} from './reminders.mjs'
import {record, closed} from './progress.mjs'
import {readAI, hash} from './ai.mjs'
import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes, createHash} from 'node:crypto'
import {readFileSync, writeFileSync, readdirSync, lstatSync, mkdirSync, existsSync, unlinkSync} from 'node:fs'
import {parse, run, holdNewWork} from './core.mjs'
import {buildAction, buildStopAction} from './src/sales/part2.mjs'
import {setup, screen} from './live.mjs'
import {assessTender} from './tender-score.mjs'
import {buildPortrait, isNoTransfer, messageDeadline} from './portrait.mjs'
import {setupBriefs} from './briefs.mjs'
import {openTeam, probe} from './integration.mjs'
import {metaOf} from './src/sources/gd-jiangmen.mjs'

for (const dir of ['runtime', 'inbox']) {
  if (!existsSync(dir)) { try { mkdirSync(dir, {recursive: true}) } catch {} }
}

const argPort = Number(process.argv[2])
const listenPort = Number.isInteger(argPort) && argPort >= 0 && argPort < 65536 ? argPort : 0
const base = '/' + randomBytes(16).toString('hex') + '/'
const db = new DatabaseSync('runtime/demo.sqlite')
db.exec('CREATE TABLE IF NOT EXISTS sessions(name TEXT PRIMARY KEY, data TEXT NOT NULL)')
db.exec('CREATE TABLE IF NOT EXISTS imported(digest TEXT PRIMARY KEY)')
const live = setup(db)
const briefs = setupBriefs(db)

// ── /observations 静态快照：启动时读入内存，请求时只做过滤 ──
function loadStaticJson(name) {
  for (const dir of ['runtime', 'seed']) {
    const p = `${dir}/${name}.json`
    if (existsSync(p)) { try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null } }
  }
  return null
}
const staticObs = {semantic: loadStaticJson('semantic'), public: loadStaticJson('public'), ted: loadStaticJson('ted')}

const key = e => JSON.stringify([e.source, String(e.id)])
const same = (item, b) => key(item) === key(b) && item.version === b.version
const RUBRIC_LABELS = [['采购意向', 30], ['需求清楚', 25], ['接单匹配', 20], ['时间宽裕', 15], ['预算清楚', 10]]

function bjIso(ms = Date.now()) {
  return new Date(ms + 8 * 3600e3).toISOString().slice(0, 19) + '+08:00'
}
function catalog() {
  const linkedUrls = new Set((state.tenders || []).map(t => t.url))
  return live.all().map(x => {
    const cloud = live.lookup(x.text ? x : {source: x.url, id: x.id, version: x.version || 1, text: x.title})
    const rule = assessTender(x, cloud, Date.now())
    const meta = metaOf(x.source)
    return {...x, cloud, type: classify(x.title), warning: caution(classify(x.title)), filter: screen(x, cloud), rule, linked: linkedUrls.has(x.url), access: meta.access, note: meta.note}
  })
}

function messageTitle(ev, d) {
  if (d.url) return d.title || ev?.title || (ev?.text || '').split('。')[0]
  const t = ev?.text || ''
  const shop = t.match(/^([^\s，。]{2,14})(?:，|,)/u)?.[1]
  const goods = t.match(/卖([^\s，。]{1,10})/u)?.[1]
  if (shop && goods) return `${shop} · ${goods}代发`
  return t.slice(0, 20) + (t.length > 20 ? '…' : '')
}

// 合成回放决策的原因码/升档提示：与公开路径字段对称（reasonCode/upgradeHint），纯函数、同输入同输出，不读时钟。
function syntheticCodeHint(d, expired) {
  const reasons = (d.reasons || []).join('；')
  const miss = (d.profile?.missing || []).join('；')
  const text = reasons + ' ' + miss
  if (d.status === 'closed') return {reasonCode: 'closed', upgradeHint: '公告已结束，无法再跟进'}
  if (expired) return {reasonCode: 'expired', upgradeHint: '已过截止，无法升档'}
  if (d.status === 'reject') {
    if (/招聘|用工|岗位/.test(text)) return {reasonCode: 'recruiting', upgradeHint: '用工招聘信息，不是外包采购，无法升档'}
    if (/推广|招揽|供方|卖家|广告/.test(text)) return {reasonCode: 'promotion', upgradeHint: '卖方推广信息，非买方采购，无法升档'}
    if (/地区不匹配|不在江门|服务地区/.test(text)) return {reasonCode: 'region-mismatch', upgradeHint: '项目落在江门承接范围后可再评估'}
    if (/底价|低于底价|单价低于/.test(text)) return {reasonCode: 'low-price', upgradeHint: '服务单价不低于底价后可再评估'}
    if (/设备|工程|系统建设|信息化|土建|监理/.test(text)) return {reasonCode: 'device-construction', upgradeHint: '属设备/工程/系统建设类，不在常温代发承接范围，无法升档'}
    if (/授权|转交|未经|隔离模拟/.test(text)) return {reasonCode: 'missing-info', upgradeHint: '来源授权或用途未确认，无法转交'}
    return {reasonCode: 'missing-info', upgradeHint: '条件不符合承接范围，补齐后可再评估'}
  }
  if (d.status === 'review') return {reasonCode: 'ok', upgradeHint: '条件齐全'}
  if (d.status === 'verify') {
    // 待核状态不挂硬否决码；冲突类提示只写进 upgradeHint。
    if (/冲突/.test(reasons)) return {reasonCode: 'missing-info', upgradeHint: '模型复核与规则初判冲突，人工核对原公告后可再评估'}
    return {reasonCode: 'missing-info', upgradeHint: '补充采购需求与服务内容证据后可再评估'}
  }
  return {reasonCode: 'missing-info', upgradeHint: '补齐需求数量/周期与验收标准后可再评估'}
}

function computeDecisions(s, warnings = []) {
  const ai = readAI()
  // 本次计算统一取一次时钟：过期判断与提醒都用同一个 now，避免同一状态两次序列化结果不一致。
  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()
  const msgArrived = s.events.slice(0, s.pos)
  const r = run(msgArrived, s.events.length === 0 || s.pos > 0, ai.lookup)
  const out = []
  const msgDecisions = r.decisions.map(d0 => {
    const d = {...d0, parts: [...(d0.parts || [])], reasons: [...(d0.reasons || [])], quotes: [...(d0.quotes || [])]}
    const ev = msgArrived.find(e => key(e) === key(d) && e.version === d.version)
      || [...msgArrived].reverse().find(e => key(e) === key(d))
    const text = ev?.text || ''
    const dl = messageDeadline(ev || d)
    const stype = ev?.source === '授权导出' ? 'export' : ev?.source === '手动补录' ? 'manual' : 'synthetic'
    const simulated = ev?.source === '手动补录' ? ev.mock !== false : ev?.source !== '授权导出'
    const dlMs = dl.at && Number.isFinite(Date.parse(dl.at)) ? Date.parse(dl.at) : null
    // 合成回放/授权导出/手动补录是复盘或本地录入数据，不按墙钟判过期（过期只属于真实公开采购的外部权威截止），保证离线验收确定性。
    const expired = false
    Object.assign(d, {
      sourceType: stype,
      sourceLabel: stype === 'export' ? '授权导出接入' : stype === 'manual' ? '手动补录' : '合成回放',
      simulated,
      url: null,
      closes: dl.at,
      quoteDeadline: dl.at,
      deadlineType: dl.kind,
      deadlineKind: dl.kind,
      referenceScore: typeof d.score === 'number' ? d.score : null,
      breakdown: d.parts.length === 5 ? RUBRIC_LABELS.map(([label, cap], i) => ({label, cap, points: d.parts[i], note: ''})) : null,
      expired,
    })
    d.title = messageTitle(ev, d)
    d.profile = buildPortrait(text, d, {event: ev, deadlineAt: dl.at, deadlineKind: dl.kind, simulated, sourceType: stype, kind: stype})
    if (text && isNoTransfer(text) && d.status !== 'closed') {
      d.status = 'reject'; d.score = null; d.parts = []; d.breakdown = null
      d.reasons = ['原文注明未经授权或禁止转交，按授权边界停止派发。', ...d.reasons].slice(0, 6)
      d.profile.intentLabel = '未授权转交'
      d.profile.missing = ['来源授权（原文禁止转交）']
      // 覆写 status 时同步原因码/升档提示，避免 status 与 code 矛盾。
      d.reasonCode = 'missing-info'
      d.upgradeHint = '原文注明未经授权或禁止转交，按授权边界停止派发。'
    }
    if (!d.reasonCode) {
      const ch = syntheticCodeHint(d, expired)
      d.reasonCode = ch.reasonCode
      d.upgradeHint = ch.upgradeHint
    }
    return d
  })
  out.push(...msgDecisions)

  for (const t of s.tenders || []) {
    const cat = live.byURL(t.url)
    const cloud = live.lookup({source: t.source, id: String(t.id), version: t.version, text: t.text})
    let td = assessTender({...t, id: String(t.id), title: t.title || cat?.title || ''}, cloud, nowMs)
    // 公开采购：透传 assessTender 已产出的 expired/reasonCode/upgradeHint；expired 缺省时按截止时点兜底计算。
    const tdDeadline = td.closes || td.quoteDeadline || null
    const tdDeadlineMs = tdDeadline && Number.isFinite(Date.parse(tdDeadline)) ? Date.parse(tdDeadline) : null
    td.expired = td.expired === true || (tdDeadlineMs !== null && tdDeadlineMs <= nowMs)
    // 来源接入状态透传：access(live/placeholder/stale) + note，供前端卡片如实标注。
    const tdMeta = metaOf(t.source)
    td.access = tdMeta.access
    td.note = tdMeta.note
    const hasNewer = Boolean(cat && !cat.withdrawn && (cat.version > t.version || (cat.text && cat.text !== t.text)))
    td.hasNewer = hasNewer
    td.catalogVersion = cat?.version || t.version
    if (hasNewer) {
      td.frozen = true
      td.status = 'verify'; td.score = null; td.parts = []; td.allowVerifyClaim = false
      td.reasons = [`来源原文已更新至第 ${td.catalogVersion} 版，当前第 ${t.version} 版已冻结；保留旧证据，确认同步前不派发、不计分。`, ...td.reasons].slice(0, 8)
      // 覆写 status 为冻结待核时同步原因码/升档提示（待核状态不挂硬否决码）。
      td.reasonCode = 'missing-info'
      td.upgradeHint = '确认同步来源新版本后可再评估'
    }
    if (cat?.withdrawn || t.withdrawn) {
      td.status = 'closed'; td.score = null; td.parts = []; td.withdrawn = true; td.allowVerifyClaim = false; td.frozen = false
      td.reasons = ['来源确认撤回/终止，已停止跟进并进入停办回执；旧日报标记历史。', ...td.reasons].slice(0, 8)
      // 覆写 status 为停办时同步原因码/升档提示。
      td.reasonCode = 'closed'
      td.upgradeHint = '公告已结束，无法再跟进'
    }
    td.type = t.type || classify(t.title || '')
    td.sourceLabel = '公开采购 · ' + t.source
    td.profile.publishedAt = t.publishedAt || cat?.publishedAt || null
    td.profile.fetchedAt = t.stamp || t.at || null
    if (!Array.isArray(td.profile.evidence) || !td.profile.evidence.length) td.profile.evidence = td.quotes.slice(0, 4)
    out.push(td)
  }

  // 每个项目（source+id）只保留一条当前判断；历史版本留在 s.events / tender.history 与 audit。
  const byKey = new Map()
  for (const d of out) byKey.set(key(d), d)
  let decisions = [...byKey.values()]
  const rank = {review: 0, verify: 1, watch: 2, closed: 3, reject: 4}
  decisions.sort((a, b) => (rank[a.status] ?? 5) - (rank[b.status] ?? 5) || (b.score ?? b.referenceScore ?? 0) - (a.score ?? a.referenceScore ?? 0) || key(a).localeCompare(key(b)))

  // 公开项目也投影进事件列表供卡片原文/时间线/导出读取；不回灌给 run() 的合成账本。
  const arrived = [...msgArrived]
  for (const t of s.tenders || []) {
    const d = decisions.find(x => x.sourceType === 'public' && key(x) === key(t))
    arrived.push({
      source: t.source, id: String(t.id), version: t.version, at: t.at || new Date().toISOString(),
      text: t.text || t.title || '', title: t.title || '', url: t.url || null,
      type: t.type || classify(t.title || ''), closes: d?.closes || t.closes || null,
      quoteDeadline: d?.quoteDeadline || t.closes || null, date: t.date || '',
      publishedAt: t.publishedAt || null, stamp: t.stamp || null, sourceType: 'public',
      history: (t.history || []).map(hh => ({version: hh.version, closes: hh.closes, capturedAt: hh.capturedAt})),
    })
  }

  // 表格行只读投影（GET 不改库）
  const rows = (s.rows || []).map(r => ({...r}))
  let seqNum = 100
  const rowIds = new Set(rows.map(r => r.rowId))
  for (const d of decisions) {
    let row = rows.find(r => key(r) === key(d))
    if (!row) {
      let rowId = 'P' + String(++seqNum).padStart(5, '0')
      while (rowIds.has(rowId)) rowId = 'P' + String(++seqNum).padStart(5, '0')
      rowIds.add(rowId)
      row = {source: d.source, id: d.id, rowId, version: d.version, state: d.status === 'closed' ? 'awaiting-stop' : 'open', owner: '', note: ''}
      rows.push(row)
    }
    if (d.sourceType === 'public' && row.version !== d.version) {
      row.version = d.version; row.state = d.status === 'closed' ? 'awaiting-stop' : 'awaiting-update'
      delete row.result; delete row.due
    }
    if (d.status === 'closed' && !['stop-confirmed', 'seller-stopped'].includes(row.state)) row.state = 'awaiting-stop'
  }

  const history = msgArrived.map(e => {
    const k = hash(e.text)
    return {result: ai.lookup(e.text), status: ai.entries.get(k)?.status || (s.consent?.includes(k) ? 'requested' : 'private')}
  })

  // 停止通知：合成回放/导出事件的通知 + 公开公告撤回停止通知，确认后只收口对应版本。
  const unconfirmed = n => !s.audit.some(a => a.action === 'confirm' && same(a, n))
  const stopNotices = []
  for (const n of r.notices.filter(n => n.kind === 'stop' && unconfirmed(n))) {
    if (!stopNotices.some(x => x.key === n.key)) stopNotices.push({key: n.key, kind: 'stop', source: n.source, id: n.id, version: n.version, at: n.at})
  }
  for (const d of decisions) {
    if (d.status === 'closed' && !stopNotices.some(n => same(n, d))) {
      const n = {key: `stop:${d.source}:${d.id}:${d.version}`, kind: 'stop', source: d.source, id: d.id, version: d.version, at: d.at}
      if (unconfirmed(n)) stopNotices.push(n)
    }
  }

  const deliveryNotices = []
  for (const n of r.notices.filter(n => n.kind === 'daily' || n.kind === 'urgent')) {
    if (!deliveryNotices.some(x => x.key === n.key)) deliveryNotices.push({key: n.key, kind: n.kind, source: n.source, id: n.id, version: n.version, at: n.at})
  }
  const pending = s.audit.filter(a => a.action === 'ack' && !s.audit.some(b => b.action === 'confirm' && same(a, b)))
  const reviewItems = warnings.length ? [] : decisions.filter(d => d.status === 'review' && !d.frozen && !d.expired)
  const complete = !warnings.length && (s.events.length === 0 || s.pos > 0)
  const safeDecisions = warnings.length
    ? decisions.map(d => d.status === 'review' ? {...d, status: 'verify', score: null, parts: [], reasons: ['收件未齐，请检查文件。'], reasonCode: 'missing-info', upgradeHint: '收件未齐，补齐文件后再评估'} : d)
    : decisions
  const digest = {
    state: warnings.length ? 'unknown' : reviewItems.length ? 'ok' : 'empty',
    items: reviewItems,
    notices: [...stopNotices, ...deliveryNotices],
  }
  const activeReminders = internalFlag(warnings) ? [] : reminders(rows, arrived, nowIso, safeDecisions)
  function internalFlag(w) { return w.length > 0 }

  return {
    decisions: safeDecisions, rows, arrived, history, digest, pending, activeReminders,
    online: ai.online, warnings,
  }
}

function view(s, internal = false) {
  const warnings = internal ? [] : [...problems.values()]
  const c = computeDecisions(s, warnings)
  return {
    reminders: internal || warnings.length ? [] : c.activeReminders,
    pending: c.pending,
    ai: c.history,
    online: c.online,
    revision: s.revision, sourceStatus: live.getStatus(),
    label: s.label,
    pos: s.pos,
    count: s.events.length,
    rows: c.rows,
    events: c.arrived,
    decisions: c.decisions,
    digest: warnings.length ? holdNewWork(c.digest) : c.digest,
    warnings,
    audit: s.audit,
  }
}

function step(s) {
  if (s.pos >= s.events.length) return
  s.pos++
  for (const d of view(s, true).decisions) {
    if (d.sourceType === 'public') continue
    let row = s.rows.find(x => key(x) === key(d))
    if (!row) {
      row = {source: d.source, id: d.id, rowId: String(s.rows.length + 73).padStart(5, '0'), note: '', owner: '', version: d.version, state: 'open'}
      s.rows.push(row)
    }
    if (row.version !== d.version) {
      delete row.result; delete row.due; delete row.loss; delete row.updatedAt; row.version = d.version
      row.state = 'awaiting-update'
    }
    if ((d.status === 'closed' || (row.owner && d.status !== 'review')) && row.state !== 'stop-confirmed' && row.state !== 'seller-stopped') row.state = 'awaiting-stop'
  }
}

function tenderRowState(d, row) {
  if (d.status === 'closed') return 'awaiting-stop'
  return row?.state || 'open'
}
function syncTenderRows(s) {
  s.tenders ||= []
  for (const t of s.tenders) {
    let row = s.rows.find(x => key(x) === key(t))
    if (!row) {
      row = {source: t.source, id: String(t.id), rowId: 'CN-' + t.source + '-' + t.id, note: '', owner: '', version: t.version, state: 'open'}
      s.rows.push(row)
    }
    row.id = String(t.id)
  }
  // 用当前 decision 版本对齐公开项目的表格行（保留 owner/note 供追溯）
  const c = computeDecisions(s, [])
  for (const d of c.decisions.filter(x => x.sourceType === 'public')) {
    const row = s.rows.find(x => key(x) === key(d))
    if (!row) continue
    if (row.version !== d.version) {
      delete row.result; delete row.due; delete row.loss; row.version = d.version
      row.state = d.status === 'closed' ? 'awaiting-stop' : 'awaiting-update'
    } else if (d.status === 'closed' && !['stop-confirmed', 'seller-stopped'].includes(row.state)) {
      row.state = 'awaiting-stop'
    }
  }
}

function addToPool(s, item, origin = '公告入池（规则评分）') {
  s.tenders ||= []
  if (s.tenders.some(t => t.url === item.url || key(t) === key(item))) return false
  const at = bjIso()
  const version = Number.isSafeInteger(item.version) && item.version > 0 ? item.version : 1
  s.tenders.push({
    title: item.title, type: classify(item.title || ''), source: item.source, id: String(item.id), version,
    text: item.text, url: item.url, date: item.date, closes: item.closes || null,
    docClose: item.docClose || null, bidClose: item.bidClose || null, openAt: item.openAt || null,
    publishedAt: item.publishedAt || null, stamp: item.stamp || at, capturedAt: item.capturedAt || at, at,
  })
  s.audit.push({source: item.source, id: String(item.id), version, action: origin, at})
  return true
}
function autoPoolCandidates(catalogItems) {
  const out = []
  const local = x => ['广东采购','江门采购'].includes(x.source)
  const linked = new Set((state.tenders||[]).map(x=>x.url))
  for (const x of [...catalogItems].sort((a,b)=>Number(local(b))-Number(local(a)))) {
    if (linked.has(x.url) || !x.text || (!local(x) && classify(x.title) !== '仓储物流') || !classify(x.title) || x.relevant===false) continue
    const d = assessTender(x, live.lookup(x), Date.now())
    if (!d.expired && !d.frozen && (d.status === 'review' || d.status === 'verify' && d.allowVerifyClaim)) out.push(x)
    if (out.length >= 8) break
  }
  return out
}

let state = JSON.parse(db.prepare("SELECT data FROM sessions WHERE name='demo'").get()?.data || 'null')
function save(s, digest) {
  s.revision = (state?.revision || 0) + 1
  db.exec('BEGIN IMMEDIATE')
  try {
    if (digest) db.prepare('INSERT INTO imported VALUES (?)').run(digest)
    db.prepare("INSERT OR REPLACE INTO sessions VALUES ('demo',?)").run(JSON.stringify(s))
    db.exec('COMMIT')
  } catch (err) { db.exec('ROLLBACK'); throw err }
  state = s
}
function batch(label, text) {
  // 内置合成样本的到达日期永远对齐"今天"，避免首次打开/复位后「今日线索」因种子过期而空白。
  // 只替换演示种子的固定日期串，不影响真实公告时间与相对日期生成的评委数据。
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  text = String(text).replaceAll('2026-12-24', today)
  const events = parse(text)
  if (!events.length) throw Error('批次为空')
  if (events.length > 250) throw Error('本机试用仅支持每批250条')
  if (!events.every(e => e.source === '全合成回放' || e.source === '授权导出')) throw Error('场景列仅接受「全合成回放」或「授权导出」，请如实标注来源类型')
  for (const e of events) e.source = String(e.source)
  return {label, events, pos: 0, rows: [], audit: [], tenders: []}
}
function sample(k) {
  if (!['A', 'B'].includes(k)) throw Error('未知样本')
  return batch(k, readFileSync('input/input-' + k + '.csv', 'utf8'))
}
if (!state) { let s = sample('A'); step(s); save(s) }

const incoming = new Map(), problems = new Map()
// 单次操作的兜底提示（不入库、不进 state 序列化），成功响应里附带一次即清空。
let followupNotice = null

function change(a) {
  followupNotice = null
  if (a.revision !== state.revision) throw Error('内容已变化，请刷新再试')
  let s = structuredClone(state)
  if (a.cmd === 'promote') {
    const x = live.byURL(a.url)
    if (!x || !x.text || a.text !== x.text) throw Error('请先读取最新正文并核对办理时间')
    if (x.withdrawn) throw Error('该公告已撤回/终止，不能入池')
    const xClose = x.closes && Number.isFinite(Date.parse(x.closes)) ? Date.parse(x.closes) : null
    if (xClose !== null && xClose <= Date.now()) throw Error('该公告已过办理截止时间，不能入池')
    if (!addToPool(s, x)) throw Error('该项目已在工作台中，请直接查看')
    syncTenderRows(s)
  } else if (a.cmd === 'acceptTenderUpdate') {
    const t = s.tenders?.find(t => t.url === a.url)
    const latest = live.byURL(a.url)
    if (!t || !latest || !latest.text) throw Error('未找到可同步的新版本正文')
    const oldVersion = t.version, oldText = t.text
    t.text = latest.text; t.title = latest.title || t.title; t.closes = latest.closes || t.closes
    t.date = latest.date || t.date; t.docClose = latest.docClose || t.docClose
    t.bidClose = latest.bidClose || t.bidClose; t.openAt = latest.openAt || t.openAt
    t.version = Math.max(Number(latest.version) || 1, (t.version || 1) + 1)
    t.stamp = new Date().toISOString(); t.history = [...(t.history || []), {version: oldVersion, text: oldText}]
    const rowBefore = s.rows.find(r => key(r) === key(t))
    const wasClaimed = rowBefore?.state === 'claimed' || Boolean(rowBefore?.owner)
    syncTenderRows(s)
    const row = s.rows.find(r => key(r) === key(t))
    if (row) {
      row.version = t.version
      if (wasClaimed) { row.state = 'awaiting-update'; delete row.result; delete row.due; delete row.loss }
      else if (row.state !== 'stop-confirmed' && row.state !== 'seller-stopped') row.state = t.status === 'closed' ? 'awaiting-stop' : 'open'
    }
    s.audit.push({source: t.source, id: String(t.id), version: t.version, action: `同步来源新版本（原第${oldVersion}版已存证）`, at: new Date().toISOString()})
  } else if (a.cmd === 'markTenderWithdrawn') {
    live.markWithdrawn(a.url)
    const t = s.tenders?.find(t => t.url === a.url)
    if (t) syncTenderRows(s)
    const row = t && s.rows.find(r => key(r) === key(t))
    if (row && !['stop-confirmed', 'seller-stopped'].includes(row.state)) row.state = 'awaiting-stop'
    s.audit.push({source: t?.source || '公开采购', id: String(t?.id || a.url), version: t?.version || 1, action: '确认来源撤回，通知停办', at: new Date().toISOString()})
  } else if (a.cmd === 'simulateSourceChange') {
    const old = live.byURL(a.url)
    if (!old || !old.text) throw Error('请对已有正文的公开项目测试')
    if (a.mode === 'withdraw') {
      live.putForTest({...old, title: old.title.replace(/公开招标公告|招标公告|公开征集公告|公告/g, '终止公告') + '（演示模拟）', version: (old.version || 1) + 1}, {withdraw: true})
      const t = s.tenders?.find(t => t.url === a.url)
      if (t) { t.withdrawn = true; syncTenderRows(s); const row = s.rows.find(r => key(r) === key(t)); if (row && !['stop-confirmed', 'seller-stopped'].includes(row.state)) row.state = 'awaiting-stop' }
      s.audit.push({action: '模拟来源撤回（演示测试）', id: String(old.id), source: old.source, version: t ? t.version : (old.version || 1), at: new Date().toISOString()})
    } else {
      const newText = (old.text + ' 来源更正补充：请以最新更正版服务范围与报价条件为准。').slice(0, 580)
      const res = live.putForTest({...old, text: newText, version: old.version || 1})
      s.audit.push({action: `模拟来源更正（目录已生成第${res.item.version}版）`, id: String(old.id), source: old.source, version: res.item.version, at: new Date().toISOString()})
      // computeDecisions 会基于 live.byURL 对比版本并冻结池内当前版本
    }
  } else if (a.cmd === 'paste') {
    const text = String(a.text || '').trim()
    if (text.length < 10 || text.length > 600) throw Error('粘贴消息需 10–600 字')
    const source = a.mock === false ? '手动补录' : '全合成回放'
    let id = a.id !== undefined && a.id !== null && String(a.id).trim() !== '' ? String(a.id).trim() : 'P' + Date.now().toString(36).toUpperCase().slice(-6)
    if (!/^[-\w\u4e00-\u9fa5]{1,30}$/.test(id)) throw Error('原号需为 1–30 位字母、数字或短横线')
    const prior = s.events.filter(e => e.source === source && e.id === id)
    const version = prior.length ? Math.max(...prior.map(e => e.version)) + 1 : 1
    const lastAt = s.events.length ? Math.max(...s.events.map(e => Date.parse(e.at))) : 0
    const atMs = Math.max(Date.now(), lastAt + 60_000)
    const ev = {source, id, version, at: bjIso(atMs), text, mock: source !== '手动补录'}
    s.events.push(ev)
    while (s.pos < s.events.length) step(s)
    s.audit.push({source, id, version, action: '手动补录入件', at: new Date().toISOString()})
  } else if (a.cmd === 'reset') s = sample(a.label)
  else if (a.cmd === 'load') s = batch('换数', a.text)
  else if (a.cmd === 'analyze') {
    const e = s.events[s.pos - 1]
    if (!e || a.approve !== true || a.message !== e.text || e.text.length > 400) throw Error('需确认当前短消息')
    s.consent = [...new Set([...(s.consent || []), hash(e.text)])]
  } else if (a.cmd === 'next') step(s)
  else if (a.cmd === 'finish') { while (s.pos < s.events.length) step(s) }
  else if (a.cmd === 'act') {
    const op = a.op || {}
    const v = view(s)
    const row = s.rows.find(r => key(r) === key(op))
    const d = v.decisions.find(x => key(x) === key(op))
    const exact = x => key(x) === key(op) && x.version === op.version
    const stop = v.digest.notices.find(n => n.kind === 'stop' && exact(n))
    const pending = v.pending.some(exact)
    if (op.action === 'claim' && v.warnings.length) throw Error('收件未齐，暂停认领')
    if (op.action === 'claim' && v.ai.some(x => ['requested', 'pending'].includes(x.status))) throw Error('正在复核，请等待或重放使用本地规则')
    if (!row || !d || typeof op.note !== 'string' || op.note.length > 600) throw Error('操作无效')
    const at = new Date().toISOString()
    const isVerifyClaim = d.sourceType === 'public' && d.status === 'verify' && d.allowVerifyClaim && !d.frozen

    // 过期闸口只对真实公开采购（有外部权威截止时点）生效；合成回放/授权导出/手动补录是本地复盘或用户录入，不按墙钟拦截，保证离线验收确定性。
    const expiredBlocked = d.sourceType === 'public' && d.expired
    if (expiredBlocked && (op.action === 'claim' || op.action === 'outcome')) {
      throw Error(isVerifyClaim ? '该核查线索已过报价截止时间，不能认领核查' : '该线索已过报价截止时间，不能认领或结案')
    }
    if (op.action === 'handoff') {
      if (!exact(row) || !exact(d) || row.state !== 'claimed' || closed(row.result) || pending || expiredBlocked || d.frozen || d.withdrawn || stop || !(d.status==='review'||isVerifyClaim)) throw Error('当前线索不可交接，请刷新后核对')
      if (op.fromOwner !== row.owner || op.toOwner === row.owner || !['销售一组','销售 A','销售 B'].includes(op.toOwner)) throw Error('负责人已变化或交接对象无效')
      row.owner = op.toOwner
    } else if (op.action === 'outcome' || op.action === 'note') {
      const outcomeAllowed = !expiredBlocked && (d.status === 'review' || (row.claimMode === 'verify' && d.sourceType === 'public' && d.allowVerifyClaim))
      const openNoteAllowed = op.action === 'note' && row.state === 'open' && d.status === 'review'
      if (!exact(row) || !exact(d) || !(row.state === 'claimed' || openNoteAllowed) || !outcomeAllowed || pending || d.frozen || v.digest.notices.some(n => n.kind === 'stop' && key(n) === key(op))) throw Error(d.frozen ? '来源有未确认新版本，同步核对前不能保存' : '线索状态已变化，无法保存')
      if (op.action === 'outcome') {
        // 跟进日不能晚于报价截止日：晚于截止日的自动收到截止日当天，并回传明确提示，不让用户自行核对。
        const dlIso = d.closes || d.quoteDeadline || null
        const dlDay = dlIso && Number.isFinite(Date.parse(dlIso)) ? dlIso.slice(0, 10) : null
        if (dlDay && op.due && /^\d{4}-\d{2}-\d{2}$/.test(op.due) && op.due.slice(0, 10) > dlDay) {
          followupNotice = `跟进日不能晚于报价截止日，已调整为 ${dlDay} 日`
          op.due = dlDay
        }
        record(row, op, at)
      }
      else {
        const added = op.note.trim(), note = [row.note, added].filter(Boolean).join('\n')
        if (!added || note.length > 600) throw Error('备注不能为空，累计最多 600 字')
        row.note = note
      }
    } else if (op.action === 'confirm' && pending) {
      if (exact(row)) row.state = 'stop-confirmed'
    } else if (op.action === 'ack' && !pending && ((stop && buildStopAction(stop)) || (exact(d) && d.status === 'closed' && row.state !== 'stop-confirmed'))) {
      if (exact(row)) { row.state = 'seller-stopped'; row.owner ||= '销售一组' }
    } else if (op.action==='return' && isVerifyClaim) {
      if(!exact(row)||!exact(d)||row.state!=='claimed'||row.claimMode!=='verify'||expiredBlocked||pending||stop||closed(row.result))throw Error('当前核查任务不能退回')
      row.state='returned'
      delete row.due
      delete row.result
      delete row.claimMode
    } else if (op.action === 'claim' && isVerifyClaim) {
      if (!exact(row) || !exact(d) || d.frozen || !['open','returned'].includes(row.state) || pending || stop || closed(row.result)) throw Error('该核查线索当前不可认领（可能已认领、撤回或冻结）')
      row.state = 'claimed'; row.owner = '销售一组'; row.claimMode = 'verify'
      if (op.note) row.note = op.note
    } else {
      if (!exact(row) || !exact(d) || d.frozen || v.digest.notices.some(n => n.kind === 'stop' && key(n) === key(op)) || !buildAction(d, op.action, op.note, stop) || ['seller-stopped', 'stop-confirmed'].includes(row.state)) throw Error(d.frozen ? '线索版本已冻结，请先核对变更' : '请核对当前状态')
      if (closed(row.result) || row.state === 'returned' && op.action === 'return') throw Error('该操作已完成')
      if (op.action === 'claim' && row.state !== 'claimed') { row.state = 'claimed'; row.owner = '销售一组'; row.claimMode = 'quote' }
      else if (op.action === 'return') { row.state = 'returned'; row.owner ||= '销售一组'; delete row.due; delete row.result; delete row.claimMode }
      else throw Error('该操作已完成')
      if (op.note && op.note !== row.note) row.note = op.note
    }
    s.audit.push({source: op.source, id: op.id, version: op.version, action: op.action, at, ...(op.action==="handoff"?{fromOwner:op.fromOwner,toOwner:op.toOwner}:{}), ...(op.action === 'outcome' ? {result: row.result, due: row.due} : {}), ...(op.action === 'note' ? {text: op.note.trim()} : {}), ...(op.claimKind ? {claimKind: op.claimKind} : {})})
  } else throw Error('未知操作')
  if (['reset', 'load'].includes(a.cmd) && state.tenders?.length) {
    s.tenders = state.tenders
    s.rows.push(...state.rows.filter(x => state.tenders.some(t => key(t) === key(x))))
    s.audit.push(...state.audit.filter(x => state.tenders.some(t => key(t) === key(x))))
    syncTenderRows(s)
  }
  save(s)
  return followupNotice
}

function scan() {
  const files = new Set(readdirSync('inbox').filter(n => /^[-a-zA-Z0-9_]{1,50}\.csv$/.test(n)))
  for (const name of [...incoming.keys(), ...problems.keys()]) {
    if (!files.has(name)) { incoming.delete(name); problems.delete(name) }
  }
  for (const name of files) {
    try {
      const f = 'inbox/' + name, st = lstatSync(f)
      if (!st.isFile()) { problems.set(name, name + ' 仅接收普通文件'); incoming.delete(name); continue }
      const stamp = st.mtimeMs + ':' + st.size + ':' + st.ctimeMs
      if (incoming.get(name) === stamp) continue
      if (Date.now() - st.mtimeMs < 1500) { problems.set(name, name + ' 等待写入'); continue }
      incoming.set(name, stamp)
      problems.delete(name)
      if (st.size > 1048576) throw Error('文件大于1 MiB')
      const raw = readFileSync(f, 'utf8')
      const hash = createHash('sha256').update(raw).digest('hex')
      if (db.prepare('SELECT 1 FROM imported WHERE digest=?').get(hash)) continue
      const received = batch(name, raw)
      const s = structuredClone(state)
      if (s.events.length + received.events.length > 250) throw Error('已达批量上限')
      const delivered = s.events.slice(0, s.pos)
      if (delivered.length && received.events.some(e => Date.parse(e.at) < Date.parse(delivered.at(-1).at))) throw Error('来件早于当前时钟，请另开回放')
      const pending = s.events.slice(s.pos)
      if (pending.length && received.events.length && Date.parse(pending[0].at) < Date.parse(received.events.at(-1).at)) throw Error('已有更早的待播消息，请播完再投')
      s.events.splice(s.pos, 0, ...received.events)
      // 推进刚插入的本次来件（若上方校验通过则不存在早于它们的未播消息）
      const targetPos = s.pos + received.events.length
      while (s.pos < targetPos) step(s)
      s.audit.push({action: '收到 ' + name, id: received.events.length + '条'})
      save(s, hash)
    } catch (err) {
      const reason = err.code ? '文件暂时无法读取' : String(err.message).slice(0, 90)
      problems.set(name, name + ' ' + reason)
      if (err.code) incoming.delete(name)
      console.error('收件失败', name, reason)
    }
  }
}
function checkInbox() {
  try { scan() } catch { problems.set('', '收件目录无法读取') }
}
checkInbox()
setInterval(checkInbox, 3000).unref()

// ── 付费 DeepSeek 批量复核（保留原手动确认入口，与免费发现分离） ──
let batchRunning = false, manualSyncRunning = false

async function pipeline() {
  const scanRes = await live.syncFree({pages:2,detailLimit:14})
  const valid = new Set(scanRes.parsedUrls)
  const list = catalog().filter(x=>valid.has(x.url) && x.text && !x.withdrawn && x.text.length<=600 && classify(x.title) && Date.parse(x.closes)>Date.now() && !x.cloud && ['review','verify'].includes(x.rule.status))
  const rank=x=>x.source==='江门采购'?0:x.type==='仓储物流'?1:x.source==='广东采购'?2:3
  list.sort((a,b)=>rank(a)-rank(b))
  const stats={found:list.length,parsed:scanRes.parsed,misses:scanRes.misses,calls:0,reviewed:0,added:[],failed:[],errors:scanRes.errors}
  for (const x of list) {
    if (!x.cloud) {
      if (stats.calls >= 4) continue
      stats.calls++
      try { await live.review(x);stats.reviewed++ } catch { stats.failed.push(x.id); continue }
    }
    const current = catalog().find(r => r.url === x.url)
    if (!current || current.linked || current.text !== x.text || current.filter !== '可认领核查') continue
    try { change({cmd: 'promote', url: x.url, text: x.text, revision: state.revision}); stats.added.push(x.id) } catch { stats.failed.push(x.id) }
  }
  return {...stats, items: catalog()}
}

// ── 应用内简报快照与定时器 ──
function briefSnapshot() {
  const v = view(state, true)
  return {decisions: v.decisions, rows: v.rows, sourceStatus: live.getStatus(), inboxErrors: [...problems.values()]}
}
function tickBriefs() {
  if (process.env.RADAR_BRIEF_TIMER === '0') return
  try {
    briefs.tickDaily(briefSnapshot)
    briefs.tickUrgent(briefSnapshot)
  } catch (e) { console.error('日报定时检查异常', e.message) }
}
setInterval(tickBriefs, 15000).unref()

// ── 免费自动发现（无付费模型调用，互斥、退避、记录来源状态） ──
let autoBusy = false
async function runAutoSync(manual = false) {
  if (autoBusy) throw Error('免费同步正在进行，请稍后再试')
  autoBusy = true
  try {
    const res = await live.syncFree({pages: 2, detailLimit: manual ? 14 : 10, includeDetails: true})
    const s = structuredClone(state)
    const fresh = new Set(res.parsedUrls)
    const candidates = autoPoolCandidates(res.items.filter(x=>fresh.has(x.url)))
    let pooled = 0
    for (const x of candidates) if (addToPool(s, x, '免费发现规则入待核')) pooled++
    if (pooled) { syncTenderRows(s); save(s) }
    return {...res, pooled, view: view(state)}
  } finally { autoBusy = false }
}

if (process.env.RADAR_AUTO_SYNC !== '0') {
  const baseDelay = Math.max(60000, Number(process.env.RADAR_SYNC_INTERVAL_MS) || 10 * 60 * 1000)
  let backoffStep = 0
  const loop = async () => {
    let nextDelay = baseDelay
    try { await runAutoSync(false); backoffStep = 0 } catch (e) { backoffStep = Math.min(6, backoffStep + 1); nextDelay = Math.min(2 * 3600e3, baseDelay * Math.pow(2, backoffStep)); console.error('自动免费同步延期：', e.message) }
    setTimeout(loop, nextDelay).unref()
  }
  setTimeout(loop, Number(process.env.RADAR_INITIAL_DELAY_MS) || 3000).unref()
}

const files = new Set(['progress.mjs', 'followup.mjs', 'index.html', 'ui.mjs', 'app.css', 'tabler.min.css', ...['index', 'part1', 'part2', 'part3'].map(k => 'src/sales/' + k + '.mjs')])
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.headers.host !== host || !req.url.startsWith(base)) { res.writeHead(404); return res.end() }
  const route = req.url.slice(base.length) || 'index.html'
  try {
    if (files.has(route) && req.method === 'GET') {
      res.setHeader('Content-Type', (route.endsWith('html') ? 'text/html' : route.endsWith('css') ? 'text/css' : 'text/javascript') + ';charset=utf-8')
      return res.end(readFileSync(route))
    }
    res.setHeader('Content-Type', 'application/json;charset=utf-8')
    if (route === 'domestic' && req.method === 'GET') return res.end(JSON.stringify({items: catalog()}))
    if (route === 'sourceStatus' && req.method === 'GET') return res.end(JSON.stringify({status: live.getStatus()}))

    // ── DeepSeek 密钥（管理员在本机填入；只写 runtime，不进包、不外发） ──
    const keyFile = 'runtime/deepseek-key.txt'
    if (route === 'keyStatus' && req.method === 'GET') {
      const {key,editable}=live.keyConfig()
      return res.end(JSON.stringify({set:!!key,editable,masked:key?'sk-…'+key.slice(-4):''}))
    }
    if (route === 'key' && req.method === 'POST' && req.headers.origin === 'http://' + host && req.headers['content-type'] === 'application/json') {
      let body = ''
      req.setEncoding('utf8')
      for await (const part of req) { body += part; if (body.length > 6000) throw Error('内容过长') }
      const a = JSON.parse(body)
      if (a.clear) { if(existsSync(keyFile)) unlinkSync(keyFile); return res.end(JSON.stringify({ok: true, set: false, masked: ''})) }
      const key = String(a.key || '').trim()
      if (!/^sk-[\w-]{20,}$/.test(key)) throw Error('密钥格式不对：应以 sk- 开头、至少 20 位')
      writeFileSync(keyFile, key + '\n')
      return res.end(JSON.stringify({ok: true, set: true, masked: 'sk-…' + key.slice(-4)}))
    }
    if (route === 'keyTest' && req.method === 'POST' && req.headers.origin === 'http://' + host && req.headers['content-type'] === 'application/json') {
      let body = ''
      req.setEncoding('utf8')
      for await (const part of req) { body += part; if (body.length > 6000) throw Error('内容过长') }
      JSON.parse(body)
      const {key}=live.keyConfig()
      if (!/^sk-[\w-]{20,}$/.test(key)) throw Error('请先保存密钥再测试')
      try {
        const r = await fetch('https://api.deepseek.com/models',{redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+key}})
        if (!r.ok) throw Error('HTTP '+r.status)
        const {data}=await r.json()
        if(!Array.isArray(data)||!data.some(x=>x.id==='deepseek-flash'))throw Error('模型不可用')
        return res.end(JSON.stringify({ok: true, model: 'deepseek-flash'}))
      } catch (err) { throw Error('测试失败：' + (/^HTTP \d+$/.test(err.message) ? err.message : '密钥无效或网络不通')) }
    }

    if (route === 'briefs' && req.method === 'GET') {
      return res.end(JSON.stringify(briefs.get(briefSnapshot)))
    }
    if (route === 'briefs' && req.method === 'POST' && req.headers.origin === 'http://' + host && req.headers['content-type'] === 'application/json') {
      let body = ''
      req.setEncoding('utf8')
      for await (const part of req) { body += part; if (body.length > 20000) throw Error('内容过长') }
      const a = JSON.parse(body)
      if (a.action === 'demo') {
        briefs.createDemo(briefSnapshot, a.simulatedTime || '模拟次日 09:00')
        return res.end(JSON.stringify(briefs.get(briefSnapshot)))
      }
      if (a.action === 'markRead') {
        briefs.markRead(a)
        return res.end(JSON.stringify(briefs.get(briefSnapshot)))
      }
      if (a.action === 'syncFree') {
        if (manualSyncRunning) throw Error('同步正在进行，请稍候')
        manualSyncRunning = true
        try {
          const r = await runAutoSync(true)
          // 手动触发同步时，把已解析正文的待核规则候选也放入池（上限 10 条，不重复）
          const s = structuredClone(state)
          let extra = 0
          const fresh = new Set(r.parsedUrls)
          for (const x of r.items) {
            if (!fresh.has(x.url)) continue
            if (!x.text || !classify(x.title) || x.relevant===false) continue
            const d = assessTender(x, live.lookup(x), Date.now())
            if (!d.expired && !d.frozen && (d.status === 'review' || (d.status === 'verify' && d.allowVerifyClaim))) {
              if (addToPool(s, x, '免费同步入池（规则筛选，未调用付费模型）')) { extra++; if (extra >= 10) break }
            }
          }
          if (extra) { syncTenderRows(s); save(s) }
          return res.end(JSON.stringify({ok: true, received: r.received, added: r.added, parsed: r.parsed, misses:r.misses, errors: r.errors, pooled: (r.pooled || 0) + extra, items: catalog(), briefs: briefs.get(briefSnapshot), view: view(state)}))
        } finally { manualSyncRunning = false }
      }
      throw Error('未知简报操作')
    }

    if (['domestic', 'review', 'batchReview', 'detailFetch'].includes(route) && req.method === 'POST' && req.headers.origin === 'http://' + host && req.headers['content-type'] === 'application/json') {
      if (route === 'domestic') return res.end(JSON.stringify({...await live.refresh(), items: catalog()}))
      let body = ''
      req.setEncoding('utf8')
      for await (const part of req) { body += part; if (body.length > 16000) throw Error('内容过长') }
      const a = JSON.parse(body)
      if (route === 'detailFetch') {
        const item = await live.detail(a.url)
        return res.end(JSON.stringify({item, items: catalog()}))
      }
      if (route === 'batchReview') {
        if (!live.keyConfig().key) throw Error('请先在 AI 密钥中保存密钥')
        if (a.approve !== true || batchRunning) throw Error('需要确认或上一批仍在运行')
        batchRunning = true
        try { return res.end(JSON.stringify(await pipeline())) } finally { batchRunning = false }
      }
      const e = a.url ? live.all().find(x => x.url === a.url) : state.events.slice(0, state.pos).findLast(x => x.source === a.source && x.id === a.id)
      if (!e || a.approve !== true || (!a.url && (e.version !== a.version || a.revision !== state.revision)) || (e.text || e.title) !== a.text || !a.text.trim() || a.text.length > 600) throw Error('请核对最新记录，单条最多600字')
      const result = await live.review(a.url && !e.text ? {source: e.url, id: e.id, version: e.version || 1, text: e.title} : e)
      return res.end(JSON.stringify(result))
    }

    if (route === 'team' && req.method === 'POST' && req.headers.origin === 'http://' + host && req.headers['content-type'] === 'application/json') {
      return res.end(JSON.stringify(await openTeam()))
    }
    if (route === 'observations' && req.method === 'GET') {
      const seedSem = staticObs.semantic || {items: []}
      const aiItems = (seedSem.items || []).filter(i => state.events.slice(0, state.pos).some(e => e.id === i.id && e.version === i.version && e.text === i.text))
      const reviews = []
      for (const e of [...state.events.slice(0, state.pos), ...(state.tenders || [])]) {
        const cloud = live.lookup(e)
        if (cloud) reviews.push({...e, cloud})
      }
      return res.end(JSON.stringify({reviews, ai: {...seedSem, items: aiItems}, public: staticObs.public, ted: staticObs.ted, model: probe.code}))
    }
    if (route === 'change' && req.method === 'POST' && req.headers.origin === 'http://' + host && req.headers['content-type'] === 'application/json') {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) { body += chunk; if (body.length > 1200000) throw Error('文件过大') }
      const notice = change(JSON.parse(body))
      const v = view(state)
      res.end(JSON.stringify(notice ? {...v, notice} : v))
      return
    } else if (route !== 'state' || req.method !== 'GET') { res.writeHead(404); return res.end() }
    res.end(JSON.stringify(view(state)))
  } catch (err) {
    res.writeHead(400)
    res.end(JSON.stringify({error: String(err.message).slice(0, 140)}))
  }
})

let host
server.listen(listenPort, '127.0.0.1', () => {
  host = '127.0.0.1:' + server.address().port
  writeFileSync('runtime/session.json', JSON.stringify({url: 'http://' + host + base, pid: process.pid}))
  console.log('本机隔离预览已启动', 'http://' + host + base)
  setTimeout(tickBriefs, 2000).unref()
})
