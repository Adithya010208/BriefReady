import { analyse, makeBrief, deliveryRules, compareDeliveryModels } from './engine.mjs';

export const trackerStatuses = ['Not sent','Sent','Awaiting response','Partially answered','Answer received','Awaiting review','Resolved','Deferred'];
export const acceptanceStatuses = ['Pending','In progress','Ready for review','Accepted','Changes requested','Not applicable'];
export const reviewActions = ['Approve','Reject','Clarify','Defer','Unrelated'];
export const templateNames = ['Business website','Portfolio website','E-commerce website','Mobile application','SaaS application','Management system','Custom software','Custom service'];
export const questionTypes = ['Short text','Long text','Choice','Multiple selection','Yes or no','Date','Number'];
const templateQuestions = [
  ['Which pages and contact channels are required?','Who will supply and maintain the site content?'],
  ['Which projects should appear in the portfolio?','How should prospective clients get in touch?'],
  ['Which payment, delivery, and return policies apply?','Who will maintain the product catalogue?'],
  ['Which devices and operating systems must be supported?','Which actions should work offline?'],
  ['Which user roles and permissions are needed?','Which workflows should the first release support?'],
  ['Which roles are responsible for each workflow?','Which records and reports are required?'],
  ['Which existing systems need to exchange data?','What outcome will mark the first release as complete?'],
  ['What is the expected output and delivery format?','How will the delivered work be accepted?']
];
export const builtIns = templateNames.map((name,i)=>({id:'built-in-'+i,name,questions:templateQuestions[i]}));
export const today = () => new Date().toISOString().slice(0,10);
export const inboxStatuses=['New enquiry','Draft generated','Clarification received','Potential scope change','Acceptance response','Awaiting project assignment','Reviewed','Ignored','General conversation','Unrelated message'];
export const classifyMessage = text => {
  if (/\b(?:accept the delivery|approve the delivery|approved for launch|accept the finished|delivery approved)\b/i.test(text)) return 'Acceptance response';
  if (/\b(?:also add|actually|instead|change|remove|replace|now include|add .* as well|additional)\b/i.test(text)) return 'Potential scope change';
  if (/\b(?:build|develop|create|design|looking for|need a)\b/i.test(text)) return 'New enquiry';
  if (/\b(?:answer|confirm|clarif|for the project|should be)/i.test(text)) return 'Clarification received';
  if (/^(?:thanks|hello|hi|good morning|ok|okay|thank you)[!.\s]*$/i.test(text.trim())) return 'General conversation';
  return 'Awaiting project assignment';
};

export function parseWhatsApp(source) {
  const messages=[];
  const lines=source.replace(/^\uFEFF/,'').split(/\r?\n/);
  if(lines.at(-1)==='')lines.pop();
  for (const line of lines) {
    const m=/^\[?(\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?)\]?(?:\s*[-–])?\s+([^:\r\n]{1,140}):\s?(.*)$/i.exec(line.replace(/^[\u200e\u200f]+/,''));
    if (m) messages.push({sender:m[3].trim(),time:m[1]+' '+m[2],body:m[4],subject:'WhatsApp conversation',source:'WhatsApp export'});
    else if (messages.length) messages.at(-1).body+='\n'+line;
  }
  if (!messages.length) throw Error('The file does not contain a recognised WhatsApp conversation export.');
  return messages.filter(m=>m.body.trim());
}

