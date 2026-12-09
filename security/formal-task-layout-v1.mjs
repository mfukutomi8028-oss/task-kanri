// Display-only status grouping of the existing authorized task cards.
// A layout preference never grants write authority or changes task status.
const modes=new Set(['list','board']);
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const taskKey=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
const statuses=['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559'];
const completed='\u5b8c\u4e86';
const statusLabel=v=>typeof v==='string'&&v.length>0&&v.length<=20&&v===v.trim()&&v===v.normalize('NFKC')&&!/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(v);
function projectedStatus(row){
  const values=['lifecycleStatus','customLifecycleStatus','readOnlyStatus'].filter(k=>Object.hasOwn(row,k));
  return values.length===1&&statusLabel(row[values[0]])?row[values[0]]:null;
}
export function groupFormalTaskLayoutV1(rows,cardIds){
  if(!Array.isArray(rows)||rows.length>500||!Array.isArray(cardIds)||cardIds.length>rows.length)return null;
  const byId=new Map(),groups=new Map(),seen=new Set();
  for(const row of rows){if(!row||!taskKey(row.id)||byId.has(row.id))return null;byId.set(row.id,row);}
  for(const id of cardIds){
    if(!taskKey(id)||!byId.has(id)||seen.has(id))return null;seen.add(id);
    const status=projectedStatus(byId.get(id)),key=status===null?'unknown':'status:'+status;
    if(!groups.has(key))groups.set(key,{key,label:status??'\u72b6\u614b\u672a\u78ba\u8a8d',ids:[]});groups.get(key).ids.push(id);
  }
  const rank=g=>g.key==='unknown'?statuses.length+2:g.label===completed?statuses.length+1:statuses.includes(g.label)?statuses.indexOf(g.label):statuses.length;
  return [...groups.values()].sort((a,b)=>rank(a)-rank(b)||a.label.localeCompare(b.label,'ja'));
}
export function formalTaskLayoutKeyV1(scope){return scope?.status==='bound'&&['viewer','editor','admin'].includes(scope.role)&&scopeKey(scope.roomId)&&scopeKey(scope.uid)?'formal-task-layout-v1:'+scope.roomId+':'+scope.uid:null;}
export function readFormalTaskLayoutV1(storage,scope){
  const key=formalTaskLayoutKeyV1(scope);if(!key)return {status:'invalid'};
  try{const stored=storage.getItem(key);return stored===null||modes.has(stored)?{status:'ok',mode:stored??'list',stored}:{status:'unavailable'};}catch{return {status:'unavailable'};}
}
export function setFormalTaskLayoutV1(storage,scope,expected,mode){
  const key=formalTaskLayoutKeyV1(scope);if(!key||!(expected===null||modes.has(expected))||!modes.has(mode))return {status:'invalid'};
  const current=readFormalTaskLayoutV1(storage,scope);if(current.status!=='ok')return current;
  if(current.stored!==expected)return {status:'conflict'};
  try{storage.setItem(key,mode);}catch{return {status:'unavailable'};}
  const saved=readFormalTaskLayoutV1(storage,scope);return saved.status==='ok'&&saved.stored===mode?saved:{status:'unavailable'};
}
// The legacy task layout is room-wide; never infer personal ownership.
export function reviewLegacyTaskLayoutV1(storage,scope){
  const current=readFormalTaskLayoutV1(storage,scope);if(current.status!=='ok')return current;if(current.stored!==null)return {status:'existing'};
  try{const mode=storage.getItem('system-task-layout:'+scope.roomId);return mode===null?{status:'missing'}:mode==='timeline'?{status:'unsupported'}:modes.has(mode)?{status:'available',mode}:{status:'unavailable'};}catch{return {status:'unavailable'};}
}
export function importLegacyTaskLayoutV1(storage,scope,mode){
  if(!modes.has(mode))return {status:'invalid'};
  const review=reviewLegacyTaskLayoutV1(storage,scope);if(review.status==='invalid'||review.status==='unavailable')return review;
  if(review.status!=='available'||review.mode!==mode)return {status:'conflict'};
  return setFormalTaskLayoutV1(storage,scope,null,mode);
}
