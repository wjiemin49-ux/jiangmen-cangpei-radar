export function classify(title){
 if(/废标|终止|中标|成交|结果公告|更正|交通运输服务中心|系统建设|设备购置|软件|改造工程|设施建设|园区建设|医用|耗材|制剂|药品|中药|洗消/.test(title))return ''
 if(/仓储|物流业务|物流服务|仓配|寄递|快递|分拣|货运|搬运服务|运输服务/.test(title))return '仓储物流'
 if(/配送/.test(title))return /猪肉|饮食|食品|食材|食堂|伙食|生鲜/.test(title)?'食材配送':'货物配送'
 return ''
}
export function noticeKind(title = ''){
 const t = String(title)
 if(/终止|废标|流标|撤回|取消(?:本次)?(?:招标|采购)|采购失败/.test(t)) return 'withdrawal'
 if(/更正|变更|澄清|补遗/.test(t)) return 'change'
 return 'normal'
}
export function caution(type){
 return type==='食材配送'?'需核实供货、食品资质及冷链要求':type==='货物配送'?'需区分供货与单独配送，核实服务区域':'核实履约区域、运力和投标资格'
}
const pad=(n)=>String(n).padStart(2,'0')
const normalized=(y,m,d,h,min)=>`${y}-${pad(m)}-${pad(d)}T${pad(h)}:${pad(min||'00')}:00+08:00`
const cleanHtml=(html)=>String(html||'')
  .replace(/<script[\s\S]*?<\/script>/gi,' ')
  .replace(/<style[\s\S]*?<\/style>/gi,' ')
  .replace(/&nbsp;|&ensp;/g,' ')
  .replace(/<[^>]*>/g,' ')
  .replace(/\s+/g,' ')

