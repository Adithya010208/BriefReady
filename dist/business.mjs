import {makeBrief} from './engine.mjs';
import {acceptanceStatuses,trackerStatuses,reviewActions,questionTypes,messageKinds,composeDraft,emptyQuote,calculateQuote,quoteText,inboxStatuses as statuses} from './lifecycle.mjs';

if(document.querySelector('#worknav'))mountWorkspace(document);
export function mountWorkspace(document,offline=null){
const $=(s,r=document)=>r.querySelector(s);
const root=$('#workspace'),dialog=$('#dialog'),toast=$('#toast');
const judge=offline?offline.judge:location.pathname==='/judge';
const shareKey=location.pathname.startsWith('/review/')?location.pathname.split('/').at(-1):'';
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const idAttr=id=>' data-id="'+e(id)+'"';
const button=(text,action,id='',style='secondary')=>'<button type="button" class="button '+style+'" data-action="'+action+'"'+idAttr(id)+'>'+e(text)+'</button>';
const send=(text,attrs='')=>'<button class="button primary" '+attrs+'>'+e(text)+'</button>';
const field=(label,name,value='',type='text',attrs='')=>'<label class="workfield"><span>'+e(label)+'</span><input name="'+name+'" type="'+type+'" value="'+e(value)+'" '+attrs+'></label>';
const area=(label,name,value='',attrs='')=>'<label class="workfield"><span>'+e(label)+'</span><textarea name="'+name+'" '+attrs+'>'+e(value)+'</textarea></label>';
const options=(list,selected)=>list.map(x=>{const [v,label]=Array.isArray(x)?x:[x,x];return '<option value="'+e(v)+'" '+(String(v)===String(selected)?'selected':'')+'>'+e(label)+'</option>';}).join('');
const select=(label,name,list,value='')=>'<label class="workfield"><span>'+e(label)+'</span><select name="'+name+'">'+options(list,value)+'</select></label>';
const check=(label,name,value='1',on=false)=>'<label class="inline-check"><input type="checkbox" name="'+name+'" value="'+e(value)+'" '+(on?'checked':'')+'><span>'+e(label)+'</span></label>';
const wrap=(cls,html)=>'<div class="'+cls+'">'+html+'</div>';
const stack=html=>wrap('stack',html);
const fields=html=>wrap('fields',html);
const actions=html=>wrap('actions',html);
const card=html=>'<section class="card cardpad">'+html+'</section>';
const form=(name,html,id='',attrs='')=>'<form class="stack" data-form="'+name+'"'+idAttr(id)+' '+attrs+'>'+html+'</form>';
const sub=s=>'<p class="sub">'+e(s)+'</p>';
const quote=s=>'<blockquote class="quote">'+e(s)+'</blockquote>';
const badge=s=>'<span class="pill '+e(s?.toLowerCase().replaceAll(' ','-'))+'">'+e(s)+'</span>';
const heading=(title,desc='',act='')=>wrap('workhead','<div><h1>'+e(title)+'</h1>'+sub(desc)+'</div>'+act);
const empty=(title,text)=>card('<h2>'+e(title)+'</h2>'+sub(text));
const record=(main,tools)=>wrap('record',main+actions(tools));
const table=(headers,rows)=>'<div class="tablewrap" tabindex="0"><table><thead><tr>'+headers.map(x=>'<th scope="col">'+e(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+e(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const date=t=>t?new Date(t).toLocaleString():'';
const isPending=q=>!['Resolved','Deferred'].includes(q.status);
const today=()=>{
  const local=new Date();
  return new Date(local.getTime()-local.getTimezoneOffset()*60000).toISOString().slice(0,10);
};
const find=(list,id)=>list.find(x=>String(x.id)===String(id));
const languages=['English','Tamil','Tanglish'];
const currencies=['INR','USD','EUR','GBP','AUD','CAD','SGD','JPY'];
const areas=['Overview','Client inbox','Projects','Templates','Integrations'];
const tabs=['Overview','Original messages','Requirements','Decision impact','Clarifications','Brief & scope','Scope changes','ProofEngine','Quotation','Acceptance','Client links'];
let account=null,projects=[],inbox=[],settings={builtIns:[],templates:[],catalogue:[]},integrations={},p=null,shares=[];
let section='Overview',tab='Overview',opened='',mode='login',draftProject=null,incoming='',error='',busy=false,toastTimer,doc=null,submitted=false,quoteDraft=null,search='',trackerFilter='All';
let proof={plan:null,runs:[],change:''},proofTimer;
let gmailResults=null,gmailQuery='',gmailLabels=null;
function notify(text){toast.textContent=text;clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.textContent='',4500);}
async function api(path,body){
  if(offline)return offline.request(path,body);
  let res;
  const headers=judge?{'X-BriefReady-Demo':'judge'}:{};
  if(body!==undefined)headers['Content-Type']='application/json';
  try{res=await fetch('/api/'+path,{headers,...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)}),signal:AbortSignal.timeout(49000)});}
  catch{throw Error('The workspace could not finish the request. Check the connection and retry.');}
  const r=await res.json().catch(()=>({error:'The server returned an unreadable response.'}));
  if(!res.ok||r.error)throw Object.assign(Error(r.error||'The request failed.'),{status:res.status});return r;
}
const work=(path,data)=>api('work/'+path,data);
async function refresh(){
  [projects,inbox,settings,integrations]=await Promise.all([work('projects'),work('inbox'),work('settings'),work('integrations')]);
}
async function openProject(id,next='Overview'){
  const r=await work('projects/'+id);p=r.project;shares=r.shares;proof=r.proof;tab=next;section='Projects';incoming='';search='';trackerFilter='All';quoteDraft=null;
}
async function change(op,body={}){
  const r=await work('project/'+p.id,{op,revision:p.revision,...body});
  if(r.project)p=r.project;
  if(r.shares)shares=r.shares;
  if(['proof','baseline','publish-changes','acceptance-update'].includes(op))proof=(await work('projects/'+p.id)).proof;
  return r;
}
async function run(fn,button=null,message=''){
  if(busy)return;
  busy=true;error='';$('#workerror')?.remove();const label=button?.textContent;
  if(button){button.disabled=true;button.textContent='Working…';}
  try{await fn();render();if(message)notify(message);}
  catch(err){
    if(err.status===401&&account){account=null;p=null;render();}
    error=err.message;
    const destination=dialog.open?dialog:root;
    destination.insertAdjacentHTML('afterbegin','<p class="notice" id="workerror" role="alert">'+e(error)+'</p>');
  }finally{busy=false;if(button?.isConnected){button.disabled=false;button.textContent=label;}}
}
function modal(title,body){
  dialog.innerHTML='<h2 id="dialog-title">'+e(title)+'</h2>'+wrap('toppad',body);
  if(!dialog.open)dialog.showModal();
}
function confirm(title,desc,op,id=''){modal(title,stack(sub(desc)+actions(button('Cancel','close')+button(title,op,id,'primary'))));}
async function copy(text){
  if(!text.trim()){notify('There is nothing to copy.');return;}
  try{await navigator.clipboard.writeText(text);notify('Copied to clipboard');}
  catch{modal('Copy manually',area('Text','copy',text,'readonly')+button('Close','close'));$('[name="copy"]',dialog).select();}
}
function auth(){
  if(judge)return empty('Demo unavailable','Your session may have expired.')+'<a class="button primary" href="/judge">Open a fresh demo</a>';
  return '<div class="access">'+heading('Business workspace',mode==='register'?'Create a workspace for your client projects.':'Manage client requests, scope and delivery.')+
    '<section class="judge-entry"><h2>Explore BriefReady</h2><p>Open two sample projects and test a checkout in ProofEngine. No account needed.</p><a href="/judge" class="button">Open judge demo <span aria-hidden="true">→</span></a></section>'+
    '<div class="access-divider">or '+(mode==='register'?'create your own workspace':'sign in to your workspace')+'</div>'+
    (offline?sub('Browser workspace · Accounts and projects stay in this browser. Use a separate password from your server account.'):'')+card(form('auth',
    (mode==='register'?field('Business name','name','','text','required'):'')+
    field('Email','email','','email','required autocomplete="email"')+field('Password','password','','password','required minlength="12" autocomplete="'+(mode==='register'?'new-password':'current-password')+'"')+
    actions(send(mode==='register'?'Create workspace':'Sign in')+button(mode==='register'?'Use an existing workspace':'Create a workspace','auth-mode','','ghost'))))+'</div>';
}
function dashboard(){
  const guided=projects.find(x=>x.title==='Delivery rules · Synthetic demo'&&!x.baseline);
  const ready=projects.find(x=>x.title==='Checkout · Ready to verify'&&x.baseline);
  const counts=[['Projects',projects.length,'Projects'],['Unread messages',inbox.filter(m=>m.unread).length,'Client inbox'],['Pending clarifications',projects.reduce((n,x)=>n+x.pending,0),'Projects'],['Reviewed scopes',projects.filter(x=>x.baseline).length,'Projects']];
  const recent=projects.slice(0,5).map(project=>record(
    '<div><h3>'+e(project.title)+'</h3>'+sub([project.client,project.pending+' pending',date(project.updated)].filter(Boolean).join(' · '))+'</div>',
    button('Open project','open-project',project.id))).join('');
  return heading('Overview',account.name,button('View projects','section','Projects','primary'))+
    (judge?'<section class="judge-entry"><h2>Try the checkout challenge</h2><p>Should a ₹1,000 order ship free? Start with the client’s message or go straight to the reviewed scope and test the checkout.</p>'+
      actions((ready?button('Open ProofEngine','verify-demo',ready.id):'')+(guided?button('Explore client request','guided-project',guided.id):button('Start guided demo','start-demo')))+
      (offline?'<small>Sample data only · Reloading or exiting clears this demo.</small></section>':'<small>Sample data only · Session ends '+e(date(account.demoExpiry))+' · Exiting clears this demo.</small></section>'):
      card(record('<div><h2>From First Message to Verified Delivery</h2>'+sub('Explore a synthetic shop enquiry, clarify delivery charges and run ProofEngine against three checkout builds.')+'</div>',button('Start guided demo','start-demo','','primary'))))+
    wrap('overview-counts',counts.map(([name,n,dest])=>'<button class="card" data-action="section"'+idAttr(dest)+'><span>'+e(name)+'</span><strong>'+n+'</strong></button>').join(''))+
    card('<h2>Recent projects</h2>'+ (recent||sub('Create a project or import a client message to get started.'))+
      actions(button('New project','section','Projects','primary')+button('Review inbox','section','Client inbox')));

}
function projectsView(){
  return heading('Projects','Start a project or pick up an existing client request.')+stack(card(form('new-project',
    fields(field('Project name','title',draftProject?.subject||'','text','required maxlength="160"')+field('Client name','client',draftProject?.sender||'','text','maxlength="120"'))+
    (draftProject?quote(draftProject.body):'')+actions(send('Create project')+(draftProject?button('Cancel','cancel-project'):''))
  ))+(projects.length?projects.map(x=>card(record('<div><h2>'+e(x.title)+'</h2>'+sub([x.client,x.pending+' pending',x.baseline?'Scope v'+x.baseline:''].filter(Boolean).join(' · '))+'</div>',button('Open project','open-project',x.id)))).join(''):empty('No projects yet','Create your first project using the form above.')));
}
let conversation='';
let inboxFilter={query:'',status:'',assignment:''};
function inboxView(){
  const query=inboxFilter.query.trim().toLowerCase();
  const visible=inbox.filter(m=>(!conversation||conversation===m.conversation)&&(!inboxFilter.status||m.status===inboxFilter.status)&&
    (!inboxFilter.assignment||(inboxFilter.assignment==='assigned')===Boolean(m.project))&&
    (!query||[m.subject,m.sender,m.body,m.source,projects.find(x=>x.id===m.project)?.title].some(value=>value?.toLowerCase().includes(query))));
  const filters=form('inbox-filter',fields(field('Search messages','query',inboxFilter.query,'search','placeholder="Sender, message or project"')+
    select('Status','status',[['','All statuses'],...statuses.map(value=>[value,value])],inboxFilter.status)+
    select('Assignment','assignment',[['','All messages'],['assigned','Assigned'],['unassigned','Awaiting project assignment']],inboxFilter.assignment))+
    actions(send('Apply filters')+button('Clear filters','reset-inbox-filter')+(inbox.length&&inbox.length%500===0?button('Load older messages','more-inbox'):'')));
  return heading('Client inbox','Review imported originals and assign each message to the right project.')+stack(card(form('import',
    fields(select('Intake method','kind',[['eml','Email file (.eml)'],['whatsapp','WhatsApp export (.txt)'],['text','Plain text file (.txt)'],['manual','Manual text']])+field('Choose a file','file','','file','accept=".eml,.txt,text/plain,message/rfc822"'))+
    area('Or paste the message or export','text')+actions(send('Import for review'))))+
    (inbox.length?card(filters+sub(visible.length+' of '+inbox.length+' messages'))+
    (visible.length?visible.map(m=>card(record('<div><h2>'+e(m.sender||m.subject)+'</h2>'+sub([m.source,m.processing||'Needs review',m.time||date(m.received),projects.find(x=>x.id===m.project)?.title||'Unassigned'].join(' · '))+sub(m.body.slice(0,140))+'</div>',badge(m.status)+(m.unread?badge('Unread'):'')+button(opened===m.id?'Close':'Open message','open-message',m.id))+
      (opened===m.id?stack('<div class="source">'+e(m.body)+'</div>'+
        (m.attachments?.length?sub('Attachment names · '+m.attachments.map(x=>x.name).join(', ')):'')+form('assign',
        fields(select('Project','project',[['','Unassigned'],...projects.map(x=>[x.id,x.title])],m.project||'')+select('Processing status','status',statuses,m.status))+
        (m.replies||[]).map(r=>sub('Reply · '+r.state+' · '+date(r.approved))).join('')+
        actions((m.conversation&&inbox.some(x=>x.id!==m.id&&x.conversation===m.conversation)?button('View conversation','conversation',m.id):'')+
          (m.recipient?button('Review reply','compose-reply',m.id):'')+send('Save assignment')+button('Create project','from-message',m.id)+(m.project?button('Use in project','use-message',m.id):'')+button('Delete','delete-message',m.id,'ghost danger')),m.id)):'')
    )).join(''):empty('No matching messages','Change the search or filters to see more messages.')):empty('Inbox is empty','Import an email, WhatsApp export or text file, or paste an enquiry.')));
}
async function readIntakeFile(file){
  const bytes=new Uint8Array(await file.arrayBuffer());
  const encoding=bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':'utf-8';
  try{return new TextDecoder(encoding,{fatal:true}).decode(bytes);}
  catch{throw Error('Save the file as UTF-8 or UTF-16 text, then try again.');}
}
const templateOptions=()=>[['','Choose a template'],...settings.builtIns.concat(settings.templates).map(t=>[t.id,t.name])];
function settingsView(){
  return heading('Templates & catalogue','Keep standard questions and the service prices you set.')+wrap('workgrid',
    stack(card('<h2>Built-in templates</h2>'+settings.builtIns.map(t=>'<details class="toppad"><summary>'+e(t.name)+'</summary><ul>'+t.questions.map(q=>'<li>'+e(q)+'</li>').join('')+'</ul></details>').join(''))+
      card(stack('<h2>Company templates</h2>'+settings.templates.map(t=>record('<strong>'+e(t.name)+'</strong>',button('Edit','edit-template',t.id,'small secondary')+button('Duplicate','duplicate-template',t.id,'small secondary')+button('Delete','delete-template',t.id,'small ghost danger'))).join('')+actions(button('New template','edit-template','','primary')))))+
    card(stack('<h2>Service catalogue</h2>'+settings.catalogue.map(i=>record('<div><strong>'+e(i.name)+'</strong>'+sub(i.currency+' '+i.price)+'</div>',button('Edit','edit-catalogue',i.id,'small secondary')+button('Delete','delete-catalogue',i.id,'small ghost danger'))).join('')+actions(button('New service','edit-catalogue','','primary')))));
}
function gmailMonitorView(){
  const monitor=integrations.gmailMonitor;
  if(!monitor?.available)return '';
  const current=monitor.subscription;
  return '<h3>Automatic label import</h3>'+ (current?
    sub('Monitoring '+current.label+' · '+current.state+' · '+(current.push?'Push and scheduled checks':'Scheduled checks'))+
    sub((current.checked?'Last checked '+date(current.checked):'Waiting for the first check')+
      ' · '+current.imported+' imported · '+current.skipped+' unreadable')+
    actions((current.state==='Ready'||current.state==='Will retry'?button('Check now','gmail-monitor-check'):'')+
      button('Stop monitoring','gmail-monitor-stop','','ghost danger')):
    sub('Choose a custom Gmail label for project mail. Messages already in that label and newly labelled messages go to the Client inbox for review.')+
    (gmailLabels?.length?form('gmail-monitor-start',select('Gmail label','label',[['','Choose a label'],...gmailLabels.map(x=>[x.id,x.name])])+
      actions(send('Start monitoring'))):
      (gmailLabels?sub('Create a custom label in Gmail and try again.'):'')+actions(button(gmailLabels?'Reload labels':'Choose label','gmail-labels'))));
}
function integrationsView(){
  const gmail='<h2>Gmail</h2><p class="toppad">'+badge(integrations.gmail)+'</p>'+
    (integrations.gmail==='Connected'?stack(sub('Search for messages, then select only the ones to import.')+form('gmail-search',field('Gmail search or label','query',gmailQuery,'search','required maxlength="240" placeholder="label:client-project"')+actions(send('Search Gmail')))+
      (gmailResults?gmailResults.length?form('gmail-import',gmailResults.map(m=>check([m.subject,m.sender,m.date].filter(Boolean).join(' · '),'ids',m.id)).join('')+actions(send('Import selected messages'))):sub('No messages match this search.'):'')+
      (integrations.identity?.email?sub(integrations.identity.email+(integrations.identity.send?' · Replies enabled':' · Read only')):'')+
      (integrations.identity?.error?sub(integrations.identity.error):'')+
      (integrations.identity?.allowSend&&!integrations.identity.send?button('Enable Gmail replies','gmail-grant'):'')+
      gmailMonitorView()+
      actions(button('Reconnect','gmail-connect')+button('Disconnect Gmail','gmail-disconnect','','ghost danger'))):
      sub('Import selected mail using an .eml file or connect a configured Gmail account.')+
      (integrations.gmail==='Connect available'?actions(button('Connect Gmail','gmail-connect','','primary')):''));
  return heading('Integrations','Available service connections and file alternatives.',button('Diagnostics','diagnostics'))+wrap('workgrid',card(gmail)+[
    ['Email forwarding',integrations.email,'Forwarded mail lands in the review queue when a signed receiving relay is configured. You can also import an .eml file.'],
    ['WhatsApp Business',integrations.whatsapp,'Import an exported conversation as plain text.'],['Requirement analysis',integrations.analysis,'External processing is available only when configured.']
  ].map(([title,status,desc])=>card('<h2>'+e(title)+'</h2><p class="toppad">'+badge(status)+'</p>'+sub(desc))).join(''));
}
function projectOverview(){
  const base=p.baselines.at(-1);
  return stack(card(record('<div><h2>Project details</h2>'+sub(p.client||'Client name not recorded')+'</div>',button('Delete project','delete-project','','ghost danger'))+
    '<p class="toppad">'+badge(p.completedAt?'Completed':base?'Reviewed scope v'+base.version:p.analysis?'Analysis ready':'New project')+'</p>'+
    (p.completedAt?sub('Completed '+date(p.completedAt)+(p.completionFeedback?' · '+p.completionFeedback:'')):'')+
    button(p.analysis?'Review requirements':'Analyse a request','tab',p.analysis?'Requirements':'Original messages','primary'))+
    card('<h2>Recent activity</h2>'+(p.audit.length?p.audit.slice(0,10).map(x=>sub(date(x.at)+' · '+x.event+(x.note?' · '+x.note:''))).join(''):sub('Activity will appear as the project progresses.'))));
}
function originalMessages(){
  const matches=inbox.filter(m=>m.project===p.id),suggested=/portfolio/i.test(p.request)?'built-in-1':/shop|e-commerce/i.test(p.request)?'built-in-2':/website/i.test(p.request)?'built-in-0':'';
  return stack(card('<h2>Original request</h2>'+(p.baselines.length?quote(p.request)+button('Review later instructions','tab','Scope changes','primary'):
    form('analyse',area('Request text','text',incoming||p.request,'required maxlength="20000" class="long"')+
      fields(select('Analysis language','language',languages)+select('Suggested template','template',templateOptions(),suggested))+
      (p.gmailDerived||matches.some(m=>m.source==='Gmail')?sub('Gmail content stays in local analysis.'):
        integrations.analysis==='Configured'?check('Send this request to the configured AI provider for analysis','external'):sub('Local Tamil and Tanglish analysis uses a supported vocabulary.'))+actions(send('Analyse request')))))+
    (matches.length>1?card(form('batch','<h2>Combine messages</h2>'+sub('Select related messages in receipt order. This uses local analysis and keeps the originals.')+
      [...matches].reverse().map(m=>check((m.time||date(m.received))+' · '+m.body.slice(0,120),'ids',m.id)).join('')+
      actions(send(p.baselines.length?'Compare selected messages':'Analyse selected messages')))):'')+
    (matches.length?matches.map(m=>card(record('<div><h2>'+e(m.subject)+'</h2>'+sub(m.sender+' · '+m.source+' · '+(m.time||date(m.received)))+'</div>',button(p.baselines.length?'Compare to scope':'Use as request','use-message',m.id))+quote(m.body))).join(''):empty('No assigned messages','Assign imported originals from the client inbox.')));
}
const noAnalysis=()=>empty('Analysis required','Analyse a request in Original messages.');
function requirements(){
  if(!p.analysis)return noAnalysis();
  return stack(card(record('<div><h2>Source evidence</h2>'+sub(p.analysis.mode+' · '+p.analysis.language)+'</div>',button('Copy requirements','copy-req'))+
    '<div class="source" id="original-source">'+e(p.analysis.source)+'</div>')+
    p.analysis.requirements.map(r=>{
      const original=p.sources?.at(-1)?.originals.find(m=>m.id===r.messageId);
      return card(record('<h3>'+e(r.title)+'</h3>',badge(r.status))+sub(r.category+(r.reason?' · '+r.reason:''))+
        (original?sub([original.source,original.sender,original.time||date(original.received)].join(' · ')):'')+
        (r.quote?quote(r.quote)+button('Show in source','highlight',r.id,'ghost small'):''));
    }).join(''));
}
function impact(){
  const result=p.analysis?.impacts||[];
  const results=result.length?result.map(i=>card('<h2>'+e(i.title)+'</h2>'+sub(i.note||'Possible approaches for the client to consider.')+quote(i.quote)+table(i.headers||['Dimension',i.a,i.b],i.rows)+sub(i.question))).join(''):empty('No supported findings','The engine compares recognised decisions, thresholds, and percentage discounts.');
  return stack(results+card('<details><summary>Verify a structured rule model</summary>'+sub('Use JSON to declare verified rules and a finite set of values for each rule field. The engine checks up to 100 combinations.')+
    '<details class="toppad"><summary>Format example</summary>'+quote(JSON.stringify({rules:[{when:[{field:'subtotal',op:'gt',value:100}],outcome:'Free'}],domains:{subtotal:[99.99,100,100.01]}},null,2))+'</details>'+
    form('verify-model',area('Rule model JSON','model','','required class="long"')+actions(send('Verify model')))+'<div id="model-results"></div></details>'));
}
function tracker(){
  if(!p.analysis)return noAnalysis();
  const all=p.analysis.questions;
  const overdue=q=>isPending(q)&&q.followUp&&q.followUp<today();
  const selected=all.filter(q=>(q.text+' '+q.owner+' '+q.status).toLowerCase().includes(search.toLowerCase())&&
    (trackerFilter==='All'||trackerFilter==='Pending'&&isPending(q)||trackerFilter==='Overdue'&&overdue(q)||trackerFilter==='High priority'&&q.priority==='High'));
  return stack(card(record('<div><h2>'+all.filter(isPending).length+' pending</h2>'+sub('Review client answers before adding them to the brief.')+'</div>',button('Draft client message','draft-open','','primary'))+
    form('tracker-filter',fields(field('Search','search',search,'search')+select('Filter','filter',['All','Pending','Overdue','High priority'],trackerFilter))+actions(send('Apply filters'))))+
    (selected.length?selected.map(q=>card(form('tracker',actions(badge(q.status)+badge(q.priority+' priority')+(overdue(q)?badge('Overdue'):''))+
      area('Question','text',q.text,'required')+sub(q.reason)+
      (p.analysis.requirements.find(r=>r.id===q.id)?.quote?quote(p.analysis.requirements.find(r=>r.id===q.id).quote):'')+
      fields(field('Decision owner','owner',q.owner)+field('Follow-up date','followUp',q.followUp,'date')+select('Priority','priority',['High','Medium','Low'],q.priority)+select('Status','status',trackerStatuses,q.status))+
      area('Client response','answer',q.answer)+(q.reviewed?sub('Reviewed response · '+q.reviewed):'')+
      actions(send('Save')+send('Approve response','name="approve"')+(isPending(q)&&!q.reviewed?button('Draft reminder','draft-open',q.id,'ghost'):'')),q.id))).join(''):empty('No matching questions','Try another tracker filter.')));
}
function brief(){
  if(!p.analysis)return noAnalysis();
  return stack(card(form('brief',area('Editable working brief','text',p.brief||(p.baselines.at(-1)?.brief||makeBrief(p.analysis)),'class="long" maxlength="60000"')+
    sub('The reviewed scope snapshot uses confirmed requirements and reviewed responses.')+
    actions(send('Save working brief')+button('Copy working brief','copy-brief')+button('Save reviewed scope','save-baseline','','primary'))))+
    (p.baselines.length?card('<h2>Scope version history</h2>'+p.baselines.slice().reverse().map(x=>'<details class="toppad"><summary>'+e('Version '+x.version+' · '+date(x.at))+'</summary>'+quote(x.brief)+button('Copy version','copy-version',x.version,'small secondary')+'</details>').join('')):''));
}
function changes(){
  if(!p.baselines.length)return empty('Establish a scope baseline','Save a reviewed scope under Brief & scope before comparing later instructions.');
  return stack(card(form('change-intake',area('New client instruction','text',incoming,'required maxlength="20000"')+
    field('Intended scope of review','intended','','text','placeholder="Optional, e.g. delivery only"')+actions(send('Compare to reviewed scope'))))+
    (p.changes.some(c=>c.review==='Approve'&&!c.applied)?actions(button('Publish approved changes','publish','','primary')):'')+
    p.changes.slice().reverse().map(c=>card(record('<h2>'+e(c.kind)+'</h2>',badge(c.applied?'Published':c.review))+
      (c.previous?'<h3>Previous requirement</h3>'+quote(c.previous.quote):'')+'<h3>New evidence</h3>'+quote(c.quote)+
      (c.affected.length?sub('Affected deliverables · '+c.affected.join(', ')):'')+(c.intended?sub('Intended review · '+c.intended):'')+
      (!c.applied&&c.baseline===p.baselines.at(-1).version?changeImpact(c):'')+
      (c.outsideScope?'<p class="notice">Check whether this proposal is outside the intended scope.</p>':'')+
      (c.impacts||[]).map(i=>'<details class="toppad"><summary>'+e(i.title)+'</summary>'+table(i.headers||['Dimension',i.a,i.b],i.rows)+'</details>').join('')+
      (c.verification?.length?table(['Scenario','Previous','Proposed'],c.verification.map(v=>[v.input,v.before,v.after])):'')+
      (!c.applied?form('change-review',area('Proposed wording','proposed',c.proposed,'required')+select('Review decision','action',reviewActions,reviewActions.includes(c.review)?c.review:'Clarify')+actions(send('Save review')),c.id):''))).join(''));
}
function changeImpact(c){
  const affected=p.acceptance.filter(x=>!x.stale&&(x.proof||c.affected.includes(x.title)||x.evidence===c.previous?.quote));
  const tests=proof.runs.find(r=>!r.stale)?.cases||[];
  return (affected.length?sub('Recheck criteria · '+affected.map(x=>x.title).join(', ')):'')+
    (tests.length?sub('Publishing creates a new scope version. Recheck '+tests.map(t=>t.id).join(', ')+'.'):'')+
    (p.quotes.length?sub('Review quotation '+p.quotes.at(-1).quote.number+' before issuing a revision.'):'')+
    button('Draft change discussion','discuss',c.id,'ghost');
}
function getQuote(){return quoteDraft ||= p.quotes.at(-1)?structuredClone(p.quotes.at(-1).quote):emptyQuote(p,account.name);}
function readQuote(){
  const original=getQuote(),f=$('[data-form="quotation"]',root);
  if(!f)return original;
  const data=Object.fromEntries(new FormData(f)),q={};
  for(const k of Object.keys(original))if(k!=='items')q[k]=data[k]||'';
  q.items=original.items.map((_,i)=>({name:data['name-'+i],quantity:data['qty-'+i],price:data['price-'+i]}));return quoteDraft=q;
}
function totalView(q){
  try{const x=calculateQuote(q);return '<dl class="totals">'+[['Subtotal','subtotal'],['Discount','discount'],['Charges','charges'],['Tax','tax'],['Grand total','total']].map(([label,k])=>'<dt>'+label+'</dt><dd>'+e(q.currency+' '+x[k])+'</dd>').join('')+'</dl>';}
  catch(err){return sub(err.message);}
}
function quotation(){
  const q=getQuote(),last=p.quotes.at(-1),base=p.baselines.at(-1);
  return stack((last&&base&&last.baseline!==base.version?'<div class="notice">Scope changed after the last quotation. Review pricing and deliverables before issuing a revision.</div>':'')+
    card(form('quotation',fields(field('Business details','business',q.business)+field('Client details','client',q.client)+field('Project title','title',q.title,'text','required')+
      field('Quotation number','number',q.number,'text','required')+field('Quotation date','date',q.date,'date','required')+field('Valid through','valid',q.valid,'date')+select('Currency','currency',currencies,q.currency))+
      q.items.map((x,i)=>fields(field('Service or deliverable','name-'+i,x.name,'text','required')+field('Quantity','qty-'+i,x.quantity)+field('Unit price','price-'+i,x.price)+button('Remove line','quote-remove',i,'ghost danger'))).join('')+
      actions(button('Add line','quote-add')+button('Add catalogue service','quote-catalogue'))+
      fields(field('Discount (%)','discount',q.discount)+field('Tax (%)','tax',q.tax)+field('Additional charges','charges',q.charges))+
      '<div id="totals">'+totalView(q)+'</div>'+area('Payment milestones','milestones',q.milestones)+area('Commercial terms','terms',q.terms)+area('Notes','notes',q.notes)+
      actions(send('Save draft')+send('Save issued revision','name="issued"')+button('Copy quotation','quote-copy')+button('Print / save PDF','quote-print'))))+
    (p.quotes.length?card('<h2>Quotation history</h2>'+p.quotes.slice().reverse().map(x=>wrap('toppad',record('<div><strong>'+e(x.quote.number+' · Revision '+x.version)+'</strong>'+sub((x.issued?'Issued':'Draft')+' · '+x.quote.currency+' '+x.totals.total)+'</div>',button('Copy revision','copy-quote-version',x.id,'small secondary')))).join('')):''));
}
function acceptance(){
  return stack(card(record('<div><h2>Delivery acceptance</h2>'+sub('Generate proposals from reviewed deliverables and approve the criteria you will use.')+'</div>',button('Generate criteria','accept-create','','primary')+button('Copy summary','accept-copy')))+
    (p.acceptance.length?p.acceptance.map(c=>card(form('acceptance',record('<h3>'+e(c.title)+'</h3>',badge(c.stale?'Re-review needed':c.approved?'Approved':'Proposed'))+
      (c.proof?sub('ProofEngine · '+(c.stale?'Stale':proof.runs.find(r=>r.criterion===c.id)?.status||'Not Run'))+button('View checks','tab','ProofEngine'):'')+
      (c.evidence?quote(c.evidence):'')+area('Acceptance criteria','criteria',c.criteria,c.proof?'readonly':'required')+select('Delivery status','status',acceptanceStatuses,c.status)+area('Comments','comment',c.comment)+sub('Client review · '+c.clientStatus)+
      actions(send('Save')+send('Approve criteria','name="approve"')),c.id))).join(''):empty('No acceptance criteria','Save reviewed scope before generating proposals.'))+
    (p.completedAt?card('<h2>Project complete</h2>'+sub(date(p.completedAt))+sub(p.completionFeedback)):
      p.acceptance.length?card('<h2>Complete project</h2>'+sub('Complete acceptance for each reviewed deliverable before closing the project.')+
        form('complete',area('Final client feedback','feedback','','maxlength="4000"')+actions(send('Mark project complete')))):''));
}
function links(){
  const questions=(p.analysis?.questions||[]).filter(q=>!q.reviewed);
  return stack(card('<h2>Share with a client</h2>'+sub('Share selected content through an expiring, revocable link.')+form('share',fields(select('Share type','kind',[['clarification','Clarification questionnaire'],['scope','Scope acknowledgement'],['acceptance','Delivery review']])+field('Expires in hours','hours',168,'number','min="1" max="720" required'))+
    '<div id="question-settings">'+questions.map(q=>'<details class="toppad"><summary>'+e(q.text)+'</summary>'+check('Include question','ids',q.id,true)+
      fields(select('Answer type','type-'+q.id,questionTypes,'Long text')+field('Choice options (comma separated)','options-'+q.id))+'</details>').join('')+'</div>'+
    '<div id="accept-settings" hidden>'+p.acceptance.filter(c=>c.approved&&!c.stale).map(c=>check(c.title,'criteria',c.id,true)).join('')+'</div>'+
    (proof.runs.length?'<div id="report-settings" hidden>'+area('Optional delivery report for this link','report','','maxlength="12000" class="long"')+'</div>':'')+
    check('Allow partial questionnaires','partial','1',true)+check('Allow corrections from the same browser','allowCorrections')+actions(send('Create review link'))))+
    shares.map(s=>card(record('<div><h2>'+e(s.kind==='scope'?'Scope acknowledgement':s.kind==='acceptance'?'Delivery review':'Clarification questionnaire')+'</h2>'+sub('Version '+(s.version??'-')+' · Expires '+date(s.expires))+'</div>',
      badge(s.revoked?'Revoked':s.outdated?'Outdated':s.expires<Date.now()?'Expired':'Active')+(s.revoked?'':button('Revoke','revoke',s.id,'ghost danger')))+
      (s.replies.length?s.replies.map(r=>wrap('toppad',card(record('<h3>'+e(r.name+' · '+r.action)+'</h3>',badge(r.review))+sub(date(r.at)+(r.supersedes?' · Correction':''))+
        (r.comment?quote(r.comment):'')+r.entries.map(x=>'<p><strong>'+e(x.question)+'</strong><br>'+e(x.answer)+' · '+e(x.classification)+'</p>'+
          (x.proposals||[]).map(c=>sub(c.kind+' · '+c.quote+(c.previous?' · Previous: '+c.previous:''))).join('')).join('')+
        (r.review==='Awaiting review'?form('reply',select('Review decision','action',reviewActions,'Approve')+actions(send('Save review')),r.id,'data-share="'+e(s.id)+'"'):'')
      ))).join(''):sub('No responses received.')))).join(''));
}

