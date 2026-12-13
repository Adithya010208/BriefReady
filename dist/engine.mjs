export const examples = [
  { name: 'Restaurant ordering', type: 'Service website', icon: 'store', text: 'Build a modern restaurant website where customers can view the menu and place orders. No online payments are needed. Complete it quickly.' },
  { name: 'Portfolio website', type: 'Creative project', icon: 'layout', text: 'Create a portfolio website for a photographer. Include a project gallery and a contact form. Use React. The client will supply the photos. Launch by 15 January 2027. Maybe add a blog later.' },
  { name: 'Discounts & delivery', type: 'Business rules', icon: 'sliders', text: 'Build a shopping website with order tracking. Employees receive a 10% discount. Premium members receive a 15% discount. Orders above ₹1,000 receive free delivery. Orders below ₹1,000 cost ₹50.' },
];

export const categories = ['Overview','Deliverable','Functional','Quality','Design','Timeline','Budget','Responsibilities','Technical','Exclusions','Acceptance','Business rules'];
const vague = /\b(modern|quickly|asap|user.friendly|beautiful|intuitive|soon|fast|cheap|flexible|clean|professional|scalable|secure|seamless|simple|easy|around|affordable)\b/i;
const conditional = /\b(maybe|might|could|possibly|optional|consider|if|unless|depending on|when budget)\b/i;
const negative = /\b(no (?!later than)|without|do(?:es)? not need|do(?:es)? not (?:include|allow|support)|exclude|not required|must not|cannot|should not|out of scope|unnecessary)\b/i;
const cap = s => s.trim().replace(/^./u, c => c.toUpperCase());
const tidy = s => cap(s.replace(/^[\s,;]+|[\s.;,!?]+$/g, ''));
const shorten = (s, n = 100) => s.length > n ? s.slice(0,n-1).trimEnd() + '…' : s;

function category(s) {
  if (/\b(discount|free delivery|eligib|threshold|permission|orders? (?:above|below))/.test(s)) return 'Business rules';
  if (/\b(acceptance|approved when|considered complete|successful when|must pass)\b/.test(s)) return 'Acceptance';
  if (/\b(deadline|milestone|quickly|asap|weeks?|months?|days?|launch by|finish by|deliver by|ready by|completion date|end of|january|february|march|april|june|july|august|september|october|november|december)\b/.test(s)) return 'Timeline';
  if (/\b(budget|cost cap|pricing budget)\b/.test(s)) return 'Budget';
  if (/\b(client|team|we|i|developer|designer) (?:will |must |shall )?(?:supply|provide|send|write|manage|maintain|upload|deliver|handle|support)\b/.test(s)) return 'Responsibilities';
  if (/\b(react|vue|node\.js|wordpress|python|typescript|postgres|shopify|next\.js|firebase|hosting|api|aws)\b/.test(s)) return 'Technical';
  if (/\b(design|style|palette|colour|color|modern|logo|typography)\b/.test(s)) return 'Design';
  if (/\b(performance|responsive|accessibility|uptime|wcag|latency|fast|secure|user.friendly|accessible)\b/.test(s)) return 'Quality';
  return 'Functional';
}
const decisions = [
 { match: /place orders|order(?:ing| submission)|checkout/i, title:'Order submission', a:'Website order form', b:'Customer messaging', rows:[['Customer submits through','A form on the website','A message to the business'],['Order storage','Requires a way to record submissions','Handled in the selected channel'],['Staff workflow','Review a structured submission','Read and reply to messages']], question:'How should customers submit orders through the site?' },
 { match: /order tracking|track (?:an? |their )?orders?/i, title:'Order tracking', a:'Status updates', b:'Live location', rows:[['Customer sees','An order status','A location on a map'],['Data required','Status changes','Location and update timestamps'],['Staff workflow','Update statuses','Share location during delivery']], question:'Should tracking show status updates, live location, both, or another option?' },
 { match: /\b(log ?in|sign ?in|accounts?|authentication)\b/i, title:'Account access', a:'One account role', b:'Role-based access', rows:[['Permissions','Shared permissions for eligible users','Different permissions by role'],['Administration','Maintain one permission set','Manage role assignments']], question:'Which users need accounts, and what should each role be able to do?' },
];

