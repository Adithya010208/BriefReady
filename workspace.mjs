import {DatabaseSync} from 'node:sqlite';
import {approve,propose,demoRequest,demoDecision,demoChange} from './proof.mjs';
import {openJobs} from './jobs.mjs';
import {pushEnabled,gmailSending,metaSending,identify,watch,changes,recipient,sendReply,messageDigest} from './gateway.mjs';
import {randomBytes, randomUUID, createHash, scryptSync, timingSafeEqual} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {analyse} from './dist/engine.mjs';
import {multilingualRecords,detectLanguage} from './dist/language.mjs';
import {importMessages} from './intake.mjs';
import {integrationFlags,seal,unseal,googleStart,exchangeGoogle,freshGoogle,revokeGoogle,gmailSearch,gmailImport,gmailLabels,gmailLabelPage} from './integrations.mjs';
import {acceptanceStatuses,trackerStatuses,reviewActions,builtIns,calculateQuote,briefSnapshot,suggestChanges,classifyMessage,questionTypes,inboxStatuses} from './dist/lifecycle.mjs';

const now=()=>new Date().toISOString();
const digest=value=>createHash('sha256').update(value).digest('hex');
const encode=value=>JSON.stringify(value);
const decode=value=>JSON.parse(value);
const token=()=>randomBytes(32).toString('base64url');
const bounded=(v,max=4000)=>typeof v==='string'?v.slice(0,max).trim():'';
const date=v=>/^\d{4}-\d\d-\d\d$/.test(v||'')&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:'';
const validToken=s=>/^[A-Za-z0-9_-]{43}$/.test(s||'');
const fail=(status,message)=>Object.assign(new Error(message),{status});
const bad=message=>{throw fail(400,message);};
const conflict=message=>{throw fail(409,message);};
const missing=()=>{throw fail(404,'This record is unavailable.');};
const item=(items,id)=>items.find(x=>x.id===id)||missing();
const addAudit=(p,event,note='')=>{p.audit.unshift({id:randomUUID(),event,note,at:now()});p.audit=p.audit.slice(0,100);};
const locales=['English','Tamil','Tanglish'];
const priorities=['High','Medium','Low'];

