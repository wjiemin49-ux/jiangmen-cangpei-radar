import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {existsSync,statSync} from 'node:fs'
export const hash=t=>createHash('sha256').update(t).digest('hex')

// hints.sqlite 读路径内存缓存：启动加载一次，按文件 mtime 失效；心跳 online 状态每次现算。
let hintMap=null
let hintMtime=-1
function loadHints(){
  const map=new Map()
  let mtime=-1
  if(existsSync('runtime/hints.sqlite')){
    try{
      mtime=statSync('runtime/hints.sqlite').mtimeMs
      const db=new DatabaseSync('runtime/hints.sqlite',{readOnly:true})
      try{
        for(const r of db.prepare("SELECT * FROM hints WHERE model='deepseek-v4-pro'").all())map.set(r.k,r)
      }finally{db.close()}
    }catch{map.clear();mtime=-1}
  }
  hintMap=map
  hintMtime=mtime
}
export function readAI(){
 let online=false
 try{online=Date.now()-statSync('runtime/ai.heartbeat').mtimeMs<25000}catch{}
 let mtime=-1
 try{if(existsSync('runtime/hints.sqlite'))mtime=statSync('runtime/hints.sqlite').mtimeMs}catch{}
 if(hintMap===null||mtime!==hintMtime)loadHints()
 const map=hintMap
 function lookup(text){
  const r=map.get(hash(text))
  if(r?.status!=='ok')return null
  try{
   const h=JSON.parse(r.reply)
   if(!['quote','proposal','recruitment','weak','advertisement','closed','change'].includes(h.intent)||!Array.isArray(h.quotes)||!h.quotes.length||!h.quotes.every(q=>typeof q==='string'&&q.trim()&&text.includes(q)))return null
   return {intent:h.intent,quotes:h.quotes,stamp:r.stamp}
  }catch{return null}
 }
 return {lookup,online,entries:map}
}
