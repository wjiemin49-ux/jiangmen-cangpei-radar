import {mount} from './src/sales/index.mjs'
import {prepareSalesView} from './src/sales/part3.mjs'

const el = id => document.getElementById(id)
const h = (tag, cls, ...children) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue
    n.append(c instanceof Node ? c : String(c))
  }
  return n
}
// 空态条目：给出可点的下一步入口，切到指定分组并清空搜索词
function nextEntry(label, targetTab) {
  const b = h('button', 'linkD', label)
  b.onclick = () => { finder.value = sessionStorage.find = ''; sessionStorage.tab = tab = targetTab; redraw?.() }
  return b
}
// 搜索无结果时：查公开目录未入池条目是否命中关键词，命中则给出跨目录直达入口
async function loadDirHits(kw, root) {
  if (!kw) return
  try {
    const r = await fetch('domestic'); if (!r.ok) return
    const data = await r.json()
    const n = (data.items || []).filter(x => !x.linked && [x.title, x.text].join(' ').toLowerCase().includes(kw)).length
    if (!n || !root.isConnected) return
    const acts = root.querySelector('.emptyActs') || root
    acts.append(h('p', 'emptyNext', '公开目录另有 ' + n + ' 条未入池结果'))
    const b = h('button', 'btn btn-sm', '去公开采购查看')
    b.onclick = () => { cnFilter = kw; el('external').click() }
    acts.append(b)
  } catch {}
}

// 动作动词（操作类型 → 中文），只描述动作，不与行/决策状态标签混用
const verbs = {
  claim: '接手', return: '退回', ack: '确认停止', confirm: '负责人确认',
  daily: '每日汇总', urgent: '优先提醒', stop: '停止跟进',
}
// 统一状态字典：行状态 / 决策状态 → 中文标签 + 语气。KPI、卡片角标、目录、简报四处共用这一份。
const STATE_DICT = {
  open: {label: '待认领', tone: 'go'},
  claimed: {label: '已认领', tone: 'go'},
  returned: {label: '已退回', tone: 'mute'},
  'awaiting-update': {label: '待核版本', tone: 'warn'},
  'awaiting-stop': {label: '待确认停止', tone: 'warn'},
  'seller-stopped': {label: '等负责人', tone: 'warn'},
  'stop-confirmed': {label: '已确认停止', tone: 'stop'},
  review: {label: '可跟进', tone: 'go'},
  verify: {label: '待核查', tone: 'warn'},
  watch: {label: '先观察', tone: 'mute'},
  reject: {label: '暂不匹配', tone: 'bad'},
  closed: {label: '已撤回', tone: 'stop'},
  expired: {label: '已过期', tone: 'stop'},
}
const stateLabel = key => (STATE_DICT[key]?.label || key)
const stateTone = key => (STATE_DICT[key]?.tone || 'mute')
// 提醒分级：red 紧急 / orange 重要 / yellow 提示，对应底色与文案
const REMIND_LEVEL = {
  red: {label: '紧急', bg: '#fdecec', fg: '#b42318', border: '#f5b8b3'},
  orange: {label: '重要', bg: '#fff4e5', fg: '#b45309', border: '#f2d4a8'},
  yellow: {label: '提示', bg: '#fffbeb', fg: '#8a6d00', border: '#eadfae'},
}
function remindLevel(n) { return REMIND_LEVEL[n.level] || REMIND_LEVEL.yellow }
function notifyReminder(r) {
  if (!notifyEnabled || !('Notification' in window)) return
  if (Notification.permission !== 'granted') { notifyEnabled = false; return }
  const key = JSON.stringify([r.source, r.id, r.version])
  if (notifiedIds.has(key)) return
  notifiedIds.add(key)
  try {
    const title = '商机雷达 · 优先跟进（仅 24h 内到期弹窗）'
    const body = `${r.id} · ${r.kind === 'deadline' ? '报价截止' : '跟进到期'} ${(r.dueAt || '').slice(5, 16).replace('T', ' ')}\n仅页面开启时提醒，关闭期间不推送`
    const n = new Notification(title, {body})
    n.onclick = () => { focusId = sessionStorage.selected = JSON.stringify([r.source, r.id]); redraw?.() }
  } catch {}
}
// 今日必做短名单：todayTop=前 3 条，todayTopAll=完整候选数组（供「展开看全部」）
function todayTopItems() { return (briefData?.todayTop || latestState?.todayTop || []) }
function todayTopAllItems() { return (briefData?.todayTopAll || latestState?.todayTopAll || todayTopItems()) }
// 缺项统一来源：画像 missing 优先，退回决策 pendingItems，两处卡片共用同一套
function missingItems(d) { return Array.isArray(d?.profile?.missing) && d.profile.missing.length ? d.profile.missing : (d?.pendingItems || []) }
// 复制兜底：先试剪贴板 API，失败用隐藏 textarea + execCommand
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true } catch {}
  try {
    const ta=document.createElement('textarea')
    ta.value=text;ta.style.position='fixed';ta.style.opacity='0';ta.setAttribute('readonly','')
    document.body.append(ta);ta.select()
    const ok=document.execCommand('copy');ta.remove();return ok
  } catch { return false }
}
function buildTodayText(items) {
  return items.map((it,i)=>{
    const head=`${i+1}. ${it.title||it.id}${typeof it.score==='number'?'（'+it.score+' 分）':''}`
    const src=`来源：${it.source||'未知来源'}　原号：${it.id||'—'}`
    const dl=it.timeLabel||(it.actionTime?fmtBj(it.actionTime):'截止时间未注明')
    const next=it.nextStep||'查看原线索'
    return `${head}\n${src}\n截止：${dl}\n下一步：${next}`
  }).join('\n\n')
}
// 来源接入状态标签：live 已接通 / placeholder 占位未接入 / stale 已停更
const ACCESS_META={live:{label:'已接通',cls:'tagPill tagNow'},placeholder:{label:'占位未接入',cls:'tagPill tagSim'},stale:{label:'已停更',cls:'tagPill tagHist'}}
const accessMeta=a=>ACCESS_META[a]||ACCESS_META.placeholder
const tags = {
  quote: '求报价', proposal: '征集方案', recruitment: '招聘',
  advertisement: '推广', weak: '意向不明', change: '条件更新', closed: '已撤回',
}
const META = {
  review: {label: stateLabel('review'), tone: stateTone('review'), why: ''},
  verify: {label: stateLabel('verify'), tone: stateTone('verify'), why: '信息不足，补齐后再看。'},
  watch: {label: stateLabel('watch'), tone: stateTone('watch'), why: '暂未看出明确的付费采购需求。'},
  reject: {label: stateLabel('reject'), tone: stateTone('reject'), why: '地区、容量、价格或服务条件不符。'},
  closed: {label: stateLabel('closed'), tone: stateTone('closed'), why: '买方已撤回，本轮不再恢复。'},
}
const RUBRIC = [['采购意向', 30], ['需求清楚', 25], ['接单匹配', 20], ['时间宽裕', 15], ['预算清楚', 10]]
const KPI_ORDER = [
  ['review', 'go', '80 分以上，等人决定'],
  ['verify', 'warn', '信息补齐后再看'],
  ['watch', 'mute', '还看不出付费需求'],
  ['reject', 'bad', '条件暂时不合适'],
  ['closed', 'stop', '本轮不再恢复'],
]

let revision = -1, busy = false, lastAI = '', keyReady = false, cnFilter = ''

function renderTags(e) {
  const box = el('tags')
  if (!e) { box.replaceChildren(h('span', 'tag plain', '等待数据')); return }
  box.replaceChildren(
    h('span', 'tag mono', e.at.slice(11, 16)),
    h('span', 'tag mono', e.id),
    h('span', 'tag plain', '第' + e.version + '版'),
  )
}

function renderTimeline(events) {
  el('tl-count').textContent = events.length ? events.length + ' 条已到达' : ''
  const box = el('timeline')
  const oldTop=box.scrollTop, nearBottom=box.scrollHeight-oldTop<60
  if (!events.length) { box.replaceChildren(h('p', 'tl-empty', '点「下一条」查看第一条消息。')); return }
  box.replaceChildren(...events.map((e, i) => {
    const row = h('div', 'tl' + (i === events.length - 1 ? ' now' : ''))
    const head = h('div', 'tl-head')
    head.append(h('span', '', e.at.slice(11, 16)), h('b', '', e.id), h('span', '', '第' + e.version + '版'))
    row.append(h('i', 'dot'), head, h('div', 'tl-text', e.text))
    return row
  }))
  box.scrollTop = nearBottom ? box.scrollHeight : oldTop
}

function renderKpis(decisions) {
  const counts = {review: 0, verify: 0, watch: 0, reject: 0, closed: 0}
  for (const d of decisions) if (d.status in counts) counts[d.status]++
  el('kpis').replaceChildren(...KPI_ORDER.map(([key, tone, note]) => {
    const card = h('div', 'panel kpi ' + tone)
    const k = h('div', 'k')
    k.append(h('i'), document.createTextNode(stateLabel(key)))
    card.append(k, h('div', 'v', String(counts[key])), h('div', 'n', note))
    return card
  }))
}

function renderNotices(notices) {
  el('nt-count').textContent = notices.length ? notices.length + ' 条' : ''
  const box = el('notices')
  const noticeHint='提醒仅在页面开启时推送，关闭期间不补发；红级仅 24h 内到期才弹桌面通知，橙 / 黄级站内提示。'
  if (!notices.length) {
    box.replaceChildren(
      h('p', 'empty', '本批暂无提醒'),
      h('p', 'emptyNext', '认领线索并设置下次跟进后，跟进到期或报价截止会提醒到这里；也可以先去今日线索看看。'),
      nextEntry('去今日线索', '今日线索'),
      h('p', 'emptyNext', noticeHint)
    )
    return
  }
  const rows=notices.map(n => {
    const p = h('p')
    const isReminder = n.dueAt && ['followup','deadline'].includes(n.kind)
    if (isReminder) {
      const lv = remindLevel(n)
      p.style.background = lv.bg; p.style.border = '1px solid ' + lv.border; p.style.borderRadius = '10px'
      p.append(h('span', 'kd', lv.label))
      const btn=h('button','btn btn-sm',(n.owner?n.owner+' · ':'')+n.id+' · '+(n.kind==='deadline'?'报价截止 '+n.dueAt.slice(5,16).replace('T',' '):'跟进到期 '+n.dueAt.slice(5,10)))
      btn.onclick=()=>locateItem(n.source,n.id)
      p.append(btn)
      if (n.level === 'red') notifyReminder(n)
      return p
    }
    p.append(
      h('span', 't', (n.at || '').slice(11, 16)),
      h('span', 'kd ' + n.kind, verbs[n.kind] || n.kind),
      h('span', 'id', n.id || '本批无推荐'),
      h('span', 'x', n.id && n.version ? 'v' + n.version : ''),
    )
    return p
  })
  box.replaceChildren(...rows, h('p', 'emptyNext', noticeHint))
}

function renderRows(rows, pending, act) {
  el('rw-count').textContent = rows.length ? rows.length + ' 行' : ''
  const box = el('rows')
  if (!rows.length) {
    box.replaceChildren(
      h('p', 'empty', '本批暂无表格记录'),
      h('p', 'emptyNext', '认领线索后，可在这里登记跟进结果、下次跟进日期和备注；先去今日线索挑一条可跟进的。'),
      nextEntry('去今日线索', '今日线索')
    )
    return
  }
  const nodes = rows.map(r => {
    const p = h('p')
    p.append(
      h('span', 'id', r.rowId),
      h('span', 'id', r.id),
      h('span', 'state ' + r.state, labelFor(r)),
      h('span', 'x', r.owner || '未接手'),
    )
    if (r.note) p.append(h('span', 'nt', r.note))
    return p
  })
  for (const r of pending) {
    const btn = h('button', 'btn btn-sm btn-primary', '负责人确认 ' + r.id + ' 第' + r.version + '版')
    btn.type = 'button'
    btn.onclick = () => confirm('确认 '+r.id+' 已停止跟进？')&&act({...r, note: '', action: 'confirm'})
    nodes.unshift(btn)
  }
  box.replaceChildren(...nodes)
}

const AUDIT_TONE = {claim: 'daily', return: 'bad', ack: 'stop', confirm: 'urgent'}

function renderAudit(audit) {
  el('au-count').textContent = audit.length ? audit.length + ' 条' : ''
  const box = el('audit')
  if (!audit.length) {
    box.replaceChildren(
      h('p', 'empty', '本批暂无操作记录'),
      h('p', 'emptyNext', '认领、退回、结案、更正等操作都会按时间记在这里；当前还没有发生过这类动作。'),
      nextEntry('去今日线索', '今日线索')
    )
    return
  }
  box.replaceChildren(...audit.slice().reverse().map(a => {
    const p = h('p')
    p.append(
      h('span', 'kd ' + (AUDIT_TONE[a.action] || 'mute'), actionText(a)),
      h('span', 'id', a.id || ''),
      h('span', 'x', a.version ? 'v' + a.version+'　'+shortTime(a.at) : ''),
    )
    return p
  }))
}

