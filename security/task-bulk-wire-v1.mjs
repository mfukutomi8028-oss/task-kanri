// Exact reviewed selection and historical ACK; never conveys write authority.
import {validStagedTaskTransitionStatus,sameStagedTaskStatus} from './staged-status-settings-contract.mjs';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const op=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
const rev=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER-1;
export const taskBulkMaxItemsV1=200;
export function validTaskBulkIntentV1(v){
  if(!exact(v,['kind','requestId','status','items'])||v.kind!=='bulk-status'||!op(v.requestId)||!validStagedTaskTransitionStatus(v.status)||!Array.isArray(v.items)||v.items.length<1||v.items.length>taskBulkMaxItemsV1||Reflect.ownKeys(v.items).length!==v.items.length+1)return false;
  const seen=new Set();let changed=0;
  for(let i=0;i<v.items.length;i++){
    if(!Object.hasOwn(v.items,i))return false;
    const row=v.items[i];
    if(!exact(row,['taskKey','expectedRevision','expectedStatus'])||!key(row.taskKey)||seen.has(row.taskKey)||!rev(row.expectedRevision)||!validStagedTaskTransitionStatus(row.expectedStatus))return false;
    if(row.expectedStatus!==v.status){if(sameStagedTaskStatus(row.expectedStatus,v.status))return false;changed++;}
    seen.add(row.taskKey);
  }
  return changed>0&&new TextEncoder().encode(JSON.stringify(v)).length<=120000;
}
export function taskBulkAckV1(intent,result){
  if(!validTaskBulkIntentV1(intent)||!exact(result,['status','requestId','count'])||!['applied','already-applied'].includes(result.status)||result.requestId!==intent.requestId||result.count!==intent.items.filter(row=>row.expectedStatus!==intent.status).length)return null;
  return {status:result.status,requestId:result.requestId,count:result.count};
}
