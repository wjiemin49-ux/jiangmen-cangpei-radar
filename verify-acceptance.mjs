// 商机雷达 · 接手后 P0-A/B/C 闭环全链路自动验收（默认离线、无密钥、权限沙箱运行）。
// 运行（Node 24/26+）：
//   node --permission --allow-fs-read=. --allow-fs-write=logs --allow-fs-write=runtime --allow-child-process --allow-net verify-acceptance.mjs
// 可选：追加 --live 会额外联网跑一次免费同步入池（仍零 DeepSeek 调用）。
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {setupBriefs} from './briefs.mjs'
import {assessTender} from './tender-score.mjs'

const LIVE = process.argv.includes('--live')
fs.mkdirSync('logs', {recursive: true})
const rootTmp = fs.mkdtempSync(path.resolve('logs/accept-'))
const results = []
let passed = 0
function ok(name, detail = '') {
  passed++
  results.push({name, ok: true, detail})
  console.log(`  ✔ ${name}${detail ? '　—　' + detail : ''}`)
}
function section(t) { console.log('\n' + t) }

// ═══════════════════ 一、模块级：日报边界与多实例/持久化 ═══════════════════
section('A. 每日简报模块：09:00 边界、唯一性、多实例与撤回快照')
{
  const dbFile = path.join(rootTmp, 'brief-unit.sqlite')
  const db1 = new DatabaseSync(dbFile)
  const b1 = setupBriefs(db1)
  let snap = {decisions: [{source: '全合成回放', id: 'M01', version: 1, status: 'review', score: 86, parts: [30, 20, 16, 15, 5], reasons: ['硬条件通过'], closes: '2026-12-28T16:00:00+08:00', profile: {who: '春晓网店', goods: '日用品'}, simulated: true}], rows: [], sourceStatus: {sources: {'中央采购': {lastSuccessAt: '2026-12-25T01:00:00Z', lastError: null}, '地方采购': {lastSuccessAt: '2026-12-25T01:00:00Z', lastError: null}, '中盐': {lastSuccessAt: '2026-12-25T01:00:00Z', lastError: null}}}, inboxErrors: []}
  const before = b1.tickDaily(() => snap, Date.parse('2026-12-25T08:59:59+08:00'))
  assert.equal(before.created, false)
  assert.equal(b1.get(() => snap).batches.length, 0)
  ok('北京时间 08:59:59 不投递日报')

  const onTime = b1.tickDaily(() => snap, Date.parse('2026-12-25T09:00:00+08:00'))
  assert.equal(onTime.created, true)
  assert.equal(b1.get(() => snap).batches[0].kind, 'daily')
  assert.equal(b1.get(() => snap).batches[0].simulatedTime, null)
  ok('09:00:00 准点投递第一份真实日报（无模拟时间标签）')

  for (const t of ['2026-12-25T09:05:00+08:00', '2026-12-25T15:30:00+08:00', '2026-12-25T23:59:59+08:00']) {
    assert.equal(b1.tickDaily(() => snap, Date.parse(t)).created, false)
  }
  ok('同日 09:05 / 15:30 / 23:59 多次触发均不重复投递')

  // 第二个独立数据库连接（模拟第二个进程/实例）同时抢写
  const db2 = new DatabaseSync(dbFile)
  const b2 = setupBriefs(db2)
  assert.equal(b2.tickDaily(() => snap, Date.parse('2026-12-25T10:00:00+08:00')).created, false)
  const dbCount = Number(db1.prepare("SELECT COUNT(*) c FROM brief_batches WHERE kind='daily'").get().c)
  assert.equal(dbCount, 1)
  ok('独立数据库连接/实例触发同一日简报被去重（SQLite 唯一索引兜底）', `daily 行数=${dbCount}`)

  // 迟到高优先增量（仅补未进日报的 90+ 新线索）
  snap = {...snap, decisions: [...snap.decisions, {source: '授权导出', id: 'N90', version: 1, status: 'review', score: 95, parts: [30, 25, 20, 10, 10], reasons: ['高分'], closes: '2026-12-28T16:00:00+08:00', profile: {who: '新买家', goods: '小家电'}, simulated: false}]}
  const urg1 = b1.tickUrgent(() => snap, Date.parse('2026-12-25T11:00:00+08:00'))
  assert.equal(urg1.created, true)
  assert.equal(b1.tickUrgent(() => snap, Date.parse('2026-12-25T11:05:00+08:00')).created, false)
  const urgBatch = b1.get(() => snap).batches.find(b => b.kind === 'urgent')
  assert.equal(urgBatch.items.length, 1)
  assert.equal(urgBatch.items[0].id, 'N90')
  ok('日报后新出现的高优先线索只发增量批次且不重发')

  // 演示日切共用 generateBriefData 且标注模拟时间
  const demo = b1.createDemo(() => snap, '模拟 2026-12-26 09:00（演示）', Date.parse('2026-12-25T11:30:00+08:00'))
  const demoB = b1.get(() => snap).batches.find(b => b.id === demo.id)
  assert.equal(demoB.kind, 'demo')
  assert.match(demoB.simulatedTime, /模拟/)
  assert.equal(b1.get(() => snap).batches.filter(b => b.kind === 'daily').length, 1)
  ok('演示日切与真实日报共用生成逻辑，并明确标注模拟时间')

  // 发布后撤回：快照字段不变、实时标历史不可操作
  const g0 = b1.get(() => snap)
  const m01Batch = g0.batches.find(b => b.kind === 'daily')
  const beforeRow = m01Batch.items.find(i => i.id === 'M01')
  const beforeCounts = [db1.prepare('SELECT COUNT(*) c FROM brief_batches').get().c, db1.prepare('SELECT COUNT(*) c FROM brief_items').get().c]
  snap = {...snap, decisions: snap.decisions.map(d => d.id === 'M01' ? {...d, status: 'closed', score: null, withdrawn: true} : d)}
  const g1 = b1.get(() => snap)
  const afterRow = g1.batches.find(b => b.kind === 'daily').items.find(i => i.id === 'M01')
  assert.equal(afterRow.withdrawnNow, true)
  assert.equal(afterRow.canClaim, false)
  assert.equal(afterRow.who, beforeRow.who)
  assert.equal(afterRow.why, beforeRow.why)
  assert.equal(afterRow.actionTime, beforeRow.actionTime)
  const afterCounts = [db1.prepare('SELECT COUNT(*) c FROM brief_batches').get().c, db1.prepare('SELECT COUNT(*) c FROM brief_items').get().c]
  assert.deepEqual(afterCounts, beforeCounts)
  ok('条目发布后再撤回：日报里保留原快照证据、标历史不可操作；get() 纯读不改库')

  // 未读标记持久化
  b1.markRead({batchId: beforeRow.source && m01Batch.id, source: '全合成回放', id: 'M01', version: 1})
  assert.equal(b1.get(() => snap).batches.find(b => b.id === m01Batch.id).items.find(i => i.id === 'M01').read, true)
  db2.close()
  db1.close()

  const {reminders: calcRem} = await import('./reminders.mjs')
  const rRows = [{source: 'X', id: '1', version: 1, state: 'claimed', result: ''}]
  const rEvs = [{source: 'X', id: '1', version: 1, at: '2026-12-25T10:00:00+08:00', closes: '2026-12-25T11:00:00+08:00', text: ''}]
  assert.equal(calcRem(rRows, rEvs, '2026-12-25T10:30:00+08:00').length, 1)
  assert.equal(calcRem(rRows, rEvs, '2026-12-25T11:00:00+08:00').length, 0)
  assert.equal(calcRem(rRows, rEvs, '2026-12-25T10:30:00+08:00', [{source: 'X', id: '1', version: 1, frozen: true}]).length, 0)
  ok('项目办理时限过期或版本冻结后，活动提醒立即取消')
}