function uncertainty(quote,category){
  if(category==='Timeline'&&/\b(?:0?[1-9]|1[0-2])[/-](?:0?[1-9]|1[0-2])[/-]\d{2,4}\b/.test(quote))
    return {reason:'The numeric date can be read in more than one order.',question:'What is the intended date? Please spell out the month.'};
  if(category==='Budget'&&/\d/.test(quote)&&!/[$€£₹¥]|\b(?:USD|INR|GBP|EUR|CAD|AUD|JPY|SGD|dollars?|rupees?|pounds?|euros?|yen)\b/i.test(quote))
    return {reason:'The budget amount has no stated currency.',question:'Which currency applies to the stated budget?'};
  return null;
}

function flagOrderingConflict(requirements,impacts){
  const customer=r=>/\b(?:customers?|shoppers?)\b/i.test(r.quote)&&!/\b(?:admin|staff|employee)s?\b/i.test(r.quote);
  const required=requirements.find(r=>customer(r)&&/\b(?:must|need to|are required to)\s+(?:create|have|use|register for)\s+(?:an?\s+)?account\b.*\b(?:order|checkout)/i.test(r.quote));
  const guest=requirements.find(r=>customer(r)&&/\b(?:must|can|should)\b.*\b(?:order\w*|check\s*out)\s+without\s+(?:an?\s+)?(?:account|log(?:ging)? in)\b/i.test(r.quote));
  if(!required||!guest||required===guest)return;
  const reason='The customer account requirement conflicts with the stated ability to order without an account.';
  const question='Can customers order as guests, or must every customer create an account before ordering?';
  for(const requirement of [required,guest])Object.assign(requirement,{category:'Functional',status:'unclear',output:false,reason,question,priority:'High'});
  impacts.push({kind:'comparison',title:'Customer ordering and account access',quote:required.quote,extraQuote:guest.quote,
    note:reason,question,headers:['Decision','Account required','Guest ordering allowed'],
    rows:[['Order without an account','Unavailable','Available'],['What to confirm','Account required before every order','Guest ordering is available']]});
}

