import {useEffect,useRef,useState} from 'react';
import type {FormEvent,ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {ArrowLeft, ArrowRight, CircleHelp, PanelsTopLeft, Zap, GitCompare, Plus} from 'lucide-react';
import '@fontsource/newsreader/latin-600.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import './workspace.css';
import {businessPage,openBusiness} from './business-page.mjs';
import {analyse,examples,makeBrief} from '../dist/engine.mjs';
import {multilingualRecords} from '../dist/language.mjs';
import {StatusBadge,Tabs,Toast} from './components';
import {BriefPage,ImpactPage,QuestionsPage,RequestPage,RequirementsPage,statuses} from './pages';
import type {Analysis,Requirement,Status,Tab,Workspace} from './types';

const storageKey='briefready.workspace.v1';
const blank=():Workspace=>({request:'',analysis:null,brief:null,route:'request',language:'English'});
const routes=['request','requirements','impact','questions','brief'];
function readWorkspace():Workspace{
  try{
    const saved=JSON.parse(localStorage.getItem(storageKey)||'null');
    if(saved&&typeof saved.request==='string'){
      const state={...blank(),...saved} as Workspace;
      if(!state.analysis||!routes.includes(state.route))state.route='request';
      return state;
    }
  }catch{/* Continue with a new browser workspace. */}
  return blank();
}
const paint=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));

