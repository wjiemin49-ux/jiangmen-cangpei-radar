import {readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {createD3Connector} from './connector.mjs'
export const probe=await createD3Connector().probe({credentialRef:'localref:paper-slot'})
let running
export function openTeam(){
 return running??=start().catch(e=>{running=null;console.error(e.message);throw e})
}
async function start(){
 const auth=await import('./D3/jack-4/auth.mjs')
 const {createDemoService}=await import('./D3/jack-5/team.mjs')
 const codes=Object.fromEntries(['sales-a','sales-b','supervisor','admin','table','inactive'].map(id=>['demo-'+id,'D3-SYNTH-'+randomBytes(24).toString('hex')]))
 const assets={}
 for(const file of ['demo.html','demo.css','app.mjs','adapter.mjs','d2/entry.mjs','d2/entry.css','d2/state.mjs']){
  const path=file.startsWith('d2/')?'D2/jack-6/'+file.slice(3):'D3/jack-6/'+file
  assets['/d3-j6/'+file]={body:readFileSync(path,'utf8'),contentType:(file.endsWith('css')?'text/css':file.endsWith('html')?'text/html':'text/javascript')+'; charset=utf-8'}
 }
 const service=await createDemoService({path:'runtime/team.sqlite',sessionModule:auth,authOptions:{fakePasswords:codes},assets})
 const origin=await service.listen()
 delete codes['demo-inactive']
 return {entry:origin+'/d3-j6/demo.html',codes}
}
