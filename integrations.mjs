import {createHash,createHmac,timingSafeEqual,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {importMessages} from './intake.mjs';
import {gmailSending,gmailSendScope} from './gateway.mjs';

const env=process.env;
const validOrigin=value=>{try{const u=new URL(value);return u.protocol==='https:'&&u.origin===value?u.origin:'';}catch{return '';}};
const origin=validOrigin(env.BRIEFREADY_PUBLIC_ORIGIN);
const key=/^[a-f\d]{64}$/i.test(env.BRIEFREADY_INTEGRATION_KEY||'')?Buffer.from(env.BRIEFREADY_INTEGRATION_KEY,'hex'):null;
const googleConfigured=Boolean(origin&&key&&env.GMAIL_CLIENT_ID&&env.GMAIL_CLIENT_SECRET);
const validAccountId=value=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value||'');
const emailConfigured=Boolean(env.BRIEFREADY_INBOUND_EMAIL&&env.BRIEFREADY_EMAIL_OWNER&&validAccountId(env.BRIEFREADY_EMAIL_OWNER_ID)&&env.BRIEFREADY_EMAIL_SECRET?.length>=32);
const metaConfigured=Boolean(env.WHATSAPP_APP_SECRET&&env.WHATSAPP_VERIFY_TOKEN?.length>=16&&env.WHATSAPP_PHONE_ID&&env.WHATSAPP_OWNER&&validAccountId(env.WHATSAPP_OWNER_ID));
export const integrationFlags={gmail:googleConfigured,email:emailConfigured,whatsapp:metaConfigured};
const googleScope='https://www.googleapis.com/auth/gmail.readonly';
const callback=()=>origin+'/api/work/gmail/callback';
export const sha=value=>createHash('sha256').update(value).digest('hex');
const fail=(status,message)=>Object.assign(Error(message),{status});
const sessionError=()=>fail(401,'Reconnect Gmail from Integrations.');
const safeEqual=(a,b)=>{
  const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));
  return x.length===y.length&&timingSafeEqual(x,y);
};
export const verifyHmac=(secret,body,signature)=>safeEqual('sha256='+createHmac('sha256',secret).update(body).digest('hex'),signature);
export function seal(value,owner) {
  if(!key)throw fail(503,'Gmail configuration is incomplete.');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(owner));
  return [iv,Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]),cipher.getAuthTag()].map(x=>x.toString('base64url')).join('.');
}
export function unseal(value,owner) {
  if(!key)throw fail(503,'Gmail configuration is incomplete.');
  try{
    const [iv,encrypted,tag]=value.split('.').map(x=>Buffer.from(x,'base64url'));
    const cipher=createDecipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(Buffer.from(owner));cipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([cipher.update(encrypted),cipher.final()]).toString());
  }catch{throw sessionError();}
}
export function googleStart(state,verifier,send=false){
  if(!googleConfigured)throw fail(503,'Gmail OAuth is unavailable. Import an .eml file instead.');
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search=new URLSearchParams({client_id:env.GMAIL_CLIENT_ID,redirect_uri:callback(),response_type:'code',scope:send&&gmailSending?googleScope+' '+gmailSendScope:googleScope,
    state,access_type:'offline',prompt:'consent',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
  return url.toString();
}
async function googleToken(parameters){
  if(!googleConfigured)throw fail(503,'Gmail OAuth is unavailable.');
  let response;
  try{response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:env.GMAIL_CLIENT_ID,client_secret:env.GMAIL_CLIENT_SECRET,...parameters}),signal:AbortSignal.timeout(9000)});}
  catch{throw fail(502,'Gmail could not be reached. Try again.');}
  if(!response.ok)throw response.status===400||response.status===401?sessionError():fail(502,'Google could not refresh the connection.');
  const d=await response.json();
  if(typeof d.access_token!=='string'||(d.scope&&!d.scope.split(' ').includes(googleScope)))throw sessionError();
  return {access:d.access_token,refresh:d.refresh_token||parameters.refresh_token||'',send:Boolean(d.scope?.split(' ').includes(gmailSendScope)),expires:Date.now()+Number(d.expires_in||300)*1000};
}
export function exchangeGoogle(code,verifier){return googleToken({code,code_verifier:verifier,redirect_uri:callback(),grant_type:'authorization_code'});}
export async function freshGoogle(connection){
  if(connection.expires>Date.now()+60000)return connection;
  if(!connection.refresh)throw sessionError();
  const refreshed=await googleToken({refresh_token:connection.refresh,grant_type:'refresh_token'});
  return {...refreshed,email:connection.email,send:connection.send&&refreshed.send};
}
export async function revokeGoogle(connection){
  const value=connection.refresh||connection.access;
  if(!value)return;
  try{
    const r=await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',body:new URLSearchParams({token:value}),signal:AbortSignal.timeout(6000)});
    if(!r.ok&&r.status!==400)throw Error('Google could not revoke this token.');
  }catch{throw fail(502,'Google could not be reached to revoke access. Try again or revoke the grant from your Google account.');}
}
async function gmail(access,path,query){
  const url=new URL('https://gmail.googleapis.com/gmail/v1/users/me/'+path);
  url.search=new URLSearchParams(query);
  let res;
  try{res=await fetch(url,{headers:{Authorization:'Bearer '+access},signal:AbortSignal.timeout(11000)});}
  catch{throw fail(502,'Gmail could not be reached. Try again.');}
  if(!res.ok)throw res.status===401||res.status===403?sessionError():
    Object.assign(fail(502,'Gmail could not read the requested messages.'),{providerStatus:res.status});
  return res.json();
}
const safeId=value=>typeof value==='string'&&/^[\w-]{1,100}$/.test(value);
export async function gmailLabels(connection){
  const result=await gmail(connection.access,'labels');
  return (result.labels||[]).filter(label=>label.type==='user'&&safeId(label.id)&&typeof label.name==='string')
    .map(({id,name})=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name));
}
export async function gmailLabelPage(connection,labelId,pageToken){
  const result=await gmail(connection.access,'messages',{labelIds:labelId,maxResults:12,...(pageToken?{pageToken}:{})});
  return {ids:(result.messages||[]).map(m=>m.id).filter(safeId).slice(0,12),next:result.nextPageToken||''};
}
export async function gmailSearch(connection,query){
  if(typeof query!=='string'||!query.trim()||query.length>240)throw fail(400,'Enter a Gmail search or label to limit the messages you review.');
  const result=await gmail(connection.access,'messages',{q:query,maxResults:12});
  return Promise.all((result.messages||[]).filter(m=>safeId(m.id)).slice(0,12).map(async m=>{
    const x=await gmail(connection.access,'messages/'+m.id,[['format','metadata'],['metadataHeaders','From'],['metadataHeaders','Subject'],['metadataHeaders','Date']]);
    const find=n=>x.payload?.headers?.find(h=>h.name.toLowerCase()===n)?.value||'';
    return {id:m.id,threadId:m.threadId,subject:find('subject')||'Untitled email',sender:find('from'),date:find('date')};
  }));
}
export async function gmailImport(connection,ids,labelId){
  if(!Array.isArray(ids)||ids.length<1||ids.length>12||ids.some(id=>!safeId(id)))throw fail(400,'Select between 1 and 12 Gmail messages.');
  return (await Promise.all([...new Set(ids)].map(async id=>{
    let message;
    try{message=await gmail(connection.access,'messages/'+id,{format:'raw'});}
    catch(error){
      if(labelId&&error.providerStatus===404)return {unavailable:true};
      throw error;
    }
    if(labelId&&!message.labelIds?.includes(labelId))return {unavailable:true};
    if(typeof message.raw!=='string'||message.raw.length>470000)return {skipped:true};
    try{return {...importMessages('eml',Buffer.from(message.raw,'base64url').toString('utf8'))[0],source:'Gmail',account:connection.email,threadId:message.threadId,providerId:id,internalDate:message.internalDate};}
    catch{return {skipped:true};}
  })));
}
export function whatsappChallenge(url){
  if(!metaConfigured)throw fail(503,'WhatsApp webhook is unconfigured.');
  const challenge=url.searchParams.get('hub.challenge');
  if(url.searchParams.get('hub.mode')!=='subscribe'||!safeEqual(url.searchParams.get('hub.verify_token'),env.WHATSAPP_VERIFY_TOKEN)||!/^\d{1,100}$/.test(challenge||''))throw fail(403,'Verification failed.');
  return challenge;
}
export function receiveWebhook(channel,body,headers) {
  const isMeta=channel==='whatsapp';
  const configured=isMeta?metaConfigured:emailConfigured;
  if(!configured)throw fail(503,'This webhook is unconfigured.');
  const timestamp=headers['x-briefready-timestamp'];
  const signed=isMeta?body:Buffer.concat([Buffer.from(String(timestamp||'')+'.'),body]);
  if((!isMeta&&(!/^\d{10}$/.test(timestamp||'')||Math.abs(Date.now()/1000-Number(timestamp))>300))||
    !verifyHmac(isMeta?env.WHATSAPP_APP_SECRET:env.BRIEFREADY_EMAIL_SECRET,signed,headers[isMeta?'x-hub-signature-256':'x-briefready-signature']))
    throw fail(401,'Webhook signature verification failed.');
  let payload;
  try{payload=JSON.parse(body.toString('utf8'));}catch{throw fail(400,'Invalid webhook input.');}
  if(!isMeta){
    if(typeof payload?.recipient!=='string'||payload.recipient.trim().toLowerCase()!==env.BRIEFREADY_INBOUND_EMAIL.toLowerCase())throw fail(403,'The email recipient is not configured.');
    try{return {owner:env.BRIEFREADY_EMAIL_OWNER,ownerId:env.BRIEFREADY_EMAIL_OWNER_ID,messages:importMessages('eml',payload.eml).map(x=>({...x,source:'Forwarded email'}))};}
    catch(err){throw fail(400,err.message);}
  }
  const messages=[],statuses=[];
  for(const entry of Array.isArray(payload?.entry)?payload.entry:[]){
    for(const change of Array.isArray(entry?.changes)?entry.changes:[]){
      const v=change.value;
      if(change.field!=='messages'||v?.metadata?.phone_number_id!==env.WHATSAPP_PHONE_ID)continue;
      for(const s of Array.isArray(v.statuses)?v.statuses:[]){
        if(typeof s.id==='string'&&['sent','delivered','read','failed'].includes(s.status))statuses.push({id:s.id,status:s.status});
      }
      for(const m of Array.isArray(v.messages)?v.messages:[]){
        if(m?.type!=='text'||typeof m.text?.body!=='string'||!m.text.body.trim()||m.text.body.length>20000||
          typeof m.id!=='string'||m.id.length>300||!/^\d{5,25}$/.test(m.from||''))continue;
        const contact=(Array.isArray(v.contacts)?v.contacts:[]).find(c=>c.wa_id===m.from);
        const time=Number(m.timestamp)*1000;
        messages.push({key:sha('whatsapp:'+m.id),source:'WhatsApp Business',sender:String(contact?.profile?.name||m.from).slice(0,120),
          time:Number.isFinite(time)&&time>0&&time<=8640000000000000?new Date(time).toISOString():'',subject:'WhatsApp conversation',
          body:m.text.body,threadId:m.from,externalId:m.id,providerId:m.id,account:env.WHATSAPP_PHONE_ID});
      }
    }
  }
  if(messages.length>250)throw fail(400,'The notification contains too many messages.');
  return {owner:env.WHATSAPP_OWNER,ownerId:env.WHATSAPP_OWNER_ID,messages,statuses};
}
