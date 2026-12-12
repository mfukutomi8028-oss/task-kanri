// Keep exact existing labels in records; only the RTDB key is normalized.
// Ordinary updates address individual records so they cannot remove siblings.
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.prototype.toString.call(value)==='[object Object]';
const invalid=()=>{throw Error('invalid-shared-labels');};
const reserved=new Set(['__proto__','constructor','prototype']);
function labelKey(name,kind){
  if(!['users','categories'].includes(kind)||typeof name!=='string'||!name.length||name.length>(kind==='users'?12:20)||name!==name.normalize('NFKC').trim()||/[\u0000-\u001f\u007f-\u009f]/.test(name)||/\s/.test(name.replaceAll(' ',''))||(kind==='users'&&/\s/.test(name)))invalid();
  const key=name.toLowerCase().replaceAll(' ','');
  if(!key||reserved.has(key))invalid();
  // Mirror the server's ordered string.replace operations, escaping '%' first.
  return 'n_'+key.replaceAll('%','%25').replaceAll('.','%2E').replaceAll('#','%23').replaceAll('$','%24').replaceAll('/','%2F').replaceAll('[','%5B').replaceAll(']','%5D');
}
const validPosition=value=>Number.isSafeInteger(value)&&value>=0;
const validColor=value=>typeof value==='string'&&(/^[#][0-9a-fA-F]{3,8}$/.test(value.trim())||/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(value.trim()));
export function encodeSharedLabels(values,kind){
  if(!Array.isArray(values)||!values.length||Object.keys(values).length!==values.length)invalid();
  const entries={};
  for(let position=0;position<values.length;position++){
    if(!Object.hasOwn(values,position))invalid();
    const name=values[position],key=labelKey(name,kind);
    if(Object.hasOwn(entries,key))invalid();
    entries[key]={name,position};
  }
  return entries;
}
export function decodeSharedLabels(records,kind){
  if(!record(records)||!Object.keys(records).length)invalid();
  return Object.entries(records).map(([key,row])=>{
    if(!record(row)||Object.keys(row).length!==2||!Object.hasOwn(row,'name')||!Object.hasOwn(row,'position')||key!==labelKey(row.name,kind)||!validPosition(row.position))invalid();
    return {key,...row};
  }).sort((a,b)=>a.position-b.position||(a.key<b.key?-1:a.key>b.key?1:0)).map(row=>row.name);
}
export function encodeSharedColors(colors){
  if(!record(colors))invalid();
  const result={};
  for(const [name,color] of Object.entries(colors)){
    const key=labelKey(name,'users');
    if(!validColor(color)||Object.hasOwn(result,key))invalid();
    // RTDB Rules use literal spaces for color separators. Preserve the components.
    result[key]={name,color:color.replace(/\s/g,' ')};
  }
  return result;
}
export function decodeSharedColors(records){
  if(!record(records))invalid();
  const entries=[];
  for(const [key,row] of Object.entries(records)){
    if(!record(row)||Object.keys(row).length!==2||!Object.hasOwn(row,'name')||!Object.hasOwn(row,'color')||key!==labelKey(row.name,'users')||!validColor(row.color))invalid();
    entries.push([row.name,row.color]);
  }
  return Object.fromEntries(entries);
}
export function planSharedLabelPatch(kind,values,previous){
  const encoded=encodeSharedLabels(values,kind);
  if(!Array.isArray(previous)||previous.some(name=>!values.includes(name)))invalid();
  return Object.fromEntries(Object.entries(encoded).map(([key,row])=>[kind+'/'+key,row]));
}
