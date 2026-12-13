import {Check, CircleAlert, CircleHelp, CircleMinus, Copy, ExternalLink, FlaskConical, Trash2} from 'lucide-react';
import {useRef} from 'react';
import type {Impact, Question, Requirement, Tab} from './types';

export const tabLabels: Record<Tab,string>={requirements:'Requirements',impact:'Impact',questions:'Questions',brief:'Brief'};
const symbols={confirmed:Check,unclear:CircleHelp,missing:CircleMinus,hypothetical:FlaskConical,high:CircleAlert,medium:CircleHelp,low:CircleMinus};
export function StatusBadge({kind,children}:{kind:keyof typeof symbols;children?:React.ReactNode}){
  const Icon=symbols[kind];
  return <span className={'status '+kind}><Icon size={14}/>{children??kind[0].toUpperCase()+kind.slice(1)}</span>;
}
export function EvidenceQuote({children}:{children:React.ReactNode}){
  return <blockquote className="evidence-quote font-mono">{children}</blockquote>;
}
export function RequirementRow({requirement:r,onEvidence,active}:{requirement:Requirement;onEvidence:()=>void;active:boolean}){
  return <article className={'requirement-row'+(active?' active':'')+(r.quote?' has-evidence':'')}>
    <span className="requirement-id font-mono">REQ-{String(r.id).padStart(3,'0')}</span>
    <div className="requirement-content"><h3>{r.title}</h3><p className="muted">{r.category}{r.reason?' · '+r.reason:''}</p>
      {r.quote && <button className="quote-link font-mono" type="button" onClick={onEvidence} aria-pressed={active} aria-label={'Show original quote for '+r.title}><span>{r.quote}</span><ExternalLink size={15}/></button>}
    </div>
    <StatusBadge kind={r.status}/>
  </article>;
}
export function QuestionItem({question:q,title,onChange,onCopy,onRemove,onReview}:{question:Question;title:string;onChange:(patch:Partial<Question>)=>void;onCopy:()=>void;onRemove:()=>void;onReview:()=>void}){
  return <article className="question-item">
    <header><h3>{title}</h3><StatusBadge kind={q.priority.toLowerCase() as 'high'|'medium'|'low'}>{q.priority} priority</StatusBadge></header>
    <label className="small muted" htmlFor={'question-'+q.id}>Edit question<span className="sr-only"> for {title}</span></label>
    <textarea id={'question-'+q.id} value={q.text} onChange={event=>onChange({text:event.target.value})} rows={2}/>
    {q.reason && <p className="muted"><strong>Why this matters</strong> · {q.reason}</p>}
    <div className="actions"><button className="button quiet" onClick={onCopy}><Copy/> Copy</button><button className="button quiet danger" onClick={onRemove}><Trash2/> Delete</button></div>
    <details><summary>Client response{q.reviewed?' · Reviewed':''}</summary>
      <label htmlFor={'answer-'+q.id}>Recorded response</label>
      <textarea id={'answer-'+q.id} value={q.answer} onChange={event=>onChange({answer:event.target.value})} rows={2}/>
      <div className="actions"><button className="button secondary" disabled={!q.answer.trim()} onClick={onReview}>Mark response reviewed</button>
        {q.reviewed && <button className="button quiet" onClick={()=>onChange({reviewed:''})}>Reopen decision</button>}</div>
    </details>
  </article>;
}
export function ImpactTable({impact}:{impact:Impact}){
  const columns=impact.headers??['Dimension',impact.a??'Approach A',impact.b??'Approach B'];
  const numeric=new Set(columns.flatMap((label,index)=>/subtotal|discount|difference|fee|cost|total|amount/i.test(label)?[index]:[]));
  return <div className="table-region" tabIndex={0} role="region" aria-label={impact.title+' comparison'}>
    <table><thead><tr>{columns.map((label,i)=><th scope="col" className={numeric.has(i)?'numeric':''} key={i}>{label}</th>)}</tr></thead>
      <tbody>{impact.rows.map((row,i)=><tr key={i}>{row.map((value,j)=>j===0?<th scope="row" className={numeric.has(j)?'numeric':''} key={j}>{value}</th>:<td className={numeric.has(j)?'numeric':''} key={j}>{value}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}
export function Toast({message}:{message:string}){
  return <div className="quick-toast" role="status" aria-live="polite" aria-atomic="true">{message}</div>;
}
export function Tabs({active,onSelect}:{active:Tab;onSelect:(tab:Tab)=>void}){
  const tabs=Object.keys(tabLabels) as Tab[];
  const list=useRef<HTMLDivElement>(null);
  return <div className="tabs" role="tablist" aria-label="Analysis views" ref={list} onKeyDown={event=>{
    const index=tabs.indexOf(active);
    const next={ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
    if(next===undefined)return;
    event.preventDefault();onSelect(tabs[next]);list.current?.querySelectorAll('button')[next]?.focus();
  }}>
    {tabs.map(tab=><button key={tab} type="button" role="tab" id={'tab-'+tab} aria-controls={'panel-'+tab} aria-selected={active===tab} tabIndex={active===tab?0:-1} onClick={()=>onSelect(tab)}>{tabLabels[tab]}</button>)}
  </div>;
}
