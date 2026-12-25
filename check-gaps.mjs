import { readFileSync } from 'node:fs'
import { parse,run } from './core.mjs'
import { buildDigest } from './src/digest/index.mjs'
import { merge } from './src/ledger/index.mjs'

const first = parse(readFileSync('input/input-A.csv','utf8'))[0]
const later = {...first,version:3,at:'2026-12-24T09:10:00+08:00'}
const failures = []
for (const text of ['本店确认终止本次代发询价。','本次仓配询价不成立了，这一单从现在起不要再递报价。','这笔询价目前已经撤销，停止提交后续报价。','本店确认只取消加急，询价照旧。']) {
  const change = {...first,text,version:2,at:'2026-12-24T09:01:00+08:00'}
  const persisted = JSON.parse(JSON.stringify(merge([first],change).events))
  const action = merge(persisted,later).action
  const result = run([first,change,later])
  const states = result.frames.map(frame=>frame.d.status)
  const expected = text.includes('只取消') ? 'update' : 'stale'
  const passed = action===expected && (expected==='update' ? !states.includes('closed') : states.slice(1).every(status=>status==='closed'))
  console.log(JSON.stringify({text,expected,action,states,notices:result.notices.map(notice=>[notice.kind,notice.version]),passed}))
  if(!passed) failures.push('T07-102/103')
}
const active=run([first]).decisions[0]
for(const field of ['none','score','parts','quotes','source']){
  const decision = {...active}
  if(field!=='none') delete decision[field]
  const digest=buildDigest([decision],[],'2026-12-24T09:00:00+08:00',true)
  const notices=digest.notices.map(notice=>notice.kind)
  const passed=field==='none' ? digest.items.length===1 && notices.includes('daily') : !digest.items.length && !notices.length && digest.state==='unknown'
  console.log(JSON.stringify({field,state:digest.state,items:digest.items.length,notices,passed}))
  if(!passed) failures.push('T07-104')
}
if(failures.length) process.exitCode=1
