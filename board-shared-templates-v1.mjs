// Formal shared metadata only. Keep the existing editor array at the UI boundary;
// RTDB stores a non-numeric key per existing template ID and its display position.
const fields=['id','name','title','priority','category','tags','description','checklist'];
const priorities=['\u7dca\u6025','\u9ad8','\u4e2d','\u4f4e'];
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.prototype.toString.call(value)==='[object Object]';
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id)&&!['__proto__','constructor','prototype'].includes(id);
const label=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max&&value===value.normalize('NFKC').trim();
const invalid=()=>{throw Error('invalid-shared-templates');};

function copyTemplate(value,stored=false){
  if(!record(value)||Object.keys(value).length!==fields.length+Number(stored)||!fields.every(key=>Object.hasOwn(value,key)&&typeof value[key]==='string')||!validId(value.id)||!label(value.name,30)||!label(value.title,80)||!label(value.category,20)||!priorities.includes(value.priority))invalid();
  if(stored&&(!Object.hasOwn(value,'position')||!Number.isSafeInteger(value.position)||value.position<0))invalid();
  return Object.fromEntries(fields.map(key=>[key,value[key]]));
}

// Also usable in a dry-run migration of canonical legacy records. Refuse
// incompatible IDs/fields instead of regenerating IDs or trimming legacy data.
export function encodeSharedTemplates(templates){
  if(!Array.isArray(templates)||!templates.length||Object.keys(templates).length!==templates.length)invalid();
  const result={};
  for(let position=0;position<templates.length;position++){
    if(!Object.hasOwn(templates,position))invalid();
    const item=copyTemplate(templates[position]),key='t_'+item.id;
    if(Object.hasOwn(result,key))invalid();
    result[key]={...item,position};
  }
  return result;
}

export function decodeSharedTemplates(records){
  if(!record(records)||!Object.keys(records).length)invalid();
  const ordered=Object.entries(records).map(([key,value])=>{
    const item=copyTemplate(value,true);
    if(key!=='t_'+item.id)invalid();
    return {item,position:value.position};
  });
  ordered.sort((a,b)=>a.position-b.position||(a.item.id<b.item.id?-1:a.item.id>b.item.id?1:0));
  return ordered.map(row=>row.item);
}
