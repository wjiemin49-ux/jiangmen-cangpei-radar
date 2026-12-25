import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {mkdtempSync,mkdirSync,cpSync,readFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const cwd=mkdtempSync(resolve('logs/trace-'))
for(const name of ['runtime','inbox']) mkdirSync(resolve(cwd,name))
for(const name of ['input','server.mjs','core.mjs','ai.mjs','src','node_modules/papaparse','live.mjs','discovery.mjs','progress.mjs','reminders.mjs','followup.mjs','briefs.mjs','portrait.mjs','tender-score.mjs','integration.mjs','connector.mjs','seed']) cpSync(name,resolve(cwd,name),{recursive:true})
let child,base,state
async function start(){
  child=spawn(process.execPath,['--permission','--allow-fs-read=.','--allow-fs-write=runtime','--allow-net','server.mjs'],{cwd,windowsHide:true,env:{...process.env,RADAR_AUTO_SYNC:'0',RADAR_BRIEF_TIMER:'0'},stdio:['ignore','ignore','inherit']})
  const session=resolve(cwd,'runtime/session.json')
  for(let attempt=0;attempt<60;attempt++){
    await delay(100)
    if(!existsSync(session))continue
    const info=JSON.parse(readFileSync(session))
    if(info.pid!==child.pid)continue
    base=new URL(info.url)
    assert.equal(base.hostname,'127.0.0.1')
    state=await (await fetch(new URL('state',base))).json()
    return
  }
  throw Error('local startup timeout')
}
async function stop(){
  if(child?.exitCode===null && child.signalCode===null){
    const done=once(child,'exit')
    child.kill()
    await done
  }
}
async function change(cmd,args={}){
  const response=await fetch(new URL('change',base),{method:'POST',headers:{origin:base.origin,'content-type':'application/json'},body:JSON.stringify({cmd,revision:state.revision,...args})})
  const result=await response.json()
  assert.equal(response.status,200,result.error)
  state=result
}
function trace(label){
  const row=state.rows.find(item=>item.id==='M72')
  console.log(JSON.stringify({label,clock:state.events.at(-1)?.at,row:row&&[row.rowId,row.owner,row.version,row.state],notices:state.digest.notices.map(item=>[item.at,item.kind,item.id,item.version,item.key]),audit:state.audit.map(item=>[item.action,item.version])}))
}
async function act(action,version){
  await change('act',{op:{source:'全合成回放',id:'M72',version,action,note:''}})
  trace(action)
}
try{
  await start()
  await change('reset',{label:'A'})
  await change('next')
  await act('claim',1)
  while(state.pos<7)await change('next')
  trace('daily')
  assert.deepEqual(state.digest.notices.filter(item=>item.kind==='daily'&&item.id).map(item=>item.id),['M72'])
  await change('next')
  trace('price')
  await act('ack',2)
  const saved=state
  await stop()
  await start()
  assert.deepEqual(state,saved)
  trace('restart')
  await act('confirm',2)
  await change('finish')
  trace('withdrawal')
  assert.equal(state.decisions.find(item=>item.id==='M72').status,'closed')
  await act('ack',3)
  await act('confirm',3)
  assert.equal(state.rows.find(item=>item.id==='M72').state,'stop-confirmed')
  await change('reset',{label:'A'})
  for(const key of ['rows','events','audit','pending'])assert.deepEqual(state[key],[])
  // 退回未认领的单也要落负责人：C05 的回执判定要求负责人非空，否则卡片会一直重复提供退回。
  await change('next')
  await act('return',1)
  const returned=state.rows.find(item=>item.id==='M72')
  assert.deepEqual([returned.state,returned.owner],['returned','销售一组'])
  console.log('PASS isolated host: daily, ack, restart, confirm, withdrawal, reset, return')
}finally{await stop()}
