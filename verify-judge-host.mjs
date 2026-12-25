// 评委复现包 · 宿主层自检：在临时目录起一个真服务，用 judge-data 走一遍换数→逐条→认领→停办→复位。
// 运行（Node 24/26+）：node --permission --allow-fs-read=. --allow-fs-write=logs --allow-fs-write=runtime --allow-child-process --allow-net verify-judge-host.mjs
// 只用临时 SQLite 和回环端口，不碰正在试用的会话，不开模型。
import {spawn} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'

const cwd = fs.mkdtempSync(path.resolve('logs/judgehost-'))
for (const name of ['runtime', 'inbox', 'input', 'judge-data']) fs.mkdirSync(path.join(cwd, name))
for (const name of ['input-A.csv', 'input-B.csv']) fs.copyFileSync('input/' + name, path.join(cwd, 'input', name))
for (const name of fs.readdirSync('judge-data')) fs.copyFileSync('judge-data/' + name, path.join(cwd, 'judge-data', name))
for (const name of [
  'server.mjs', 'ai.mjs', 'core.mjs', 'src', 'node_modules/papaparse',
  'live.mjs', 'discovery.mjs', 'progress.mjs', 'reminders.mjs', 'followup.mjs',
  'briefs.mjs', 'portrait.mjs', 'tender-score.mjs', 'integration.mjs', 'connector.mjs', 'seed',
]) {
  fs.cpSync(name, path.join(cwd, name), {recursive: true})
}

let child, url, v, log = ''
const state = async () => (await fetch(url + 'state')).json()

async function start() {
  child = spawn(process.execPath, ['--permission', '--allow-fs-read=.', '--allow-fs-write=runtime', '--allow-net', 'server.mjs'],
    {cwd, windowsHide: true, env: {...process.env, RADAR_AUTO_SYNC: '0', RADAR_BRIEF_TIMER: '0'}, stdio: ['ignore', 'ignore', 'pipe']})
  child.stderr.on('data', d => { log += d })
  for (let n = 0; n < 60; n++) {
    await delay(100)
    const f = path.join(cwd, 'runtime', 'session.json')
    if (!fs.existsSync(f)) continue
    const session = JSON.parse(fs.readFileSync(f))
    if (session.pid !== child.pid) continue
    url = session.url
    v = await state()
    return
  }
  throw Error('Local startup failed:\n' + log.slice(-4000))
}
async function shutdown() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const done = once(child, 'exit')
    child.kill()
    await done
  }
}
async function change(cmd, args = {}, status = 200) {
  const r = await fetch(url + 'change', {
    method: 'POST',
    headers: {origin: new URL(url).origin, 'content-type': 'application/json'},
    body: JSON.stringify({cmd, revision: v.revision, ...args}),
  })
  const result = await r.json()
  assert.equal(r.status, status, result.error)
  if (status === 200) v = result
  else assert.deepEqual(await state(), v)
  return result
}
const load = async name => change('load', {text: fs.readFileSync(path.join(cwd, 'judge-data', name), 'utf8')})
const dec = id => v.decisions.find(d => d.id === id)
const row = id => v.rows.find(r => r.id === id)

let failed = 0
async function step(name, fn) {
  try {
    await fn()
    console.log('  ✔ ' + name)
  } catch (err) {
    failed++
    console.log('  ✘ ' + name + '\n      ' + String(err.message).split('\n')[0])
  }
}

