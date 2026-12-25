import {merge} from './src/ledger/index.mjs'
import {parse,run} from './core.mjs'
import {readFileSync} from 'node:fs'
const a=parse(readFileSync('input/input-A.csv','utf8'))[0]
const change=(text,version=2)=>({...a,text,version,at:'2026-12-24T08:4'+(version+2)+':00+08:00'})
const later=change('补充，明早要发货，请报价。',3)

const tests=[]
for(const text of ['撤回原委托。','采购已取消。','本次不再接受新报价。','原询价作废。','这单不用报了。']){
 const r=run([a,change(text),later])
 tests.push([text,r.frames[2].action==='stale'&&r.decisions[0].status==='closed'&&r.notices.filter(n=>n.kind==='stop').length===1])
}
for(const text of ['如果采购已取消，我们会另行通知。','订单没有取消，请继续报价。','本次只取消加急，询价照旧。']){
 const r=run([a,change(text),later])
 tests.push([text,r.frames[2].action==='update'&&r.frames.slice(1).every(f=>f.d.status!=='closed')])
}
for(const text of ['江门网店换个代发仓，哪家能做？','江门小店想换代发仓，谁能接？','江门小店想换一家代发仓，谁能接？']){
 const r=run([{...a,id:'A876',text}])
 tests.push([text,r.decisions[0].status==='verify'&&r.decisions[0].score===null&&!r.notices.length])
}
for(const [text,ok] of tests)if(!ok)console.log('FAIL',text)
console.log('PASS',tests.filter(t=>t[1]).length,'/',tests.length)
if(!tests.every(t=>t[1]))process.exitCode=1