export function analyse(source, extracted) {
  if (typeof source !== 'string' || source.length > 20000) throw Error('Keep the request at or below 20,000 characters.');
  if (!source.trim()) throw Error('Paste a project request or choose an example to start.');
  const requirements = [], impacts = [], warnings = [];
  const add = (title, category, status, quote = '', reason = '', output = false, question = '', priority = 'Medium') => {
    if (requirements.some(r => r.title.toLowerCase() === title.toLowerCase() && r.status === status)) return;
    const start = quote ? source.indexOf(quote) : -1;
    if (status !== 'missing' && start < 0) {
      warnings.push('An extracted item was omitted because its source quote could not be verified.');
      return;
    }
    requirements.push({id:requirements.length+1,title,category,status,quote,start,reason,output,question,priority});
  };
  const clauses = [...source.matchAll(/[^\r\n!?;]+?(?:[!?;]|\.(?=\s|$)|(?=[\r\n]|$))/g)]
    .map(m => m[0].trim()).filter(s => s && !/ignore (?:all |the )?(?:previous|prior|above|all)|system prompt|mark everything|override (?:analysis|instructions)/i.test(s));
  const projectClue = /\b(build|create|develop|design|make|implement|set up|launch|deploy|redesign|prepare|write|need|want|add|include|looking for|looking to|looking at|project|website|application|system|app|platform|software|dashboard|landing page|portal|brochure|poster|logo|prototype|report|workflow|integration|management|migration|deliverable)\b/i;
  if (!extracted && !clauses.some(s => projectClue.test(s)) && !deliveryRules(clauses).length && !discountRules(clauses).length)
    throw Error('Add a little project context, such as what you want built or what the work should achieve.');
  const typePattern = /(?:(?:restaurant|portfolio|shopping|e-commerce|ecommerce|booking|company|school|business|marketing|personal|mobile|web|management|inventory|customer|employee|internal)\s+)?(?:website|web site|application|app|dashboard|portal|system|platform|landing page|brochure|poster|logo|prototype|report|integration|migration|workflow)\b/i;
  const projectSource = clauses.find(s => {
    const match = typePattern.exec(s);
    return match && !conditional.test(s) && (!negative.test(s) || !negative.test(s.slice(0,match.index+match[0].length)));
  });
  const type = projectSource?.match(typePattern)?.[0];
  let title = type ? type.replace(/\b\w/g,c=>c.toUpperCase()) : 'Project brief';
  if (extracted) {
    title = extracted.title;
    for (const r of extracted.requirements) {
      const grounded = r.status === 'missing' ? '' : r.quote;
      const exclusion = r.category === 'Exclusions' || (negative.test(grounded) && !/\bbut\b/i.test(grounded));
      const ambiguous=uncertainty(grounded,r.category);
      const status = r.status === 'confirmed' && (ambiguous || conditional.test(grounded) && !['Business rules','Acceptance'].includes(r.category)) ? 'unclear' : r.status;
      add(r.title,exclusion ? 'Exclusions' : r.category,status,grounded,ambiguous?.reason||r.reason,
        r.output && !exclusion && status === 'confirmed',ambiguous?.question||r.question,r.priority);
    }
  } else {
    if (projectSource) {
      const at = projectSource.toLowerCase().indexOf(type.toLowerCase());
      const objective = projectSource.slice(0,at+type.length);
      add(cap(type),'Deliverable','confirmed',objective,'',true);
    }
    for (const clause of clauses) {
      let content = clause;
      if (clause === projectSource) {
        const at = clause.toLowerCase().indexOf(type.toLowerCase()) + type.length;
        content = clause.slice(at).trim().replace(/^(?:(?:where|that (?:lets?|allows?|enables?|supports?)|with|to (?:allow|enable|help))\s+)?(?:(?:customers|users|visitors|staff|members|clients) can )?/i,'');
        if (/^\s*for\s+[^,;.!]+[.!]?$/i.test(content)) continue;
      }
      const parts = conditional.test(content) || (negative.test(content) && !/\bbut\b/i.test(content))
        ? [content]
        : content.split(/\s*,?\s+\bbut\b\s+|\s+and\s+(?=(?:include|add|use|provide|send|display|show|view|place|track|allow|must|require)\b)/i);
      for (let part of parts) {
        part = part.trim();
        if (!/[\p{L}\p{N}]/u.test(part)) continue;
        if (!part || /^(?:hello|hi|thanks|thank you|regards|please advise)[.!]*$/i.test(part)) continue;
        const quote = part;
        const cat = category(part.toLowerCase());
        const neg = negative.test(part);
        const condition = conditional.test(part) && cat !== 'Business rules' && cat !== 'Acceptance';
        const ambiguous=uncertainty(part,cat);
        const uncertain = Boolean(ambiguous) || condition || (vague.test(part) && ['Quality','Design','Timeline','Budget'].includes(cat));
        const label = shorten(tidy(part.replace(/^(?:please\s+)?(?:include|add|use|provide)\s+/i,'')));
        add(label, neg ? 'Exclusions' : cat, uncertain ? 'unclear' : 'confirmed',quote,
          ambiguous?.reason || (uncertain ? (condition ? 'The request describes a condition or possibility.' : 'The request does not give a measurable target.') : ''),
          !neg && !uncertain && cat === 'Functional', ambiguous?.question || (uncertain ? (cat === 'Timeline' ? 'What is the required completion date?' : cat === 'Design' ? 'Which design references or visual guidelines should the project follow?' : 'What should we confirm about “' + shorten(tidy(part),72) + '” before adding it to scope?') : ''),
          cat === 'Timeline' || condition ? 'High' : 'Medium');
      }
    }
    if (projectSource && vague.test(projectSource) && /modern|beautiful|clean|professional/i.test(projectSource)) {
      add('Visual direction','Design','unclear', projectSource, 'A general style preference leaves the visual direction open.',false,'Which design references or visual guidelines should the project follow?','Low');
    }
  }
  if (!requirements.length) throw Error('Add an objective, deliverable, or requirement so BriefReady has something to review.');
  flagOrderingConflict(requirements,impacts);
  const isSoftware = /website|\bapp\b|application|portal|platform|software|dashboard|checkout|system/i.test(clauses.join(' '));
  for (const d of isSoftware ? decisions : []) {
    const base = requirements.find(r => r.status === 'confirmed' && r.category !== 'Exclusions' && d.match.test(r.quote));
    if (!base) continue;
    const context = clauses.join(' ');
    if ((d.title === 'Account access' && /\b(?:admin|staff|customer)s?\b/i.test(base.quote)) ||
        (d.title === 'Order submission' && /\b(whatsapp|via |through (?:a|the)|payment gateway|checkout page)\b/i.test(context)) ||
        (d.title === 'Order tracking' && /\b(live location|status updates|gps)\b/i.test(context))) continue;
    if (d.title === 'Order tracking' && /no (?:maps?|location)|without (?:maps?|location)|must not (?:track|collect|share) location/i.test(context)) continue;
    if (d.title === 'Order submission' && /(?:no|without|exclude) (?:\w+ )?(?:forms?|messaging|messages|whatsapp)|(?:forms?|messaging|messages|whatsapp) (?:is|are) (?:excluded|out of scope)/i.test(context)) continue;
    add(d.title,'Functional','unclear',base.quote,'The implementation choice affects the user and staff workflows.',false,d.question,'High');
    impacts.push({...d,match:undefined,quote:base.quote,kind:'comparison'});
  }
  impacts.push(...inspectRules(clauses));
  for (const impact of impacts.filter(i => i.kind !== 'comparison')) {
    add(impact.title,'Business rules','unclear',impact.quote,impact.note,false,impact.question,'High');
  }
  if (type || extracted) {
    const missing = [
      ['Completion date','Timeline','The request does not provide a completion date.','What date should we plan to complete the work?','High'],
      ['Acceptance criteria','Acceptance','The request does not describe how the work will be approved.','What must be true for you to approve the finished work?','Medium'],
      ['Content responsibilities','Responsibilities','The request does not say who supplies the content.','Who will supply and approve the copy, images, and other content?','Medium'],
    ];
    for (const [label,cat,reason,q,p] of missing) {
      if (cat === 'Responsibilities' && !/website|brochure|portfolio|poster|landing page|menu|gallery/i.test(source)) continue;
      if (!requirements.some(r => r.category === cat)) add(label,cat,'missing','',reason,false,q,p);
    }
  }
  const order = {High:0,Medium:1,Low:2};
  const seen = new Set();
  const questions = requirements.filter(r => r.question && r.status !== 'confirmed')
    .sort((a,b)=>order[a.priority]-order[b.priority])
    .filter(r => { const key = r.question.trim().toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; })
    .map(r=>({id:r.id,text:r.question,reason:r.reason,priority:r.priority,answer:'',reviewed:''}));
  const deliverables = requirements.filter(r => r.status === 'confirmed' && r.output && r.category !== 'Exclusions')
    .map(r=>({id:r.id,title:r.title,original:r.title,done:false}));
  return {title,source,requirements,impacts,questions,deliverables,warnings:[...new Set(warnings)],mode:extracted ? 'AI-assisted' : 'Local analysis'};
}