function App(){
  const [page,setPage]=useState(location.hash);
  useEffect(()=>{
    const navigate=()=>{setPage(location.hash);window.scrollTo(0,0);};
    window.addEventListener('hashchange',navigate);
    return ()=>window.removeEventListener('hashchange',navigate);
  },[]);
  const [state,setState]=useState(readWorkspace);
  const [server,setServer]=useState({ai:false,workspace:false,checking:location.protocol!=='file:'});
  const [storageAvailable,setStorageAvailable]=useState(true);
  const [stage,setStage]=useState('');
  const [error,setError]=useState('');
  const [filter,setFilter]=useState<Status|'all'>('all');
  const [selection,setSelection]=useState<{requirement:Requirement;version:number}|null>(null);
  const [message,setMessage]=useState('');
  const [dialogContent,setDialogContent]=useState<{title:string;body:ReactNode}|null>(null);
  const toastTimer=useRef<number|undefined>(undefined);
  const dialog=useRef<HTMLDialogElement>(null);
  const main=useRef<HTMLElement>(null);
  useEffect(()=>{
    try{localStorage.setItem(storageKey,JSON.stringify(state));setStorageAvailable(true);}
    catch{setStorageAvailable(false);}
  },[state]);
  useEffect(()=>{
    if(location.protocol==='file:')return;
    const controller=new AbortController();
    const timer=window.setTimeout(()=>controller.abort(),5000);
    let active=true;
    fetch('/api/health',{signal:controller.signal,cache:'no-store'})
      .then(response=>response.ok?response.json():null)
      .catch(()=>null)
      .then(data=>{
        clearTimeout(timer);
        if(active)setServer({ai:Boolean(data?.ai),workspace:Boolean(data?.workspace),checking:false});
      });
    return ()=>{active=false;clearTimeout(timer);controller.abort();};
  },[]);
  useEffect(()=>{
    if(dialogContent&&!dialog.current?.open)dialog.current?.showModal();
    const manual=dialog.current?.querySelector('textarea');
    manual?.focus();manual?.select();
  },[dialogContent]);
  useEffect(()=>{
    if(!selection||state.route!=='requirements')return;
    const evidence=document.getElementById('active-evidence');
    evidence?.focus({preventScroll:true});
    evidence?.scrollIntoView({block:'nearest',inline:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  },[selection,state.route]);
  useEffect(()=>()=>window.clearTimeout(toastTimer.current),[]);

  const a=state.analysis;
  const generated=a?makeBrief(a):'';
  const brief=state.brief??generated;
  const exportText=state.brief===null?brief:'Manually edited, not revalidated\n\n'+brief;
  const patch=(delta:Partial<Workspace>)=>setState(current=>({...current,...delta}));
  const updateAnalysis=(change:(current:Analysis)=>Analysis)=>setState(current=>current.analysis?{...current,analysis:change(current.analysis)}:current);
  function notify(text:string){
    window.clearTimeout(toastTimer.current);
    setMessage(text);toastTimer.current=window.setTimeout(()=>setMessage(''),3200);
  }
  function close(){dialog.current?.close();setDialogContent(null);}
  function confirm(title:string,description:string,perform:()=>void){
    setDialogContent({title,body:<><p className="muted">{description}</p><div className="actions modal-actions"><button className="button secondary" onClick={close} autoFocus>Cancel</button><button className="button primary" onClick={()=>{close();perform();}}>{title}</button></div></>});
  }
  async function copy(value:string){
    if(!value.trim()){notify('There is nothing to copy.');return;}
    try{await navigator.clipboard.writeText(value);notify('Copied to clipboard.');}
    catch{setDialogContent({title:'Copy manually',body:<><label htmlFor="manual-copy">Text to copy</label><textarea id="manual-copy" readOnly value={value}/><button className="button secondary" onClick={close}>Done</button></>});}
  }
  function route(target:'request'|Tab,focus=false){
    if(stage)return;
    patch({route:target});
    if(focus){window.scrollTo(0,0);main.current?.focus({preventScroll:true});}
  }
  function reset(all:boolean){
    setSelection(null);setFilter('all');setError('');
    patch(all?blank():{analysis:null,brief:null,route:'request'});
    if(all){try{localStorage.removeItem(storageKey);}catch{/* Storage may be disabled. */}}
    window.scrollTo(0,0);
  }
  function help(){
    setDialogContent({title:'Help',body:<>
      <p>Paste a request, check each requirement against the original, then edit and share the draft brief.</p>
      <p className="muted">{server.ai?'The configured AI service receives your text during analysis.':'Analysis runs on this device.'} Quick Analyse saves one project in this browser.</p>
      <div className="actions modal-actions">
        {server.workspace&&<a className="button secondary" href="/business">Business workspace <ArrowRight/></a>}
        {a&&<button className="button secondary" onClick={()=>confirm('Reset analysis','Remove the results and edits while keeping the request text.',()=>reset(false))}>Reset analysis</button>}
        <button className="button quiet danger" disabled={!state.request&&!a} onClick={()=>confirm('Delete local data','Remove the request, results and edits from this browser.',()=>reset(true))}>Delete local data</button>
        <button className="button quiet" onClick={close}>Done</button>
      </div>
    </>});
  }
  async function run(mode:'default'|'offline'='default'){
    setError('');
    setStage('Reading request');
    const source=state.request;
    try{
      await paint();
      if(!source.trim())throw Error('Paste a project request or choose an example first.');
      if(source.length>20000)throw Error('Keep the request at or below 20,000 characters.');
      const useProvider=server.ai&&mode!=='offline';
      if(a?.source===source&&state.language===(a.outputLanguage||'English')&&
        (a.mode==='AI-assisted')===useProvider){patch({route:'requirements'});return;}
      setStage('Extracting requirements');await paint();
      let output:Analysis;
      if(useProvider){
        const response=await fetch('/api/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({request:source,language:state.language}),signal:AbortSignal.timeout(48000)});
        const data=await response.json();
        if(!response.ok)throw Error(data.error||'The analysis service returned an error.');
        output=data;
      }else{
        const report=multilingualRecords(source,state.language);
        output=analyse(source,report??undefined) as Analysis;
        if(report)output.mode='Local multilingual analysis';
      }
      setStage('Checking quotes against original');await paint();
      const requirements=output.requirements.map(r=>({...r,start:r.quote?source.indexOf(r.quote):-1}));
      patch({analysis:{...output,source,requirements,outputLanguage:state.language},brief:null,route:'requirements'});
      setFilter('all');setSelection(null);window.scrollTo(0,0);main.current?.focus({preventScroll:true});
    }catch(err){
      if(err instanceof TypeError)setError('Could not reach the analysis service. Your request is still available. Retry or choose offline analysis.');
      else setError(err instanceof Error&&err.name!=='TimeoutError'?err.message:'Analysis timed out. Your request is still available. Try again.');
      document.getElementById('request-input')?.focus();
    }finally{setStage('');}
  }
  function startAnalysis(mode:'default'|'offline'='default'){
    if(stage)return;
    const useProvider=server.ai&&mode!=='offline';
    if(a&&state.request.trim()&&state.request.length<=20000&&
      (a.source!==state.request||(a.outputLanguage||'English')!==state.language||(a.mode==='AI-assisted')!==useProvider)){
      confirm('Replace analysis','Analysing this request replaces the existing draft and checklist edits.',()=>void run(mode));
    }else void run(mode);
  }
  function submit(event:FormEvent){
    event.preventDefault();
    startAnalysis();
  }
  function example(index:number){
    const load=()=>{patch({request:examples[index].text});setError('');document.getElementById('request-input')?.focus();};
    if(state.request.trim()&&!examples.some(x=>x.text===state.request))confirm('Load example','Replace the text currently in the request field?',load);
    else load();
  }
  function download(){
    const url=URL.createObjectURL(new Blob([exportText],{type:'text/plain;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='briefready-project-brief.txt';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);notify('Brief downloaded.');
  }
  function copyChecklist(){
    if(!a)return;
    const records=a.deliverables.map(d=>'- ['+(d.done?'x':' ')+'] '+d.title+(d.title!==d.original?' (Manually edited, not revalidated)':''));
    for(const r of a.requirements){
      if(r.status==='confirmed'&&r.category==='Exclusions')records.push('Excluded · '+r.quote);
      else if(r.status!=='confirmed'&&!a.questions.some(q=>q.id===r.id&&q.reviewed))records.push('To be confirmed · '+r.title);
    }
    void copy(records.join('\n'));
  }

  const offlineHome=!server.checking&&!server.workspace&&!page;
  if(server.checking&&!page)return <main className="frame quick-main" role="status">Opening BriefReady…</main>;
  if(offlineHome||page==='#business'||page==='#judge'){
    return <iframe title="Business workspace" className="business-frame" key={page} srcDoc={businessPage}
      onLoad={event=>openBusiness(event.currentTarget.contentDocument,page==='#judge')}/>;
  }
  return <>
    <a className="skip-link" href="#workspace">Skip to workspace</a>
    <header className="masthead"><div className="frame masthead-inner">
      <button className="wordmark" onClick={()=>route('request',true)} aria-label="BriefReady home">
        <span className="brand-fold" aria-hidden="true"/>BriefReady
      </button>
      <nav className="mode-nav" aria-label="Workspaces">
        <button aria-current="page" onClick={()=>route('request',true)}><Zap/>Quick Analyse</button>
        <a href={server.workspace?'/business':'#business'}><PanelsTopLeft/>Business Workspace</a>
      </nav>
      <button className="button quiet help-button" onClick={help}><CircleHelp/> Help</button>
    </div></header>
    <main id="workspace" className="frame quick-main" tabIndex={-1} ref={main}>
      {!server.checking && state.route==='request' && <aside className="demo-entry">
        <span>Explore a sample project from client request to delivery. No sign-in needed.</span>
        <a className="button secondary" href={server.workspace?'/judge':'#judge'}>Open judge demo <ArrowRight/></a>
      </aside>}
      {(state.route==='request'||!a)?<RequestPage state={state} stage={stage} error={error} external={server.ai} onText={request=>{patch({request});setError('');}}
        onLanguage={language=>patch({language})} onSubmit={submit} onOffline={()=>startAnalysis('offline')} onExample={example} onClear={()=>confirm('Clear request','Clear the request field? Existing analysis stays available.',()=>{patch({request:''});setError('');})} onResults={()=>route('requirements',true)}/>:
        <>
          <div className="actions">
            <button className="button quiet back" onClick={()=>route('request',true)}><ArrowLeft/> Client request</button>
            <button className="button quiet back" onClick={()=>confirm('Start a new project','Clear this browser’s request, analysis, draft and checklist?',()=>reset(true))}><Plus/> New project</button>
          </div>
          <header className="result-heading"><div><h1>{a.title}</h1><p className="muted">{a.mode}</p></div>
            <div className="actions">
              {state.route!=='brief'&&<button className="button primary" onClick={()=>route('brief',true)}>View &amp; Edit Draft Brief <ArrowRight/></button>}
              {state.route!=='impact'&&<button className="button secondary" onClick={()=>route('impact',true)}><GitCompare/> Explore Decision Impact</button>}
            </div>
          </header>
          <div className="summary-strip" aria-label="Analysis summary">
            {statuses.map(s=><StatusBadge kind={s} key={s}>{s[0].toUpperCase()+s.slice(1)} <span className="font-mono">{a.requirements.filter(r=>r.status===s).length}</span></StatusBadge>)}
          </div>
          {a.warnings?.length>0&&<p className="notice">{a.warnings.join(' ')}</p>}
          <Tabs active={state.route} onSelect={tab=>route(tab)}/>
          <div className="result-content" id={'panel-'+state.route} role="tabpanel" aria-labelledby={'tab-'+state.route} tabIndex={0}>
            {state.route==='requirements'&&<RequirementsPage analysis={a} filter={filter} selected={selection} onFilter={setFilter}
              onEvidence={requirement=>setSelection(current=>({requirement,version:(current?.version??0)+1}))}
              onCopy={()=>void copy(a.requirements.map(r=>r.status+' · '+r.title+(r.quote?'\nSource: '+r.quote:'')).join('\n\n'))}/>}
            {state.route==='impact'&&<ImpactPage analysis={a} onQuestions={()=>route('questions',true)}/>}
            {state.route==='questions'&&<QuestionsPage analysis={a} onChange={(id,change)=>updateAnalysis(current=>({...current,questions:current.questions.map(q=>q.id===id?{...q,...change}:q)}))}
              onCopy={value=>void copy(value)} onCopyAll={value=>void copy(value)} onBrief={()=>route('brief',true)}
              onDelete={q=>confirm('Delete question','Remove this question and its recorded response?',()=>updateAnalysis(current=>({...current,questions:current.questions.filter(item=>item.id!==q.id)})))}/>}
            {state.route==='brief'&&<BriefPage analysis={a} text={brief} edited={state.brief!==null} onText={value=>patch({brief:value===generated?null:value})}
              onRestore={()=>confirm('Reset to original','Replace the edited text with the generated draft?',()=>patch({brief:null}))} onCopy={()=>void copy(exportText)} onDownload={download}
              onItem={(id,change)=>updateAnalysis(current=>({...current,deliverables:current.deliverables.map(d=>d.id===id?{...d,...change}:d)}))} onCopyChecklist={copyChecklist}/>}
          </div>
        </>}
      {!storageAvailable&&<p className="notice" role="status">Browser storage is unavailable. Copy or download the brief before closing this page.</p>}
    </main>
    <dialog ref={dialog} className="quick-modal" aria-labelledby="modal-title" onClose={()=>setDialogContent(null)}>
      {dialogContent&&<><h2 id="modal-title">{dialogContent.title}</h2>{dialogContent.body}</>}
    </dialog>
    <Toast message={message}/>
  </>;
}

createRoot(document.getElementById('root')!).render(<App/>);