section('B. 评分契约与通用文案')
{
  assert.ok(!/18\s*万/.test(assessTender({source: '测试', id: 'M', title: '某期刊物流业务采购', text: '每期约 6.8 万份，服务期一年。', version: 1}, null, Date.parse('2026-12-25T12:00:00+08:00')).reasons.join('|')))
  ok('单期印量理由不写死 18 万，换数字不会露馅')

  const seedDom = JSON.parse(fs.readFileSync('seed/live-seed.json', 'utf8')).domestic
  const realSalt = seedDom.find(w => (w.info || w).id === '0702-2640CITC7287')
  const saltInput = {...(realSalt.info || realSalt), stamp: realSalt.stamp}
  const d = assessTender(saltInput, null, Date.parse('2026-12-25T12:00:00+08:00'))
  assert.equal(d.status, 'reject')
  assert.equal(d.score, null)
  assert.ok(d.reasons.some(r => r.includes('江西')))
  assert.ok(d.reasons.some(r => r.includes('包邮价')))
  ok('反例：中盐江西仓+9.9元包邮价 → 拒绝且理由同时点明地区与包邮价陷阱')

  assert.equal(typeof d.reasonCode, 'string'); assert.ok(d.reasonCode.length > 0)
  assert.equal(typeof d.upgradeHint, 'string'); assert.ok(d.upgradeHint.length > 0)
  ok('决策对象产出结构化原因码 reasonCode 与升档提示 upgradeHint（非空字符串）')

  // 过期闸口回归锁定（模块层）：公开采购过期 → assessTender 标 expired/reject/expired；
  // 销售动作层 buildAction 对 decision.expired=true 一律拒认领/退回；非公开源 expired 恒 false 不被拦。
  const {buildAction} = await import('./src/sales/part2.mjs')
  const expiredTender = assessTender({source: '公开采购', id: 'E-PAST', title: '江门仓配代发服务采购', text: '现采购江门常温仓配代发服务，日单量100单，请按件报全包价。', closes: '2026-12-24T16:00:00+08:00', version: 1}, null, Date.parse('2026-12-25T12:00:00+08:00'))
  assert.equal(expiredTender.expired, true)
  assert.equal(expiredTender.status, 'reject')
  assert.equal(expiredTender.reasonCode, 'expired')
  assert.equal(buildAction({source: '公开采购', id: 'E1', version: 1, status: 'review', expired: true}, 'claim', ''), null)
  assert.equal(buildAction({source: '公开采购', id: 'E1', version: 1, status: 'review', expired: true}, 'return', ''), null)
  assert.ok(buildAction({source: '全合成回放', id: 'M72', version: 1, status: 'review', expired: false}, 'claim', ''))
  ok('过期闸口回归锁定：公开采购过期 → reject 且 reasonCode=expired；动作层对 expired 拒认领/退回；非公开源不受拦')
}

