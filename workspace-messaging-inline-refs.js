// Versioned plain-text codec for inline business references. The stored
// message schema is unchanged: body + authorized room/type/recordId refs.
// A marker identifies the type and exact encoded record ID, not an array
// position. It can only resolve to an existing validated reference.
import {isMessagingRoomId,isReferenceRoom,isSubRoomId,validateMessageInput} from './workspace-messaging-core.js';

const PREFIX='\uff3b\u696d\u52d9\u30ea\u30f3\u30af\u5f62\u5f0f:1\uff3d\n';
const OPEN='\uff3b\u696d\u52d9\u30ea\u30f3\u30af:';
const CLOSE='\uff3d';
const MISSING='\u53c2\u7167\u3067\u304d\u306a\u3044\u696d\u52d9\u30c7\u30fc\u30bf';
const LINK_LABEL='\uff3b\u696d\u52d9\u30ea\u30f3\u30af\uff3d';
const MAX_BODY=6000;
const RICH_PREFIX=PREFIX.replace(':1',':2'),FORMAT_OPEN='\uff3b\u66f8\u5f0f:';
export const MESSAGE_FORMAT_COLORS=Object.freeze(['red','blue','green','purple','amber']);
export const MESSAGE_FORMAT_SIZES=Object.freeze(['small','large','xlarge','xxlarge','huge','display']);
export const MESSAGE_FORMAT_FONTS=Object.freeze(['sans','serif','mono']);
export const MESSAGE_FORMAT_FLAGS=Object.freeze({bold:1,italic:2,underline:4,strike:8});
const markKeys=['flags','color','size','font'];
function validFlags(value){return Number.isInteger(value)&&value>=0&&value<=15;}
export function normalizeInlineMarks(value){
  if(value===undefined)return undefined;
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!markKeys.includes(key)))throw new TypeError('Invalid message marks');
  const {flags,color,size,font}=value;
  if(flags!==undefined&&!validFlags(flags)||color!==undefined&&!MESSAGE_FORMAT_COLORS.includes(color)||size!==undefined&&!MESSAGE_FORMAT_SIZES.includes(size)||font!==undefined&&!MESSAGE_FORMAT_FONTS.includes(font))throw new TypeError('Invalid message marks');
  const result={...(flags?{flags}:{}),...(color?{color}:{}),...(size?{size}:{}),...(font?{font}:{})};
  return Object.keys(result).length?result:undefined;
}
const sameMarks=(a,b)=>markKeys.every(key=>a?.[key]===b?.[key]);
const textPart=(text,marks)=>({type:'text',text,...(marks?{marks}:{})});
const styleToken=marks=>FORMAT_OPEN+[marks?.flags||0,marks?.color||'',marks?.size||'',marks?.font||''].join(',')+CLOSE;
function parseStyle(token){
  const values=token.split(',');
  if(values.length!==4||!/^(?:[0-9]|1[0-5])$/.test(values[0]))return null;
  const [flags,color,size,font]=values;
  try{return {marks:normalizeInlineMarks({flags:Number(flags),...(color?{color}:{}),...(size?{size}:{}),...(font?{font}:{})})};}
  catch(_){return null;}
}
const refPart=index=>({type:'reference',index});
const escapeText=value=>value.replace(/\\/g,'\\\\').replace(/\uff3b/g,'\\\uff3b');
const marker=ref=>OPEN+ref.type+':'+encodeURIComponent(ref.recordId)+CLOSE;
function checkedRefs(refs){
  const normalized=validateMessageInput({body:'reference',refs}).refs;
  // ほかの企業の記録と、印だけでは見分けられない組み合わせ（場所が違う同じ番号）は受け付けない。
  const companies=new Set(normalized.filter(ref=>!isSubRoomId(ref.roomId)).map(ref=>ref.roomId));
  if(companies.size>1||new Set(normalized.map(marker)).size<new Set(normalized.map(identityOf)).size)throw new TypeError('Cross-room reference');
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
  let hasLinks=false,hasMarks=false,plain='',activeMarks;
  const chunks=[];
  for(const part of parts){
    if(part?.type==='text'&&typeof part.text==='string'){
      checkBody(part.text);const marks=normalizeInlineMarks(part.marks);
      if(!part.text)continue;
      plain=checkBody(plain+part.text);
      if(marks)hasMarks=true;
      if(!sameMarks(activeMarks,marks)){chunks.push(styleToken(marks));activeMarks=marks;}
      chunks.push(escapeText(part.text));
    }else if(part?.type==='reference'&&Number.isInteger(part.index)&&part.index>=0&&part.index<valid.length){
      if(part.marks!==undefined)throw new TypeError('Reference cannot carry message marks');
      hasLinks=true;chunks.push(marker(valid[part.index]));
    }else throw new TypeError('Invalid inline message part');
  }
  if(!hasLinks&&!hasMarks&&!plain.startsWith(PREFIX)&&!plain.startsWith(RICH_PREFIX))return checkBody(plain);
  return checkBody((hasMarks?RICH_PREFIX:PREFIX)+chunks.join(''));
}