const cents = (value, scale) => {
  if (typeof value!=='string' || !/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) throw Error('Enter non-negative amounts with up to two decimal places.');
  const [whole,fraction='']=value.split('.');
  if (scale===0 && /[1-9]/.test(fraction)) throw Error('This currency uses whole units.');
  return BigInt(whole)*BigInt(10**scale)+BigInt(fraction.padEnd(2,'0'))*(scale===0?0n:1n);
};
const percent = value => {
  const result=cents(value,2);
  if (result>10000n) throw Error('Percentages must be between 0 and 100.');
  return result;
};
export function calculateQuote(q) {
  if (!['INR','USD','EUR','GBP','AUD','CAD','SGD','JPY'].includes(q.currency)) throw Error('Choose a supported currency.');
  if (!Array.isArray(q.items) || q.items.length>80) throw Error('Use up to 80 line items.');
  const scale = q.currency==='JPY'?0:2;
  const lineTotals=q.items.map(item=>{
    if (!/^\d{1,5}$/.test(item.quantity) || typeof item.price!=='string') throw Error('Enter a whole-number quantity and a unit price.');
    return BigInt(item.quantity)*cents(item.price,scale);
  });
  const subtotal=lineTotals.reduce((sum,x)=>sum+x,0n);
  const round=(value,rate)=>(value*rate+5000n)/10000n;
  const discount=round(subtotal,percent(q.discount));
  const charges=cents(q.charges,scale);
  const tax=round(subtotal-discount+charges,percent(q.tax));
  const printable=value=>scale?String(value/100n)+'.'+String(value%100n).padStart(2,'0'):String(value);
  return {lineTotals:lineTotals.map(printable),subtotal:printable(subtotal),discount:printable(discount),tax:printable(tax),charges:printable(charges),total:printable(subtotal-discount+charges+tax)};
}
export const emptyQuote = (project, business) => ({
  business, client:project.client, title:project.title, number:'', date:today(), valid:'', currency:'INR',
  discount:'0',tax:'0',charges:'0',terms:'',milestones:'',notes:'',
  items:(project.baselines.at(-1)?.deliverables||[]).map(name=>({name,quantity:'1',price:'0'}))
});
export function quoteText(q, totals) {
  return ['Quotation '+q.number,q.business+' → '+q.client,q.title,'Date '+q.date+(q.valid?' · Valid through '+q.valid:''),'',
    ...q.items.map((item,i)=>item.name+' · '+item.quantity+' × '+q.currency+' '+item.price+' = '+q.currency+' '+totals.lineTotals[i]),'',
    ...[['Subtotal','subtotal'],['Discount','discount'],['Additional charges','charges'],['Configured tax','tax'],['Grand total','total']].map(([label,key])=>label+'  '+q.currency+' '+totals[key]),
    '',q.milestones&&'Payment milestones\n'+q.milestones,q.terms&&'Terms\n'+q.terms,q.notes&&'Notes\n'+q.notes].filter(x=>x!==false).join('\n');
}
export function suggestChanges(baseline, text) {
  const before=baseline?.requirements||[];
  let report;
  try{
    report=analyse(text);
  }catch{
    const rules=deliveryRules([text]);
    report={requirements:rules.map(r=>({status:'confirmed',category:'Business rules',quote:r.quote,title:r.quote,output:false})),impacts:[]};
  }
  const generic=/\b(?:build|create|develop|add|actually|include|remove|change|instead|update|keep|replace|exclude|accept|prefer|need|must|should|will|use)\b/i;
  const hasDirection=generic.test(text)||deliveryRules([text]).length>0;
  const keywords=r=>[...new Set(r.toLowerCase().match(/[a-z][a-z\d]{3,}/g)||[])].filter(w=>!['with','website','build','actually','include','also','needs','online','should','must','will','there','please','requirements'].includes(w)).map(w=>w.replace(/s$/,''));
  const compound=/^\s*(?:please\s+)?(add|include)\s+([^.!?\r\n]+)\s+and\s+((?:an?\s+)?(?:customer|admin|staff|user)\s+[^.!?\r\n]+)[.!]?\s*$/i.exec(text);
  const explicitAdditions=compound&&!/\b(?:if|unless|without|maybe|or)\b/i.test(text)
    ? [compound[1]+' '+compound[2].trim(),compound[3].trim()]
      .filter(quote=>text.includes(quote))
      .map(quote=>({quote,title:quote,category:'Functional',status:'confirmed',output:true}))
    : [];
  const records=(explicitAdditions.length===2?explicitAdditions:report.requirements.filter(r=>r.quote&&r.category!=='Deliverable')).slice(0,20);
  if (!records.length || !hasDirection) return [{kind:classifyMessage(text)==='General conversation'?'Unrelated message':'Uncertain change',previous:null,quote:text,proposed:text,affected:[],impacts:[]}];
  return records.map(r=>{
    const keys=keywords(r.quote);
    const rule=deliveryRules([r.quote])[0];
    const direction=c=>c?.when[0].op.slice(0,2);
    const sameSide=rule?before.find(x=>direction(deliveryRules([x.reviewedText||x.quote])[0])===direction(rule)):null;
    const previous=before.find(o=>o.quote===r.quote)||sameSide||before.map(o=>({o,n:keywords(o.quote).filter(k=>keys.includes(k)).length})).filter(x=>x.n).sort((a,b)=>b.n-a.n)[0]?.o||null;
    let kind='New requirement';
    if (/\b(?:later|future|next version|maybe|might)\b/i.test(r.quote)) kind='Future enhancement';
    else if (previous?.quote===r.quote) kind='Clarification';
    else if (/\b(?:remove|drop|cancel|no longer)\b/i.test(r.quote)) kind='Requirement removal';
    else if (previous&&(previous.category==='Exclusions')!==(r.category==='Exclusions')) kind='Contradiction';
    else if (previous) kind='Existing requirement modification';
    else if (r.status!=='confirmed') kind='Uncertain change';
    const next=before.filter(x=>x!==previous).map(x=>x.reviewedText||x.quote);
    if(kind!=='Requirement removal')next.push(r.quote);
    return {kind,previous,quote:r.quote,proposed:r.quote,record:r,affected:baseline?.deliverables.filter(d=>keywords(d).some(k=>keys.includes(k)))||[],
      impacts:report.impacts,verification:compareDeliveryModels(before.map(x=>x.reviewedText||x.quote),next)};
  });
}

