import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {observe,approve,propose} from '../proof.mjs';

test('unsupported scope stays manual and arbitrary targets are rejected',()=>{
  const base={requirements:[{quote:'Build a beautiful homepage.'}],version:1};
  assert.equal(propose(base).cases.length,0);
  for(const target of ['https://example.test','unknown','local-checkout']){
    assert.throws(()=>approve({baselines:[base]},{version:1,authorized:true,target,method:'API',build:'checkout-1',url:'custom'}),/supported checkout/);
  }
});

test('real Chrome checkout shows the defect and boundary correction',{skip:process.env.BRIEFREADY_TEST_BROWSER!=='1'},async()=>{
  const cases=[{input:999,expected:50},{input:1000,expected:0},{input:1001,expected:0}];
  for(const build of ['checkout-1','checkout-2']){
    const rows=await observe({method:'Browser',build,cases});
    assert.deepEqual(rows.map(r=>r.actual.delivery),[50,build==='checkout-1'?50:0,0]);
  }
});

test('approved execution, durable history, owner isolation and scope regression',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'proof-'));
  const path=join(dir,'test.db');
  let server,url,cookie,project,proof;
  async function start(){
    server=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',BRIEFREADY_DB:path,BRIEFREADY_ALLOW_SIGNUP:'1',BRIEFREADY_RATE_LIMIT:'150',OPENAI_API_KEY:''},stdio:['ignore','pipe','ignore']});
    url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/\S+/)[0]+'/api/work/';
  }
  async function stop(){const done=once(server,'exit');server.kill();await done;}
  async function call(route,body,status=200,auth=cookie){
    const res=await fetch(url+route,{method:body?'POST':'GET',headers:{Cookie:auth||'','Content-Type':'application/json'},body:JSON.stringify(body)});
    const data=await res.json();
    assert.equal(res.status,status,route+' '+data.error);
    return route==='register'?res.headers.get('set-cookie').split(';')[0]:data;
  }
  async function load(id=project.id){({project,proof}=await call('projects/'+id));}
  async function edit(op,args={},status=200){
    const result=await call('project/'+project.id,{op,revision:project.revision,...args},status);
    if(result.project)project=result.project;
  }
  async function check(build,status){
    await edit('proof',{target:'local-checkout',version:project.baselines.at(-1).version,build,method:'API',authorized:true});
    for(let i=0;i<60;i++){
      await delay(250);await load();
      if(proof.runs[0].finished)break;
    }
    assert.equal(proof.runs[0].status,status);
    assert.equal(proof.runs[0].results.length,3);
    console.log(build,proof.runs[0].results.map(x=>[x.input,x.expected,x.actual.delivery,x.status]));
  }
  await start();
  try{
    const register=email=>call('register',{name:'Fixture',email,password:'local-test-only-2026'});
    cookie=await register('demo@example.test');
    const other=await register('other@example.test');
    const batch=(await call('projects',{title:'Fragmented request'})).project;
    const fragments=['Need a clothing website.','Customers should place orders.','No online payment for now.','Budget around 15k.'];
    await call('inbox',{kind:'whatsapp',text:fragments.map((text,i)=>'[11/12/26, 10:14:1'+i+' AM] Priya: '+text).join('\n')});
    const inbox=(await call('inbox')).reverse();
    assert.equal(inbox.length,4);
    for(const m of inbox)await call('inbox/'+m.id,{project:batch.id});
    const combined=await call('project/'+batch.id,{op:'batch',revision:0,ids:inbox.map(m=>m.id)});
    const requirements=combined.project.analysis.requirements;
    assert.equal(requirements.find(r=>r.category==='Exclusions').messageId,inbox[2].id);
    assert.equal(requirements.find(r=>r.category==='Budget').status,'unclear');
    assert.deepEqual(combined.project.sources[0].originals.map(m=>m.body),fragments);
    await load((await call('demo',{})).id);
    await call('projects/'+project.id,undefined,404,other);
    await edit('proof',{authorized:false},422);
    await edit('demo-reply');
    const q=project.analysis.questions.find(q=>q.answer);
    await edit('tracker',{id:q.id,text:q.text,answer:q.answer,approve:true});
    await edit('baseline');
    await check('checkout-1','Failed');
    await check('checkout-2','Passed');
    const last=proof.runs[0].id;
    await stop();
    const db=new DatabaseSync(path);
    db.prepare("UPDATE proof_jobs SET state='Running',finished=NULL,results='[]' WHERE id=?").run(last);
    db.close();
    await start();
    for(let i=0;i<50;i++){
      await delay(250);await load();
      if(proof.runs[0].finished)break;
    }
    assert.equal(proof.runs[0].status,'Passed');
    assert.equal(proof.runs[0].attempts,2);
    await edit('change-intake',{text:proof.change});
    const c=project.changes[0];
    await edit('change-review',{id:c.id,proposed:c.quote,action:'Approve'});
    await edit('publish-changes');await load();
    assert.ok(proof.runs.every(r=>r.stale));
    assert.equal(proof.plan.cases[0].expected,75);
    await check('checkout-3','Passed');
    assert.equal(proof.runs[0].stale,false);
    assert.equal(project.acceptance.at(-1).clientStatus,'Awaiting review');
    const link=await call('project/'+project.id,{op:'share',kind:'acceptance',revision:project.revision,ids:[project.acceptance.at(-1).id],report:'Synthetic report'});
    const view=await (await fetch(new URL('/api/share/'+link.share.path.split('/').at(-1),url))).json();
    assert.equal(view.report,'Synthetic report');
  }finally{if(server.exitCode===null&&server.signalCode===null)await stop();await rm(dir,{recursive:true,force:true});}
});
