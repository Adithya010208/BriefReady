import {createRemoteJWKSet,jwtVerify} from 'jose';
import {createHash} from 'node:crypto';

const env=process.env;
const googleKeys=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const failure=(status,message)=>Object.assign(Error(message),{status});
export const pushEnabled=Boolean(env.GMAIL_PUBSUB_TOPIC&&env.GMAIL_PUSH_SERVICE_ACCOUNT&&env.GMAIL_PUSH_SUBSCRIPTION&&env.BRIEFREADY_PUBLIC_ORIGIN);
export const gmailSending=env.BRIEFREADY_GMAIL_SEND==='1';
export const metaSending=Boolean(env.WHATSAPP_ACCESS_TOKEN&&/^v\d+\.\d+$/.test(env.WHATSAPP_GRAPH_VERSION||''));
export const gmailSendScope='https://www.googleapis.com/auth/gmail.send';

export async function notification(headers,body){
  if(!pushEnabled)throw failure(503,'Push disabled.');
  try{
    const token=headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    const {payload}=await jwtVerify(token,googleKeys,{algorithms:['RS256'],issuer:['accounts.google.com','https://accounts.google.com'],
      audience:env.BRIEFREADY_PUBLIC_ORIGIN+'/api/hooks/gmail',requiredClaims:['exp','iat']});
    if(payload.email!==env.GMAIL_PUSH_SERVICE_ACCOUNT||payload.email_verified!==true||body.subscription!==env.GMAIL_PUSH_SUBSCRIPTION)throw Error();
    const event=JSON.parse(Buffer.from(body.message.data,'base64').toString());
    if(typeof event.emailAddress!=='string'||!/^\d+$/.test(event.historyId))throw Error();
    return event.emailAddress.toLowerCase();
  }catch{throw failure(401,'Invalid Gmail notification.');}
}

async function google(connection,path,body){
  const response=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/'+path,{
    method:body?'POST':'GET',headers:{Authorization:'Bearer '+connection.access,'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(9000),redirect:'error'
  });
  if(!response.ok)throw Object.assign(failure(response.status===401?401:502,'Gmail request failed.'),{providerStatus:response.status});
  return response.json();
}

export async function identify(connection){
  const profile=await google(connection,'profile');
  if(!profile.emailAddress)throw failure(502,'Gmail account unavailable.');
  return profile.emailAddress.toLowerCase();
}
export async function watch(connection,label){
  const result=await google(connection,'watch',{topicName:env.GMAIL_PUBSUB_TOPIC,labelIds:[label],labelFilterBehavior:'include'});
  if(!result.historyId||!Number(result.expiration))throw failure(502,'Invalid watch response.');
  return result;
}
export async function changes(connection,label,cursor,page){
  const params=new URLSearchParams({startHistoryId:cursor,labelId:label,maxResults:10});
  if(page)params.set('pageToken',page);
  params.append('historyTypes','messageAdded');
  params.append('historyTypes','labelAdded');
  const result=await google(connection,'history?'+params);
  const ids=new Set();
  for(const entry of result.history||[]){
    for(const item of [...entry.messagesAdded||[],...entry.labelsAdded||[]]){
      if(item.message?.id)ids.add(item.message.id);
    }
  }
  return {ids:[...ids],next:result.nextPageToken||'',cursor:result.historyId};
}

export function recipient(message){
  if(message.source==='WhatsApp Business')return message.threadId;
  if(message.source!=='Gmail')return '';
  const match=/^(?:[^<>\r\n]*<([^<>\s]+)>|([^\s<>]+))$/.exec(message.sender.trim());
  const address=match?.[1]||match?.[2]||'';
  return /^[a-z0-9_.+-]+@[a-z0-9.-]+\.[a-z]+$/i.test(address)?address:'';
}
export async function sendReply(message,text,connection){
  const to=recipient(message);
  if(!to)throw failure(422,'No verified recipient address.');
  if(message.source==='Gmail'){
    if(!gmailSending||!connection?.send||!connection.email||message.account!==connection.email)throw failure(409,'Reconnect the original Gmail account with sending enabled.');
    const subject='=?UTF-8?B?'+Buffer.from(message.subject.replace(/[\r\n]/g,' ')).toString('base64')+'?=';
    const replyId=/^<[^<>\s]+>$/.test(message.externalId)?message.externalId:'';
    const headers=['To: '+to,'Subject: '+subject,'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64'];
    if(replyId)headers.push('In-Reply-To: '+replyId,'References: '+replyId);
    const raw=Buffer.from(headers.join('\r\n')+'\r\n\r\n'+Buffer.from(text).toString('base64').match(/.{1,76}/g).join('\r\n')).toString('base64url');
    return (await google(connection,'messages/send',{threadId:message.threadId,raw})).id;
  }
  const age=Date.now()-Date.parse(message.time);
  if(!metaSending||message.source!=='WhatsApp Business'||message.account!==env.WHATSAPP_PHONE_ID||!(age>=0&&age<86400000))
    throw failure(409,'Free-form messaging unavailable. Use an approved template in WhatsApp Business.');
  const response=await fetch('https://graph.facebook.com/'+env.WHATSAPP_GRAPH_VERSION+'/'+encodeURIComponent(env.WHATSAPP_PHONE_ID)+'/messages',{
    method:'POST',headers:{Authorization:'Bearer '+env.WHATSAPP_ACCESS_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({messaging_product:'whatsapp',to,type:'text',text:{body:text}}),signal:AbortSignal.timeout(9000),redirect:'error'
  });
  if(!response.ok)throw failure(502,'WhatsApp rejected this message.');
  return (await response.json()).messages?.[0]?.id;
}
export const messageDigest=text=>createHash('sha256').update(text).digest('hex');
