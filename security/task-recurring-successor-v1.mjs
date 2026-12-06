// Shared deterministic successor construction for trusted generation and
// historical review. No authorization, collision check or persistence here.
import {createHash} from 'node:crypto';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {nextTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
import {validDetailedTaskCreationV1} from './task-creation-fields-v1.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
export function buildRecurringTaskSuccessorV1(before,{uid,requestId,author,now}={}){
  try{
    if(!record(before)||before.nextRecurringTaskId!==''||!safeKey(uid)||!safeKey(requestId)||typeof author!=='string'||!author||!Number.isSafeInteger(now)||now<=0||now>8640000000000000)return null;
    const next=nextTaskRecurrenceV1(before,now);if(!next)return null;
    if(!next.date)return {child:null};
    const id='rec-'+before.recurrenceRule.seriesId+'-'+next.date;if(!key(id))return null;
    const tags=own(before,'tags')?before.tags:[],checklist=own(before,'checklist')?before.checklist:[];
    if(!Array.isArray(checklist)||checklist.some(item=>!exact(item,['id','text','done'])||!key(item.id)||typeof item.done!=='boolean')||new Set(checklist.map(item=>item.id)).size!==checklist.length)return null;
    const values={title:before.title,description:before.description,assignee:before.assignee,category:before.category,status:'\u672a\u7740\u624b',priority:before.priority,dueDate:next.dueDate,dueTime:next.dueTime,requester:before.requester,tags,checklist:checklist.map(item=>({text:item.text,done:false})),pinned:false,recurrence:'none'};
    if(!validDetailedTaskCreationV1({kind:'create',requestId,values}))return null;
    const rule={...before.recurrenceRule,occurrenceDate:next.date,generatedCount:next.generatedCount};
    const child={...values,id,recurrence:before.recurrence,recurrenceRule:rule,recurringParentId:before.id,nextRecurringTaskId:'',operationId:id,revision:1,createdBy:author,createdAt:now,updatedBy:author,updatedAt:now,completedAt:0,completedMemo:'',knowledgeId:'',history:[{id:'taskAction_'+hash([uid,requestId]),author,text:'\u5b9a\u671f\u30bf\u30b9\u30af\u3068\u3057\u3066\u4f5c\u6210\u3055\u308c\u307e\u3057\u305f\uff08\u7e70\u308a\u8fd4\u3057\u4e88\u5b9a\u65e5\uff1a'+next.date+'\uff09\u3002',createdAt:now}]};
    if(tags.length)child.tags=[...tags];else delete child.tags;
    if(checklist.length)child.checklist=values.checklist.map((item,index)=>({id:'taskChecklist_'+hash([id,index]),...item}));else delete child.checklist;
    return {child};
  }catch{return null;}
}
