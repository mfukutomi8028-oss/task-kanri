import {validTaskMergeReviewV1} from './task-merge-wire-v1.mjs';
import {validRecurringScopeReviewV1} from './task-recurring-scope-wire-v1.mjs';
// Shared wire projection for authenticated read-only review routes. No authority.
import {validKnowledgeDetail,validMixedKnowledgeEffects} from './board-knowledge-wire-v1.mjs';
import {validTaskCommentThreadV1} from './task-activity-v1.mjs';
import {validTaskMentionOptionsV1} from './task-mention-wire-v1.mjs';
import {isScheduleBatchV1,validScheduleBatchReviewV1} from './schedule-batch-wire-v1.mjs';
export const boardReviewOperations=Object.freeze(['schedule-options','schedule-review','schedule-delete-review','task-delete-review','knowledge-detail','task-delete-review-v2','task-comment-thread','task-mention-options','task-recurring-review','task-merge-review']);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const label=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim().length>0&&!/[\u0000-\u001f\u007f]/.test(v);
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.hasOwn(v,i)).every(Boolean);
const orderedRows=(v,max,check)=>dense(v,max)&&v.every((row,i)=>check(row)&&(!i||v[i-1].id<row.id));
const choices=(v,max)=>dense(v,max)&&v.length>0&&v.every(s=>label(s,64)&&s.trim()===s)&&new Set(v.map(s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,''))).size===v.length;
export const boardReviewScopeKeys=Object.freeze(['uid','roomId','displayName','role','canWriteShared']);
// Reject malformed projections, rather than forwarding extra or private fields.
export function validBoardReviewProjection(operation,value,intent,scope){
  if(operation==='task-merge-review')return scope?.canWriteShared===true&&validTaskMergeReviewV1(intent,value);
  if(operation==='task-recurring-review')return scope?.canWriteShared===true&&validRecurringScopeReviewV1(intent,value);
  if(operation==='schedule-options')return value===null||exact(value,['assignees','categories'])&&choices(value.assignees,501)&&choices(value.categories,500);
  if(operation==='schedule-delete-review')return exact(value,['status'])&&value.status==='eligible';
  if(operation==='knowledge-detail')return validKnowledgeDetail(value,intent);
  if(operation==='task-comment-thread')return validTaskCommentThreadV1(value,intent,scope);
  if(operation==='task-mention-options')return exact(intent,[])&&scope?.canWriteShared===true&&validTaskMentionOptionsV1(value);
  if(operation==='task-delete-review-v2'){
    if(!exact(value,['status','task','schedules','knowledge','confirmation'])||!validMixedKnowledgeEffects(value.knowledge,intent))return false;
    const {knowledge,...base}=value;return validBoardReviewProjection('task-delete-review',base,intent,scope);
  }
  if(operation==='task-delete-review')return exact(value,['status','task','schedules','confirmation'])&&value.status==='eligible'&&digest(value.confirmation)&&
    exact(value.task,['id','title','revision'])&&key(value.task.id)&&value.task.id===intent?.taskKey&&revision(value.task.revision)&&value.task.revision===intent.expectedRevision&&label(value.task.title,120)&&
    orderedRows(value.schedules,50,row=>exact(row,['id','title','startAt','endAt','revision'])&&key(row.id)&&label(row.title,80)&&revision(row.revision)&&instant(row.startAt)&&instant(row.endAt)&&row.startAt<row.endAt);
  if(operation!=='schedule-review'||!intent)return false;
  if(isScheduleBatchV1(intent))return validScheduleBatchReviewV1(value,intent);
  if(exact(value,['status','conflicts'])&&value.status==='clear')return dense(value.conflicts,0);
  if(!exact(value,['status','conflicts','confirmation'])||value.status!=='overlap'||!digest(value.confirmation)||!dense(value.conflicts,500)||!value.conflicts.length)return false;
  const assignee=intent.assignment?.assignee??(intent.kind==='create'?scope?.displayName:value.conflicts[0]?.assignee);
  return label(assignee,64)&&orderedRows(value.conflicts,500,row=>exact(row,['id','revision','title','startAt','endAt','assignee'])&&key(row.id)&&row.id!==intent.scheduleId&&revision(row.revision)&&label(row.title,80)&&row.assignee===assignee&&instant(row.startAt)&&instant(row.endAt)&&row.startAt<row.endAt&&row.startAt<intent.endAt&&row.endAt>intent.startAt);
}
export function projectBoardReviewResponse(operation,code,body,intent,scope){
  const failure={400:['invalid-request'],401:['unauthenticated'],403:['forbidden'],409:['conflict','unreviewed'],503:['unavailable']};
  if(code!==200)return exact(body,['status'])&&failure[code]?.includes(body.status)?body:null;
  const field=operation==='schedule-options'?'options':(operation==='knowledge-detail'||operation==='task-comment-thread')?'detail':'review';
  return exact(body,['status','scope',field])&&body.status==='ok'&&exact(body.scope,boardReviewScopeKeys)&&boardReviewScopeKeys.every(k=>body.scope[k]===scope?.[k])&&validBoardReviewProjection(operation,body[field],intent,scope)?{status:'ok',[field]:body[field]}:null;
}