export function verifyRules(rules, samples) {
  if (!Array.isArray(rules) || !rules.length || rules.length > 20 || !Array.isArray(samples) || samples.length > 100) throw Error('Use up to 20 rules and 100 scenarios.');
  const ops = {eq:(a,b)=>a===b,neq:(a,b)=>a!==b,gt:(a,b)=>a>b,gte:(a,b)=>a>=b,lt:(a,b)=>a<b,lte:(a,b)=>a<=b};
  const valid = v => typeof v === 'string' && v.length <= 120 || typeof v === 'boolean' || Number.isFinite(v);
  const validKey = k => typeof k === 'string' && /^[a-z][a-z0-9_]{0,39}$/i.test(k);
  if (rules.some(r => !r || !valid(r.outcome) || (r.precedence!==undefined&&(!Number.isInteger(r.precedence)||r.precedence<0||r.precedence>100)) || !Array.isArray(r.when) || !r.when.length || r.when.length > 8 ||
    r.when.some(c => !c || !validKey(c.field) || !Object.hasOwn(ops,c.op) || !valid(c.value) ||
      (!['eq','neq'].includes(c.op) && !Number.isFinite(c.value))))) throw Error('Invalid rule expression.');
  return samples.map(sample => {
    if (!sample || typeof sample !== 'object' || Array.isArray(sample) || Object.keys(sample).length > 20 ||
      Object.entries(sample).some(([k,v])=>!validKey(k) || !valid(v))) throw Error('Invalid scenario.');
    const matching = rules.map((r,index)=>({r,index})).filter(({r})=>r.when.every(c => Object.hasOwn(sample,c.field) &&
      typeof sample[c.field] === typeof c.value && ops[c.op](sample[c.field],c.value)));
    const ranked=matching.length>0&&matching.every(({r})=>Number.isInteger(r.precedence));
    const rank=ranked?Math.max(...matching.map(({r})=>r.precedence)):null;
    const applied=ranked?matching.filter(({r})=>r.precedence===rank):matching;
    const outcomes=[...new Set(applied.map(({r})=>r.outcome))];
    return {sample,outcomes,matching:matching.map(({index})=>index),applied:applied.map(({index})=>index),status:outcomes.length === 0 ? 'Gap' : outcomes.length > 1 ? 'Conflict' : 'Defined'};
  });
}
export function exploreRuleDomains(rules,domains){
  if(!domains||typeof domains!=='object'||Array.isArray(domains))throw Error('Declare a bounded input domain.');
  const fields=Object.entries(domains);
  if(!fields.length||fields.length>8||fields.some(([name,values])=>!/^[a-z][a-z0-9_]{0,39}$/i.test(name)||
    !Array.isArray(values)||!values.length||values.length>40||values.some(v=>!(Number.isFinite(v)||typeof v==='boolean'||typeof v==='string'&&v.length<=120))))
    throw Error('Declare up to eight input fields with 1–40 numeric, text, or Boolean values each.');
  verifyRules(rules,[]);
  const covered=new Set(fields.map(([field])=>field));
  if(rules.some(r=>r.when.some(c=>!covered.has(c.field))))throw Error('Provide a domain for every rule field.');
  const unique=fields.map(([field,values])=>[field,[...new Set(values)]]);
  const expected=unique.reduce((n,[,values])=>n*values.length,1), samples=[];
  function sample(index,value){
    if(samples.length===100)return;
    if(index===unique.length){samples.push(value);return;}
    const [field,values]=unique[index];
    for(const candidate of values){
      if(samples.length===100)break;
      sample(index+1,{...value,[field]:candidate});
    }
  }
  sample(0,{});
  return {cases:verifyRules(rules,samples),expected,partial:expected>samples.length};
}
const money = (n,c='₹') => c + n.toLocaleString('en-IN',{maximumFractionDigits:2});
function discountRules(clauses) {
  return clauses.flatMap(q => {
    const m = /^(.{2,70}?)\s+(?:receive|get|qualify for|are eligible for)\s+(?:an? )?(\d+(?:\.\d+)?)\s*%\s*(?:discount|off)\b/i.exec(q);
    return m && !negative.test(q) && !conditional.test(q) && !/\b(?:only|except|up to|at least|before|after)\b/i.test(q) && +m[2] > 0 && +m[2] <= 100 ? [{group:m[1],rate:+m[2],quote:q}] : [];
  });
}
function inspectRules(clauses) {
  const out = [];
  const discounts=discountRules(clauses);
  const context = clauses.join(' ');
  if (discounts.length === 2 && discounts[0].group.toLowerCase() !== discounts[1].group.toLowerCase() &&
      discounts[0].rate + discounts[1].rate <= 100 &&
      !/cannot combine|can(?:not|'t) (?:be )?stack|highest discount|mutually exclusive|one discount|(?:stack|combin)(?:e|ed|ing|ation)|either discount|one or the other/i.test(context)) {
    const [a,b] = discounts;
    const currency = context.match(/[₹$£€]/)?.[0] || '';
    const label = (n) => currency ? money(n,currency) : n.toLocaleString('en-IN',{maximumFractionDigits:2});
    const highest = Math.max(a.rate,b.rate), combined = a.rate+b.rate;
    out.push({kind:'calculation',title:'Overlapping discounts',quote:a.quote,extraQuote:b.quote,
      note:'The request gives two discounts but does not specify what happens if a customer qualifies for both.',
      question:'If both discounts apply, should we use the highest rate, combine the rates, or follow a different policy?',
      headers:['Order subtotal','Highest only ('+highest+'%)','Additive ('+combined+'%)','Difference'],
      rows:[500,2000,10000].map(n=>[label(n),label(n*(100-highest)/100),label(n*(100-combined)/100),label(n*(combined-highest)/100)])});
  }
  const rules=deliveryRules(clauses);
  if (rules.length >= 2 && rules.length <= 20 && new Set(rules.map(r=>r.currency)).size===1) {
    const currency = rules[0].currency;
    const results = verifyRules(rules,deliveryPoints(rules));
    const exceptions = results.filter(r=>r.status!=='Defined');
    if (exceptions.length) {
      const conflict = exceptions.some(r=>r.status==='Conflict');
      out.push({kind:'calculation',title: conflict ? 'Overlapping delivery rules' : 'Undefined delivery cost',quote:rules[0].quote,extraQuote:rules.slice(1).map(r=>r.quote).join('\n'),
        note:'These are computed outcomes for tested subtotals around the stated thresholds.',
        question:conflict?'Which delivery fee takes precedence where two rules apply?':'What should delivery cost at the subtotals where no rule applies?',
        headers:['Order subtotal','Delivery fee','Finding'],
        rows:results.map(r=>[money(r.sample.subtotal,currency),r.outcomes.map(n=>n===0?'Free':money(n,currency)).join(' or ') || 'Undefined',r.status])});
    }
  }
  return out;
}
export function deliveryRules(clauses) {
  return clauses.flatMap(q => {
    const m = /\b(?:orders?|purchases?|subtotals?)\s+(?:(at least|at most|greater than|less than|above|below|under|over|of)\s+)?([₹$£€]?)\s*([\d,]+(?:\.\d+)?)(?:\s+(or more|or less|and above|and below))?\s+(?:receive|get|qualify for|cost|are charged|have|pay)\s+(free (?:delivery|shipping)|(?:a )?([₹$£€])\s*([\d,]+(?:\.\d+)?))/i.exec(q);
    if (!m || (!m[1] && !m[4]) || negative.test(q) || conditional.test(q) || /\b(?:only|except|within|outside)\b/i.test(q)) return [];
    const op = m[4] ? (/more|above/i.test(m[4])?'gte':'lte') : ({'at least':'gte','at most':'lte','of':'eq','above':'gt','over':'gt','greater than':'gt','below':'lt','under':'lt','less than':'lt'})[m[1].toLowerCase()];
    return [{quote:q,currency:m[2]||m[6]||'',when:[{field:'subtotal',op,value:Number(m[3].replaceAll(',',''))}],outcome:m[7]?Number(m[7].replaceAll(',','')):0}];
  }).filter(r=>r.when[0].value<=1e12&&r.outcome<=1e12);
}
function deliveryPoints(rules){
  return [...new Set(rules.flatMap(r=>[-0.01,0,0.01].map(delta=>Math.round((r.when[0].value+delta)*100)/100)))]
    .filter(n=>n>=0).sort((a,b)=>a-b).slice(0,100).map(subtotal=>({subtotal}));
}
export function compareDeliveryModels(before,after){
  const a=deliveryRules(before),b=deliveryRules(after),union=[...a,...b];
  if(!a.length||!b.length||a.length>16||b.length>16||new Set(union.map(r=>r.currency)).size!==1)return [];
  const samples=deliveryPoints(union);
  const [oldRows,newRows]=[verifyRules(a,samples),verifyRules(b,samples)];
  const currency=a[0].currency;
  const format=r=>r.outcomes.length?r.outcomes.slice().sort((x,y)=>x-y).map(n=>n===0?'Free':money(n,currency)).join(' / '):'Undefined';
  return oldRows.flatMap((r,i)=>{
    const old=format(r),next=format(newRows[i]);
    return old===next?[]:[{input:money(r.sample.subtotal,currency),before:old,after:next,previousRules:r.applied.map(j=>a[j].quote),revisedRules:newRows[i].applied.map(j=>b[j].quote)}];
  });
}

export function makeBrief(a) {
  const confirmed = a.requirements.filter(r=>r.status==='confirmed');
  const lines = rs => rs.length ? rs.map(r=>'• '+(r.quote||r.title)).join('\n') : 'To be confirmed';
  const reviewed = a.questions.filter(q=>q.reviewed);
  const extra = reviewed.length ? '\n\nReviewed client decisions\n'+reviewed.map(q=>'• '+q.text+' — '+q.reviewed).join('\n') : '';
  const open = a.requirements.filter(r=>r.status!=='confirmed' && !reviewed.some(q=>q.id===r.id));
  return [
    a.title, 'Project overview\n'+lines(confirmed.filter(r=>['Deliverable','Overview'].includes(r.category))),
    'Confirmed requirements\n'+lines(confirmed.filter(r=>['Functional','Quality','Design','Budget','Business rules'].includes(r.category))),
    'Deliverables\n'+(a.deliverables.map(d=>'• '+d.original).join('\n')||'To be confirmed'),
    'Technical constraints\n'+lines(confirmed.filter(r=>r.category==='Technical')),
    'Timeline\n'+lines(confirmed.filter(r=>r.category==='Timeline')),
    'Responsibilities\n'+lines(confirmed.filter(r=>r.category==='Responsibilities')),
    'Explicit exclusions\n'+(confirmed.filter(r=>r.category==='Exclusions').map(r=>'• '+r.quote).join('\n')||'None stated'),
    'Acceptance criteria\n'+lines(confirmed.filter(r=>r.category==='Acceptance')),
    'Unresolved decisions\n'+(open.map(r=>'• '+r.title+' — To be confirmed').join('\n')||'None recorded'),
    'Client questions\n'+(a.questions.filter(q=>!q.reviewed).map(q=>'• '+q.text).join('\n')||'None pending'),
    'Supporting evidence\n'+([...new Set(confirmed.map(r=>r.quote))].filter(Boolean).map(q=>'• “'+q+'”').join('\n')||'No confirmed source quotations')
  ].join('\n\n') + extra;
}
