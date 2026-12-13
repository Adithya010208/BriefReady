import {applyEdit,analyseLocally,sampleProject} from '../project.mjs';
import {approve,propose,demoChange} from '../checks.mjs';
import {builtIns,parseWhatsApp} from '../dist/lifecycle.mjs';
import {verifyRules,exploreRuleDomains} from '../dist/engine.mjs';

const now=()=>new Date().toISOString();
const id=()=>crypto.randomUUID();
const bytes=text=>new TextEncoder().encode(text);
const random=size=>crypto.getRandomValues(new Uint8Array(size));
const encode=data=>btoa(Array.from(new Uint8Array(data),n=>String.fromCharCode(n)).join(''));
const decode=data=>Uint8Array.from(atob(data),c=>c.charCodeAt(0));
const empty=name=>({account:{name},projects:[],inbox:[],templates:[],catalogue:[]});

// Only ciphertext and key derivation parameters persist. Demo sessions never use storage.
async function unlock(mode,{email,password,name}){
  if(!crypto.subtle)throw Error('Use HTTPS or the standalone file to open a browser account.');
  const slot='briefready.local.v1.'+encode(await crypto.subtle.digest('SHA-256',bytes(email.trim().toLowerCase())));
  let previous=localStorage.getItem(slot);
  if(mode==='register'&&previous)throw Error('This browser already has that workspace. Sign in instead.');
  if(mode==='login'&&!previous)throw Error('No workspace found for this email in this browser.');
  const saved=previous?JSON.parse(previous):null;
  const salt=saved?decode(saved.salt):random(16);
  const material=await crypto.subtle.importKey('raw',bytes(password),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  let state=empty(name);
  if(saved){
    try{
      const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(saved.iv)},key,decode(saved.data));
      state=JSON.parse(new TextDecoder().decode(plain));
    }catch{throw Error('Could not unlock this workspace. Check your password.');}
  }
  async function save(next){
    const iv=random(12);
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes(JSON.stringify(next)));
    if(previous!==localStorage.getItem(slot))throw Error('Workspace changed in another tab. Sign in again.');
    const value=JSON.stringify({salt:encode(salt),iv:encode(iv),data:encode(data)});
    localStorage.setItem(slot,value);
    previous=value;
  }
  if(!saved)await save(state);
  return {state,save};
}

function seed(state,reviewed=false){
  const p=sampleProject(reviewed);
  state.projects.unshift(p);
  state.inbox.unshift({id:id(),project:p.id,body:p.request,subject:p.title,source:'Synthetic demo',
    sender:p.client,received:now(),unread:true,status:'New',replies:[]});
  return {id:p.id};
}

function check(p,body){
  const spec=approve(p,body);
  const results=spec.cases.map(test=>{
    const free=spec.build==='checkout-1'?test.input>1000:test.input>=1000;
    const delivery=free?0:spec.build==='checkout-3'?75:50;
    return {...test,actual:{delivery,status:'—',ms:0},status:delivery===test.expected?'Passed':'Failed'};
  });
  (p.runs??=[]).unshift({...spec,method:'Browser simulation',attempts:1,finished:now(),results,
    status:results.every(r=>r.status==='Passed')?'Passed':'Failed'});
}

function edit(state,path,b){
  const [area,key]=path.split('/');
  if(area==='demo')return seed(state);
  if(area==='projects'){
    if(b){
      const project={id:id(),title:b.title,client:b.client,updated:now(),created:now(),revision:0,request:b.request,
        analysis:null,brief:'',template:'',baselines:[],changes:[],quotes:[],acceptance:[],audit:[]};
      state.projects.unshift(project);
      return {project};
    }
    if(!key)return state.projects.map(p=>({id:p.id,title:p.title,client:p.client,updated:p.updated,
      pending:p.analysis?.questions.filter(q=>!['Resolved','Deferred'].includes(q.status)).length||0,baseline:p.baselines.at(-1)?.version}));
    const project=state.projects.find(p=>p.id===key),base=project.baselines.at(-1);
    const runs=(project.runs||[]).map(r=>({...r,stale:r.version!==base?.version}));
    return {project,shares:[],proof:{plan:base?propose(base):null,runs,change:demoChange}};
  }
  if(area==='project'){
    const p=state.projects.find(x=>x.id===key);
    if(b.op==='proof')check(p,b);
    else if(b.op==='analysis'||b.op==='batch'){
      const source=b.op==='batch'?b.ids.map(i=>state.inbox.find(m=>m.id===i&&m.project===key).body).join('\n\n'):b.text;
      if(!source?.trim()||source.length>20000)throw Error('Enter between 1 and 20,000 characters.');
      if(p.baselines.length)applyEdit(p,state,'change-intake',{text:source});
      else applyEdit(p,state,'analysis',{...b,source,result:analyseLocally(source,b.language||'English')});
    }else if(b.op==='share')throw Error('Client review links require a connected workspace. Use the report download for offline review.');
    else applyEdit(p,state,b.op,b);
    p.updated=now();p.revision++;
    return {project:p,shares:[]};
  }
  if(area==='settings'){
    if(b){
      const bucket=b.kind==='template'?'templates':'catalogue';
      const record={id:b.id||id(),name:b.name};
      state[bucket]=state[bucket].filter(x=>x.id!==record.id);
      if(!b.remove)state[bucket].push({...record,...(bucket==='templates'?
        {questions:b.questions.split(/\r?\n/).filter(Boolean)}:{price:b.price,currency:b.currency})});
    }
    return {builtIns,templates:state.templates,catalogue:state.catalogue};
  }
  if(area==='inbox'){
    if(!b)return state.inbox;
    if(key){
      if(b.remove)state.inbox=state.inbox.filter(m=>m.id!==key);
      else Object.assign(state.inbox.find(m=>m.id===key),b,{unread:false});
      return {};
    }
    if(!b.text.trim())throw Error('Paste a message or choose a file first.');
    const records=b.kind==='whatsapp'?parseWhatsApp(b.text):[{body:b.text,sender:'Imported message'}];
    let inserted=0;
    for(const m of records){
      if(state.inbox.some(x=>x.body===m.body&&x.sender===m.sender))continue;
      state.inbox.unshift({...m,id:id(),received:now(),source:b.kind,unread:true,status:'New',replies:[]});
      inserted++;
    }
    return {inserted,duplicates:records.length-inserted};
  }
  if(area==='integrations')return {analysis:'Local analysis',gmail:'File import available',email:'File import available',whatsapp:'Export import available'};
  throw Error('This action requires a connected workspace.');
}

export function browserWorkspace(judge){
  let session;
  return {judge,async request(path,body){
    if(path==='verify-rules')return body.domains?exploreRuleDomains(body.rules,body.domains):verifyRules(body.rules,body.samples);
    const route=path.slice(5);
    if(route==='logout'){session=null;return {};}
    if(route==='judge'){
      session={state:empty('Judge demo')};
      seed(session.state);seed(session.state,true);
    }
    if(route==='login'||route==='register')session=await unlock(route,body);
    if(['session','judge','login','register'].includes(route))return {account:session?.state.account||null};
    const state=structuredClone(session.state);
    const result=edit(state,route,body);
    if(body){
      await session.save?.(state);
      session.state=state;
    }
    return structuredClone(result);
  }};
}
