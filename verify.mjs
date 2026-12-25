import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {run,parse} from './core.mjs'
import {evaluate} from './src/quality/index.mjs'
const expected={A:'review reject reject reject reject reject review reject closed closed',B:'reject watch review verify verify reject'}
const diffs=[]
for(const k of ['A','B']){
 const text=readFileSync('input/input-'+k+'.csv','utf8')
 const events=parse(text)
 const result=run(events)
 const actual=result.frames.map(({event,d})=>({...event,status:d.status,score:d.score}))
 const want=expected[k].split(' ').map((status,i)=>({...events[i],status,score:status==='review'?100:null}))
 const diff=evaluate(actual,want)
 assert.equal(diff.missed.length+diff.extra.length,0)
 if(k==='A'){
   assert.equal(result.frames[6].action,'duplicate')
   assert.equal(result.notices.filter(n=>n.kind==='daily'&&n.id).length,1)
   assert.equal(result.decisions.filter(d=>d.status==='review').length,0)
 }
 const changed=run(events.map(e=>({...e,id:'R'+e.id})))
 assert.deepEqual(changed.frames.map(f=>f.d.status),actual.map(d=>d.status))
 console.log(k,events.length,'wrong',JSON.stringify(diff.wrong))
 diffs.push(...diff.wrong)
}
assert.equal(run([],false).digest.state,'unknown')
assert.equal(run([],true).digest.state,'empty')
if(diffs.length)process.exitCode=1
