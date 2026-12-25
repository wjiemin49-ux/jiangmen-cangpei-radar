// D3 browser-only read adapter over actual J4/J5 same-origin routes.
// No credentials are read from JS cookies, no role/user/owner is submitted.
const ROUTES=Object.freeze({login:"/api/login",session:"/api/session",logout:"/api/logout",
  list:"/api/team/list",read:"/api/team/read",
  share:"/api/team/share",export:"/api/team/export",handoff:"/api/team/handoff",handoffLog:"/api/team/handoff-log"});
const nonempty=v=>typeof v==="string"&&v.trim().length>0;
const version=v=>Number.isSafeInteger(v)&&v>0;
const revision=v=>Number.isSafeInteger(v)&&v>=0;
const synthetic=v=>v?.simulated===true||v?.synthetic===true;
const roles=new Set(["sales","supervisor","admin","tableOwner"]);
export class ReadFault extends Error{
 constructor(status,code="READ_NOT_CONFIRMED"){super(code);this.status=status;this.code=code;}
}
const sameKey=(a,b)=>Boolean(a&&b&&a.source===b.source&&a.id===b.id&&a.version===b.version);
export function normalizePrincipal(value){
 if(!synthetic(value)||!nonempty(value?.userId)||!roles.has(value.role)||!nonempty(value.team)||value.active!==true)
  throw new ReadFault(403,"SESSION_NOT_CONFIRMED");
 return {userId:value.userId,role:value.role,team:value.team,active:true,simulated:true};
}
export function mapItem(raw,principal,envelope){
 if(!raw||!synthetic(envelope)||raw.simulated===false||raw.synthetic===false||!nonempty(raw.source)||!nonempty(raw.id)||!version(raw.version)||
   !revision(raw.revision)||!["open","owned","stopped"].includes(raw.state))
   throw new ReadFault(503,"ITEM_CONTRACT_INCOMPLETE");
 const allowed=raw.state==="open"&&principal.role==="sales"||
  raw.state==="owned"&&principal.role==="sales"&&raw.owner===principal.userId;
 const status=raw.state==="stopped"?"closed":allowed?"review":"verify";
 // A missing source post stays missing in the UI; a sales note is not a source quote.
 const title=nonempty(raw.title)?raw.title:"合成线索 · "+raw.source+" / "+raw.id;
 const text=nonempty(raw.text)?raw.text:"当前服务只返回线索与原表状态；没有提供可核原帖正文。";
 return {source:raw.source,id:raw.id,version:raw.version,revision:raw.revision,status,title,text,simulated:true};
}
export function createTeamAdapter({fetcher=globalThis.fetch,timeoutMs=3500}={}){
 if(typeof location!=="undefined"&&(location.protocol!=="http:"||location.hostname!=="127.0.0.1"))throw new ReadFault(403,"LOOPBACK_ONLY");
 if(typeof fetcher!=="function"||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>10000)throw new TypeError("explicit same-origin fetch required");
 async function request(route,method,body){
  const path=ROUTES[route];if(!path)throw new ReadFault(400,"UNKNOWN_ROUTE");
  const timer=new AbortController();const tick=setTimeout(()=>timer.abort(),timeoutMs);
  try{
   const res=await fetcher(path,{method,credentials:"same-origin",cache:"no-store",redirect:"error",
     headers:body===undefined?{Accept:"application/json"}:{Accept:"application/json","Content-Type":"application/json"},
     ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:timer.signal});
   if(!res.ok)throw new ReadFault(res.status,"SERVER_"+res.status);
   const data=await res.json();
   if(data?.ok===false)throw new ReadFault(Number.isInteger(data.http)?data.http:503,"SERVER_REJECTED");
   return data;
  }catch(err){
   if(err instanceof ReadFault)throw err;
   throw new ReadFault(503,timer.signal.aborted?"READ_TIMEOUT":"READ_UNAVAILABLE");
  }finally{clearTimeout(tick);}
 }
 async function session(){return normalizePrincipal((await request("session","GET")).principal);}
 async function login(username,password){
  // Only synthetic login values are supplied by the local harness. The result does not expose a token.
  if(!nonempty(username)||!nonempty(password))throw new ReadFault(400,"LOGIN_REQUIRED");
  await request("login","POST",{username,password});return session();
 }
 async function logout(){await request("logout","POST",{});}
 async function readLatest(){
  const me=await session(),d=await request("list","POST",{});
  if(d?.ok!==true||d.complete!==true||!synthetic(d)||!Array.isArray(d.items))
   throw new ReadFault(503,"INCOMPLETE_SNAPSHOT");
  const seen=new Set(),rows=d.items.map(v=>{
   const row=mapItem(v,me,d);const key=JSON.stringify([row.source,row.id]);
   if(seen.has(key))throw new ReadFault(409,"DUPLICATE_KEY");
   seen.add(key);return row;
  });
  return {complete:true,rows};
 }
 async function onPreview(context){
  const key=context?.key,expect=context?.expectedRevision;
  if(context?.simulated!==true||!nonempty(key?.source)||!nonempty(key.id)||!version(key.version)||!revision(expect))
   throw new ReadFault(400,"BAD_ENTRY_CONTEXT");
  const me=await session(),d=await request("read","POST",{source:key.source,id:key.id,version:key.version});
  if(d?.ok!==true||!synthetic(d)||!d.item)throw new ReadFault(503,"NO_CURRENT_READ");
  const row=mapItem(d.item,me,d);
  if(!sameKey(row,key)||row.revision!==expect||row.status!=="review")
    throw new ReadFault(409,"ENTRY_POINTER_CHANGED");
  // Only a verified current read. This does NOT mean claim/return/send/write.
  return {status:200,kind:"preview"};
 }
 function nonEmptyRow(r){return r&&nonempty(r.lead)&&nonempty(r.owner)&&nonempty(r.state)&&nonempty(r.deadline)&&typeof r.note==="string";}
 async function collabExport(){
  const d=await request("export","POST",{});
  if(d?.ok!==true||!synthetic(d)||!Array.isArray(d.rows)||!Array.isArray(d.people)||!Array.isArray(d.log)||!Array.isArray(d.pending))
   throw new ReadFault(503,"INCOMPLETE_COLLAB_SNAPSHOT");
  if(d.rows.some(r=>!nonEmptyRow(r)))throw new ReadFault(503,"COLLAB_ROW_INCOMPLETE");
  if(typeof d.csv!=="string"||typeof d.text!=="string")throw new ReadFault(503,"COLLAB_EXPORT_INCOMPLETE");
  return {rows:d.rows,csv:d.csv,text:d.text,people:d.people,log:d.log,pending:d.pending};
 }
 async function shareCard(key){
  if(!nonempty(key?.source)||!nonempty(key.id)||!version(key.version))throw new ReadFault(400,"BAD_ENTRY_KEY");
  const d=await request("share","POST",{source:key.source,id:key.id,version:key.version});
  if(d?.ok!==true||!synthetic(d)||typeof d.card!=="string")throw new ReadFault(503,"NO_LEAD_CARD");
  return {card:d.card,item:d.item};
 }
 async function handoff({key,expectedRevision,to,note}){
  if(!nonempty(key?.source)||!nonempty(key.id)||!version(key.version)||!revision(expectedRevision)||!nonempty(to)||typeof note!=="string")
   throw new ReadFault(400,"BAD_HANDOFF_REQUEST");
  const d=await request("handoff","POST",{source:key.source,id:key.id,version:key.version,expectedRevision,to,note});
  if(d?.ok!==true||!synthetic(d)||!d.item||!Array.isArray(d.log))throw new ReadFault(503,"HANDOFF_NOT_CONFIRMED");
  return {item:d.item,log:d.log,ledgerPending:d.ledgerPending===true};
 }
 async function handoffLog(){
  const d=await request("handoffLog","POST",{});
  if(d?.ok!==true||!synthetic(d)||!Array.isArray(d.log)||!Array.isArray(d.pending))throw new ReadFault(503,"NO_HANDOFF_LOG");
  return {log:d.log,pending:d.pending};
 }
 return Object.freeze({session,login,logout,readLatest,onPreview,collabExport,shareCard,handoff,handoffLog});
}
