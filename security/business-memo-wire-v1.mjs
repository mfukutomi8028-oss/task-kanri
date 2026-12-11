// Shared legacy-compatible memo data and command validation. No authority.
import '../note-text-format-v671.js';
export const memoCategoriesV1=Object.freeze(['\u5b9a\u578b\u60c5\u5831','\u5b9b\u5148\u30fb\u9023\u7d61\u5148','\u624b\u9806','URL\u30fb\u30ea\u30f3\u30af','\u305d\u306e\u4ed6']);
export const memoColorsV1=Object.freeze(['ivory','lemon','peach','mint','sky','lavender']);
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const op=v=>key(v)&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER-1;
const text=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]/u.test(v);
const label=v=>text(v,64)&&!/[\t\r\n]/.test(v);
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const codec=globalThis.WorkBoardNoteTextFormatV671;
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export const equalMemoV1=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function validFormat(body,value){
  if(value===null)return true;
  if(!exact(value,['text','runs'])||value.text!==body||!Array.isArray(value.runs)||!value.runs.length||value.runs.length>512||Reflect.ownKeys(value.runs).length!==value.runs.length+1||!value.runs.every(record))return false;
  return equalMemoV1(codec.envelope(body,value.runs),value);
}
export function validBusinessMemoValuesV1(v){
  return exact(v,['title','body','category','tags','pinned','paperColor','bodyFormat'])&&text(v.title,80)&&!/[\r\n\t]/.test(v.title)&&text(v.body,6000)&&!v.body.includes('\r')&&memoCategoriesV1.includes(v.category)&&Array.isArray(v.tags)&&v.tags.length<=12&&Reflect.ownKeys(v.tags).length===v.tags.length+1&&v.tags.every(tag=>text(tag,120)&&!/[\r\n,\u3001]/.test(tag))&&typeof v.pinned==='boolean'&&memoColorsV1.includes(v.paperColor)&&validFormat(v.body,v.bodyFormat);
}
export function validBusinessMemoIntentV1(v){
  if(!record(v)||!op(v.requestId))return false;
  if(v.kind==='create')return exact(v,['kind','requestId','values'])&&validBusinessMemoValuesV1(v.values);
  return ['update','delete'].includes(v.kind)&&key(v.memoId)&&revision(v.expectedRevision)&&exact(v,['kind','requestId','memoId','expectedRevision',...(v.kind==='update'?['values']:[])])&&(v.kind==='delete'||validBusinessMemoValuesV1(v.values));
}
// Empty tags may be absent in RTDB. Do not normalize malformed content.
export function projectBusinessMemoV1(row,id){
  if(!record(row)||!key(id)||Object.hasOwn(row,'id')&&row.id!==id||!revision(row.revision)||!label(row.createdBy)||!label(row.updatedBy)||!stamp(row.createdAt)||!stamp(row.updatedAt)||row.updatedAt<row.createdAt)return null;
  const values={title:row.title,body:row.body,category:row.category,tags:Object.hasOwn(row,'tags')?row.tags:[],pinned:row.pinned,paperColor:Object.hasOwn(row,'paperColor')?row.paperColor:'ivory',bodyFormat:Object.hasOwn(row,'bodyFormat')?row.bodyFormat:null};
  return validBusinessMemoValuesV1(values)?{id,title:row.title,revision:row.revision,values}:null;
}
export function validBusinessMemoProjectionV1(v){
  return exact(v,['id','title','revision','values'])&&key(v.id)&&revision(v.revision)&&validBusinessMemoValuesV1(v.values)&&v.title===v.values.title;
}
// The existing rich editor supplies plain text and exact format ranges. Trim
// edges using its original codec so selected decorations are not shifted.
export function prepareMemoEditorValuesV1(v){
  try{
    const raw=v.body,body=raw.trim(),left=raw.trimStart();let bodyFormat=v.bodyFormat;
    if(!validFormat(raw,bodyFormat))return null;
    if(bodyFormat&&raw!==left)bodyFormat=codec.retarget(raw,left,bodyFormat,{start:0,end:raw.length-left.length});
    if(bodyFormat&&left!==body)bodyFormat=codec.retarget(left,body,bodyFormat,{start:body.length,end:left.length});
    const result={...v,title:v.title.trim(),body,bodyFormat};return validBusinessMemoValuesV1(result)?result:null;
  }catch{return null;}
}
