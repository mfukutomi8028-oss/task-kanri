// Versioned plain-text codec for inline business references. The stored
// message schema is unchanged: body + authorized room/type/recordId refs.
// A marker identifies the type and exact encoded record ID, not an array
// position. It can only resolve to an existing validated reference.
import {isMessagingRoomId,validateMessageInput} from './workspace-messaging-core.js';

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


// Canonical in-memory editor model. A reference occupies one indivisible
// unit; text uses DOM-compatible UTF-16 offsets. Legacy attachment references
// stay independent until explicitly inserted in the body.
const identityOf=ref=>JSON.stringify([ref.roomId,ref.type,ref.recordId]);
const atom=ref=>({type:'reference',ref});
const partLength=part=>part.type==='text'?part.text.length:1;
function canonicalDraft(draft,roomId){
  if(!isMessagingRoomId(roomId)||!Array.isArray(draft?.parts)||!Array.isArray(draft?.legacyRefs))throw new TypeError('Invalid inline draft');
  const refs=[],seen=new Map(),parts=[],legacyRefs=[],legacySeen=new Set();
  function normalizeRef(ref){
    const value=checkedRefs([ref])[0];
    if(value.roomId!==roomId)throw new TypeError('Cross-room draft reference');
    const identity=identityOf(value);
    if(!seen.has(identity)){if(refs.length>=20)throw new TypeError('Too many references');seen.set(identity,refs.length);refs.push(value);}
    return refs[seen.get(identity)];
  }
  for(const part of draft.parts){
    if(part?.type==='text'){
      const value=checkBody(part.text);if(!value)continue;
      if(parts.at(-1)?.type==='text')parts.at(-1).text=checkBody(parts.at(-1).text+value);
      else parts.push(textPart(value));
    }else if(part?.type==='reference')parts.push(atom(normalizeRef(part.ref)));
    else throw new TypeError('Invalid inline draft part');
  }
  const used=new Set(seen.keys());
  for(const ref of draft.legacyRefs){
    const value=normalizeRef(ref),id=identityOf(value);
    if(!used.has(id)&&!legacySeen.has(id)){legacyRefs.push(value);legacySeen.add(id);}
  }
  return {draft:{parts,legacyRefs},refs,seen};
}

// Preserve text and stable reference identities when loading a stored draft.
// No record title or arbitrary DOM content is part of this model.
export function readInlineDraft({body,refs=[]}={}){
  checkBody(body);
  const valid=checkedRefs(refs),used=new Set();
  const parts=decodeInlineBody(body,valid).flatMap(part=>{
    if(part.type==='text')return part.text?[textPart(part.text)]:[];
    const value=valid[part.index];used.add(identityOf(value));return [atom(value)];
  });
  const legacyRefs=[],seen=new Set();
  for(const ref of valid){
    const id=identityOf(ref);
    if(!used.has(id)&&!seen.has(id)){legacyRefs.push(ref);seen.add(id);}
  }
  return {parts,legacyRefs};
}
function serializeCanonical({draft,refs,seen}){
  return {body:encodeInlineBody(draft.parts.map(part=>part.type==='text'?part:refPart(seen.get(identityOf(part.ref)))),refs),refs};
}
export function serializeInlineDraft(draft,roomId){
  return serializeCanonical(canonicalDraft(draft,roomId));
}
function splitParts(parts,offset){
  let remaining=offset;
  const left=[],right=[];
  for(const part of parts){
    const length=partLength(part);
    if(remaining===0){right.push(part);continue;}
    if(remaining>=length){left.push(part);remaining-=length;continue;}
    // Reference atoms cannot be split. Refuse an offset that would split a
    // surrogate pair instead of corrupting the surrounding text.
    if(part.type!=='text'||/[\uD800-\uDBFF]/.test(part.text[remaining-1])&&/[\uDC00-\uDFFF]/.test(part.text[remaining]))throw new TypeError('Invalid caret boundary');
    left.push(textPart(part.text.slice(0,remaining)));
    right.push(textPart(part.text.slice(remaining)));
    remaining=0;
  }
  if(remaining!==0)throw new TypeError('Invalid caret range');
  return [left,right];
}

// The replacement is atomic: validate the entire resulting body and unique
// reference set before returning. On failure the caller retains its old draft.
export function replaceInlineDraftRange(draft,{start,end,insert=[]}={},roomId){
  const base=canonicalDraft(draft,roomId).draft;
  const length=base.parts.reduce((n,p)=>n+partLength(p),0);
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>length||!Array.isArray(insert))throw new TypeError('Invalid draft range');
  const [left,rest]=splitParts(base.parts,start);
  const [,right]=splitParts(rest,end-start);
  const replacement=canonicalDraft({parts:insert,legacyRefs:[]},roomId).draft.parts;
  const next=canonicalDraft({parts:[...left,...replacement,...right],legacyRefs:base.legacyRefs},roomId);
  const payload=serializeCanonical(next);
  return {draft:next.draft,payload,caret:start+replacement.reduce((n,p)=>n+partLength(p),0)};
}