// C05 renders the authoritative card; the host only adds a header, a score ring and
// the per-criterion breakdown. Nothing here creates, hides or reorders an action.
function fmtBj(iso) {
  if (!iso) return '未知'
  let s = String(iso)
  if(/(?:Z|[+-]\d\d:\d\d)$/i.test(s)&&Number.isFinite(Date.parse(s)))s=new Date(Date.parse(s)+8*3600e3).toISOString()
  const m = s.match(/^\d{4}-(\d{2})-(\d{2})[T\s](\d{2}:\d{2})/)
  if (m) return `${m[1]}/${m[2]} ${m[3]}`
  const d = s.match(/^\d{4}-(\d{2})-(\d{2})$/)
  if (d) return `${d[1]}/${d[2]}`
  return s
}
function shortDl(d) {
  const at = d.closes || d.quoteDeadline || d.profile?.deadlineAt
  const kind = d.deadlineType || d.deadlineKind || d.profile?.deadlineKind || '办理截止'
  return kind + (at ? ' ' + fmtBj(at) : ' 未注明')
}
// 截止时点：优先取决策字段，退回画像快照
function deadlineAt(d) { return d?.closes || d?.quoteDeadline || d?.profile?.deadlineAt || null }
// 过期判定：后端显式 expired 为准；否则截止时点已过（含时点刚好等于当前时刻）视为过期。
function isExpired(d) {
  if (!d) return false
  if (d.expired === true) return true
  const at = deadlineAt(d)
  if (!at || !Number.isFinite(Date.parse(at))) return false
  return !(Date.parse(at) > Date.now())
}
function portraitSection(d, compact) {
  const p = d.profile || {}
  const box = h('div', 'portraitBox')
  box.append(h('h4', '', compact ? '买家画像与关键字段' : '完整买家画像'))
  const yesNo = d.simulated ? '合成模拟' : '非模拟'
  const items = compact ? [
    ['谁（采购方）', p.who || '未知'],
    ['货品', p.goods || '未知'],
    ['服务地点/范围', p.servicePlace || p.route || '未明确'],
    ['数量 / 日单量', p.dailyVolume || p.volumeNote || '未知'],
    ['预算口径', p.budget || p.priceUnit || p.budgetRaw || '未知'],
    ['时限与类型', shortDl(d) + (d.timeConflict ? '（时点冲突）' : '')],
  ] : [
    ['谁（采购方）', p.who || '未知'], ['货品 / 品类', p.goods || '未知'],
    ['始发地', p.origin || '未知'], ['目的地', p.dest || '未知'],
    ['服务地（判定基准）', p.servicePlace || '未知'], ['数量 / 日单量', p.dailyVolume || p.volumeNote || '未知'],
    ['服务内容', p.service || '未知'], ['计价单位', p.priceUnit || '未知'],
    ['预算口径', p.budget || p.budgetRaw || '未知'], ['截止时间', shortDl(d)],
    ['意图分级', d.statusLabel || p.intentLabel || '未知'], ['模拟属性', yesNo],
    ['来源类型', d.sourceLabel || d.source || '未知'], ['标题', d.title || '未知'],
  ]
  const grid = h('div', 'portraitGrid')
  for (const [k, val] of items) {
    const c = h('div', 'pCell')
    c.append(h('span', '', k), document.createTextNode(val))
    grid.append(c)
  }
  box.append(grid)
  const miss = missingItems(d)
  const mw = h('div', 'missWrap', miss.length ? '缺项：' : '缺项检查：')
  if (miss.length) for (const m of miss.slice(0, 8)) mw.append(h('span', 'missChip', m))
  else mw.append(h('span', 'tagPill tagNow', '关键字段已齐'))
  box.append(mw)
  if (!compact) {
    box.append(h('div', 'metaTimeLine', [
      p.budgetRaw ? `原始预算/报价字样：${p.budgetRaw}` : '',
      `意向标签：${p.intentLabel || '—'}`,
      d.timeConflict ? '时点冲突：是（已按较早时点提示）' : '',
    ].filter(Boolean).join(' · ')))
    const evs = (p.evidence?.length ? p.evidence : (d.quotes || [])).slice(0, 4)
    if (evs.length) {
      const ul = h('ul', 'evidenceList')
      for (const q of evs) ul.append(h('li', '', typeof q === 'string' ? q : (q.text || q.quote || '')))
      box.append(ul)
    }
  }
  const meta = h('div', 'metaTimeLine', [
    `模拟属性：${yesNo}`,
    p.publishedAt ? `已发布 ${fmtBj(p.publishedAt)}` : '已发布时间未知',
    `本机读取 ${fmtBj(p.fetchedAt || d.stamp)}`,
  ].join(' · '))
  if (d.url) {
    meta.append(document.createElement('br'))
    const a = h('a', 'briefLink', '查看原始公告原文 ↗')
    a.href = d.url; a.target = '_blank'; a.rel = 'noopener noreferrer'
    meta.append(a)
  }
  box.append(meta)
  return box
}
function rubBlock(d) {
  const wrap = h('div', 'panelRub')
  const isFormal = d.status === 'review' && typeof d.score === 'number'
  const rows = isFormal
    ? (d.breakdown?.length === 5 ? d.breakdown : RUBRIC.map(([label, cap], i) => ({label, cap, points: d.parts[i], note: ''})))
    : (d.breakdown?.length === 5 ? d.breakdown : null)
  const head = h('div', 'panelRubHead', h('span', '', isFormal ? '五项评分分项' : '五项参考分项'))
  head.append(h('span', 'noteSmall', isFormal ? `合计 ${d.score} 分` : '未满足全部硬性门槛，不计正式匹配分'))
  wrap.append(head)
  if (!rows) { wrap.append(h('div', 'noteSmall', '未满足可报价硬性门槛，不计正式匹配分（分项仅供参考）。')); return wrap }
  for (const r of rows) {
    const row = h('div', 'pBarRow')
    row.title = r.note ? `${r.label}：${r.note}` : r.label
    const track = h('div', 'pBarTrack'), fill = h('i')
    fill.style.width = Math.min(100, (Number(r.points) || 0) / r.cap * 100) + '%'
    track.append(fill)
    row.append(h('span', '', r.label), track, h('span', '', `${r.points ?? 0}/${r.cap}`))
    wrap.append(row)
  }
  return wrap
}

function decorate(decisions) {
  const byKey = new Map(decisions.map(d => [JSON.stringify([d.source, d.id]), d]))
  for (const card of el('sales').querySelectorAll('article.card')) {
    const holder = card.querySelector('[data-sales-item-focus]')
    const dec = holder && byKey.get(holder.getAttribute('data-sales-item-focus'))
    const body = card.querySelector(':scope > .card-body')
    const sig = dec ? JSON.stringify([dec.status, dec.score, dec.version, dec.frozen, dec.referenceScore, dec.timeConflict]) : ''
    if (!dec || !body) continue
    if (card.dataset.decSig === sig) continue
    if (card.dataset.decSig) {
      const oldHead = body.querySelector(':scope > .dc-head')
      if (oldHead) {
        for (const n of [...oldHead.querySelectorAll('h4.h3, p.text-secondary.mb-2')]) body.prepend(n)
        oldHead.remove()
      }
      for (const n of body.querySelectorAll(':scope > .rub, :scope > .noscore, :scope > .portraitBox')) n.remove()
    }
    card.dataset.decSig = sig
    card.dataset.decEnhanced = '1'
    const meta = META[dec.status] || META.verify
    card.setAttribute('data-status', dec.status)

    const head = h('div', 'dc-head')
    const idBox = h('div', 'dc-id')
    const idNode = body.querySelector(':scope > h4.h3')
    const srcNode = body.querySelector(':scope > p.text-secondary.mb-2')
    if (idNode) idBox.append(idNode)
    if (srcNode) idBox.append(srcNode)
    head.append(idBox, h('span', 'badge ' + meta.tone, meta.label))

    const scored = typeof dec.score === 'number' && Number.isFinite(dec.score) &&
      Array.isArray(dec.parts) && dec.parts.length === RUBRIC.length
    const scoreNode = body.querySelector(':scope > p.fw-bold')
    if (scoreNode) scoreNode.style.display = 'none'
    if (scored) {
      const ring = h('div', 'ring ' + meta.tone)
      ring.style.setProperty('--p', String(Math.max(0, Math.min(100, dec.score))))
      ring.append(h('b', '', String(dec.score)), h('small', '', '分'))
      head.append(ring)
    }
    body.prepend(head)

    if (scored || dec.breakdown?.length === 5) {
      const rub = h('div', 'rub')
      const src = dec.breakdown?.length === 5 ? dec.breakdown : RUBRIC.map(([label, cap], i) => ({label, cap, points: dec.parts[i]}))
      src.forEach((it, i) => {
        const row = h('div', 'rub-row' + (it.points ? '' : ' zero'))
        if (it.note) row.title = it.note
        const bar = h('span', 'rub-bar'), fill = h('i')
        fill.style.width = (it.points / capSafe(it.cap, RUBRIC[i][1]) * 100) + '%'
        bar.append(fill)
        const val = h('span', 'rv')
        val.append(document.createTextNode((it.points ?? 0) + ' '), h('s', '', '/' + capSafe(it.cap, RUBRIC[i][1])))
        row.append(h('span', 'rl', it.label || RUBRIC[i][0]), bar, val)
        rub.append(row)
      })
      head.after(rub)
      if (!scored) rub.after(h('p', 'noscore', '以上为参考分项：硬条件未全部满足，不计正式匹配总分。'))
    } else if (meta.why) {
      head.after(h('p', 'noscore', meta.why))
    }
    body.append(portraitSection(dec, false))
  }
}
function capSafe(v, fallback) { return Number.isFinite(v) && v > 0 ? v : fallback }

function displayAI(v) {
  const last = v.ai.at(-1), hit = last?.result, e = v.events.at(-1)
  const msg = last?.status === 'pending' || last?.status === 'requested'
    ? '等待 AI 复核 · 可重置样本改用本机规则'
    : last?.status === 'private' ? '本机规则判断 · 内容未发送' : last ? 'AI 复核不可用 · 继续用本机规则' : '等待消息'
  el('model').textContent = (hit ? 'AI 复核 · ' + tags[hit.intent] + ' · 已对照原文' : msg)
  el('quotes').textContent = hit
    ? hit.quotes.map(t => '“' + t + '”').join('　') + '　分析时间 ' + new Date(hit.stamp).toLocaleString('zh-CN')
    : ''
  el('ai').hidden = !(keyReady && v.online && e && last.status === 'private' && e.text.length <= 400)
  el('ai').onclick = () => {
    if (confirm('只发送本条消息（已去掉敏感信息）给 DeepSeek，按用量计费。确认发送？')) {
      sync('analyze', {approve: true, message: e.text})
    }
  }
  const chip = el('online')
  chip.classList.toggle('off', !v.online)
  chip.lastChild.textContent = v.online ? 'AI 复核已连接' : '本机规则判断'
}

async function sync(cmd, extra = {}) {
  const atStart=revision
  if(busy && cmd){
    for(let i=0;i<60 && busy;i++)await new Promise(done=>setTimeout(done,25))
    if(revision!==atStart){el('error').textContent='数据发生了变化，请核对后再操作';return false}
    if(busy){el('error').textContent='正在同步，请稍后重试';return false}
  }
  if (busy) return false
  busy = true
  try {
    const res = await fetch(cmd ? 'change' : 'state', cmd
      ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({cmd, ...extra, revision})}
      : {})
    const v = await res.json()
    if (!res.ok) throw Error(v.error)
    v.warnings ??= []
    const signature = JSON.stringify([v.ai, v.online, v.warnings,v.reminders,describeDay()])
    if (revision === v.revision && signature === lastAI) return true
    displayAI(v)
    lastAI = signature

    el('incomplete').hidden = !v.warnings.length
    el('incomplete').textContent = v.warnings.length
      ? '暂停接手 · ' + v.warnings.join('；') + '。修好文件后再投，停止操作仍可用。'
      : ''
    el('error').textContent = '';el('errorCopy').textContent=''
    el('progress').textContent = (v.label === 'A' ? '甲组' : v.label === 'B' ? '乙组' : '导入组') + ' · ' + v.pos + '/' + v.count + ' 条'
    el('bar').style.width = (v.count ? v.pos / v.count * 100 : 0) + '%'
    for (const id of ['A', 'B']) el(id).classList.toggle('on', v.label === id)
    for (const id of ['finish', 'next']) el(id).disabled = v.pos === v.count

    const e = v.events.at(-1)
    el('text').textContent = e ? e.text : ''
    renderTags(e)
    renderTimeline(v.events)
    renderNotices([...(v.reminders||[]),...v.digest.notices])
    renderRows(v.rows, v.pending, op => sync('act', {op}))
    renderAudit(v.audit)

    const {view: safe} = prepareSalesView(v)
    renderKpis(safe.decisions)
    mount(el('sales'), v, op => sync('act', {op}))
    decorate(safe.decisions)

    if(cmd==='load'||cmd==='reset'){
      drafts.clear();sessionStorage.tab='';sessionStorage.selected='';sessionStorage.find='';finder.value=''
      tab='今日线索';focusId=''
    }
    latestState=v
    lastDecisions=safe.decisions
    board(v,safe.decisions)
    renderSourceStatus()
    if(drawer.open)updatePanel()
    refreshView().catch(()=>{})
    revision = v.revision
    return true
  } catch (err) {
    el('error').textContent = err.message
    el('errorCopy').textContent=err.message
    return false
  } finally {
    busy = false
  }
}

