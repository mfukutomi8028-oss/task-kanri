// Browser-safe wire contract for ordinary task scalar fields. No authority.
import {validTaskCollectionsV1} from './task-collection-fields-v1.mjs';
import {validTaskStartDateV1 as date} from './task-start-date-v1.mjs';
const keys=['assignee','category','priority','requester','dueDate','dueTime','pinned'];
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,names)=>record(v)&&Reflect.ownKeys(v).length===names.length&&names.every(k=>Object.hasOwn(v,k));
const text=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]/u.test(v);
const label=(v,max)=>text(v,max)&&v.length>0&&v.trim()===v&&!/[\t\r\n\u2028\u2029]/u.test(v);
const time=v=>v===''||typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
const safe=v=>!['constructor','prototype','__proto__'].includes(v);
export function validTaskDetailFieldsV1(v){
  return exact(v,keys)&&label(v.assignee,64)&&label(v.category,64)&&['\u7dca\u6025','\u9ad8','\u4e2d','\u4f4e'].includes(v.priority)&&
    text(v.requester,120)&&v.requester.trim()===v.requester&&!/[\t\r\n\u2028\u2029]/u.test(v.requester)&&date(v.dueDate)&&time(v.dueTime)&&(!v.dueTime||Boolean(v.dueDate))&&typeof v.pinned==='boolean';
}
export function validTaskDetailEditCommandV1(v){
  return record(v)&&exact(v,['taskKey','expectedRevision','requestId','title','description','details',...(Object.hasOwn(v,'startDate')?['startDate']:[])])&&
    typeof v.taskKey==='string'&&v.taskKey.length>0&&new TextEncoder().encode(v.taskKey).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(v.taskKey)&&safe(v.taskKey)&&
    typeof v.requestId==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v.requestId)&&safe(v.requestId)&&
    Number.isSafeInteger(v.expectedRevision)&&v.expectedRevision>=0&&v.expectedRevision<Number.MAX_SAFE_INTEGER-1&&
    text(v.title,120)&&Boolean(v.title.trim())&&text(v.description,2000)&&validTaskDetailFieldsV1(v.details)&&(!Object.hasOwn(v,'startDate')||date(v.startDate)&&(!v.startDate||!v.details.dueDate||v.startDate<=v.details.dueDate));
}
export function validTaskCollectionEditCommandV1(v){
  if(!record(v)||!exact(v,['taskKey','expectedRevision','requestId','title','description','details','collections',...(Object.hasOwn(v,'startDate')?['startDate']:[])]))return false;
  const {collections,...scalar}=v;
  return validTaskDetailEditCommandV1(scalar)&&validTaskCollectionsV1(collections,{draft:true});
}
export function projectTaskDetailFieldsV1(row){
  if(!record(row)||!keys.every(k=>Object.hasOwn(row,k)))return null;
  const result=Object.fromEntries(keys.map(k=>[k,row[k]]));
  return validTaskDetailFieldsV1(result)?result:null;
}
// options must come from the existing trusted metadata projector. Labels
// are assignment choices only and never confer authentication or membership.
export function taskDetailAssignmentAllowedV1(next,before,options){
  return validTaskDetailFieldsV1(next)&&validTaskDetailFieldsV1(before)&&Array.isArray(options?.assignees)&&Array.isArray(options?.categories)&&
    (next.assignee===before.assignee||options.assignees.includes(next.assignee))&&
    (next.category===before.category||options.categories.includes(next.category));
}
