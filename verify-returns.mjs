import {merge} from './src/ledger/index.mjs'
import {parse,run} from './core.mjs'
import {readFileSync} from 'node:fs'
const a=parse(readFileSync('input/input-A.csv','utf8'))[0]
const change=(text,version=2)=>({...a,text,version,at:'2026-12-24T08:4'+(version+2)+':00+08:00'})
const later=change('补充，明早要发货，请报价。',3)
import {buildDigest} from './src/digest/index.mjs'
import {assess} from './src/judge/index.mjs'
import {profile} from './core.mjs'
import assert from 'node:assert/strict'
const failures=[],stats={}
function check(group,label,ok){
 const record=stats[group]??={pass:0,count:0}
 record.count++
 if(ok)record.pass++
 else failures.push(group+' '+label)
}
for(const [closed,texts] of [
 [true,['撤回原委托。','采购已取消。','本次不再接受新报价。','原询价作废。','这单不用报了。','本单采购已撤回。','撤回本次询价。','本次不再接受新的报价。']],
 [false,['取消加急，正常报价。','订单没有取消，请继续报价。','本次只取消加急，询价照旧。','若涨价就取消。','上周的采购已取消，今天请报价。','还没决定是否取消。']]
]){
 for(const text of texts){
  const frozen=JSON.parse(JSON.stringify([a,change(text)]))
  const r=merge(frozen,later)
  check('C02',text,closed?r.action==='stale'&&r.events.length===2:r.action==='update'&&r.events.length===3)
 }
}
for(const [expected,texts] of [
 ['verify',['自营日用品小店想在江门换一家代发仓，有团队能承接吗？','江门小店想换家代发仓，谁可以接单？','我们江门网店要换个仓发货，谁能接手？','网店准备在江门换代发仓，哪家可以接？']],
 ['negative',['我们做江门云仓，能承接网店一件代发，欢迎来问。','江门招仓库打包员，日结。','我们打算在江门开个网店，想了解仓配。','江门代发仓太慢了，烦。']]
]){
 for(const [i,text] of texts.entries()){
  const e={...a,id:'B'+i,text}, d=assess([e],profile,e.at,null)
  check('C03',text,expected==='negative'?['reject','watch'].includes(d.status):d.status===expected&&d.score===null)
 }
}
const active=assess([a],profile,a.at,null)
assert.equal(active.status,'review')
// The withdrawal must be judged by the module, not forged: a real closed decision has score null and no parts.
const closed=assess([a,change('撤回原委托。')],profile,change('').at,null)
assert.equal(closed.status,'closed')
assert.equal(closed.score,null)
assert.equal(closed.parts.length,0)
const sent=buildDigest([active],[],a.at,true).notices.map(n=>n.key)
for(const hour of ['08:40','09:00','10:05']){
 const t=a.at.replace('08:40',hour)
 const d=buildDigest([active],[],t,false)
 check('C04',hour+' 断流',d.state==='unknown'&&!d.items.length&&!d.notices.length)
 const recovered=buildDigest([active],[],t,true)
 check('C04',hour+' 补齐',recovered.items.length===1&&recovered.notices.length===1)
 const again=buildDigest([active],recovered.notices.map(n=>n.key),t,true)
 check('C04',hour+' 已读重试',!again.notices.length)
}
const interrupted=buildDigest([active,closed],sent,closed.at,false)
check('C04','已投再撤',interrupted.notices.length===1&&interrupted.notices[0].kind==='stop')
check('C04','空批',buildDigest([],[],a.at,true).state==='empty')
check('C04','未知',buildDigest([],[],a.at,false).state==='unknown')
console.log(JSON.stringify(stats))
for(const s of failures) console.log('FAIL',s)
if(failures.length)process.exitCode=1