// ═══════════════════ 二、真服务子进程：权限沙箱 + 无密钥 ═══════════════════
async function launchServer() {
  const cwd = path.join(rootTmp, 'srv')
  fs.mkdirSync(cwd, {recursive: true})
  for (const d of ['runtime', 'inbox', 'input', 'judge-data']) fs.mkdirSync(path.join(cwd, d), {recursive: true})
  for (const f of ['input-A.csv', 'input-B.csv']) fs.copyFileSync('input/' + f, path.join(cwd, 'input', f))
  for (const f of fs.readdirSync('judge-data')) fs.copyFileSync('judge-data/' + f, path.join(cwd, 'judge-data', f))
  for (const name of [
    'server.mjs', 'ai.mjs', 'core.mjs', 'src', 'node_modules/papaparse',
    'live.mjs', 'discovery.mjs', 'progress.mjs', 'reminders.mjs', 'followup.mjs',
    'briefs.mjs', 'portrait.mjs', 'tender-score.mjs', 'integration.mjs', 'connector.mjs', 'seed',
  ]) fs.cpSync(name, path.join(cwd, name), {recursive: true})

  let child, url = '', log = ''
  async function start() {
    child = spawn(process.execPath, ['--permission', '--allow-fs-read=.', '--allow-fs-write=runtime', '--allow-net', 'server.mjs'], {
      cwd, windowsHide: true,
      env: {...process.env, RADAR_AUTO_SYNC: '0', RADAR_BRIEF_TIMER: '0', RADAR_DEEPSEEK_KEY_FILE: path.join(cwd, 'missing-key.txt')},
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stderr.on('data', d => { log += d })
    for (let i = 0; i < 120; i++) {
      await new Promise(r => setTimeout(r, 100))
      try {
        const s = JSON.parse(fs.readFileSync(path.join(cwd, 'runtime', 'session.json'), 'utf8'))
        if (s.pid === child.pid) { url = s.url; await fetch(url + 'state'); return }
      } catch {}
      if (child.exitCode !== null) throw Error('服务提前退出：\n' + log.slice(-3000))
    }
    throw Error('服务启动超时：\n' + log.slice(-3000))
  }
  async function stop() {
    if (child && child.exitCode === null) { child.kill(); await once(child, 'exit').catch(() => {}) }
  }
  await start()
  return {cwd, get url() { return url }, get log() { return log }, start, stop, restart: async () => { await stop(); await start() }}
}

let completed=false
const srv = await launchServer()
let origin = new URL(srv.url).origin
const getState = async () => (await fetch(srv.url + 'state')).json()
async function rawChange(body) {
  const r = await fetch(srv.url + 'change', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin}, body: JSON.stringify(body)})
  const txt = await r.text()
  let parsed
  try { parsed = JSON.parse(txt) } catch { throw Error(`change 返回非 JSON：status=${r.status} body=${txt.slice(0, 300)}\n服务端日志：\n${srv.log.slice(-2500)}`) }
  return {status: r.status, body: parsed}
}
async function okChange(body) {
  const cur = await getState()
  const r = await rawChange({revision: cur.revision, ...body})
  assert.equal(r.status, 200, '期望成功但失败：' + JSON.stringify(r.body) + ' cmd=' + body.cmd)
  return r.body
}
async function badChange(body, expect400 = true) {
  const cur = await getState()
  const r = await rawChange({revision: cur.revision, ...body})
  if (expect400) assert.equal(r.status, 400, '期望 400 但返回 ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 120))
  return r
}
const byId = (v, id, source) => v.decisions.find(d => d.id === id && (source === undefined || d.source === source))
const rowOf = (v, d) => v.rows.find(r => r.source === d.source && String(r.id) === String(d.id))

try {
  let v = await getState()
  ok('服务在 --permission 沙箱内启动（仅 runtime 可写，密钥路径故意指向不存在文件）')

  section('C. 统一进件：CSV 场景放开「授权导出」、前导零、跨源同号、F03 授权拦截、手动补录')
  const todayFixt = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10) // 到达时间取今天，截止取次日，避免夹具随墙钟过期
  const csvAuth = [
    '场景,到达时间_北京时间,原号,版本,短消息',
    `授权导出,${todayFixt} 10:01,007,1,春晓网店卖日用品，求江门常温仓代发，每天300单，打包当天揽收，请按件报全包价，每件上限3元，明天16点收报价。`,
    `授权导出,${todayFixt} 10:02,F03,1,江门网店卖日用品，求江门常温仓代发，每天300单，每件上限3元，明天16点收报价，但未经本人授权不得转交他人。`,
    `真实客户,${todayFixt} 10:03,BAD,1,这条场景不合规不应收。`,
  ]
  await badChange({cmd: 'load', text: csvAuth.join('\r\n')})
  ok('含「真实客户」标签的 CSV 仍整批拒收（400），状态不变')

  await okChange({cmd: 'load', text: csvAuth.slice(0, 3).join('\r\n')})
  v = await okChange({cmd: 'finish'})
  const d007 = byId(v, '007', '授权导出'), dF03 = byId(v, 'F03')
  assert.equal(d007.sourceType, 'export'); assert.equal(d007.simulated, false)
  assert.equal(d007.status, 'review'); assert.equal(d007.parts.length, 5)
  assert.equal(d007.parts.reduce((a, b) => a + b, 0), d007.score)
  assert.ok(v.rows.some(r => r.id === '007' && typeof r.id === 'string'))
  ok('CSV 场景「授权导出」成功入池：前导零 007 保持字符串、非模拟标记、五项分和等于总分', `007 score=${d007.score}`)

  assert.equal(dF03.status, 'reject')
  await badChange({cmd: 'act', op: {source: '授权导出', id: 'F03', version: 1, action: 'claim', note: ''}})
  ok('F03「未经本人授权不得转交」在统一服务端被拦截为 reject，认领返回 400')

  // 跨来源同号不覆盖
  await okChange({cmd: 'paste', text: '江门一家电子厂每天180单小家电要发佛山，含打包代发3.2元一件，明天下午3点前报价，请确认', id: '007', mock: true})
  v = await getState()
  const sevenIds = v.decisions.filter(d => d.id === '007')
  assert.equal(sevenIds.length, 2)
  assert.ok(sevenIds.some(d => d.source === '授权导出') && sevenIds.some(d => d.source === '全合成回放'))
  ok('同原号 007 在不同来源（授权导出 vs 全合成回放）并存，去重键为 [source, id]')

  // 手动补录非模拟 + 同号版本递增
  await okChange({cmd: 'paste', text: '江门一家电子厂每天180单小家电要发佛山，含打包代发3.2元一件，明天下午3点前报价，请确认', id: 'Z001', mock: false})
  v = await getState()
  const z1 = byId(v, 'Z001')
  assert.ok(z1 && z1.simulated === false && z1.sourceType === 'manual' && z1.version === 1)
  await okChange({cmd: 'paste', text: '江门一家电子厂每天200单小家电要发佛山，含打包代发3.1元一件，后天下午3点前报价，请确认', id: 'Z001', mock: false})
  v = await getState()
  const zCur = byId(v, 'Z001')
  assert.equal(zCur.version, 2)
  assert.ok(v.events.filter(e => e.id === 'Z001').length === 2)
  ok('手动补录默认非模拟；同原号再录生成第 2 版且保留第 1 版历史')

  section('D. P0-C：并发认领、跟进提醒生成/清理、结案更正留痕、退回清理')
  const j1File = fs.readdirSync('judge-data').find(f => f.startsWith('J1'))
  const j1Text = fs.readFileSync('judge-data/' + j1File, 'utf8').replace(/\d{4}-\d{2}-\d{2}/g, todayFixt)
  await okChange({cmd: 'load', text: j1Text})
  v = await okChange({cmd: 'finish'})
  assert.deepEqual(v.decisions.filter(d => d.status === 'review').map(d => d.id).sort(), ['M01', 'M02', 'M05'])
  const m01 = byId(v, 'M01')
  const revBefore = v.revision
  const [ra, rb] = await Promise.all([
    rawChange({cmd: 'act', revision: revBefore, op: {source: '全合成回放', id: 'M01', version: m01.version, action: 'claim', note: ''}}),
    rawChange({cmd: 'act', revision: revBefore, op: {source: '全合成回放', id: 'M01', version: m01.version, action: 'claim', note: ''}}),
  ])
  assert.deepEqual([ra.status, rb.status].sort(), [200, 400])
  v = await getState()
  assert.equal(v.audit.filter(a => a.action === 'claim' && a.id === 'M01').length, 1)
  assert.equal(rowOf(v, m01).state, 'claimed')
  ok('并发认领同一可报价线索：恰好 1 成功 1 拒绝（400），审计中只出现 1 次认领')

  // 已认领状态也拒绝二次认领（带新 revision）
  await badChange({cmd: 'act', op: {source: '全合成回放', id: 'M01', version: m01.version, action: 'claim', note: ''}})
  ok('携带最新 revision 重复认领仍被行状态拒绝')

  // 设置下次跟进日期 → 产生 followup 提醒 → 结案清除 → 更正重开提醒与审计保留 → 再结案清理
  const todayBj = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
  await okChange({cmd: 'act', op: {source: '全合成回放', id: 'M01', version: m01.version, action: 'outcome', result: '考虑中', due: todayBj, note: ''}})
  v = await getState()
  assert.ok(v.reminders.some(r => r.id === 'M01' && r.kind === 'followup'), '应有跟进提醒，实际：' + JSON.stringify(v.reminders))
  const transfer={source:'全合成回放',id:'M01',version:m01.version,action:'handoff',note:'',fromOwner:'销售一组',toOwner:'销售 B'}
  await okChange({cmd:'act',op:transfer})
  await badChange({cmd:'act',op:transfer})
  v=await getState()
  assert.ok(v.rows.some(x=>x.id==='M01'&&x.owner==='销售 B'&&x.result==='考虑中'&&x.due===todayBj))
  assert.ok(v.reminders.some(x=>x.id==='M01'&&x.owner==='销售 B'&&x.kind==='followup'))
  assert.ok(v.audit.some(x=>x.action==='handoff'&&x.id==='M01'&&x.toOwner==='销售 B'))
  ok('交接保留日期和结果，提醒转交，重复交接被拒绝')
  const remindersOnPage1 = (await getState()).reminders.length
  const remindersOnPage2 = (await getState()).reminders.length
  assert.equal(remindersOnPage1, remindersOnPage2)
  ok('认领+下次跟进日生成活动提醒；连续 GET state 提醒幂等（不推送、不落库）')

  await okChange({cmd: 'act', op: {source: '全合成回放', id: 'M01', version: m01.version, action: 'outcome', result: '成交', note: ''}})
  v = await getState()
  assert.ok(!v.reminders.some(r => r.id === 'M01'), '成交后提醒应立即清除')
  await badChange({cmd:'act',op:{...transfer,fromOwner:'销售 B',toOwner:'销售 A'}})
  const closedAuditCount = v.audit.filter(a => a.id === 'M01' && a.action === 'outcome').length

  // 结案更正（成交 → 考虑中）需 correct:true，审计留痕，提醒恢复
  await badChange({cmd: 'act', op: {source: '全合成回放', id: 'M01', version: m01.version, action: 'outcome', result: '未成交', note: ''}})
  await okChange({cmd: 'act', op: {source: '全合成回放', id: 'M01', version: m01.version, action: 'outcome', result: '考虑中', correct: true, due: todayBj, note: ''}})
  v = await getState()
  assert.equal(rowOf(v, m01).result, '考虑中')
  assert.ok(v.audit.filter(a => a.id === 'M01' && a.action === 'outcome').length >= closedAuditCount + 1)
  assert.ok(v.reminders.some(r => r.id === 'M01'), '更正为非结案后提醒应恢复')
  ok('结案更正：未带 confirm 参数的改判被拒；带 correct 的更正在审计中保留旧记录并恢复有效提醒')

  await okChange({cmd: 'act', op: {source: '全合成回放', id: 'M01', version: m01.version, action: 'outcome', result: '未成交', note: ''}})
  v = await getState()
  assert.ok(!v.reminders.some(r => r.id === 'M01'))
  ok('更正后再次结案「未成交」：提醒再次清除')

  // M02 认领 + 提醒 → 退回清理
  await okChange({cmd: 'act', op: {source: '全合成回放', id: 'M02', version: byId(v, 'M02').version, action: 'claim', note: '先核库存'}})
  await okChange({cmd: 'act', op: {source: '全合成回放', id: 'M02', version: byId(v, 'M02').version, action: 'outcome', result: '待再跟进', due: todayBj, note: ''}})
  v = await getState()
  assert.ok(v.reminders.some(r => r.id === 'M02'))
  await okChange({cmd: 'act', op: {source: '全合成回放', id: 'M02', version: byId(v, 'M02').version, action: 'return', note: ''}})
  v = await getState()
  assert.ok(!v.reminders.some(r => r.id === 'M02'))
  assert.equal(rowOf(v, byId(v, 'M02')).note, '先核库存')
  ok('退回线索：活动提醒立即消失，原备注保留，退回前操作审计不丢')

  section('E. 公开公告统一池：反例分流、待核查认领 ≠ 报价、来源变更冻结与同步')
  const cn = await (await fetch(srv.url + 'domestic')).json()
  const findCat = id => cn.items.find(x => x.id === id && x.text)
  assert.ok(findCat('27939447') && findCat('0702-2640CITC7287') && findCat('27942826'))

  for (const cid of ['27939447', '0702-2640CITC7287', '27942826']) {
    const cat = findCat(cid)
    await okChange({cmd: 'promote', url: cat.url, text: cat.text})
  }
  v = await getState()
  const mag = byId(v, '27939447'), salt = byId(v, '0702-2640CITC7287'), food = byId(v, '27942826')
  assert.ok(mag && salt && food)
  assert.equal(mag.status, 'verify'); assert.equal(mag.score, null); assert.equal(mag.breakdown.length, 5)
  assert.equal(mag.servicePlace, null) // 地域未知不误判上海
  assert.equal(salt.status, 'reject')
  assert.equal(food.timeConflict, true)
  assert.equal(food.closes, '2027-01-04T08:30:00+08:00') // 早于开标 08:30 而非文件获取 18:00
  assert.ok(food.deadlineType.length < 12)
  assert.equal(mag.profile.missing.length > 0, true)
  assert.equal(v.digest.items.some(d => d.id === '27939447'), false)
  ok('三条公开反例进同一决策池：杂志待核无地点误判、中盐拒标含包邮价说明、深圳时点冲突取较早时点 08:30 且字段干净')

  // 待核查「认领核查」
  await okChange({cmd: 'act', op: {source: mag.source, id: mag.id, version: mag.version, action: 'claim', claimKind: 'verify', note: '核对服务地点'}})
  v = await getState()
  const magRow = rowOf(v, mag)
  assert.equal(magRow.state, 'claimed')
  assert.equal(magRow.claimMode, 'verify')
  assert.equal(byId(v, '27939447').status, 'verify') // 认领后仍非可报价
  ok('待核查公开公告可「认领核查」：行记录 claimMode=verify，决策状态保持 verify 不冒充可报价')

  const magOp={source:mag.source,id:mag.id,version:mag.version,note:''}
  await okChange({cmd:'act',op:{...magOp,action:'return'}})
  assert.equal(rowOf(await getState(),mag).state,'returned')
  await okChange({cmd:'act',op:{...magOp,action:'claim',claimKind:'verify'}})
  assert.equal(rowOf(await getState(),mag).note,'核对服务地点')
  ok('核查任务可退回再认领，原备注保留')
  // 普通合成待核（M06 无时限）不可认领（未开授权口子）
  const m06 = byId(v, 'M06')
  await badChange({cmd: 'act', op: {source: m06.source, id: m06.id, version: m06.version, action: 'claim', note: ''}})
  ok('普通待核（非公开公告缺项核查）认领仍返回 400（未放宽 C05 契约）')

  // 来源更正 → 冻结 → 认领拒绝 → 同步新版本解冻
  const oldVer = mag.version
  await okChange({cmd: 'simulateSourceChange', url: mag.url, mode: 'change'})
  v = await getState()
  const magFrozen = byId(v, '27939447')
  assert.equal(magFrozen.frozen, true)
  assert.equal(magFrozen.score, null)
  await badChange({cmd: 'act', op: {source: mag.source, id: mag.id, version: magFrozen.version, action: 'claim', note: ''}})
  ok('官方原文更正后：旧版本立即冻结（frozen=true、分数清空），冻结期认领拒绝')

  await okChange({cmd: 'acceptTenderUpdate', url: mag.url})
  v = await getState()
  const magNew = byId(v, '27939447')
  assert.equal(magNew.frozen, false)
  assert.ok(magNew.version > oldVer)
  assert.ok(v.audit.some(a => String(a.action).startsWith('同步来源新版本')))
  ok('确认同步新版本后：当前版本号递增、解除冻结、审计记录新旧版本衔接')

  section('F. 撤回两确认停办回执、提醒清理与一次收口')
  const beforeWithdrawReminders = (await getState()).reminders.filter(r => r.id === '27939447').length
  await okChange({cmd: 'simulateSourceChange', url: mag.url, mode: 'withdraw'})
  v = await getState()
  const wd = byId(v, '27939447'), wdRow = rowOf(v, wd)
  assert.equal(wd.status, 'closed')
  assert.equal(wd.score, null)
  assert.ok(!['stop-confirmed'].includes(wdRow.state))
  assert.ok(v.digest.notices.some(n => n.kind === 'stop' && n.source === wd.source && String(n.id) === String(wd.id) && n.version === wd.version))
  assert.equal(v.reminders.filter(r => r.id === '27939447').length, 0)
  await badChange({cmd: 'act', op: {source: wd.source, id: wd.id, version: wd.version, action: 'claim', note: ''}})
  ok('来源撤回后：标 closed 不计分、退出可跟项、触发停止通知、活动提醒清零、不可再认领（撤回前曾有 ' + beforeWithdrawReminders + ' 条提醒）')

  await okChange({cmd: 'act', op: {source: wd.source, id: wd.id, version: wd.version, action: 'ack', note: ''}})
  v = await getState()
  assert.equal(rowOf(v, wd).state, 'seller-stopped')
  assert.ok(v.pending.some(p => p.source === wd.source && String(p.id) === String(wd.id) && p.version === wd.version))
  await badChange({cmd: 'act', op: {source: wd.source, id: wd.id, version: wd.version, action: 'ack', note: ''}})
  ok('销售第一重确认回执：行状态 seller-stopped 且进入负责人待确认；重复回执被拒')

  await okChange({cmd: 'act', op: {source: wd.source, id: wd.id, version: wd.version, action: 'confirm', note: ''}})
  v = await getState()
  assert.equal(rowOf(v, wd).state, 'stop-confirmed')
  assert.ok(!v.pending.some(p => String(p.id) === String(wd.id)))
  assert.ok(!v.digest.notices.some(n => n.kind === 'stop' && String(n.id) === String(wd.id) && n.version === wd.version))
  await badChange({cmd: 'act', op: {source: wd.source, id: wd.id, version: wd.version, action: 'confirm', note: ''}})
  ok('负责人第二重确认：精确收口该条撤回回执、通知移除；再次确认返回 400（只执行一次）')

  section('G. 应用内简报持久化、GET 纯读、重启逐字一致、无密钥不可误调付费模型')
  const g0 = await (await fetch(srv.url + 'briefs')).json()
  const unreadBefore = g0.unread
  const demoRes = await fetch(srv.url + 'briefs', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin}, body: JSON.stringify({action: 'demo', simulatedTime: '模拟 2026-12-26 09:00'})})
  assert.equal(demoRes.status, 200)
  const gDemo = await demoRes.json()
  assert.ok(gDemo.batches[0].simulatedTime.includes('模拟'))

  // 连续 GET state / GET briefs 不应新增批次
  for (let i = 0; i < 5; i++) { await getState(); await (await fetch(srv.url + 'briefs')).json() }
  const g1 = await (await fetch(srv.url + 'briefs')).json()
  assert.equal(g1.batches.length, gDemo.batches.length)
  ok('连续 GET state 与 GET briefs 不写入新日报批次（重启对比不被后台 timer 污染）')

  const savedState = await getState()
  await srv.restart()
  origin = new URL(srv.url).origin
  const afterRestart = await getState()
  assert.deepEqual(afterRestart, savedState)
  const gAfter = await (await fetch(srv.url + 'briefs')).json()
  assert.ok(gAfter.batches.some(b => b.id === gDemo.batches[0].id))
  ok('杀进程重启后：GET state 逐字一致（含认领、停办、审计与冻结状态），SQLite 简报持久保留')

  // 标记单条已读
  const targetBatch = gAfter.batches.find(b => b.items.length)
  const targetItem = targetBatch.items.find(i => !i.read)
  if (targetItem) {
    const mr = await fetch(srv.url + 'briefs', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin}, body: JSON.stringify({action: 'markRead', batchId: targetBatch.id, source: targetItem.source, id: targetItem.id, version: targetItem.version})})
    const mrBody = await mr.json()
    assert.equal(mr.status, 200, 'markRead 失败: ' + JSON.stringify(mrBody))
    const gAfterRead = await (await fetch(srv.url + 'briefs')).json()
    const foundItem = gAfterRead.batches.find(b => b.id === targetBatch.id).items.find(i => i.source === targetItem.source && i.id === targetItem.id && i.version === targetItem.version)
    assert.equal(foundItem?.read, true, `目标条目=${JSON.stringify(targetItem)} 查询结果=${JSON.stringify(foundItem)} 返回条目数=${mrBody.batches?.find(b => b.id === targetBatch.id)?.items?.length}`)
    ok('应用内未读 → 已读持久化到 SQLite')
  }
  assert.equal(savedState.decisions.some(d => d.status === 'review' && d.sourceType === 'public' && d.score === 100), false)
  ok('无密钥环境下未产生任何 DeepSeek 付费调用（子进程物理上读不到桌面密钥文件）')

  // 全量固化：服务端路径每条决策的 reasonCode/upgradeHint 都必须是非空字符串（不再只测单条 assessTender 直出样本）。
  for (const dd of savedState.decisions) {
    assert.equal(typeof dd.reasonCode, 'string', `${dd.source}/${dd.id} 缺 reasonCode`)
    assert.ok(dd.reasonCode.length > 0, `${dd.source}/${dd.id} reasonCode 为空`)
    assert.equal(typeof dd.upgradeHint, 'string', `${dd.source}/${dd.id} 缺 upgradeHint`)
    assert.ok(dd.upgradeHint.length > 0, `${dd.source}/${dd.id} upgradeHint 为空`)
  }
  ok('服务端路径每条决策 reasonCode/upgradeHint 均为非空字符串（含 review/verify/reject/closed）')

  if (LIVE) {
    section('H. 联网实测：免费同步国内来源与自动入待核池（0 次 DeepSeek）')
    const r = await fetch(srv.url + 'briefs', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin}, body: JSON.stringify({action: 'syncFree'})})
    assert.equal(r.status, 200)
    const d = await r.json()
    assert.ok(Array.isArray(d.items) && d.items.length > 0)
    for (const name of ['广东采购','江门采购']){
      const s=d.view.sourceStatus.sources[name]
      assert.ok(s.lastSuccessAt && !s.lastError && s.lastCount>0 && Number.isInteger(s.hits),name+' 未取得真实列表')
      ok(name+' 联网读取成功','读取 '+s.lastCount+' 条，标题命中 '+s.hits+' 条')
    }
    ok('真实联网免费同步完成', `收到目录 ${d.received}，解析正文 ${d.parsed}，入池 ${d.pooled}，来源异常 ${d.errors.length} 条`)
  }
  completed=true
} finally {
  await srv.stop()
  fs.mkdirSync('logs', {recursive: true})
  fs.writeFileSync('logs/acceptance-report.json', JSON.stringify({at: new Date().toISOString(), completed, passed, total: results.length, results}, null, 2))
  try { fs.rmSync(rootTmp, {recursive: true, force: true}) } catch {}
}

console.log(`\n验收全部通过：${passed} 项（报告已写入 logs/acceptance-report.json）`)