try {
  await start()

  console.log('\n30 秒挑战：换一份没见过的 CSV，逐条看完')
  await step('换数后不预填任何结论，进度 0/N', async () => {
    await load('J1-换商家地区金额.csv')
    assert.equal(v.pos, 0)
    assert.equal(v.count, 7)
    assert.deepEqual(v.events, [])
    assert.deepEqual(v.decisions, [])
    assert.deepEqual(v.rows, [])
  })
  await step('播完 7 条：三条待审核，其余各有各的卡点', async () => {
    await change('finish')
    assert.equal(v.pos, 7)
    assert.deepEqual(v.decisions.filter(d => d.status === 'review').map(d => d.id).sort(), ['M01', 'M02', 'M05'])
    assert.equal(dec('M03').status, 'reject')
    assert.equal(dec('M06').status, 'verify')
    assert.equal(dec('M07').status, 'verify')
  })
  await step('待审核项才有认领按钮对应的可操作状态；不派发项不可认领', async () => {
    await change('act', {op: {source: '全合成回放', id: 'M03', version: 1, action: 'claim', note: ''}}, 400)
    await change('act', {op: {source: '全合成回放', id: 'M06', version: 1, action: 'claim', note: ''}}, 400)
  })
  await step('认领 M01 → 行状态 claimed，归属销售一组', async () => {
    await change('act', {op: {source: '全合成回放', id: 'M01', version: 1, action: 'claim', note: ''}})
    assert.equal(row('M01').state, 'claimed')
    assert.equal(row('M01').owner, '销售一组')
  })
  await step('重复认领同一行被拒，不重复分发', async () => {
    await change('act', {op: {source: '全合成回放', id: 'M01', version: 1, action: 'claim', note: ''}}, 400)
  })
  await step('退回 M02 → 行状态 returned，原备注保留', async () => {
    await change('act', {op: {source: '全合成回放', id: 'M02', version: 1, action: 'return', note: '先核库存'}})
    assert.equal(row('M02').state, 'returned')
    assert.equal(row('M02').note, '先核库存')
  })

  console.log('\n撤单：撤回后旧版重投不复活')
  await step('换到 J4 并播完：三条全部已撤下，日报为空但已核齐', async () => {
    await load('J4-撤回与旧版重投.csv')
    await change('finish')
    assert.deepEqual(v.decisions.map(d => d.status), ['closed', 'closed', 'closed'])
    assert.equal(v.digest.state, 'empty')
    assert.equal(v.digest.items.length, 0)
  })
  await step('已撤下的项不给认领，只给停办确认', async () => {
    await change('act', {op: {source: '全合成回放', id: 'W01', version: 3, action: 'claim', note: ''}}, 400)
    await change('act', {op: {source: '全合成回放', id: 'W01', version: 3, action: 'ack', note: ''}})
    assert.equal(row('W01').state, 'seller-stopped')
  })
  await step('停办通知按原号版本具名；表主确认只认自己那一条', async () => {
    const stops = v.digest.notices.filter(n => n.kind === 'stop')
    assert.ok(stops.length >= 3)
    await change('act', {op: {source: '全合成回放', id: 'W02', version: 2, action: 'ack', note: ''}})
    assert.equal(row('W02').state, 'seller-stopped')
    assert.equal(row('W03').state, 'awaiting-stop')
  })
  await step('销售已回执、表主未确认 → 仍是待确认，不报完成；确认后只收口这一条', async () => {
    assert.ok(v.pending.some(p => p.id === 'W02' && p.version === 2))
    await change('act', {op: {source: '全合成回放', id: 'W02', version: 2, action: 'confirm', note: ''}})
    assert.equal(row('W02').state, 'stop-confirmed')
    assert.ok(!v.pending.some(p => p.id === 'W02' && p.version === 2))
    assert.equal(row('W03').state, 'awaiting-stop')
  })

  console.log('\n一键恢复到空白试用状态')
  await step('复位 A → 进度 0/10，事件、行、操作、决定全空', async () => {
    await change('reset', {label: 'A'})
    assert.equal(v.pos, 0)
    assert.equal(v.count, 10)
    for (const k of ['events', 'rows', 'audit', 'decisions', 'pending']) assert.deepEqual(v[k], [])
    assert.doesNotMatch(JSON.stringify(v), /M01|W01|不求报价/)
  })
  await step('复位 B → 进度 0/6，同样全空', async () => {
    await change('reset', {label: 'B'})
    assert.equal(v.pos, 0)
    assert.equal(v.count, 6)
    assert.deepEqual(v.decisions, [])
  })
  await step('复位后重播仍是同样结果（不是预填标签）', async () => {
    await change('reset', {label: 'A'})
    await change('finish')
    const first = v.decisions.map(d => d.id + ':' + d.status).join(',')
    await change('reset', {label: 'A'})
    await change('finish')
    assert.equal(v.decisions.map(d => d.id + ':' + d.status).join(','), first)
  })

  console.log('\n换数入口的拒绝：坏文件整批拒收，不改当前状态')
  await step('场景不是全合成回放 → 400，状态不变', async () => {
    const head = '﻿场景,到达时间_北京时间,原号,版本,短消息\n'
    await change('load', {text: head + '真实客户,2026-12-24 09:00,Q1,1,我要求报价。\n'}, 400)
  })
  await step('列数不对 → 400，状态不变', async () => {
    await change('load', {text: 'a,b,c\n1,2,3\n'}, 400)
  })
  await step('超过 1 MiB → 400，状态不变', async () => {
    const head = '﻿场景,到达时间_北京时间,原号,版本,短消息\n'
    await change('load', {text: head + '全合成回放,2026-12-24 09:00,Q2,1,' + 't'.repeat(1048577) + '\n'}, 400)
  })
  await step('超过 250 条 → 400，状态不变', async () => {
    const head = '﻿场景,到达时间_北京时间,原号,版本,短消息\n'
    const many = Array.from({length: 251}, (_, i) => `全合成回放,2026-12-24 09:00,Q${i},1,测试正文${i}。`).join('\n')
    await change('load', {text: head + many + '\n'}, 400)
  })
  await step('过期 revision → 400，状态不变', async () => {
    await change('next', {revision: v.revision - 1}, 400)
  })

  console.log('\n收件箱：失败文件暂停认领，移出后自动恢复')
  await step('先认领一条，制造已送达的项', async () => {
    await change('reset', {label: 'A'})
    await change('next')
    await change('act', {op: {source: '全合成回放', id: 'M72', version: 1, action: 'claim', note: ''}})
    assert.equal(row('M72').state, 'claimed')
  })
  await step('投一个坏文件 → 出现警告、日报转未知、待审核被压成待核实', async () => {
    fs.writeFileSync(path.join(cwd, 'inbox', 'damaged.csv'), 'not,a,valid,row\n')
    fs.utimesSync(path.join(cwd, 'inbox', 'damaged.csv'), new Date(), new Date(Date.now() - 3500))
    await delay(3700)
    v = await state()
    assert.ok(v.warnings.length)
    assert.equal(v.digest.state, 'unknown')
    assert.equal(v.digest.items.length, 0)
  })
  await step('警告期间不许认领', async () => {
    await change('act', {op: {source: '全合成回放', id: 'M72', version: 1, action: 'claim', note: ''}}, 400)
    assert.equal(row('M72').state, 'claimed')
  })
  await step('移出坏文件 → 警告消失，日报恢复', async () => {
    fs.unlinkSync(path.join(cwd, 'inbox', 'damaged.csv'))
    await delay(3400)
    v = await state()
    assert.deepEqual(v.warnings, [])
    assert.notEqual(v.digest.state, 'unknown')
  })

  console.log('\n重启不丢状态')
  await step('重启后 state 逐字相同（含已认领的行）', async () => {
    const saved = v
    await shutdown()
    await start()
    assert.deepEqual(v, saved)
    assert.equal(row('M72').state, 'claimed')
  })

  console.log(failed === 0 ? '\n全部通过' : '\n' + failed + ' 项未通过')
  if (failed) process.exitCode = 1
} finally {
  await shutdown()
  fs.rmSync(cwd, {recursive: true, force: true})
}
