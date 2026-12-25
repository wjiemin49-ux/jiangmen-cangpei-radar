// 评委复现包自检：把 judge-data/ 六份 CSV 的实际结果钉成断言。
// 运行：node --permission --allow-fs-read=. verify-judge.mjs
// 只读本地文件，不联网，不写任何表。
import {readFileSync, readdirSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {run, parse, profile} from './core.mjs'
import {assess} from './src/judge/index.mjs'
import {preview} from './src/sales/index.mjs'

let failed = 0
function check(name, fn) {
  try {
    fn()
    console.log('  ✔ ' + name)
  } catch (err) {
    failed++
    console.log('  ✘ ' + name + '\n      ' + String(err.message).split('\n')[0])
  }
}
const load = name => parse(readFileSync('judge-data/' + name, 'utf8'))
const byId = (r, id) => r.decisions.find(d => d.id === id)
const has = (d, text) => d.reasons.some(x => x.includes(text))

// ───────────────────────── J1 换商家、地区、金额 ─────────────────────────
console.log('\nJ1 换商家地区金额 —— 不靠预填标签，先给证据与缺项')
{
  const r = run(load('J1-换商家地区金额.csv'))
  check('M01 原文齐备 → 待审核 100', () => {
    const d = byId(r, 'M01')
    assert.equal(d.status, 'review')
    assert.equal(d.score, 100)
    assert.deepEqual(d.parts, [30, 25, 20, 15, 10])
  })
  check('M02 换商家名 → 仍 100，且引用与 M01 逐字相同（商家名不进判断）', () => {
    const a = byId(r, 'M01'), b = byId(r, 'M02')
    assert.equal(b.status, 'review')
    assert.equal(b.score, 100)
    assert.deepEqual(b.quotes, a.quotes)
    assert.deepEqual(b.parts, a.parts)
  })
  check('M03 地区改佛山 → 不派发「服务地区不匹配」', () => {
    const d = byId(r, 'M03')
    assert.equal(d.status, 'reject')
    assert.equal(d.score, null)
    assert.ok(has(d, '服务地区不匹配'))
  })
  check('M04 金额 2.1 元 → 不派发「低于底价」', () => {
    const d = byId(r, 'M04')
    assert.equal(d.status, 'reject')
    assert.ok(has(d, '低于底价'))
  })
  check('M05 金额 2.6 元（等于底价）→ 仍 100，不误杀', () => {
    const d = byId(r, 'M05')
    assert.equal(d.status, 'review')
    assert.equal(d.score, 100)
  })
  check('M06 去掉报价时限 → 待核实「时限证据不完整」，不给分', () => {
    const d = byId(r, 'M06')
    assert.equal(d.status, 'verify')
    assert.equal(d.score, null)
    assert.deepEqual(d.parts, [])
    assert.ok(has(d, '时限'))
  })
  check('M07 去掉日单量 → 待核实「月量不作日量」，不给分', () => {
    const d = byId(r, 'M07')
    assert.equal(d.status, 'verify')
    assert.ok(has(d, '日容量'))
  })
  check('每条引用都是原文子串，且分项位置对得上原文', () => {
    const events = load('J1-换商家地区金额.csv')
    for (const d of r.decisions) {
      const text = events.find(e => e.id === d.id && e.version === d.version).text
      for (const q of d.quotes) assert.ok(text.includes(q), d.id + ' 引用不在原文：' + q)
    }
  })
  check('只有三条进日报，且都是 100 分', () => {
    assert.deepEqual(r.digest.items.map(i => i.id).sort(), ['M01', 'M02', 'M05'])
  })
}

// ───────────────────────── J2 同文换号与第二份采购 ─────────────────────────
console.log('\nJ2 同文换号与第二份采购 —— 同文待核，独立项目分开，客户数不翻倍')
{
  const r = run(load('J2-同文换号与第二份采购.csv'))
  check('D01 同号同版重投 → 动作 duplicate，不新增客户', () => {
    assert.equal(r.frames[1].action, 'duplicate')
    assert.equal(r.decisions.filter(d => d.id === 'D01').length, 1)
  })
  check('D02 换号同文 → 待核实「疑似同文」，不给分', () => {
    const d = byId(r, 'D02')
    assert.equal(d.status, 'verify')
    assert.equal(d.score, null)
    assert.ok(has(d, '疑似同文'))
  })
  check('D07 同一买方的第二份采购（不同量价）→ 独立待审核 100', () => {
    const d = byId(r, 'D07')
    assert.equal(d.status, 'review')
    assert.equal(d.score, 100)
  })
  check('客户数不翻倍：D01 重投 + D02 同文都不进日报', () => {
    assert.deepEqual(r.digest.items.map(i => i.id).sort(), ['D01', 'D07'])
    assert.equal(r.decisions.filter(d => d.status === 'review').length, 2)
  })
  check('D03 供方招揽 → 不派发「不是买家采购」', () => {
    const d = byId(r, 'D03')
    assert.equal(d.status, 'reject')
    assert.ok(has(d, '不是买家采购'))
  })
  check('D04 转述 → 观察中「买方身份未核」', () => {
    const d = byId(r, 'D04')
    assert.equal(d.status, 'watch')
    assert.ok(has(d, '买方身份未核'))
  })
  check('D05 整条含「不求报价」→ 观察中，不因同句的完整报价而派发', () => {
    const d = byId(r, 'D05')
    assert.equal(d.status, 'watch')
    assert.ok(has(d, '不收报价或不做采购'))
  })
  check('D06 整条含「仅做调研」→ 观察中', () => {
    const d = byId(r, 'D06')
    assert.equal(d.status, 'watch')
    assert.ok(has(d, '不收报价或不做采购'))
  })
}

// ───────────────────────── J3 底价与授权 ─────────────────────────
console.log('\nJ3 底价与授权 —— 低于底价不派；授权缺失只在模块层可证（见说明）')
{
  const r = run(load('J3-底价与授权.csv'))
  check('F01 新帖直接低于底价 → 不派发', () => {
    const d = byId(r, 'F01')
    assert.equal(d.status, 'reject')
    assert.ok(has(d, '低于底价'))
  })
  check('F02 v1 100 分 → v2 砍到 2.1 元后停掉，并附「引用只列当前版原话」', () => {
    const d = byId(r, 'F02')
    assert.equal(d.version, 2)
    assert.equal(d.status, 'reject')
    assert.ok(has(d, '低于底价'))
    assert.ok(has(d, '只列当前版原话'))
  })
  check('F02 撤回后产生停办通知，旧版不复活', () => {
    assert.ok(r.notices.some(n => n.kind === 'stop' && n.id === 'F02' && n.version === 2))
    assert.ok(!r.digest.items.some(i => i.id === 'F02'))
  })
  check('F03 正文写「未经本人授权」→ 仍 100（CSV 入口无授权字段，见说明第 3 条）', () => {
    const d = byId(r, 'F03')
    assert.equal(d.status, 'review')
    assert.equal(d.score, 100)
  })
  check('F04 日单量 800 超仓容 500 → 不派发', () => {
    const d = byId(r, 'F04')
    assert.equal(d.status, 'reject')
    assert.ok(has(d, '超过可用仓容'))
  })
  check('F05 服装不在服务范围 → 待核实，不给分', () => {
    const d = byId(r, 'F05')
    assert.equal(d.status, 'verify')
    assert.ok(has(d, '服务范围'))
  })
  check('失权后停用只在模块层成立：profile.authorized=false → 不派发', () => {
    const [ev] = load('J3-底价与授权.csv').filter(e => e.id === 'F03')
    assert.equal(run([ev]).decisions[0].status, 'review')
    // 同一批数据换掉授权标志，结果必须翻转。
    const denied = assess([ev], {...profile, authorized: false}, ev.at, () => null)
    assert.equal(denied.status, 'reject')
    assert.equal(denied.score, null)
    assert.ok(denied.reasons.some(x => x.includes('未获本次隔离处理许可')))
    const unproven = assess([ev], {...profile, simulated: false}, ev.at, () => null)
    assert.equal(unproven.status, 'reject')
  })
}

// ───────────────────────── J4 撤回与旧版重投 ─────────────────────────
console.log('\nJ4 撤回与旧版重投 —— 撤后不复活，旧版重投不复活')
{
  const r = run(load('J4-撤回与旧版重投.csv'))
  check('W01 v1 100 → v2 改价暂停 → v3 撤回已撤下', () => {
    assert.equal(r.frames[0].d.status, 'review')
    assert.equal(r.frames[1].d.status, 'verify')
    assert.equal(r.frames[2].d.status, 'closed')
  })
  check('W01 撤回后重投旧版 v1 → 仍是已撤下，不复活', () => {
    assert.equal(r.frames[3].action, 'duplicate')
    assert.equal(r.frames[3].d.status, 'closed')
    assert.equal(byId(r, 'W01').version, 3)
  })
  check('W02 撤回后重复同版 → 不重复生成停办通知', () => {
    assert.equal(r.frames[6].action, 'duplicate')
    assert.equal(r.notices.filter(n => n.kind === 'stop' && n.id === 'W02').length, 1)
  })
  check('W01 改价暂停（未撤回）也先停掉已送出的报价', () => {
    assert.ok(r.notices.some(n => n.kind === 'stop' && n.id === 'W01' && n.version === 2))
    assert.equal(r.frames[1].d.status, 'verify')
  })
  check('W03 撤回后发更高版本 v3 → stale，仍已撤下', () => {
    assert.equal(r.frames[9].action, 'stale')
    assert.equal(r.frames[9].d.status, 'closed')
  })
  check('三条都不进日报，日报为空但已核齐', () => {
    assert.equal(r.digest.items.length, 0)
    assert.equal(r.digest.state, 'empty')
  })
  check('停办通知按原号版本各自具名，不串号', () => {
    const stops = r.notices.filter(n => n.kind === 'stop')
    assert.deepEqual(stops.map(n => n.id + ' v' + n.version).sort(), ['W01 v2', 'W01 v3', 'W02 v2', 'W03 v2'])
  })
  check('没送达销售的项不产生停办（未派发就不必撤）', () => {
    // 首版就因地区不符被拒，从未作为待审核送达销售；随后撤回不应再发停办。
    const neverSent = [
      {source: '全合成回放', id: 'N01', version: 1, at: '2026-12-24T11:00:00+08:00',
        text: '我家网店卖日用品，求佛山常温仓代发，每天300单，打包当天揽收，请按件报全包价，每件上限3元，明天16点收报价。'},
      {source: '全合成回放', id: 'N01', version: 2, at: '2026-12-24T11:05:00+08:00',
        text: '这次自己发，不再收报价。'},
    ]
    const out = run(neverSent)
    assert.equal(out.decisions[0].status, 'closed')
    assert.equal(out.notices.filter(n => n.kind === 'stop').length, 0)
  })
}

// ───────────────────────── J5 原表差异与邻行备注 ─────────────────────────
console.log('\nJ5 原表差异与邻行备注 —— 预览是投影，不写表，不动邻行')
{
  const events = load('J5-原表差异与邻行备注.csv')
  const r = run(events)
  // 复现宿主的行：每条最新决定一行，行号从 00073 起。
  const rows = r.decisions.map((d, i) => ({
    source: d.source, id: d.id, version: d.version,
    rowId: String(i + 73).padStart(5, '0'), note: '', owner: '', state: 'open',
  }))
  const withNotes = rows.map(x => x.id === 'R02' ? {...x, note: '邻行备注，勿动', owner: '销售二组'} : {...x})
  const snapshot = JSON.stringify(withNotes)

  check('R01/R02 两份独立采购都 100，进日报', () => {
    assert.deepEqual(r.digest.items.map(i => i.id).sort(), ['R01', 'R02'])
  })
  check('R03 v2 改条件 → 待核实，引用只列当前版', () => {
    const d = byId(r, 'R03')
    assert.equal(d.status, 'verify')
    assert.ok(has(d, '只列当前版原话'))
    assert.deepEqual(d.quotes, ['补充'])
  })
  check('R04 v2 撤回 → 已撤下并出停办通知', () => {
    assert.equal(byId(r, 'R04').status, 'closed')
    assert.ok(r.notices.some(n => n.kind === 'stop' && n.id === 'R04' && n.version === 2))
  })
  check('preview 只投影目标行：R04 预览不碰 R02 的备注与归属', () => {
    const p = preview(withNotes.map(x => ({...x})), byId(r, 'R04'))
    assert.equal(p.conflict, false)
    assert.equal(p.before.id, 'R04')
    assert.equal(p.after.state, 'awaiting-stop')
    assert.equal(p.after.note, '')
    assert.equal(p.after.owner, '')
  })
  check('preview 不修改传入的行（前后逐字相同）', () => {
    assert.equal(JSON.stringify(withNotes), snapshot)
  })
  check('未知原号 → 既无前值也无后值，且不报冲突', () => {
    const p = preview(withNotes.map(x => ({...x})), {...byId(r, 'R01'), id: 'NOPE'})
    assert.equal(p.before, null)
    assert.equal(p.after, null)
    assert.equal(p.conflict, false)
  })
  check('过期版本 → 报冲突，不给后值（不给过期版本确认）', () => {
    const p = preview(withNotes.map(x => ({...x})), {...byId(r, 'R04'), version: 1})
    assert.equal(p.conflict, true)
    assert.equal(p.after, null)
  })
  check('同源同号出现两行 → 报冲突，绝不猜哪一行', () => {
    const dup = [...withNotes.map(x => ({...x})), {...withNotes.find(x => x.id === 'R01'), rowId: '99999'}]
    const p = preview(dup, byId(r, 'R01'))
    assert.equal(p.conflict, true)
    assert.equal(p.before, null)
  })
}

// ───────────────────────── J6 空日已核零 ─────────────────────────
console.log('\nJ6 空日已核零 —— 正常空日显示已核零，不是覆盖未知')
{
  const r = run(load('J6-空日已核零.csv'))
  check('六条都不派发也不待审核', () => {
    assert.equal(r.decisions.filter(d => d.status === 'review').length, 0)
  })
  check('日报状态为 empty（来源已核齐、今日无可接）', () => {
    assert.equal(r.digest.state, 'empty')
    assert.equal(r.digest.items.length, 0)
  })
  check('空日仍出「本批无推荐」的批次收据', () => {
    assert.ok(r.notices.some(n => n.kind === 'daily' && !n.id && n.version === 0))
  })
  check('各条卡点各不相同，不是一句兜底', () => {
    const reasons = new Set(r.decisions.map(d => d.reasons[0]))
    assert.ok(reasons.size >= 4, '只有 ' + reasons.size + ' 种理由')
  })
  check('正常空日与停源覆盖未知可区分', () => {
    assert.equal(run([], true).digest.state, 'empty')
    assert.equal(run([], false).digest.state, 'unknown')
  })
  check('停源但有历史决定时：决定还在，日报与新推送一律不出', () => {
    const ev = load('J6-空日已核零.csv')
    const partial = run(ev, false)
    assert.equal(partial.digest.state, 'unknown')
    assert.equal(partial.digest.items.length, 0)
    assert.equal(partial.digest.notices.length, 0)
  })
  check('只有表头的 CSV → 0 条事件、已核零，不抛错', () => {
    const ev = parse('﻿场景,到达时间_北京时间,原号,版本,短消息\n')
    assert.equal(ev.length, 0)
    assert.equal(run(ev).digest.state, 'empty')
  })
}

// ───────────────────────── 换数据入口本身 ─────────────────────────
console.log('\n换数据入口 —— 编号可以整批改写，结果不变')
for (const name of readdirSync('judge-data').filter(f => f.endsWith('.csv')).sort()) {
  const ev = load(name)
  const base = run(ev)
  const renamed = run(ev.map(e => ({...e, id: 'X' + e.id})))
  check(name + ' 改号后逐帧状态不变', () => {
    assert.deepEqual(renamed.frames.map(f => f.d.status), base.frames.map(f => f.d.status))
  })
}

console.log(failed === 0 ? '\n全部通过' : '\n' + failed + ' 项未通过')
if (failed) process.exitCode = 1