const openings={
  English:['Hello','Thank you for sharing your project. Could you help us confirm the points below?','Please share any details you have when convenient. Thank you.'],
  Tamil:['வணக்கம்','உங்கள் திட்டத்தைப் பகிர்ந்ததற்கு நன்றி. கீழே உள்ள கேள்விகளுக்கு உங்கள் பதிலைத் தெரிவிக்க முடியுமா?','உங்களுக்கு வசதியான நேரத்தில் விவரங்களைப் பகிரவும். நன்றி.'],
  Tanglish:['Vanakkam','Ungal project-a share pannadhukku nandri. Keela irukkura points-a confirm panna mudiyuma?','Ungalukku convenient-a irukkumbodhu details share pannunga. Nandri.']
};
export const messageKinds=['Initial clarification','Follow-up','Requirement confirmation','Scope change discussion','Project information request','Polite reminder','Project acceptance request'];
const purpose={
  English:['Could you clarify the following points?','I’m following up on the questions below.','Could you confirm whether the details below are correct?','Could we discuss the proposed changes below before updating the scope?','Could you share the information below?','A brief reminder that we’re waiting for your input on the points below.','Could you review the delivered work against the points below?'],
  Tamil:['கீழே உள்ள கேள்விகளுக்கு விளக்கம் தர முடியுமா?','கீழே உள்ள கேள்விகள் குறித்து மீண்டும் தொடர்பு கொள்கிறோம்.','கீழே உள்ள விவரங்கள் சரியா என்பதை உறுதிப்படுத்த முடியுமா?','திட்ட வரம்பைப் புதுப்பிக்கும் முன் கீழே உள்ள மாற்றங்களைப் பேசலாமா?','கீழே கேட்கப்பட்ட விவரங்களைப் பகிர முடியுமா?','கீழே உள்ள கேள்விகளுக்கு உங்கள் பதில் தேவை என்பதை நினைவூட்டுகிறோம்.','கீழே உள்ள குறிப்புகளின் அடிப்படையில் வழங்கிய பணியை மதிப்பாய்வு செய்ய முடியுமா?'],
  Tanglish:['Keela irukkura points-a clarify panna mudiyuma?','Keela irukkura questions pathi follow-up panrom.','Keela irukkura details correct-a nu confirm pannunga.','Scope-a update panradhukku munnaadi keela irukkura maatrangal pathi pesalama?','Keela ketta details-a share panna mudiyuma?','Keela irukkura points-ku unga reply venum nu oru reminder.','Keela irukkura points base-la delivered work-a review panna mudiyuma?']
};
export function composeDraft({client='',title='',language='English',tone='Professional',kind=messageKinds[0],questions=[]}) {
  const [hello,intro,closing]=openings[language]||openings.English;
  const english=language==='English';
  const greeting=tone==='Formal'&&english?'Dear':tone==='Friendly'&&english?'Hi':hello;
  const opening=purpose[language]?.[messageKinds.indexOf(kind)]||intro;
  const context=title?(language==='Tamil'?'திட்டம் · ':language==='Tanglish'?'Project · ':'Project · ')+title:'';
  const list=questions.filter(q=>q.text?.trim()).map((q,i)=>(i+1)+'. '+q.text.trim()+(tone==='Detailed'&&q.reason?'\n   '+q.reason:''));
  return [greeting+(client?' '+client:'')+',',tone==='Concise'?'':[context,opening].filter(Boolean).join('\n'),list.join('\n'),tone==='Concise'?'':closing].filter(Boolean).join('\n\n');
}
export function briefSnapshot(project) {
  if (!project.analysis) throw Error('Analyse the request before saving a baseline.');
  const a=project.analysis;
  return {brief:makeBrief({...a,title:project.title}),requirements:a.requirements.filter(r=>r.status==='confirmed'),deliverables:a.deliverables.map(d=>d.original),
    decisions:a.questions.filter(q=>q.reviewed).map(q=>({question:q.text,answer:q.reviewed})),source:a.source};
}
