import {analyse} from './dist/engine.mjs';
import {multilingualRecords,detectLanguage} from './dist/language.mjs';
import {acceptanceStatuses,trackerStatuses,reviewActions,builtIns,calculateQuote,briefSnapshot,suggestChanges,classifyMessage,questionTypes,inboxStatuses} from './dist/lifecycle.mjs';
import {demoRequest,demoDecision} from './checks.mjs';
const randomUUID=()=>globalThis.crypto.randomUUID();
const now=()=>new Date().toISOString();
const encode=JSON.stringify;
const bodyHas=(o,k)=>Object.hasOwn(o,k);
const bounded=(v,max=4000)=>typeof v==='string'?v.slice(0,max).trim():'';
const date=v=>/^\d{4}-\d\d-\d\d$/.test(v||'')&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:'';
const fail=(status,message)=>Object.assign(new Error(message),{status});
const bad=message=>{throw fail(400,message);};
const conflict=message=>{throw fail(409,message);};
const missing=()=>{throw fail(404,'This record is unavailable.');};
const item=(items,id)=>items.find(x=>x.id===id)||missing();
const addAudit=(p,event,note='')=>{p.audit.unshift({id:randomUUID(),event,note,at:now()});p.audit=p.audit.slice(0,100);};
const priorities=['High','Medium','Low'];
const validateInput=(text,max=20000)=>{const value=bounded(text,max+1);if(!value||value.length>max)bad('Enter between 1 and '+max.toLocaleString()+' characters.');return value;};
const originalSource=text=>{
  if(typeof text!=='string'||!text.trim()||text.length>20000)bad('Enter between 1 and 20,000 characters.');
  return text;
};
function addQuestionTracker(q){
  return {...q,owner:'',followUp:'',status:q.reviewed?'Resolved':'Not sent',created:now(),updated:now()};
}
export function analyseLocally(source,language){
  const records=multilingualRecords(source,language);
  const result=analyse(source,records||undefined);
  if(records)result.mode='Local multilingual analysis';
  result.language=detectLanguage(source);
  return result;
}
function patchTemplate(p,a,id) {
  const t=[...builtIns,...a.templates].find(t=>t.id===id);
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

export function applyEdit(p,a,op,b){
    switch(op){
      case 'demo-reply':{
        if(!p.demo||p.baselines.length)bad('This action requires a new demo.');
        const q=p.analysis.questions.find(q=>q.text.includes('delivery cost'));
        if(!q||q.answer)conflict('This decision already has a response.');
        q.answer=demoDecision;q.status='Awaiting review';
        addAudit(p,'Synthetic client answer received',demoDecision);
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
      default:missing();
    }
    return p;
}
export function sampleProject(reviewed=false){
    const a={templates:[]};
    const id=randomUUID();
    const project={id,demo:true,title:reviewed?'Checkout · Ready to verify':'Delivery rules · Synthetic demo',client:'Demo shop',updated:now(),created:now(),revision:0,request:demoRequest,analysis:null,brief:'',template:'',baselines:[],changes:[],quotes:[],acceptance:[],audit:[]};
    applyEdit(project,a,'analysis',{source:demoRequest,result:analyseLocally(demoRequest,'English')});
    if(reviewed){
      applyEdit(project,a,'demo-reply',{});
      const decision=project.analysis.questions.find(q=>q.answer);
      applyEdit(project,a,'tracker',{...decision,approve:true});
      applyEdit(project,a,'baseline',{});
      applyEdit(project,a,'acceptance-create',{});
      addAudit(project,'Sample reviewed scope loaded');
    }
    return project;
}
