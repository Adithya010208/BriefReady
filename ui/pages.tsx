import {ArrowRight, ClipboardPaste, Globe2, ArrowUpRight, Store, Images, Package, ClipboardList, Copy, Download, FileText, LockKeyhole, Pencil, RotateCcw} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import {EvidenceQuote,ImpactTable,QuestionItem,RequirementRow,StatusBadge} from './components';
import type {Analysis,Deliverable,Language,Question,Requirement,Status,Workspace} from './types';
import {examples} from '../dist/engine.mjs';

export const statuses:Status[]=['confirmed','unclear','missing'];
export const languages:Language[]=['English','Tamil','Tanglish'];

export function RequestPage({state,stage,error,external,onText,onLanguage,onSubmit,onOffline,onExample,onClear,onResults}:{state:Workspace;stage:string;error:string;external:boolean;onText:(s:string)=>void;onLanguage:(l:Language)=>void;onSubmit:(event:FormEvent)=>void;onOffline:()=>void;onExample:(i:number)=>void;onClear:()=>void;onResults:()=>void}){
  const [pasteError,setPasteError]=useState('');
  const sampleIcons=[Store,Images,Package];
  async function paste(){
    const field=document.getElementById('request-input') as HTMLTextAreaElement;
    try{
      const text=await navigator.clipboard.readText();
      const next=state.request.slice(0,field.selectionStart)+text+state.request.slice(field.selectionEnd);
      onText(next);
      setPasteError(text?'':'Your clipboard has no text.');
    }catch{
      setPasteError('Paste directly into the request field using Ctrl+V or ⌘V.');
    }
    field.focus();
  }
  return <div className="composer">
    <header className="intro">
      <div><h1>Project request</h1>
        <p>Turn client messages into clear requirements, protect agreed scope, and verify delivered software.</p>
      </div>
      <svg viewBox="0 0 320 126" className="flight" aria-hidden="true">
        <path d="M5 88C56 127 139 63 98 47C63 35 70 122 207 67" stroke="#a59aeb" strokeWidth="2" strokeDasharray="5 7" strokeLinecap="round" fill="none"/>
        <path d="M176 52L291 10L251 96L222 72L199 88L201 63Z" fill="#6544de"/>
        <path d="M176 52L291 10L201 63Z" fill="#a79aff"/>
        <path d="M201 63L291 10L212 66L199 88Z" fill="#dad2ff"/>
        <path d="M199 88L212 66L225 73Z" fill="#4226aa"/>
        <path d="M212 66L291 10L251 96Z" fill="#795bf6"/>
        <path d="M146 17q1 10 10 11q-9 1-10 11q-1-10-10-11q9-1 10-11M285 81q1 8 8 9q-7 1-8 9q-1-8-8-9q7-1 8-9" fill="#ffad45"/>
        <path d="M53 36q1 7 7 8q-6 1-7 8q-1-7-7-8q6-1 7-8M174 92q1 6 6 7q-5 1-6 7q-1-6-6-7q5-1 6-7" fill="#9884f6"/>
      </svg>
    </header>
    <form className="sheet" onSubmit={onSubmit}>
      <div className="editor-top">
        <label htmlFor="request-input"><FileText size={19}/>Client request</label>
        <div className="actions">
          {state.request&&<button type="button" className="button quiet" disabled={!!stage} onClick={onClear}>Clear</button>}
          <button type="button" className="button secondary paste" disabled={!!stage} onClick={paste}><ClipboardPaste/>Paste</button>
        </div>
      </div>
      <textarea id="request-input" aria-describedby={error?'request-error request-count':'request-count'} aria-invalid={Boolean(error)}
        placeholder="Paste a client email, chat message or project notes here…" value={state.request}
        onChange={event=>{setPasteError('');onText(event.target.value);}} readOnly={Boolean(stage)}/>
      <div className="editor-info">
        <span role="status">{pasteError}</span>
        <span id="request-count" className={state.request.length>20000?'danger':''}>{state.request.length.toLocaleString('en-US')} / 20,000</span>
      </div>
      {error&&<p id="request-error" className="error" role="alert">{error}</p>}
      <div className="editor-tools">
        <label className="language"><Globe2 size={17}/><span className="sr-only">Analysis language</span>
          <select id="request-language" disabled={!!stage} value={state.language} onChange={event=>onLanguage(event.target.value as Language)}>{languages.map(l=><option key={l}>{l}</option>)}</select>
        </label>
        <div className="actions">
          {state.analysis&&<button type="button" className="button quiet" onClick={onResults}>Return to analysis</button>}
          {external&&<button type="button" className="button secondary" disabled={!!stage||!state.request.trim()} onClick={onOffline}>Analyse offline</button>}
          <button className="button primary" disabled={!!stage} type="submit">{stage?'Analysing…':'Analyse Project Request'}<ArrowRight/></button>
        </div>
      </div>
      {stage&&<div className="analysis-stage" role="status">{stage}</div>}
    </form>
    <p className="local-note"><LockKeyhole size={14}/>{external?'Standard analysis sends your text to the configured AI service.':'Analysed locally and saved in this browser.'}</p>
    <section className="samples">
      <h2>Try an example</h2>
      <div className="sample-grid">{examples.map((x,i)=>{
        const Icon=sampleIcons[i];
        return <button type="button" disabled={!!stage} key={x.name} onClick={()=>{setPasteError('');onExample(i);}}>
          <span className="sample-icon"><Icon size={22}/></span>
          <span><strong>{x.name}</strong><small>{x.type}</small></span><ArrowUpRight size={17}/>
        </button>;
      })}</div>
    </section>
  </div>;
}

