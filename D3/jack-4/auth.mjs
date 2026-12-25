import {createServer} from 'node:http';
import {randomBytes,createHash,scryptSync,timingSafeEqual} from 'node:crypto';

export const SYNTHETIC_EMPLOYEES=Object.freeze([
  ['demo-sales-a','sales','east',true],['demo-sales-b','sales','east',true],
  ['demo-supervisor','supervisor','east',true],['demo-admin','admin','east',true],
  ['demo-table','tableOwner','east',true],['demo-inactive','sales','east',false],
].map(([id,role,team,active])=>Object.freeze({id,role,team,active})));
const COOKIE='d3_team_session';
const digest=s=>createHash('sha256').update(s).digest('hex');
const tokenOK=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const text=s=>typeof s==='string'&&s.length>0&&s.length<=120;
const shape=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const principal=p=>({userId:p.id,role:p.role,team:p.team,active:p.active,simulated:true});

export function createSessionAuth({fakePasswords,now=()=>Date.now(),ttlMs=900_000}={}) {
  if(!Number.isSafeInteger(ttlMs)||ttlMs<1000||ttlMs>900_000) throw Error('Invalid session lifetime');
  const accounts=new Map(),seen=new Set();
  for(const person of SYNTHETIC_EMPLOYEES) {
    const pw=fakePasswords?.[person.id];
    if(!text(pw)||!pw.startsWith('D3-SYNTH-')||pw.length<22||seen.has(pw))throw Error('Requires six distinct synthetic passwords');
    seen.add(pw);
    const salt=randomBytes(16);
    accounts.set(person.id,{...person,salt,passwordDigest:scryptSync(pw,salt,32)});
  }
  const dummySalt=randomBytes(16),dummy=scryptSync(randomBytes(32),dummySalt,32);
  const sessions=new Map();
  let failCount=0, failUntil=0;
  function cleanup(t){for(const [k,v] of sessions)if(v.until<=t)sessions.delete(k);}
  function resolveSession(token){
    if(!tokenOK(token))return null;
    const t=now();cleanup(t);
    const row=sessions.get(digest(token));const account=row&&accounts.get(row.userId);
    return row&&row.until>t&&account?.active?principal(account):null;
  }
  function authenticate(token){return resolveSession(token)?.userId??null;}
  function logout(token){if(tokenOK(token))sessions.delete(digest(token));}
  function revokeEmployee(userId){
    const person=accounts.get(userId);
    if(!person)return false;
    person.active=false;
    for(const [k,s] of sessions)if(s.userId===userId)sessions.delete(k);
    return true;
  }
  function login(body,prior=null){
    const t=now();cleanup(t);
    if(t>=failUntil){failCount=0;failUntil=t+60_000;}
    if(failCount>=8)return {ok:false,status:429};
    const valid=shape(body,['username','password'])&&text(body.username)&&text(body.password);
    const account=valid?accounts.get(body.username):null;
    const matches=timingSafeEqual(scryptSync(valid?body.password:'invalid',account?.salt??dummySalt,32),account?.passwordDigest??dummy);
    if(!valid||!matches||!account?.active){failCount++;return {ok:false,status:401};}
    failCount=0;logout(prior);
    if(sessions.size>=100)return {ok:false,status:503};
    const token=randomBytes(32).toString('hex');
    sessions.set(digest(token),{userId:account.id,until:t+ttlMs});
    return {ok:true,status:200,token,principal:principal(account)};
  }
  function requestToken(req){
    const cookie=req.headers.cookie;if(typeof cookie!=='string')return null;
    const matches=cookie.split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));
    if(matches.length!==1)return null;
    const t=matches[0].slice(COOKIE.length+1);
    return tokenOK(t)?t:null;
  }
  return Object.freeze({login,resolveSession,authenticate,logout,revokeEmployee,requestToken,ttlSeconds:Math.floor(ttlMs/1000)});
}
class InputError extends Error {constructor(status){super('bad input');this.status=status;}}
function jsonBody(req){
  if(!/^application\/json(?:;.*)?$/i.test(req.headers['content-type']??'')){req.resume();return Promise.reject(new InputError(415));}
  return new Promise((resolve,reject)=>{
    let chunks=[],bytes=0,over=false;
    req.on('data',b=>{if(over)return;bytes+=b.length;if(bytes>8192){chunks=[];over=true;}else chunks.push(b);});
    req.on('end',()=>{if(over){reject(new InputError(413));return;}try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(new InputError(400));}});
    req.on('error',()=>reject(new InputError(400)));
  });
}
const cookieHeader=(token,maxAge)=>COOKIE+'='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+maxAge;
const baseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none';"};
function send(res,status,body,headers={}){
  res.writeHead(status,{...baseHeaders,'Content-Type':'application/json; charset=utf-8',...headers});
  res.end(typeof body==='string'?body:JSON.stringify(body));
}
export function createTeamServer({auth,routes={},assets={}}){
  if(!auth||typeof auth.resolveSession!=='function'||typeof auth.authenticate!=='function')throw Error('Requires server-side auth');
  const routeMap=routes instanceof Map?new Map(routes):new Map(Object.entries(routes));
  const assetMap=assets instanceof Map?new Map(assets):new Map(Object.entries(assets));
  const server=createServer(async(req,res)=>{
    try {
      const address=server.address();
      const host='127.0.0.1:'+address?.port;
      if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==host){req.resume();send(res,403,{error:'不可用'});return;}
      if((req.method==='POST'||req.headers.origin!==undefined)&&req.headers.origin!=='http://'+host){
        req.resume();send(res,403,{error:'请求来源无效'});return;
      }
      const path=req.url,verb=req.method,token=auth.requestToken(req);
      if(verb==='GET'&&assetMap.has(path)&&!path.startsWith('/api/')){
        const asset=assetMap.get(path);
        if(typeof asset.body!=='string'||typeof asset.contentType!=='string')throw Error('Invalid static asset');
        send(res,200,asset.body,{'Content-Type':asset.contentType});return;
      }
      if(verb==='POST'&&path==='/api/login'){
        const result=auth.login(await jsonBody(req),token);
        if(!result.ok){send(res,result.status,{error:result.status===401?'账号或口令无效':'请稍后再试'});return;}
        send(res,200,{principal:result.principal},{'Set-Cookie':cookieHeader(result.token,auth.ttlSeconds)});return;
      }
      if(verb==='POST'&&path==='/api/logout'){
        if(!shape(await jsonBody(req),[])){send(res,400,{error:'请求字段无效'});return;}
        auth.logout(token);send(res,200,{loggedOut:true},{'Set-Cookie':cookieHeader('',0)});return;
      }
      if(verb==='GET'&&path==='/api/session'){
        const p=auth.resolveSession(token);if(!p){send(res,401,{error:'请登录'});return;}
        send(res,200,{principal:p});return;
      }
      const plugin=routeMap.get(verb+' '+path);
      if(!plugin||(verb!=='POST'&&verb!=='GET')){req.resume();send(res,404,{error:'不存在'});return;}
      const body=verb==='POST'?await jsonBody(req):undefined;
      // Recheck after reading request, before dispatch. The browser never supplies a trusted identity.
      const p=auth.resolveSession(token);
      if(!p){send(res,401,{error:'请登录'});return;}
      const forbidden=['userId','actor','role','principal','team','token','employeeId','active'];
      if(body!==undefined&&(body===null||typeof body!=='object'||Array.isArray(body)||forbidden.some(k=>Object.hasOwn(body,k)))){
        send(res,400,{error:'禁止客户端声明身份'});return;
      }
      const handle=typeof plugin==='function'?plugin:plugin.handle;
      if(typeof plugin!=='function'&&(!Array.isArray(plugin.roles)||!plugin.roles.includes(p.role))){
        send(res,403,{error:'无权限'});return;
      }
      if(typeof handle!=='function')throw Error('Invalid server-side route');
      // A trusted plugin must recheck current DB authority in its own transaction via auth.authenticate(token).
      const result=await handle({token,principal:p,body});
      if(!result||!Number.isInteger(result.status)||result.status<200||result.status>599||
         result.body===null||typeof result.body!=='object')throw Error('Invalid route result');
      const json=JSON.stringify(result.body);
      if(typeof json!=='string'||(token&&json.includes(token)))throw Error('Secret-bearing route result refused');
      send(res,result.status,json);
    } catch(e) {
      if(!res.headersSent)send(res,e instanceof InputError?e.status:500,{error:'请求未处理'});
      else res.end();
    }
  });
  server.requestTimeout=10000;server.headersTimeout=5000;
  return server;
}
export function loopback(server,port=0){
  return new Promise((resolve,reject)=>{
    server.once('error',reject);server.listen(port,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port));
  });
}
