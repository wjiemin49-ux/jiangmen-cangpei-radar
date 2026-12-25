// 活动提醒只读快照：结案、退回、撤回、版本冻结、时限过期立即取消；页面刷新从不发送或写入。
import {closed, deadline} from './progress.mjs'
const DAY = 24 * 3600e3
// 分级：red=当天到期/24h 内；orange=48 小时内（自然日）；yellow=7 天内（本周）；其余不产出。
function levelFor(deltaMs, sameDay) {
  if (sameDay || deltaMs <= DAY) return 'red'
  if (deltaMs <= 2 * DAY) return 'orange'
  if (deltaMs <= 7 * DAY) return 'yellow'
  return null
}
export function reminders(rows, events, now = new Date().toISOString(), decisions = []) {
 const nowMs=Date.parse(now)
 const today=new Date(nowMs+8*3600e3).toISOString().slice(0,10)
 const out=[]
 const decMap=new Map(decisions.map(d=>[JSON.stringify([d.source,d.id]),d]))
 const covered=new Set()
 // 已认领行：deadline 与 followup 分开判断，截止已过只跳过 deadline，followup 仍按窗口产出。
 for(const r of rows){
  if(r.state!=='claimed'||closed(r.result)||r.frozen)continue
  const d=decMap.get(JSON.stringify([r.source,r.id]))
  if(d&&(d.status==='closed'||d.withdrawn||d.frozen||(d.sourceType==='public'&&d.expired)))continue
  covered.add(JSON.stringify([r.source,r.id]))
  const ev=[...events].reverse().find(x=>x.source===r.source&&x.id===r.id&&x.version===r.version)
   ||[...events].reverse().find(x=>x.source===r.source&&x.id===r.id)
  const dl=(d&&(d.closes||d.quoteDeadline))||(ev?deadline(ev):null)
  const ver=d?.version||r.version||1
  if(dl&&Number.isFinite(Date.parse(dl))&&Date.parse(dl)>nowMs){
   const level=levelFor(Date.parse(dl)-nowMs, dl.slice(0,10)===today)
   if(level)out.push({source:r.source,id:r.id,owner:r.owner,version:ver,kind:'deadline',dueAt:dl,level})
  }
  if(r.due&&/^\d{4}-\d{2}-\d{2}$/.test(r.due)){
   const dueMs=Date.parse(r.due+'T09:00:00+08:00')
   const level=r.due<=today?'red':levelFor(dueMs-nowMs,false)
   if(level)out.push({source:r.source,id:r.id,owner:r.owner,version:ver,kind:'followup',dueAt:r.due+'T09:00:00+08:00',level})
  }
 }
 // 未认领（open）review/verify 线索：只补临近截止 deadline 提醒，不重复已认领/已退回/停办项。
 const rowState=new Map(rows.map(r=>[JSON.stringify([r.source,r.id]),r.state]))
 for(const d of decisions){
  const k=JSON.stringify([d.source,d.id])
  if(covered.has(k))continue
  const st=rowState.get(k)
  if(st&&st!=='open')continue
  if(d.status!=='review'&&d.status!=='verify')continue
  if(d.withdrawn||d.frozen||d.expired)continue
  const dl=d.closes||d.quoteDeadline||null
  if(!dl||!Number.isFinite(Date.parse(dl))||Date.parse(dl)<=nowMs)continue
  const level=levelFor(Date.parse(dl)-nowMs, dl.slice(0,10)===today)
  if(level)out.push({source:d.source,id:String(d.id),version:d.version||1,kind:'deadline',dueAt:dl,level})
 }
 // yellow 上限 20：按截止升序取前 20，多余丢弃；red/orange 不受限。
 const nonYellow=out.filter(x=>x.level!=='yellow')
 const yellows=out.filter(x=>x.level==='yellow').sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt))
 return [...nonYellow, ...yellows.slice(0,20)]
}
