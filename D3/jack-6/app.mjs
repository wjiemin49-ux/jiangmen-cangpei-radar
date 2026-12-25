import {mountEntry} from "./d2/entry.mjs";
import {createTeamAdapter} from "./adapter.mjs";
const adapter=createTeamAdapter(),form=document.querySelector("#login-form"),logout=document.querySelector("#logout");
const status=document.querySelector("#auth-state"),slot=document.querySelector("#entry-slot"),collabSlot=document.querySelector("#collab-slot");
let mounted=null,collab=null,authBusy=false;
function clear(){mounted?.destroy();mounted=null;collab?.destroy();collab=null;}
const describe=e=>{
 switch(e?.status){
  case 409:return "版本已变，刷新后再交接";
  case 401:return "登录会话已失效，请重新登录";
  case 403:return "当前角色无权操作交接";
  case 400:return "交接信息不完整，请检查后再提交";
  case 422:return "接收人不可交接，请换人后再试";
  default:return "服务未确认，请稍后重试";
 }
};
async function connect(username,password){
 if(authBusy)return;
 authBusy=true;clear();status.textContent="正在经真实服务建立会话";
 try{
  const me=await adapter.login(username,password);
  logout.hidden=false;form.hidden=true;
  let initial;
  try{initial=await adapter.readLatest();}
  catch(e){initial={complete:false,rows:[]};status.textContent=describe(e);}
  mounted=mountEntry(slot,{initial,readLatest:adapter.readLatest,onPreview:adapter.onPreview});
  collab=mountCollab(collabSlot,adapter,{onChanged:()=>mounted?.reload()});
  if(initial.complete)status.textContent="合成角色："+me.role+" / "+me.team+"；账号由服务端验证。";
 }catch(e){status.textContent=describe(e);}
 finally{authBusy=false;form.elements.password.value="";}
}
form.onsubmit=e=>{e.preventDefault();const password=form.elements.password.value;form.elements.password.value="";void connect(form.elements.username.value,password);};
logout.onclick=async()=>{
 if(authBusy)return;authBusy=true;clear();
 try{await adapter.logout();status.textContent="会话已由服务端撤销。";}
 catch(e){status.textContent="退出请求未确认；本地入口已关闭。";}
 finally{form.hidden=false;logout.hidden=true;authBusy=false;}
};
// 协同交接面板：共享线索卡 / 导出交接清单 / 负责人改派与流水记录，复用现有登录会话。
function mountCollab(root,adapter,{onChanged}={}){
 const doc=root.ownerDocument;
 let busy=false,disposed=false,snapshot=null,selected=null,message="",output="";
 const el=doc.createElement("section");
 el.className="collab";el.setAttribute("aria-label","协同交接 · 线索共享与导出");
 root.replaceChildren(el);root.hidden=false;
 const node=(tag,cls,text)=>{const v=doc.createElement(tag);if(cls)v.className=cls;if(text!==undefined)v.textContent=text;return v;};
 async function refresh(){return adapter.collabExport();}
 async function copyText(t){
  try{await navigator.clipboard.writeText(t);return true;}
  catch{
   const ta=doc.createElement("textarea");ta.value=t;doc.body.append(ta);ta.select();
   let ok=false;try{ok=doc.execCommand("copy");}catch{ok=false;}ta.remove();return ok;
  }
 }
 async function act(work){
  if(busy||disposed)return;busy=true;render();
  try{await work();}
  catch(e){if(!disposed)message=describe(e);}
  finally{busy=false;if(!disposed)render();}
 }
 function renderLog(){
  if(!snapshot)return;
  const logBox=node("div","collab-log");logBox.append(node("h3","","交接记录"));
  if(snapshot.log.length===0)logBox.append(node("p","collab-empty","暂无交接记录。"));
  for(const x of snapshot.log){
   const line=node("p","collab-log-line");
   line.textContent=x.at+" ｜ "+x.actor+"："+x.fromOwner+" → "+x.toOwner+"｜"+x.source+"/"+x.id+
    "｜原状："+x.beforeOwner+"（"+x.beforeState+"）｜备注："+(x.note||"（无）");
   logBox.append(line);
  }
 }
 function render(){
  if(disposed)return;
  el.replaceChildren();
  const head=node("div","collab-head");head.append(node("h2","","协同交接 · 线索共享与导出"));
  const msg=node("p","collab-status",message||"合成演练；共享卡片与交接记录仅保存在独立样本库。");
  msg.dataset.test="collab-status";msg.dataset.busy=busy?"true":"false";
  el.append(head,msg);
  if(!snapshot){msg.textContent="正在读取交接清单…";renderLog();return;}
  if(snapshot.rows.length===0){msg.textContent="当前团队暂无已认领线索；可在左侧入口认领后再来交接。";renderLog();return;}
  const bar=node("div","collab-bar");
  const leadLabel=node("label","collab-field","线索");
  const leadSel=node("select","collab-input");leadSel.dataset.test="collab-lead";
  for(const r of snapshot.rows){const o=node("option","",r.lead+"｜"+r.owner+"｜"+r.state);o.value=JSON.stringify(r.key);leadSel.append(o);}
  leadSel.value=selected??"";
  leadSel.addEventListener("change",()=>{selected=leadSel.value;});
  leadLabel.append(leadSel);
  const btnCard=node("button","collab-btn","复制线索卡");btnCard.dataset.test="share-card";btnCard.disabled=busy;
  const btnExport=node("button","collab-btn","导出交接清单");btnExport.dataset.test="export-list";btnExport.disabled=busy;
  bar.append(leadLabel,btnCard,btnExport);el.append(bar);
  const out=node("textarea","collab-output");out.rows=6;out.readOnly=true;out.dataset.test="collab-output";out.value=output;
  el.append(out);
  const hand=node("div","collab-handoff");
  const toLabel=node("label","collab-field","交接给");
  const toSel=node("select","collab-input");toSel.dataset.test="collab-to";
  for(const p of snapshot.people){const o=node("option","",p.label);o.value=p.id;toSel.append(o);}
  toLabel.append(toSel);
  const noteLabel=node("label","collab-field","交接备注");
  const note=node("input","collab-input");note.dataset.test="collab-note";note.maxLength=500;
  noteLabel.append(note);
  const btnHand=node("button","collab-btn","提交交接");btnHand.dataset.test="submit-handoff";btnHand.disabled=busy;
  hand.append(toLabel,noteLabel,btnHand);el.append(hand);
  btnCard.onclick=()=>act(async()=>{
   const key=selected?JSON.parse(selected):null;
   if(!key){message="请先选择一条线索。";return;}
   const r=await adapter.shareCard(key);
   output=r.card;message=await copyText(r.card)?"线索卡已复制到剪贴板。":"线索卡已生成，可手动复制下方文本。";
  });
  btnExport.onclick=()=>act(async()=>{
   const d=await refresh();snapshot=d;
   output=d.csv;message=await copyText(d.csv)?"交接清单 CSV 已复制；字段：线索/负责人/状态/截止/备注。":"清单 CSV 已生成，可手动复制下方文本。";
  });
  btnHand.onclick=()=>act(async()=>{
   const r=snapshot.rows.find(x=>JSON.stringify(x.key)===selected);
   if(!r){message="请先选择一条要交接的线索。";return;}
   const toLabelText=toSel.selectedOptions[0]?.textContent??toSel.value;
   if(!window.confirm(`确认把线索「${r.lead}」交接给 ${toLabelText} 吗？`))return;
   const res=await adapter.handoff({key:r.key,expectedRevision:r.revision,to:toSel.value,note:note.value.trim()});
   output="交接完成："+r.lead+" → "+(res.item.ownerLabel??toSel.value);
   message="交接完成，已记录交接流水。";
   snapshot=await refresh();selected=snapshot.rows[0]?JSON.stringify(snapshot.rows[0].key):null;
   await onChanged?.();
  });
  renderLog();
 }
 render();
 refresh().catch(e=>{if(!disposed){message=describe(e);render();}});
 return Object.freeze({destroy(){disposed=true;root.replaceChildren();root.hidden=true;}});
}
// Read-only inspection hook for this separate candidate's synthetic tests, no session token.
window.D3Demo=Object.freeze({state:()=>mounted?.getState()??null});
