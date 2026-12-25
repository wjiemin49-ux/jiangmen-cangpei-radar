// SQLite 持久化每日简报与应用内收件箱。
// - 真实批次：每日 09:00（北京时间）后首次检查投递一次；晚启动当天 09:00 后补一次；重启/多标签/GET 不重复。
// - 演示日切：与真实批次共用同一套 generateBriefData 生成逻辑，simulated_time 明确标注模拟时间。
// - 已发条目存快照；读取时用当前决策补充 liveStatus，后来撤回的条目标记历史且不可操作。
const RECIPIENT = '销售一组'
const KIND_LABEL = {daily: '每日 09:00 简报', demo: '演示日切简报', urgent: '迟到高优先增量提醒'}

export function bjDayAndMinutes(nowMs) {
  const d = new Date(nowMs + 8 * 3600e3)
  return {day: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes()}
}
export function formatBjShort(iso) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '未注明'
  return iso.slice(5, 16).replace('-', '/').replace('T', ' ')
}

// 过期判定：决策显式标 expired，或办理截止/报价时限已过（含 profile.deadlineAt 兜底）。
function deadlineIso(d) {
  return d?.closes || d?.quoteDeadline || d?.profile?.deadlineAt || null
}
function deadlineMsOf(d) {
  const iso = deadlineIso(d)
  return iso && Number.isFinite(Date.parse(iso)) ? Date.parse(iso) : null
}
function isExpiredDecision(d, nowMs) {
  if (d?.expired === true) return true
  const dl = deadlineMsOf(d)
  return dl !== null && dl <= nowMs
}

// 今日必做短名单：纯函数，nowMs 由形参传入；候选为 review 与可核查的 verify，未过期。
// 分层 red(≤24h 或已认领待跟) / orange(≤48h) / normal(其余)；截止 >7d 且非已认领待跟降级，只进完整候选。
function todayTopCandidates(snap, nowMs) {
  const decisions = snap?.decisions || []
  const rows = snap?.rows || []
  const DAY = 24 * 3600e3
  const rowFor = d => rows.find(r => r.source === d.source && String(r.id) === String(d.id))
  const out = []
  for (const d of decisions) {
    const inPool = d.status === 'review' || (d.status === 'verify' && d.allowVerifyClaim)
    if (!inPool || isExpiredDecision(d, nowMs)) continue
    const r = rowFor(d)
    const p = d.profile || {}
    const claimed = r?.state === 'claimed' && !['成交', '未成交'].includes(r.result)
    const dl = deadlineMsOf(d)
    const dlIso = deadlineIso(d)
    const gap = dl === null ? null : dl - nowMs
    const red = claimed || (gap !== null && gap <= DAY)
    const orange = !red && gap !== null && gap <= 2 * DAY
    const layer = red ? 0 : orange ? 1 : 2
    const downgraded = gap !== null && gap > 7 * DAY && !claimed
    const score = typeof d.score === 'number' ? d.score : null
    const missingText = (p.missing?.length ? p.missing : (d.pendingItems || [])).join('、')
    let nextStep
    if (d.status === 'review') nextStep = claimed ? '已认领：尽快联系并按件核价' : '认领线索并核对报价条件'
    else nextStep = d.allowVerifyClaim ? `认领核查：${(missingText || '核对原公告明细').slice(0, 40)}` : '补齐信息后再评'
    const reasons = []
    if (claimed) reasons.push('已认领待跟进')
    if (gap !== null && gap <= 2 * DAY) reasons.push('截止临近 ' + formatBjShort(dlIso))
    out.push({
      source: d.source, id: String(d.id),
      title: d.title || p.goods || String(d.id),
      score,
      reasons: reasons.slice(0, 2),
      flag: red ? 'red' : orange ? 'orange' : null,
      actionTime: d.closes || p.deadlineAt || null,
      timeLabel: (d.deadlineType || p.deadlineKind || '办理截止') + (d.closes ? ' ' + formatBjShort(d.closes) : ''),
      deadline: dlIso,
      nextStep,
      _layer: layer,
      _dl: dl === null ? Number.POSITIVE_INFINITY : dl,
      _score: score === null ? -1 : score,
      _key: [d.source, String(d.id)].join('|'),
      _downgraded: downgraded,
    })
  }
  out.sort((a, b) => a._layer - b._layer || a._dl - b._dl || b._score - a._score || a._key.localeCompare(b._key))
  return out
}
const stripTopItem = x => {
  const {_layer, _dl, _score, _key, _downgraded, ...rest} = x
  return rest
}

