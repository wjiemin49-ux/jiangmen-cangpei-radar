import Papa from 'papaparse'
import {parseCsv} from './src/ingest/index.mjs'
import {merge} from './src/ledger/index.mjs'
import {assess} from './src/judge/index.mjs'
import {buildDigest} from './src/digest/index.mjs'

export const profile={city:'江门',dailyCapacity:500,floor:2.6,authorized:true,simulated:true}
export function parse(text){
 return parseCsv(text,Papa.parse).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))
}
// Incomplete windows can still cancel work already handed to sales.
export function holdNewWork(digest){
 return {...digest,state:'unknown',items:[],notices:digest.notices.filter(n=>n.kind==='stop')}
}
export function run(events,complete=true,lookup=()=>null){
 const key=e=>JSON.stringify([e.source,e.id]);const history=[],decisions=[],notices=[],frames=[],latest=new Map()
 let digest={state:complete?'empty':'unknown',items:[],notices:[]}
 function tick(at){
   digest=buildDigest(decisions,notices.map(x=>x.key),at,complete)
   if(!complete)digest=holdNewWork(digest)
   for(const n of digest.notices)notices.push({...n,at})
 }
 let prev
 for(const e of events){
   const morning=e.at.slice(0,10)+'T09:00:00+08:00'
   if(prev && Date.parse(prev)<Date.parse(morning)&&Date.parse(e.at)>Date.parse(morning)) tick(morning)
   prev=e.at
   const {action,events:seq}=merge(history,e)
   if(['new','update','similar'].includes(action)){
     const hint=lookup(e.text)
     const d=assess(seq,profile,e.at,hint)
     if(hint){
       d.ai=hint
       if(d.status==='watch'&&['quote','proposal'].includes(hint.intent)){
         Object.assign(d,{status:'verify',score:null,parts:[],reasons:['模型发现询价迹象，规则证据不足，暂不推送。']})
       }
       d.reasons=d.reasons.filter(r=>!r.includes('仅按规则'))
       d.reasons.push('DeepSeek 提取意图，规则核准资格与分数。')
       if(d.status==='review' && !['quote','proposal'].includes(hint.intent)){
         Object.assign(d,{status:'verify',score:null,parts:[],reasons:['模型与规则意见不同，暂停推送，请核实原话。']})
       }
     }
     if(action==='similar' && d.status==='review')Object.assign(d,{status:'verify',score:null,parts:[],reasons:['疑似同文，先核对']})
     history.push(e)
     decisions.push(d)
     latest.set(key(e),d)
   }
   if(action==='conflict'){
     const old=latest.get(key(e))
     if(old && old.status!=='closed'){
       const hold={...old,status:'verify',score:null,parts:[],reasons:['同版本正文冲突，暂停处理']}
       latest.set(key(e),hold);decisions.push(hold)
     }
   }
   tick(e.at)
   frames.push({action,event:e,d:latest.get(key(e)),state:digest.state})
 }
 return {decisions:[...latest.values()],digest,notices,frames}
}