for (const label of ['A', 'B']) el(label).onclick = () => confirm('切换样本将重置本轮操作，继续？') && sync('reset', {label})
for (const cmd of ['next', 'finish']) el(cmd).onclick = () => sync(cmd)
el('csv').onchange = async e => {
  const f = e.target.files[0]
  if (!f) return
  if (f.size > 1048576) el('error').textContent = '文件大于1 MiB'
  else if(confirm('替换当前批次并清空演示操作？'))await sync('load', {text: await f.text()})
  e.target.value = ''
}
el('day').onclick=async()=>{
 if(confirm('重新载入晨间样本并清空本轮演示操作？')&&await sync('load',{text:"场景,到达时间_北京时间,原号,版本,短消息\r\n全合成回放,2026-12-24 08:40,M01,1,春晓网店卖日用品，求江门常温仓代发，每天300单，打包当天揽收，请按件报全包价，每件上限3元，明天16点收报价。\r\n全合成回放,2026-12-24 08:42,M02,1,阿珍百货网店卖日用品，求江门常温仓代发，每天180单，打包当天揽收，请按件报全包价，每件上限3元，明天16点收报价。\r\n全合成回放,2026-12-24 08:44,M03,1,我家网店卖日用品，求佛山常温仓代发，每天300单，打包当天揽收，请按件报全包价，每件上限3元，明天16点收报价。\r\n全合成回放,2026-12-24 08:46,M04,1,我家网店卖日用品，求江门常温仓代发，每天300单，打包当天揽收，请按件报全包价，每件上限2.1元，明天16点收报价。\r\n全合成回放,2026-12-24 08:48,M05,1,青禾网店卖日用品，求江门常温仓代发，每天420单，打包当天揽收，请按件报全包价，每件上限2.6元，明天16点收报价。\r\n全合成回放,2026-12-24 08:50,M06,1,我家网店卖日用品，求江门常温仓代发，每天300单，打包当天揽收，请按件报全包价，每件上限3元。\r\n全合成回放,2026-12-24 08:52,M07,1,我家网店卖日用品，求江门常温仓代发，打包当天揽收，请按件报全包价，每件上限3元，明天16点收报价。\r\n"})){
 await sync('finish')
 }}

let redraw,previous=0
const finder=el('finder')
finder.value=sessionStorage.find||''
finder.oninput=()=>{sessionStorage.find=finder.value;redraw?.()}
let latestState,opened='',recordType=sessionStorage.recordType||'rows',detailKey=''
let lastDecisions=[]
let topExpanded=false
// 桌面通知：仅在用户主动开启后启用；授权被拒/不支持时静默降级为站内角标，不反复弹授权
let notifyEnabled=sessionStorage.notifyEnabled==='1'
const notifiedIds=new Set()
import {closed,reminder,describeDay,suggestedDay,deadline} from './progress.mjs'
const drafts=new Map()
const shortTime=at=>at?new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):''
const actionText=a=>a.action==='handoff'?'交接 · '+a.fromOwner+' → '+a.toOwner:a.action==='outcome'?a.result+(a.due?' · '+a.due+' 再跟进':''):a.action==='note'?'备注 · '+a.text:verbs[a.action]||a.action
const dueLabel=r=>!r?.due?'':r.due<describeDay()?'已逾期':r.due===describeDay()?'今天跟进':r.due.slice(5).replace('-','/')+' 跟进'
const labelFor=r=>r.state==='claimed'&&r.result?[r.result,dueLabel(r)].filter(Boolean).join(' · '):stateLabel(r.state)
function historyFor(v,d,r,canEdit,submit){
 const root=el('historyHere')
 const draftKey=JSON.stringify([d.source,d.id,d.version])
 const focused=root.contains(document.activeElement)&&document.activeElement.tagName==='TEXTAREA'
 const caret=focused?document.activeElement.selectionStart:0
 const wasOpen=root.querySelector('details')?.open
 root.replaceChildren()
 const entries=v.audit.filter(a=>a.id===d.id&&a.source===d.source).reverse()
 if(canEdit){
  const form=h('form','noteForm'),input=h('textarea',''),save=h('button','btn','保存备注')
  input.placeholder='记录客户回复或下次要确认的事'
  input.setAttribute('aria-label','跟进备注')
  input.maxLength=600;input.rows=2;input.value=drafts.get(draftKey)||sessionStorage.getItem('draft:'+draftKey)||''
  input.oninput=()=>{drafts.set(draftKey,input.value);sessionStorage.setItem('draft:'+draftKey,input.value);save.disabled=!input.value.trim()}
  save.disabled=!input.value.trim()
  form.onsubmit=async ev=>{
   ev.preventDefault()
   if(!input.value.trim())return
   save.disabled=true
   const text=input.value
   if(await submit('note',{note:text})){
    if(drafts.get(draftKey)===text){drafts.delete(draftKey);sessionStorage.removeItem('draft:'+draftKey);if(el('historyHere').dataset.for===draftKey){const next=root.querySelector('textarea');if(next){next.value='';next.oninput()}}}
   }else save.disabled=false
  }
  form.append(input,save);root.append(form)
  if(focused){input.focus({preventScroll:true});input.setSelectionRange(caret,caret)}
 }
 root.dataset.for=draftKey
 if(entries.length){
  const log=h('details','leadLog')
  log.open=!!wasOpen
  log.append(h('summary','','跟进记录 · '+entries.length+' 条'))
  for(const a of entries)log.append(h('p','',shortTime(a.at)+'　v'+a.version+'　'+actionText(a)))
  root.append(log)
 }
}
const drawer=el('drawer')
const pane=el('pane')
const section=id=>el(id).closest('section')
const views={timeline:el('history'),rows:el('ledger'),tools:el('play'),detail:el('detail')}
const titles={timeline:'消息记录',rows:'跟进表格',tools:'补录导入',detail:'评分与备注'}
const panelGroup={timeline:'记录工具',rows:'记录工具',tools:'记录工具',detail:'线索工作台'}
const recordViews={rows:section('rows'),audit:section('audit'),notices:section('notices')}
el('standardHere').append(document.querySelector('.rubric-list').closest('section'))
el('cardHere').append(el('sales'))
el('meter').append(document.querySelector('.progress-wrap'))
el('playActions').append(el('next'),el('finish'))
el('latest').append(document.querySelector('.hero'))
el('samples').append(el('day'),el('A'),el('B'))
el('importFile').append(el('csv').parentElement)
el('stats').append(el('kpis'))
drawer.before(el('incomplete'))
function paintRecords(){
 const place=el('recordsHere')
 if(place.firstElementChild)el('library').append(place.firstElementChild)
 place.append(recordViews[recordType])
 el('exportRows').hidden=recordType!=='rows'||!latestState?.rows?.length
 for(const b of el('ledgerTabs').children)b.setAttribute('aria-pressed',String(b.dataset.view===recordType))
}
for(const b of el('ledgerTabs').children)b.onclick=()=>{recordType=b.dataset.view;sessionStorage.recordType=recordType;paintRecords()}
function paintHistory(){
 const root=el('logRows'),term=el('findHistory').value.trim().toLowerCase()
 root.replaceChildren()
 for(const e of [...latestState.events].reverse()){
  if(!(e.id+' '+e.text).toLowerCase().includes(term))continue
  const item=h('details'),summary=h('summary')
  summary.append(h('small','',e.at.slice(11,16)+'　'+e.id+'　·　第 '+e.version+' 版'),h('span','',e.text))
  item.append(summary)
  const ai=observations?.ai?.items.find(x=>x.source===e.source&&x.id===e.id&&x.version===e.version&&x.text===e.text)
  reviewBox(item,e,receipt(e)||ai?.cloud)
  if(ai)item.append(h('small','', '本机判断　'+ai.match))
  root.append(item)
 }
 if(!root.childElementCount){
  root.append(h('p','empty','暂无匹配消息'))
  root.append(h('p','emptyNext',term?('没有找到包含「'+term+'」的原号或消息；换个关键词试试，新到达的消息也会出现在这里。'):'还没有到达的消息；点「下一条」或从公开采购同步新线索后再来查看。'))
  root.append(nextEntry('去今日线索','今日线索'))
 }
}
el('findHistory').oninput=paintHistory
function updatePanel(){
 if(opened==='timeline')paintHistory()
 if(opened==='rows')paintRecords()
 if(opened==='detail'){
  for(const line of el('sales').querySelectorAll('.alert-secondary'))line.hidden=line.textContent.startsWith('今天的记录已核齐。待人工')
  for(const c of el('sales').querySelectorAll('.col-12'))c.hidden=c.querySelector('[data-sales-item-focus]')?.getAttribute('data-sales-item-focus')!==detailKey
  el('drawerTitle').textContent='线索工作台 · '+JSON.parse(detailKey)[1]+'　评分与备注'
  if(!el('sales').querySelector('.col-12:not([hidden])')||!activeReview||JSON.stringify([activeReview.e.source,activeReview.e.id])!==detailKey)drawer.close()
 }
}
function highlight(name){
 for(const b of document.querySelectorAll('#side button')){
  const key=b.dataset.go||(b.id==='external'?'source':b.id==='openBriefs'?'brief':b.id==='openKey'?'key':b.id==='team'?'team':'')
  const navMatch=Boolean(b.closest('#sideNav'))&&name==='detail'&&b.querySelector('.sideName')?.textContent===tab
  b.classList.toggle('active',Boolean(name)&&(key===name||navMatch))
 }
}
function openPanel(name){
 if(!latestState)return
 if(el('sourcePanel').open)el('sourcePanel').close()
 if(el('briefPanel').open)el('briefPanel').close()
 if(el('keyPanel').open)el('keyPanel').close()
 opened=name
 el('drawerTitle').textContent=panelGroup[name]+' · '+titles[name]
 highlight(name)
 if(pane.firstElementChild)el('library').append(pane.firstElementChild)
 pane.append(views[name])
 updatePanel()
 drawer.showModal()
 pane.scrollTop=0
}
drawer.addEventListener('close',()=>{
 if(opened==='detail')deskFocus()
})
function deskFocus(){
 const btn=el('desk').querySelector('.moreLink')||el('desk').querySelector('.pick')||finder
 btn.focus({preventScroll:true})
}
el('closePanel').onclick=()=>drawer.close()
for(const dlg of [drawer,el('sourcePanel'),el('briefPanel'),el('keyPanel')]){
 let outside=false
 const missed=e=>e.target===dlg&&(e.clientX<dlg.getBoundingClientRect().left||e.clientX>dlg.getBoundingClientRect().right||e.clientY<dlg.getBoundingClientRect().top||e.clientY>dlg.getBoundingClientRect().bottom)
 dlg.onpointerdown=e=>outside=missed(e)
 dlg.onclick=e=>{if(outside&&missed(e))dlg.close();outside=false}
 const back=h('button','backDesk','返回工作台')
 back.onclick=()=>dlg.close()
 dlg.append(back)
 dlg.addEventListener('close',()=>highlight(null))
}
for(const b of document.querySelectorAll('[data-go]'))b.onclick=()=>openPanel(b.dataset.go)
document.addEventListener('keydown',e=>{
 if(drawer.open||el('sourcePanel').open||el('briefPanel').open)return
 if(e.key==='/'&&!e.target.matches('input,textarea,select,[contenteditable]')){e.preventDefault();finder.focus()}
})

