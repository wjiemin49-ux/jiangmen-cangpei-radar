// Isolated D2 candidate. No network, persistence or product-shell code.
export const STATES = Object.freeze(["review","verify","watch","reject","closed"]);
const nonempty=value=>typeof value==="string"&&value.trim().length>0;
const validVersion=n=>Number.isSafeInteger(n)&&n>0;
const validRevision=n=>Number.isSafeInteger(n)&&n>=0;
export const keyOf = r => r&&nonempty(r.source)&&nonempty(r.id)?JSON.stringify([r.source,r.id]):null;
const pointer = r => ({source:r.source,id:r.id,version:r.version,revision:r.revision});
const samePointer=(a,b)=>Boolean(a&&b&&keyOf(a)===keyOf(b)&&a.version===b.version&&a.revision===b.revision);
const labels={
 none:"先选择一条商机。",
 unavailable:"来源状态未核齐。保留旧界面和草稿，暂停跟进入口。",
 conflict:"409 · 来源或版本存在冲突；本次未完成，请重新核对。",
 missing:"新快照没有原号；这不是撤回或已完成的证明。暂停入口。",
 withdrawn:"该来源原号已撤回，旧入口停止。历史草稿保留只读。",
 inspect:"当前状态仅供核对，不能准备跟进入口。",
 changed:"原号版本或回执修订号已经变化；先人工复核这份草稿。",
 ready:"当前快照允许打开本地预览；不代表已认领、联系或写入原表。"
};
export function gateMessage(code){return labels[code]??labels.unavailable;}
function normalize(r){
 const k=keyOf(r);
 if(!k||!validVersion(r.version)||!validRevision(r.revision)||!STATES.includes(r.status))return null;
 return {source:r.source,id:r.id,version:r.version,revision:r.revision,status:r.status,
 title:typeof r.title==="string"?r.title:"（标题未提供）",
 text:typeof r.text==="string"?r.text:"（合成原话未提供）",simulated:true};
}
export class EntrySession {
 constructor(snapshot){
  this.rows=new Map();this.bad=new Set();this.seen=new Map();this.closed=new Set();
  this.anchors=new Map();this.drafts=new Map();this.last=new Map();
  this.selected=null;this.query="";this.filter="all";this.scroll=0;this.mode="list";
  this.fresh=false;this.fault="";this.apply(snapshot);
 }
 invalidate(status="unavailable"){this.fresh=false;this.fault=status==="conflict"?"conflict":"unavailable";}
 apply(snapshot){
  if(snapshot?.complete!==true||!Array.isArray(snapshot.rows)){this.invalidate();return false;}
  const groups=new Map();
  for(const raw of snapshot.rows){
   const key=keyOf(raw);if(!key||raw?.simulated!==true){this.invalidate();return false;}
   const row=normalize(raw);
   if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);
  }
  const result=new Map(),bad=new Set();
  for(const [key,group] of groups){
   const row=group[0],old=this.seen.get(key);
   if(group.length!==1||!row){bad.add(key);continue;}
   if(old&&(row.version<old.version||(row.version===old.version&&row.revision<old.revision))){bad.add(key);continue;}
   if(old&&samePointer(row,old)&&old.status!==row.status){
    // An unchanged authority pointer cannot silently change the status.
    bad.add(key);continue;
   }
   result.set(key,row);this.seen.set(key,{...pointer(row),status:row.status});
   this.last.set(key,row);
   if(row.status==="closed")this.closed.add(key);
  }
  this.rows=result;this.bad=bad;this.fresh=true;this.fault="";
  return true;
 }
 setFilters(query,filter){this.query=typeof query==="string"?query:"";this.filter=filter==="all"||STATES.includes(filter)?filter:"all";}
 setScroll(px){this.scroll=Number.isFinite(px)?Math.max(0,px):0;}
 getRow(){return this.rows.get(this.selected)??null;}
 getLast(){return this.getRow()??this.last.get(this.selected)??null;}
 select(key){
  if(!this.rows.has(key))return false;
  this.selected=key;
  if(!this.anchors.has(key))this.anchors.set(key,pointer(this.rows.get(key)));
  return true;
 }
 list(){
  const q=this.query.trim().toLocaleLowerCase();
  return [...this.rows.entries()].filter(([key,r])=>(this.filter==="all"||r.status===this.filter)&&
   (!q||[r.title,r.source,r.id,r.text].some(v=>v.toLocaleLowerCase().includes(q))));
 }
 draft(){return this.drafts.get(this.selected)??{text:"",...this.anchors.get(this.selected)};}
 note(text){
  if(!this.selected||typeof text!=="string"||this.gate()!=="ready")return false;
  const old=this.draft();this.drafts.set(this.selected,{...old,text});return true;
 }
 gate(){
  if(!this.selected)return "none";
  if(this.closed.has(this.selected))return "withdrawn";
  if(!this.fresh)return this.fault||"unavailable";
  if(this.bad.has(this.selected))return "conflict";
  const row=this.getRow();
  if(!row)return "missing";
  if(row.status!=="review")return "inspect";
  if(!samePointer(row,this.anchors.get(this.selected)))return "changed";
  return "ready";
 }
 reconfirm(expected){
  const key=this.selected,row=this.getRow();
  if(this.gate()!=="changed"||!samePointer(row,expected))return false;
  this.anchors.set(key,pointer(row));
  const old=this.drafts.get(key);if(old)this.drafts.set(key,{...pointer(row),text:old.text});
  return true;
 }
 context(){
  const row=this.getRow();
  if(this.gate()!=="ready"||!row)return null;
  return {key:{source:row.source,id:row.id,version:row.version},
    expectedRevision:row.revision,simulated:true};
 }
 inspectPointer(){return this.getRow()?pointer(this.getRow()):null;}
 snapshot(){
  const d=this.draft();
  return {mode:this.mode,query:this.query,filter:this.filter,scroll:this.scroll,selected:this.selected,
    gate:this.gate(),draft:{...d},anchor:this.selected?{...this.anchors.get(this.selected)}:null,
    row:this.getLast()?{...this.getLast()}:null,visible:this.list().map(([key])=>key),context:this.context()};
 }
}