export function RequirementsPage({analysis,filter,selected,onFilter,onEvidence,onCopy}:{analysis:Analysis;filter:Status|'all';selected:{requirement:Requirement;version:number}|null;onFilter:(filter:Status|'all')=>void;onEvidence:(r:Requirement)=>void;onCopy:()=>void}){
  const source=analysis.source, r=selected?.requirement, start=r&&r.quote?source.indexOf(r.quote,Math.max(0,r.start)):-1;
  const items=analysis.requirements.filter(item=>filter==='all'||item.status===filter);
  let from=start, to=start;
  if(r&&start>=0){
    from=Math.max(source.lastIndexOf('. ',start-1),source.lastIndexOf('? ',start-1),source.lastIndexOf('! ',start-1),source.lastIndexOf('\n',start-1));
    from=from<0?0:from+1;
    if(source[from]===' ')from++;
    const end=start+r.quote.length;
    const following=source.slice(end).search(/[.!?](?:\s|$)|\n/);
    to=/[.!?]$/.test(r.quote)?end:following<0?source.length:end+following+1;
  }
  return <div className="requirements-layout">
    <section className="paper source-paper" aria-labelledby="source-title">
      <div className="paper-heading"><h2 id="source-title"><FileText size={16}/> Original request</h2></div>
      <div className="source-text font-mono">{r&&start>=0?<>{source.slice(0,from)}<span key={selected?.version} className="source-sentence" tabIndex={-1} id="active-evidence">{source.slice(from,start)}<mark>{source.slice(start,start+r.quote.length)}</mark>{source.slice(start+r.quote.length,to)}</span>{source.slice(to)}</>:source}</div>
    </section>
    <section className="paper requirements-paper">
      <div className="paper-heading"><h2>Requirements <span className="font-mono muted count">({items.length})</span></h2><button className="button quiet" onClick={onCopy}><Copy/> Copy</button></div>
      <div className="filters" aria-label="Filter requirements">
        {(['all',...statuses] as const).map(s=><button type="button" key={s} aria-pressed={filter===s} onClick={()=>onFilter(s)}>{s[0].toUpperCase()+s.slice(1)}</button>)}
      </div>
      {items.length?items.map(item=><RequirementRow key={item.id} requirement={item} onEvidence={()=>onEvidence(item)} active={r?.id===item.id}/>):<p className="empty muted">No {filter==='all'?'':filter+' '}requirements to show.</p>}
    </section>
  </div>;
}

export function ImpactPage({analysis,onQuestions}:{analysis:Analysis;onQuestions:()=>void}){
  if(!analysis.impacts.length)return <section className="paper empty"><h2>No supported comparisons</h2><p className="muted">Review the questions that still need input from the client.</p><button className="button secondary" onClick={onQuestions}>Open questions</button></section>;
  return <div className="stack">{analysis.impacts.map((impact,i)=><section key={i} className="paper impact-paper">
    <div className="paper-heading"><h2>{impact.title}</h2>{impact.kind==='comparison'?<StatusBadge kind="hypothetical"/>:<span className="small muted">Calculated from the request</span>}</div>
    <div className="section-body">{impact.note && <p className="muted">{impact.note}</p>}<ImpactTable impact={impact}/>
      <h3>Ask the client</h3><p>{impact.question}</p>
      <details><summary>Source evidence</summary><EvidenceQuote>{impact.quote}{impact.extraQuote?'\n'+impact.extraQuote:''}</EvidenceQuote></details>
    </div>
  </section>)}</div>;
}