export function extract(row,html){
 const s=cleanHtml(html)
 const title=String(row.title||'').trim()
 const type=classify(title)||(noticeKind(title)!=='normal'?'公告变更':'')
 if(!title||!s.includes(title.slice(0,8).replace(/\s/g,'')))return null

 // 1) 获取文件/报名/投标截止（兼容表头与“四、获取招标文件”两种版式）
 let docClose=null
 const docSeg=s.match(/获取招标文件时间([\s\S]{0,140}?)(?:招标文件售价|开标时间|联系人及联系方式)/)?.[1]
  || s.match(/(?:四[、.]?\s*)?获取招标文件[\s\S]{0,40}?时间[：:]([\s\S]{0,120}?)(?:地点|方式|售价)/)?.[1]
 if(docSeg){
  const dm=docSeg.match(/至\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日([\s\S]{0,60})/)
  if(dm){
   const tail=dm[4]
   const times=[...tail.matchAll(/(?:至\s*)?(\d{1,2})\s*[:：时点]\s*(\d{1,2})?/g)].map(m=>({h:Number(m[1]),m:Number(m[2]||0)})).filter(t=>t.h<24&&t.m<60)
   if(times.length){const end=times.sort((a,b)=>b.h-a.h||b.m-a.m)[0];docClose=normalized(dm[1],dm[2],dm[3],end.h,end.m)}
  }
 }
 let bidClose=null
 const bidSeg=s.match(/(?:五[、.]?\s*)?(?:提交投标文件截止时间|投标截止时间)[：:\s]*([^。\n]{0,70})/)?.[1]
 if(bidSeg){
  const bm=bidSeg.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})\s*(?:[时点:：]\s*(\d{1,2})?)/)
  if(bm)bidClose=normalized(bm[1],bm[2],bm[3],bm[4],bm[5]||'00')
 }
 let openAt=null
 const openSeg=s.match(/开标时间\s*([\s\S]{0,45})/)?.[1]||s.match(/开标时间和地点([\s\S]{0,80})/)?.[1]
 if(openSeg){
  const om=openSeg.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})\s*(?:[:：时点]\s*(\d{1,2})?)/)
  if(om)openAt=normalized(om[1],om[2],om[3],om[4],om[5]||'00')
 }
 if(!bidClose)bidClose=openAt

 // 2) 预算与采购需求（去掉“查看”前缀，不碰联系方式段落）
 const budgetMatch=s.match(/预算金额(?:（元）)?[：:\s]*￥?\s*(\d+(?:\.\d+)?)\s*(万元)?/)
 let budgetPhrase=''
 if(budgetMatch){const bu=budgetMatch[2]||(Number(budgetMatch[1])>=1000?'元':'万元');budgetPhrase=`预算金额 ${budgetMatch[1]}${bu}`}
 const descRaw=s.match(/采购需求[：:]([\s\S]{6,600}?)(?:合同履行期限|合同履行|二[、.]\s*(?:申请人|供应商)|本项目不划分)/)?.[1]
 const desc=(descRaw||'').replace(/^查看\s*/,'').replace(/\s+/g,'').slice(0,220)
 const period=s.match(/合同履行期限[：:]([^。]{2,90})/)?.[1]?.slice(0,60)

 const parts=[title+'。']
 if(row.region)parts.push(`公告地域：${row.region}（列表页地域标签）。`)
 if(budgetPhrase)parts.push(budgetPhrase+'。')
 if(desc.length>=6)parts.push('采购需求：'+desc+'。')
 if(period)parts.push('合同履行期限：'+period+'。')
 const docLabel=docClose?docClose.slice(0,16).replace('T',' '):null
 const bidLabel=bidClose?bidClose.slice(0,16).replace('T',' '):null
 const openLabel=openAt?openAt.slice(0,16).replace('T',' '):null
 const dateBits=[]
 if(docLabel)dateBits.push('获取文件截至 '+docLabel)
 if(bidLabel)dateBits.push('投标截止 '+bidLabel)
 if(openLabel)dateBits.push('开标 '+openLabel)
 const date=dateBits.join(' · ')
 if(date)parts.push(date)
 const text=parts.join('')
 if(text.length<40||/@|\d{7,}|联系电话|联系人|联系地址|手机|传真|邮箱|https?:|微信/.test(text)||text.length>580)return null
 const closes=[docClose,bidClose,openAt].filter(Boolean).sort()[0]||null
 const pm=s.match(/发布时间[：:]\s*(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?/)
 const publishedAt=row.publishedAt||(pm?`${pm[1]}T${pm[2]||'09:00'}:00+08:00`:null)
 return {...row,type:type||classify(title),version:1,text,closes:closes||null,docClose,bidClose,openAt,publishedAt,date:date||row.date||'',relevant:!!classify(title),noticeKind:noticeKind(title)}
}

export async function discover(urls,pull,{pages=4,limit=14,concurrency=4,sources=[]}={}){
 const found=new Map()
 let misses=0
 const slots=urls.slice(1).map((_,k)=>k+1)
 for(let i=0;i<pages;i++){
  await Promise.all(slots.map(async j=>{
   try{
    const u=urls[j]+(i?'index_'+i+'.htm':'')
    const source=sources[j]
    for(const x of await pull(u,source)){ if(classify(x.title))found.set(x.url,x) }
   }catch{misses++}
  }))
 }
 const items=[]
 const priority=x=>classify(x.title)==='仓储物流'?0:classify(x.title)==='货物配送'?1:2
 const queue=[...found.values()].sort((a,b)=>priority(a)-priority(b)).slice(0,limit)
 let idx=0
 async function worker(){
  while(idx<queue.length){
   const row=queue[idx++]
   try{
    const r=await fetch(row.url,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{'User-Agent':'Mozilla/5.0'}})
    if(!r.ok)throw Error('HTTP '+r.status)
    const x=extract(row,await r.text())
    if(x)items.push(x);else misses++
   }catch{misses++}
  }
 }
 await Promise.all(Array.from({length:Math.min(concurrency,queue.length||1)},worker))
 return {items,misses,found:found.size}
}
