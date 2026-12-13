import {strict as assert} from 'node:assert';
import test from 'node:test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {parseEmail,importMessages} from '../intake.mjs';
import {composeDraft,calculateQuote} from '../dist/lifecycle.mjs';
import {detectLanguage,multilingualRecords} from '../dist/language.mjs';
import {analyse,compareDeliveryModels,verifyRules,exploreRuleDomains} from '../dist/engine.mjs';
import {suggestChanges} from '../dist/lifecycle.mjs';

const whatsapp='[11/12/26, 10:14:15 AM] Priya: Build a shop website.\nShow the products.\n[11/12/26, 10:15:00 AM] Raj: No online payment.';
const eml='From: Priya <priya@example.test>\r\nSubject: =?utf-8?Q?Shop_site?=\r\nDate: Fri, 11 Dec 2026 10:15:00 +0530\r\nMessage-ID: <shop@example.test>\r\nContent-Type: multipart/alternative; boundary="BR"\r\n\r\n--BR\r\nContent-Type: text/html\r\n\r\n<script>alert(1)</script>\r\n--BR\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nBuild a shopping website.=0AInclude a product gallery.\r\n--BR--';

test('plain text upload retains original text and deduplicates the same pasted request',()=>{
  const source='  Build a coffee shop website.\nThe client will supply photos.  ';
  const [upload]=importMessages('text',source);
  const [pasted]=importMessages('manual',source.trim());
  assert.equal(upload.source,'Text file');
  assert.equal(upload.body,source);
  assert.equal(upload.key,pasted.key);
  assert.throws(()=>importMessages('text','x'.repeat(20001)),/20,000/);
});

test('Tanglish shop request keeps the photograph responsibility as exact evidence',()=>{
  const source='Enaku clothing shop ku website venum. Customers products paakanum, order pannanum. Online payment ippo vendam. Photos naan provide panren.';
  const result=analyse(source,multilingualRecords(source));
  assert.deepEqual(result.requirements.filter(x=>x.status==='confirmed').map(x=>x.title),[
    'Clothing shop website','Product catalogue','Customer ordering','Online payment','Client supplies photographs'
  ]);
  const photos=result.requirements.find(x=>x.title==='Client supplies photographs');
  assert.equal(photos.category,'Responsibilities');
  assert.equal(source.slice(photos.start,photos.start+photos.quote.length),'Photos naan provide panren.');
  assert.equal(result.requirements.find(x=>x.title==='Online payment').category,'Exclusions');
  assert.ok(!result.deliverables.some(x=>/payment|photos/i.test(x.title)));
});
test('file intake preserves source records and strips HTML email alternatives',()=>{
  const messages=importMessages('whatsapp',whatsapp);
  assert.equal(messages.length,2);
  assert.equal(messages[0].sender,'Priya');
  assert.match(messages[0].body,/\nShow the products/);
  assert.equal(messages[0].time,'11/12/26 10:14:15 AM');
  assert.equal(importMessages('whatsapp',whatsapp)[0].key,messages[0].key);
  const [mail]=parseEmail(eml);
  assert.equal(mail.subject,'Shop site');
  assert.match(mail.body,/product gallery/);
  assert.doesNotMatch(mail.body,/script/);
  assert.throws(()=>parseEmail('Subject: HTML\r\nContent-Type: text/html\r\n\r\n<script>alert(1)</script>'),/plain-text/);
});
test('local multilingual extraction validates exact evidence and keeps negation and conditions',()=>{
  const cases=[
    ['Enaku clothing shop ku website venum. Customer products paakanum, order pannanum. Online payment ippo vendam.','Tanglish'],
    ['எனக்கு இணையதளம் வேண்டும். பொருட்கள் பட்டியல் வேண்டும். இணையவழி கட்டணம் வேண்டாம்.','Tamil'],
    ['எனக்கு website வேண்டும். Online payment வேண்டாம்.','Mixed Tamil and English']
  ];
  for(const [source,language] of cases){
    assert.equal(detectLanguage(source),language);
    const r=analyse(source,multilingualRecords(source,'Tamil'));
    assert.ok(r.requirements.some(x=>x.category==='Exclusions'&&x.status==='confirmed'));
    for(const x of r.requirements.filter(x=>x.quote))assert.equal(source.slice(x.start,x.start+x.quote.length),x.quote);
  }
  const conditional='Budget irundha online payment serkanum.';
  const r=analyse(conditional,multilingualRecords(conditional));
  assert.equal(r.requirements[0].status,'unclear');
});
test('quotations calculate exact fixed-point discounts and taxes',()=>{
  const quote={currency:'INR',items:[{quantity:'3',price:'10.99'}],discount:'10',tax:'18',charges:'1.50'};
  assert.deepEqual(calculateQuote(quote),{lineTotals:['32.97'],subtotal:'32.97',discount:'3.30',tax:'5.61',charges:'1.50',total:'36.78'});
  assert.throws(()=>calculateQuote({...quote,discount:'101'}));
  assert.throws(()=>calculateQuote({...quote,currency:'JPY'}));
});
test('drafts preserve selected questions and change by language and purpose',()=>{
  const questions=[{text:'Do orders above ₹250 ship free?',reason:'Check the shipping threshold.'}];
  const draft=composeDraft({language:'Tamil',tone:'Detailed',kind:'Polite reminder',questions});
  assert.match(draft,/வணக்கம்/);
  assert.match(draft,/₹250/);
  assert.match(draft,/Check the shipping threshold/);
  assert.notEqual(draft,composeDraft({language:'English',tone:'Friendly',questions}));
});

