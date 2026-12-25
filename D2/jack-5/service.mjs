// D2/jack-5 isolated synthetic service candidate. No network or external table.
import { DatabaseSync } from 'node:sqlite';
import { openSync, closeSync } from 'node:fs';
const roles = ['sales','supervisor','admin','tableOwner'];
const txt = (x,n=160) => typeof x==='string' && x.length>0 && x.length<=n && x.trim()===x && !x.includes('\0');
const positive = x => Number.isSafeInteger(x) && x>0;
const own = (o,keys) => o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
const keyOK = k => own(k,['source','id','version']) && txt(k.source,80) && txt(k.id,120) && positive(k.version);
const keyString = k => JSON.stringify([k.source,k.id,k.version]);
const reject = (code,http=409)=>({ok:false,code,http,synthetic:true});
const success = result => ({ok:true,http:200,synthetic:true,...result});
const q = (db,sql,...args) => db.prepare(sql).get(...args);
const run = (db,sql,...args) => db.prepare(sql).run(...args);
const all = (db,sql,...args) => db.prepare(sql).all(...args);
function connect(path) {
  const db=new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  return db;
}
// Test-fixture bootstrap only; original CRM and production database are never passed here.
export function initializeSynthetic(path,{people,leads}) {
  // Refuse to initialize any existing file, even another empty DB.
  closeSync(openSync(path,'wx',0o600));
  const db=connect(path);
  try {
    db.exec(`
      CREATE TABLE candidate_meta(simulation INTEGER NOT NULL CHECK(simulation=1));
      INSERT INTO candidate_meta VALUES(1);
      CREATE TABLE people(id TEXT PRIMARY KEY, team TEXT NOT NULL, role TEXT NOT NULL
        CHECK(role IN ('sales','supervisor','admin','tableOwner')), active INTEGER NOT NULL CHECK(active IN (0,1))) STRICT;
      CREATE TABLE leads(source TEXT NOT NULL,id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
        team TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('open','owned','stopped')),
        owner TEXT REFERENCES people(id), revision INTEGER NOT NULL CHECK(revision>=0), note TEXT NOT NULL,
        PRIMARY KEY(source,id), CHECK((state='owned' AND owner IS NOT NULL) OR (state<>'owned' AND owner IS NULL))) STRICT;
      CREATE TABLE receipts(actor TEXT NOT NULL,command_id TEXT NOT NULL,fingerprint TEXT NOT NULL,
        result TEXT NOT NULL,PRIMARY KEY(actor,command_id)) STRICT;
      CREATE TABLE audit(seq INTEGER PRIMARY KEY,occurred_at TEXT NOT NULL,team TEXT NOT NULL,
        actor TEXT NOT NULL,command_id TEXT NOT NULL,action TEXT NOT NULL,
        subject TEXT NOT NULL,outcome TEXT NOT NULL,details TEXT NOT NULL,synthetic INTEGER NOT NULL CHECK(synthetic=1)) STRICT;
      CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'audit append only'); END;
      CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'audit append only'); END;
    `);
    db.exec('BEGIN IMMEDIATE');
    for(const p of people) {
      if(!txt(p.id)||!txt(p.team)||!roles.includes(p.role)||typeof p.active!=='boolean') throw Error('INVALID_FIXTURE_PERSON');
      run(db,'INSERT INTO people VALUES(?,?,?,?)',p.id,p.team,p.role,+p.active);
    }
    for(const l of leads) {
      if(!keyOK({source:l.source,id:l.id,version:l.version})||!txt(l.team)||typeof l.note!=='string') throw Error('INVALID_FIXTURE_LEAD');
      if(l.owner!==null) {
        const p=q(db,'SELECT * FROM people WHERE id=?',l.owner);
        if(!p||p.team!==l.team||p.role!=='sales'||!p.active) throw Error('INVALID_FIXTURE_OWNER');
      }
      run(db,'INSERT INTO leads VALUES(?,?,?,?,?,?,?,?)',l.source,l.id,l.version,l.team,l.state,l.owner,0,l.note);
    }
    db.exec('COMMIT');
  } catch(e) { try{db.exec('ROLLBACK')}catch{}; throw e; } finally{db.close()}
}
function normalize(body) {
  const a=body?.action;
  if(!['claim','return','transfer','offboard'].includes(a)||!txt(body?.commandId,120)) return null;
  if(a==='offboard') {
    if(!own(body,['action','commandId','from','to','expected','note'])||!txt(body.from)||!txt(body.to)||
      !txt(body.note,500)||!Array.isArray(body.expected)||body.expected.length>500) return null;
    const seen=new Set(), expected=[];
    for(const item of body.expected) {
      if(!own(item,['key','revision'])||!keyOK(item.key)||!Number.isSafeInteger(item.revision)||item.revision<0) return null;
      const k=keyString(item.key);
      if(seen.has(k)) return null;
      seen.add(k); expected.push({key:{source:item.key.source,id:item.key.id,version:item.key.version},revision:item.revision});
    }
    expected.sort((a,b)=>keyString(a.key).localeCompare(keyString(b.key)));
    return {action:a,commandId:body.commandId,from:body.from,to:body.to,expected,note:body.note};
  }
  const fields=['action','commandId','key','expectedRevision','note'];
  if(a==='transfer') fields.push('to');
  if(!own(body,fields)||!keyOK(body.key)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||
    typeof body.note!=='string'||body.note.length>500||body.note.includes('\0')||
    (a!=='claim'&&!body.note.trim())||(a==='transfer'&&!txt(body.to))) return null;
  const r={action:a,commandId:body.commandId,key:{source:body.key.source,id:body.key.id,version:body.key.version},expectedRevision:body.expectedRevision,note:body.note};
  if(a==='transfer') r.to=body.to;
  return r;
}
const project = l => ({source:l.source,id:l.id,version:l.version,revision:l.revision,team:l.team,state:l.state,owner:l.owner,note:l.note});
export function openCandidate(path,{authenticate}) {
  if(typeof authenticate!=='function') throw Error('SERVER_AUTH_REQUIRED');
  const check=new DatabaseSync(path,{readOnly:true});
  try{if(q(check,'SELECT simulation FROM candidate_meta')?.simulation!==1) throw Error('NOT_SYNTHETIC')}finally{check.close()}
  const db=connect(path);
  // authenticate is a trusted server-side session verifier, never a client role or actor field.
  function principal(session) {
    const id=authenticate(session);
    if(!txt(id)) return null;
    const p=q(db,'SELECT * FROM people WHERE id=?',id);
    return p?.active===1?p:null;
  }
  const allowed = p => p?.role==='sales'||p?.role==='supervisor';
  function audit(p,c,outcome,details) {
    run(db,'INSERT INTO audit(occurred_at,team,actor,command_id,action,subject,outcome,details,synthetic) VALUES(?,?,?,?,?,?,?,?,1)',
      new Date().toISOString(),p.team,p.id,c.commandId,c.action,
      c.key?keyString(c.key):JSON.stringify([c.from,c.to]),outcome,JSON.stringify(details));
  }
  function destination(p,id) {
    const to=q(db,'SELECT * FROM people WHERE id=?',id);
    return to?.active===1&&to.team===p.team&&to.role==='sales'?to:null;
  }
  function apply(p,c) {
    if(!allowed(p)) return {result:reject('FORBIDDEN',403)};
    if(c.action==='offboard') {
      if(p.role!=='supervisor') return {result:reject('FORBIDDEN',403)};
      const from=destination(p,c.from),to=destination(p,c.to);
      if(!from||!to||from.id===to.id) return {result:reject('INVALID_HANDOFF_DESTINATION',422)};
      const rows=all(db,"SELECT * FROM leads WHERE owner=? AND team=? AND state='owned'",from.id,p.team);
      const current=rows.map(r=>({key:{source:r.source,id:r.id,version:r.version},revision:r.revision}))
        .sort((a,b)=>keyString(a.key).localeCompare(keyString(b.key)));
      if(JSON.stringify(current)!==JSON.stringify(c.expected)) return {result:reject('HANDOFF_SNAPSHOT_CHANGED')};
      for(const l of rows) {
        const changed=run(db,"UPDATE leads SET owner=?,revision=revision+1 WHERE source=? AND id=? AND version=? AND revision=? AND owner=? AND state='owned'",
          to.id,l.source,l.id,l.version,l.revision,from.id);
        if(changed.changes!==1) throw Error('HANDOFF_CAS_FAILED');
      }
      if(run(db,'UPDATE people SET active=0 WHERE id=? AND active=1 AND team=?',from.id,p.team).changes!==1) throw Error('HANDOFF_CAS_FAILED');
      const items=rows.map(l=>({before:project(l),after:project(q(db,'SELECT * FROM leads WHERE source=? AND id=?',l.source,l.id))}));
      return {result:success({moved:items.length,from:from.id,to:to.id}),details:{from:from.id,to:to.id,disabled:true,note:c.note,items}};
    }
    const l=q(db,'SELECT * FROM leads WHERE source=? AND id=?',c.key.source,c.key.id);
    if(!l||l.team!==p.team) return {result:reject('NOT_AVAILABLE',404)};
    if(l.version!==c.key.version||l.revision!==c.expectedRevision) return {result:reject('STALE_VERSION_OR_REVISION')};
    if(l.state==='stopped') return {result:reject('STOPPED')};
    let state,owner;
    if(c.action==='claim') {
      if(p.role!=='sales') return {result:reject('FORBIDDEN',403)};
      if(l.state!=='open') return {result:reject('ALREADY_OWNED')};
      state='owned';owner=p.id;
    } else {
      if(l.state!=='owned') return {result:reject('NOT_OWNED')};
      if(p.role==='sales'&&l.owner!==p.id) return {result:reject('NOT_OWNER',403)};
      if(c.action==='return'){state='open';owner=null}
      else {
        const to=destination(p,c.to);
        if(!to||to.id===l.owner) return {result:reject('INVALID_TRANSFER_DESTINATION',422)};
        state='owned';owner=to.id;
      }
    }
    // Even server-authenticated callers must satisfy current version & revision.
    // Existing note survives; the action reason is separately recorded in audit.
    const changed=run(db,'UPDATE leads SET state=?,owner=?,revision=revision+1 WHERE source=? AND id=? AND version=? AND revision=?',
      state,owner,l.source,l.id,l.version,l.revision);
    if(changed.changes!==1) throw Error('LEAD_CAS_FAILED');
    const after=project(q(db,'SELECT * FROM leads WHERE source=? AND id=?',l.source,l.id));
    return {result:success({item:after}),details:{before:project(l),after,note:c.note}};
  }
  return {
    execute(session,body) {
      const c=normalize(body);
      if(!c) return reject('INVALID_COMMAND',400);
      let started=false;
      try {
        db.exec('BEGIN IMMEDIATE');started=true;
        const p=principal(session);
        if(!p){db.exec('ROLLBACK');return reject('UNAUTHENTICATED_OR_INACTIVE',401)}
        // Current identity is checked before even a replay. No client identity or role field is accepted.
        if(!allowed(p)){
          audit(p,c,'DENIED',{code:'FORBIDDEN'});db.exec('COMMIT');return reject('FORBIDDEN',403);
        }
        const fingerprint=JSON.stringify(c);
        const prior=q(db,'SELECT * FROM receipts WHERE actor=? AND command_id=?',p.id,c.commandId);
        if(prior) {
          if(prior.fingerprint!==fingerprint){
            audit(p,c,'DENIED',{code:'COMMAND_ID_CONFLICT'});db.exec('COMMIT');return reject('COMMAND_ID_CONFLICT');
          }
          // Replay historical receipt, not a new mutation or claim of current ownership.
          const result=JSON.parse(prior.result);audit(p,c,'REPLAY',{originalCode:result.code??'OK'});db.exec('COMMIT');
          return {...result,replay:true,historical:true};
        }
        const {result,details}=apply(p,c);
        audit(p,c,result.ok?'APPLIED':'DENIED',details??{code:result.code});
        run(db,'INSERT INTO receipts VALUES(?,?,?,?)',p.id,c.commandId,fingerprint,JSON.stringify(result));
        db.exec('COMMIT');return result;
      } catch(e) {
        if(started)try{db.exec('ROLLBACK')}catch{}
        // No partial committed operation is returned as success. A new attempt may need readback.
        const busy=/busy|locked/i.test(String(e.message));
        return reject(busy?'RETRYABLE_BUSY':'TRANSACTION_ROLLED_BACK',busy?503:500);
      }
    },
    read(session,key) {
      if(!keyOK(key))return reject('INVALID_KEY',400);
      const p=principal(session);
      if(!p)return reject('UNAUTHENTICATED_OR_INACTIVE',401);
      if(!allowed(p))return reject('FORBIDDEN',403);
      const l=q(db,'SELECT * FROM leads WHERE source=? AND id=?',key.source,key.id);
      if(!l||l.team!==p.team)return reject('NOT_AVAILABLE',404);
      if(l.version!==key.version)return reject('STALE_VERSION_OR_REVISION');
      return success({item:project(l)});
    },
    auditForSupervisor(session) {
      const p=principal(session);
      if(!p)return reject('UNAUTHENTICATED_OR_INACTIVE',401);
      if(p.role!=='supervisor')return reject('FORBIDDEN',403);
      return success({events:all(db,'SELECT * FROM audit WHERE team=? ORDER BY seq',p.team).map(a=>({...a,details:JSON.parse(a.details)}))});
    },
    handoffSnapshot(session,from) {
      const p=principal(session);
      if(!p)return reject('UNAUTHENTICATED_OR_INACTIVE',401);
      if(p.role!=='supervisor')return reject('FORBIDDEN',403);
      if(!destination(p,from))return reject('NOT_AVAILABLE',404);
      const rows=all(db,"SELECT * FROM leads WHERE team=? AND owner=? AND state='owned'",p.team,from);
      return success({expected:rows.map(r=>({key:{source:r.source,id:r.id,version:r.version},revision:r.revision})).sort((a,b)=>keyString(a.key).localeCompare(keyString(b.key)))});
    },
    close(){db.close()}
  };
}
