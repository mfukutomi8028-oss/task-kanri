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
