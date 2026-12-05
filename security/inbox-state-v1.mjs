// Browser-safe inbox command and projection. UID/room are supplied by verified scope.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const safe=v=>!['constructor','prototype','__proto__'].includes(v);
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&safe(v);
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&safe(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const title=v=>typeof v==='string'&&v.length<=120&&Boolean(v.trim());
export function validInboxStateIntentV1(v){
  return exact(v,['kind','requestId','inboxId','expectedRevision','read','archived'])&&v.kind==='set-state'&&scopeKey(v.requestId)&&key(v.inboxId)&&revision(v.expectedRevision)&&v.expectedRevision<Number.MAX_SAFE_INTEGER-1&&typeof v.read==='boolean'&&typeof v.archived==='boolean';
}
export function validInboxStateRowV1(v){
  return exact(v,['id','taskId','title','read','revision'])&&key(v.id)&&key(v.taskId)&&title(v.title)&&typeof v.read==='boolean'&&revision(v.revision);
}
export function projectInboxStateV1(id,item,scope,archived){
  if(!record(item)||!key(id)||!scopeKey(scope?.uid)||!scopeKey(scope?.roomId)||typeof archived!=='boolean'||(own(item,'id')&&item.id!==id)||(own(item,'ownerUid')&&item.ownerUid!==scope.uid)||(own(item,'roomId')&&item.roomId!==scope.roomId)||!stamp(item.readAt))return null;
  const archivedAt=own(item,'inboxArchivedAt')?item.inboxArchivedAt:0;
  if(!stamp(archivedAt)||(archivedAt>0)!==archived)return null;
  const result={id,taskId:item.taskId,title:item.title,read:item.readAt>0,revision:own(item,'inboxStateRevision')?item.inboxStateRevision:0};
  return validInboxStateRowV1(result)?result:null;
}
