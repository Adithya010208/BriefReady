import {DatabaseSync,backup} from 'node:sqlite';
import {open,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';

const [destination,...extra]=process.argv.slice(2);
const source=process.env.BRIEFREADY_DB||'.data/briefready.db';
if(!destination||extra.length||source===':memory:'||resolve(destination)===resolve(source)){
  console.error('Set BRIEFREADY_DB to the workspace database and run node backup.mjs <new-backup-file>.');
  process.exitCode=1;
}else{
  let sourceDb,copy,reserved=false,verified=false;
  try{
    sourceDb=new DatabaseSync(source,{readOnly:true});
    const reservation=await open(destination,'wx',0o600);
    reserved=true;
    await reservation.close();
    await backup(sourceDb,destination);
    copy=new DatabaseSync(destination,{readOnly:true});
    const checks=copy.prepare('PRAGMA quick_check').all();
    const projects=copy.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='projects'").get();
    if(checks.length!==1||checks[0].quick_check!=='ok'||!projects)throw Error('The snapshot failed the workspace integrity check.');
    verified=true;
    console.log('BriefReady database backup saved and checked.');
  }catch(error){
    console.error(error.code==='EEXIST'?'Choose a new backup filename. The existing file was preserved.':error.message);
    process.exitCode=1;
  }finally{
    copy?.close();
    sourceDb?.close();
    if(reserved&&!verified)await unlink(destination).catch(()=>{});
  }
}