function deliveryReport(){
  const run=proof.runs[0];
  if(!run)return '';
  const lines=[p.title,'Synthetic checkout · '+run.build+' · '+run.method+' · Scope v'+run.version,
    (run.stale?'Stale · ':'')+run.status+' · '+date(run.finished||run.approvedAt),
    'Passed '+run.results.filter(x=>x.status==='Passed').length+' · Failed '+run.results.filter(x=>x.status==='Failed').length+' · Unexecuted '+(run.cases.length-run.results.length)+' · Planned '+run.cases.length,
    'Reviewed condition · '+run.criteria,
    ...run.results.map(x=>x.id+' · ₹'+x.input+' · Expected ₹'+x.expected+' · Observed ₹'+x.actual.delivery+' · '+x.status),
    'Manual review: '+run.coverage.filter(c=>!run.cases.some(test=>test.requirementIds.includes(c.id))).map(c=>c.text).join(', '),
    'Limited to the listed synthetic checkout inputs. Client acceptance is recorded separately.'];
  return lines.join('\n');
}
function verification(){
  const {plan,runs}=proof;
  if(!plan)return card(stack('<h2>ProofEngine</h2>'+sub('Save reviewed scope to generate checks for delivery rules.')+button('Review scope','tab','Brief & scope')));
  const latest=runs[0];
  const pending=['Queued','Running'].includes(latest?.status);
  const coverage=plan.coverage.map(c=>[c.id,c.quote,c.text,plan.cases.filter(test=>test.requirementIds.includes(c.id)).map(t=>t.id).join(', ')||'Manual review required']);
  const proposal=plan.cases.length?form('proof',
    table(['Check','Source','Order value','Expected charge'],plan.cases.map(c=>[c.id,c.requirementIds.join(', '),'₹'+c.input,'₹'+c.expected]))+
    fields(select('Synthetic shop build','build',[['checkout-1','1 · Original checkout'],['checkout-2','2 · Boundary fix'],['checkout-3','3 · Revised fee']],latest?.build||'checkout-1')+
      select('Run using','method',offline?[['Browser','Simulated checkout in this browser']]:[['API','API · GET /api → delivery'],['Browser','Browser · fill subtotal and calculate']],latest?.method||'API'))+
    check('I approve these expected charges and authorise checks on the isolated demo checkout.','authorized')+
    actions(send('Approve and run checks',pending?'disabled':''))):sub(plan.reason);
  const history=runs.map(run=>card(stack(record('<div><h3>'+e(run.build+' · '+run.method+' · Scope v'+run.version)+'</h3>'+
    sub(date(run.finished||run.approvedAt)+' · '+run.attempts+' attempts')+'</div>',badge(run.stale?'Stale':run.status))+
    (run.results.length?table(['Test','Subtotal','Expected','Observed','HTTP','Time','Result'],run.results.map(t=>
      [t.id,'₹'+t.input,'₹'+t.expected,'₹'+t.actual.delivery,t.actual.status,t.actual.ms+' ms',t.status])):
      sub(run.status==='Execution Error'?'Runner unavailable after retries. Check your Chrome installation or choose API.':run.status))+
    '<details><summary>Source evidence and approved criterion</summary>'+quote(run.criteria)+run.rules.map(rule=>sub(rule.id+' · '+rule.quote)).join('')+'</details>'+
    run.results.filter(t=>t.status==='Failed').map(t=>button('Trace '+t.id,'trace',run.id+'/'+t.id)).join('')))).join('');
  return stack(card(stack('<h2>ProofEngine · Scope v'+p.baselines.at(-1).version+'</h2>'+
    sub(offline?'Simulated checks use sample checkout rules in this browser.':'Compare reviewed delivery charges with an isolated checkout. Only synthetic order values reach the runner.')+
    plan.rules.filter(r=>r.question).map(r=>quote(r.question+' — '+r.quote)).join('')+proposal))+
    (pending?sub('Checking the demo shop. Results refresh automatically.'):'')+
    (latest&&!latest.stale&&!pending?card(stack('<h2>Delivery report</h2>'+area('Edit before exporting','report',deliveryReport(),'class="long"')+
      actions(button('Download report','download-proof')+button('Review with client','report-link')))):'')+
    card(stack('<h2>Requirement coverage</h2>'+table(['ID','Original evidence','Reviewed scope','Checks'],coverage)+button('Review decisions','tab','Clarifications')))+
    (history?'<h2>Run history</h2>'+history:''));
}
function demoGuide(){
  if(!p.demo)return '';
  const decision=p.analysis.questions.find(q=>q.text.includes('delivery cost'));
  const base=p.baselines.at(-1);
  const good=proof.runs.some(r=>!r.stale&&r.status==='Passed');
  let next;
  if(!base&&!decision?.answer)next=button('Receive sample client reply','demo-reply');
  else if(!base&&!decision?.reviewed)next=button('Review delivery reply','tab','Clarifications');
  else if(!base)next=button('Save reviewed scope','save-baseline');
  else if(base.version===1&&good)next=button('Load revised delivery fee','demo-change');
  else next=button('Open ProofEngine','tab','ProofEngine');
  return wrap('demo-guide',record('<div><strong>Synthetic shop · Guided demo</strong>'+sub(!base?
    'Who pays delivery on a ₹1,000 order? Review the sample reply and approve it before saving scope.':
    base.version===1?'Run build 1, then build 2. Once the boundary passes, load the new fee and publish the approved change.':
    'Previous results are stale. Review the new charge and run build 3.')+'</div>',next));
}