let tab=sessionStorage.tab||"今日线索",focusId=sessionStorage.selected
if(location.hash.length>1){
 const target=location.hash.slice(1).replace(/[^a-zA-Z0-9-]/g,'')
 tab=sessionStorage.tab='今日线索';finder.value=sessionStorage.find=target;history.replaceState(null,'',location.pathname)
}
sync()
setInterval(() => { if(!document.hidden) sync() }, 3000)

function board(v,ds){
 const desk=el('desk'), groups=['今日线索','我的跟进','待核查','其他记录']
 // 一次性把事件、表格行、卡片按 [source,id] 建索引，条目内 O(1) 取数，避免每条决策重复全树扫描（O(n²)→O(n)）
 const eventVerMap=new Map(), eventAnyMap=new Map(), rowMap=new Map(), cardMap=new Map()
 for(const e of v.events){
  const kAny=JSON.stringify([e.source,e.id])
  eventAnyMap.set(kAny,e)
  eventVerMap.set(JSON.stringify([e.source,e.id,e.version]),e)
 }
 for(const r of v.rows)rowMap.set(JSON.stringify([r.source,r.id]),r)
 for(const c of el('sales').querySelectorAll('article.card')){
  const k=c.querySelector('[data-sales-item-focus]')?.getAttribute('data-sales-item-focus')
  if(k)cardMap.set(k,c)
 }
 const items=ds.map(d=>{
  const key=JSON.stringify([d.source,d.id])
  const e=eventVerMap.get(JSON.stringify([d.source,d.id,d.version]))??eventAnyMap.get(key)
  const r=rowMap.get(key)
  const card=cardMap.get(key)
  const btns=[...card?.querySelectorAll('button')||[]]
  const claimed=r?.state==='claimed'
  const exp=isExpired(d)
  const group=exp||['returned','seller-stopped','stop-confirmed'].includes(r?.state)||d.status==='closed'||r?.state==='awaiting-stop'||(claimed&&closed(r?.result))?3
    :claimed&&d.status!=='review'?1
    :d.status==='review'&&!d.frozen?0
    :d.status==='verify'||d.frozen||r?.state==='awaiting-update'?2:3
  return {d,e,r,btns,group,card,claimed,exp}
 }).sort((a,b)=>(b.d.score||b.d.referenceScore||0)-(a.d.score||a.d.referenceScore||0))
 const buckets=groups.map((_,i)=>items.filter(x=>x.group===i))
 // 刚认领的“今日线索”仍保留在当前列表中并显示“已认领”，避免焦点跳到无关下一条；同时出现在「我的跟进」。过期项不进我的跟进。
 buckets[1]=[...new Map([...items.filter(x=>x.group===1&&!x.exp&&!x.d.frozen),...buckets[0].filter(x=>x.claimed&&!closed(x.r?.result))].map(x=>[JSON.stringify([x.d.source,x.d.id]),x])).values()]
 buckets[2]=[...new Map([...buckets[2],...items.filter(x=>x.group===1&&x.claimed&&x.r?.claimMode==='verify'&&x.d.status==='verify')].map(x=>[JSON.stringify([x.d.source,x.d.id]),x])).values()]
 buckets[1].sort((a,b)=>(a.r?.due||'9999').localeCompare(b.r?.due||'9999'))
 // 待核查队列按风险加权置顶：时点冲突 > 缺截止时点 > 缺关键项；单纯意向不足权重最低
 const riskMiss=d=>missingItems(d).length
 const riskWeight=x=>{
  const d=x.d
  let w=0
  if(d.timeConflict)w+=100
  if(!(d.closes||d.quoteDeadline||d.profile?.deadlineAt))w+=60
  w+=Math.min(riskMiss(d),6)*10
  return w
 }
 buckets[2].sort((a,b)=>riskWeight(b)-riskWeight(a)||(b.d.referenceScore||0)-(a.d.referenceScore||0))
 const count=items.filter(x=>x.group===0&&!x.claimed).length
 const dueCount=buckets[1].filter(x=>x.r?.due&&x.r.due<=describeDay()).length
 // 可跟进 / 待核计数：review 且未冻结且未认领为可跟进；verify 为待核（纯前端统计，不改后端判断）；过期项不计入
 const followCount=items.filter(x=>x.d.status==='review'&&!x.d.frozen&&!x.exp&&x.r?.state!=='claimed').length
 const pendingCount=ds.filter(d=>d.status==='verify'&&!isExpired(d)).length
 redraw=()=>board(v,ds)
 const query=finder.value.trim().toLowerCase()
 const oldQueue=desk.querySelector('.queue')
 const oldScroll=oldQueue?.dataset.tab===tab?[oldQueue.scrollLeft,oldQueue.scrollTop]:[0,0]
 // 搜索时跨全部四个分组匹配；无关键词时只看当前分组
 const inScope=query?items:(buckets[groups.indexOf(tab)]||[])
 const list=inScope.filter(x=>([x.d.id,x.d.title,x.e?.text,x.r?.owner,x.r?.note,x.r?.result,x.r?.source].join(' ')).toLowerCase().includes(query))
 const ref=d=>JSON.stringify([d.source,String(d.id)])
 const selected=list.find(i=>ref(i.d)===focusId)||list.find(i=>i.d.id===focusId)||list[0]
 if(selected&&!query)focusId=sessionStorage.selected=ref(selected.d)
 const box=(parent,tag,cls,str)=>{let n=h(tag,cls,str);parent.append(n);return n}
 function show(t,id){if(t!==tab){finder.value=sessionStorage.find=""};sessionStorage.tab=tab=t;sessionStorage.selected=focusId=id||'';board(v,ds)}
 activeReview=null
 desk.replaceChildren()
 const mast=box(desk,'div','mast')
 const intro=box(mast,'div','')
 box(intro,'div','dateLine',v.events.at(-1)?.at.slice(0,10)||'等待演示数据')
 box(intro,'h2','',query?'找到 '+list.length+' 条线索':tab+'　'+list.length)
 box(intro,'div','sub',v.warnings.length?'收件异常，暂时不能认领':tab===groups[0]?count+' 条待认领　·　'+buckets[1].length+' 条跟进中':tab===groups[1]?(dueCount?dueCount+' 条待跟进（含逾期）':'按下次跟进日期排序'):tab===groups[2]?'信息不全、时点冲突或条件有变化':'已结案、已退回、已停止或未匹配')
 const strip=box(intro,'div','countStrip')
 strip.append(h('span','countChip go','可跟进 '+followCount+' 条'),h('span','countSep','/'),h('span','countChip warn','待核 '+pendingCount+' 条'))
 box(intro,'p','countNote','候选需人工确认后再报价，本工具不代发报价')
 const ms=box(mast,'div','mastSide')
 const mb=box(ms,'button','toolBtn mastBriefBtn','每日简报')
 mb.id='mastBriefBtn';mb.type='button';mb.onclick=()=>openBriefs()
 const notifyBtn=box(ms,'button','toolBtn',notifyEnabled?'桌面通知已开启':'开启桌面通知')
 notifyBtn.type='button'
 notifyBtn.onclick=async()=>{
  if(notifyEnabled){notifyEnabled=false;sessionStorage.notifyEnabled='0';notifyBtn.textContent='开启桌面通知';return}
  if(!('Notification' in window)){el('error').textContent='当前浏览器不支持桌面通知，已用站内角标提示';return}
  try{
   const perm=await Notification.requestPermission()
   if(perm==='granted'){notifyEnabled=true;sessionStorage.notifyEnabled='1';notifyBtn.textContent='桌面通知已开启'}
   else{notifyEnabled=false;sessionStorage.notifyEnabled='0';el('error').textContent='通知授权未开启，已降级为站内角标提示'}
  }catch{notifyBtn.textContent='开启桌面通知'}
 }
 const copyBtn=box(ms,'button','toolBtn','复制今日清单')
 copyBtn.type='button'
 copyBtn.onclick=async()=>{
  const text=buildTodayText(todayTopItems())||'今日暂无必做清单'
  const ok=await copyText(text)
  copyBtn.textContent=ok?'已复制清单':'复制失败，请手动记录'
  setTimeout(()=>copyBtn.textContent='复制今日清单',1800)
 }
 paintBriefBadge(briefData.unread||0)
 const stop=items.find(x=>!v.pending.some(a=>a.id===x.d.id&&a.source===x.d.source)&&x.r?.state!=='stop-confirmed'&&x.btns.some(b=>b.textContent==='确认停止')||dClosedPending(x,v))
 if(stop&&selected!==stop)box(ms,'button','toolBtn',stop.d.id+' · 等待停止确认').onclick=()=>{
  finder.value=sessionStorage.find='';show(groups[stop.group],ref(stop.d));
 }
 else if(v.pending?.length&&!v.pending.some(a=>a.id===selected?.d.id&&a.source===selected?.d.source))box(ms,'button','toolBtn','前往负责人确认').onclick=()=>{recordType='rows';sessionStorage.recordType='rows';openPanel('rows')}
 const nav=el('sideNav');nav.replaceChildren()
 const groupDesc={0:'今天新到、待认领',1:'我认领的、按时间追',2:'信息不全、要补条件',3:'已结案、退回、停办'}
 groups.forEach((g,i)=>{
 const b=box(nav,'button',tab===g?'chosen':'')
 const it=box(b,'span','sideItem')
 box(it,'span','sideName',g)
 box(it,'span','sideDesc',groupDesc[i])
 box(b,'span','sideCount',String(buckets[i].length));b.onclick=()=>{show(g);}
 })
 // 今日必做短名单：只在「今日线索」桶、无搜索词时展示；默认前 3 条，展开看完整候选，避免长尾被雪藏
 if(tab===groups[0]&&!query){
  const top3=todayTopItems()
  const all=todayTopAllItems()
  const card=h('div','topList')
  const head=h('div','topListHead')
  head.append(h('b','','今日必做短名单'),h('span','topListHint','按排序依据优先展示，红旗项需先处理'))
  card.append(head)
  if(!all.length&&list.length){
   card.append(h('p','emptyNext','今日暂无必做清单：认领线索并设置下次跟进后，临近截止会优先排在这里。'))
  }else{
   const topBody=h('div','topListBody')
   const shown=topExpanded?all:top3.slice(0,3)
   shown.forEach((it,i)=>{
    const row=h('div','topItem'+(it.flag==='red'?' topRed':''))
    const rank=h('span','topRank',String(i+1))
    const main=h('div','topMain')
    main.append(h('div','topTitle',it.title||it.id))
    const meta=[typeof it.score==='number'?it.score+' 分':'',it.timeLabel||(it.actionTime?fmtBj(it.actionTime):'')].filter(Boolean).join(' · ')
    if(meta)main.append(h('div','topMeta',meta))
    const why=(it.reasons||[]).slice(0,2).join(' · ')
    if(why)main.append(h('div','topReasons',why))
    if(it.nextStep)main.append(h('div','topReasons','下一步：'+it.nextStep))
    if(it.flag==='red')main.append(h('span','topFlag','红旗'))
    row.append(rank,main)
    row.onclick=()=>{if(it.source&&it.id)locateItem(it.source,String(it.id))}
    topBody.append(row)
   })
   card.append(topBody)
   const tools=h('div','topTools')
   if(all.length>3){
    const toggle=h('button','linkD',topExpanded?'收起短名单':'展开看全部 '+all.length+' 条')
    toggle.onclick=()=>{topExpanded=!topExpanded;redraw?.()}
    tools.append(toggle)
   }
   const back=h('button','linkD','回到完整列表')
   back.onclick=()=>{finder.value=sessionStorage.find='';redraw?.()}
   tools.append(back)
   card.append(tools)
  }
  if(all.length||list.length)mast.after(card)
 }
 if(query&&!list.length){
  const empty=box(desk,'div','emptyD')
  box(empty,'p','','全部分组都没有匹配「'+finder.value.trim()+'」的线索。')
  const acts=box(empty,'div','emptyActs')
  const bClear=box(acts,'button','linkD','清空搜索');bClear.onclick=()=>{finder.value=sessionStorage.find='';redraw();finder.focus()}
  const bSrc=box(acts,'button','btn btn-sm','去公开采购刷新');bSrc.onclick=()=>el('external').click()
  const bBrief=box(acts,'button','btn btn-sm','去简报看新线索');bBrief.onclick=()=>openBriefs()
  void loadDirHits(query,empty)
  return
 }
 if(!selected){
 const msg=box(desk,'div','emptyD')
 if(tab===groups[0]&&!stop){
  const next=buckets[1].length?1:buckets[2].length?2:0
  box(msg,'p','',next===1?'已认领的线索按跟进日期排列。':next===2?'暂时没有可直接报价的线索。先核实服务地点、资质和时限。':'还没有可认领的线索。同步公开公告后，系统会筛选仓配需求。')
  box(msg,'button','take',next?'查看'+groups[next]+'（'+buckets[next].length+'）':'打开公开采购').onclick=()=>next?show(groups[next]):el('external').click()
  if(v.pos<v.count)box(msg,'button','linkD','打开演示数据').onclick=()=>openPanel('tools')
  return
 }
 box(msg,'p','',v.pos<v.count?'演示数据尚未放完。':stop?'有线索需要确认停办。':'这里暂时没有记录。')
 if(v.pos<v.count)box(msg,'button','take','打开演示数据').onclick=()=>openPanel('tools')
 else if(!stop){
  const acts=box(msg,'div','emptyActs')
  const bSrc=box(acts,'button','btn btn-sm','去公开采购同步新线索');bSrc.onclick=()=>el('external').click()
  const bBrief=box(acts,'button','btn btn-sm','去每日简报看线索');bBrief.onclick=()=>openBriefs()
 }
 return}
 const grid=box(desk,'div','deskGrid'),queue=box(grid,'div','queue'),panel=box(grid,'section','brief')
 function title(e,d){if(d?.title)return d.title;if(e?.url)return e.title||e.text.split("。")[0];const t=e?.text||'';return t.includes('网店卖日用品，求江门常温仓代发')?t.split('卖日用品')[0]+' · 日用品代发':t.slice(0,22)+(t.length>22?'…':'')}
 for(const x of list){
  const {d,e,r}=x,t=e?.text||'',b=box(queue,'button',x===selected?'pick':'')
  const groupName=groups[x.group]
  const qStatus=r?.state==='claimed'?(r.result?labelFor(r):(r.claimMode==='verify'||d.status==='verify'?'核查中（非可报价）':stateLabel('claimed'))):r?.state==='open'&&x.group===0?stateLabel('open'):r?.state==='open'?(d.status==='review'?stateLabel('review'):META[d.status]?.label):stateLabel(r?.state)||META[d.status]?.label||d.status
  const miss=missingItems(d)
  box(b,'small','', (e?.at&&/^\d{4}-/.test(e.at)?e.at.slice(11,16):'公开')+'　'+d.id+'　·　'+[...new Set([groupName,qStatus,r?.state==='claimed'?r.owner:''].filter(Boolean))].join('　·　'))
  box(b,'b','',title(e,d))
  const urlMeta=[e.type||'公开公告',typeof d.score==='number'&&d.status==='review'?d.score+' 分':d.status==='verify'&&d.referenceScore?'参考 '+d.referenceScore+' 分':'不计分'].filter(Boolean)
  const feedMeta=[t.match(/每天\d+单/)?.[0],t.match(/每件上限[\d.]+元/)?.[0],d.status==='review'&&typeof d.score==='number'?d.score+' 分':''].filter(Boolean)
  const meta=e?.url?urlMeta:feedMeta
  if(d.status==='verify'&&x.claimed)meta.unshift('核查跟进')
  if(x.group===2&&miss.length)meta.push('缺：'+miss.slice(0,3).join('、'))
  if(d.upgradeHint&&!['ok','closed'].includes(d.reasonCode||''))meta.push(d.upgradeHint)
  box(b,'span','',meta.join(e?.url?' · ':'　')||'查看判断依据')
  b.onclick=()=>show(query?groupName:tab,ref(d))
  b.onkeydown=ev=>{
   if(!['ArrowDown','ArrowUp'].includes(ev.key))return
   ev.preventDefault()
   const dest=list[list.indexOf(x)+(ev.key==='ArrowDown'?1:-1)]
   if(!dest)return
   show(query?groupName:tab,ref(dest.d))
   const pick=desk.querySelector('.pick')
   pick?.focus({preventScroll:true});pick?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
 }
 queue.dataset.tab=tab;queue.scrollLeft=oldScroll[0];queue.scrollTop=oldScroll[1]
 const {e,d,r,btns,card}=selected,t=e?.text||''
 if(typeof d.score==='number'){
 const score=box(panel,'div','scoreD',String(d.score));box(score,'small','','匹配分')
 }
 box(panel,'small','',d.id+'　 /　 '+(e?.source||'模拟')+'　 /　 版本 '+(d.version??e?.version))
 box(panel,'h3','',title(e,d))
 if(typeof d.score!=='number'&&typeof d.referenceScore==='number')box(panel,'div','refTag','参考分 '+d.referenceScore+' · 未过全部门槛，不计正式匹配分')
 const cutoff=deadline(e)
 const dlAt=d.closes||d.quoteDeadline||cutoff, dlKind=d.deadlineType||d.deadlineKind||'办理截止'
 if(dlAt)box(panel,'div','deadline',dlKind+'　'+fmtBj(dlAt)+(Date.parse(dlAt)<=Date.now()?'　·　已截止，不可跟进':''))
 else box(panel,'div','deadline','办理截止未在原文明确提取，请打开原公告核对')
 if(d.timeConflict){
  box(panel,'div','deadlineWarn','时点冲突需人工核实：原文内部多个办理时点不一致，已按较早时点提示，避免错过投标或截标。')
  box(panel,'div','deadlineTimes',`参考时点：获取文件截止 ${fmtBj(d.docClose)} · 投标/递交截止 ${fmtBj(d.bidClose)} · 开标 ${fmtBj(d.openAt)}`)
 }
 if(d.frozen||d.hasNewer)box(panel,'div','deadlineWarn',`来源原文已更新至第 ${d.catalogVersion||'新'} 版，当前第 ${d.version} 版已冻结；核对并同步新版本前不能认领或计分。`)
 const evidenceTitle=box(panel,'h4','',e?.url?(receipt(e)?'公告摘录 · AI 已复核':'公告摘录 · 本机规则判断'):'需求原文')
 box(panel,'p','quoteD',t)
 box(panel,'h4','',typeof d.score==='number'?'匹配依据':'判断依据')
 box(panel,'p','',d.reasons?.slice(0,4).join(' · ')||META[d.status]?.why||'展开查看详情')
 if(d.upgradeHint&&!['ok','closed'].includes(d.reasonCode||''))box(panel,'p','upgradeHint','升档提示：'+d.upgradeHint)
 if(d.reasonCode)box(panel,'small','reasonCode','原因码：'+d.reasonCode)
 if(e?.url){
  const a=box(panel,'a','sourceD','查看'+e.source+'原公告 ↗')
  a.href=e.url;a.target='_blank';a.rel='noreferrer';a.style.cssText='display:block;text-decoration:none;color:#1f5fd6'
  box(panel,'div','metaTimeLine',`发布时间（官方）：${e.publishedAt?fmtBj(e.publishedAt):'原文未注明'} · 本机读取时间：${e.stamp?fmtBj(e.stamp):'见详情'} · 当前第 ${d.version} 版`)
 }else box(panel,'div','sourceD','来源　'+(e?.source||d.source)+' / '+d.id+'　·　'+(d.sourceLabel||'无原帖链接'))
 panel.append(rubBlock(d),portraitSection(d,true))
 const info=el('aiHere')
 activeReview={info,e:d.url?{...d}:e||d}
 renderReview()
 const act=box(panel,'div','acts')
 const submit=async(action,extra={})=>{
  if(latestState.revision!==v.revision){el('error').textContent='页面数据已更新，请刷新后再操作';return false}
  focusId=sessionStorage.selected=ref(d)
  const originTab=tab
  const ok=await sync('act',{op:{source:d.source,id:d.id,version:d.version,action,note:'',...extra}})
  if(ok&&tab===originTab&&['return','outcome','claim'].includes(action)&&!el('desk').querySelector('.pick small')?.textContent.includes('　'+d.id+'　')){
   const target=action==='return'||closed(extra.result)?groups[3]:groups[1]
   const line=h('div','savedLine',d.id+' · '+(extra.result||verbs[action])+'已保存　')
   const link=h('button','linkD','在「'+target+'」查看')
   link.onclick=()=>{finder.value=sessionStorage.find='';sessionStorage.tab=tab=target;focusId=sessionStorage.selected=ref(d);redraw()}
   line.append(link);el('desk').querySelector('.mast').after(line)
  }
  return ok
 }
 const submitChange=async(cmd,extra={})=>{
  if(latestState.revision!==v.revision){el('error').textContent='页面数据已更新，请刷新后再操作';return false}
  focusId=sessionStorage.selected=ref(d)
  return await sync(cmd,{...extra})
 }
 const claimed=r?.state==='claimed',returned=r?.state==='returned'
 const expired=isExpired(d)
 const pending=v.pending.some(a=>a.id===d.id&&a.source===d.source)
 const findAction=name=>btns.find(b=>b.textContent===name)
 const stopBtn=findAction('确认停止')
 const done=closed(r?.result)&&claimed
 const stopping=!pending&&(stopBtn? !['seller-stopped','stop-confirmed'].includes(r?.state) : (d.status==='closed'&&!['seller-stopped','stop-confirmed'].includes(r?.state)))
 const canNote=(claimed&&(d.status==='review'||r?.claimMode==='verify')||r?.state==='open'&&d.status==='review')&&!pending&&!stopping
 // 异步提交反馈：提交期间禁用触发按钮并改「处理中…」，成功后由重绘替换；失败恢复按钮并在原按钮旁给就地「重试」
 const runAct=async(btn,action,extra={})=>{
  if(btn&&btn.disabled)return false
  const prev=btn?btn.textContent:''
  if(btn){btn.disabled=true;btn.textContent='处理中…';btn.classList.add('loading')}
  const ok=await submit(action,extra)
  if(ok)return true
  if(btn){btn.disabled=false;btn.textContent=prev;btn.classList.remove('loading')}
  let retry=act.querySelector('.retryLink')
  if(!retry){retry=h('button','linkD retryLink','重试');act.append(retry)}
  retry.onclick=()=>{retry.remove();runAct(btn,action,extra)}
  return false
 }
 historyFor(v,d,r,canNote,submit)
 if(stopping){
  const b=box(act,'button','btn take btn-warn','确认停止跟进')
  b.onclick=()=>{if(confirm('确认停止跟进 '+d.id+'？')){if(stopBtn)stopBtn.click();else runAct(b,'ack')}}
 }else if(pending){
  const b=box(act,'button','btn take btn-warn','负责人确认（收到停止回执）')
  b.onclick=()=>{if(confirm('负责人确认已收到 '+d.id+' 的停止回执？'))runAct(b,'confirm')}
  box(act,'button','linkD','查看表格').onclick=()=>openPanel('rows')
 }else if(r?.state==='stop-confirmed'){
  box(act,'span','receipt','✓ 已确认停止跟进（双方回执已闭环）· 已闭环，本人不能自行恢复（需管理员重置）')
 }else if(expired){
  box(act,'span','receipt expiredNote','已截止，不可跟进')
 }else if(!claimed&&d.status==='verify'&&d.allowVerifyClaim&&d.sourceType==='public'&&!d.frozen){
  const vclaim=box(act,'button','btn '+(returned||r?.state==='open'?'take':'settled'),returned?'重新认领核查':r?.state!=='open'?'当前状态不可认领':'认领核查')
  vclaim.disabled=!returned&&r?.state!=='open'
  vclaim.title='认领核查仅用于跟进补齐缺项，不代表已可报价'
  vclaim.onclick=()=>runAct(vclaim,'claim',{note:r?.note||'',claimKind:'verify'})
  const result=box(act,'select','outcome')
  result.setAttribute('aria-label','跟进结果');result.add(new Option('跟进结果（认领后可用）',''));result.options[0].disabled=true;result.disabled=true
  box(act,'span','receipt','仅认领核查，补齐缺项后再评估报价')
 }else if(d.status==='review'||claimed){
  const claim=box(act,'button','btn '+(claimed||returned?'settled':'take'),done?'✓ 已结案':claimed?(r?.claimMode==='verify'?'✓ 核查已认领':'✓ 已认领'):returned?'重新认领':'认领线索')
  claim.disabled=claimed||d.frozen||(d.sourceType!=='public'&&!findAction('接手'))
  claim.onclick=()=>runAct(claim,'claim',{note:r?.note||''})
  if(claimed){
   const result=box(act,'select','outcome')
   result.setAttribute('aria-label','跟进结果')
   result.add(new Option('跟进结果',''));result.options[0].disabled=true
   for(const name of ['已联系','考虑中','待再跟进','成交','未成交'])result.add(new Option(name,name))
   result.value=r.result||''
   result.title='记录本次沟通的结果'
   result.onchange=async()=>{
    const value=result.value
    if((done||closed(value))&&!confirm(d.id+' · '+(done?'将「'+r.result+'」更正为':'确认记录为')+'「'+value+'」？'+(closed(value)?'结案后可在其他记录中查看。':''))){result.value=r.result||'';return}
    result.disabled=true
    if(!await submit('outcome',{result:value,correct:done,due:reminder(value)?suggestedDay(e):null})){
     result.value=r.result||'';result.disabled=false
    }
   }
  }
 }
 if(!done&&!expired&&(findAction('退回')||claimed&&r.claimMode==='verify'&&d.allowVerifyClaim)&&!returned&&!pending&&!stopping&&r?.state!=='stop-confirmed'&&!d.frozen){
  const b=box(act,'button','linkD','退回')
  b.onclick=()=>{
   if(!confirm('确认退回 '+d.id+'？'))return
   focusId=sessionStorage.selected=ref(d)
   runAct(b,'return',{note:r?.note||''})
  }
 }
 if((d.frozen||d.hasNewer)&&d.url){
  box(act,'button','take','查看并同步来源新版本').onclick=()=>{
   if(confirm('将池内第 '+d.version+' 版更新到官方第 '+(d.catalogVersion||'')+' 版？\n旧版证据与负责人保留在操作记录中，更新后需重新核对。'))submitChange('acceptTenderUpdate',{url:d.url})
  }
 }
 box(act,'button','linkD moreLink','评分与备注').onclick=()=>{detailKey=JSON.stringify([d.source,d.id]);openPanel('detail')}
 const note=box(panel,'div','receipt',expired?'已截止，不可跟进。':stopping?'条件已变化或来源撤回，请先停止跟进并回执。':pending?'销售已停止跟进，等待负责人确认。':done?'已记录为「'+r.result+'」，可在其他记录中查看或更正结果。':returned?'已退回，原备注已保留。':claimed?(r.result?'已保存 · '+r.result:(r?.claimMode==='verify'||d.status==='verify'?'已认领核查，可记录核查备注与结果。':'已加入「我的跟进」。')):'' )
 note.setAttribute('role','status')
 if(claimed&&!done&&!pending&&!expired&&!stopping&&!d.frozen&&!d.withdrawn){
  const hand=box(panel,'label','receipt','负责人　')
  const who=box(hand,'select','outcome handoff')
  who.setAttribute('aria-label','交接负责人')
  for(const name of ['销售一组','销售 A','销售 B'])who.add(new Option(name,name))
  who.value=r.owner
  who.onchange=async()=>{
   const toOwner=who.value
   if(!confirm('将 '+d.id+' 交给'+toOwner+'？跟进日期、结果和备注将保留。')){who.value=r.owner;return}
   who.disabled=true
   if(!await submit('handoff',{fromOwner:r.owner,toOwner})){who.value=r.owner;who.disabled=false}
  }
 }
 if(d.url){
  const st=h('details','simTools'),sb=h('summary','','演示：模拟官方来源变更 / 撤回（测试冻结与停办链路）')
  const sw=h('div','simToolsBody')
  const b1=h('button','btn btn-sm','模拟官方更正（版本+1）'),b2=h('button','btn btn-sm','模拟官方撤回'),b3=h('button','btn btn-sm','手动标记已获知撤回')
  b1.onclick=()=>{if(confirm('模拟官方网页原文发生更正，目录版本自动 +1，工作台当前版本进入冻结？'))submitChange('simulateSourceChange',{url:d.url,mode:'change'})}
  b2.onclick=()=>{if(confirm('模拟官方发布撤回/终止公告，触发停办与回执流程？'))submitChange('simulateSourceChange',{url:d.url,mode:'withdraw'})}
  b3.onclick=()=>{if(confirm('确认来源已撤回，通知本组停止跟进？'))submitChange('markTenderWithdrawn',{url:d.url})}
  sw.append(b1,b2,b3);st.append(sb,sw);panel.append(st)
 }
 if(claimed&&!stopping&&!pending&&!expired&&r.due){
  const label=box(note,'label','when','下次跟进')
  const date=box(label,'input','')
  date.type='date';date.min=describeDay();date.value=r.due
  if(cutoff)date.max=cutoff.slice(0,10)
  date.onchange=async()=>{
   if(!date.value||!date.validity.valid||date.value===r.due){date.value=r.due;return}
   if(!await submit('outcome',{result:r.result,due:date.value}))date.value=r.due
  }
 }
 if(claimed&&r.due&&cutoff&&r.due>cutoff.slice(0,10))box(panel,'small','deadline','跟进日期晚于报价截止日，请核对。')
 if(r?.note)box(panel,'p','memo','备注　'+r.note)
 if(e?.url){
  panel.insertBefore(act,evidenceTitle)
  panel.insertBefore(note,evidenceTitle)
  const ownerLabel=panel.querySelector('.handoff')?.parentElement
  if(ownerLabel)panel.insertBefore(ownerLabel,evidenceTitle)
 }
 if(done||returned)box(note,'button','linkD','查看记录').onclick=()=>{openPanel('detail');const log=el('historyHere').querySelector('details');if(log)log.open=true}
}

let activeReview,observations,observationSeq=0
function dClosedPending(x,v){
 const d=x.d,r=x.r
 return Boolean(d.status==='closed'&&r&&!['seller-stopped','stop-confirmed'].includes(r.state)&&!v.pending.some(a=>a.source===d.source&&a.id===d.id&&a.version===r.version))
}
function renderReview(){
 if(!activeReview||!activeReview.e)return
 const {e,info}=activeReview
 const txt=e.text||''
 const a=observations?.ai
 const row=a?.items.find(x=>x.source===e.source&&x.id===e.id&&x.version===e.version&&(!x.text||x.text===txt))
 info.textContent=row?'本机判断 · '+row.match:'本条未做 AI 复核；本机规则评分独立可用'
 const cloud=(txt&&receipt(e))||row?.cloud,panel=el('modelState')
 if(e.url&&!cloud){
  panel.hidden=false
  panel.classList.add('empty')
  panel.replaceChildren(h('small','','尚未做 AI 复核（需先在左侧「AI密钥」填好密钥）；当前为五项规则评分，可手动触发单条复核。'))
  reviewBox(panel,{...e,text:txt||e.title},null)
  info.hidden=false
  info.title='本机规则评分 · 仅供参考'
  return
 }
 panel.hidden=false
 panel.classList.remove('empty')
 reviewBox(panel,{...e,text:txt},cloud)
 info.hidden=false
 info.title='本机规则评分 · 仅供参考'
}
async function refreshView(){
 const seq=++observationSeq
 const response=await fetch('observations')
 if(!response.ok)return
 const next=await response.json()
 if(seq!==observationSeq)return
 observations=next

 const ted=observations.ted,list=el('tedList')
 list.replaceChildren(h('p','',ted.at+' · '+ted.period+' · 匹配 '+ted.total+' 条，显示 '+ted.items.length+' 条'))
 if(!ted.items.length){
  list.append(h('p','emptyNext','欧洲 TED 离线快照当前没有匹配条目；可先去今日线索看已入池线索。'))
  list.append(nextEntry('去今日线索','今日线索'))
 }
 for(const {id,title,date} of ted.items){
  const a=h('a','',title+' ↗');a.href='https://ted.europa.eu/en/notice/'+id+'/html';a.target='_blank';a.rel='noreferrer'
  const line=h('p','');line.append(h('small','',date+' · '+id),h('br',''),a);list.append(line)
 }
 renderReview()
 const root=el('feedInfo'),data=observations.public
 root.replaceChildren()
 if(!data){
  root.append(h('p','emptyNext','还没有可浏览的公告；点「免费同步详情并入池」联网拉取，或先去每日简报看已投递线索。'))
  const b=h('button','btn btn-sm','免费同步详情并入池');b.onclick=()=>el('syncCNFree').click();root.append(b)
  return
 }
 const [at,n,added]=data.runs[0]
 root.append(h('p','',at+'　拉取 '+n+' 条，新增 '+added+' 条，累计 '+data.total+' 条。'))
 root.append(h('p','','仓储物流关键词命中 '+data.relevant+' 条，优先显示，以下最多 10 条。'))
 data.items.forEach(([id,title,date],i)=>{
   if(!/^\d{6}-\d{4}$/.test(id))return
   const link=h('a','',(i<data.relevant?'[关键词命中] ':'')+title+' ↗')
   link.href='https://www.find-tender.service.gov.uk/Notice/'+id
   link.target='_blank';link.rel='noreferrer'
   const p=h('p','','');p.append(h('small','',date.slice(0,10)+' · '+id+'　'),link);root.append(p)
 })
}
function showSide(team){
 el('teamBody').hidden=!team
 el('sources').hidden=team
 el('sourceTitle').textContent=team?'团队登录':'公开采购'
 highlight(team?'team':'source')
 el('sourcePanel').showModal()
 el('sourcePanel').querySelector('.scrollBody').scrollTop=0
}
el('external').onclick=()=>{showSide(false);renderSourceStatus();loadCN(false);refreshView().catch(()=>{})}
let teamInfo
function displayAccount(){
 el('account').textContent='账号　'+el('role').value
 el('copyPw').textContent='复制临时口令'
}
el('role').onchange=displayAccount
el('team').onclick=async()=>{
 showSide(true)
 el('copyPw').disabled=true
 el('loginUrl').hidden=true
 el('account').textContent='正在启动团队服务…'
 try{
  const resp=await fetch('team',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
  if(!resp.ok)throw Error()
  teamInfo=await resp.json()
  el('loginUrl').href=teamInfo.entry
  el('loginUrl').hidden=false
  el('copyPw').disabled=false
  displayAccount()
 }catch{el('account').textContent='团队服务启动失败，请检查本机服务。'}
}
el('copyPw').onclick=async()=>{
 try{await navigator.clipboard.writeText(teamInfo.codes[el('role').value]);el('copyPw').textContent='已复制，登录时粘贴'}catch{el('copyPw').textContent='请允许浏览器复制口令'}
}
el('dismiss').onclick=()=>el('sourcePanel').close()

// ── DeepSeek 密钥入口：服务端只存本机 runtime，不进打包包，不外发 ──
async function loadKeyStatus(){
 try{
  const r=await fetch('keyStatus');if(!r.ok)return
  const d=await r.json()
  keyReady=Boolean(d.set)
  const side=el('keyStatusText')
  const st=el('keyStatus')
  if(side){ side.textContent = d.set ? ('已填 ' + d.masked) : '未填 · AI复核停用' }
  if(st){ st.textContent = d.set ? ('当前：' + d.masked + ' · AI 复核已启用') : '当前：未填密钥 · AI 复核不可用' }
  // 无密钥时禁用「测试连接 / 移除密钥」
  const testBtn=el('testKey'),clearBtn=el('clearKey')
  if(testBtn)testBtn.disabled=!d.set
  if(clearBtn)clearBtn.disabled=!d.editable
  if(d.set&&!d.editable&&st)st.textContent='使用外部密钥文件 '+d.masked+'，保存新密钥后优先使用本机设置。'
  renderReview()
  if(el('sourcePanel').open&&!el('sources').hidden)loadCN(false)
 }catch{}
}
function openKeyPanel(){
 if(drawer.open)drawer.close()
 if(el('sourcePanel').open)el('sourcePanel').close()
 if(el('briefPanel').open)el('briefPanel').close()
 el('keyMsg').textContent='';el('keyInput').value=''
 highlight('key')
 el('keyPanel').showModal()
 loadKeyStatus()
}
el('openKey').onclick=openKeyPanel
el('dismissKey').onclick=()=>el('keyPanel').close()
el('saveKey').onclick=async()=>{
 const key=el('keyInput').value.trim()
 if(!key){el('keyMsg').textContent='请先粘贴密钥';return}
 const b=el('saveKey');b.disabled=true;el('keyMsg').textContent=''
 try{
  const r=await requestJSON('key',{key})
  el('keyInput').value=''
  el('keyStatus').textContent='已保存：'+r.masked+' · AI 复核已启用'
  loadKeyStatus()
 }catch(e){el('keyMsg').textContent='保存失败：'+e.message}
 finally{b.disabled=false}
}
el('testKey').onclick=async()=>{
 const b=el('testKey');b.disabled=true;el('keyMsg').textContent=''
 try{const r=await requestJSON('keyTest',{});el('keyStatus').textContent='连接正常 · 模型 '+r.model}catch(e){el('keyMsg').textContent='测试失败：'+e.message}
 finally{b.disabled=false}
}
el('clearKey').onclick=async()=>{
 if(!confirm('移除在本页面保存的密钥？如有外部配置，将恢复使用外部密钥文件。'))return
 const b=el('clearKey');b.disabled=true
 try{await requestJSON('key',{clear:true});el('keyInput').value='';el('keyStatus').textContent='已移除页面保存的密钥';await loadKeyStatus()}catch(e){el('keyMsg').textContent=e.message}
 finally{loadKeyStatus()}
}
loadKeyStatus()
setInterval(()=>{if(!document.hidden&&!el('sourcePanel').open)refreshView().catch(()=>{})},5000)




// Twenty twenty-shared, 0ae76f6b08e07a60fa1436908a6bef3af06a4817, MIT, see Twenty-shared-LICENSE.txt.
// Characters that can trigger CSV injection when they appear at the start of a cell.
// Based on OWASP CSV Injection guidelines: https://owasp.org/www-community/attacks/CSV_Injection
const CSV_DANGEROUS_CHARACTERS = /^[=+\-@\t\r]/;
// Zero-Width Joiner character used to prevent CSV injection while preserving data.
// This invisible Unicode character breaks formula recognition in Excel/LibreOffice
// while keeping the original content visually identical to users.
const CSV_INJECTION_PREVENTION_ZWJ = '\u200D';

const sanitizeValueForCSVExport = (value) => {
  if (value == null) return '';

  const stringValue = typeof value === 'string' ? value : String(value);

  if (CSV_DANGEROUS_CHARACTERS.test(stringValue)) {
    return CSV_INJECTION_PREVENTION_ZWJ + stringValue;
  }

  return stringValue;
};
function csvCell(value){
 const raw=String(value??'')
 const safe=/^\s+[=+@\-]|^[\n＝＋－＠]/u.test(raw)?CSV_INJECTION_PREVENTION_ZWJ+raw:sanitizeValueForCSVExport(raw)
 return '"'+safe.replaceAll('"','""')+'"'
}
el('exportRows').onclick=()=>{
 const v=latestState
 const data=[['表格行号','来源','来源类型','模拟属性','原号','版本','负责人','状态','跟进结果','下次跟进','备注','消息时间','原文链接','原文']]
 for(const r of v.rows){
  const e=v.events.findLast(x=>x.source===r.source&&x.id===r.id)
  const d=v.decisions.find(x=>x.source===r.source&&x.id===r.id)
  const code=x=>/^0\d+$/.test(String(x))?CSV_INJECTION_PREVENTION_ZWJ+x:x
  data.push([code(r.rowId),r.source,d?.sourceLabel||r.source,d?.simulated?'合成模拟':'非模拟',code(r.id),r.version,r.owner,stateLabel(r.state),r.result,r.state==='claimed'?r.due:'',r.note,e?.at,e?.url||d?.url||'',e?.text||''])
 }
 const file=new Blob(['\uFEFF',data.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'})
 const link=h('a');link.href=URL.createObjectURL(file);link.download='跟进记录-'+describeDay()+'-r'+v.revision+'.csv';link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),10000)
}

function receipt(e){
 return observations?.reviews?.find(x=>x.source===e.source&&x.id===e.id&&x.version===e.version&&x.text===e.text)?.cloud
}
const pendingAI=new Set(),failAI=new Map()
async function requestJSON(route,body,signal){
 const r=await fetch(route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal}:{})
 const data=await r.json()
 if(!r.ok)throw Error(data.error||'请求失败')
 return data
}
// 复核失败归因：无密钥 / 网络不通 / 模型返回不合法
function classifyReviewError(err){
 const msg=String(err?.message||err||'')
 if(/402/.test(msg))return '账户余额不足，请核对后再试'
 if(/429/.test(msg))return '请求过于频繁，请稍后再试'
 if(!keyReady||/401|invalid|unauthorized|unauthorised/i.test(msg))return '无密钥：请先在左侧「AI密钥」填入有效 DeepSeek 密钥，再做 AI 复核'
 if(/network|fetch|timeout|超时|ENOTFOUND|ECONN|offline|网络|连接/i.test(msg))return '网络不通：检查本机网络后重试；本机规则评分仍可继续参考'
 return '模型返回不合法：未给出有效分类或原文证据，可重试；本机规则评分仍可继续参考'
}
function reviewBox(root,e,cloud){
 const key=JSON.stringify([e.url||e.source,e.id,e.version,e.text||e.title])
 let box=root.querySelector('.liveReview')
 if(!box){box=h('div','liveReview');root.append(box)}
 const state=JSON.stringify([key,cloud,pendingAI.has(key),failAI.get(key),keyReady])
 if(box.dataset.state===state)return
 box.dataset.state=state;box.replaceChildren()
 if(cloud){
  box.append(h('b','','AI 复核 · '+cloud.intent),h('p','',cloud.quotes.map(q=>'“'+q+'”').join('　')))
  if(cloud.question)box.append(h('p','','建议核实　'+cloud.question))
  box.append(h('small','',new Date(cloud.at).toLocaleString('zh-CN')+' · 已保存'))
  return
 }
 if(!keyReady){
  const gate=h('div','reviewGate')
  const gated=h('button','btn btn-sm','AI 复核（未填密钥）');gated.disabled=true
  const goKey=h('button','linkD','去填密钥')
  goKey.onclick=openKeyPanel
  gate.append(gated,goKey)
  gate.append(h('small','','填好密钥后可对本条做 AI 复核；当前以本机规则评分为准，不影响认领与跟进。'))
  box.append(gate)
  return
 }
 const btn=h('button','btn btn-sm',pendingAI.has(key)?'正在复核…':e.url&&!e.text?'AI 复核标题':failAI.has(key)?'重试':'AI 复核')
 btn.disabled=pendingAI.has(key)
 box.append(btn)
 if(failAI.has(key)){
  box.append(h('p','reviewFail',failAI.get(key)))
  const retry=h('button','linkD','重试')
  retry.onclick=()=>btn.click()
  box.append(retry)
 }
 btn.onclick=async()=>{
  const text=e.text||e.title
  if(pendingAI.has(key)||!confirm('仅发送以下内容给 DeepSeek，按次计费。请确认不含敏感信息。\n\n'+text))return
  pendingAI.add(key);failAI.delete(key);btn.disabled=true;btn.textContent='正在复核…'
  let result
  try{result=await requestJSON('review',{approve:true,id:e.id,source:e.source,version:e.version,text,url:e.url,revision:latestState.revision},AbortSignal.timeout(35000))}
  catch(err){failAI.set(key,classifyReviewError(err))}
  finally{pendingAI.delete(key)}
  if(result&&e.url)loadCN(false)
  if(box.isConnected&&root.querySelector('.liveReview')===box&&box.dataset.state&&JSON.parse(box.dataset.state)[0]===key)reviewBox(root,e,result)
  refreshView().catch(()=>{})
 }
}
function locateItem(source,id){
 const sid=String(id),k=JSON.stringify([source,sid])
 const st=latestState
 const d=st?.decisions.find(x=>x.source===source&&String(x.id)===sid)
 const r=st?.rows.find(x=>x.source===source&&String(x.id)===sid)
 let target='其他记录'
 if(d&&!closed(r?.result)&&!isExpired(d)&&d.status!=='closed'&&!['returned','seller-stopped','stop-confirmed'].includes(r?.state)){
  if(d.frozen)target='待核查'
  else if(r?.state==='claimed')target='我的跟进'
  else if(d.status==='review')target='今日线索'
  else if(d.status==='verify')target='待核查'
 }
 if(drawer.open)drawer.close()
 if(el('sourcePanel').open)el('sourcePanel').close()
 if(el('briefPanel').open)el('briefPanel').close()
 if(el('keyPanel').open)el('keyPanel').close()
 finder.value=sessionStorage.find=''
 sessionStorage.tab=tab=target
 sessionStorage.selected=focusId=k
 redraw?.()
 requestAnimationFrame(()=>deskFocus())
}

// 来源接入状态：按 sourceStatus.sources 如实标注 live / placeholder / stale 与说明 note
function renderSourceStatus(source=latestState?.sourceStatus){
  const root=el('sources');if(!root)return
  let wrap=root.querySelector('.sourceStatus')
  if(!wrap){wrap=h('div','sourceStatus');root.prepend(wrap)}
  wrap.replaceChildren()
  const entries=Object.values(source?.sources||{})
  if(!entries.length)return
  const other=h('details')
  other.append(h('summary','','未接入与停更渠道'))
  for(const s of entries){
    const meta=accessMeta(s.access)
    const row=h('div','sourceStatusRow')
    row.append(h('span',meta.cls,meta.label),h('b','',s.source||'—'))
    if(s.access==='live'){
      row.firstChild.textContent=s.lastError?'刷新失败':s.lastSuccessAt?'已读取':'待同步'
      row.append(h('span','sourceNote',s.lastError||(!s.lastSuccessAt?'尚无同步记录':'上次读取 '+s.lastCount+' 条'+(s.hits==null?'':' · 标题命中 '+s.hits+' 条'))))
      if(s.note)row.title=s.note
      wrap.append(row)
    }else{
      if(s.note)row.append(h('span','sourceNote',s.note))
      other.append(row)
    }
  }
  wrap.append(other)
}
async function loadCN(pull){
 const btn=el('pullCN'),status=el('cnStatus'),list=el('cnList')
 if(btn.disabled)return
 btn.disabled=el('batchCN').disabled=true
 status.textContent=pull==='batch'?'正在筛选公告、复核需求并加入工作台…':pull?'正在联网读取官方公告列表与正文（免费，不调用 DeepSeek）…':'正在读取本机记录…'
 try{
  const data=pull==='batch'?await requestJSON('batchReview',{approve:true}):await requestJSON('domestic',pull?{}:null)
  if(pull==='batch')await sync()
  renderSourceStatus(data.status||(await requestJSON('sourceStatus')).status)
  const rows=data.items.sort((a,b)=>Number(b.linked)-Number(a.linked)||Number(b.rule?.status==='review')-Number(a.rule?.status==='review')||Number(!!b.text)-Number(!!a.text))
  status.textContent=pull==='batch'?'候选 '+data.found+' 条，解析 '+data.parsed+' 条，尝试复核 '+data.calls+' 条，成功 '+data.reviewed+' 条，新加入工作台 '+data.added.length+' 条，失败 '+data.failed.length+' 条。'+(data.errors.length?'部分来源刷新失败':''):(pull?'本次刷新读取 '+data.received+' 条，新增 '+data.added+' 条。':'')+'目录共 '+rows.length+' 条（已加入 '+rows.filter(x=>x.linked).length+' 条）。'+(data.errors?.length?'未能更新：'+data.errors.join('、')+'，保留上次成功结果。':'')
  list.replaceChildren()
  const kw=cnFilter.trim().toLowerCase()
  const shown=rows.filter(x=>!kw||[x.source,x.id,x.title,x.text].join(' ').toLowerCase().includes(kw))
  if(cnFilter){
   const chip=h('div','cnFilterChip','筛选：'+cnFilter+'　')
   const clear=h('button','linkD','清除');clear.onclick=()=>{cnFilter='';loadCN(false)}
   chip.append(clear);list.append(chip)
  }
  if(!rows.length)list.append(h('p','emptyNext','公开公告列表为空；点「免费同步详情并入池」联网拉取，或先去每日简报看已投递线索。'))
  else if(!shown.length){
   list.append(h('p','emptyNext','公开目录没有匹配「'+cnFilter+'」的条目；清除筛选或免费同步后再看。'))
   const clr=h('button','linkD','清除筛选');clr.onclick=()=>{cnFilter='';loadCN(false)};list.append(clr)
  }
  const rest=h('details');rest.append(h('summary','','其他公开公告（'+shown.filter(x=>!x.relevant).length+' 条）'))
  const stLabel=key=>key==='closed'?'已撤回/终止':STATE_DICT[key]?.label
  for(const x of shown){
   const item=h('div','noticeCN')
   const rl=x.rule||{},p=rl.profile||{}
   item.append(h('small','',x.source+' · 原号 '+x.id+' · 第 '+(x.version||1)+' 版 · '+(stLabel(rl.status)||'待筛选')+(rl.status==='review'&&typeof rl.score==='number'?' '+rl.score+'分':rl.status==='verify'&&rl.referenceScore?' 参考'+rl.referenceScore+'分':' 不计分')))
   if(x.sourceNote)item.title=x.sourceNote
   const pa=h('p','');pa.style.fontWeight='600';pa.style.margin='6px 0 2px'
   const a=h('a','',x.title+' ↗');a.href=x.url;a.target='_blank';a.rel='noreferrer'
   pa.append(a);item.append(pa)
   item.append(h('p','',[p.who?`谁：${p.who}`:'',p.budget?`预算：${p.budget}`:'',shortDl({closes:rl.closes,deadlineType:rl.deadlineKind,profile:p})].filter(Boolean).join(' ｜ ')))
   if(rl.reasons?.length)item.append(h('small','',rl.reasons.slice(0,2).map(x=>x.replace(/。$/,'')).join('；')))
   item.append(h('br'),h('small','','官方发布：'+(x.publishedAt?fmtBj(x.publishedAt):'未知')+' · 本机读取：'+(x.capturedAt?fmtBj(x.capturedAt):x.stamp?fmtBj(x.stamp):'未知')+(x.text?' · 正文已读取':' · 正文未读取')+(x.withdrawn?' · 来源已撤回':'')))
   reviewBox(item,x,x.cloud)
   if(x.text){
    const details=h('details'),summary=h('summary','','查看公告正文摘录与加入信息')
    details.append(summary,h('p','',x.text));item.append(details)
   }
   const actRow=h('div','actRow')
   if(!x.text&&!x.withdrawn){
    const rd=h('button','btn btn-sm','读取正文（免费）')
    rd.onclick=async()=>{
     rd.disabled=true;rd.textContent='读取中…'
     try{await requestJSON('detailFetch',{url:x.url});await loadCN(false)}catch(e){status.textContent='正文读取失败：'+e.message;rd.disabled=false;rd.textContent='重试读取正文'}
    }
    actRow.append(rd)
   }
   if(x.linked){
    const go=h('button','btn btn-primary','查看工作台记录')
    go.onclick=()=>locateItem(x.source,x.id)
    actRow.append(go)
   }else if(x.text&&!x.withdrawn){
    const go=h('button','btn btn-primary',rl.status==='review'?'加入销售工作台（规则可跟）':rl.status==='verify'?'加入待核查列表':'加入工作台留档')
    go.onclick=async()=>{
     go.disabled=true;go.textContent='加入中…'
     const ok=await sync('promote',{url:x.url,text:x.text})
     go.disabled=false
     if(!ok){status.textContent=el('error').textContent||'该项目可能已在工作台，请刷新后重试';go.textContent='重新加入';return}
     await loadCN(false)
     locateItem(x.source,x.id)
    }
    actRow.append(go)
   }
   item.append(actRow)
   ;(x.relevant||x.linked?list:rest).append(item)
  }
  list.append(rest)
 }catch(err){status.textContent='读取失败：'+(err?.message||'请稍后重试。')}finally{btn.disabled=el('batchCN').disabled=false}
}

el('pullCN').onclick=()=>loadCN(true)
el('syncCNFree').onclick=async()=>{
 const b=el('syncCNFree');b.disabled=true;el('cnStatus').textContent='正在免费同步国内公告详情并按统一规则筛选加入工作台（不调用 DeepSeek）…'
 try{
  const r=await requestJSON('briefs',{action:'syncFree'})
  await sync()
  await loadCN(false)
  el('cnStatus').textContent=`免费同步完成：收到 ${r.received} 条目录、解析 ${r.parsed} 条正文，正文未解析 ${r.misses} 条，本次新加入 ${r.pooled} 条到工作台/待核查列表（未调用付费模型）。`+(r.errors?.length?'部分来源异常：'+r.errors.join('；'):'已启用渠道列表读取完成。')
  paintBriefBadge(r.briefs?.unread||0)
 }catch(e){el('cnStatus').textContent='免费同步未完成：'+e.message}
 finally{b.disabled=false}
}

el('batchCN').onclick=()=>{if(!keyReady){el('cnStatus').textContent='请先在左侧 AI 密钥中保存密钥';return}if(confirm('扫描国内公开招标，最多提交 4 条新需求摘要给 DeepSeek，按用量计费。包括已入池且尚未复核的项目。符合条件的新增项目将进入工作台，是否继续？'))loadCN('batch')}

// ── 每日简报与应用内收件箱 ──
let briefData={batches:[],unread:0},briefOpenIds=new Set()
function paintBriefBadge(n){
 const b=el('briefBadge');b.textContent=String(n);b.hidden=!n
 const mb=el('mastBriefBtn')
 if(mb){mb.replaceChildren(document.createTextNode('每日简报'));if(n){const dot=h('span','mastBriefDot',String(n));mb.append(dot)}}
}
async function fetchBriefs(force=false){
 try{
  const r=await fetch('briefs');if(!r.ok)return
  const data=await r.json()
  const sig=JSON.stringify(data.batches.map(b=>[b.id,b.items.map(i=>i.read?1:0).join('')]))
  const changed=sig!==paintBriefBadge._sig
  briefData=data;paintBriefBadge(data.unread||0)
  // 简报接口返回 todayTop/todayTopAll 后立即重绘首页短名单，不必等下一轮轮询
  if(latestState)board(latestState,lastDecisions)
  if(el('briefPanel').open&&(force||changed&&document.activeElement?.tagName!=='BUTTON')){renderBriefs()}
  paintBriefBadge._sig=sig
 }catch{}
}
function briefItemCard(b,it){
 const row=h('div','briefItem')
 const hd=h('h4','')
 if(!it.read)hd.append(h('span','tagPill tagUnread','未读'))
 if(it.withdrawnNow)hd.append(h('span','tagPill tagHist','已撤回 · 历史不可操作'))
 else if(it.bucket==='review')hd.append(h('span','tagPill tagNow',typeof it.score==='number'?it.score+' 分 · '+stateLabel('review'):stateLabel('review')))
 else if(it.bucket==='verify')hd.append(h('span','tagPill tagSim',stateLabel('verify')))
 hd.append(document.createTextNode(it.title||it.id))
 row.append(hd)
 const p1=h('p','');p1.append(h('b','','谁与什么：'),document.createTextNode(`${it.who} ｜ ${it.what||'明细见原文'}`))
 const p2=h('p','');p2.append(h('b','','为什么值得跟：'),document.createTextNode(it.why||'—'))
 const p3=h('p','');p3.append(h('b','','最晚动作时间：'),document.createTextNode(it.actionTime?fmtBj(it.actionTime)+(it.timeLabel?'（'+it.timeLabel.split(' ')[0]+'）':''):it.timeLabel||'未注明'))
 const p4=h('p','');p4.append(h('b','','负责人 / 下一步：'),document.createTextNode(`${it.owner||'未认领'} ｜ ${it.withdrawnNow?'仅查看历史证据，不可认领或报价':it.nextStep||'查看原线索'}`))
 row.append(p1,p2,p3,p4)
 const meta=h('small','',`原号 ${it.id} · 第 ${it.version} 版 · ${it.simulated?'合成模拟':'非模拟文本'}`)
 row.append(meta)
 const actions=h('div','bItemActions')
 const openBtn=h('button','btn btn-sm',it.withdrawnNow?'查看历史记录':'定位原线索')
 openBtn.onclick=async()=>{
  try{await requestJSON('briefs',{action:'markRead',batchId:b.id,source:it.source,id:it.id,version:it.version});fetchBriefs(true)}catch{}
  locateItem(it.source,it.id)
 }
 actions.append(openBtn)
 if(it.url){const a=h('a','briefLink','官方原文 ↗');a.href=it.url;a.target='_blank';a.rel='noopener noreferrer';actions.append(a)}
 row.append(actions)
 return row
}
function renderBriefs(){
 const root=el('briefBody')
 const prevDetails=new Map([...root.querySelectorAll('details.briefCard')].map(d=>[d.dataset.bid,d.open]))
 root.replaceChildren()
 const intro=h('div','briefIntro')
 intro.append(h('p','',h('b','','真实送达规则：'),document.createTextNode(briefData.dailyRule||'每天 09:00（北京时间）自动投递一次到应用内。')))
 intro.append(h('p','',`应用内未读：${briefData.unread} 项 · 与「跟进结果/操作记录」共用同一套规则；撤回后条目自动标为历史不可操作。`))
 const tb=h('div','briefToolbar')
 const bDemo=h('button','btn btn-primary','演示日切 · 生成 09:00 简报')
 bDemo.onclick=async()=>{
  bDemo.disabled=true
  const tag='模拟 '+new Date(Date.now()+8*3600e3).toISOString().slice(5,10)+' 09:00（模拟日切）'
  try{briefData=await requestJSON('briefs',{action:'demo',simulatedTime:tag});paintBriefBadge(briefData.unread);briefOpenIds.add(briefData.batches[0]?.id);renderBriefs()}
  catch(e){el('error').textContent=e.message}
  finally{bDemo.disabled=false}
 }
 const bSync=h('button','btn','立即免费同步来源')
 bSync.onclick=async()=>{
  bSync.disabled=true;bSync.textContent='正在免费同步（不调用AI）…'
  try{const r=await requestJSON('briefs',{action:'syncFree'});await sync();briefData=r.briefs;paintBriefBadge(briefData.unread);if(r.briefs.batches[0])briefOpenIds.add(r.briefs.batches[0].id);renderBriefs()}
  catch(e){el('error').textContent=e.message}
  finally{bSync.disabled=false;bSync.textContent='立即免费同步来源'}
 }
 const bAll=h('button','btn','全部标为已读')
 bAll.onclick=async()=>{briefData=await requestJSON('briefs',{action:'markRead',all:true});paintBriefBadge(0);renderBriefs()}
 tb.append(bDemo,bSync,bAll);intro.append(tb)
 intro.append(h('small','','付费 DeepSeek 批量复核仍在左侧「公开采购」中，需手动确认才发起；日报本身用规则结果直接生成。'))
 root.append(intro)
 if(!briefData.batches.length){root.append(h('p','muted','暂无已投递简报。09:00 后后台会自动投递；现在可点上方「演示日切」立即查看同一套生成逻辑的简报。'));return}
 const groupNames={review:'可跟进候选（待人工确认）',verify:'待核（需补条件或核查）',withdrawn:'已撤回/历史（只读）'}
 for(const b of briefData.batches){
  const det=h('details','briefCard');det.dataset.bid=b.id
  det.open=briefOpenIds.size?briefOpenIds.has(b.id):b===briefData.batches[0]
  det.ontoggle=()=>{if(det.open)briefOpenIds.add(b.id);else briefOpenIds.delete(b.id)}
  const sum=h('summary','')
  sum.style.cssText='list-style:none;padding:14px 16px;cursor:pointer;background:#fff'
  const head=h('div','briefCardHead');head.style.padding='0'
  const hl=h('div','')
  hl.append(h('h3','',b.kindLabel),h('br'),h('small','',`归属日 ${b.day} · 生成时间 ${fmtBj(b.createdAt)}${b.simulatedTime?' · '+b.simulatedTime:''}`))
  const right=h('div','')
  if(b.unread)right.append(h('span','tagPill tagUnread',b.unread+' 未读'))
  if(b.kind==='demo'||b.kind==='urgent')right.append(document.createTextNode(' '),h('span','tagPill tagSim',b.kind==='demo'?'模拟时间已标注':'迟到增量'))
  head.append(hl,right);sum.append(head);det.append(sum)
  const body=h('div','briefCardBody')
  body.append(h('p','',h('b','','覆盖说明：'),document.createTextNode(b.summary?.headline||'')))
  body.append(h('p','',h('small','',(b.summary?.coverageText||'')+' · '+(b.summary?.scopeText||''))))
  const btb=h('div','briefToolbar')
  const readOne=h('button','btn btn-sm','本批全部标为已读')
  readOne.onclick=async()=>{briefData=await requestJSON('briefs',{action:'markRead',batchId:b.id});paintBriefBadge(briefData.unread);renderBriefs()}
  btb.append(readOne);body.append(btb)
  const order=[['review',b.items.filter(i=>!i.withdrawnNow&&i.bucket==='review')],['verify',b.items.filter(i=>!i.withdrawnNow&&i.bucket==='verify')],['withdrawn',b.items.filter(i=>i.withdrawnNow||i.bucket==='withdrawn')]]
  for(const [k,list] of order){
   if(!list.length)continue
   body.append(h('div','briefGroupTitle',groupNames[k]+'（'+list.length+'）'))
   for(const it of list)body.append(briefItemCard(b,it))
  }
  if(!b.items.length)body.append(h('p','','本批次无可列出条目。'))
  det.append(body);root.append(det)
 }
}
function openBriefs(){
 if(drawer.open)drawer.close()
 if(el('sourcePanel').open)el('sourcePanel').close()
 if(el('keyPanel').open)el('keyPanel').close()
 highlight('brief')
 el('briefPanel').showModal()
 renderBriefs()
 fetchBriefs(true)
}
el('openBriefs').onclick=openBriefs
el('dismissBrief').onclick=()=>el('briefPanel').close()
fetchBriefs()
setInterval(()=>{if(!document.hidden)fetchBriefs()},10000)

el('pasteSend').onclick=async()=>{
 const id=el('pasteId').value.trim(),text=el('pasteText').value.trim(),mock=el('pasteMock').checked
 if(text.length<10){el('error').textContent='粘贴消息至少 10 个字';return}
 const btn=el('pasteSend');btn.disabled=true
 try{
  const ok=await sync('paste',{id,text,mock})
  if(ok){
   el('pasteText').value='';el('pasteId').value=''
   const added=latestState.events.findLast(e=>e.text===text)
   if(added)locateItem(added.source,added.id)
   else openPanel('timeline')
  }
 }finally{btn.disabled=false}
}