export function openWorkspace({externalAnalysis}={}) {
  const monitorEnabled=integrationFlags.gmail&&process.env.BRIEFREADY_GMAIL_MONITOR==='1';
  const monitorInterval=Math.min(3600,Math.max(1,Number(process.env.BRIEFREADY_GMAIL_POLL_SECONDS)||60))*1000;
  const activeMonitors=new Set();
  const path=process.env.BRIEFREADY_DB||resolve('.data','briefready.db');
  if(path!==':memory:')mkdirSync(dirname(resolve(path)),{recursive:true});
  const db=new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, salt TEXT NOT NULL, password TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expiry INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_expiry on sessions(expiry);
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS project_owner on projects(owner);
    CREATE TABLE IF NOT EXISTS inbox(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, project TEXT REFERENCES projects(id) ON DELETE SET NULL, dedupe TEXT NOT NULL, data TEXT NOT NULL, UNIQUE(owner,dedupe));
    CREATE INDEX IF NOT EXISTS inbox_owner on inbox(owner);
    CREATE TABLE IF NOT EXISTS shares(hash TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, expires INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS project_shares on shares(project);
    CREATE TABLE IF NOT EXISTS gmail_connections(owner TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, sealed TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS oauth_states(hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, sealed TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS gmail_monitors(
      owner TEXT PRIMARY KEY REFERENCES gmail_connections(owner) ON DELETE CASCADE,
      generation TEXT NOT NULL UNIQUE, label TEXT NOT NULL, name TEXT NOT NULL,
      page TEXT NOT NULL DEFAULT '', checked TEXT, imported INTEGER NOT NULL DEFAULT 0,
      skipped INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'Ready', due INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS gmail_monitor_seen(
      generation TEXT NOT NULL REFERENCES gmail_monitors(generation) ON DELETE CASCADE,
      message TEXT NOT NULL, PRIMARY KEY(generation,message)
    );
    CREATE TABLE IF NOT EXISTS proof_jobs(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      state TEXT NOT NULL DEFAULT 'Queued', spec TEXT NOT NULL, results TEXT NOT NULL DEFAULT '[]',
      attempts INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, due INTEGER NOT NULL DEFAULT 0, finished INTEGER
    );
    CREATE INDEX IF NOT EXISTS proof_due ON proof_jobs(state,due);
    CREATE INDEX IF NOT EXISTS proof_project ON proof_jobs(project);
    CREATE INDEX IF NOT EXISTS proof_quota ON proof_jobs(owner,created);
    CREATE TABLE IF NOT EXISTS gmail_watches(
      generation TEXT PRIMARY KEY REFERENCES gmail_monitors(generation) ON DELETE CASCADE,
      mailbox TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL, cursor TEXT NOT NULL,
      full INTEGER NOT NULL DEFAULT 1, token TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS outgoing(
      id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      message TEXT NOT NULL REFERENCES inbox(id) ON DELETE CASCADE,
      contentHash TEXT NOT NULL,approved TEXT NOT NULL,provider TEXT, state TEXT NOT NULL,
      UNIQUE(owner,message,contentHash)
    );
    CREATE INDEX IF NOT EXISTS outgoing_owner ON outgoing(owner,provider);
    CREATE TABLE IF NOT EXISTS judge_sessions(owner TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,expiry INTEGER NOT NULL);
    PRAGMA user_version=6;
  `);
  const row=(sql,...args)=>db.prepare(sql).get(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  const tx=fn=>{
    db.exec('BEGIN IMMEDIATE');
    try {const result=fn();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  };
  const jobs=openJobs({db,tx,row,run,all});
  const judgeRequest=req=>req.headers['x-briefready-demo']==='judge';
  const account=req=>{
    const judge=judgeRequest(req);
    const cookie=judge?/(?:^|;\s*)briefready_judge=([^;]+)/:/(?:^|;\s*)briefready_session=([^;]+)/;
    const id=req.headers.cookie?.match(cookie)?.[1];
    if(!validToken(id))return null;
    const user=row('SELECT a.id,a.email,a.name,a.settings,j.expiry AS demoExpiry FROM accounts a JOIN sessions s ON s.owner=a.id LEFT JOIN judge_sessions j ON j.owner=a.id WHERE s.hash=? AND s.expiry>?',digest(id),Date.now());
    return user&&Boolean(user.demoExpiry)===judge?user:null;
  };
  const sessionCookie=(id,age)=>'briefready_session='+id+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(process.env.BRIEFREADY_SECURE_COOKIE==='1'?'; Secure':'');
  const accountSummary=a=>({id:a.id,email:a.email,name:a.name,...(a.demoExpiry?{demoExpiry:a.demoExpiry}:{})});
  const judgeCookie=(key,age)=>sessionCookie(key,age).replace('briefready_session=','briefready_judge=');
  const purgeJudges=()=>run('DELETE FROM accounts WHERE id IN (SELECT owner FROM judge_sessions WHERE expiry<=?)',Date.now());
  purgeJudges();
  const cleanup=setInterval(purgeJudges,60000).unref();
  const validateInput=(text,max=20000)=>{const value=bounded(text,max+1);if(!value||value.length>max)bad('Enter between 1 and '+max.toLocaleString()+' characters.');return value;};
  const originalSource=text=>{
    if(typeof text!=='string'||!text.trim()||text.length>20000)bad('Enter between 1 and 20,000 characters.');
    return text;
  };
  const projectFor=(owner,id)=>decode((row('SELECT data FROM projects WHERE owner=? AND id=?',owner,id)||missing()).data);
  const saveProject=(owner,p)=>{p.updated=now();p.revision++;run('UPDATE projects SET data=? WHERE owner=? AND id=?',encode(p),owner,p.id);return p;};
  const shared=(key)=>{
    if(!validToken(key))missing();
    const s=row('SELECT * FROM shares WHERE hash=?',digest(key));
    if(!s||s.revoked||s.expires<=Date.now())missing();
    return {...s,document:decode(s.data)};
  };
  const settings=a=>({templates:[],catalogue:[],...decode(a.settings)});
  function insertMessages(owner,records){
    let inserted=0,skipped=0;
    for(const m of records){
      if(m.skipped){skipped++;continue;}
      const {key,...data}=m;
      data.conversation=digest([owner,data.source,data.account||'',data.threadId||key].join(':'));
      if(data.source==='Gmail'&&data.providerId&&row("SELECT id FROM inbox WHERE owner=? AND json_extract(data,'$.source')='Gmail' AND json_extract(data,'$.providerId')=? AND json_extract(data,'$.account') IS ?",owner,data.providerId,data.account||null))continue;
      data.processing='Needs review';
      inserted+=Number(run('INSERT OR IGNORE INTO inbox(id,owner,project,dedupe,data) VALUES(?,?,NULL,?,?)',randomUUID(),owner,key,encode({...data,status:classifyMessage(data.body),unread:true,received:now()})).changes);
    }
    return {inserted,duplicates:records.length-inserted-skipped,skipped};
  }
  const storeMessages=(owner,records)=>tx(()=>insertMessages(owner,records));
  function receive({owner,ownerId,messages,statuses=[]}){
    const user=row('SELECT id FROM accounts WHERE id=? AND email=?',ownerId,owner.toLowerCase());
    if(!user)throw fail(503,'The configured intake workspace is unavailable.');
    return tx(()=>{
      for(const event of statuses){
        const rank=['Approved','Submitted','sent','delivered','read','failed'];
        const old=row('SELECT state FROM outgoing WHERE owner=? AND provider=?',user.id,event.id);
        if(old&&rank.indexOf(event.status)>rank.indexOf(old.state))
          run('UPDATE outgoing SET state=? WHERE owner=? AND provider=?',event.status,user.id,event.id);
      }
      return insertMessages(user.id,messages);
    });
  }
  const gmailRecord=owner=>row('SELECT sealed FROM gmail_connections WHERE owner=?',owner);
  function gmailIdentity(owner){
    const record=gmailRecord(owner);
    if(!record||!integrationFlags.gmail)return {};
    try{
      const {email,send}=unseal(record.sealed,owner);
      return {email,send:send&&gmailSending,allowSend:gmailSending};
    }catch{return {error:'Reconnect Gmail to restore access.'};}
  }
  function canReply(owner,m,identity){
    if(m.source==='Gmail')return identity.send&&identity.email&&identity.email===m.account;
    return m.source==='WhatsApp Business'&&integrationFlags.whatsapp&&metaSending&&
      owner===process.env.WHATSAPP_OWNER_ID&&m.account===process.env.WHATSAPP_PHONE_ID;
  }
  async function reply(a,body){
    const original=row('SELECT data FROM inbox WHERE owner=? AND id=?',a.id,body.id);
    if(!original)missing();
    const m=decode(original.data),address=recipient(m);
    if(!address||!canReply(a.id,m,gmailIdentity(a.id))||body.approved!==true||body.recipient!==address)
      throw fail(403,'Check the connected account and confirm the recipient before sending.');
    const text=validateInput(body.text,4000);
    const connection=m.source==='Gmail'?(await gmailConnection(a.id,gmailRecord(a.id))).connection:null;
    const id=randomUUID();
    const inserted=run("INSERT OR IGNORE INTO outgoing(id,owner,message,contentHash,approved,state) VALUES(?,?,?,?,?,'Approved')",
      id,a.id,body.id,messageDigest(text),now());
    if(!inserted.changes)conflict('An identical reply is already recorded. Check the provider before retrying.');
    try{
      const provider=await sendReply(m,text,connection);
      if(!provider)throw Error();
      run("UPDATE outgoing SET provider=?,state='Submitted' WHERE id=?",provider,id);
      return {id,state:'Submitted'};
    }catch(error){
      run("UPDATE outgoing SET state='Check provider' WHERE id=?",id);
      throw fail(error.status===409?409:502,error.status===409?error.message:'Delivery is unconfirmed. Check the provider before retrying.');
    }
  }
  const putGmail=(owner,data)=>run('INSERT INTO gmail_connections(owner,sealed) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET sealed=excluded.sealed',owner,seal(data,owner));
  const monitorRecord=owner=>row('SELECT * FROM gmail_monitors WHERE owner=?',owner);
  const monitorStatus=owner=>{
    if(!monitorEnabled)return {available:false};
    const monitor=monitorRecord(owner);
    return {available:true,intervalSeconds:monitorInterval/1000,subscription:monitor&&{
      label:monitor.name,checked:monitor.checked,imported:monitor.imported,skipped:monitor.skipped,state:monitor.state,
      push:Boolean(pushEnabled&&row('SELECT generation FROM gmail_watches WHERE generation=? AND expires>?',monitor.generation,Date.now()))
    }};
  };
  async function gmailConnection(owner,record){
    const old=unseal(record.sealed,owner);
    const connection=await freshGoogle(old);
    let sealed=record.sealed;
    if(connection!==old){
      sealed=seal(connection,owner);
      const changed=run('UPDATE gmail_connections SET sealed=? WHERE owner=? AND sealed=?',sealed,owner,record.sealed).changes;
      if(!changed)throw fail(409,'The Gmail connection changed. Try again.');
    }
    return {connection,sealed};
  }
  async function syncPage(monitor,connection){
    const {generation,label,page}=monitor;
    if(pushEnabled&&connection.email){
      let subscription=row('SELECT * FROM gmail_watches WHERE generation=?',generation);
      if(!subscription||subscription.expires<Date.now()+86400000){
        try{
          const result=await watch(connection,label);
          if(monitorRecord(monitor.owner)?.generation!==generation)throw fail(409,'Connection changed.');
          run('INSERT INTO gmail_watches(generation,mailbox,expires,cursor) VALUES(?,?,?,?) ON CONFLICT(generation) DO UPDATE SET expires=excluded.expires',
            generation,digest(connection.email),Number(result.expiration),result.historyId);
          subscription=row('SELECT * FROM gmail_watches WHERE generation=?',generation);
        }catch(error){
          if(error.status===401||error.status===409)throw error;
          return gmailLabelPage(connection,label,page);
        }
      }
      if(!subscription.full){
        try{
          const delta=await changes(connection,label,subscription.cursor,subscription.token);
          return {ids:delta.ids,next:'',delta};
        }catch(error){
          if(![400,404].includes(error.providerStatus))throw error;
          run('DELETE FROM gmail_watches WHERE generation=?',generation);
          throw error;
        }
      }
    }
    return gmailLabelPage(connection,label,page);
  }
  async function pollMonitor(owner){
    if(activeMonitors.has(owner))return;
    const monitor=monitorRecord(owner),record=gmailRecord(owner);
    if(!monitor||!record||monitor.state==='Reconnect required'||monitor.state==='Label unavailable')return;
    activeMonitors.add(owner);
    try{
      const {connection}=await gmailConnection(owner,record);
      if(monitorRecord(owner)?.generation!==monitor.generation)return;
      if(!monitor.page&&!(await gmailLabels(connection)).some(label=>label.id===monitor.label)){
        run("UPDATE gmail_monitors SET checked=?,state='Label unavailable' WHERE generation=?",now(),monitor.generation);
        return;
      }
      if(monitorRecord(owner)?.generation!==monitor.generation)return;
      const page=await syncPage(monitor,connection);
      if(monitorRecord(owner)?.generation!==monitor.generation)return;
      const ids=[...new Set(page.ids)].filter(id=>!row('SELECT 1 FROM gmail_monitor_seen WHERE generation=? AND message=?',monitor.generation,id));
      const messages=[];
      for(let i=0;i<ids.length;i+=12){
        if(monitorRecord(owner)?.generation!==monitor.generation)return;
        messages.push(...await gmailImport(connection,ids.slice(i,i+12),monitor.label));
      }
      tx(()=>{
        if(monitorRecord(owner)?.generation!==monitor.generation)return;
        const result=insertMessages(owner,messages.filter(message=>!message.unavailable));
        if(page.delta){
          run("UPDATE gmail_watches SET token=?,cursor=CASE WHEN ?='' THEN ? ELSE cursor END WHERE generation=?",
            page.delta.next,page.delta.next,page.delta.cursor,monitor.generation);
        }else if(!page.next)run('UPDATE gmail_watches SET full=0 WHERE generation=?',monitor.generation);
        for(const [index,id] of ids.entries()){
          if(!messages[index].unavailable)run('INSERT OR IGNORE INTO gmail_monitor_seen VALUES(?,?)',monitor.generation,id);
        }
        run("UPDATE gmail_monitors SET page=?,checked=?,imported=imported+?,skipped=skipped+?,state='Ready',due=? WHERE generation=?",
          page.next,now(),result.inserted,result.skipped,Date.now()+monitorInterval,monitor.generation);
      });
    }catch(error){
      const state=error.status===401?'Reconnect required':'Will retry';
      run('UPDATE gmail_monitors SET page=?,checked=?,state=?,due=? WHERE generation=?',
        error.providerStatus===400?'':monitor.page,now(),state,Date.now()+monitorInterval,monitor.generation);
    }finally{activeMonitors.delete(owner);}
  }
  let monitorTask;
  const monitorTimer=monitorEnabled?setInterval(()=>{
    if(monitorTask)return;
    const next=row("SELECT owner FROM gmail_monitors WHERE due<=? AND state IN ('Ready','Will retry') ORDER BY due LIMIT 1",Date.now());
    if(next)monitorTask=pollMonitor(next.owner).catch(()=>console.error('Gmail monitor could not save its status.'))
      .finally(()=>{monitorTask=undefined;});
  },Math.min(monitorInterval,5000)).unref():null;
  function wake(email){
    if(monitorEnabled&&pushEnabled)run('UPDATE gmail_monitors SET due=0 WHERE generation IN (SELECT generation FROM gmail_watches WHERE mailbox=?)',digest(email));
  }
  const oauthCookie=(state,age)=>'briefready_oauth='+state+'; Path=/api/work/gmail/callback; SameSite=Lax; Secure; HttpOnly; Max-Age='+age;
  async function gmailCallback(req,res,url){
    const state=url.searchParams.get('state'), cookie=req.headers.cookie?.match(/(?:^|;\s*)briefready_oauth=([^;]+)/)?.[1];
    if(!integrationFlags.gmail||!validToken(state)||state!==cookie)throw fail(403,'The Gmail authorization session is invalid or expired.');
    const x=row('SELECT * FROM oauth_states WHERE hash=? AND expires>?',digest(state),Date.now());
    if(!x)throw fail(403,'The Gmail authorization session expired.');
    run('DELETE FROM oauth_states WHERE hash=?',digest(state));
    res.setHeader('Set-Cookie',oauthCookie('',0));
    const code=url.searchParams.get('code');
    if(code){
      if(code.length>2048)bad('Invalid Gmail authorization code.');
      const consent=unseal(x.sealed,x.owner);
      const connection=await exchangeGoogle(code,consent.verifier);
      connection.send=Boolean(consent.send&&connection.send);
      connection.email=await identify(connection);
      tx(()=>{
        run('DELETE FROM gmail_monitors WHERE owner=?',x.owner);
        putGmail(x.owner,connection);
      });
    }
    res.writeHead(303,{Location:'/business?gmail='+(code?'connected':'cancelled'),'Cache-Control':'no-store'});
    res.end();
  }
  async function gmailOperation(a,op,body,res){
    if(!integrationFlags.gmail)throw fail(503,'Gmail OAuth is unconfigured. Use email file import.');
    if(['labels','monitor-start','monitor-stop','monitor-check'].includes(op)&&!monitorEnabled)throw fail(503,'Gmail label monitoring is unavailable.');
    if(op==='start'){
      const send=body.send===true&&gmailSending;
      const state=token(),verifier=token(),uri=googleStart(state,verifier,send);
      run('DELETE FROM oauth_states WHERE expires<=? OR owner=?',Date.now(),a.id);
      run('INSERT INTO oauth_states(hash,owner,sealed,expires) VALUES(?,?,?,?)',digest(state),a.id,seal({verifier,send},a.id),Date.now()+600000);
      res.setHeader('Set-Cookie',oauthCookie(state,600));
      return {uri};
    }
    const record=gmailRecord(a.id);
    if(!record)throw fail(409,'Connect Gmail first.');
    if(op==='disconnect'){
      tx(()=>{
        run('DELETE FROM oauth_states WHERE owner=?',a.id);
        run('DELETE FROM gmail_connections WHERE owner=?',a.id);
      });
      try{await revokeGoogle(unseal(record.sealed,a.id));return {revoked:true};}
      catch{return {revoked:false};}
    }
    if(op==='monitor-stop'){
      run('DELETE FROM gmail_monitors WHERE owner=?',a.id);
      return monitorStatus(a.id);
    }
    if(op==='monitor-check'){
      await pollMonitor(a.id);
      return monitorStatus(a.id);
    }
    if(!['search','import','labels','monitor-start'].includes(op))missing();
    try{
      const {connection,sealed}=await gmailConnection(a.id,record);
      if(op==='labels')return await gmailLabels(connection);
      if(op==='monitor-start'){
        const labels=await gmailLabels(connection);
        const label=labels.find(x=>x.id===body.label);
        if(!label)bad('Choose an existing custom Gmail label.');
        tx(()=>{
          if(gmailRecord(a.id)?.sealed!==sealed)conflict('The Gmail connection changed. Try again.');
          if(monitorRecord(a.id)?.label===label.id)return;
          run('DELETE FROM gmail_monitors WHERE owner=?',a.id);
          run('INSERT INTO gmail_monitors(owner,generation,label,name) VALUES(?,?,?,?)',a.id,randomUUID(),label.id,label.name);
        });
        return monitorStatus(a.id);
      }
      if(op==='search')return await gmailSearch(connection,body.query);
      const messages=await gmailImport(connection,body.ids);
      return tx(()=>{
        if(gmailRecord(a.id)?.sealed!==sealed)conflict('The Gmail connection changed. Try again.');
        return insertMessages(a.id,messages);
      });
    }catch(err){
      if(err.status===401)throw fail(409,err.message);
      throw err;
    }
  }
  function storeSettings(w,next){run('UPDATE accounts SET settings=? WHERE id=?',encode(next),w.id);return next;}
  function addQuestionTracker(q){
    return {...q,owner:'',followUp:'',status:q.reviewed?'Resolved':'Not sent',created:now(),updated:now()};
  }
  function analyseLocally(source,language){
    const records=multilingualRecords(source,language);
    const result=analyse(source,records||undefined);
    if(records)result.mode='Local multilingual analysis';
    result.language=detectLanguage(source);
    return result;
  }
  const authRoutes=new Set(['register','login','logout']);
  async function authentication(req,res,op,body) {
    if(op==='logout'){
      const id=req.headers.cookie?.match(/(?:^|;\s*)briefready_session=([^;]+)/)?.[1];
      if(validToken(id))run('DELETE FROM sessions WHERE hash=?',digest(id));
      res.setHeader('Set-Cookie',sessionCookie('',0));
      return {ok:true};
    }
    const email=bounded(body.email,280).toLowerCase(),password=typeof body.password==='string'?body.password:'';
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||password.length<12||password.length>200)bad('Enter a valid email address and a password of 12 to 200 characters.');
    let user=row('SELECT * FROM accounts WHERE email=?',email);
    if(op==='register'){
      if(process.env.BRIEFREADY_ALLOW_SIGNUP==='0')throw fail(403,'Workspace registration is disabled.');
      if(user)conflict('This email is already registered. Sign in to continue.');
      const name=validateInput(body.name,120),salt=randomBytes(16).toString('hex');
      user={id:randomUUID(),email,name,salt,password:scryptSync(password,salt,64).toString('hex')};
      run('INSERT INTO accounts(id,email,name,salt,password) VALUES(?,?,?,?,?)',user.id,email,name,salt,user.password);
    }else{
      const candidate=scryptSync(password,user?.salt||'briefready-auth-fallback',64);
      if(!user||!timingSafeEqual(candidate,Buffer.from(user.password,'hex')))throw fail(401,'The email or password did not match.');
    }
    run('DELETE FROM sessions WHERE expiry<=?',Date.now());
    const id=token(),age=60*60*24*7;
    run('INSERT INTO sessions(hash,owner,expiry) VALUES(?,?,?)',digest(id),user.id,Date.now()+age*1000);
    res.setHeader('Set-Cookie',sessionCookie(id,age));
    return {account:accountSummary(user)};
  }
  function patchTemplate(p,a,id) {
    const t=[...builtIns,...settings(a).templates].find(t=>t.id===id);
    if(!t)missing();
    p.template=t.name;
    if(!p.analysis)return;
    for(const text of t.questions) {
      if(p.analysis.questions.some(q=>q.text===text))continue;
      const n=Math.max(0,...p.analysis.requirements.map(x=>x.id),...p.analysis.questions.map(x=>x.id))+1;
      const reason='Suggested by the '+t.name+' template. This decision is unconfirmed.';
      p.analysis.requirements.push({id:n,title:text,category:'Acceptance',status:'missing',quote:'',start:-1,reason,output:false,question:text,priority:'Medium'});
      p.analysis.questions.push(addQuestionTracker({id:n,text,reason,priority:'Medium',answer:'',reviewed:''}));
    }
  }
  function createShare(p,a,body) {
    const kind=body.kind;
    if(!['clarification','scope','acceptance'].includes(kind))bad('Choose what to share.');
    const hours=Number(body.hours||168);
    if(!Number.isInteger(hours)||hours<1||hours>720)bad('Choose an expiry between 1 hour and 30 days.');
    const ids=Array.isArray(body.ids)?body.ids:[];
    let document={kind,title:p.title,business:a.name,version:null,replies:[],created:now(),allowCorrections:body.allowCorrections===true,partial:body.partial===true};
    if(kind==='clarification'){
      const selected=p.analysis?.questions.filter(q=>ids.includes(q.id)&&!q.reviewed)||[];
      if(!selected.length)bad('Select at least one unresolved question.');
      document.questions=selected.map(q=>{
        const cfg=body.types?.[q.id]||{};
        const type=questionTypes.includes(cfg.type)?cfg.type:'Long text';
        const options=Array.isArray(cfg.options)?[...new Set(cfg.options.map(x=>bounded(x,120)).filter(Boolean))].slice(0,20):[];
        if(['Choice','Multiple selection'].includes(type)&&options.length<2)bad('Enter at least two options for choice questions.');
        return {id:q.id,text:q.text,reason:q.reason,type,options,comparisons:(p.analysis.impacts||[]).filter(i=>i.question===q.text).map(i=>({title:i.title,headers:i.headers||['Dimension',i.a,i.b],rows:i.rows}))};
      });
      document.version=p.revision;
    }else if(kind==='scope'){
      const base=p.baselines.at(-1);
      if(!base)bad('Save a reviewed scope baseline first.');
      document.version=base.version;document.brief=base.brief;
    }else{
      const selected=p.acceptance.filter(x=>ids.includes(x.id)&&x.approved&&!x.stale);
      if(!selected.length)bad('Select approved acceptance criteria to share.');
      document.version=p.baselines.at(-1)?.version||null;
      document.acceptance=selected.map(x=>({id:x.id,title:x.title,criteria:x.criteria}));
      if(body.report)document.report=validateInput(body.report,12000);
    }
    const id=randomUUID(),key=token(),expires=Date.now()+hours*3600000;
    run('INSERT INTO shares(hash,id,project,expires,data) VALUES(?,?,?,?,?)',digest(key),id,p.id,expires,encode(document));
    addAudit(p,'Shared '+kind);
    return {id,path:'/review/'+key,expires:new Date(expires).toISOString(),kind,version:document.version};
  }
  function sharePublic(req,res,method,key,body) {
    const s=shared(key),d=s.document;
    if(method==='GET'){
      const p=decode(row('SELECT data FROM projects WHERE id=?',s.project).data);
      const {replies,...view}=d;
      return {...view,expires:new Date(s.expires).toISOString(),outdated:d.kind!=='clarification'&&d.version!==p.baselines.at(-1)?.version};
    }
    const previous=req.headers.cookie?.match(new RegExp('(?:^|;\\s*)br_reply_'+s.id.replaceAll('-','')+'=([^;]+)'))?.[1];
    const prior=previous&&validToken(previous)?d.replies.findLast(r=>r.secret===digest(previous)):undefined;
    const p=decode(row('SELECT data FROM projects WHERE id=?',s.project).data);
    if(d.kind!=='clarification'){
      if(d.version!==p.baselines.at(-1)?.version)conflict('This scope version has been superseded.');
    }
    if(prior&&!d.allowCorrections)conflict('A response was already sent from this browser.');
    if(d.replies.length>=80)conflict('This link cannot accept additional responses.');
    const name=validateInput(body.name,120),comment=bounded(body.comment,4000);
    const secret=prior?previous:token();
    const entries=[];
    if(d.kind==='clarification'){
      for(const q of d.questions){
        const input=body.answers?.[q.id];
        if(!input||!bounded(input.value)&&!Array.isArray(input.value))continue;
        const mode=['answer','other','undecided'].includes(input.mode)?input.mode:'answer';
        let value=Array.isArray(input.value)?[...new Set(input.value.map(v=>bounded(v,120)).filter(Boolean))].slice(0,20):bounded(input.value,4000);
        if(mode==='undecided')value='Not decided yet';
        if(mode==='other'&&(typeof value!=='string'||!value))bad('Enter an answer for “Other”.');
        if(mode==='answer'){
          if(q.type==='Multiple selection'&&(!Array.isArray(value)||!value.length||value.some(v=>!q.options.includes(v))))bad('Select a listed option.');
          if(q.type!=='Multiple selection'&&typeof value!=='string')bad('Enter a valid response.');
          if(q.type==='Choice'&&!q.options.includes(value))bad('Select a listed option.');
          if(q.type==='Yes or no'&&!['Yes','No'].includes(value))bad('Select Yes or No.');
          if(q.type==='Date'&&!date(value))bad('Enter a valid date.');
          if(q.type==='Number'&&!/^[+-]?\d+(?:\.\d+)?$/.test(value))bad('Enter a valid number.');
          if(q.type==='Short text'&&value.length>240)bad('Keep short answers at or below 240 characters.');
        }
        const answer=Array.isArray(value)?value.join(', '):value;
        const proposals=p.baselines.length&&mode!=='undecided'?suggestChanges(p.baselines.at(-1),answer)
          .filter(c=>['Contradiction','New requirement','Requirement removal','Existing requirement modification'].includes(c.kind)): [];
        const partial=mode==='undecided'||/^(?:tbd|not sure|unknown|later|not yet|we will see)\b/i.test(answer.trim());
        const classification=partial?'Partial':proposals.some(c=>c.kind==='Contradiction')?'Potential contradiction':proposals.length?'Potential scope change':classifyMessage(answer)==='General conversation'?'Possibly unrelated':'Answer received';
        entries.push({id:q.id,question:q.text,answer,classification,proposals:proposals.map(c=>({kind:c.kind,quote:c.quote,previous:c.previous?.quote||''}))});
      }
      if(!entries.length||(!d.partial&&entries.length!==d.questions.length))bad('Complete the required questions.');
    }
    const action=d.kind==='scope'?body.action:d.kind==='acceptance'?'Delivery feedback':'Clarification response';
    if(d.kind==='scope'&&!['Acknowledge','Request changes','Comment','Report incorrect information'].includes(action))bad('Choose a valid response action.');
    if(d.kind==='scope'&&action!=='Acknowledge'&&!comment)bad('Add details to your response.');
    if(d.kind==='acceptance'){
      for(const q of d.acceptance){
        const status=body.answers?.[q.id]?.value;
        if(['Accepted','Changes requested','Not applicable'].includes(status))entries.push({id:q.id,question:q.title,answer:status,classification:'Delivery feedback'});
      }
      if(!entries.length)bad('Review at least one item.');
    }
    const reply={id:randomUUID(),secret:digest(secret),supersedes:prior?.id||null,name,comment,action,entries,at:now(),review:'Awaiting review'};
    d.replies.push(reply);
    run('UPDATE shares SET data=? WHERE id=?',encode(d),s.id);
    res.setHeader('Set-Cookie','br_reply_'+s.id.replaceAll('-','')+'='+secret+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+Math.max(0,Math.floor((s.expires-Date.now())/1000))+(process.env.BRIEFREADY_SECURE_COOKIE==='1'?'; Secure':''));
    return {id:reply.id,at:reply.at};
  }
  const shareList=p=>all('SELECT id,expires,revoked,data FROM shares WHERE project=? ORDER BY rowid DESC',p.id).map(({id,expires,revoked,data})=>{
    const d=decode(data);return {id,expires,revoked:Boolean(revoked),kind:d.kind,version:d.version,
      outdated:d.kind!=='clarification'&&d.version!==p.baselines.at(-1)?.version,
      replies:d.replies.map(({secret,...r})=>r)};
  });
  function reviewReply(p,body){
    const s=row('SELECT id,data FROM shares WHERE project=? AND id=?',p.id,body.shareId);
    if(!s)missing();
    const d=decode(s.data),reply=item(d.replies,body.replyId), action=body.action;
    if(!reviewActions.includes(action))bad('Choose a review decision.');
    if(reply.review!=='Awaiting review')conflict('This response has already been reviewed.');
    if(d.replies.some(r=>r.supersedes===reply.id)&&action==='Approve')conflict('The client corrected this response. Review the latest submission.');
    if(action==='Approve'&&d.kind==='clarification'){
      for(const entry of reply.entries){
        const q=p.analysis?.questions.find(q=>q.id===entry.id&&q.text===entry.question);
        if(!q||q.reviewed)continue;
        q.answer=entry.answer;q.updated=now();
        q.status=entry.classification==='Partial'?'Partially answered':entry.proposals?.length?'Awaiting review':'Answer received';
        if(entry.classification==='Answer received'){q.reviewed=entry.answer;q.status='Resolved';}
        if(entry.proposals?.length){
          const base=p.baselines.at(-1);
          for(const c of suggestChanges(base,entry.answer).filter(x=>entry.proposals.some(y=>y.quote===x.quote))){
            if(p.changes.some(x=>x.quote===c.quote&&x.baseline===base.version))continue;
            p.changes.push({...c,id:randomUUID(),source:entry.answer,baseline:base.version,review:'Awaiting review',applied:false,received:now(),intended:'Client clarification response'});
          }
        }
      }
    }
    if(action==='Approve'&&d.kind==='acceptance'){
      if(d.version!==p.baselines.at(-1)?.version)conflict('Request updated feedback for the current scope.');
      for(const entry of reply.entries){
        const criterion=p.acceptance.find(c=>c.id===entry.id&&c.approved&&!c.stale&&d.acceptance.some(x=>x.id===c.id&&x.criteria===c.criteria));
        if(criterion){criterion.clientStatus=entry.answer;criterion.comment=reply.comment;criterion.status=entry.answer;}
      }
    }
    reply.review=action;reply.reviewedAt=now();
    run('UPDATE shares SET data=? WHERE id=?',encode(d),s.id);
    addAudit(p,'Client response reviewed',action);
  }
  function updateProject(p,a,op,b){
    switch(op){
      case 'proof':{
        const spec=approve(p,b);
        jobs.enqueue(a.id,p,spec);
        addAudit(p,'Delivery checks approved',spec.build+' · '+spec.method);
        break;
      }
      case 'demo-reply':{
        if(!p.demo||p.baselines.length)bad('This action requires a new demo.');
        const q=p.analysis.questions.find(q=>q.text.includes('delivery cost'));
        if(!q||q.answer)conflict('This decision already has a response.');
        q.answer=demoDecision;q.status='Awaiting review';
        addAudit(p,'Synthetic client answer received',demoDecision);
        break;
      }
      case 'batch':{
        if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>50)bad('Select up to 50 project messages.');
        const selected=[...new Set(b.ids)].map(id=>row('SELECT id,data FROM inbox WHERE id=? AND owner=? AND project=?',id,a.id,p.id)||missing());
        const originals=selected.map(m=>({id:m.id,...decode(m.data)}));
        if(originals.some(m=>m.source==='Gmail'))p.gmailDerived=true;
        const source=originalSource(originals.map(m=>m.body).join('\n\n'));
        if(p.baselines.length)updateProject(p,a,'change-intake',{text:source});
        else {
          const result=analyseLocally(source,'English');
          let cursor=0;
          for(const m of originals){
            for(const r of result.requirements){
              if(r.quote&&r.start>=cursor&&r.start+r.quote.length<=cursor+m.body.length)r.messageId=m.id;
            }
            cursor+=m.body.length+2;
          }
          updateProject(p,a,'analysis',{source,result});
        }
        p.sources=[...(p.sources||[]),{source,originals,at:now()}];
        for(const m of selected)run('UPDATE inbox SET data=? WHERE id=?',encode({...decode(m.data),processing:'Processed'}),m.id);
        addAudit(p,'Selected messages reviewed',String(selected.length));
        break;
      }
      case 'template':patchTemplate(p,a,b.id);break;
      case 'analysis':
        if(p.baselines.length)conflict('A reviewed baseline exists. Use Scope changes to capture later client instructions.');
        if(b.gmailDerived)p.gmailDerived=true;
        p.analysis=b.result;p.request=b.source;
        p.analysis.questions=p.analysis.questions.map(addQuestionTracker);
        if(b.template)patchTemplate(p,a,b.template);
        addAudit(p,'Request analysed',p.analysis.mode);break;
      case 'brief':p.brief=bounded(b.text,60000);break;
      case 'tracker':{
        const q=item(p.analysis?.questions||[],Number(b.id));
        q.text=validateInput(b.text,1200);q.owner=bounded(b.owner,120);q.followUp=date(b.followUp);q.updated=now();
        if(bodyHas(b,'priority')&&priorities.includes(b.priority))q.priority=b.priority;
        q.answer=bounded(b.answer,4000);
        q.status=trackerStatuses.includes(b.status)&&b.status!=='Resolved'?b.status:'Awaiting review';
        if(b.approve===true&&q.answer){q.reviewed=q.answer;q.status='Resolved';}
        else if(q.reviewed){q.status='Resolved';}
        addAudit(p,'Clarification updated',q.status);break;
      }
      case 'baseline':{
        if(p.changes.some(c=>c.review==='Approve'&&!c.applied))conflict('Publish approved scope changes before creating another baseline.');
        const snapshot=briefSnapshot(p);
        const previous=p.baselines.at(-1);
        if(previous?.changeIds?.length){
          if(encode(previous.decisions||[])===encode(snapshot.decisions))conflict('The latest scope revision already includes the reviewed decisions.');
          snapshot.requirements=previous.requirements;
          snapshot.deliverables=previous.deliverables;
          snapshot.changeIds=previous.changeIds;
          snapshot.brief=previous.brief.replace(/\n\nUnresolved decisions\n[\s\S]*$/, '')+
            '\n\nUnresolved decisions\n'+(p.analysis.questions.filter(q=>!q.reviewed).map(q=>'• '+q.text).join('\n')||'None recorded')+
            '\n\nReviewed client responses\n'+(snapshot.decisions.map(q=>'• '+q.question+' — '+q.answer).join('\n')||'None recorded');
        }
        if(previous&&previous.brief===snapshot.brief)conflict('The reviewed brief matches the latest baseline.');
        p.baselines.push({...snapshot,version:(previous?.version||0)+1,at:now()});
        if(previous)for(const c of p.acceptance)c.stale=true;
        addAudit(p,'Scope baseline saved','Version '+p.baselines.at(-1).version);break;
      }
      case 'change-intake':{
        const base=p.baselines.at(-1);
        if(!base)bad('Save a reviewed scope baseline first.');
        const source=originalSource(b.text);
        for(const c of suggestChanges(base,source)){
          if(p.changes.some(x=>x.quote===c.quote&&x.baseline===base.version))continue;
          const intended=bounded(b.intended,300);
          const terms=(intended.toLowerCase().match(/\p{L}{4,}/gu)||[]).filter(x=>!['only','update','review','scope','change'].includes(x));
          const outsideScope=terms.length>0&&!terms.some(x=>c.quote.toLowerCase().includes(x)||c.previous?.quote.toLowerCase().includes(x));
          p.changes.push({...c,id:randomUUID(),source,baseline:base.version,review:'Awaiting review',applied:false,received:now(),intended,outsideScope});
        }
        addAudit(p,'Scope change candidates recorded');break;
      }
      case 'change-review':{
        const c=item(p.changes,b.id);
        if(c.applied)conflict('This change already belongs to a published revision.');
        if(!reviewActions.includes(b.action))bad('Choose a review action.');
        c.review=b.action;c.proposed=validateInput(b.proposed,4000);c.reviewed=now();
        if(c.proposed!==c.quote)c.verification=suggestChanges(p.baselines.at(-1),c.proposed)[0]?.verification||[];
        addAudit(p,'Scope change reviewed',c.review);break;
      }
      case 'publish-changes':{
        const base=p.baselines.at(-1);
        if(!base)bad('Save a reviewed baseline first.');
        const approved=p.changes.filter(c=>c.review==='Approve'&&!c.applied);
        if(!approved.length)bad('Approve a scope change first.');
        if(approved.some(c=>c.baseline!==base.version))conflict('A proposal belongs to an older baseline. Re-enter that instruction against the current version.');
        const requirements=[...base.requirements];
        const deliverables=[...base.deliverables];
        for(const c of approved){
          if(c.previous&&['Existing requirement modification','Requirement removal','Contradiction'].includes(c.kind)){
            const i=requirements.findIndex(r=>r.quote===c.previous.quote);
            if(i>=0)requirements.splice(i,1);
            for(const title of c.affected){const j=deliverables.indexOf(title);if(j>=0)deliverables.splice(j,1);}
          }
          if(c.kind!=='Requirement removal'){
            requirements.push({...c.record,title:c.proposed,quote:c.quote,reviewedText:c.proposed,status:'confirmed',changeId:c.id});
            if(c.record?.output&&c.record.category!=='Exclusions'&&!deliverables.includes(c.proposed))deliverables.push(c.proposed);
          }
          c.applied=true;
        }
        const group=predicate=>requirements.filter(predicate).map(r=>'• '+(r.reviewedText||r.quote)).join('\n')||'To be confirmed';
        const text=[p.title,'Reviewed scope\n'+group(r=>!['Exclusions','Responsibilities','Timeline','Acceptance'].includes(r.category)),
          'Deliverables\n'+(deliverables.map(x=>'• '+x).join('\n')||'To be confirmed'),'Explicit exclusions\n'+group(r=>r.category==='Exclusions'),
          'Timeline\n'+group(r=>r.category==='Timeline'),'Responsibilities\n'+group(r=>r.category==='Responsibilities'),
          'Acceptance criteria\n'+group(r=>r.category==='Acceptance'),
          'Unresolved decisions\n'+(p.analysis.questions.filter(q=>!q.reviewed).map(q=>'• '+q.text).join('\n')||'None recorded'),
          'Reviewed client responses\n'+(base.decisions?.map(q=>'• '+q.question+' — '+q.answer).join('\n')||'None recorded')].join('\n\n');
        p.baselines.push({...base,brief:text,requirements,deliverables,version:base.version+1,at:now(),changeIds:approved.map(c=>c.id)});
        for(const x of p.acceptance){if(x.proof||approved.some(c=>c.affected.includes(x.title)||c.previous?.quote===x.evidence))x.stale=true;}
        if(p.completedAt){p.reopenedAt=now();p.completedAt=null;}
        addAudit(p,'Approved scope changes published','Version '+(base.version+1));break;
      }
      case 'complete':{
        const relevant=p.acceptance.filter(c=>!c.stale);
        const deliverables=p.baselines.at(-1)?.deliverables||[];
        if(!relevant.length||!deliverables.every(d=>relevant.some(c=>c.title===d))||
          relevant.some(c=>!c.approved||!['Accepted','Not applicable'].includes(c.status)))bad('Review acceptance for each deliverable before marking the project complete.');
        p.completedAt=now();p.completionFeedback=bounded(b.feedback,4000);
        addAudit(p,'Project marked complete');break;
      }
      case 'quotation':{
        if(!b.quote||typeof b.quote!=='object')bad('Provide a quotation.');
        const input=b.quote, quote={};
        for(const k of ['business','client','title','number','date','valid','currency','discount','tax','charges','milestones','terms','notes'])quote[k]=bounded(input[k],4000);
        if(!quote.title||!quote.number||!date(quote.date)||(quote.valid&&(!date(quote.valid)||quote.valid<quote.date)))bad('Enter the quotation number, title and valid dates.');
        if(!Array.isArray(input.items)||!input.items.length||input.items.length>80)bad('Add between 1 and 80 quotation items.');
        quote.items=input.items.map(i=>({name:validateInput(i.name,240),quantity:bounded(i.quantity,6),price:bounded(i.price,20)}));
        let totals;
        try{totals=calculateQuote(quote);}catch(e){bad(e.message);}
        p.quotes.push({id:randomUUID(),quote,totals,version:p.quotes.length+1,baseline:p.baselines.at(-1)?.version||null,at:now(),issued:b.issued===true});
        addAudit(p,b.issued?'Quotation marked issued':'Quotation draft saved',quote.number);break;
      }
      case 'acceptance-create':{
        const base=p.baselines.at(-1);
        if(!base)bad('Save a scope baseline first.');
        for(const title of base.deliverables){
          if(p.acceptance.some(x=>x.title===title&&!x.stale))continue;
          const r=base.requirements.find(r=>r.title===title||r.reviewedText===title)||null;
          p.acceptance.push({id:randomUUID(),requirement:r?.id||r?.changeId||null,title,criteria:r?.quote||title,
            evidence:r?.quote||'',approved:false,stale:false,status:'Pending',clientStatus:'Awaiting review',comment:'',baseline:base.version});
        }
        addAudit(p,'Acceptance criteria proposed');break;
      }
      case 'acceptance-update':{
        const c=item(p.acceptance,b.id);
        const next=validateInput(b.criteria,4000);
        if(c.proof&&(c.stale||next!==c.criteria))conflict('Use ProofEngine to review updated delivery checks.');
        if(c.criteria!==next){c.approved=false;c.criteria=next;}
        if(b.approve===true){c.approved=true;c.stale=false;c.baseline=p.baselines.at(-1)?.version;}
        c.status=acceptanceStatuses.includes(b.status)&&c.approved?b.status:'Pending';c.comment=bounded(b.comment,4000);
        addAudit(p,'Acceptance criterion updated',c.title);break;
      }
      case 'share-revoke':{
        if(!run('UPDATE shares SET revoked=1 WHERE project=? AND id=?',p.id,b.id).changes)missing();
        addAudit(p,'Client link revoked');break;
      }
      case 'reply-review':reviewReply(p,b);break;
      default:missing();
    }
    return p;
  }
  function seedDemo(a,reviewed=false){
    const id=randomUUID();
    const project={id,demo:true,title:reviewed?'Checkout · Ready to verify':'Delivery rules · Synthetic demo',client:'Demo shop',updated:now(),created:now(),revision:0,request:demoRequest,analysis:null,brief:'',template:'',baselines:[],changes:[],quotes:[],acceptance:[],audit:[]};
    updateProject(project,a,'analysis',{source:demoRequest,result:analyseLocally(demoRequest,'English')});
    if(reviewed){
      updateProject(project,a,'demo-reply',{});
      const decision=project.analysis.questions.find(q=>q.answer);
      updateProject(project,a,'tracker',{...decision,approve:true});
      updateProject(project,a,'baseline',{});
      updateProject(project,a,'acceptance-create',{});
      addAudit(project,'Sample reviewed scope loaded');
    }
    run('INSERT INTO projects(id,owner,data) VALUES(?,?,?)',id,a.id,encode(project));
    insertMessages(a.id,[{key:id,body:demoRequest,subject:project.title,source:'Synthetic demo',sender:project.client,time:now()}]);
    run('UPDATE inbox SET project=? WHERE owner=? AND dedupe=?',id,a.id,id);
    return {id};
  }
  function startJudge(req,res){
    const current=account(req);
    if(current)return {account:accountSummary(current)};
    const age=7200,key=token(),id=randomUUID();
    const user={id,name:'Judge demo',email:id+'@demo.invalid',demoExpiry:Date.now()+age*1000};
    tx(()=>{
      run('INSERT INTO accounts(id,email,name,salt,password) VALUES(?,?,?,?,?)',id,user.email,user.name,token(),randomBytes(64).toString('hex'));
      run('INSERT INTO judge_sessions(owner,expiry) VALUES(?,?)',id,user.demoExpiry);
      run('INSERT INTO sessions(hash,owner,expiry) VALUES(?,?,?)',digest(key),id,user.demoExpiry);
      seedDemo(user);
      seedDemo(user,true);
    });
    res.setHeader('Set-Cookie',judgeCookie(key,age));
    return {account:accountSummary(user)};
  }
  const bodyHas=(o,k)=>Object.hasOwn(o,k);
  async function handle(req,res,url,readJSON) {
    const route=url.pathname.split('/').slice(2),method=req.method,[root,one,two]=route;
    if(!['work','share'].includes(root))missing();
    if(!['GET','POST'].includes(method))throw fail(405,'Use GET or POST.');
    const body=method==='POST'?await readJSON(req,2*1024*1024):{};
    if(!body||typeof body!=='object'||Array.isArray(body))bad('Provide a JSON object.');
    if(root==='share'&&one&&!two)return tx(()=>sharePublic(req,res,method,one,body));
    if(root!=='work')missing();
    if(judgeRequest(req)){
      if(one==='judge'&&method==='POST'&&!two)return startJudge(req,res);
      if(one==='logout'&&method==='POST'){
        const guest=account(req);
        if(guest)run('DELETE FROM accounts WHERE id=?',guest.id);
        res.setHeader('Set-Cookie',judgeCookie('',0));
        return {ok:true};
      }
      if(authRoutes.has(one)||one==='gmail'||one==='reply'||body.external===true)
        throw fail(403,'Live connections are disabled in the judge demo.');
    }
    if(one==='gmail'&&two==='callback'&&method==='GET')return gmailCallback(req,res,url);
    if(authRoutes.has(one)&&method==='POST'&&!two)return authentication(req,res,one,body);
    const a=account(req);
    if(one==='session'&&method==='GET')return {account:a?accountSummary(a):null};
    if(!a)throw fail(401,'Sign in to open your business workspace.');
    if(one==='reply'&&method==='POST')return reply(a,body);
    if(one==='diagnostics'&&method==='GET')return {
      database:row('SELECT 1 AS ok').ok===1,queue:all('SELECT state,COUNT(*) AS count FROM proof_jobs WHERE owner=? GROUP BY state',a.id)
    };
    if(one==='demo'&&method==='POST')return tx(()=>seedDemo(a));
    if(one==='integrations'&&a.demoExpiry)return {analysis:'Local demo',gmail:'File import available',email:'File import available',whatsapp:'Export import available'};
    if(one==='integrations'&&method==='GET')return {
      analysis:externalAnalysis?'Configured':'Browser and server local analysis',
      gmail:integrationFlags.gmail?(gmailRecord(a.id)?'Connected':'Connect available'):'File import available',
      gmailMonitor:monitorStatus(a.id),
      identity:gmailIdentity(a.id),
      email:integrationFlags.email&&a.id===process.env.BRIEFREADY_EMAIL_OWNER_ID&&a.email===process.env.BRIEFREADY_EMAIL_OWNER?.toLowerCase()?'Forwarding webhook configured':'File import available',
      whatsapp:integrationFlags.whatsapp&&a.id===process.env.WHATSAPP_OWNER_ID&&a.email===process.env.WHATSAPP_OWNER?.toLowerCase()?'Webhook configured':'Export import available'
    };
    if(one==='gmail'&&method==='POST')return gmailOperation(a,two,body,res);
    if(one==='settings'&&method==='GET')return {...settings(a),builtIns};
    if(one==='settings'&&method==='POST'){
      const next=settings(a),bucket=body.kind==='template'?'templates':body.kind==='catalogue'?'catalogue':'';
      if(!bucket)bad('Select a settings record.');
      if(body.remove){next[bucket]=next[bucket].filter(r=>r.id!==body.id);return storeSettings(a,next);}
      const existing=body.id&&item(next[bucket],body.id);
      if(!existing&&next[bucket].length>=80)bad('The workspace reached its record limit.');
      const record={id:existing?.id||randomUUID(),name:validateInput(body.name,160)};
      if(bucket==='templates'){
        record.questions=[...new Set(validateInput(body.questions,7000).split(/\r?\n/).map(s=>s.trim()).filter(Boolean))].slice(0,40);
      }else{
        record.price=validateInput(body.price,20);record.currency=bounded(body.currency,4);
        try{calculateQuote({currency:record.currency,items:[{quantity:'1',price:record.price}],discount:'0',charges:'0',tax:'0'});}catch(e){bad(e.message);}
      }
      next[bucket]=[...next[bucket].filter(r=>r.id!==record.id),record];return storeSettings(a,next);
    }
    if(one==='projects'&&method==='GET'){
      if(two){
        const p=projectFor(a.id,two),base=p.baselines.at(-1);
        return {project:p,shares:shareList(p),proof:{plan:base?propose(base):null,runs:jobs.history(p),change:p.demo?demoChange:''}};
      }
      return all('SELECT data FROM projects WHERE owner=? ORDER BY rowid DESC LIMIT 250',a.id).map(x=>{
        const p=decode(x.data);return {id:p.id,title:p.title,client:p.client,updated:p.updated,pending:p.analysis?.questions.filter(q=>!['Resolved','Deferred'].includes(q.status)).length||0,baseline:p.baselines.at(-1)?.version||null};
      });
    }
    if(one==='projects'&&method==='POST'&&!two){
      const p={id:randomUUID(),title:validateInput(body.title,160),client:bounded(body.client,120),updated:now(),created:now(),revision:0,request:bounded(body.request,20000),analysis:null,brief:'',template:'',baselines:[],changes:[],quotes:[],acceptance:[],audit:[]};
      run('INSERT INTO projects(id,owner,data) VALUES(?,?,?)',p.id,a.id,encode(p));return {project:p};
    }
    if(one==='inbox'&&method==='GET'){
      const identity=gmailIdentity(a.id);
      const offset=Math.max(0,Math.floor(Number(url.searchParams.get('offset'))||0));
      const records=all('SELECT id,project,data FROM inbox WHERE owner=? ORDER BY rowid DESC LIMIT 500 OFFSET ?',a.id,offset);
      return records.map(x=>{
        const m=decode(x.data);
        const replies=all('SELECT state,approved FROM outgoing WHERE owner=? AND message=? ORDER BY rowid DESC LIMIT 10',a.id,x.id);
        return {id:x.id,project:x.project,...m,replies,recipient:canReply(a.id,m,identity)?recipient(m):''};
      });
    }
    if(one==='inbox'&&method==='POST'){
      if(two){
        const m=row('SELECT * FROM inbox WHERE owner=? AND id=?',a.id,two);
        if(!m)missing();
        const data=decode(m.data);
        if(body.remove){run('DELETE FROM inbox WHERE owner=? AND id=?',a.id,two);return {ok:true};}
        const project=body.project?projectFor(a.id,body.project):null;
        const assignment=bodyHas(body,'project')?(project?.id||null):m.project;
        if(inboxStatuses.includes(body.status)){
          data.status=body.status;
          data.processing=data.status==='Unrelated message'?'Ignored':'Needs review';
        }
        data.unread=body.unread===true;
        run('UPDATE inbox SET data=?,project=? WHERE owner=? AND id=?',encode(data),assignment,a.id,two);
        return {id:two,project:assignment,...data};
      }
      let records;
      try{records=importMessages(body.kind,body.text);}catch(e){bad(e.message);}
      if(body.kind==='whatsapp'){
        const threadId=digest(body.text);
        for(const record of records)record.threadId=threadId;
      }
      return storeMessages(a.id,records);
    }
    if(one==='project'&&two&&method==='POST'){
      const current=projectFor(a.id,two);
      const op=body.op;
      if(!Number.isInteger(body.revision)||body.revision!==current.revision)conflict('This project has changed. Refresh it and retry.');
      if(op==='delete'){run('DELETE FROM projects WHERE id=? AND owner=?',two,a.id);return {deleted:true};}
      let input=body;
      if(op==='analysis'){
        const gmailDerived=Boolean(current.gmailDerived||row("SELECT 1 FROM inbox WHERE owner=? AND json_extract(data,'$.source')='Gmail' AND (project=? OR instr(?,json_extract(data,'$.body'))>0)",a.id,two,bounded(body.text,20000)));
        if(body.external===true&&gmailDerived)
          bad('This project includes Gmail content. Use local analysis.');
        const source=originalSource(body.text),language=locales.includes(body.language)?body.language:'English';
        let result;
        try{
          result=body.external===true&&externalAnalysis?await externalAnalysis(source,language,a.id):analyseLocally(source,language);
        }catch(e){throw fail(e.status||422,e.message||'Analysis failed.');}
        input={...body,source,result,gmailDerived};
      }
      return tx(()=>{
        const p=projectFor(a.id,two);
        if(p.revision!==body.revision)conflict('This project changed while the request was processing. Refresh it and retry.');
        if(op==='share'){
          const share=createShare(p,a,input);
          return {project:saveProject(a.id,p),share,shares:shareList(p)};
        }
        return {project:saveProject(a.id,updateProject(p,a,op,input)),shares:shareList(p)};
      });
    }
    missing();
  }
  return {handle,receive,wake,close:async()=>{
    clearInterval(cleanup);
    clearInterval(monitorTimer);
    await jobs.close();
    await monitorTask;
    db.close();
  }};
}
