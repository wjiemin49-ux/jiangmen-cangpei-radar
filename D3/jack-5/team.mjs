// D3 only. Actual D2 service imported, never forks it or modifies D2.
import { initializeSynthetic,openCandidate } from '../../D2/jack-5/service.mjs';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID,createHash,randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
// 协同演示路由（共享/导出/交接/流水）可见角色，与 D2 既有认领/交接规则对齐。
const COLLAB_ROLES=['sales','supervisor'];
const LABELS=Object.freeze({'demo-sales-a':'销售甲','demo-sales-b':'销售乙','demo-supervisor':'主管'});
const label=id=>id===null?null:(LABELS[id]??id);
const STATE_LABEL=Object.freeze({open:'待认领',owned:'跟进中',stopped:'已停止'});
// 演示线索的卡片字段（采购人/截止/预算/下一步），只落 team.sqlite 侧表，不碰主应用状态。
const META_SEED=Object.freeze({
 'mock-gd-a/00074':{title:'园区绿化苗木采购意向',buyer:'广州东区产业园 · 采购王工',deadline:'2026-12-30 18:00',budget:'¥120,000',nextStep:'电话确认苗木清单并预约上门'},
 'mock-gd-a/00082':{title:'冬季花卉盆栽批量采购',buyer:'城东花卉市场 · 李经理',deadline:'2026-12-28 12:00',budget:'¥86,000',nextStep:'按样报价并跟进复购'},
 'mock-gd-b/00074':{title:'农资化肥询价线索',buyer:'增城片区种植户联合采购',deadline:'2027-01-05 18:00',budget:'¥54,000',nextStep:'等待种植户反馈预算'},
 'mock-gd-a/00085':{title:'景观工程苗木询价（已停止）',buyer:'工程方 · 陈工',deadline:'2026-12-20 18:00',budget:'¥210,000',nextStep:'线索已停止，暂不跟进'},
 'mock-west-a/00074':{title:'西区大棚配件采购',buyer:'西区合作社 · 赵姐',deadline:'2027-01-10 18:00',budget:'¥39,000',nextStep:'跨团队线索，仅可见摘要'}
});
const metaSeed=(source,id)=>META_SEED[source+'/'+id]??{title:'合成线索 · '+source+'/'+id,buyer:'待确认采购人',deadline:'待确认截止',budget:'待确认预算',nextStep:'待首次联系'};
const keys=['source','id','version'];
const shape=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const text=(x,n=120)=>typeof x==='string'&&x.length>0&&x.length<=n&&x.trim()===x&&!x.includes('\0');
const keyOK=k=>shape(k,keys)&&text(k.source,80)&&text(k.id)&&Number.isSafeInteger(k.version)&&k.version>0;
const q=(db,sql,...v)=>db.prepare(sql).get(...v);
const all=(db,sql,...v)=>db.prepare(sql).all(...v);
const ok=x=>({ok:true,http:200,synthetic:true,simulated:true,...x});
const no=(code,http)=>({ok:false,code,http,synthetic:true,simulated:true});
const rowKey=x=>({source:x.source,id:x.id,version:x.version});
const rowView=x=>({...rowKey(x),state:x.state,owner:x.owner,ownerLabel:label(x.owner),revision:x.revision,note:x.note,simulated:true,dataClass:'synthetic'});
const h=s=>createHash('sha256').update(s).digest('hex');
// Exact synthetic C02 baseline R03 and R14. Extra stop/other-source rows stay outside old-table output.
export const FIXTURE=Object.freeze({
 people:[
 {id:'demo-sales-a',role:'sales',team:'east',active:true},
 {id:'demo-sales-b',role:'sales',team:'east',active:true},
 {id:'demo-supervisor',role:'supervisor',team:'east',active:true},
 {id:'demo-admin',role:'admin',team:'east',active:true},
 {id:'demo-table',role:'tableOwner',team:'east',active:true},
 {id:'demo-inactive',role:'sales',team:'east',active:false}
 ],
 leads:[
 {source:'mock-gd-a',id:'00074',version:1,team:'east',state:'open',owner:null,note:''},
 {source:'mock-gd-a',id:'00082',version:1,team:'east',state:'owned',owner:'demo-sales-a',note:'引号"示例"\n第二行'},
 {source:'mock-gd-b',id:'00074',version:1,team:'east',state:'open',owner:null,note:'独立合成测试'},
 {source:'mock-gd-a',id:'00085',version:2,team:'east',state:'stopped',owner:null,note:'停止位，独立合成测试'},
 {source:'mock-west-a',id:'00074',version:1,team:'west',state:'open',owner:null,note:'另一团队，独立合成测试'}
 ]
});
export function createFixture(path,{extraLeads=[]}={}) {
 // Optional J6 controlled first-party synthetic scroll rows, never on an existing DB.
 if(!Array.isArray(extraLeads)||extraLeads.length>100||extraLeads.some(r=>!shape(r,['source','id','version','team','state','owner','note'])||
  !keyOK(rowKey(r))||!r.source.startsWith('mock-j6-')||r.team!=='east'||r.state!=='open'||r.owner!==null||
  typeof r.note!=='string'||r.note.length>500)) throw Error('INVALID_EXTRA_SYNTHETIC_ROWS');
 initializeSynthetic(path,{people:FIXTURE.people,leads:[...FIXTURE.leads,...extraLeads]});
 const db=new DatabaseSync(path);
 try {
  db.exec("CREATE TABLE d3_j6_meta(run_id TEXT PRIMARY KEY,simulated INTEGER CHECK(simulated=1));");
  db.prepare("INSERT INTO d3_j6_meta VALUES(?,1)").run(randomUUID());
 }finally{db.close()}
}
const csvCell=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
// 纯文本线索卡：标题/采购人/截止/预算/下一步，供“复制线索卡”动作直接取用。
export function buildLeadCard({lead,meta,ownerLabel,note}){
 const lines=[
  '【商机线索卡】',
  '标题：'+meta.title,
  '采购人：'+meta.buyer,
  '截止：'+meta.deadline,
  '预算：'+meta.budget,
  '下一步：'+meta.nextStep,
  '负责人：'+(ownerLabel??'未认领'),
  '状态：'+(STATE_LABEL[lead.state]??lead.state),
  '备注：'+(note&&note.trim()?note:'（无）'),
  '来源：'+lead.source+' / '+lead.id+'（v'+lead.version+'）'
 ];
 return lines.join('\n');
}
// 交接清单 CSV：字段固定为 线索/负责人/状态/截止/备注。
export function buildCsv(rows){
 const head=['线索','负责人','状态','截止','备注'];
 const body=rows.map(r=>[r.lead,r.owner,r.state,r.deadline,r.note].map(csvCell).join(','));
 return [head.map(csvCell).join(','),...body].join('\r\n');
}
function exportRow(r,m){
 return {key:{source:r.source,id:r.id,version:r.version},
  lead:m.title+'（'+r.source+'/'+r.id+'）',
  owner:label(r.owner)??'未认领',state:STATE_LABEL[r.state]??r.state,
  deadline:m.deadline,note:r.note&&r.note.trim()?r.note:'（无）',
  revision:r.revision,ownerServerId:r.owner,stateServer:r.state};
}
function rowLog(x){
 return {seq:x.seq,at:x.at,actor:label(x.actor)??x.actor,actorServerId:x.actor,
  fromOwner:label(x.from_owner)??'未认领',fromOwnerServerId:x.from_owner,
  toOwner:label(x.to_owner)??x.to_owner,toOwnerServerId:x.to_owner,
  source:x.source,id:x.id,version:x.version,
  beforeState:x.before_state,beforeOwner:label(x.before_owner)??'未认领',beforeOwnerServerId:x.before_owner,
  afterState:x.after_state,afterOwner:label(x.after_owner)??'未认领',afterOwnerServerId:x.after_owner,
  note:x.note,simulated:true};
}
function metaFor(db,r){
 const m=q(db,'SELECT * FROM d3_j6_lead_meta WHERE source=? AND id=?',r.source,r.id);
 if(m)return {title:m.title,buyer:m.buyer,deadline:m.deadline,budget:m.budget,nextStep:m.next_step};
 return metaSeed(r.source,r.id);
}
// 演示侧表：线索卡片字段 + 交接流水 + 流水补偿队列，仅写本服务自己的 team.sqlite。
const SIDE_SCHEMA=`
 CREATE TABLE IF NOT EXISTS d3_j6_lead_meta(source TEXT NOT NULL,id TEXT NOT NULL,version INTEGER NOT NULL,
  title TEXT NOT NULL,buyer TEXT NOT NULL,deadline TEXT NOT NULL,budget TEXT NOT NULL,next_step TEXT NOT NULL,
  PRIMARY KEY(source,id)) STRICT;
 CREATE TABLE IF NOT EXISTS d3_j6_handoffs(seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,team TEXT NOT NULL,actor TEXT NOT NULL,
  from_owner TEXT,to_owner TEXT NOT NULL,source TEXT NOT NULL,id TEXT NOT NULL,version INTEGER NOT NULL,
  before_state TEXT,before_owner TEXT,after_state TEXT,after_owner TEXT,note TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS d3_j6_handoff_pending(id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,team TEXT NOT NULL,actor TEXT NOT NULL,
  from_owner TEXT,to_owner TEXT NOT NULL,source TEXT NOT NULL,lead_id TEXT NOT NULL,version INTEGER NOT NULL,
  before_state TEXT,before_owner TEXT,after_state TEXT,after_owner TEXT,note TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1) STRICT;
`;
// 只读路由用 readOnly 连接；仅建表/种子/流水写入开读写连接。
function openSide(path,{readOnly=false}={}){
 const db=new DatabaseSync(path,{readOnly});
 db.exec('PRAGMA busy_timeout=5000;');
 return db;
}
function ensureSideSchema(path){
 const db=openSide(path);
 try{
  db.exec(SIDE_SCHEMA);
  for(const l of FIXTURE.leads){
   if(!q(db,'SELECT 1 FROM d3_j6_lead_meta WHERE source=? AND id=?',l.source,l.id)){
    const m=metaSeed(l.source,l.id);
    db.prepare('INSERT INTO d3_j6_lead_meta VALUES(?,?,?,?,?,?,?,?)')
     .run(l.source,l.id,l.version,m.title,m.buyer,m.deadline,m.budget,m.nextStep);
   }
  }
  replayPending(db);
 }finally{db.close()}
}
// 交接流水：当前团队最新在前。
function listHandoffs(db,team){
 return all(db,'SELECT * FROM d3_j6_handoffs WHERE team=? ORDER BY seq DESC',team).map(rowLog);
}
// 补偿回放：把落库失败暂存的流水按当前线索状态补记到正式流水表。
function replayPending(db){
 for(const p of all(db,'SELECT * FROM d3_j6_handoff_pending ORDER BY id')){
  const lead=q(db,'SELECT * FROM leads WHERE source=? AND id=?',p.source,p.lead_id);
  db.prepare('INSERT INTO d3_j6_handoffs(at,team,actor,from_owner,to_owner,source,id,version,before_state,before_owner,after_state,after_owner,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
   .run(p.at,p.team,p.actor,p.from_owner,p.to_owner,p.source,p.lead_id,p.version,p.before_state,p.before_owner,
    lead?lead.state:p.after_state,lead?lead.owner:p.after_owner,p.note);
  db.prepare('DELETE FROM d3_j6_handoff_pending WHERE id=?').run(p.id);
 }
}
function pendingRows(db,team){
 return all(db,'SELECT * FROM d3_j6_handoff_pending WHERE team=? ORDER BY id',team)
  .map(p=>rowLog({...p,id:p.lead_id}));
}
// 流水写入：独立事务，失败重试一次；仍失败则进补偿队列，返回是否已落正式流水。
function recordHandoff(db,e){
 const cols='at,team,actor,from_owner,to_owner,source,id,version,before_state,before_owner,after_state,after_owner,note';
 const vals='?,?,?,?,?,?,?,?,?,?,?,?,?';
 const runInsert=()=>{
  db.exec('BEGIN IMMEDIATE');
  db.prepare('INSERT INTO d3_j6_handoffs('+cols+') VALUES('+vals+')').run(
   e.at,e.team,e.actor,e.fromOwner,e.toOwner,e.source,e.id,e.version,e.beforeState,e.beforeOwner,e.afterState,e.afterOwner,e.note);
  db.exec('COMMIT');
 };
 for(let attempt=0;attempt<2;attempt++){
  try{runInsert();return true;}
  catch{try{db.exec('ROLLBACK')}catch{} }
 }
 try{
  db.exec('BEGIN IMMEDIATE');
  db.prepare('INSERT INTO d3_j6_handoff_pending(at,team,actor,from_owner,to_owner,source,lead_id,version,before_state,before_owner,after_state,after_owner,note,attempts) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)')
   .run(e.at,e.team,e.actor,e.fromOwner,e.toOwner,e.source,e.id,e.version,e.beforeState,e.beforeOwner,e.afterState,e.afterOwner,e.note);
  db.exec('COMMIT');
 }catch{try{db.exec('ROLLBACK')}catch{}}
 return false;
}
function reader(path) {
 const db=new DatabaseSync(path,{readOnly:true});
 try {
  db.exec('PRAGMA busy_timeout=5000;');
  const m=q(db,'SELECT run_id,simulated FROM d3_j6_meta');
  if(!m||m.simulated!==1||q(db,'SELECT simulation FROM candidate_meta')?.simulation!==1)throw Error('NOT_D3_SYNTHETIC');
  return {db,runId:m.run_id};
 }catch(e){db.close();throw e}
}
// Only in the controlled backend / local authorized process, not an HTTP route or client-supplied event.
// SQLite audit is an application-authoritative source, not cryptographic signature against a DB admin.
export function exportCommittedEvents(path,{sourceKeys}={}) {
 const {db,runId}=reader(path);
 try {
  const selected=sourceKeys?new Set(sourceKeys.map(k=>{if(!keyOK(k))throw Error('INVALID_EXPORT_KEY');return JSON.stringify([k.source,k.id,k.version])})):null;
  const events=[];
  for(const a of all(db,"SELECT * FROM audit WHERE outcome='APPLIED' AND synthetic=1 ORDER BY seq")){
   const d=JSON.parse(a.details), items=a.action==='offboard'?d.items:[{before:d.before,after:d.after}];
   for(const {before,after} of items){
    const k=rowKey(after), kstr=JSON.stringify([k.source,k.id,k.version]);
    if(selected&&!selected.has(kstr))continue;
    if(after.revision!==before.revision+1||JSON.stringify(rowKey(before))!==JSON.stringify(k))throw Error('INVALID_AUDIT_SEQUENCE');
    events.push({...k,eventId:'j5-'+h(JSON.stringify([runId,a.seq,kstr])),requestEventId:a.command_id,
     kind:a.action==='offboard'?'transfer':a.action,cause:a.action==='offboard'?'offboard':a.action,
     at:a.occurred_at,expectedRevision:before.revision,revision:after.revision,
     actor:label(a.actor),actorServerId:a.actor,fromOwner:label(before.owner),toOwner:label(after.owner),
     fromOwnerServerId:before.owner,toOwnerServerId:after.owner,reason:d.note,
     transactionId:'j5-tx-'+h(JSON.stringify([runId,a.seq])),auditSeq:a.seq,
     simulated:true,dataClass:'synthetic',permissionScope:'isolated-synthetic-only',
     authSource:'server-session+sqlite-commit'});
   }
  }
  return {schema:'scl.d3.sales-events.v1',runId,simulated:true,
    trustBoundary:'authorized-local-process-read-of-committed-synthetic-audit; not signed external receipt',
    events};
 }finally{db.close()}
}
function eventCommand(body) {
 const kind=body?.kind;
 const fields=['source','id','version','eventId','kind','expectedRevision','note'];
 if(kind==='transfer')fields.push('to');
 if(!['claim','return','transfer'].includes(kind)||!shape(body,fields)||!keyOK(rowKey(body))||
   !text(body.eventId)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||
   typeof body.note!=='string'||body.note.length>500) return null;
 return {action:kind,commandId:body.eventId,key:rowKey(body),expectedRevision:body.expectedRevision,note:body.note,...(kind==='transfer'?{to:body.to}:{})};
}
export function createTeamRoutes({path,auth}) {
 if(!auth||typeof auth.resolveSession!=='function'||typeof auth.authenticate!=='function'||typeof auth.revokeEmployee!=='function')throw Error('REAL_SERVER_AUTH_REQUIRED');
 const {db:probeDb}=reader(path); probeDb.close();
 // 唯一身份校验入口：会话有效 + 当前 SQLite 账号仍活跃且角色/团队一致。
 function principalRow(token){
  const p=auth.resolveSession(token);
  if(!p||p.active!==true||p.simulated!==true||auth.authenticate(token)!==p.userId)return null;
  const {db}=reader(path);
  try{
   const a=q(db,'SELECT * FROM people WHERE id=?',p.userId);
   return a&&a.active===1&&a.role===p.role&&a.team===p.team?a:null;
  }finally{db.close()}
 }
 const core=openCandidate(path,{authenticate(token){const a=principalRow(token);return a?a.id:null;}});
 const syncDisabled=()=>{
   const {db}=reader(path);try{for(const p of all(db,'SELECT id FROM people WHERE active=0'))auth.revokeEmployee(p.id)}
   finally{db.close()}
 };
 syncDisabled(); // before listen: persisted departure cannot be undone by fresh auth sessions
 ensureSideSchema(path); // 建表/种子/补偿回放只在启动时做一次
 function withPrincipal(token,fn){
  const a=principalRow(token);
  if(!a)return no('UNAUTHENTICATED_OR_INACTIVE',401);
  if(!COLLAB_ROLES.includes(a.role))return no('FORBIDDEN',403);
  const {db}=reader(path);
  try {
   // Snapshot of identity and visible rows. No untrusted caller role/team or table.
   db.exec('BEGIN');
   return fn(a,db);
  }finally{try{db.exec('ROLLBACK')}catch{}db.close()}
 }
 const visible=(a,r)=>r&&r.team===a.team&&(a.role==='supervisor'||r.state==='open'||r.owner===a.id);
 const wrap=fn=>async({token,body})=>{
  let r;
  try{r=fn(token,body)}catch{r=no('SERVICE_ERROR',500)}
  return {status:r.http??500,body:{...r,simulated:true}};
 };
 // 无事务的身份校验：校验通过后再由调用方按需打开只读/读写连接。
 function checkPrincipal(token){
  const a=principalRow(token);
  if(!a)return no('UNAUTHENTICATED_OR_INACTIVE',401);
  if(!COLLAB_ROLES.includes(a.role))return no('FORBIDDEN',403);
  return a;
 }
 const denied=a=>a&&a.ok===false;
 const routes={
 'POST /api/team/list':wrap((token,b)=>shape(b,[])?withPrincipal(token,(a,db)=>{
   const items=all(db,'SELECT * FROM leads WHERE team=? ORDER BY source,id',a.team).filter(r=>visible(a,r)).map(rowView);
   return ok({items,complete:true,scope:'current-role-visible-snapshot'});
 }):no('INVALID_COMMAND',400)),
 'POST /api/team/read':wrap((token,b)=>keyOK(b)?withPrincipal(token,(a,db)=>{
   const r=q(db,'SELECT * FROM leads WHERE source=? AND id=?',b.source,b.id);
   if(!visible(a,r))return no('NOT_AVAILABLE',404);
   if(r.version!==b.version)return no('STALE_VERSION_OR_REVISION',409);
   return ok({item:rowView(r)});
 }):no('INVALID_COMMAND',400)),
 'POST /api/team/execute':wrap((token,b)=>{
  const c=eventCommand(b);
  if(!c)return no('INVALID_COMMAND',400);
  // D2 owns mutation and atomic audit/receipt. No authorization based on frontend representation.
  return core.execute(token,c);
 }),
 'POST /api/team/handoff-snapshot':wrap((token,b)=>shape(b,['from'])&&text(b.from)?core.handoffSnapshot(token,b.from):no('INVALID_COMMAND',400)),
 'POST /api/team/offboard':wrap((token,b)=>{
  if(!shape(b,['eventId','from','to','expected','note'])||!text(b.eventId)||!text(b.from)||!text(b.to)||!Array.isArray(b.expected)||typeof b.note!=='string')return no('INVALID_COMMAND',400);
  const r=core.execute(token,{action:'offboard',commandId:b.eventId,from:b.from,to:b.to,expected:b.expected,note:b.note});
  // Only after commit, including replay of a successfully committed offboard. Persisted active flag remains authoritative.
  if(r.ok){try{syncDisabled()}catch{return {...r,sessionRevocation:'PENDING_SQLITE_DENIES'}}}
  return r.ok?{...r,sessionRevocation:'SYNCED_THIS_PROCESS'}:r;
 }),
 'POST /api/team/audit':wrap((token,b)=>shape(b,[])?core.auditForSupervisor(token):no('INVALID_COMMAND',400)),
 // 共享线索：返回可复制的纯文本线索卡。
 'POST /api/team/share':wrap((token,b)=>{
  if(!keyOK(b))return no('INVALID_COMMAND',400);
  const a=checkPrincipal(token);if(denied(a))return a;
  const side=openSide(path,{readOnly:true});
  try{
   const r=q(side,'SELECT * FROM leads WHERE source=? AND id=?',b.source,b.id);
   if(!visible(a,r))return no('NOT_AVAILABLE',404);
   const m=metaFor(side,r);
   const card=buildLeadCard({lead:r,meta:m,ownerLabel:label(r.owner),note:r.note});
   return ok({card,item:rowView(r)});
  }finally{side.close()}
 }),
 // 导出交接清单：当前团队已认领线索，字段 线索/负责人/状态/截止/备注，另给 CSV 与可复制文本。
 'POST /api/team/export':wrap((token,b)=>{
  if(!shape(b,[]))return no('INVALID_COMMAND',400);
  const a=checkPrincipal(token);if(denied(a))return a;
  const side=openSide(path,{readOnly:true});
  try{
   const rows=all(side,'SELECT * FROM leads WHERE team=? AND state=? ORDER BY source,id',a.team,'owned')
    .filter(r=>visible(a,r)).map(r=>exportRow(r,metaFor(side,r)));
   const people=all(side,'SELECT id FROM people WHERE active=1 AND team=? AND role=? ORDER BY id',a.team,'sales')
    .map(p=>({id:p.id,label:label(p.id)}));
   const log=listHandoffs(side,a.team);
   const pending=pendingRows(side,a.team);
   const csv=buildCsv(rows);
   const text=rows.map(r=>[r.lead,'负责人：'+r.owner,'状态：'+r.state,'截止：'+r.deadline,'备注：'+r.note].join('｜')).join('\n');
   return ok({rows,csv,text,people,log,pending});
  }finally{side.close()}
 }),
 // 交接线索：负责人 A→B，改动仍走 D2 原子事务与既有审计；流水写入独立事务，失败进补偿队列。
 'POST /api/team/handoff':wrap((token,b)=>{
  const fields=['source','id','version','expectedRevision','to','note'];
  if(!shape(b,fields)||!keyOK(rowKey(b))||!Number.isSafeInteger(b.expectedRevision)||b.expectedRevision<0||
   !text(b.to)||typeof b.note!=='string'||b.note.length>500||b.note.includes('\0'))return no('INVALID_COMMAND',400);
  const a=checkPrincipal(token);if(denied(a))return a;
  const {db:side0}=reader(path);
  let before;
  try{before=q(side0,'SELECT * FROM leads WHERE source=? AND id=?',b.source,b.id);}finally{side0.close()}
  if(!visible(a,before))return no('NOT_AVAILABLE',404);
  const r=core.execute(token,{action:'transfer',commandId:'j6-handoff-'+randomUUID(),
   key:{source:b.source,id:b.id,version:b.version},expectedRevision:b.expectedRevision,note:b.note,to:b.to});
  if(!r.ok)return r;
  const side=openSide(path);
  try{
   const after=q(side,'SELECT * FROM leads WHERE source=? AND id=?',b.source,b.id);
   const entry={at:new Date().toISOString(),team:a.team,actor:a.id,fromOwner:before.owner,toOwner:b.to,
    source:before.source,id:before.id,version:before.version,beforeState:before.state,beforeOwner:before.owner,
    afterState:after.state,afterOwner:after.owner,note:b.note};
   const ledgerPending=!recordHandoff(side,entry);
   const log=listHandoffs(side,a.team);
   return ok({item:rowView(after),log,ledgerPending});
  }finally{side.close()}
 }),
 // 交接记录：当前团队流水（最新在前），另附未回放的补偿记录。
 'POST /api/team/handoff-log':wrap((token,b)=>{
  if(!shape(b,[]))return no('INVALID_COMMAND',400);
  const a=checkPrincipal(token);if(denied(a))return a;
  const side=openSide(path,{readOnly:true});
  try{return ok({log:listHandoffs(side,a.team),pending:pendingRows(side,a.team)});}
  finally{side.close()}
 })
 };
 return {routes,close:()=>core.close()};
}
// Explicit dependency injection of actual fixed J4 module only; no fallback fake module.
export function newSyntheticPasswords(){
 return Object.fromEntries(FIXTURE.people.map(p=>[p.id,'D3-SYNTH-'+randomBytes(24).toString('hex')]));
}
export async function createDemoService({path,sessionModule,authOptions,assets}){
 if(!sessionModule||typeof sessionModule.createSessionAuth!=='function'||typeof sessionModule.createTeamServer!=='function'||typeof sessionModule.loopback!=='function')throw Error('J4_D3_FIXED_MODULE_REQUIRED');
 if(!existsSync(path))createFixture(path);
 const auth=await sessionModule.createSessionAuth(authOptions);
 const team=createTeamRoutes({path,auth});
 try{
  const server=await sessionModule.createTeamServer({auth,routes:team.routes,assets});
  server.once('close',team.close);
  return {server,auth,team,listen:()=>sessionModule.loopback(server,0)};
 }catch(e){team.close();throw e}
}
