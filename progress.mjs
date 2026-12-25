import {createFollowup,applyFollowup} from './followup.mjs'
const results=new Set(['已联系','考虑中','待再跟进','成交','未成交'])
const closed=v=>v==='成交'||v==='未成交'
const reminder=v=>v==='考虑中'||v==='待再跟进'
export function describeDay(d=new Date()){
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export function planDay(){
 const d=new Date();d.setDate(d.getDate()+1);return describeDay(d)
}
export {closed,reminder}
export function record(row,op,at){
 const value=op.result
 if(row.state!=='claimed'||!results.has(value))throw Error('请先认领当前线索')
 if(closed(row.result)&&value===row.result)throw Error('已经结案')
 if(closed(row.result)&&!op.correct)throw Error('更改结案结果前请确认')
 let due=null
 if(reminder(value)){
  due=op.due||planDay()
  if(typeof due!=='string'||!/^\d{4}-\d\d-\d\d$/.test(due)||due<describeDay()||describeDay(new Date(due+'T12:00:00'))!==due)throw Error('请选择今天或之后的有效日期')
 }
 const lead={source:row.source,id:row.id,version:row.version,owner:'demo-sales-a',team:'east',simulated:true}
 if(value==='未成交'){
  const actor={employeeId:lead.owner,team:lead.team,role:'sales',active:true,simulated:true}
  const event={id:lead.id,source:lead.source,version:lead.version,kind:'lost',eventId:crypto.randomUUID(),at,expectedRevision:0,simulated:true}
  const applied=applyFollowup(createFollowup(lead),event,actor,[],at)
  if(!applied.ok)throw Error('未成交记录未通过校验')
  row.loss=applied.snapshot
 }else delete row.loss
 row.result=value;row.due=due;row.updatedAt=at
}

const CN={'零':0,'〇':0,'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9}
function cnNum(s){
 if(/^\d+$/.test(s))return Number(s)
 if(s==='十')return 10
 if(String(s).includes('十')){const [a,b]=String(s).split('十');return (a?(CN[a]??0):1)*10+(b?(CN[b]??0):0)}
 return CN[s]??null
}
const pad=n=>String(n).padStart(2,'0')

export function deadline(e){
 if(e?.quoteDeadline&&Number.isFinite(Date.parse(e.quoteDeadline)))return e.quoteDeadline
 if(e?.closes&&Number.isFinite(Date.parse(e.closes)))return e.closes
 if(!e?.text||!e?.at||!Number.isFinite(Date.parse(e.at)))return null
 const text=e.text
 const baseDay=new Date(Date.parse(e.at)+8*3600e3)
 let y=baseDay.getUTCFullYear(),m=baseDay.getUTCMonth()+1,d=baseDay.getUTCDate(),hour=null,minute=0
 const dm=text.match(/(20\d{2})\s*[-年/]\s*(\d{1,2})\s*[-月/]\s*(\d{1,2})\s*[日号]?\s*(早上|上午|中午|下午|晚上)?\s*(\d{1,2})\s*[:：时点]\s*(\d{1,2})?/)
 if(dm){
  y=Number(dm[1]);m=Number(dm[2]);d=Number(dm[3]);hour=Number(dm[5]);minute=Number(dm[6]||0)
  if(/下午|晚上/.test(dm[4]||'')&&hour<12)hour+=12
 }else{
  const rm=text.match(/(今天|今日|今晚|明天|明日|明晚|后天)\s*(早上|上午|中午|午后|下午|晚上|晚间)?\s*(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})\s*(?:[:：]\s*(\d{1,2})|(?:点|时)\s*(半|\d{1,2}分?)?)?/)
  if(!rm)return null
  const off=/明/.test(rm[1])?1:/后/.test(rm[1])?2:0
  const bd=new Date(Date.UTC(y,m-1,d+off))
  y=bd.getUTCFullYear();m=bd.getUTCMonth()+1;d=bd.getUTCDate()
  hour=cnNum(rm[3])
  if(rm[4]!==undefined)minute=Number(rm[4])
  else if(rm[5]==='半')minute=30
  else if(rm[5])minute=Number(rm[5].replace('分',''))
  const mod=rm[2]||(rm[1]==='今晚'?'晚上':'')
  if(hour!==null&&(/下午|晚上|晚间|午后/.test(mod)&&hour<12||(mod==='中午'&&hour<11)))hour+=12
 }
 if(hour===null||hour>23||minute>59)return null
 return `${y}-${pad(m)}-${pad(d)}T${pad(hour)}:${pad(minute)}:00+08:00`
}
export function suggestedDay(e){
 const end=deadline(e)
 return end&&end.slice(0,10)<=describeDay()?describeDay():planDay()
}
