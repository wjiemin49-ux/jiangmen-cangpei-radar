import {EntrySession,gateMessage,STATES} from "./state.mjs";
const NAMES={all:"全部",review:"待审核",verify:"待核实",watch:"观察中",reject:"拒绝",closed:"已撤回"};
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Dedicated slot only. Hosts supply a complete synthetic snapshot and read-only preview adapter.
export function mountEntry(root,{initial,readLatest,onPreview}={}){
 if(!root?.ownerDocument||typeof readLatest!=="function"||typeof onPreview!=="function")throw new TypeError("入口需要独立DOM插槽、读快照及只读预览适配器");
 const doc=root.ownerDocument,session=new EntrySession(initial),app=doc.createElement("section");
 let busy=false,disposed=false,message="合成演练；未发生认领、联系或原表写入。",listEl=null,panel=null;
 app.className="d2-entry";app.setAttribute("aria-label","商机入口 · 合成");
 root.replaceChildren(app);
 const node=(tag,cls,text)=>{
  const v=doc.createElement(tag);if(cls)v.className=cls;if(text!==undefined)v.textContent=text;return v;
 };
 function button(label,fn,id,blocked=false){
  const b=node("button","d2-btn",label);b.type="button";if(id)b.dataset.test=id;
  b.disabled=busy||blocked;b.addEventListener("click",()=>{if(!busy&&!b.disabled&&!disposed)fn();});return b;
 }
 function badge(row){return row?NAMES[row.status]??"待核":"需核原号";}
 function readScroll(){if(listEl)session.setScroll(listEl.scrollTop);}
 function setFocus(mode){
  if(disposed)return;
  if(mode==="list"){
   const match=listEl&&[...listEl.querySelectorAll("[data-record]")].find(b=>b.dataset.record===session.selected);
   (match??app.querySelector('[data-test="selected-title"]')??app.querySelector("h2"))?.focus({preventScroll:true});
  } else if(mode==="detail")app.querySelector("h2")?.focus({preventScroll:true});
 }
 async function refresh(){
  try{
   const snap=await readLatest();
   if(disposed)return false;
   if(snap?.status===409){session.invalidate("conflict");return false;}
   return session.apply(snap);
  }catch(error){
   if(!disposed)session.invalidate(error?.status===409?"conflict":"unavailable");
   return false;
  }
 }
 async function act(work,focusMode){
  if(busy||disposed)return;
  readScroll();busy=true;
  render(); // old requests never unlock a rebuilt button before the check resolves.
  try{await work();}finally{busy=false;if(!disposed){render();setFocus(focusMode);}}
 }
 function openDetail(){
  readScroll();session.mode="detail";message="正在查看合成原话和草稿。未联系客户。";render();setFocus("detail");
 }
 async function back(){
  await act(async()=>{
   const ok=await refresh();
   if(disposed)return;
   session.mode="list";
   message=ok?"已重新读取宿主：保留筛选、原号和草稿。":"宿主本次未确认；保留原界面状态，不开放跟进入口。";
  },"list");
 }
 function reload(){
  const mode=session.mode;
  return act(async()=>{const ok=await refresh();message=ok?"已读取新快照；权限与版本仍以当前卡片门槛为准。":"本次读取未确认；没有完成任何写入。";},mode);
 }
 function reconfirm(){
  const target=session.inspectPointer(),mode=session.mode;
  return act(async()=>{
   const ok=await refresh();
   if(!disposed)message=ok&&session.reconfirm(target)?"用户已复核当前版本，原草稿保留。":"未能确认所选版本；保留草稿并停在核对。";
  },mode);
 }
 function preview(){
  const before=session.context(),mode=session.mode;
  if(!before)return;
  return act(async()=>{
   const ok=await refresh(),current=session.context();
   if(disposed)return;
   if(!ok||!equal(before,current)){message="当前版本未通过入场重验；本次未打开跟进入口。";return;}
   try{
    const result=await onPreview(current);
    if(disposed)return;
    if(result?.status===409){session.invalidate("conflict");message="409 · 宿主拒绝当前入口，本次未完成。";return;}
    if(result?.status===200&&result.kind==="preview"){
     message="本地跟进入口预览可打开；仍未认领、未联系、未写入原表。";
    }else{session.invalidate();message="宿主没有给出合格预览结果；本次未完成。";}
   }catch(error){
    if(!disposed){session.invalidate(error?.status===409?"conflict":"unavailable");message=error?.status===409?"409 · 本次未完成。":"本次未制成入口预览。";}
   }
  },mode);
 }
 function gateLine(container){
  const code=session.gate(),p=node("p","d2-gate",""+gateMessage(code));
  p.dataset.test="gate";p.dataset.gate=code;container.append(p);
 }
 function drawPanel(target,detail=false){
  target.replaceChildren();
  const row=session.getLast(),gate=session.gate(),title=node(detail?"h2":"h3","d2-cardtitle",row?.title??"请从左侧选择");
  title.tabIndex=-1;title.dataset.test="selected-title";target.append(title);
  if(!row){gateLine(target);return;}
  const meta=node("p","d2-meta",row.source+" · 原号 "+row.id+" · v"+row.version+" · 修订 "+row.revision+" · "+badge(row));
  target.append(meta);
  if(detail)target.append(node("p","d2-quote",row.text));
  gateLine(target);
  const label=node("label","d2-label","未提交备注（按来源与原号保留）");
  const area=node("textarea","d2-note");area.rows=4;area.dataset.test="draft";
  area.value=session.draft().text;area.readOnly=gate!=="ready"||busy;
  area.addEventListener("input",()=>session.note(area.value));label.append(area);target.append(label);
  const draft=session.draft();
  if(draft.text)target.append(node("p","d2-meta","草稿绑定 v"+(draft.version??"待核")+" / 修订 "+(draft.revision??"待核")+"，仅本会话"));
  const actions=node("div","d2-actions");
  if(!detail)actions.append(button("查看合成原帖",openDetail,"open"));
  if(detail&&gate==="changed")actions.append(button("人工复核当前版本",reconfirm,"reconfirm"));
  if(!detail&&gate==="changed")actions.append(button("人工复核当前版本",reconfirm,"reconfirm"));
  if(detail)actions.append(button("准备跟进入口（只读）",preview,"preview",gate!=="ready"));
  if(!detail)actions.append(button("准备跟进入口（只读）",preview,"preview",gate!=="ready"));
  target.append(actions);
 }
 function listRows(){
  if(!listEl)return;
  listEl.replaceChildren();const rows=session.list();
  for(const [key,row] of rows){
   const item=node("button","d2-row");item.type="button";item.dataset.record=key;
   item.setAttribute("aria-pressed",key===session.selected?"true":"false");
   item.disabled=busy;
   item.append(node("span","d2-row-title",row.title),node("span","d2-row-meta",row.source+" ｜ "+row.id+" ｜ "+badge(row)));
   item.addEventListener("click",()=>{
    if(busy||disposed)return;
    readScroll();session.select(key);
    for(const b of listEl.querySelectorAll("[data-record]"))b.setAttribute("aria-pressed",b.dataset.record===session.selected?"true":"false");
    drawPanel(panel);
   });listEl.append(item);
  }
  if(rows.length===0)listEl.append(node("p","d2-empty",session.fresh?"筛选结果为空；不改变此前选中。":"当前数据未核齐，不宣称完整为空。"));
  listEl.scrollTop=session.scroll;
 }
 function drawList(){
  const title=node("h2","d2-heading","商机入口");title.tabIndex=-1;
  const bar=node("div","d2-bar");bar.append(title,button("重新读取宿主",reload,"refresh"));
  app.append(bar);
  const columns=node("div","d2-columns"),left=node("div","d2-left");
  const filters=node("div","d2-filters"),
   queryLabel=node("label","d2-field","筛选文字"),query=node("input","d2-input");
  query.type="search";query.dataset.test="query";query.value=session.query;query.disabled=busy;queryLabel.append(query);
  const filterLabel=node("label","d2-field","状态"),filter=node("select","d2-input");
  filter.dataset.test="filter";filter.disabled=busy;
  for(const key of ["all",...STATES]){const op=node("option","",NAMES[key]);op.value=key;filter.append(op);}
  filter.value=session.filter;filterLabel.append(filter);filters.append(queryLabel,filterLabel);left.append(filters);
  listEl=node("div","d2-list");listEl.dataset.test="list";const viewport=listEl;viewport.addEventListener("scroll",()=>{if(listEl===viewport)session.setScroll(viewport.scrollTop);});
  left.append(listEl);
  function update(){session.setFilters(query.value,filter.value);session.setScroll(0);listRows();}
  query.addEventListener("input",update);filter.addEventListener("change",update);
  panel=node("section","d2-panel");columns.append(left,panel);app.append(columns);
  listRows();drawPanel(panel);
 }
 function drawDetail(){
  const bar=node("div","d2-bar");bar.append(button("← 返回列表",back,"back"),button("重新读取宿主",reload,"refresh"));app.append(bar);
  const wrap=node("section","d2-detail");app.append(wrap);drawPanel(wrap,true);
 }
 function render(){
  if(disposed)return;
  app.replaceChildren();listEl=null;panel=null;
  const mark=node("p","d2-mark","D2 ｜ 合成隔离预览");app.append(mark);
  if(session.mode==="detail")drawDetail();else drawList();
  const status=node("p","d2-status",busy?"正在重新核对宿主；暂不开放操作。":message);
  status.setAttribute("role","status");status.dataset.test="operation";status.dataset.busy=busy?"true":"false";app.append(status);
 }
 render();
 return Object.freeze({getState(){readScroll();return session.snapshot();},back,reload,
  destroy(){disposed=true;root.replaceChildren();}});
}