async function boot(db,configuration={},nodeArgs=[]){
  const child=spawn(process.execPath,[...nodeArgs,'server.mjs'],{cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,PORT:'0',OPENAI_API_KEY:'',BRIEFREADY_DB:db,BRIEFREADY_ALLOW_SIGNUP:'1',BRIEFREADY_SECURE_COOKIE:'0',BRIEFREADY_RATE_LIMIT:'140',...configuration},stdio:['ignore','pipe','pipe']});
  const startup=once(child.stdout,'data').then(([c])=>c.toString().match(/http:\/\/\S+/)?.[0]);
  const timeout=setTimeout(()=>child.kill(),6000);
  try{return {url:await Promise.race([startup,once(child,'exit').then(([code])=>{throw Error('Server startup failed '+code);})]),stop:async()=>{const done=once(child,'exit');child.kill();await done;}};}
  finally{clearTimeout(timeout);}
}

test('backup snapshots an open workspace and refuses to overwrite a recovery file',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'briefready-backup-'));
  const db=join(dir,'workspace.sqlite');
  const snapshot=join(dir,'backup.sqlite');
  const server=await boot(db);
  async function takeBackup(){
    const child=spawn(process.execPath,['backup.mjs',snapshot],{
      cwd:fileURLToPath(new URL('..',import.meta.url)),
      env:{...process.env,BRIEFREADY_DB:db},stdio:'ignore'
    });
    const [status]=await once(child,'exit');
    return status;
  }
  try{
    const registration=await fetch(server.url+'/api/work/register',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({email:'backup-owner@example.test',name:'Backup Fixture',password:'backup-fixture-password'})});
    assert.equal(registration.status,200);
    const cookie=registration.headers.get('set-cookie').split(';')[0];
    const project=await fetch(server.url+'/api/work/projects',{method:'POST',headers:{'content-type':'application/json',cookie},
      body:JSON.stringify({title:'Retained project',client:'Fixture'})});
    assert.equal(project.status,200);
    assert.equal(await takeBackup(),0);
    assert.equal(await takeBackup(),1);
    const restored=new DatabaseSync(snapshot,{readOnly:true});
    try{
      assert.equal(restored.prepare('PRAGMA quick_check').get().quick_check,'ok');
      const stored=restored.prepare('SELECT data FROM projects').get();
      assert.equal(JSON.parse(stored.data).title,'Retained project');
    }finally{restored.close();}
  }finally{await server.stop();await rm(dir,{recursive:true,force:true});}
});

