// Exact, browser-safe task list contract; no authorization or persistence.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(key=>Object.hasOwn(v,key));
const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.hasOwn(v,i)).every(Boolean);
const text=(v,max)=>typeof v==='string'&&v.length<=max&&Boolean(v.trim())&&!/[\u0000-\u001f\u007f\u2028\u2029\uD800-\uDFFF]/u.test(v);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
export function validTaskCollectionsV1(v,{draft=false}={}){
  if(!exact(v,['tags','checklist'])||!dense(v.tags,20)||!v.tags.every(tag=>text(tag,64))||!dense(v.checklist,40))return false;
  const used=new Set();
  for(const item of v.checklist){
    if(!exact(item,['id','text','done'])||!text(item.text,200)||typeof item.done!=='boolean')return false;
    if(draft&&item.id==='')continue;
    if(!id(item.id)||used.has(item.id))return false;
    used.add(item.id);
  }
  return true;
}
const copy=v=>({tags:[...v.tags],checklist:v.checklist.map(({id,text,done})=>({id,text,done}))});
// Missing RTDB collections represent empty lists; malformed present values
// or legacy entries lacking stable IDs are not editable by this contract.
export function projectTaskCollectionsV1(row){
  if(!record(row))return null;
  const value={tags:Object.hasOwn(row,'tags')?row.tags:[],checklist:Object.hasOwn(row,'checklist')?row.checklist:[]};
  return validTaskCollectionsV1(value)?copy(value):null;
}
export function taskCollectionChangeAllowedV1(next,before){
  return validTaskCollectionsV1(next,{draft:true})&&validTaskCollectionsV1(before)&&next.checklist.every(item=>item.id===''||before.checklist.some(old=>old.id===item.id));
}
export function resolveTaskCollectionDraftV1(draft,createId){
  if(!validTaskCollectionsV1(draft,{draft:true})||typeof createId!=='function')return null;
  const result=copy(draft);
  result.checklist=result.checklist.map((item,index)=>item.id?item:{...item,id:createId(index)});
  return validTaskCollectionsV1(result)?result:null;
}
export function snapshotTaskCollectionDraftV1(draft){
  if(!validTaskCollectionsV1(draft,{draft:true}))return null;
  const value=copy(draft);
  return Object.freeze({tags:Object.freeze(value.tags),checklist:Object.freeze(value.checklist.map(item=>Object.freeze(item)))});
}