// Older messages without the reserved prefix remain literal. Within a
// structured body, escaped opening brackets/backslashes remain ordinary text.
// Unknown reference identities are inert and never interpreted as URLs.
export function decodeInlineBody(body,refs=[]){
  if(typeof body!=='string')return [];
  const rich=body.startsWith(RICH_PREFIX),prefix=rich?RICH_PREFIX:PREFIX;
  if(body.length>MAX_BODY||!body.startsWith(prefix))return [textPart(body)];
  const indices=new Map();
  try{
    checkedRefs(refs).forEach((ref,index)=>{const token=marker(ref);if(!indices.has(token))indices.set(token,index);});
  }catch(_){indices.clear();}
  const parts=[];
  let buffer='',marks;
  const flush=()=>{if(buffer){parts.push(textPart(buffer,marks));buffer='';}};
  for(let i=prefix.length;i<body.length;){
    const char=body[i];
    if(char==='\\'&&(body[i+1]==='\\'||body[i+1]==='\uff3b')){buffer+=body[i+1];i+=2;continue;}
    if(rich&&body.startsWith(FORMAT_OPEN,i)){
      const end=body.indexOf(CLOSE,i+FORMAT_OPEN.length);
      if(end!==-1){
        // Only the finite grammar can become style data. Unknown style tokens
        // are inert; reset the state and do not let malformed input inject CSS.
        const style=parseStyle(body.slice(i+FORMAT_OPEN.length,end));
        flush();marks=style?.marks;i=end+1;continue;
      }
    }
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
    if(!isReferenceRoom(value.roomId,roomId))throw new TypeError('Cross-room draft reference');
    const identity=identityOf(value);
    if(!seen.has(identity)){if(refs.length>=20)throw new TypeError('Too many references');seen.set(identity,refs.length);refs.push(value);}
    return refs[seen.get(identity)];
  }
  for(const part of draft.parts){
    if(part?.type==='text'){
      const value=checkBody(part.text),marks=normalizeInlineMarks(part.marks);if(!value)continue;
      if(parts.at(-1)?.type==='text'&&sameMarks(parts.at(-1).marks,marks))parts.at(-1).text=checkBody(parts.at(-1).text+value);
      else parts.push(textPart(value,marks));
    }else if(part?.type==='reference'&&part.marks===undefined)parts.push(atom(normalizeRef(part.ref)));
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
    if(part.type==='text')return part.text?[textPart(part.text,part.marks)]:[];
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
    left.push(textPart(part.text.slice(0,remaining),part.marks));
    right.push(textPart(part.text.slice(remaining),part.marks));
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


// Apply an explicit toolbar command to a nonempty text selection. References
// remain atomic and preserve their own authorized link appearance.
export function patchInlineMarks(prior,patch){
  if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!['flags','removeFlag','color','size','font','clear'].includes(key)))throw new TypeError('Invalid message format command');
  if(patch.clear!==undefined&&typeof patch.clear!=='boolean'||patch.flags!==undefined&&!validFlags(patch.flags)||patch.removeFlag!==undefined&&!validFlags(patch.removeFlag))throw new TypeError('Invalid message format command');
  const base=normalizeInlineMarks(prior)||{};
  const next={...base,flags:((base.flags||0)|(patch.flags||0))&~(patch.removeFlag||0)};
  for(const key of ['color','size','font']){
    if(patch[key]===null)delete next[key];
    else if(patch[key]!==undefined)next[key]=patch[key];
  }
  const normalized=normalizeInlineMarks(next);
  return patch.clear?undefined:normalized;
}
export function formatInlineDraftRange(draft,{start,end,patch}={},roomId){
  const base=canonicalDraft(draft,roomId).draft;
  const length=base.parts.reduce((n,p)=>n+partLength(p),0);
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>length)throw new TypeError('Invalid draft range');
  patchInlineMarks(undefined,patch);
  const [left,rest]=splitParts(base.parts,start),[selected,right]=splitParts(rest,end-start);
  const edited=selected.map(part=>part.type==='text'?textPart(part.text,patchInlineMarks(part.marks,patch)):part);
  const next=canonicalDraft({parts:[...left,...edited,...right],legacyRefs:base.legacyRefs},roomId);
  return {draft:next.draft,payload:serializeCanonical(next)};
}

