// Device-local display preference only. The UI supplies its verified bound
// scope and a task from its current authorized projection. This is not an
// authorization boundary against someone with access to the browser profile.
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const taskKey=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
export function formalTaskFavoriteKeyV1(scope,id){
  return scope?.status==='bound'&&['viewer','editor','admin'].includes(scope.role)&&scopeKey(scope.uid)&&scopeKey(scope.roomId)&&taskKey(id)?'formal-task-favorite-v1:'+scope.roomId+':'+scope.uid+':'+encodeURIComponent(id):null;
}
export function readFormalTaskFavoriteV1(storage,scope,id){
  const key=formalTaskFavoriteKeyV1(scope,id);if(!key)return {status:'invalid'};
  try{const value=storage.getItem(key);return value===null||value==='1'?{status:'ok',favorite:value==='1'}:{status:'unavailable'};}catch{return {status:'unavailable'};}
}
export function setFormalTaskFavoriteV1(storage,scope,id,expected,favorite){
  const key=formalTaskFavoriteKeyV1(scope,id);if(!key||typeof expected!=='boolean'||typeof favorite!=='boolean')return {status:'invalid'};
  const current=readFormalTaskFavoriteV1(storage,scope,id);if(current.status!=='ok')return current;
  if(current.favorite!==expected)return {status:'conflict',favorite:current.favorite};
  try{if(favorite)storage.setItem(key,'1');else storage.removeItem(key);}catch{return {status:'unavailable'};}
  const saved=readFormalTaskFavoriteV1(storage,scope,id);return saved.status==='ok'&&saved.favorite===favorite?saved:{status:'unavailable'};
}

// The operator supplies a separately reconciled legacy export. Matching its
// destination fields prevents accidental cross-account import, not proof of
// provenance. Never discover or read display-name-keyed legacy storage here.
export const formalFavoriteImportMaxBytesV1=524288;
function importIds(scope,visibleIds,raw){
  if(!formalTaskFavoriteKeyV1(scope,'scope-check')||!Array.isArray(visibleIds)||visibleIds.length>500||!visibleIds.every(taskKey)||new Set(visibleIds).size!==visibleIds.length||typeof raw!=='string'||raw.length>formalFavoriteImportMaxBytesV1||new TextEncoder().encode(raw).length>formalFavoriteImportMaxBytesV1)return null;
  let value;try{value=JSON.parse(raw.replace(/^\uFEFF/,''));}catch{return null;}
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||!['format','uid','roomId','taskIds'].every(key=>Object.hasOwn(value,key))||value.format!=='origin-favorites-import-v1'||value.uid!==scope.uid||value.roomId!==scope.roomId||!Array.isArray(value.taskIds)||value.taskIds.length>10000||!value.taskIds.every(taskKey))return null;
  return [...new Set(value.taskIds)];
}
export function reviewFormalFavoriteImportV1(storage,scope,visibleIds,raw){
  const ids=importIds(scope,visibleIds,raw);if(!ids)return {status:'invalid'};
  const visible=new Set(visibleIds),candidates=[];
  let existingCount=0,unavailableCount=0,missingCount=0;
  for(const id of ids){
    if(!visible.has(id)){missingCount++;continue;}
    const state=readFormalTaskFavoriteV1(storage,scope,id);
    if(state.status!=='ok')unavailableCount++;
    else if(state.favorite)existingCount++;
    else candidates.push(id);
  }
  return {status:'ready',candidates,existingCount,unavailableCount,missingCount};
}
export function applyFormalFavoriteImportV1(storage,scope,visibleIds,raw,selected){
  if(!Array.isArray(selected)||!selected.length||selected.length>500||!selected.every(taskKey)||new Set(selected).size!==selected.length)return {status:'invalid'};
  const review=reviewFormalFavoriteImportV1(storage,scope,visibleIds,raw);
  if(review.status!=='ready')return review;
  const candidates=new Set(review.candidates);
  if(!selected.every(id=>candidates.has(id)))return {status:'conflict'};
  let addedCount=0;
  // LocalStorage is not a transaction. Stop rather than overwrite an unknown
  // value, roll back another tab's changes, or claim an unconfirmed write.
  for(const id of selected){
    const saved=setFormalTaskFavoriteV1(storage,scope,id,false,true);
    if(saved.status!=='ok'||saved.favorite!==true)return {status:'incomplete',addedCount};
    addedCount++;
  }
  return {status:'applied',addedCount};
}