function projectView(){
  clearTimeout(proofTimer);
  if(tab==='ProofEngine'&&['Running','Queued'].includes(proof.runs[0]?.status)){
    const projectId=p.id;
    proofTimer=setTimeout(async()=>{
      if(p?.id!==projectId||tab!=='ProofEngine')return;
      try{
        const result=await work('projects/'+projectId);
        if(p?.id===projectId&&tab==='ProofEngine'){proof=result.proof;render();}
      }catch{notify('Refresh the project to check run status.');}
    },1700);
  }
  return heading(p.title,p.client||'Project workspace',actions(button('Refresh project','refresh-project','','ghost')+button('All projects','section','Projects')))+'<nav class="worktabs" aria-label="Project sections">'+tabs.map(name=>'<button class="button ghost small" data-action="tab"'+idAttr(name)+(tab===name?' aria-current="page"':'')+'>'+e(name)+'</button>').join('')+'</nav>'+
    demoGuide()+({'ProofEngine':verification,'Overview':projectOverview,'Original messages':originalMessages,'Requirements':requirements,'Decision impact':impact,'Clarifications':tracker,'Brief & scope':brief,'Scope changes':changes,'Quotation':quotation,'Acceptance':acceptance,'Client links':links}[tab])();
}
function answerControl(q){
  const n='value-'+q.id;
  if(q.type==='Choice')return select('Select an answer',n,[['','Choose'],...q.options]);
  if(q.type==='Multiple selection')return q.options.map(x=>check(x,n,x)).join('');
  if(q.type==='Yes or no')return select('Select an answer',n,[['','Choose'],'Yes','No']);
  if(q.type==='Long text')return area('Your answer',n,'','maxlength="4000"');
  return field('Your answer',n,'',q.type==='Date'?'date':q.type==='Number'?'number':'text',q.type==='Number'?'step="any"':'maxlength="240"');
}
function publicView(){
  if(!doc)return heading('Client review')+empty('Link unavailable','Ask your project contact for an active link.');
  if(submitted)return heading('Response received','Your project contact can now review your response.')+(doc.allowCorrections?button('Make a correction','correct'):'');
  const type=doc.kind==='scope'?'Scope review':doc.kind==='acceptance'?'Delivery review':'Project clarification';
  const header=heading(doc.title,doc.business+' · '+type);
  if(doc.outdated)return header+empty('Scope version superseded','Ask your project contact for the current scope review link.');
  let body='';
  if(doc.kind==='clarification'){
    body=doc.questions.map(q=>'<fieldset class="card cardpad stack" data-q="'+q.id+'"><legend>'+e(q.text)+'</legend>'+sub(q.reason)+
      (q.comparisons||[]).map(i=>'<details><summary>'+e(i.title)+'</summary>'+table(i.headers,i.rows)+'</details>').join('')+
      select('Response type','mode-'+q.id,[['answer','Answer'],['other','Other'],['undecided','Not decided yet']])+
      '<div data-normal>'+answerControl(q)+'</div><div data-other hidden>'+field('Other answer','other-'+q.id,'','text','maxlength="4000"')+'</div></fieldset>').join('')+
      '<p id="progress" role="status">0 of '+doc.questions.length+' questions answered</p>';
  }else if(doc.kind==='scope'){
    body=card('<h2>Scope version '+e(doc.version)+'</h2><div class="source">'+e(doc.brief)+'</div>')+
      select('Your response','action',['Acknowledge','Request changes','Comment','Report incorrect information'])+
      sub('Acknowledgement records a response to this version. It does not verify identity or act as an electronic signature.');
  }else body=doc.acceptance.map(x=>card('<h2>'+e(x.title)+'</h2>'+sub(x.criteria)+select('Delivery feedback','value-'+x.id,[['','Choose status'],'Accepted','Changes requested','Not applicable']))).join('');
  return header+form('public',(doc.report?card('<h2>Delivery report</h2>'+quote(doc.report)):'')+body+field('Your name','name','','text','required maxlength="120" autocomplete="name"')+
    area('Comments','comment','','maxlength="4000"')+actions(send('Submit response')));
}
function render(){
  $('#layout').classList.toggle('solo',!account||Boolean(shareKey));
  $('#worknav').hidden=!account||Boolean(shareKey);
  $('#worknav').innerHTML=account?areas.map(name=>'<button class="button ghost small" data-action="section"'+idAttr(name)+(section===name?' aria-current="page"':'')+'>'+e(name)+'</button>').join(''):'';
  $('#top-actions').innerHTML=shareKey?'':(judge?badge('Judge demo')+button('Exit demo','logout','','ghost small'):account?'<a href="/judge" class="button primary small">Open judge demo</a>'+button('Sign out','logout','','ghost small'):'')+'<a class="button secondary small" href="/">Quick Analyse</a>';
  root.innerHTML=(error?'<p class="notice" id="workerror" role="alert">'+e(error)+'</p>':'')+(shareKey?publicView():!account?auth():p?projectView():
    ({Overview:dashboard,'Client inbox':inboxView,Projects:projectsView,Templates:settingsView,Integrations:integrationsView})[section]());
}
function draft(id) {
  modal('Draft client message',form('draft',fields(select('Purpose','kind',messageKinds,id?'Polite reminder':messageKinds[0])+select('Tone','tone',['Professional','Friendly','Formal','Concise','Detailed'])+
    select('Language','language',languages))+p.analysis.questions.filter(q=>!q.reviewed).map(q=>check(q.text,'ids',q.id,!id||String(q.id)===id)).join('')+
    sub('The opening and closing use the selected language. Questions retain their wording.')+
    area('Message draft','draft','','class="long"')+actions(send('Generate draft')+button('Copy draft','copy-draft')+button('Open email draft','open-email')+button('Close','close','', 'ghost'))));
}
function settingEditor(kind,id,duplicate=false){
  const t=find(kind==='template'?settings.templates:settings.catalogue,id);
  modal((t&&!duplicate?'Edit ':'New ')+(kind==='template'?'template':'service'),form('settings',
    field('Name','name',duplicate?t.name+' copy':t?.name||'','text','required')+
    (kind==='template'?area('One question per line','questions',t?.questions.join('\n')||'','required'):fields(field('Unit price','price',t?.price||'','text','required')+select('Currency','currency',currencies,t?.currency||'INR')))+
    actions(send('Save')+button('Cancel','close')),t&&!duplicate?t.id:'','data-kind="'+kind+'"'));
}
function responseFields(f){
  const values=new FormData(f),answers={};
  for(const q of doc.questions||doc.acceptance||[]){
    const mode=values.get('mode-'+q.id)||'answer', name='value-'+q.id;
    const value=mode==='undecided'?'Not decided yet':mode==='other'?values.get('other-'+q.id):q.type==='Multiple selection'?values.getAll(name):values.get(name);
    if(Array.isArray(value)?value.length:value?.trim())answers[q.id]={mode,value};
  }
  return answers;
}
document.addEventListener('input',ev=>{
  const f=ev.target.form,key=f?.dataset.form;
  if(key==='quotation')$('#totals',f).innerHTML=totalView(readQuote());
  if(key==='share'&&ev.target.name==='kind'){
    const report=$('#report-settings');
    if(report)report.hidden=ev.target.value!=='acceptance';
    $('#question-settings',f).hidden=ev.target.value!=='clarification';
    $('#accept-settings',f).hidden=ev.target.value!=='acceptance';
  }
  if(key==='public'&&doc.kind==='clarification'){
    for(const box of f.querySelectorAll('[data-q]')){
      const mode=f.elements['mode-'+box.dataset.q].value;
      $('[data-normal]',box).hidden=mode!=='answer';$('[data-other]',box).hidden=mode!=='other';
    }
    $('#progress').textContent=Object.keys(responseFields(f)).length+' of '+doc.questions.length+' questions answered';
  }
});
document.addEventListener('submit',ev=>{
  const f=ev.target, key=f.dataset.form;if(!key)return;
  ev.preventDefault();
  const fd=new FormData(f),d=Object.fromEntries(fd),id=f.dataset.id,trigger=ev.submitter;
  if(key==='draft'){
    f.elements.draft.value=composeDraft({...d,client:p.client,title:p.title,questions:p.analysis.questions.filter(q=>fd.getAll('ids').includes(String(q.id)))});
    notify('Draft generated');return;
  }
  if(key==='tracker-filter'){search=d.search;trackerFilter=d.filter;render();return;}
  if(key==='verify-model'){
    let model;
    try{model=JSON.parse(d.model);}catch{$('#model-results').textContent='Enter a valid JSON model.';return;}
    trigger.disabled=true;
    api('verify-rules',model).then(r=>{
      const rows=r.cases||r;
      $('#model-results').innerHTML=sub(r.partial?'Partial verification · '+rows.length+' of '+r.expected+' scenarios':rows.length+' scenarios checked')+
        table(['Input','Output','Finding','Applied rule numbers'],rows.map(x=>[JSON.stringify(x.sample),x.outcomes.join(' / ')||'Undefined',x.status,x.applied.map(i=>i+1).join(', ')]));
    }).catch(err=>{const node=$('#model-results');if(node)node.textContent=err.message;}).finally(()=>{trigger.disabled=false;});
    return;
  }
  run(async()=>{
    switch(key){
      case 'auth':{account=(await work(mode,d)).account;await refresh();break;}
      case 'new-project':{
        const r=await work('projects',{...d,request:draftProject?.body||''});
        if(draftProject)await work('inbox/'+draftProject.id,{project:r.project.id});
        draftProject=null;await refresh();await openProject(r.project.id,'Original messages');break;
      }
      case 'import':{
        const file=f.elements.file.files[0];
        if(file&&d.kind!=='manual'&&!file.name.toLowerCase().endsWith(d.kind==='eml'?'.eml':'.txt'))throw Error('Select a file matching the intake method.');
        if(file?.size>450000)throw Error('Choose a file up to 450 KB.');
        const text=d.text.trim()?d.text:file?await readIntakeFile(file):'';
        const r=await work('inbox',{kind:d.kind,text});inbox=await work('inbox');
        notify(r.inserted+' imported · '+r.duplicates+' duplicates skipped');break;
      }
      case 'inbox-filter':inboxFilter={query:d.query,status:d.status,assignment:d.assignment};break;
      case 'assign':await work('inbox/'+id,{project:d.project,status:d.status});inbox=await work('inbox');break;
      case 'settings':await work('settings',{...d,id,kind:f.dataset.kind});settings=await work('settings');dialog.close();break;
      case 'reply-send':{
        if(!d.approved)throw Error('Confirm permission and review the message before sending.');
        const m=find(inbox,id);
        await work('reply',{id,approved:true,text:d.text,recipient:m.recipient});
        dialog.close();inbox=await work('inbox');break;
      }
      case 'gmail-search':gmailQuery=d.query;gmailResults=await work('gmail/search',d);break;
      case 'gmail-monitor-start':
        if(!d.label)throw Error('Choose a Gmail label.');
        integrations.gmailMonitor=await work('gmail/monitor-start',{label:d.label});
        gmailLabels=null;
        break;
      case 'gmail-import':{
        const result=await work('gmail/import',{ids:fd.getAll('ids')});
        inbox=await work('inbox');gmailResults=null;section='Client inbox';
        notify(result.inserted+' imported · '+result.duplicates+' duplicates · '+result.skipped+' unreadable');break;
      }
      case 'proof':await change('proof',{version:p.baselines.at(-1).version,method:d.method,build:d.build,target:'local-checkout',authorized:d.authorized==='1'});break;
      case 'batch':await change('batch',{ids:fd.getAll('ids')});tab=p.baselines.length?'Scope changes':'Requirements';break;
      case 'analyse':await change('analysis',{...d,external:d.external==='1'});incoming='';tab='Requirements';break;
      case 'tracker':await change('tracker',{...d,id,approve:trigger?.name==='approve'});break;
      case 'brief':await change('brief',{text:d.text});break;
      case 'change-intake':await change('change-intake',d);incoming='';break;
      case 'change-review':await change('change-review',{...d,id});break;
      case 'quotation':await change('quotation',{quote:readQuote(),issued:trigger?.name==='issued'});break;
      case 'acceptance':await change('acceptance-update',{...d,id,approve:trigger?.name==='approve'});break;
      case 'complete':await change('complete',{feedback:d.feedback});break;
      case 'reply':await change('reply-review',{replyId:id,shareId:f.dataset.share,action:d.action});break;
      case 'share':{
        const ids=d.kind==='acceptance'?fd.getAll('criteria'):fd.getAll('ids').map(Number);
        const types=Object.fromEntries(ids.map(i=>[i,{type:d['type-'+i],options:(d['options-'+i]||'').split(',')}]));
        const r=await change('share',{kind:d.kind,report:d.kind==='acceptance'?d.report:'',hours:Number(d.hours),ids,types,partial:d.partial==='1',allowCorrections:d.allowCorrections==='1'});
        modal('Review link created',stack(sub('Copy this link to share it. You can revoke access in Client links.')+
          field('Review link','review-link',location.origin+r.share.path,'url','readonly')+
          actions(button('Copy link','copy-link','','primary')+'<a class="button secondary" href="'+e(r.share.path)+'" target="_blank" rel="noreferrer">Open preview</a>'+button('Done','close'))));break;
      }
      case 'public':await api('share/'+shareKey,{name:d.name,comment:d.comment,action:d.action,answers:responseFields(f)});submitted=true;break;
    }
  },trigger,key==='analyse'?'Analysis ready':['import','gmail-import','gmail-search'].includes(key)?'':key==='public'?'Response submitted':'Saved');
});
document.addEventListener('click',ev=>{
  const link=ev.target.closest('a[href]');
  if(offline&&link&&['/','/judge'].includes(link.getAttribute('href'))){
    ev.preventDefault();location.hash=link.getAttribute('href')==='/'?'quick':'judge';return;
  }
  const b=ev.target.closest('[data-action]');if(!b||busy)return;
  if(b.dataset.action==='reset-inbox-filter'){conversation='';inboxFilter={query:'',status:'',assignment:''};render();return;}
  const {action,id}=b.dataset;
  if(action==='trace'){
    const [runId,testId]=id.split('/');
    const run=find(proof.runs,runId),test=find(run.results,testId);
    modal('Scope v'+run.version+' · '+test.id,stack(sub('Subtotal ₹'+test.input+' · Expected ₹'+test.expected+' · Observed ₹'+test.actual.delivery)+
      run.rules.filter(rule=>test.requirementIds.includes(rule.id)).map(rule=>{
        const requirement=find(run.coverage,rule.id);
        return '<h3>'+e(rule.question||rule.id)+'</h3>'+quote(requirement?.quote||rule.quote)+sub(rule.quote);
      }).join('')+button('Close','close')));
    return;
  }
  if(action==='verify-demo'||action==='guided-project'){
    run(()=>openProject(id,action==='verify-demo'?'ProofEngine':'Decision impact'),b);return;
  }
  if(action==='start-demo'){
    run(async()=>{const demo=await work('demo',{});await refresh();await openProject(demo.id,'Decision impact');},b);return;
  }
  if(action==='demo-reply'){run(async()=>{await change('demo-reply');tab='Clarifications';},b);return;}
  if(action==='demo-change'){incoming=proof.change;tab='Scope changes';render();return;}
  if(action==='download-proof'||action==='report-link'){
    const report=$('[name="report"]',root).value;
    if(action==='report-link'){
      tab='Client links';render();
      const select=$('[name="kind"]',root);
      select.value='acceptance';select.dispatchEvent(new Event('input',{bubbles:true}));
      $('[name="report"]',root).value=report;
    }else{
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([report],{type:'text/plain;charset=utf-8'}));
      link.download='delivery-report.txt';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    }
    return;
  }
  if(action==='close'){dialog.close();return;}
  if(action==='auth-mode'){mode=mode==='login'?'register':'login';error='';render();return;}
  if(action==='tab'){if(tab==='Quotation')readQuote();tab=id;error='';render();root.focus({preventScroll:true});return;}
  if(action==='section'){run(async()=>{await refresh();p=null;section=id;opened='';});return;}
  if(action==='open-project'){run(()=>openProject(id));return;}
  if(action==='refresh-project'){run(async()=>{const latest=await work('projects/'+p.id);p=latest.project;shares=latest.shares;proof=latest.proof;},b,'Project refreshed');return;}
  if(action==='cancel-project'){draftProject=null;render();return;}
  if(action==='correct'){submitted=false;render();return;}
  if(action==='logout'){run(async()=>{
    await work('logout',{});
    mode='login';
    if(judge){if(offline)location.hash='business';else location.replace('/business');return;}
    account=null;p=null;conversation='';projects=[];inbox=[];shares=[];draftProject=null;incoming='';quoteDraft=null;opened='';search='';
    gmailResults=null;gmailQuery='';gmailLabels=null;inboxFilter={query:'',status:'',assignment:''};
  });return;}
  if(action==='gmail-connect'||action==='gmail-grant'){run(async()=>{const result=await work('gmail/start',{send:action==='gmail-grant'});location.href=result.uri;},b);return;}
  if(action==='more-inbox'){run(async()=>{const older=await work('inbox?offset='+inbox.length);if(!older.length)notify('All messages loaded');inbox.push(...older);},b);return;}
  if(action==='conversation'){conversation=find(inbox,id).conversation;inboxFilter={query:'',assignment:'',status:''};render();return;}
  if(action==='compose-reply'){
    const m=find(inbox,id),project=m.project;
    run(async()=>{
      const target=project?(await work('projects/'+project)).project:null;
      const questions=target?.analysis?.questions.filter(isPending)||[];
      const text=questions.length?composeDraft({client:target.client,title:target.title,questions}):'';
      modal('Reply via '+m.source,form('reply-send',sub('To '+m.recipient)+area('Message','text',text,'class="long" maxlength="4000" required')+
        check('I have permission to contact this recipient and approve sending this message now.','approved')+
        actions(button('Cancel','close')+send('Send approved reply')),m.id));
    },b);return;
  }
  if(action==='diagnostics'){
    run(async()=>{
      const health=await work('diagnostics');
      modal('Workspace diagnostics',stack(sub('Database · '+(health.database?'Available':'Unavailable'))+
        (health.queue.length?table(['Verification status','Runs'],health.queue.map(x=>[x.state,x.count])):sub('No verification jobs yet.'))+
        button('Close','close')));
    },b);return;
  }
  if(action==='gmail-labels'){run(async()=>{gmailLabels=await work('gmail/labels',{});},b);return;}
  if(action==='gmail-monitor-stop'||action==='gmail-monitor-check'){
    run(async()=>{integrations.gmailMonitor=await work('gmail/'+action.slice(6),{});},b,
      action==='gmail-monitor-stop'?'Monitoring stopped':'');
    return;
  }
  if(action==='open-message'){
    run(async()=>{opened=opened===id?'':id;if(opened&&find(inbox,id).unread){await work('inbox/'+id,{unread:false});inbox=await work('inbox');}});return;
  }
  if(action==='from-message'){draftProject=find(inbox,id);section='Projects';render();return;}
  if(action==='use-message'){
    run(async()=>{const m=find(inbox,id);await openProject(m.project);tab=p.baselines.length?'Scope changes':'Original messages';incoming=m.body;});return;
  }
  if(['edit-template','duplicate-template','edit-catalogue'].includes(action)){settingEditor(action==='edit-catalogue'?'catalogue':'template',id,action==='duplicate-template');return;}
  const confirmations={
    'delete-message':['Delete message','This removes the inbox message. Existing project evidence is preserved.'],
    'delete-project':['Delete project','This deletes the project, revision history, and client links.'],
    'delete-template':['Delete template','This removes the chosen company template.'],
    'delete-catalogue':['Delete service','This removes the chosen catalogue entry. Saved quotations retain their prices.'],
    'save-baseline':['Save reviewed scope','This creates a versioned scope snapshot from confirmed records and reviewed answers.'],
    'publish':['Publish scope revision','This applies approved proposals in a new reviewed version.'],
    'revoke':['Revoke link','Anyone using this link will lose access.'],
    'gmail-disconnect':['Disconnect Gmail','Revoke the Google grant. Imported project messages are preserved.']
  };
  if(confirmations[action]){confirm(...confirmations[action],action+'-confirmed',id);return;}
  if(action==='discuss'){
    const proposal=find(p.changes,id);
    const text=composeDraft({client:p.client,title:p.title,kind:'Scope change discussion',questions:[{text:'Please confirm this proposed change — '+proposal.proposed}]});
    modal('Discuss scope change',stack(area('Message draft','draft',text,'class="long"')+actions(button('Copy draft','copy-draft')+button('Open email draft','open-email')+button('Close','close'))));return;
  }
  if(action==='draft-open'){draft(id);return;}
  if(action==='copy-link'){copy($('[name="review-link"]',dialog).value);return;}
  if(action==='copy-draft'||action==='open-email'){
    const value=$('[name="draft"]',dialog).value;
    if(action==='copy-draft')copy(value);
    else if(value.trim())location.href='mailto:?subject='+encodeURIComponent(p.title)+'&body='+encodeURIComponent(value);
    else notify('Generate or enter a draft first.');
    return;
  }
  if(action==='highlight'){
    const r=find(p.analysis.requirements,id),source=p.analysis.source,target=$('#original-source');
    target.innerHTML=e(source.slice(0,r.start))+'<mark tabindex="-1">'+e(r.quote)+'</mark>'+e(source.slice(r.start+r.quote.length));
    $('mark',target).focus({preventScroll:true});$('mark',target).scrollIntoView({block:'nearest'});return;
  }
  if(action==='copy-req'){copy(p.analysis.requirements.map(r=>r.status+' · '+r.title+'\n'+r.quote).join('\n\n'));return;}
  if(action==='copy-brief'){copy($('[name="text"]',root).value);return;}
  if(action==='copy-version'){copy(p.baselines.find(x=>String(x.version)===id).brief);return;}
  if(action==='copy-quote-version'){const x=find(p.quotes,id);copy(quoteText(x.quote,x.totals));return;}
  if(action==='quote-catalogue'){
    const q=readQuote(),items=settings.catalogue.filter(i=>i.currency===q.currency);
    modal('Add catalogue service',items.length?actions(items.map(i=>button(i.name+' · '+i.currency+' '+i.price,'catalogue-add',i.id)).join('')):sub('No catalogue services are priced in '+q.currency+'.'));return;
  }
  if(action==='catalogue-add'){const i=find(settings.catalogue,id);readQuote().items.push({name:i.name,quantity:'1',price:i.price});dialog.close();render();return;}
  if(action==='quote-add'){readQuote().items.push({name:'',quantity:'1',price:'0'});render();return;}
  if(action==='quote-remove'){readQuote().items.splice(Number(id),1);render();return;}
  if(action==='quote-copy'||action==='quote-print'){
    try{
      const q=readQuote(),text=quoteText(q,calculateQuote(q));
      if(action==='quote-copy')copy(text);
      else{const print=$('#print-area');print.textContent=text;print.hidden=false;document.defaultView.print();print.hidden=true;}
    }catch(err){notify(err.message);}
    return;
  }
  if(action==='accept-copy'){copy(p.acceptance.map(c=>c.title+' · '+c.status+'\n'+c.criteria+(c.comment?'\n'+c.comment:'')).join('\n\n'));return;}
  const handlers={
    'delete-message-confirmed':async()=>{await work('inbox/'+id,{remove:true});opened='';inbox=await work('inbox');},
    'delete-project-confirmed':async()=>{await change('delete');p=null;await refresh();},
    'delete-template-confirmed':async()=>{await work('settings',{kind:'template',id,remove:true});settings=await work('settings');},
    'delete-catalogue-confirmed':async()=>{await work('settings',{kind:'catalogue',id,remove:true});settings=await work('settings');},
    'save-baseline-confirmed':async()=>{await change('baseline');if(p.demo)tab='ProofEngine';},
    'publish-confirmed':async()=>{await change('publish-changes');if(p.demo)tab='ProofEngine';},
    'revoke-confirmed':()=>change('share-revoke',{id}),'accept-create':()=>change('acceptance-create'),
    'gmail-disconnect-confirmed':async()=>{
      const result=await work('gmail/disconnect',{});
      gmailResults=null;gmailQuery='';gmailLabels=null;integrations=await work('integrations');
      notify(result.revoked?'Gmail disconnected':'Gmail disconnected. Remove BriefReady access in your Google account to finish revoking the grant.');
    }
  };
  if(handlers[action])run(async()=>{await handlers[action]();if(dialog.open)dialog.close();},b,action==='gmail-disconnect-confirmed'?'':'Saved');
});
if(shareKey){
  document.title='BriefReady — Client review';
  api('share/'+shareKey).then(r=>{doc=r;render();}).catch(()=>render());
}else (judge?work('judge',{}):work('session')).then(async r=>{
  account=r.account;
  if(account){
    await refresh();
    const status=new URLSearchParams(location.search).get('gmail');
    if(status){section='Integrations';notify(status==='connected'?'Gmail connected':'Gmail authorization cancelled');}
  }
  render();
}).catch(err=>{error=err.message;render();});
}
