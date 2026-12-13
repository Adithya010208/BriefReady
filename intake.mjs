import {createHash} from 'node:crypto';
import {parseWhatsApp} from './dist/lifecycle.mjs';

const headerValue=(headers,name)=>headers.get(name)||'';
const unfold=s=>s.replace(/\r?\n[ \t]+/g,' ');
function decodeBytes(bytes,charset='utf-8') {
  try{return new TextDecoder(charset).decode(bytes);}catch{return new TextDecoder().decode(bytes);}
}
function quotedPrintable(text) {
  return Buffer.from(text.replace(/=\r?\n/g,'').replace(/=([a-f\d]{2})/gi,(_,c)=>String.fromCharCode(parseInt(c,16))),'latin1');
}
const decodeHeader=s=>s.replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,(_,charset,mode,data)=>
  decodeBytes(mode.toLowerCase()==='b'?Buffer.from(data,'base64'):quotedPrintable(data.replaceAll('_',' ')),charset));
function splitMime(raw) {
  const separator=/\r?\n\r?\n/.exec(raw);
  if (!separator) throw Error('The email file is missing its body separator.');
  const head=raw.slice(0,separator.index), body=raw.slice(separator.index+separator[0].length);
  const headers=new Map();
  for(const line of unfold(head).split(/\r?\n/)) {
    const i=line.indexOf(':');
    if(i>0)headers.set(line.slice(0,i).toLowerCase(),line.slice(i+1).trim());
  }
  return {headers,body};
}
function plainParts({headers,body},depth=0) {
  if(depth>8) return [];
  const media=headers.get('content-type')||'text/plain; charset=utf-8';
  if(/^multipart\//i.test(media)){
    const b=/boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(media);
    if(!b)return [];
    const delimiter='--'+(b[1]||b[2]), chunks=[];let segment=null;
    for(const line of body.split(/\r?\n/)){
      if(line.trimEnd()===delimiter||line.trimEnd()===delimiter+'--'){
        if(segment)chunks.push(segment.join('\n'));
        if(line.trimEnd().endsWith(delimiter+'--'))break;
        segment=[];
      }else if(segment)segment.push(line);
    }
    return chunks.slice(0,50).flatMap(chunk=>{try{return plainParts(splitMime(chunk),depth+1);}catch{return [];}});
  }
  if(!/^text\/plain\b/i.test(media)||/^attachment\b/i.test(headers.get('content-disposition')||''))return [];
  const charset=/charset\s*=\s*"?([^";\s]+)/i.exec(media)?.[1];
  const encoding=(headers.get('content-transfer-encoding')||'').toLowerCase();
  if(encoding==='base64')return [decodeBytes(Buffer.from(body,'base64'),charset)];
  if(encoding==='quoted-printable')return [decodeBytes(quotedPrintable(body),charset)];
  return [body];
}
export function parseEmail(raw) {
  const parts=splitMime(raw);
  const h=key=>decodeHeader(headerValue(parts.headers,key));
  const body=plainParts(parts).join('\n\n').trim();
  if(!body)throw Error('This email has no readable plain-text message. Paste the relevant message into Manual intake.');
  const date=h('date'), instant=Date.parse(date);
  const attachments=Array.from(raw.matchAll(/^Content-Disposition:\s*attachment[^\r\n]*?filename="?([^"\r\n;]+)/gim),
    m=>({name:decodeHeader(m[1]).slice(0,180)})).slice(0,30);
  return [{source:'Email file',attachments,sender:h('from')||'Unknown sender',subject:h('subject')||'Untitled email',
    time:Number.isFinite(instant)?new Date(instant).toISOString():date,body,
    externalId:h('message-id'),references:[h('in-reply-to'),h('references')].filter(Boolean).join(' ')}];
}
export function importMessages(kind,raw) {
  if(typeof raw!=='string'||!raw.trim()||raw.length>350000)throw Error('Provide a file or message up to 350,000 characters.');
  if(!['eml','whatsapp','manual','text'].includes(kind))throw Error('Select a supported intake method.');
  const messages=kind==='eml'?parseEmail(raw):kind==='whatsapp'?parseWhatsApp(raw):[{
    source:kind==='text'?'Text file':'Manual',sender:'',subject:kind==='text'?'Plain text enquiry':'Manual intake',time:'',body:raw
  }];
  if(messages.length>250||messages.some(m=>m.body.length>20000))throw Error('Import up to 250 messages with at most 20,000 characters in each message.');
  return messages.map(m=>{
    const identity=['Manual','Text file'].includes(m.source)
      ? ['Manual','','',m.body.trim()]
      : m.externalId?[m.source,m.externalId]:[m.source,m.sender,m.time,m.body];
    return {...m,key:createHash('sha256').update(JSON.stringify(identity)).digest('hex')};
  });
}