export function QuestionsPage({analysis,onChange,onDelete,onCopy,onCopyAll,onBrief}:{analysis:Analysis;onChange:(id:number,patch:Partial<Question>)=>void;onDelete:(q:Question)=>void;onCopy:(s:string)=>void;onCopyAll:(s:string)=>void;onBrief:()=>void}){
  const rank={High:0,Medium:1,Low:2};
  const questions=[...analysis.questions].sort((a,b)=>rank[a.priority]-rank[b.priority]);
  return <section className="paper"><div className="paper-heading"><h2>Client questions</h2><button className="button secondary" disabled={!questions.length} onClick={()=>onCopyAll(questions.filter(q=>q.text.trim()).map((q,i)=>String(i+1)+'. '+q.text.trim()).join('\n'))}><Copy/> Copy questions</button></div>
    {questions.length?questions.map(q=><QuestionItem key={q.id} question={q} title={analysis.requirements.find(r=>r.id===q.id)?.title||'Clarification'} onChange={patch=>onChange(q.id,patch)} onCopy={()=>onCopy(q.text)} onRemove={()=>onDelete(q)} onReview={()=>onChange(q.id,{reviewed:q.answer.trim()})}/>):<div className="empty"><p className="muted">There are no client questions to review.</p><button className="button secondary" onClick={onBrief}>Open draft brief</button></div>}
  </section>;
}

export function BriefPage({analysis,text,edited,onText,onRestore,onCopy,onDownload,onItem,onCopyChecklist}:{analysis:Analysis;text:string;edited:boolean;onText:(s:string)=>void;onRestore:()=>void;onCopy:()=>void;onDownload:()=>void;onItem:(id:number,patch:Partial<Deliverable>)=>void;onCopyChecklist:()=>void}){
  const [editing,setEditing]=useState(false);
  const editor=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(editing)editor.current?.focus();},[editing]);
  const [title,...sections]=text.trim().split(/\r?\n\s*\r?\n/);
  const isStructured=sections.length>0;
  const done=analysis.deliverables.filter(d=>d.done).length,total=analysis.deliverables.length;
  const open=analysis.requirements.filter(r=>r.status!=='confirmed'&&!analysis.questions.some(q=>q.id===r.id&&q.reviewed));
  const exclusions=analysis.requirements.filter(r=>r.status==='confirmed'&&r.category==='Exclusions');
  return <div className="brief-layout">
    <section className="paper document-paper">
      <div className="paper-heading"><h2>Draft brief</h2><div className="actions">
        <button className="button primary" onClick={()=>setEditing(value=>!value)}>{editing?<FileText/>:<Pencil/>} {editing?'Done editing':'Edit draft'}</button>
        <button className="button secondary" onClick={onCopy}><Copy/> Copy</button><button className="button secondary" onClick={onDownload}><Download/> Download</button>
      </div></div>
      <div className="document-body">{edited && <p className="notice">Manually edited, not revalidated</p>}
        {editing?<><label className="sr-only" htmlFor="brief-input">Draft text</label>
          <textarea ref={editor} id="brief-input" className="brief-editor" value={text} onChange={event=>onText(event.target.value)} spellCheck={false}/></>:
          <div className="document-preview">
            {isStructured?<><h3 className="document-title">{title}</h3>
              {sections.map((section,index)=>{
                const separator=section.indexOf('\n');
                return separator<0?<p key={index}>{section}</p>:<section key={index}>
                  <h4>{section.slice(0,separator)}</h4><p>{section.slice(separator+1)}</p>
                </section>;
              })}</>:<p>{text||'Your draft is empty.'}</p>}
          </div>}
        <button className="button quiet" disabled={!edited} onClick={onRestore}><RotateCcw/> Reset to original</button>
      </div>
    </section>
    <section className="paper checklist-paper">
      <div className="paper-heading"><h2><ClipboardList size={16}/> Checklist</h2><button className="button quiet" onClick={onCopyChecklist} aria-label="Copy checklist"><Copy/></button></div>
      <div className="section-body">
        <label htmlFor="checklist-progress">Checklist progress</label><progress id="checklist-progress" max={total||1} value={done}/><p className="small muted font-mono">{done} / {total} deliverables complete</p>
        <div className="check-items">{analysis.deliverables.map(d=><div className="check-item" key={d.id}>
          <input type="checkbox" aria-label={'Mark '+d.title+' complete'} checked={d.done} onChange={event=>onItem(d.id,{done:event.target.checked})}/>
          <div><input type="text" aria-label={'Edit deliverable '+d.id} value={d.title} onChange={event=>onItem(d.id,{title:event.target.value})}/>
          {d.title!==d.original && <p className="small muted">Manually edited, not revalidated</p>}</div>
        </div>)}</div>
        {!total && <p className="muted">No confirmed deliverables were found.</p>}
        {(open.length>0||exclusions.length>0) && <details><summary>Open decisions and exclusions</summary>{open.map(r=><p className="muted" key={r.id}>{r.title} · To be confirmed</p>)}{exclusions.map(r=><p className="muted" key={r.id}>Excluded · {r.quote}</p>)}</details>}
      </div>
    </section>
  </div>;
}
