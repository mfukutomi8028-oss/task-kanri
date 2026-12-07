// Ordinary-task copy: the browser names the source, never supplies its data.
import {validDetailedTaskCreationV1} from './task-creation-fields-v1.mjs';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const safe=v=>!['constructor','prototype','__proto__'].includes(v);
const request=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&safe(v);
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&safe(v);
export function validTaskDuplicateIntentV1(v){
  return exact(v,['kind','requestId','taskKey','expectedRevision'])&&v.kind==='duplicate'&&request(v.requestId)&&key(v.taskKey)&&Number.isSafeInteger(v.expectedRevision)&&v.expectedRevision>=0&&v.expectedRevision<Number.MAX_SAFE_INTEGER;
}
// Inputs are the reviewed scalar and collection projections. Do not spread
// source data: IDs, authors, comments, history and links are not copied.
export function taskDuplicateValuesV1(row){
  if(!record(row)||typeof row.title!=='string'||!row.title.trim()||typeof row.description!=='string'||!record(row.details)||!record(row.collections)||!Array.isArray(row.collections.tags)||!Array.isArray(row.collections.checklist))return null;
  const {assignee,category,priority,requester,dueDate,dueTime}=row.details;
  const values={title:'\u30b3\u30d4\u30fc\uff1a'+row.title,description:row.description,assignee,category,priority,requester,dueDate,dueTime,status:'\u672a\u7740\u624b',pinned:false,recurrence:'none',tags:[...row.collections.tags],checklist:row.collections.checklist.map(item=>({text:item?.text,done:item?.done}))};
  return validDetailedTaskCreationV1({kind:'create',requestId:'copy-check',values})?values:null;
}