export function generateBriefData(snapshot, {kind = 'daily', day, nowIso, simulatedTime = ''} = {}) {
  const decisions = snapshot?.decisions || []
  const rows = snapshot?.rows || []
  const rowFor = d => rows.find(r => r.source === d.source && r.id === d.id)
  const src = snapshot?.sourceStatus
  const sources = src?.sources ? Object.values(src.sources).filter(s=>!s.access || s.access==='live') : []
  const sourcesOk = sources.length > 0 && sources.every(s => s.lastSuccessAt && !s.lastError)
  const inboxOk = !(snapshot?.inboxErrors?.length)
  const complete = sourcesOk && inboxOk

  const nowMs = nowIso && Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now()
  const review = decisions.filter(d => d.status === 'review' && !isExpiredDecision(d, nowMs)).sort((a, b) => (b.score || 0) - (a.score || 0))
  const verify = decisions.filter(d => d.status === 'verify' && !isExpiredDecision(d, nowMs)).sort((a, b) => (b.referenceScore || b.score || 0) - (a.referenceScore || a.score || 0))
  const withdrawn = decisions.filter(d => d.status === 'closed')

  const mapItem = (d, bucket) => {
    const r = rowFor(d)
    const p = d.profile || {}
    const who = p.who || `${d.source}线索`
    const whatParts = [p.goods || d.title || d.id, p.service && p.service !== d.title ? p.service : null, p.dailyVolume || p.volumeNote].filter(Boolean)
    const what = whatParts.join(' · ').slice(0, 110)
    const missingText = (p.missing?.length ? p.missing : (d.pendingItems || [])).join('、')
    const why = bucket === 'review'
      ? `${d.score} 分 · ${(d.reasons || [])[0] || '硬条件通过'}`
      : bucket === 'withdrawn'
        ? '原公告/买方已撤回或终止，旧证据保留备查'
        : `待核原因：${missingText || (d.reasons || [])[0] || '条件待补'}${d.timeConflict ? '（含时点冲突）' : ''}`
    const nextStep = bucket === 'withdrawn'
      ? '已撤回：仅查看历史证据，不可认领或报价'
      : bucket === 'review'
        ? (r?.state === 'claimed' ? (r.result ? `已登记「${r.result}」` : '已认领：尽快联系并按件核价') : '认领线索并核对报价条件')
        : (d.allowVerifyClaim ? `认领核查：${(missingText || '核对原公告明细').slice(0, 40)}` : '补齐信息后再评')
    return {
      source: d.source, id: String(d.id), version: d.version, bucket,
      who, what, why,
      title: d.title || what.slice(0, 40) || d.id,
      score: typeof d.score === 'number' ? d.score : null,
      refScore: d.referenceScore ?? null,
      actionTime: d.closes || p.deadlineAt || null,
      timeLabel: (d.deadlineType || p.deadlineKind || '办理截止') + (d.closes ? ' ' + formatBjShort(d.closes) : ''),
      owner: r?.owner || '未认领',
      nextStep,
      url: d.url || p.url || null,
      simulated: d.simulated !== false,
    }
  }

  const items = [
    ...review.slice(0, 20).map(d => mapItem(d, 'review')),
    ...verify.slice(0, 20).map(d => mapItem(d, 'verify')),
    ...withdrawn.slice(0, 10).map(d => mapItem(d, 'withdrawn')),
  ]
  const headline = complete
    ? (review.length ? `来源齐全 · 今日可跟 ${review.length} 条，待核 ${verify.length} 条` : '来源齐全，今日确实无推荐')
    : '抓取不完整，暂停下结论（仅汇总已入库参考线索）'
  const scopeText = '应用内送达（本机 SQLite 收件箱，非外部群机器人）：合成回放、授权导出与已入池公开采购共用同一份服务端判断。'
  return {
    kind, day, recipient: RECIPIENT, simulatedTime, state: complete ? (review.length ? 'ok' : 'empty') : 'unknown',
    complete: complete ? 1 : 0,
    summary: {
      headline,
      coverageText: complete ? '公开来源最近一次刷新均成功，收件目录无异常' : `存在未刷新/失败来源或收件异常（${sources.filter(s => s.lastError || !s.lastSuccessAt).map(s => s.source).join('、') || '收件异常'}）`,
      scopeText,
      reviewCount: review.length, verifyCount: verify.length, withdrawnCount: withdrawn.length,
      itemsReview: items.filter(i => i.bucket === 'review').length,
      itemsVerify: items.filter(i => i.bucket === 'verify').length,
      kindLabel: KIND_LABEL[kind] || kind,
    },
    items,
    generatedAt: nowIso,
  }
}

