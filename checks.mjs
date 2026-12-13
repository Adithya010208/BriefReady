const randomUUID=()=>globalThis.crypto.randomUUID();
import {deliveryRules,verifyRules} from './dist/engine.mjs';

export const demoRequest='Build a shop website. Orders above ₹1,000 receive free delivery. Orders below ₹1,000 have a ₹50 delivery charge.';
export const demoDecision='Orders of ₹1,000 receive free delivery.';
export const demoChange='Orders below ₹1,000 have a ₹75 delivery charge.';
export const builds=['checkout-1','checkout-2','checkout-3'];
const invalid=message=>{throw Object.assign(Error(message),{status:422});};

export function propose(base){
  const rules=[];
  const coverage=base.requirements.map((requirement,index)=>{
    const id='R'+(index+1);
    const text=requirement.reviewedText||requirement.quote;
    const rule=deliveryRules([text])[0];
    if(rule)rules.push({...rule,id});
    return {id,quote:requirement.quote,text};
  });
  for(const decision of base.decisions||[]){
    const rule=deliveryRules([decision.answer])[0];
    if(rule&&/delivery|shipping/i.test(decision.question))rules.push({...rule,id:'Decision',question:decision.question});
  }
  const manual=reason=>({coverage,rules,reason,cases:[]});
  if(!rules.length||rules.length>8||rules.some(rule=>rule.currency!=='₹'||!Number.isSafeInteger(rule.when[0].value)||rule.when[0].value<1||rule.when[0].value>999999))
    return manual('Manual review required. The checkout fixture supports whole-rupee delivery thresholds.');
  const inputs=[...new Set(rules.flatMap(rule=>[-1,0,1].map(delta=>rule.when[0].value+delta)))].sort((a,b)=>a-b);
  const rows=verifyRules(rules,inputs.map(subtotal=>({subtotal})));
  if(rows.some(row=>new Set(row.outcomes).size!==1))
    return manual('Resolve missing or conflicting charges in Clarifications, then save a reviewed scope. For example, “Orders of ₹1,000 receive free delivery.”');
  const cases=rows.map((row,i)=>({
    id:'V'+base.version+'-T'+(i+1),requirementIds:row.applied.map(index=>rules[index].id),
    input:row.sample.subtotal,expected:row.outcomes[0],status:200,field:'delivery'
  }));
  return {coverage,rules,cases};
}

export function approve(project,body){
  const base=project.baselines.at(-1);
  if(!base||body.version!==base.version||body.authorized!==true)invalid('Review this scope and confirm permission to run the test.');
  if(body.target!=='local-checkout'||!builds.includes(body.build)||!['API','Browser'].includes(body.method)||Object.keys(body).some(k=>!['op','revision','version','authorized','target','method','build'].includes(k)))
    invalid('Choose a supported checkout build and method.');
  const spec=propose(base);
  if(!spec.cases.length)invalid(spec.reason);
  const criteria=spec.cases.map(c=>'₹'+c.input+' → ₹'+c.expected).join(', ');
  let criterion=project.acceptance.find(c=>c.proof&&c.baseline===base.version);
  if(!criterion){
    criterion={id:randomUUID(),proof:true,title:'Delivery charges',baseline:base.version,status:'Pending',clientStatus:'Awaiting review',comment:'',evidence:spec.rules.map(r=>r.quote).join('\n')};
    project.acceptance.push(criterion);
  }
  Object.assign(criterion,{approved:true,stale:false,criteria});
  return {...spec,criteria,criterion:criterion.id,id:randomUUID(),version:base.version,method:body.method,build:body.build,
    schema:1,title:'Delivery fee at the reviewed threshold',category:'Checkout',permission:'Read-only synthetic checkout',
    precondition:'Nonnegative whole-rupee subtotal',mapping:body.method==='API'?'GET /api?subtotal → delivery':'Subtotal → Calculate → output',
    target:body.target,environment:'Isolated synthetic checkout',approvedAt:new Date().toISOString(),status:'Queued'};
}