test('end-to-end lifecycle API, isolation, revocation and durable revisions',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'briefready-test-'));
  let server=await boot(join(dir,'test.db'));
  let cookie='',guest='',id='',p,share;
  const request=async(path,body,auth=cookie,expected=200,headers={})=>{
    const res=await fetch(server.url+path,{headers:{...headers,...(auth?{Cookie:auth}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{method:'POST',body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(5000)});
    assert.equal(res.status,expected,path+' '+(res.status!==expected?await res.clone().text():''));
    return {data:res.headers.get('content-type')?.includes('application/json')?await res.json():await res.text(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
  };
  const write=async(op,data={},expected=200)=>{
    const r=await request('/api/work/project/'+id,{op,revision:p.revision,...data},cookie,expected);
    if(r.data.project)p=r.data.project;
    return r.data;
  };
  const register=async(email)=>(await request('/api/work/register',{email,name:'Studio',password:'random-test-password-23'},'')).cookie;
  try {
    assert.match((await request('/',undefined,'')).data,/BriefReady/);
    assert.match((await request('/business',undefined,'')).data,/Business workspace/);
    assert.equal((await request('/api/health',undefined,'')).data.workspace,true);
    const publicAnalysis=await request('/api/analyze',{request:'Build a cafe website with a menu.'},'');
    assert.equal(publicAnalysis.data.title,'Website');
    await request('/api/work/projects',undefined,'',401);
    cookie=await register('owner@example.test');guest=await register('other@example.test');
    const setting=await request('/api/work/settings',{kind:'template',name:'Retail',questions:'What is the return window?'});
    const template=setting.data.templates[0].id;
    const updated=(await request('/api/work/settings',{kind:'template',id:template,name:'Retail updated',questions:'What is the return window?'})).data;
    assert.equal(updated.templates[0].name,'Retail updated');
    const copied=(await request('/api/work/settings',{kind:'template',name:'Retail copy',questions:updated.templates[0].questions.join('\n')})).data;
    const copyId=copied.templates.find(x=>x.name==='Retail copy').id;
    assert.notEqual(copyId,template);
    assert.equal((await request('/api/work/settings',{kind:'template',id:copyId,remove:true})).data.templates.length,1);
    const service=(await request('/api/work/settings',{kind:'catalogue',name:'Website',price:'19.99',currency:'INR'})).data.catalogue[0];
    assert.equal(service.price,'19.99');
    const intake=await request('/api/work/inbox',{kind:'whatsapp',text:whatsapp});assert.equal(intake.data.inserted,2);
    assert.equal((await request('/api/work/inbox',{kind:'whatsapp',text:whatsapp})).data.duplicates,2);
    assert.equal((await request('/api/work/inbox',{kind:'eml',text:eml})).data.inserted,1);
    assert.deepEqual((await request('/api/work/inbox',undefined,guest)).data,[]);
    p=(await request('/api/work/projects',{title:'Shop',client:'Priya'})).data.project;id=p.id;
    await request('/api/work/projects/'+id,undefined,guest,404);
    await request('/api/work/project/'+id,{op:'delete',revision:0},guest,404);
    const message=(await request('/api/work/inbox')).data[0];
    await request('/api/work/inbox/'+message.id,{project:id});
    await request('/api/work/inbox/'+message.id,{project:id},guest,404);
    await write('analysis',{text:'Build a shopping website with a product gallery. No online payments. Finish soon.',template});
    assert.ok(p.analysis.questions.some(q=>q.text==='What is the return window?'));
    assert.ok(!p.analysis.requirements.some(r=>r.status==='confirmed'&&r.title.includes('return window')));
    const q=p.analysis.questions[0],q2=p.analysis.questions[1];
    assert.ok(q&&q2);
    await write('tracker',{id:q.id,text:q.text,owner:'Client',followUp:'2026-12-15',status:'Awaiting response',priority:'High'});
    assert.equal(p.analysis.questions.find(x=>x.id===q.id).owner,'Client');
    share=(await write('share',{kind:'clarification',ids:[q.id,q2.id],hours:10,partial:true,allowCorrections:true,types:{[q.id]:{type:'Yes or no'}}})).share;
    const sharePath='/api/share/'+share.path.split('/').at(-1);
    const responseView=(await request(sharePath,undefined,'')).data;
    assert.equal(responseView.questions.length,2);
    assert.equal(responseView.replies,undefined);
    await request(sharePath,{name:'Priya',answers:{[q.id]:{value:'Not a choice'}}},'',400);
    const first=await request(sharePath,{name:'Priya',answers:{[q.id]:{value:'Yes'}}},'');
    const corrected=await request(sharePath,{name:'Priya',answers:{[q.id]:{value:'No'}}},first.cookie);
    const beforeReview=(await request('/api/work/projects/'+id)).data;
    assert.equal(beforeReview.project.analysis.questions.find(x=>x.id===q.id).reviewed,'');
    assert.equal(beforeReview.shares.find(x=>x.id===share.id).replies[1].supersedes,first.data.id);
    assert.equal(beforeReview.shares.find(x=>x.id===share.id).replies[1].secret,undefined);
    await write('reply-review',{shareId:share.id,replyId:corrected.data.id,action:'Approve'});
    assert.equal(p.analysis.questions.find(x=>x.id===q.id).reviewed,'No');
    await write('baseline');assert.equal(p.baselines[0].version,1);
    const scope=(await write('share',{kind:'scope',hours:1})).share;
    const scopePath='/api/share/'+scope.path.split('/').at(-1);
    await request(scopePath,{name:'Priya',action:'Acknowledge'},'');
    await write('acceptance-create');assert.ok(p.acceptance.length);
    const acceptance=p.acceptance[0];
    await write('acceptance-update',{id:acceptance.id,criteria:'Display the reviewed project screen.',approve:true,status:'Ready for review'});
    const review=(await write('share',{kind:'acceptance',ids:[acceptance.id]})).share;
    const deliveryReply=(await request('/api/share/'+review.path.split('/').at(-1),{name:'Priya',answers:{[acceptance.id]:{value:'Accepted'}}},'')).data;
    await write('reply-review',{shareId:review.id,replyId:deliveryReply.id,action:'Approve'});
    assert.equal(p.acceptance.find(c=>c.id===acceptance.id).clientStatus,'Accepted');
    const quote={items:[{name:service.name,quantity:'2',price:service.price}],title:'Shop',business:'Studio',client:'Priya',number:'Q-12',date:'2026-12-11',currency:'INR',discount:'0',tax:'0',charges:'0'};
    await write('quotation',{quote,issued:true});assert.equal(p.quotes[0].totals.total,'39.98');
    await write('change-intake',{text:'Actually, add online payment also.'});
    const proposal=p.changes.find(c=>c.kind==='Contradiction');assert.ok(proposal);
    assert.match(p.baselines[0].brief,/No online payments/i);
    await write('change-review',{id:proposal.id,action:'Approve',proposed:'Add online payment.'});
    await write('publish-changes');
    assert.equal(p.baselines.length,2);
    assert.match(p.baselines[1].brief,/Add online payment/i);
    assert.equal(p.quotes[0].baseline,1);
    assert.equal((await request(scopePath,undefined,'')).data.outdated,true);
    await request(scopePath,{name:'Priya',action:'Acknowledge'},'',409);
    await write('complete',{},400);
    await write('acceptance-create');
    for(const c of p.acceptance.filter(x=>!x.stale)){
      await write('acceptance-update',{id:c.id,criteria:c.criteria,approve:true,status:'Accepted'});
    }
    await write('complete',{feedback:'Reviewed and accepted.'});
    assert.ok(p.completedAt);
    await write('share-revoke',{id:share.id});await request(sharePath,undefined,'',404);
    const expiring=(await write('share',{kind:'scope',hours:1})).share;
    const clockFixture=new DatabaseSync(join(dir,'test.db'));
    clockFixture.prepare('UPDATE shares SET expires=? WHERE id=?').run(1,expiring.id);
    clockFixture.close();
    await request('/api/share/'+expiring.path.split('/').at(-1),undefined,'',404);
    await request('/api/share/'+'0'.repeat(43),undefined,'',404);
    await request('/api/work/project/'+id,{revision:p.revision-1,op:'brief',text:'Old'},cookie,409);
    await request('/api/work/projects',{title:'Cross site'},cookie,403,{'Sec-Fetch-Site':'cross-site'});
    await server.stop();server=await boot(join(dir,'test.db'));
    assert.equal((await request('/api/work/projects/'+id)).data.project.baselines.length,2);
    await write('delete');
    await request('/api/work/projects/'+id,undefined,cookie,404);
    await request(scopePath,undefined,'',404);
  }finally{await server.stop();await rm(dir,{recursive:true,force:true});}
});

test('compares delivery model boundaries and applies only explicit rule precedence',()=>{
  const before=['Orders above ₹1,000 receive free delivery.','Orders below ₹1,000 cost ₹50.'];
  const after=['Orders at least ₹1,000 receive free delivery.',before[1]];
  const differences=compareDeliveryModels(before,after);
  assert.deepEqual(differences.map(x=>[x.input,x.before,x.after]),[['₹1,000','Undefined','Free']]);
  const earlier=analyse('Build a shopping website. '+before.join(' '));
  const proposal=suggestChanges({requirements:earlier.requirements.filter(r=>r.status==='confirmed'),deliverables:[]},after[0])[0];
  assert.equal(proposal.previous.quote,before[0]);
  assert.equal(proposal.verification[0].after,'Free');
  const allow={when:[{field:'role',op:'eq',value:'admin'}],outcome:'allow',precedence:5};
  const deny={when:[{field:'frozen',op:'eq',value:true}],outcome:'deny',precedence:10};
  const row=verifyRules([allow,deny],[{role:'admin',frozen:true}])[0];
  assert.deepEqual(row.outcomes,['deny']);
  assert.deepEqual(row.matching,[0,1]);
  assert.deepEqual(row.applied,[1]);
});

test('finite domain verification reports partial coverage and rejects missing rule fields',()=>{
  const rules=[{when:[{field:'score',op:'gte',value:50}],outcome:'allow'}];
  const verified=exploreRuleDomains(rules,{score:[49,50,51],role:['member','guest']});
  assert.equal(verified.partial,false);
  assert.equal(verified.cases.filter(x=>x.status==='Gap').length,2);
  const partial=exploreRuleDomains(rules,{score:Array.from({length:25},(_,i)=>i*3),role:['a','b','c','d','e']});
  assert.equal(partial.cases.length,100);
  assert.equal(partial.expected,125);
  assert.equal(partial.partial,true);
  assert.throws(()=>exploreRuleDomains(rules,{role:['admin']}),/domain for every rule field/);
});

test('signed webhook intake binds configured destination, rejects invalid requests and deduplicates',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'briefready-hook-'));
  const db=join(dir,'hooks.sqlite');
  let server=await boot(db);
  const secret='integration-test-signing-key-only-not-a-credential';
  const config={BRIEFREADY_INBOUND_EMAIL:'intake@example.test',BRIEFREADY_EMAIL_OWNER:'owner@example.test',BRIEFREADY_EMAIL_SECRET:secret,
    WHATSAPP_APP_SECRET:secret,WHATSAPP_VERIFY_TOKEN:'test-verification-token',WHATSAPP_PHONE_ID:'101',WHATSAPP_OWNER:'owner@example.test'};
  const request=(path,opts)=>fetch(server.url+path,opts);
  const payload=JSON.stringify({recipient:config.BRIEFREADY_INBOUND_EMAIL,eml});
  const stamp=String(Math.floor(Date.now()/1000));
  const sign=data=>'sha256='+createHmac('sha256',secret).update(data).digest('hex');
  const post=(path,body,headers)=>request(path,{method:'POST',body,headers});
  try{
    const signup=await post('/api/work/register',JSON.stringify({email:'owner@example.test',name:'Studio',password:'random-test-password-23'}),{'Content-Type':'application/json'});
    assert.equal(signup.status,200);
    const cookie=signup.headers.get('set-cookie').split(';')[0];
    const id=(await signup.json()).account.id;
    const emailHeaders={'x-briefready-timestamp':stamp,'x-briefready-signature':sign(stamp+'.'+payload)};
    await server.stop();
    server=await boot(db,{...config,BRIEFREADY_EMAIL_OWNER_ID:'00000000-0000-0000-0000-000000000000'});
    assert.equal((await post('/api/hooks/email',payload,emailHeaders)).status,503);
    await server.stop();
    const stub=`
      globalThis.fetch=async (url,options)=>{
        if(url!=='https://graph.facebook.com/v22.0/101/messages'||JSON.parse(options.body).to!=='91988000123')throw Error();
        return Response.json({messages:[{id:'fixture-outbound'}]});
      };`;
    server=await boot(db,{...config,BRIEFREADY_EMAIL_OWNER_ID:id,WHATSAPP_OWNER_ID:id,WHATSAPP_GRAPH_VERSION:'v22.0',WHATSAPP_ACCESS_TOKEN:'fixture'},['--import','data:text/javascript,'+encodeURIComponent(stub)]);
    assert.equal((await post('/api/hooks/email',payload,{...emailHeaders,'x-briefready-signature':'invalid'})).status,401);
    assert.equal((await post('/api/hooks/email',payload,{...emailHeaders,'x-briefready-timestamp':'1000000000'})).status,401);
    assert.equal((await (await post('/api/hooks/email',payload,emailHeaders)).json()).inserted,1);
    assert.equal((await (await post('/api/hooks/email',payload,emailHeaders)).json()).duplicates,1);
    const wrong=JSON.stringify({recipient:'other@example.test',eml});
    assert.equal((await post('/api/hooks/email',wrong,{...emailHeaders,'x-briefready-signature':sign(stamp+'.'+wrong)})).status,403);
    const challenge=await request('/api/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=test-verification-token&hub.challenge=1234');
    assert.equal(await challenge.text(),'1234');
    const meta=id=>JSON.stringify({entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:id},contacts:[{wa_id:'91988000123',profile:{name:'Priya'}}],
      messages:[{id:'message-test-id',from:'91988000123',timestamp:stamp,type:'text',text:{body:'Please build a portfolio site'}}]}}]}]});
    const testMeta=body=>post('/api/hooks/whatsapp',body,{'x-hub-signature-256':sign(body)});
    assert.equal((await (await testMeta(meta('other'))).json()).inserted,0);
    assert.equal((await (await testMeta(meta('101'))).json()).inserted,1);
    assert.equal((await (await testMeta(meta('101'))).json()).duplicates,1);
    const list=await (await request('/api/work/inbox',{headers:{Cookie:cookie}})).json();
    assert.equal(list.length,2);assert.ok(list.some(x=>x.source==='WhatsApp Business'&&!x.project));
    const message=list.find(x=>x.source==='WhatsApp Business');
    const reply={id:message.id,recipient:message.recipient,text:'Please confirm the launch date.',approved:true};
    const response=await post('/api/work/reply',JSON.stringify(reply),{Cookie:cookie,'Content-Type':'application/json'});
    assert.equal(response.status,200);
    const delivery=JSON.stringify({entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'101'},statuses:[{id:'fixture-outbound',status:'delivered'}]}}]}]});
    assert.equal((await testMeta(delivery)).status,200);
    const updated=await (await request('/api/work/inbox',{headers:{Cookie:cookie}})).json();
    assert.equal(updated.find(x=>x.id===message.id).replies[0].state,'delivered');
  }finally{await server.stop();await rm(dir,{recursive:true,force:true});}
});

