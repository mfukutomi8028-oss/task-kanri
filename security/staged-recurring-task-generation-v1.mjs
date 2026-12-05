// Trusted series review and successor construction. No authorization or DB
// writes here: the lifecycle planner checks the actor and commits atomically.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {reviewedTaskRecurrenceV1,nextTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
import {canonicalTaskRecurrenceV1} from './task-recurrence-create-v1.mjs';
import {reviewRecurringRuleProofChainV1} from './task-recurring-scope-v1.mjs';
import {validDetailedTaskCreationV1} from './task-creation-fields-v1.mjs';
import {validStagedTaskTransitionStatus} from './staged-status-settings-contract.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const map=(v,k)=>!own(v,k)?{}:record(v[k])?v[k]:null;
const historyId=(uid,op)=>'taskAction_'+hash([uid,op]);
const childKey=(series,date)=>'rec-'+series+'-'+date;
const completed='完了';
const commonReceipt=['kind','taskKey','revision','digest','authorUid','committedAt'];
export function validRecurringTaskStatusIntentV1(v){
  return exact(v,['kind','requestId','taskKey','expectedRevision','status','completedMemo'])&&v.kind==='recurring-status'&&safeKey(v.requestId)&&key(v.taskKey)&&revision(v.expectedRevision)&&v.expectedRevision<Number.MAX_SAFE_INTEGER-1&&validStagedTaskTransitionStatus(v.status)&&typeof v.completedMemo==='string'&&v.completedMemo.length<=2000&&!/[\u0000-\u0008\u000b-\u001f\u007f\uD800-\uDFFF]/u.test(v.completedMemo)&&(v.status===completed||v.completedMemo==='');
}
export function recurringRuleProofV1(roomId,root,repeat){
  const canonical=canonicalTaskRecurrenceV1(repeat);
  return safeKey(roomId)&&key(root)&&canonical?hash(['task-recurring-rule-v1',roomId,root,canonical]):null;
}
export const recurringStatusDigestV1=(roomId,uid,intent)=>hash(['task-recurring-status-v1',roomId,uid,intent.taskKey,intent.expectedRevision,intent.status,intent.completedMemo.trim()]);
function historyEvidence(row,uid,op,receipt){
  const events=Array.isArray(row.history)?row.history.filter(e=>e?.id===historyId(uid,op)):[];
  return events.length===1&&events[0].createdAt===receipt.committedAt&&typeof events[0].author==='string'&&events[0].author.length>0&&typeof events[0].text==='string'?events[0]:null;
}
const validReceipt=(r,uid,keys)=>exact(r,keys)&&r.authorUid===uid&&key(r.taskKey)&&revision(r.revision)&&digest(r.digest)&&stamp(r.committedAt);
export function reviewRecurringTaskSeriesV1(room,selected,roomId){
  try{
    if(!record(room)||!safeKey(roomId)||!key(selected)||scanStagedRoom(room).status!=='ok')return null;
    const tasks=room.shared?.tasks,ops=room.operations;
    if(!record(tasks)||!own(tasks,selected)||Object.keys(tasks).length>500||!record(ops))return null;
    const writes=ops.taskLifecycleWrites,tombstones=map(ops,'taskLifecycleTombstones');
    if(!record(writes)||!tombstones)return null;
    const selectedRule=reviewedTaskRecurrenceV1(tasks[selected]);if(!selectedRule)return null;
    const root=selectedRule.seriesId,source=own(tasks,root)?tasks[root]:null,rootRule=reviewedTaskRecurrenceV1(source);
    if(!rootRule||rootRule.seriesId!==root||rootRule.occurrenceDate!==''||source.recurringParentId!=='')return null;
    const repeat=canonicalTaskRecurrenceV1({method:rootRule.method,rule:rootRule.rule});
    const proof=recurringRuleProofV1(roomId,root,repeat);
    const roots=[],ruleUpdates=[],edges=new Map();
    for(const [uid,entries] of Object.entries(writes)){
      if(!safeKey(uid)||!record(entries))return null;
      for(const [op,r] of Object.entries(entries)){
        if(!record(r))return null;
        if(r.kind==='create-recurring'&&r.taskKey===root){
          if(!safeKey(op)||!validReceipt(r,uid,[...commonReceipt,'recurrenceDigest'])||r.revision!==1||!digest(r.recurrenceDigest)||root!=='formalTask_'+hash([uid,op])||source.createdAt!==r.committedAt||historyEvidence(source,uid,op,r)?.text!=='タスクを作成しました。')return null;
          roots.push(r);
        }
        if(r.kind==='recurring-rule-update'&&r.taskKey===root){
          if(!safeKey(op)||!validReceipt(r,uid,[...commonReceipt,'selectedId','selectedRevision','previousRuleDigest','recurrenceDigest','previousRuleJson'])||r.revision>source.revision||!key(r.selectedId)||!revision(r.selectedRevision)||!digest(r.previousRuleDigest)||!digest(r.recurrenceDigest)||typeof r.previousRuleJson!=='string'||r.previousRuleJson.length>8192||historyEvidence(source,uid,op,r)?.text!=='繰り返し条件を変更しました。')return null;
          const previous=canonicalTaskRecurrenceV1(JSON.parse(r.previousRuleJson));
          if(!previous||JSON.stringify(previous)!==r.previousRuleJson||recurringRuleProofV1(roomId,root,previous)!==r.previousRuleDigest)return null;
          ruleUpdates.push({uid,op,r});
        }
        if(r.kind==='recurring-status'&&r.successorId){
          const list=edges.get(r.taskKey)??[];list.push({uid,op,r});edges.set(r.taskKey,list);
        }
      }
    }
    if(roots.length!==1||!reviewRecurringRuleProofChainV1(roots[0].recurrenceDigest,proof,ruleUpdates.map(({r})=>r)))return null;
    const ids=[],seen=new Set();let id=root,parent='',priorDate='';
    while(id){
      if(!key(id)||seen.has(id)||!own(tasks,id)||own(tombstones,id))return null;
      const row=tasks[id],r=reviewedTaskRecurrenceV1(row);
      if(!r||row.id!==id||r.seriesId!==root||!revision(row.revision)||!validStagedTaskTransitionStatus(row.status)||row.recurringParentId!==parent||typeof row.nextRecurringTaskId!=='string'||!Array.isArray(row.history)||!isDeepStrictEqual(canonicalTaskRecurrenceV1({method:r.method,rule:r.rule}),repeat))return null;
      const index=ids.length,next=row.nextRecurringTaskId;
      if(index===0?r.occurrenceDate!=='':!r.occurrenceDate||r.occurrenceDate<=priorDate||id!==childKey(root,r.occurrenceDate))return null;
      if(r.generatedCount!==index+(next?1:0))return null;
      const evidence=edges.get(id)??[];
      if(next){
        if(evidence.length!==1||!own(tasks,next)||!key(next))return null;
        const {uid,op,r:receipt}=evidence[0],child=tasks[next];
        if(!safeKey(op)||!validReceipt(receipt,uid,[...commonReceipt,'successorId','successorDate'])||receipt.revision>row.revision||receipt.successorId!==next||receipt.successorDate!==child?.recurrenceRule?.occurrenceDate||receipt.committedAt!==child?.createdAt||!historyEvidence(row,uid,op,receipt)||child?.operationId!==next)return null;
        const created=Array.isArray(child.history)?child.history.filter(e=>e?.id===historyId(uid,op)):[];
        if(created.length!==1||created[0].createdAt!==receipt.committedAt||created[0].author!==child.createdBy)return null;
      }else if(evidence.length)return null;
      ids.push(id);seen.add(id);parent=id;priorDate=r.occurrenceDate;id=next;
    }
    if(!seen.has(selected))return null;
    for(const {uid,op,r} of ruleUpdates){
      if(!seen.has(r.selectedId)||tasks[r.selectedId].revision<r.selectedRevision||historyEvidence(tasks[r.selectedId],uid,op,r)?.text!=='繰り返し条件を変更しました。')return null;
    }
    // Reject external incoming/outgoing edges and disconnected same-series rows.
    for(const [other,row] of Object.entries(tasks))if(!seen.has(other)&&record(row)&&(seen.has(row.recurringParentId)||seen.has(row.nextRecurringTaskId)||seen.has(row.recurrenceRule?.seriesId)))return null;
    for(const [parent,evidence] of edges)if(!seen.has(parent)&&evidence.some(({r})=>seen.has(r.successorId)))return null;
    return {root,ids,repeat};
  }catch{return null;}
}
export function prepareRecurringTaskGenerationV1(room,taskKey,after,actor){
  try{
    const {uid,roomId,requestId,author,now}=actor;
    if(!safeKey(uid)||!safeKey(requestId)||!stamp(now)||typeof author!=='string'||!author||!record(after))return null;
    const series=reviewRecurringTaskSeriesV1(room,taskKey,roomId);if(!series)return null;
    const tasks=room.shared.tasks,before=tasks[taskKey];
    if(after.id!==taskKey||after.revision!==before.revision+1||!validStagedTaskTransitionStatus(after.status)||after.status===before.status||after.nextRecurringTaskId!==before.nextRecurringTaskId||after.recurringParentId!==before.recurringParentId||!isDeepStrictEqual(after.recurrenceRule,before.recurrenceRule)||after.recurrence!==before.recurrence)return null;
    if(after.status!==completed||before.nextRecurringTaskId)return {parent:after,child:null};
    const next=nextTaskRecurrenceV1(before,now);if(!next)return null;
    if(!next.date)return {parent:after,child:null};
    const id=childKey(series.root,next.date),tombstones=map(room.operations,'taskLifecycleTombstones');
    if(!key(id)||own(tasks,id)||!tombstones||own(tombstones,id)||Object.keys(tasks).length>=500)return null;
    if(Object.values(tasks).some(row=>row?.recurringParentId===id||row?.nextRecurringTaskId===id||row?.recurrenceRule?.seriesId===id))return null;
    const tags=own(before,'tags')?before.tags:[],checklist=own(before,'checklist')?before.checklist:[];
    if(!Array.isArray(checklist)||checklist.some(item=>!exact(item,['id','text','done'])||!key(item.id)||typeof item.done!=='boolean')||new Set(checklist.map(item=>item.id)).size!==checklist.length)return null;
    const values={title:before.title,description:before.description,assignee:before.assignee,category:before.category,status:'未着手',priority:before.priority,dueDate:next.dueDate,dueTime:next.dueTime,requester:before.requester,tags,checklist:checklist.map(item=>({text:item.text,done:false})),pinned:false,recurrence:'none'};
    if(!validDetailedTaskCreationV1({kind:'create',requestId,values}))return null;
    const rule={...before.recurrenceRule,occurrenceDate:next.date,generatedCount:next.generatedCount};
    const child={...values,id,recurrence:before.recurrence,recurrenceRule:rule,recurringParentId:taskKey,nextRecurringTaskId:'',operationId:id,revision:1,createdBy:author,createdAt:now,updatedBy:author,updatedAt:now,completedAt:0,completedMemo:'',knowledgeId:'',history:[{id:historyId(uid,requestId),author,text:'定期タスクとして作成されました（繰り返し予定日：'+next.date+'）。',createdAt:now}]};
    if(tags.length)child.tags=[...tags];else delete child.tags;
    if(checklist.length)child.checklist=values.checklist.map((item,index)=>({id:'taskChecklist_'+hash([id,index]),...item}));else delete child.checklist;
    const parent={...after,recurrenceRule:{...before.recurrenceRule,generatedCount:next.generatedCount},nextRecurringTaskId:id};
    return {parent,child};
  }catch{return null;}
}
// Do not persist a duplicate start-date record. Explicit start entries,
// including an intentionally cleared date, always override this inference.
export function inferRecurringTaskStartV1(row){
  const r=reviewedTaskRecurrenceV1(row);
  return r&&key(row.recurringParentId)&&r.occurrenceDate?r.occurrenceDate:'';
}
export function appendRecurringTaskStartsV1(explicit,tasks){
  const known=new Set(explicit.map(row=>row.id)),out=[...explicit];
  for(const row of tasks){const date=inferRecurringTaskStartV1(row);if(date&&!known.has(row.id)){out.push({id:row.id,date});known.add(row.id);}}
  return out.length<=500?out:null;
}
