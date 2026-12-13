import {observe} from './proof.mjs';

export function openJobs({db,tx,row,run,all}){
  const retention=Math.min(365,Math.max(1,Number(process.env.BRIEFREADY_PROOF_DAYS)||90));
  db.exec("UPDATE proof_jobs SET state='Queued' WHERE state='Running'");
  const history=project=>all('SELECT * FROM proof_jobs WHERE project=? ORDER BY rowid DESC LIMIT 30',project.id)
    .map(job=>{
      const spec=JSON.parse(job.spec);
      return {...spec,status:job.state,stale:spec.version!==project.baselines.at(-1)?.version||
        !project.acceptance.some(c=>c.id===spec.criterion&&c.approved&&!c.stale&&c.criteria===spec.criteria),
        results:JSON.parse(job.results),finished:job.finished,attempts:job.attempts};
    });
  function enqueue(owner,project,spec){
    const total=row('SELECT COUNT(*) AS n FROM proof_jobs WHERE owner=? AND created>?',owner,Date.now()-3600000);
    if(total.n>=24)throw Object.assign(Error('Verification limit reached. Try again later.'),{status:429});
    if(row("SELECT id FROM proof_jobs WHERE project=? AND state IN ('Running','Queued')",project.id))
      throw Object.assign(Error('A run is already scheduled for this project.'),{status:409});
    run('INSERT INTO proof_jobs(id,owner,project,spec,created) VALUES(?,?,?,?,?)',spec.id,owner,project.id,JSON.stringify(spec),Date.now());
  }
  let busy=false,active,lastSweep=0;
  async function execute(){
    if(Date.now()-lastSweep>3600000){
      run("DELETE FROM proof_jobs WHERE created<? AND state NOT IN ('Running','Queued')",Date.now()-retention*86400000);
      lastSweep=Date.now();
    }
    const job=tx(()=>{
      const next=row("SELECT * FROM proof_jobs WHERE state='Queued' AND due<=? ORDER BY due,created LIMIT 1",Date.now());
      if(next)run("UPDATE proof_jobs SET state='Running',attempts=attempts+1 WHERE id=?",next.id);
      return next;
    });
    if(!job)return;
    const spec=JSON.parse(job.spec);
    const current=row('SELECT data FROM projects WHERE owner=? AND id=?',job.owner,job.project);
    const project=current&&JSON.parse(current.data);
    if(!project||project.baselines.at(-1)?.version!==spec.version||
      !project.acceptance.some(c=>c.id===spec.criterion&&c.approved&&!c.stale&&c.criteria===spec.criteria)){
      run("UPDATE proof_jobs SET state='Blocked',finished=? WHERE id=?",Date.now(),job.id);
      return;
    }
    try{
      const results=await observe(spec);
      const status=results.every(test=>test.status==='Passed')?'Passed':'Failed';
      run('UPDATE proof_jobs SET state=?,results=?,finished=? WHERE id=?',status,JSON.stringify(results),Date.now(),job.id);
    }catch{
      if(job.attempts>=2)run("UPDATE proof_jobs SET state='Execution Error',finished=? WHERE id=?",Date.now(),job.id);
      else run("UPDATE proof_jobs SET state='Queued',due=? WHERE id=?",Date.now()+2000*2**job.attempts,job.id);
    }
  }
  const timer=setInterval(()=>{
    if(busy)return;
    busy=true;
    active=execute().catch(()=>console.error('Verification queue storage unavailable.')).finally(()=>{busy=false;});
  },600).unref();
  return {history,enqueue,close:()=>{clearInterval(timer);return active;}};
}