test('compound changes preserve distinct evidence and the previously approved scope',()=>{
  const baseline=analyse('Build a five-page website without online payments.');
  const snapshot={requirements:baseline.requirements,deliverables:baseline.deliverables.map(x=>x.title)};
  const original=structuredClone(snapshot);
  const updates=suggestChanges(snapshot,'Add online payment and a customer login system.');
  assert.deepEqual(updates.map(x=>[x.kind,x.quote]),[
    ['Contradiction','Add online payment'],['New requirement','a customer login system']
  ]);
  assert.deepEqual(snapshot,original);
});

test('Gmail monitor requires consent, scans paginated label mail, and stops on request',async()=>{
  const stub=String.raw`
    const scope='https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send';
    let revoked=false;
    globalThis.fetch=async (uri,options)=>{
      const url=new URL(uri);
      if(url.href==='https://oauth2.googleapis.com/token'){
        const exchange=options.body.get('grant_type')==='authorization_code';
        if(!exchange&&options.body.get('refresh_token')!=='fixture-refresh')throw Error('Expected refresh token');
        return Response.json({access_token:exchange?'expired':'active',refresh_token:'fixture-refresh',scope,expires_in:exchange?1:3600});
      }
      if(url.href==='https://oauth2.googleapis.com/revoke'){
        revoked=true;
        return new Response();
      }
      if(url.href==='https://gmail.googleapis.com/gmail/v1/users/me/profile')return Response.json({emailAddress:'fixture@example.test'});
      if(url.origin!=='https://gmail.googleapis.com'||options.headers.Authorization!=='Bearer active'||revoked)throw Error('Unexpected provider call');
      const path=url.pathname.split('/').at(-1);
      if(path==='watch'&&JSON.parse(options.body).labelIds[0]==='Label_1')
        return Response.json({historyId:'80',expiration:String(Date.now()+400000000)});
      if(path==='history'){
        const cursor=url.searchParams.get('startHistoryId');
        if(cursor==='80')return Response.json({historyId:'81',history:[{labelsAdded:[{message:{id:'m3'}}]}]});
        if(cursor==='81')return Response.json({historyId:'82',history:[{messagesAdded:[{message:{id:'m4'}}]}]});
        return Response.json({historyId:'82'});
      }
      if(path==='send'){
        const mime=Buffer.from(JSON.parse(options.body).raw,'base64url').toString();
        if(!mime.startsWith('To: priya@example.test'))throw Error('Unexpected destination');
        return Response.json({id:'sent-fixture'});
      }
      if(path==='labels')return Response.json({labels:[{id:'INBOX',name:'Inbox',type:'system'},{id:'Label_1',name:'Project forms',type:'user'}]});
      if(path==='messages'&&url.searchParams.get('labelIds')==='Label_1'){
        if(url.searchParams.get('pageToken')==='next')return Response.json({messages:[{id:'m2'}]});
        return Response.json({messages:[{id:'m1'},{id:'removed'},{id:'gone'}],nextPageToken:'next'});
      }
      if(path==='gone')return new Response(null,{status:404});
      if(['m1','m2','m3','m4','removed'].includes(path)&&url.searchParams.get('format')==='raw'){
        const raw=Buffer.from(${JSON.stringify(eml)}.replace('<shop@example.test>','<'+path+'@example.test>')).toString('base64url');
        return Response.json({raw,threadId:'thread-fixture',labelIds:[path==='removed'?'INBOX':'Label_1']});
      }
      throw Error('Unexpected Gmail URL');
    };
  `;
  const server=await boot(':memory:',{
    BRIEFREADY_PUBLIC_ORIGIN:'https://fixture.example.test',BRIEFREADY_INTEGRATION_KEY:'9'.repeat(64),
    GMAIL_CLIENT_ID:'fixture-client',GMAIL_CLIENT_SECRET:'fixture-secret',
    BRIEFREADY_GMAIL_MONITOR:'1',BRIEFREADY_GMAIL_POLL_SECONDS:'1',BRIEFREADY_GMAIL_SEND:'1',
    GMAIL_PUBSUB_TOPIC:'projects/test/topics/demo',GMAIL_PUSH_SERVICE_ACCOUNT:'stub@example.test',GMAIL_PUSH_SUBSCRIPTION:'stub'
  },['--import','data:text/javascript,'+encodeURIComponent(stub)]);
  let cookie='';
  async function request(path,body,expected=200,auth=cookie){
    const response=await fetch(server.url+'/api/work/'+path,{headers:{Cookie:auth,...(body?{'Content-Type':'application/json'}:{})},
      ...(body?{method:'POST',body:JSON.stringify(body)}:{}),redirect:'manual',signal:AbortSignal.timeout(5000)});
    assert.equal(response.status,expected,path);
    return {data:expected===303?null:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  const register=async email=>(await request('register',{email,name:'Fixture',password:'fixture-password-23'},200,'')).cookie;
  try{
    cookie=await register('gmail-owner@example.test');
    const guest=await register('other-owner@example.test');
    await request('gmail/monitor-start',{label:'Label_1'},409);
    const start=await request('gmail/start',{send:true});
    const oauth=new URL(start.data.uri);
    assert.equal(oauth.searchParams.get('code_challenge_method'),'S256');
    await request('gmail/callback?code=fixture&state='+oauth.searchParams.get('state'),undefined,303,start.cookie);
    assert.equal((await request('integrations')).data.gmailMonitor.subscription,undefined);
    assert.deepEqual((await request('inbox')).data,[]);
    assert.deepEqual((await request('gmail/labels',{})).data,[{id:'Label_1',name:'Project forms'}]);
    await request('gmail/monitor-start',{label:'INBOX'},400);
    const enabled=await request('gmail/monitor-start',{label:'Label_1'});
    assert.equal(enabled.data.subscription.label,'Project forms');
    for(let i=0;i<30&&(await request('inbox')).data.length<2;i++)await new Promise(resolve=>setTimeout(resolve,150));
    const messages=(await request('inbox')).data;
    assert.ok(messages.length>=2);
    assert.ok(messages.every(m=>m.conversation===messages[0].conversation));
    const reply={id:messages[0].id,text:'Please confirm.',recipient:'priya@example.test',approved:true};
    await request('reply',{...reply,approved:false},403);
    await request('reply',reply,404,guest);
    assert.equal((await request('reply',reply)).data.state,'Submitted');
    await request('reply',reply,409);
    assert.ok(messages.every(m=>m.project===null&&m.source==='Gmail'&&m.sender.includes('priya@example.test')&&m.body.includes('product gallery')));
    assert.deepEqual((await request('gmail/import',{ids:['m1']})).data,{inserted:0,duplicates:1,skipped:0});
    assert.deepEqual((await request('inbox',undefined,200,guest)).data,[]);
    await request('gmail/monitor-stop',{},409,guest);
    await request('gmail/monitor-check',{});
    await request('gmail/monitor-check',{});
    assert.equal((await request('inbox')).data.length,4);
    assert.equal((await request('gmail/monitor-stop',{})).data.subscription,undefined);
    assert.equal((await request('gmail/monitor-check',{})).data.subscription,undefined);
    assert.equal((await request('gmail/disconnect',{})).data.revoked,true);
    assert.equal((await request('integrations')).data.gmail,'Connect available');
    assert.equal((await request('inbox')).data.length,4);
  }finally{await server.stop();}
});

test('AI analysis retries malformed fixtures and returns recoverable errors',async()=>{
  const stub=String.raw`
    let attempts=0;
    globalThis.fetch=async (url,{body})=>{
      if(url!=='https://api.openai.com/v1/chat/completions')throw Error('Unexpected external call');
      const source=JSON.parse(body).messages.at(-1).content;
      if(source.includes('unavailable'))return new Response('',{status:503});
      if(source.includes('retry')&&++attempts===2){
        const report={title:'Website',requirements:[{title:'Website',category:'Deliverable',status:'confirmed',quote:'Build a website',reason:'',output:true,question:'',priority:'High'}]};
        return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(report)}}]});
      }
      return Response.json({choices:[{finish_reason:'stop',message:{content:'invalid fixture'}}]});
    };
  `;
  const server=await boot(':memory:',{OPENAI_API_KEY:'fixture-only'},['--import','data:text/javascript,'+encodeURIComponent(stub)]);
  async function request(text){
    const response=await fetch(server.url+'/api/analyze',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({request:text})});
    return {status:response.status,body:await response.json()};
  }
  try{
    assert.equal((await request('Build a website. Test retry.')).status,200);
    for(const description of ['malformed','unavailable']){
      const result=await request('Build a website. Test '+description+'.');
      assert.equal(result.status,502);
      assert.match(result.body.error,/Try again/);
    }
  }finally{await server.stop();}
});
