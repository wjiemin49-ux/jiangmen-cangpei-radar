// D3/wang-5 — isolated pure transition candidate, no network, DB, authentication or delivery.
const text=v=>typeof v==='string'&&v.trim().length>0;
const ver=v=>Number.isSafeInteger(v)&&v>0;
const rev=v=>Number.isSafeInteger(v)&&v>=0;
const iso=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;
function time(v){if(typeof v!=='string'||!iso.test(v))return NaN;
 const d=v.slice(0,10),m=Date.parse(d+'T00:00:00Z'),t=Date.parse(v);
 return Number.isFinite(m)&&new Date(m).toISOString().slice(0,10)===d?t:NaN;}
const same=(a,b)=>a&&a.source===b.source&&a.id===b.id&&a.version===b.version;
const stamp=t=>new Date(t).toISOString();
const kinds=new Set(['open','contact','no_reply','considering','order','withdraw','lost','declined','correct_loss']);
const activeStates=new Set(['new','contacted','considering']);
const eventFields=['source','id','version','eventId','kind','at','expectedRevision','simulated','receiptId','dueAt','reason','lostEventId'];
const receiptFields=['source','id','version','eventId','kind','at','receiptId','orderId','simulated','verified'];
const signature=(x,fields)=>JSON.stringify(fields.map(k=>x[k]??null));
const reason=e=>typeof e.reason==='string'?e.reason.trim():null;
export function createFollowup(lead){
 if(!lead||lead.simulated!==true||!text(lead.source)||!text(lead.id)||!ver(lead.version)||
    !text(lead.team)||(lead.owner!=null&&!text(lead.owner)))throw new TypeError('isolated lead identity required');
 return {source:lead.source,id:lead.id,version:lead.version,team:lead.team,owner:lead.owner??null,simulated:true,
   state:lead.status==='closed'?'withdrawn':'new',revision:0,contactedAt:null,followupDueAt:null,
   orderReceiptId:null,orderId:null,orderSyncKey:null,syncWon:false,lostEventId:null,lostReason:null,
   beforeLoss:null,withdrawnAt:null,lastEventAt:null,audit:[],journal:[]};
}
function authorized(s,session,kind){
 if(!session||session.simulated!==true||session.active!==true||!text(session.employeeId)||
    session.team!==s.team)return false;
 const role=session.role, owner=role==='sales'&&session.employeeId===s.owner, supervisor=role==='supervisor';
 if(kind==='withdraw')return role==='source'&&session.source===s.source;
 if(kind==='correct_loss')return supervisor;
 if(kind==='open')return owner||supervisor;
 return owner||supervisor;
}
function verifiedReceipt(s,e,receipts,now){
 const matches=receipts.filter(r=>same(r,s)&&r.receiptId===e.receiptId&&Number.isFinite(time(r.at))&&time(r.at)<=now);
 if(!matches.length||new Set(matches.map(r=>signature(r,receiptFields))).size!==1)return null;
 const r=matches[0];
 return r.verified===true&&r.simulated===true&&r.eventId===e.eventId&&r.kind===e.kind&&time(r.at)>=time(e.at)
  &&(e.kind!=='order'||text(r.orderId))?r:null;
}
export function applyFollowup(snapshot,event,session,receipts=[],now){
 const s=snapshot,e=event,cutoff=time(now);
 const fail=(code)=>({ok:false,code,replay:false,snapshot:s});
 if(!s||s.simulated!==true||!rev(s.revision)||!Array.isArray(s.audit)||!Array.isArray(s.journal)||
    !Number.isFinite(cutoff)||!Array.isArray(receipts))return fail('INVALID_CONTEXT');
 if(!same(e,s)||e.simulated!==true||!text(e.eventId)||!kinds.has(e.kind)||!rev(e.expectedRevision)||
    !Number.isFinite(time(e.at))||time(e.at)>cutoff||
    (e.reason!=null&&(typeof e.reason!=='string'||e.reason.length>500))||
    ['actor','actorId','employeeId','role','session','team'].some(k=>Object.hasOwn(e,k)))return fail('INVALID_EVENT');
 if(!authorized(s,session,e.kind))return fail('FORBIDDEN');
 // Exact replay returns current state; recorded own operation alone cannot restore prior state.
 const sig=signature(e,eventFields),old=s.journal.find(x=>x.eventId===e.eventId);
 if(old)return old.signature===sig&&old.actor===session.employeeId
   ?{ok:true,code:'REPLAY',replay:true,appliedRevision:old.revision,snapshot:s}:fail('EVENT_CONFLICT');
 if(e.kind==='open')return {ok:true,code:'VIEW_ONLY',replay:false,snapshot:s};
 // The trusted source's same-version terminal withdrawal takes priority over a now-stale follow-up revision.
 if(e.expectedRevision!==s.revision && !(e.kind==='withdraw'&&e.expectedRevision<s.revision))return fail('REVISION_CONFLICT');
 if(s.state==='withdrawn')return fail('WITHDRAWN');
 let receipt=null,at=time(e.at);
 if(e.kind==='contact'||e.kind==='order'){
   if(!text(e.receiptId)||(receipt=verifiedReceipt(s,e,receipts,cutoff))===null)return fail('RECEIPT_UNVERIFIED');
   at=time(receipt.at);
 }
 if(e.kind!=='withdraw'&&s.lastEventAt&&at<time(s.lastEventAt))return fail('STALE_EVENT_TIME');
 const n=structuredClone(s),before=s.state;
 let code='APPLIED';
 switch(e.kind){
   case 'withdraw':
    n.state='withdrawn';n.withdrawnAt=stamp(at);n.followupDueAt=null;n.syncWon=false;break;
   case 'correct_loss':
    if(s.state!=='lost'||!s.beforeLoss||e.lostEventId!==s.lostEventId||!text(reason(e)))return fail('CORRECTION_REFUSED');
    n.state=s.beforeLoss.state;n.followupDueAt=s.beforeLoss.followupDueAt;
    n.lostEventId=null;n.lostReason=null;n.beforeLoss=null;break;
   case 'lost': case 'declined':
    if(!activeStates.has(s.state))return fail('TERMINAL_CONFLICT');
    n.beforeLoss={state:s.state,followupDueAt:s.followupDueAt};
    n.state='lost';n.lostEventId=e.eventId;n.lostReason=reason(e)||null;n.followupDueAt=null;n.syncWon=false;break;
   case 'no_reply':
    if(!activeStates.has(s.state))return fail('TERMINAL_CONFLICT');
    code='NO_REPLY_RECORDED';break;
   case 'contact':
    if(!activeStates.has(s.state))return fail('TERMINAL_CONFLICT');
    if(n.contactedAt===null)n.contactedAt=stamp(at);
    if(n.state==='new')n.state='contacted';break;
   case 'considering':
    if(!activeStates.has(s.state)||!s.contactedAt||!Number.isFinite(time(e.dueAt))||time(e.dueAt)<=at)return fail('FOLLOWUP_NOT_ELIGIBLE');
    n.state='considering';n.followupDueAt=stamp(time(e.dueAt));break;
   case 'order':
    if(!activeStates.has(s.state))return fail('TERMINAL_CONFLICT');
    n.state='won';n.orderReceiptId=receipt.receiptId;n.orderId=receipt.orderId;
    n.orderSyncKey=JSON.stringify(['order',s.source,s.id,receipt.orderId]);
    n.syncWon=true;n.followupDueAt=null;break;
 }
 n.revision=s.revision+1;n.lastEventAt=stamp(Math.max(at,s.lastEventAt?time(s.lastEventAt):at));
 n.audit.push({eventId:e.eventId,kind:e.kind,actor:session.employeeId,role:session.role,
  before,after:n.state,expectedRevision:e.expectedRevision,revision:n.revision,at:stamp(at),
  recordedAt:stamp(cutoff),reason:reason(e)||null,receiptId:receipt?.receiptId??null,
  correctionOf:e.kind==='correct_loss'?e.lostEventId:null,simulated:true});
 n.journal.push({eventId:e.eventId,signature:sig,actor:session.employeeId,revision:n.revision});
 return {ok:true,code,replay:false,appliedRevision:n.revision,snapshot:n};
}
