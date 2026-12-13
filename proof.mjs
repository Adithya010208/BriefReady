import {fork} from 'node:child_process';
export * from './checks.mjs';
// Only a build enum, method and synthetic integer subtotals cross the process boundary.
export function observe(spec){
  return new Promise((resolve,reject)=>{
    const env={};
    for(const key of ['SystemRoot','TEMP','TMP','PATH','HOME','LOCALAPPDATA','USERPROFILE','BRIEFREADY_CHROME'])
      if(process.env[key])env[key]=process.env[key];
    const child=fork(new URL('./runner.mjs',import.meta.url),[],{env,execArgv:['--max-old-space-size=160'],stdio:['ignore','ignore','ignore','ipc'],windowsHide:true});
    const timer=setTimeout(()=>child.kill(),25000);
    let result;
    child.on('message',data=>{result=data;});
    child.once('error',reject);
    child.once('exit',()=>{
      clearTimeout(timer);
      if(!Array.isArray(result)||result.length!==spec.cases.length)return reject(Error('Checkout runner unavailable'));
      resolve(spec.cases.map((c,i)=>{
        const actual=result[i];
        const status=actual.status===200&&actual.delivery===c.expected?'Passed':'Failed';
        return {...c,actual,status};
      }));
    });
    child.send({method:spec.method,build:spec.build,inputs:spec.cases.map(c=>c.input)});
  });
}