export function setupBriefs(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS brief_batches(
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      day TEXT NOT NULL,
      recipient TEXT NOT NULL,
      simulated_time TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL,
      complete INTEGER NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL,
      seq INTEGER NOT NULL DEFAULT 0
    );
    CREATE UNIQUE INDEX IF NOT EXISTS brief_daily_once ON brief_batches(kind, day, recipient) WHERE kind='daily';
    CREATE TABLE IF NOT EXISTS brief_items(
      batch_id TEXT NOT NULL,
      source TEXT NOT NULL,
      id TEXT NOT NULL,
      version INTEGER NOT NULL,
      bucket TEXT NOT NULL,
      who TEXT, what TEXT, title TEXT, why TEXT,
      score INTEGER, ref_score INTEGER,
      action_time TEXT, time_label TEXT, owner TEXT, next_step TEXT, url TEXT,
      simulated INTEGER NOT NULL DEFAULT 1,
      read INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(batch_id, source, id, version)
    );
    CREATE TABLE IF NOT EXISTS brief_batch_reads(batch_id TEXT PRIMARY KEY, read_at TEXT NOT NULL);
  `)

  const insertBatch = (data, id, nowIso) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const seqRow = db.prepare('SELECT COALESCE(MAX(seq),0) AS m FROM brief_batches').get()
      const seq = Number(seqRow.m) + 1
      const r = db.prepare('INSERT OR IGNORE INTO brief_batches(id,kind,day,recipient,simulated_time,state,complete,summary,created_at,seq) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(id, data.kind, data.day, data.recipient, data.simulatedTime || '', data.state, data.complete, JSON.stringify(data.summary), nowIso, seq)
      if (r.changes) {
        const put = db.prepare('INSERT OR IGNORE INTO brief_items(batch_id,source,id,version,bucket,who,what,title,why,score,ref_score,action_time,time_label,owner,next_step,url,simulated,read) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)')
        for (const it of data.items) put.run(id, it.source, it.id, it.version, it.bucket, it.who, it.what, it.title, it.why, it.score, it.refScore, it.actionTime, it.timeLabel, it.owner, it.nextStep, it.url, it.simulated ? 1 : 0)
      }
      db.exec('COMMIT')
      return Number(r.changes) > 0
    } catch (e) { db.exec('ROLLBACK'); throw e }
  }

  function tickDaily(getSnapshot, nowMs = Date.now()) {
    const {day, minutes} = bjDayAndMinutes(nowMs)
    if (minutes < 540) return {created: false, reason: 'before-09:00', day}
    const id = `daily:${day}:${RECIPIENT}`
    if (db.prepare('SELECT 1 FROM brief_batches WHERE id=?').get(id)) return {created: false, reason: 'already-sent', day}
    const nowIso = new Date(nowMs).toISOString()
    const data = generateBriefData(getSnapshot(), {kind: 'daily', day, nowIso})
    const created = insertBatch(data, id, nowIso)
    return {created, day, id}
  }

  function tickUrgent(getSnapshot, nowMs = Date.now()) {
    const {day} = bjDayAndMinutes(nowMs)
    // 只有今天真实日报已经送达后，才开始对“未包含在日报里的高分新线索”发增量提醒
    const dailyId = `daily:${day}:${RECIPIENT}`
    if (!db.prepare('SELECT 1 FROM brief_batches WHERE id=?').get(dailyId)) return {created: false}
    const snap = getSnapshot()
    const fresh = (snap.decisions || []).filter(d =>
      d.status === 'review' && !isExpiredDecision(d, nowMs) && ((d.score || 0) >= 90 || (Array.isArray(d.parts) && d.parts[3] === 5)) &&
      !db.prepare("SELECT 1 FROM brief_items WHERE source=? AND id=? AND version=? AND bucket='review' AND batch_id IN (SELECT id FROM brief_batches WHERE day=? AND kind IN ('daily','urgent'))").get(d.source, d.id, d.version, day)
    )
    if (!fresh.length) return {created: false}
    const nowIso = new Date(nowMs).toISOString()
    const subSnap = {decisions: fresh, rows: snap.rows, sourceStatus: snap.sourceStatus, inboxErrors: snap.inboxErrors}
    const data = generateBriefData(subSnap, {kind: 'urgent', day, nowIso})
    data.summary.headline = `今日迟到的高优先线索增量提醒 · ${fresh.length} 条（不重发整份日报）`
    data.summary.coverageText = '仅包含今日日报发出后新出现的高分/紧急线索'
    const seq = Number(db.prepare('SELECT COALESCE(MAX(seq),0)+1 AS m FROM brief_batches').get().m)
    const id = `urgent:${day}:${seq}`
    return {created: insertBatch(data, id, nowIso), id}
  }

  function createDemo(getSnapshot, simulatedTime, nowMs = Date.now()) {
    const nowIso = new Date(nowMs).toISOString()
    const {day} = bjDayAndMinutes(nowMs)
    const seq = Number(db.prepare('SELECT COALESCE(MAX(seq),0)+1 AS m FROM brief_batches').get().m)
    const id = `demo:${nowMs}:${seq}`
    const label = String(simulatedTime || '模拟次日 09:00').trim().slice(0, 40)
    const data = generateBriefData(getSnapshot(), {kind: 'demo', day, nowIso, simulatedTime: label})
    insertBatch(data, id, nowIso)
    return {id}
  }

  function get(getSnapshot, nowMs = Date.now()) {
    const snap = getSnapshot()
    const clockMs = Number.isFinite(nowMs) ? nowMs : Date.now()
    const decMap = new Map((snap.decisions || []).map(d => [JSON.stringify([d.source, d.id]), d]))
    const batches = db.prepare('SELECT * FROM brief_batches ORDER BY created_at DESC, seq DESC LIMIT 40').all()
    let unread = 0
    const result = batches.map(b => {
      const rows = db.prepare('SELECT * FROM brief_items WHERE batch_id=? ORDER BY CASE bucket WHEN \'review\' THEN 0 WHEN \'verify\' THEN 1 ELSE 2 END, COALESCE(score, ref_score, 0) DESC, action_time').all(b.id)
      let batchUnread = 0
      const items = rows.map(r => {
        const cd = decMap.get(JSON.stringify([r.source, r.id]))
        const withdrawnNow = Boolean(cd ? (cd.status === 'closed' || cd.withdrawn) : r.bucket === 'withdrawn')
        if (!r.read) batchUnread++
        return {
          source: r.source, id: r.id, version: r.version, bucket: r.bucket,
          who: r.who, what: r.what, title: r.title, why: r.why,
          score: r.score, refScore: r.ref_score,
          actionTime: r.action_time, timeLabel: r.time_label,
          owner: snap.rows?.find(x=>x.source===r.source && String(x.id)===r.id && x.version===r.version)?.owner || r.owner, nextStep: r.next_step, url: r.url, simulated: !!r.simulated,
          read: !!r.read,
          withdrawnNow: Boolean(withdrawnNow || r.bucket === 'withdrawn'),
          currentStatus: cd?.status || (r.bucket === 'withdrawn' ? 'closed' : 'removed'),
          currentVersion: cd?.version || r.version,
          canClaim: Boolean(!withdrawnNow && cd && cd.status === 'review' && !cd.frozen && !isExpiredDecision(cd, clockMs)),
        }
      })
      const batchRead = db.prepare('SELECT 1 FROM brief_batch_reads WHERE batch_id=?').get(b.id)
      if (!items.length && !batchRead) batchUnread = 1
      unread += batchUnread
      const summary = JSON.parse(b.summary)
      return {
        id: b.id, kind: b.kind, kindLabel: KIND_LABEL[b.kind] || b.kind,
        day: b.day, recipient: b.recipient, simulatedTime: b.simulated_time || null,
        state: b.state, complete: !!b.complete, summary, createdAt: b.created_at, seq: b.seq,
        unread: batchUnread, items,
      }
    })
    const all = todayTopCandidates(snap, clockMs)
    const todayTopAll = all.map(stripTopItem)
    const todayTop = all.filter(x => !x._downgraded).slice(0, 3).map(stripTopItem)
    return {unread, dailyRule: '真实任务每天 09:00（北京时间）自动投递一次到应用内销售收件箱；晚启动当天补一次；演示日切不修改系统时间。', batches: result, todayTop, todayTopAll}
  }

  function markRead({batchId, source, id, version, all} = {}, nowMs = Date.now()) {
    const nowIso = new Date(nowMs).toISOString()
    if (all) {
      db.exec('UPDATE brief_items SET read=1')
      for (const b of db.prepare('SELECT id FROM brief_batches').all()) db.prepare('INSERT OR IGNORE INTO brief_batch_reads VALUES(?,?)').run(b.id, nowIso)
    } else if (batchId) {
      if (source !== undefined && id !== undefined) {
        db.prepare('UPDATE brief_items SET read=1 WHERE batch_id=? AND source=? AND id=? AND version=?').run(batchId, source, id, Number(version))
      } else {
        db.prepare('UPDATE brief_items SET read=1 WHERE batch_id=?').run(batchId)
        db.prepare('INSERT OR IGNORE INTO brief_batch_reads VALUES(?,?)').run(batchId, nowIso)
      }
    }
  }

  return {tickDaily, tickUrgent, createDemo, get, markRead, generateBriefData}
}
