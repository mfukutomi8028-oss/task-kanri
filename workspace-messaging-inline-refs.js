// Versioned plain-text codec for inline business references. The stored
// message schema is unchanged: body + authorized room/type/recordId refs.
// A marker identifies the type and exact encoded record ID, not an array
// position. It can only resolve to an existing validated reference.
import {validateMessageInput} from './workspace-messaging-core.js';

const PREFIX='\uff3b\u696d\u52d9\u30ea\u30f3\u30af\u5f62\u5f0f:1\uff3d\n';
const OPEN='\uff3b\u696d\u52d9\u30ea\u30f3\u30af:';
const CLOSE='\uff3d';
const MISSING='\u53c2\u7167\u3067\u304d\u306a\u3044\u696d\u52d9\u30c7\u30fc\u30bf';
const LINK_LABEL='\uff3b\u696d\u52d9\u30ea\u30f3\u30af\uff3d';
const MAX_BODY=6000;
const textPart=text=>({type:'text',text});
const refPart=index=>({type:'reference',index});
const escapeText=value=>value.replace(/\\/g,'\\\\').replace(/\uff3b/g,'\\\uff3b');
const marker=ref=>OPEN+ref.type+':'+encodeURIComponent(ref.recordId)+CLOSE;
function checkedRefs(refs){
  const normalized=validateMessageInput({body:'reference',refs}).refs;
  if(normalized.some(ref=>ref.roomId!==normalized[0]?.roomId))throw new TypeError('Cross-room reference');
  return normalized;
}
function checkBody(body){
  if(typeof body!=='string'||body.length>MAX_BODY||body.includes('\u0000'))throw new TypeError('Invalid inline message body');
  return body;
}

// Drafts may be empty; final sending still uses the original payload validator.
export function encodeInlineBody(parts,refs=[]){
  if(!Array.isArray(parts))throw new TypeError('Invalid inline message parts');
  const valid=checkedRefs(refs);
  let hasLinks=false,plain='';
  const chunks=[];
  for(const part of parts){
    if(part?.type==='text'&&typeof part.text==='string'){
      checkBody(part.text);plain+=part.text;chunks.push(escapeText(part.text));
    }else if(part?.type==='reference'&&Number.isInteger(part.index)&&part.index>=0&&part.index<valid.length){
      hasLinks=true;chunks.push(marker(valid[part.index]));
    }else throw new TypeError('Invalid inline message part');
  }
  if(!hasLinks&&!plain.startsWith(PREFIX))return checkBody(plain);
  return checkBody(PREFIX+chunks.join(''));
}

// Older messages without the reserved prefix remain literal. Within a
// structured body, escaped opening brackets/backslashes remain ordinary text.
// Unknown reference identities are inert and never interpreted as URLs.
export function decodeInlineBody(body,refs=[]){
  if(typeof body!=='string')return [];
  if(body.length>MAX_BODY||!body.startsWith(PREFIX))return [textPart(body)];
  const indices=new Map();
  try{
    checkedRefs(refs).forEach((ref,index)=>{const token=marker(ref);if(!indices.has(token))indices.set(token,index);});
  }catch(_){indices.clear();}
  const parts=[];
  let buffer='';
  const flush=()=>{if(buffer){parts.push(textPart(buffer));buffer='';}};
  for(let i=PREFIX.length;i<body.length;){
    const char=body[i];
    if(char==='\\'&&(body[i+1]==='\\'||body[i+1]==='\uff3b')){buffer+=body[i+1];i+=2;continue;}
    if(body.startsWith(OPEN,i)){
      const end=body.indexOf(CLOSE,i+OPEN.length);
      if(end!==-1){
        const token=body.slice(i,end+1),key=body.slice(i+OPEN.length,end);
        if(indices.has(token)){flush();parts.push(refPart(indices.get(token)));i=end+1;continue;}
        if(/^(task|schedule|memo):[^\uff3b\uff3d\\]+$/.test(key)){buffer+=MISSING;i=end+1;continue;}
      }
    }
    buffer+=char;i++;
  }
  flush();
  return parts.length?parts:[textPart('')];
}

// For list/quote/notification display, use only neutral labels until the
// existing resolver has checked permission to display a record title.
export function inlineBodyPreview(body,refs=[]){
  return decodeInlineBody(body,refs).map(part=>part.type==='reference'?LINK_LABEL:part.text).join('');
}
