// Browser-safe command, exact legacy baseline and historical ACK. The server
// supplies verified UID, room and time; no client-selected owner is accepted.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const taskKey=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const note=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\uD800-\uDFFF]/u.test(v);
const baseline=v=>exact(v,['at','note','updatedAt'])&&stamp(v.at)&&v.at>0&&note(v.note,240)&&(v.updatedAt===null||stamp(v.updatedAt));
export function validPersonalReminderIntentV1(v){
  if(!record(v)||!scopeKey(v.requestId)||!taskKey(v.taskKey))return false;
  if(v.kind==='reminder-set')return exact(v,['kind','requestId','taskKey','expected','at','note'])&&(v.expected===null||baseline(v.expected))&&stamp(v.at)&&v.at>0&&note(v.note,120);
  return v.kind==='reminder-clear'&&exact(v,['kind','requestId','taskKey','expected'])&&baseline(v.expected);
}
// Unknown stored metadata is read-only, not normalized or discarded. Missing
// legacy timestamps are distinct from an explicitly persisted zero.
export function projectPersonalReminderBaselineV1(item,id,scope){
  if(!record(item)||!taskKey(id)||!scopeKey(scope?.uid)||!scopeKey(scope?.roomId)||!Reflect.ownKeys(item).every(k=>['id','ownerUid','roomId','at','note','updatedAt'].includes(k))||(own(item,'id')&&item.id!==id)||(own(item,'ownerUid')&&item.ownerUid!==scope.uid)||(own(item,'roomId')&&item.roomId!==scope.roomId)||(own(item,'updatedAt')&&!stamp(item.updatedAt)))return null;
  const result={at:item.at,note:item.note,updatedAt:own(item,'updatedAt')?item.updatedAt:null};
  return baseline(result)?result:null;
}
export function personalReminderAckV1(intent,result){
  return validPersonalReminderIntentV1(intent)&&exact(result,['status','taskKey','requestId','cleared'])&&['applied','already-applied'].includes(result.status)&&result.taskKey===intent.taskKey&&result.requestId===intent.requestId&&result.cleared===(intent.kind==='reminder-clear')?{...result}:null;
}