// Paragraph prefixes are ordinary text, not HTML or a second storage format.
// Reference atoms occupy one unit, including while computing line boundaries.
function inlineLines(parts){
  const value=parts.map(p=>p.type==='text'?p.text:'\ufffc').join('');
  let start=0;
  return value.split('\n').map(line=>{
    const match=/^( *)(?:(\d{1,12})\. |([\u2022\u30fb] ?))?/.exec(line);
    const row={start,end:start+line.length,prefix:match[0],indent:match[1],kind:match[2]?'number':match[3]?'bullet':'plain',number:Number(match[2]||1),bullet:match[3]||'\u2022 ',content:line.slice(match[0].length)};
    start=row.end+1;return row;
  });
}
const linePrefix=row=>row.indent+(row.kind==='number'?row.number+'. ':row.kind==='bullet'?row.bullet:'');
function checkLineRange(parts,start,end){
  const length=parts.reduce((n,p)=>n+partLength(p),0);
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>length)throw new TypeError('Invalid paragraph range');
  splitParts(parts,start);splitParts(parts,end);
}
function applyLineEdits(base,edits,range,roomId){
  const sorted=edits.filter(e=>e.old!==e.text).sort((a,b)=>a.start-b.start);
  let parts=base.parts;
  // Work from the end so original positions stay valid. Validate and encode
  // only the final result: a rejected command must not partially edit a list.
  for(const edit of [...sorted].reverse()){
    const [left,rest]=splitParts(parts,edit.start),[,right]=splitParts(rest,edit.old.length);
    parts=[...left,...(edit.text?[textPart(edit.text,edit.marks)]:[]),...right];
  }
  const next=canonicalDraft({parts,legacyRefs:base.legacyRefs},roomId);
  const map=offset=>{
    let delta=0;
    for(const e of sorted){
      if(offset<e.start)break;
      if(offset<=e.start+e.old.length)return e.start+delta+e.text.length;
      delta+=e.text.length-e.old.length;
    }
    return offset+delta;
  };
  return {draft:next.draft,payload:serializeCanonical(next),range:{start:map(range.start),end:map(range.end)}};
}
function selectedInlineLines(rows,start,end){
  const first=rows.findIndex(row=>start<=row.end),last=rows.findIndex(row=>(end>start?end-1:end)<=row.end);
  return {first,last,selected:rows.slice(first,last+1)};
}
export function inlineDraftLineState(draft,{start,end}){
  const {selected}=selectedInlineLines(inlineLines(draft.parts),start,end);
  const state=kind=>selected.every(row=>row.kind===kind)?'true':selected.some(row=>row.kind===kind)?'mixed':'false';
  return {number:state('number'),bullet:state('bullet'),outdent:selected.some(row=>row.indent.length>0)};
}
export function editInlineDraftLines(draft,{start,end,command}={},roomId){
  if(!['number','bullet','indent','outdent'].includes(command))throw new TypeError('Invalid paragraph command');
  const base=canonicalDraft(draft,roomId).draft;checkLineRange(base.parts,start,end);
  const rows=inlineLines(base.parts),{first,last,selected}=selectedInlineLines(rows,start,end),toggleOff=selected.every(row=>row.kind===command);
  for(const row of selected){
    row.dirty=true;
    if(command==='indent')row.indent+='  ';
    else if(command==='outdent')row.indent=row.indent.slice(0,Math.max(0,row.indent.length-2));
    else{row.kind=toggleOff?'plain':command;row.number=1;row.bullet='\u2022 ';}
  }
  // Renumber only numbered runs intersecting the edited lines or their
  // immediate neighbors. Unrelated manually numbered paragraphs stay intact.
  for(let i=0;i<rows.length;){
    if(rows[i].kind!=='number'){i++;continue;}
    let j=i+1;while(j<rows.length&&rows[j].kind==='number'&&rows[j].indent===rows[i].indent)j++;
    if(i<=last+1&&j>first-1){let n=rows[i].number;for(let k=i;k<j;k++){if(rows[k].number!==n)rows[k].dirty=true;rows[k].number=n++;}}
    i=j;
  }
  const edits=rows.filter(row=>row.dirty).map(row=>({start:row.start,old:row.prefix,text:linePrefix(row)}));
  return applyLineEdits(base,edits,{start,end},roomId);
}
export function continueInlineDraftList(draft,{start,end}={},roomId,marks){
  const base=canonicalDraft(draft,roomId).draft;checkLineRange(base.parts,start,end);
  if(start!==end)return null;
  const rows=inlineLines(base.parts),i=rows.findIndex(row=>start<=row.end),row=rows[i];
  if(!row||row.kind==='plain'||start<row.start+row.prefix.length)return null;
  if(!row.content.trim())return applyLineEdits(base,[{start:row.start,old:row.prefix+row.content,text:''}],{start,end},roomId);
  const prefix=linePrefix({...row,number:row.number+1});
  const edits=[{start,old:'',text:'\n'+prefix,marks:normalizeInlineMarks(marks)}];
  if(row.kind==='number'){
    let number=row.number+2;
    for(let j=i+1;j<rows.length&&rows[j].kind==='number'&&rows[j].indent===row.indent;j++){
      const r=rows[j];edits.push({start:r.start,old:r.prefix,text:linePrefix({...r,number:number++})});
    }
  }
  return applyLineEdits(base,edits,{start,end},roomId);
}
