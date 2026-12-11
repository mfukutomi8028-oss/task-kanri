// Browser-safe status command validation shared by the existing recurrence
// planner and authenticated transport. Mode and authority remain server-owned.
import {validStagedTaskTransitionStatus} from './staged-status-settings-contract.mjs';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const requestKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const taskKey=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
export function validRecurringTaskStatusIntentV1(v){
  return exact(v,['kind','requestId','taskKey','expectedRevision','status','completedMemo'])&&v.kind==='recurring-status'&&requestKey(v.requestId)&&taskKey(v.taskKey)&&Number.isSafeInteger(v.expectedRevision)&&v.expectedRevision>=1&&v.expectedRevision<Number.MAX_SAFE_INTEGER-1&&validStagedTaskTransitionStatus(v.status)&&typeof v.completedMemo==='string'&&v.completedMemo.length<=2000&&!/[\u0000-\u0008\u000b-\u001f\u007f\uD800-\uDFFF]/u.test(v.completedMemo)&&(v.status==='\u5b8c\u4e86'||v.completedMemo==='');
}
