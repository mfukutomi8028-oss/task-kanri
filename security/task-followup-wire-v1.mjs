// Browser-safe follow-up contract. Reuse ordinary detailed task validation.
import {validDetailedTaskCreationV1} from './task-creation-fields-v1.mjs';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const label=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v===v.trim()&&!/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v);
export function validTaskFollowupIntentV1(v){
  return exact(v,['kind','requestId','sourceTaskKey','expectedSourceRevision','values'])&&v.kind==='create-followup'&&key(v.sourceTaskKey)&&revision(v.expectedSourceRevision)&&validDetailedTaskCreationV1({kind:'create',requestId:v.requestId,values:v.values});
}
// Do not cut a UTF-16 surrogate pair or copy the source task's actual body,
// checklist, owner, completion state or recurrence into the new task.
export function taskFollowupDraftV1(row,displayName){
  if(!record(row)||!key(row.id)||!revision(row.revision)||typeof row.title!=='string'||!label(displayName))return null;
  const title=row.title.replace(/[\u0000-\u001f\u007f\uD800-\uDFFF]/gu,' ').trim()||'名称未設定';
  const short=title.slice(0,65).replace(/[\uD800-\uDBFF]$/u,'');
  return {title:'フォロー：'+short,description:'元タスク「'+title.slice(0,512).replace(/[\uD800-\uDBFF]$/u,'')+'」の後続確認・対応です。\n\n',assignee:displayName,category:label(row.details?.category)?row.details.category:'その他',status:'未着手',priority:['緊急','高','中','低'].includes(row.details?.priority)?row.details.priority:'中',dueDate:'',dueTime:'',requester:'',tags:[],checklist:[],pinned:false,recurrence:'none'};
}
export function taskFollowupAckV1(intent,result,expectedTaskKey){
  return validTaskFollowupIntentV1(intent)&&typeof expectedTaskKey==='string'&&/^formalTask_[0-9a-f]{64}$/.test(expectedTaskKey)&&exact(result,['status','taskKey','revision','sourceTaskKey'])&&['applied','already-applied'].includes(result.status)&&result.taskKey===expectedTaskKey&&result.revision===1&&result.sourceTaskKey===intent.sourceTaskKey?{...result}:null;
}
