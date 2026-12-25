// Run from product root. Fresh SQLite and loopback only. No AI worker or customer files.
import {spawn} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
const cwd=fs.mkdtempSync(path.resolve('logs/window-'))
for(const name of ['runtime','inbox','input'])fs.mkdirSync(path.join(cwd,name))
for(const name of ['input-A.csv','input-B.csv'])fs.copyFileSync('input/'+name,path.join(cwd,'input',name))
for(const name of ['server.mjs','ai.mjs','core.mjs','src','node_modules/papaparse','live.mjs','discovery.mjs','progress.mjs','reminders.mjs','followup.mjs','briefs.mjs','portrait.mjs','tender-score.mjs','integration.mjs','connector.mjs','seed'])fs.cpSync(name,path.join(cwd,name),{recursive:true})
const [header,first]=fs.readFileSync('input/input-A.csv','utf8').split(/\r?\n/)
const custom=first.replace('08:40','09:00').replace('M72','W001')
const stop='全合成回放,2026-12-24 10:30,W001,2,这次自己发，不再收报价。'
const batch=(...lines)=>[header,...lines,''].join('\r\n')
let child,url,v,log=''
async function state(){return (await fetch(url+'state')).json()}
async function start(){
 child=spawn(process.execPath,['--permission','--allow-fs-read=.','--allow-fs-write=runtime','--allow-net','server.mjs'],{cwd,windowsHide:true,env:{...process.env,RADAR_AUTO_SYNC:'0',RADAR_BRIEF_TIMER:'0'},stdio:['ignore','ignore','pipe']})
 child.stderr.on('data',d=>{log+=d})
 for(let n=0;n<60;n++){
  await delay(100)
  const f=path.join(cwd,'runtime','session.json')
  if(!fs.existsSync(f))continue
  const session=JSON.parse(fs.readFileSync(f))
  if(session.pid!==child.pid)continue
  url=session.url;v=await state();return
 }
 throw Error('Local startup failed')
}
async function shutdown(){
 if(child&&child.exitCode===null&&child.signalCode===null){const done=once(child,'exit'); child.kill();await done}
}
async function change(cmd,args={},status=200){
 const r=await fetch(url+'change',{method:'POST',headers:{origin:new URL(url).origin,'content-type':'application/json'},body:JSON.stringify({cmd,revision:v.revision,...args})})
 const result=await r.json()
 assert.equal(r.status,status,result.error)
 if(status===200)v=result
 else assert.deepEqual(await state(),v)
}
function drop(name,text){
 const f=path.join(cwd,'inbox',name+'.csv')
 fs.writeFileSync(f,text)
 fs.utimesSync(f, new Date(),new Date(Date.now()-3500))
}
try{
 await start()
 for(const label of ['A','B']){
  await change('reset',{label})
  assert.equal(v.pos,0)
  const messages=fs.readFileSync('input/input-'+label+'.csv','utf8').trim().split(/\r?\n/).slice(1)
  assert.equal(v.count,messages.length)
  for(let n=0;n<messages.length;n++){
   const future=messages[n].split(',').slice(4).join(',')
   if(!v.events.some(e=>e.text===future))assert.ok(!JSON.stringify(v).includes(future))
   await change('next')
   assert.equal(v.events.length,n+1)
   assert.equal(v.events[n].text,future)
   assert.equal(v.ai.length,n+1)
  }
 }
 console.log('PASS A and B 16 arrival steps, no fixtures present')
 await change('load',{text:batch(stop,custom)})
 assert.equal(v.pos,0);assert.equal(v.count,2);assert.equal(v.events.length,0)
 assert.doesNotMatch(JSON.stringify(v),/W001|不再收报价/)
 await change('next')
 assert.equal(v.events.length,1);assert.equal(v.events[0].id,'W001')
 assert.equal(v.decisions[0].status,'review');assert.ok(v.decisions[0].score>0)
 assert.doesNotMatch(JSON.stringify(v),/不再收报价|10:30/)
 await change('load',{text:batch(custom,stop.replace('2026-12-24','2027-02-29'))},400)
 await change('load',{text:batch(custom,stop.replace('全合成回放','其他'))},400)
 await change('load',{text:batch(custom,'t'.repeat(1048577))},400)
 await change('next',{revision:v.revision-1},400)
 console.log('PASS cutoff, sort, four atomic rejections')
 await change('next')
 assert.equal(v.events[1].version,2);assert.equal(v.decisions.at(-1).status,'closed');assert.equal(v.rows[0].state,'awaiting-stop')
 await change('reset',{label:'A'})
 for(const k of ['events','rows','audit','decisions','pending','ai'])assert.deepEqual(v[k],[])
 assert.equal(v.pos,0);assert.doesNotMatch(JSON.stringify(v),/W001/)
 console.log('PASS revoke, reset')
 drop('future',batch(custom))
 drop('before',batch(custom.replace('09:00','08:30').replace('W001','BEFORE')))
 await delay(3700);v=await state()
 assert.match(log,/future.csv 已有更早的待播消息/)
 assert.deepEqual(v.events.map(e=>e.id),['BEFORE'])
 assert.equal(v.audit.length,1)
 assert.equal(v.warnings.length,1)
 assert.equal(v.digest.state,'unknown');assert.equal(v.digest.items.length,0)
 assert.equal(v.digest.notices.length,0);assert.equal(v.decisions[0].status,'verify')
 await change('act',{op:{source:'全合成回放',id:'BEFORE',version:1,action:'claim',note:''}},400)
 const saved=v
 await shutdown();await start();assert.deepEqual(v,saved)
 await delay(3700);assert.deepEqual(await state(),saved)
 await change('next');assert.equal(v.events[1].id,'M72')
 fs.unlinkSync(path.join(cwd,'inbox/future.csv'))
 await delay(3400);v=await state()
 assert.deepEqual(v.warnings,[]);assert.ok(v.digest.notices.some(n=>n.kind==='urgent'))
 console.log('PASS inbox clock, restart, persisted dedup, resume, hold and release')
 await change('reset',{label:'A'});await change('next')
 await change('act',{op:{source:'全合成回放',id:'M72',version:1,action:'claim',note:''}})
 drop('damaged',batch('not,a,valid,row'))
 await delay(3400);v=await state()
 assert.ok(v.warnings.length)
 await change('finish')
 assert.ok(v.digest.notices.length>0&&v.digest.notices.every(n=>n.kind==='stop'))
 assert.ok(v.rows.find(r=>r.id==='M72').state==='awaiting-stop')
 console.log('PASS incomplete inbox preserves necessary stops')
}finally{await shutdown()}
