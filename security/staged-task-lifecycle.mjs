import {reviewTaskCompletionLinksV1} from './task-link-wire-v1.mjs';
import {readRecurringLifecycleModeV1} from './task-recurring-removal-ledgers-v1.mjs';
import {validRecurringTaskEditorHintV1} from './task-recurring-editor-model-v1.mjs';
import {validTaskBulkIntentV1} from './task-bulk-wire-v1.mjs';
import {validTaskDuplicateIntentV1,taskDuplicateValuesV1} from './task-duplicate-wire-v1.mjs';
import {projectTaskDetailFieldsV1} from './task-detail-fields-v1.mjs';
import {projectTaskCollectionsV1} from './task-collection-fields-v1.mjs';
import {projectOwnStatusSettings} from './legacy-status-settings.mjs';
import {reviewTaskStartV1,removeTaskStartV1} from './task-start-date-v1.mjs';
// Isolated trusted room planner, not a production writer. Custom status
// transitions use the verified account's current preferences. Recurrence
// uses separate internal-only commands. V2 mixed deletion remains an internal-only
// extension; the existing V1 intent and route contract do not accept it.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {taskCreationFieldsV1 as compositeFields,validTaskCreationValuesV1 as validCompositeValues,normalizedTaskCreationValuesV1 as normalizedCompositeValues,validDetailedTaskCreationV1} from './task-creation-fields-v1.mjs';
import {validRecurringTaskCreationV1,canonicalTaskRecurrenceV1,buildRecurringTaskRootV1} from './task-recurrence-create-v1.mjs';
import {validRecurringTaskStatusIntentV1,recurringRuleProofV1,recurringStatusDigestV1,reviewRecurringTaskSeriesV1,prepareRecurringTaskGenerationV1,reviewCommittedRecurringTaskSeriesV1,prepareRecurringTaskGenerationAfterMiddleRemovalV1,reviewCommittedRecurringStoppedSeriesV1,prepareRecurringTaskGenerationAfterStopV1,reviewCommittedRecurringTailSkipSeriesV1,prepareRecurringTaskGenerationAfterTailSkipV1,reviewCommittedRecurringRootRemovedSeriesV1,prepareRecurringTaskGenerationAfterRootRemovalV1,reviewCommittedRecurringRepeatedMiddleSeriesV1,prepareRecurringTaskGenerationAfterRepeatedMiddleRemovalV1} from './staged-recurring-task-generation-v1.mjs';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {inspectTaskEditContractV577} from './staged-task-edit-contract-v577.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {isExplicitNonrecurringTask} from './staged-recurrence-guard.mjs';
import {stagedTaskDefaultStatuses,validStagedTaskTransitionStatus} from './staged-status-settings-contract.mjs';
import {reviewStagedTaskStatusTransition} from './staged-task-status-transition.mjs';
import {buildStagedTaskStatusRow,stagedTaskHistoryEntry as taskHistoryEntry,stagedTaskStatusReceiptDigest,stagedTaskHistoryId} from './staged-task-status-change.mjs';
import {planStagedScheduleWrite,projectStagedScheduleEditor,projectStagedScheduleOptions} from './staged-schedule-write.mjs';
import {reviewStagedTaskKnowledgeEffects,prepareStagedTaskKnowledgeRemoval,verifyStagedTaskKnowledgeArchive} from './staged-knowledge-lifecycle.mjs';

const statuses=new Set(stagedTaskDefaultStatuses);
const completed='完了';
function prerequisiteCompletionIssue(room,id,status){
  if(status!==completed)return null;
  const links=reviewTaskCompletionLinksV1(room,id);
  return !links?'unreviewed-prerequisites':links.blockers.length?'prerequisites-incomplete':null;
}
const compositeKind='create-from-schedule';
const fields=Object.freeze({[compositeKind]:['kind','requestId','scheduleId','expectedScheduleRevision','values'],create:['kind','requestId','title','description'],status:['kind','requestId','taskKey','expectedRevision','status','completedMemo'],delete:['kind','requestId','taskKey','expectedRevision']});
const revision=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER;
const text=(value,max,required=false)=>typeof value==='string'&&value.length<=max&&(!required||value.trim().length>0);
const label=value=>text(value,64,true)&&value===value.trim()&&!/[\u0000-\u001f\u007f]/.test(value);
const taskKey=value=>typeof value==='string'&&value.length>0&&Buffer.byteLength(value,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const stagedTaskCreateKey=(uid,requestId)=>'formalTask_'+hash([uid,requestId]);
const map=(parent,key)=>!own(parent,key)?{}:record(parent[key])?parent[key]:null;
const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(k=>own(value,k));
export function validStagedTaskLifecycleIntent(intent){
  if(!record(intent)||typeof intent.kind!=='string'||!own(fields,intent.kind)||!safeKey(intent.requestId))return false;
  const keys=[...fields[intent.kind]];
  if(intent.kind==='delete'&&own(intent,'scheduleUnlinkApproval')){
    if(!digestHex(intent.scheduleUnlinkApproval))return false;keys.push('scheduleUnlinkApproval');
  }
  if(Reflect.ownKeys(intent).length!==keys.length||!keys.every(key=>own(intent,key)))return false;
  if(intent.kind==='create')return text(intent.title,120,true)&&text(intent.description,2000);
  if(intent.kind===compositeKind)return taskKey(intent.scheduleId)&&revision(intent.expectedScheduleRevision)&&validCompositeValues(intent.values);
  if(!taskKey(intent.taskKey)||!revision(intent.expectedRevision))return false;
  return intent.kind==='delete'||(validStagedTaskTransitionStatus(intent.status)&&text(intent.completedMemo,2000)&&(intent.status===completed||intent.completedMemo===''));
}
const ordinaryShape=(item,id,tasks)=>record(item)&&(!own(item,'id')||item.id===id)&&isExplicitNonrecurringTask(item,id,tasks);
const standalone=(item,id,tasks)=>ordinaryShape(item,id,tasks)&&statuses.has(item.status);
// Shared status-source guard; do not extend the separate deletion/knowledge
// eligibility merely because a custom source can now change state.
const reviewableStatusSource=(item,id,tasks)=>ordinaryShape(item,id,tasks)&&validStagedTaskTransitionStatus(item.status)&&
  (statuses.has(item.status)||(!own(item,'completedAt')||item.completedAt===0)&&(!own(item,'completedMemo')||item.completedMemo===''));
// Read-only UI hint, not permission to write. The trusted transaction still
// checks the current record, authorization, revision and requested mutation.
export function projectStagedTaskLifecycleStatus(item,id,tasks,{includeCustom=false}={}){
  if(!taskKey(id)||!(includeCustom?reviewableStatusSource(item,id,tasks):standalone(item,id,tasks))||!revision(item.revision))return null;
  if(!inspectTaskEditContractV577(item,{...item,revision:item.revision+1},{taskKey:id,expectedRevision:item.revision}).candidateCompatible)return null;
  return item.status;
}
const receiptState=(tasks,tombstones,id,kind,rev)=>{
  if(own(tombstones,id))return !own(tasks,id)&&Number.isSafeInteger(tombstones[id])&&
    (kind==='delete'?tombstones[id]===rev:tombstones[id]>rev);
  return kind!=='delete'&&record(tasks[id])&&(!own(tasks[id],'id')||tasks[id].id===id)&&Number.isSafeInteger(tasks[id].revision)&&tasks[id].revision>=rev;
};
const childRequestId=(uid,requestId)=>'taskLink_'+hash([uid,requestId]);
const digestHex=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const compositeMarkerFields=['kind','taskKey','revision','digest','authorUid','committedAt','scheduleRevision','scheduleReceiptDigest'];
// The child schedule receipt is in the existing schedule ledger, not a new
// live reference. A composite marker deliberately contains no raw schedule ID.
// A replay is historical, so later unlink or tombstones can be legitimate.
function pairedScheduleReceipt(room,uid,requestId,marker,expectedId){
  if(!exact(marker,compositeMarkerFields)||marker.kind!==compositeKind||marker.authorUid!==uid||marker.taskKey!==stagedTaskCreateKey(uid,requestId)||marker.revision!==1||
    !digestHex(marker.digest)||!digestHex(marker.scheduleReceiptDigest)||!Number.isSafeInteger(marker.committedAt)||marker.committedAt<=0||!Number.isSafeInteger(marker.scheduleRevision)||marker.scheduleRevision<1)return null;
  const operations=room.operations,shared=room.shared;
  if(!record(operations)||!record(shared))return null;
  const all=map(operations,'scheduleWrites'),rows=map(shared,'schedules'),tombstones=map(operations,'scheduleTombstones');
  const entries=all&&map(all,uid),id=childRequestId(uid,requestId);
  if(!entries||!rows||!tombstones||!own(entries,id))return null;
  const receipt=entries[id];
  if(!exact(receipt,['kind','scheduleId','revision','digest','authorUid','committedAt'])||receipt.kind!=='update'||receipt.authorUid!==uid||receipt.committedAt!==marker.committedAt||
    receipt.digest!==marker.scheduleReceiptDigest||receipt.revision!==marker.scheduleRevision||!taskKey(receipt.scheduleId)||(expectedId!==undefined&&receipt.scheduleId!==expectedId)||
    !receiptState(rows,tombstones,receipt.scheduleId,'update',receipt.revision))return null;
  return receipt;
}
// Bind a duplicate's historical receipt to the exact source command and
// canonical created row. Never retain a live source relationship in the copy.
const duplicateSourceFields=new Set(['id','revision','title','description','status','priority','assignee','category','requester','tags','checklist','pinned','dueDate','dueTime','recurrence','recurrenceRule','nextRecurringTaskId','recurringParentId','operationId','createdBy','createdAt','updatedBy','updatedAt','completedAt','completedMemo','knowledgeId','comments','history','lastChange']);
const canonicalCopyRow=value=>Array.isArray(value)?value.map(canonicalCopyRow):record(value)?Object.keys(value).sort().map(key=>[key,canonicalCopyRow(value[key])]):value;
const duplicateRowDigest=row=>hash(['task-duplicate-row-v1',canonicalCopyRow(row)]);
function validDuplicateReceipt(marker,saved){
  return exact(marker,['kind','taskKey','revision','digest','authorUid','committedAt','copyDigest'])&&marker.kind==='duplicate'&&marker.revision===1&&digestHex(marker.digest)&&digestHex(marker.copyDigest)&&Number.isSafeInteger(marker.committedAt)&&marker.committedAt>0&&
    (saved?.revision!==1||duplicateRowDigest(saved)===marker.copyDigest);
}
function createdHere(writes,id,room){
  if(!/^formalTask_[0-9a-f]{64}$/.test(id))return false;
  return Object.entries(writes).some(([uid,entries])=>safeKey(uid)&&record(entries)&&Object.entries(entries).some(([requestId,r])=>
    safeKey(requestId)&&record(r)&&r.authorUid===uid&&r.taskKey===id&&r.revision===1&&id===stagedTaskCreateKey(uid,requestId)&&
    (r.kind==='create'||r.kind==='duplicate'&&validDuplicateReceipt(r,room.shared?.tasks?.[id])||r.kind===compositeKind&&Boolean(pairedScheduleReceipt(room,uid,requestId,r)))));
}
// Only a new isolated task with no detected dependencies is deletable here.
// Known historical receipt collections are not live references. All other
// room data is checked conservatively for an exact task key/value. This is NOT
// a proof about external stores or embedded links; production remains blocked.
function hasDependency(room,tasks,id,allowedPaths=null){
  const item=tasks[id];
  if(item?.knowledgeId||item?.recurringParentId||item?.nextRecurringTaskId)return true;
  const others={...tasks};delete others[id];
  const shared={...room.shared,tasks:others};
  const operations={...room.operations};
  for(const key of ['taskLifecycleWrites','taskLifecycleTombstones','taskEdits'])delete operations[key];
  // V1 retains exact-match behavior. Only the private reviewed V2 path can
  // pass proven individual historical paths; it also checks embedded raw IDs.
  const allowed=allowedPaths&&new Set(allowedPaths.map(path=>JSON.stringify(path)));
  const matches=value=>allowed?typeof value==='string'&&value.includes(id):value===id;
  const permitted=(value,path)=>Boolean(allowed&&value===id&&allowed.has(JSON.stringify(path)));
  const stack=[[{...room,shared,operations},[]]];let visited=0;
  while(stack.length){
    const [value,path]=stack.pop();if(++visited>100000)return true;
    if(matches(value)&&!permitted(value,path))return true;
    if(value!==null&&typeof value==='object')for(const [key,child] of Object.entries(value)){
      const next=[...path,key];
      if(matches(key)&&!permitted(key,next))return true;
      stack.push([child,next]);
    }
  }
  return false;
}
// Bound work on the trusted room snapshot before preparing a discarded
// multi-record candidate. This is a post-read limit, not a network cap.
function boundedDeleteReviewRoom(room){
  return scanStagedRoom(room).status==='ok';
}
// Complete selected JSON records, not just revision metadata, participate in
// the confirmation. Sort object keys independently of insertion order.
function canonicalDeleteSnapshot(value){
  if(Array.isArray(value))return value.map(canonicalDeleteSnapshot);
  if(record(value))return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalDeleteSnapshot(value[key])]));
  return value;
}
const unlinkRequestId=(uid,requestId,scheduleId)=>'taskUnlink_'+hash(['task-delete-unlink-v1',uid,requestId,scheduleId]);
// Bind historical child receipts without introducing raw schedule IDs into
// the task ledger (where they would look like live schedule dependencies).
// Derive the child IDs from the parent operation and the existing ledger.
function unlinkReceiptEvidence(room,uid,requestId,committedAt){
  const operations=room.operations,shared=room.shared;
  if(!record(operations)||!record(shared))return null;
  const all=map(operations,'scheduleWrites'),rows=map(shared,'schedules'),tombstones=map(operations,'scheduleTombstones'),entries=all&&map(all,uid);
  if(!entries||!rows||!tombstones)return null;
  const matched=[];
  for(const [key,receipt] of Object.entries(entries)){
    if(!record(receipt)||!taskKey(receipt.scheduleId)||key!==unlinkRequestId(uid,requestId,receipt.scheduleId))continue;
    if(!exact(receipt,['kind','scheduleId','revision','digest','authorUid','committedAt'])||receipt.kind!=='update'||receipt.authorUid!==uid||receipt.committedAt!==committedAt||
      !digestHex(receipt.digest)||!Number.isSafeInteger(receipt.revision)||receipt.revision<1||!receiptState(rows,tombstones,receipt.scheduleId,'update',receipt.revision))return null;
    // At the committed revision the unlink itself must still be visible. A
    // causally later schedule revision may legitimately link another task.
    if(own(rows,receipt.scheduleId)&&rows[receipt.scheduleId].revision===receipt.revision&&rows[receipt.scheduleId].relatedTaskId!=='')return null;
    matched.push([key,canonicalDeleteSnapshot(receipt)]);if(matched.length>50)return null;
  }
  matched.sort(([a],[b])=>a<b?-1:a>b?1:0);
  return {count:matched.length,digest:hash(['task-delete-unlink-receipts-v1',matched])};
}
function prepareScheduleUnlinks(room,intent,trusted){
  if(!boundedDeleteReviewRoom(room))return deny('unreviewed-room');
  const {uid,roomId,now}=trusted,{taskKey:id,requestId,expectedRevision}=intent;
  const shared=map(room,'shared'),operations=map(room,'operations');
  const tasks=shared&&map(shared,'tasks'),schedules=shared&&map(shared,'schedules');
  if(!tasks||!schedules||!operations)return deny('room-unavailable');
  if(Object.keys(tasks).length>500||Object.keys(schedules).length>500)return deny('unreviewed-room');
  const before=own(tasks,id)?tasks[id]:null;
  if(!record(before)||before.revision!==expectedRevision||!text(before.title,120,true))return deny('stale-or-missing-task');
  const allWrites=map(operations,'taskLifecycleWrites'),writes=allWrites&&map(allWrites,uid);
  const allScheduleWrites=map(operations,'scheduleWrites'),scheduleWrites=allScheduleWrites&&map(allScheduleWrites,uid);
  if(!writes||!scheduleWrites||own(writes,requestId))return deny('request-id-reused');
  const prior=unlinkReceiptEvidence(room,uid,requestId,now);
  if(!prior||prior.count!==0)return deny('request-id-reused');
  const affected=Object.entries(schedules).filter(([,row])=>row?.relatedTaskId===id).sort(([a],[b])=>a<b?-1:a>b?1:0);
  if(affected.length>50)return deny('unreviewed-room');
  let candidate=room;
  for(const [scheduleId,row] of affected){
    const childId=unlinkRequestId(uid,requestId,scheduleId);
    if(!taskKey(scheduleId)||!projectStagedScheduleEditor(row,scheduleId,tasks)||['title','location','memo'].some(k=>row[k]!==row[k].trim())||own(scheduleWrites,childId))return deny('unreviewed-schedule');
    const step=planStagedScheduleWrite(candidate,{kind:'update',requestId:childId,scheduleId,expectedRevision:row.revision,title:row.title,startAt:row.startAt,endAt:row.endAt,location:row.location,memo:row.memo,relation:{taskId:'',expectedTaskRevision:null}},{uid,roomId,now});
    if(step.action!=='commit')return deny('unreviewed-schedule');
    candidate=step.room;
  }
  return {action:'prepared',candidate,before,affected};
}
function prepareReviewedTaskDeletion(room,intent,trusted){
  const prepared=prepareScheduleUnlinks(room,intent,trusted);
  if(prepared.action!=='prepared')return prepared;
  const {uid,roomId,now}=trusted,{taskKey:id,requestId,expectedRevision}=intent;
  const {candidate,before,affected}=prepared;
  // The original task planner still enforces provenance, recurrence, current
  // authorization, tombstones and all remaining live dependencies. Neither
  // this candidate nor its receipts are written by the review endpoint.
  const deletion=planStagedTaskLifecycle(candidate,intent,trusted);
  if(deletion.action!=='commit')return deny(deletion.action==='deny'?deletion.reason:'request-id-reused');
  const evidence=unlinkReceiptEvidence(deletion.room,uid,requestId,now);
  if(!evidence||evidence.count!==affected.length)return deny('room-unavailable');
  const start=reviewTaskStartV1(room.shared,id);if(!start)return deny('unreviewed-task-start');
  const confirmation=hash(['task-delete-review-v1',roomId,uid,room.access.members[uid],room.internal.identities[uid].displayName,requestId,id,expectedRevision,canonicalDeleteSnapshot(before),...(start.record?['task-start-date-v1',canonicalDeleteSnapshot(start.record)]:[]),affected.map(([key,row])=>[key,canonicalDeleteSnapshot(row)])]);
  return {action:'prepared',candidate:deletion.room,confirmation,unlinkReceiptDigest:evidence.digest,task:{id,title:before.title,revision:before.revision},schedules:affected.map(([id,row])=>({id,title:row.title,startAt:row.startAt,endAt:row.endAt,revision:row.revision}))};
}
// Read-only review for an explicitly selected task. Never return the room,
// a dependency's private details, a receipt, or a write candidate.
export function reviewStagedTaskDeletion(room,intent,scope){
  try{
    if(!validStagedTaskLifecycleIntent(intent)||intent.kind!=='delete'||!exact(intent,fields.delete)||!record(room)||!record(scope)||!safeKey(scope.uid)||!safeKey(scope.roomId))return {status:'unreviewed'};
    const {uid,roomId,role,displayName,canWriteShared}=scope,members=room.access?.members,identities=room.internal?.identities;
    if(canWriteShared!==true||!['editor','admin'].includes(role)||!label(displayName)||!record(members)||!own(members,uid)||members[uid]!==role||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||identities[uid].displayName!==displayName)return {status:'forbidden'};
    const result=prepareReviewedTaskDeletion(room,intent,{uid,roomId,now:1});
    if(result.action!=='prepared')return {status:result.reason==='unreviewed-room'?'unreviewed':'conflict'};
    return {status:'eligible',task:result.task,schedules:result.schedules,confirmation:result.confirmation};
  }catch{return {status:'unreviewed'};}
}
// Both create paths use the same canonical actor, revision and activity fields.
// Only the explicit composite command supplies the additional reviewed fields.
function createdTask(id,uid,requestId,author,now,values){
  return {id,title:values.title,description:values.description,status:values.status??'未着手',priority:values.priority??'中',assignee:values.assignee??author,category:values.category??'その他',requester:values.requester??'',recurrence:'none',
    ...(own(values,'checklist')?{dueDate:values.dueDate,dueTime:values.dueTime,tags:values.tags,checklist:values.checklist.map((item,i)=>({id:'taskChecklist_'+hash([uid,requestId,i]),...item})),pinned:values.pinned}:{}),
    revision:1,createdBy:author,createdAt:now,updatedBy:author,updatedAt:now,completedAt:0,completedMemo:'',history:[taskHistoryEntry(uid,requestId,author,now,'タスクを作成しました。')]};
}
function planTaskFromSchedule(room,intent,trusted,{author,shared,operations,tasks,allWrites,writes,tombstones}){
  const {uid,now}=trusted,{requestId,scheduleId,expectedScheduleRevision}=intent;
  const id=stagedTaskCreateKey(uid,requestId),scheduleRevision=expectedScheduleRevision+1,values=normalizedCompositeValues(intent.values);
  const digest=hash(['task-schedule-create-v1',id,1,scheduleId,scheduleRevision,...compositeFields.map(key=>values[key])]);
  const ack={taskKey:id,revision:1,scheduleId,scheduleRevision};
  if(own(writes,requestId)){
    const marker=writes[requestId];
    if(!record(marker)||marker.digest!==digest||marker.scheduleRevision!==scheduleRevision||!receiptState(tasks,tombstones,id,compositeKind,1)||!pairedScheduleReceipt(room,uid,requestId,marker,scheduleId))return deny('request-id-reused');
    return {action:'replayed',...ack};
  }
  if(own(tombstones,id))return deny('deleted-id');
  if(own(tasks,id))return deny('record-conflict');
  const rows=map(shared,'schedules'),scheduleWrites=map(operations,'scheduleWrites'),scheduleEntries=scheduleWrites&&map(scheduleWrites,uid),childId=childRequestId(uid,requestId);
  if(!rows||!scheduleEntries||own(scheduleEntries,childId)||Object.keys(tasks).length>=500||Object.keys(rows).length>500)return deny('room-unavailable');
  const before=own(rows,scheduleId)?rows[scheduleId]:null;
  if(!record(before)||before.revision!==expectedScheduleRevision)return deny('stale-or-missing-schedule');
  // Do not silently normalize the saved source or overwrite a prior link.
  // The existing schedule writer also rejects unknown/recurring records.
  if(before.relatedTaskId!==''||!projectStagedScheduleEditor(before,scheduleId)||['title','location','memo'].some(key=>before[key]!==before[key].trim()))return deny('unreviewed-schedule');
  const options=projectStagedScheduleOptions(room.internal?.meta);
  if(!options||!options.assignees.includes(values.assignee)||!options.categories.includes(values.category))return deny('unreviewed-assignment');
  const staged={...room,shared:{...shared,tasks:{...tasks,[id]:createdTask(id,uid,requestId,author,now,values)}}};
  const child=planStagedScheduleWrite(staged,{kind:'update',requestId:childId,scheduleId,expectedRevision:expectedScheduleRevision,
    title:before.title,startAt:before.startAt,endAt:before.endAt,location:before.location,memo:before.memo,relation:{taskId:id,expectedTaskRevision:1}},trusted);
  // Never accept an independent child replay as a new composite commit.
  // No candidate is returned on denial; neither record has been written.
  if(child.action!=='commit')return child.action==='deny'?child:deny('request-id-reused');
  const childReceipt=child.room.operations.scheduleWrites[uid][childId];
  const marker={kind:compositeKind,taskKey:id,revision:1,digest,authorUid:uid,committedAt:now,scheduleRevision,scheduleReceiptDigest:childReceipt.digest};
  if(!pairedScheduleReceipt(child.room,uid,requestId,marker,scheduleId))return deny('room-unavailable');
  return {action:'commit',...ack,room:{...child.room,operations:{...child.room.operations,taskLifecycleWrites:{...allWrites,[uid]:{...writes,[requestId]:marker}}}}};
}
export function planStagedTaskLifecycle(room,intent,trusted){
  return planTaskLifecycle(room,intent,trusted);
}
// Production-only opt-in wrapper. The original lifecycle validator stays closed.
export function planRoomDetailedTaskCreationV1(room,intent,trusted){
  return planTaskLifecycle(room,intent,trusted,null,true);
}
// Production-only ordinary duplication, with server-derived source fields.
export function planRoomTaskDuplicateV1(room,intent,trusted){
  return planTaskLifecycle(room,intent,trusted,null,false,false,false,true);
}
// Internal-only recurring creation. No HTTP route or browser capability yet.
export function planRoomRecurringTaskCreationV1(room,intent,trusted){
  return planTaskLifecycle(room,intent,trusted,null,true,true);
}
// Internal common entry: choose the established planner inside its verified
// transaction scope. The browser does not choose a history/replay mode.
function recurringPlannerMode(operations,roomId,root){
  const mode=readRecurringLifecycleModeV1(operations,roomId,root);
  return mode==='original'?false:mode==='middle'?true:mode;
}
const recurringSeriesReviewer=afterRemoval=>afterRemoval==='repeated'?reviewCommittedRecurringRepeatedMiddleSeriesV1:afterRemoval==='root'?reviewCommittedRecurringRootRemovedSeriesV1:afterRemoval==='tail'?reviewCommittedRecurringTailSkipSeriesV1:afterRemoval==='stopped'?reviewCommittedRecurringStoppedSeriesV1:afterRemoval?reviewCommittedRecurringTaskSeriesV1:reviewRecurringTaskSeriesV1;
// Only a bounded authoritative snapshot matching the already scoped task
// collection can supply editor hints. Do not return a full room or receipt.
export function projectRoomRecurringEditorHintsV1(room,scope,rawTasks){
  try{
    if(!record(room)||scanStagedRoom(room).status!=='ok'||!scope?.canWriteShared||!safeKey(scope.uid)||!safeKey(scope.roomId)||!['editor','admin'].includes(scope.role))return null;
    const member=room.access?.members?.[scope.uid],profile=room.internal?.identities?.[scope.uid];
    if(member!==scope.role||!isActiveApprovedIdentity(profile)||profile.displayName!==scope.displayName)return null;
    const tasks=room.shared?.tasks??{};
    if(!record(tasks)||!record(rawTasks??{})||Object.keys(tasks).length>500||!isDeepStrictEqual(tasks,rawTasks??{}))return null;
    const hints=new Map(),seriesByRoot=new Map();
    for(const [id,row] of Object.entries(tasks)){
      const root=row?.recurrenceRule?.seriesId;
      if(!taskKey(root)||!validStagedTaskTransitionStatus(row.status)||!Number.isSafeInteger(row.revision)||row.revision<1||row.revision>=Number.MAX_SAFE_INTEGER-1||projectStagedTaskLifecycleStatus(row,id,tasks,{includeCustom:true})!==null)continue;
      if(!seriesByRoot.has(root)){
        const mode=recurringPlannerMode(room.operations,scope.roomId,root);
        const series=mode===null?null:recurringSeriesReviewer(mode)(room,id,scope.roomId);
        seriesByRoot.set(root,series?.root===root?{series,mode}:null);
      }
      const result=seriesByRoot.get(root);if(!result)continue;
      const {series,mode}=result,index=series.ids.indexOf(id);
      if(index<0||!inspectTaskEditContractV577(row,{...row,revision:row.revision+1},{taskKey:id,expectedRevision:row.revision}).candidateCompatible)continue;
      const original=mode===false,tail=index===series.ids.length-1;
      const canEditCadence=original&&tail&&series.ids.length===1;
      const canEditRule=original&&tail&&(canEditCadence||series.repeat.method!=='dates');
      const hint={status:row.status,repeat:series.repeat,canEditRule,canEditCadence,
        deleteScopes:original?['one','following','all']:(mode===true||mode==='repeated')&&index>0&&!tail?['one']:[]};
      if(validRecurringTaskEditorHintV1(hint))hints.set(id,hint);
    }
    return hints;
  }catch{return null;}
}
export function planRoomRecurringTaskCreationUnifiedV1(room,intent,trusted){
  return planTaskLifecycle(room,intent,trusted,null,true,true,'unified');
}
// Replay only: do not introduce a second creation path for fresh requests.
export function planRoomRecurringTaskCreationAfterMiddleRemovalV1(room,intent,trusted){
  return planTaskLifecycle(room,intent,trusted,null,true,true,true);
}
export function planRoomRecurringTaskCreationAfterStopV1(room,intent,trusted){
  return planTaskLifecycle(room,intent,trusted,null,true,true,'stopped');
}
export function planRoomRecurringTaskCreationAfterTailSkipV1(room,intent,trusted){
  return planTaskLifecycle(room,intent,trusted,null,true,true,'tail');
}
export function planRoomRecurringTaskCreationAfterRepeatedMiddleRemovalV1(room,intent,trusted){
  return planTaskLifecycle(room,intent,trusted,null,true,true,'repeated');
}
function detailedCreatedTask(id,uid,requestId,author,now,values,repeat=null){
  const row=createdTask(id,uid,requestId,author,now,values);
  // Firebase RTDB elides empty arrays. Store absence, not a promise that an
  // empty list will survive the transaction. Nonempty lists retain all data.
  if(!row.tags.length)delete row.tags;
  if(!row.checklist.length)delete row.checklist;
  return repeat?buildRecurringTaskRootV1(row,repeat,now):row;
}
// Reference exemptions are intentionally private, never a client or caller
// supplied option to the existing exported task mutation API.
function planTaskLifecycle(room,intent,trusted,allowedPaths=null,detailedCreate=false,recurringCreate=false,recurringReplayAfterRemoval=false,duplicateCreate=false){
  try{
    if(!record(room))return deny('room-unavailable');
    if(!(duplicateCreate?validTaskDuplicateIntentV1(intent):recurringCreate?validRecurringTaskCreationV1(intent):detailedCreate?validDetailedTaskCreationV1(intent):validStagedTaskLifecycleIntent(intent))||!record(trusted)||!safeKey(trusted.uid)||!Number.isSafeInteger(trusted.now)||trusted.now<=0)return deny('invalid-intent');
    const {uid,now}=trusted,{kind,requestId}=intent;
    const members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||!label(identities[uid].displayName))return deny('not-authorized');
    const author=identities[uid].displayName;
    const shared=map(room,'shared'),operations=map(room,'operations');
    if(!shared||!operations)return deny('room-unavailable');
    const tasks=map(shared,'tasks'),allWrites=map(operations,'taskLifecycleWrites'),tombstones=map(operations,'taskLifecycleTombstones');
    if(!tasks||!allWrites||!tombstones)return deny('room-unavailable');
    const writes=map(allWrites,uid);if(!writes)return deny('room-unavailable');
    if(kind===compositeKind)return planTaskFromSchedule(room,intent,trusted,{author,shared,operations,tasks,allWrites,writes,tombstones});
    const creating=kind==='create'||duplicateCreate;
    const id=creating?stagedTaskCreateKey(uid,requestId):intent.taskKey;
    const rev=creating?1:intent.expectedRevision+1;
    const repeat=recurringCreate?canonicalTaskRecurrenceV1(intent.repeat):null;
    if(recurringCreate&&(!repeat||!safeKey(trusted.roomId)||!boundedDeleteReviewRoom(room)))return deny('unreviewed-room-or-recurring-rule');
    if(recurringReplayAfterRemoval==='unified'){
      const mode=recurringPlannerMode(operations,trusted.roomId,id);
      // Do not replay a deleted original root, or recreate it from a retry.
      if(mode===null||mode==='root')return deny('unreviewed-series');
      recurringReplayAfterRemoval=mode;
    }
    const detailedValues=detailedCreate?normalizedCompositeValues(intent.values):null;
    const payload=detailedCreate?compositeFields.map(key=>detailedValues[key]):kind==='create'?[intent.title.trim(),intent.description.trim()]:kind==='status'?[intent.status,intent.completedMemo.trim()]:[];
    const approvedDelete=kind==='delete'&&own(intent,'scheduleUnlinkApproval');
    if(approvedDelete&&!safeKey(trusted.roomId))return deny('invalid-intent');
    if(duplicateCreate&&!safeKey(trusted.roomId))return deny('invalid-intent');
    const digest=duplicateCreate?hash(['task-duplicate-v1',trusted.roomId,id,intent.taskKey,intent.expectedRevision]):recurringCreate?hash(['task-recurring-create-v1',trusted.roomId,id,rev,...payload,repeat]):detailedCreate?hash(['task-detailed-create-v1',id,rev,...payload]):approvedDelete?hash(['task-lifecycle-delete-review-v1',trusted.roomId,id,rev,intent.scheduleUnlinkApproval]):kind==='status'?stagedTaskStatusReceiptDigest(id,rev,...payload):hash(['task-lifecycle-v1',kind,id,rev,...payload]);
    const receiptKind=recurringCreate?'create-recurring':kind;
    const recurrenceDigest=recurringCreate?recurringRuleProofV1(trusted.roomId,id,repeat):null;
    if(recurringCreate&&!recurrenceDigest)return deny('invalid-recurring-rule');
    if(own(writes,requestId)){
      const previous=writes[requestId];
      if(!record(previous)||previous.digest!==digest||previous.kind!==receiptKind||previous.taskKey!==id||previous.revision!==rev||previous.authorUid!==uid||!receiptState(tasks,tombstones,id,kind,rev))return deny('request-id-reused');
      if(duplicateCreate&&!validDuplicateReceipt(previous,tasks[id]))return deny('request-id-reused');
      if(detailedCreate){
        if(!exact(previous,['kind','taskKey','revision','digest','authorUid','committedAt',...(recurringCreate?['recurrenceDigest']:[])])||!Number.isSafeInteger(previous.committedAt)||previous.committedAt<=0||recurringCreate&&previous.recurrenceDigest!==recurrenceDigest)return deny('request-id-reused');
        if(recurringCreate&&!(recurringReplayAfterRemoval==='repeated'?reviewCommittedRecurringRepeatedMiddleSeriesV1:recurringReplayAfterRemoval==='tail'?reviewCommittedRecurringTailSkipSeriesV1:recurringReplayAfterRemoval==='stopped'?reviewCommittedRecurringStoppedSeriesV1:recurringReplayAfterRemoval?reviewCommittedRecurringTaskSeriesV1:reviewRecurringTaskSeriesV1)(room,id,trusted.roomId))return deny('unreviewed-series');
        const saved=tasks[id];
        // A current revision-one row must contain the exact created fields.
        // A later revision or tombstone is a legitimate historical replay.
        if(saved?.revision===1&&(!label(saved.createdBy)||!isDeepStrictEqual(saved,detailedCreatedTask(id,uid,requestId,saved.createdBy,previous.committedAt,detailedValues,repeat))))return deny('request-id-reused');
      }
      if(kind==='delete'&&reviewTaskStartV1(shared,id)?.record!==null)return deny('request-id-reused');
      if(approvedDelete){
        if(!exact(previous,['kind','taskKey','revision','digest','authorUid','committedAt','unlinkReceiptDigest'])||!digestHex(previous.unlinkReceiptDigest)||!Number.isSafeInteger(previous.committedAt)||previous.committedAt<=0||!boundedDeleteReviewRoom(room))return deny('request-id-reused');
        const evidence=unlinkReceiptEvidence(room,uid,requestId,previous.committedAt);
        if(!evidence||evidence.digest!==previous.unlinkReceiptDigest)return deny('request-id-reused');
      }
      return {action:'replayed',taskKey:id,revision:rev};
    }
    if(recurringReplayAfterRemoval)return deny('unreviewed-series');
    if(own(tombstones,id))return deny('deleted-id');
    if(approvedDelete){
      // Recompute the reviewed effect against the current transaction snapshot.
      // The plain intent cannot recurse into the approval path; its candidate
      // is discarded unless the exact original confirmation still matches.
      const {scheduleUnlinkApproval,...plain}=intent;
      const prepared=prepareReviewedTaskDeletion(room,plain,trusted);
      if(prepared.action!=='prepared')return prepared;
      if(prepared.confirmation!==scheduleUnlinkApproval)return deny('stale-delete-review');
      const next=prepared.candidate,marker=next.operations.taskLifecycleWrites[uid][requestId];
      const candidate={...next,operations:{...next.operations,taskLifecycleWrites:{...next.operations.taskLifecycleWrites,[uid]:{...next.operations.taskLifecycleWrites[uid],[requestId]:{...marker,digest,unlinkReceiptDigest:prepared.unlinkReceiptDigest}}}}};
      // Ensure the newly committed state fits the same bound as historical
      // replay, including the extra receipt data.
      if(!boundedDeleteReviewRoom(candidate))return deny('unreviewed-room');
      return {action:'commit',taskKey:id,revision:rev,room:candidate};
    }
    const nextTasks={...tasks},nextTombstones={...tombstones};let nextShared=shared;
    if(creating){
      if(own(tasks,id))return deny('record-conflict');
      if(duplicateCreate){
        const source=own(tasks,intent.taskKey)?tasks[intent.taskKey]:null;
        if(!record(source)||source.revision!==intent.expectedRevision)return deny('stale-or-missing-task');
        if(!Reflect.ownKeys(source).every(key=>duplicateSourceFields.has(key))||projectStagedTaskLifecycleStatus(source,intent.taskKey,tasks,{includeCustom:true})===null)return deny('unreviewed-task');
        const values=taskDuplicateValuesV1({title:source.title,description:source.description??'',details:projectTaskDetailFieldsV1(source),collections:projectTaskCollectionsV1(source)});
        const options=projectStagedScheduleOptions(room.internal?.meta);
        if(!values||!options||Object.keys(tasks).length>=500||!options.assignees.includes(values.assignee)||!options.categories.includes(values.category))return deny('unreviewed-assignment-or-capacity');
        const settings=projectOwnStatusSettings(room.personal?.[uid]?.statusSettings??null,uid);
        if(settings===undefined)return deny('unreviewed-status');
        const initial=settings?.statuses.find(status=>status!==completed)??stagedTaskDefaultStatuses[0];
        if(!validStagedTaskTransitionStatus(initial)||initial===completed)return deny('unreviewed-status');
        if(!isExplicitNonrecurringTask({recurrence:'none'},id,tasks)||reviewTaskStartV1(shared,id)?.record!==null)return deny('record-conflict');
        // Preserve source content exactly; ordinary creation's trimming is
        // appropriate for new user input, not an existing reviewed record.
        const row=detailedCreatedTask(id,uid,requestId,author,now,{...values,status:initial});
        row.history=[taskHistoryEntry(uid,requestId,author,now,'「'+source.title+'」を複製して作成しました。')];
        nextTasks[id]=row;
      }else if(detailedCreate){
        const options=projectStagedScheduleOptions(room.internal?.meta);
        if(Object.keys(tasks).length>=500||!options||!options.assignees.includes(detailedValues.assignee)||!options.categories.includes(detailedValues.category))return deny('unreviewed-assignment-or-capacity');
        if(recurringCreate&&!isExplicitNonrecurringTask({recurrence:'none'},id,tasks))return deny('incoming-recurrence-conflict');
        nextTasks[id]=detailedCreatedTask(id,uid,requestId,author,now,detailedValues,repeat);
        if(!nextTasks[id])return deny('invalid-recurring-rule');
      }else nextTasks[id]=createdTask(id,uid,requestId,author,now,{title:payload[0],description:payload[1]});
    }else{
      const before=tasks[id];
      if(!record(before)||before.revision!==intent.expectedRevision)return deny('stale-or-missing-task');
      if(kind==='status'){
        if(!reviewableStatusSource(before,id,tasks))return deny('unreviewed-task');
        const issue=reviewStagedTaskStatusTransition(room,uid,before.status,intent.status);
        if(issue)return deny(issue);
        const prerequisiteIssue=prerequisiteCompletionIssue(room,id,intent.status);if(prerequisiteIssue)return deny(prerequisiteIssue);
      }else if(!standalone(before,id))return deny('unreviewed-task');
      if(kind==='delete'){
        if(!createdHere(allWrites,id,room))return deny('unreviewed-task');
        nextShared=removeTaskStartV1(shared,id);if(!nextShared)return deny('unreviewed-task-start');
        if(hasDependency({...room,shared:nextShared},tasks,id,allowedPaths))return deny('dependent-task');
        delete nextTasks[id];nextTombstones[id]=rev;
      }else{
        const after=buildStagedTaskStatusRow(before,{taskKey:id,expectedRevision:intent.expectedRevision,status:intent.status,completedMemo:payload[1],uid,requestId,author,now});
        if(!after)return deny('unreviewed-task');
        nextTasks[id]=after;
      }
    }
    const candidate={...room,shared:{...nextShared,tasks:nextTasks},operations:{...operations,taskLifecycleWrites:{...allWrites,[uid]:{...writes,[requestId]:{kind:receiptKind,taskKey:id,revision:rev,digest,authorUid:uid,committedAt:now,...(recurringCreate?{recurrenceDigest}:{}),...(duplicateCreate?{copyDigest:duplicateRowDigest(nextTasks[id])}:{})}}},...(kind==='delete'?{taskLifecycleTombstones:nextTombstones}:{})}};
    if(recurringCreate&&!reviewRecurringTaskSeriesV1(candidate,id,trusted.roomId))return deny('unreviewed-room');
    return {action:'commit',taskKey:id,revision:rev,room:candidate};
  }catch{return deny('invalid-room-or-intent');}
}

// One room transaction: existing ordinary status planner remains the only
// status/history writer. The parent ledger contains digests, not task links.
const bulkChildId=(roomId,uid,requestId,taskKey)=>'taskBulk_'+hash([roomId,uid,requestId,taskKey]);
// Sort record keys without collapsing the distinction between arrays and records.
const bulkRowDigest=row=>hash(['task-bulk-row-v1',JSON.stringify(row,(_,value)=>record(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value)]);
export function planRoomTaskBulkStatusV1(room,intent,trusted){
  try{
    if(!record(room)||scanStagedRoom(room).status!=='ok')return deny('room-unavailable');
    if(!validTaskBulkIntentV1(intent)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!Number.isSafeInteger(trusted.now)||trusted.now<=0)return deny('invalid-intent');
    const {uid,roomId,now}=trusted,{requestId,status,items}=intent;
    const members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||!label(identities[uid].displayName))return deny('not-authorized');
    const shared=map(room,'shared'),ops=map(room,'operations');
    if(!shared||!ops)return deny('room-unavailable');
    const tasks=map(shared,'tasks'),tombstones=map(ops,'taskLifecycleTombstones'),allBulk=map(ops,'taskBulkWrites'),allWrites=map(ops,'taskLifecycleWrites');
    if(!tasks||!tombstones||!allBulk||!allWrites)return deny('room-unavailable');
    const bulk=map(allBulk,uid),writes=map(allWrites,uid);if(!bulk||!writes)return deny('room-unavailable');
    const changed=items.filter(item=>item.expectedStatus!==status),count=changed.length;
    const digest=hash(['task-bulk-status-v1',roomId,uid,requestId,status,items.map(item=>[item.taskKey,item.expectedRevision,item.expectedStatus])]);
    const child=item=>({kind:'status',requestId:bulkChildId(roomId,uid,requestId,item.taskKey),taskKey:item.taskKey,expectedRevision:item.expectedRevision,status,completedMemo:''});
    const prior=own(bulk,requestId)?bulk[requestId]:null;
    function childEvidence(state,item,committedAt,rowDigest){
      const command=child(item),marker=state.operations?.taskLifecycleWrites?.[uid]?.[command.requestId],rev=item.expectedRevision+1;
      if(!exact(marker,['kind','taskKey','revision','digest','authorUid','committedAt'])||marker.kind!=='status'||marker.taskKey!==item.taskKey||marker.revision!==rev||marker.digest!==stagedTaskStatusReceiptDigest(item.taskKey,rev,status,'')||marker.authorUid!==uid||marker.committedAt!==committedAt||!digestHex(rowDigest))return null;
      if(planStagedTaskLifecycle(state,command,trusted).action!=='replayed')return null;
      const saved=state.shared?.tasks?.[item.taskKey];
      if(saved?.revision===rev&&bulkRowDigest(saved)!==rowDigest)return null;
      return [command.requestId,marker.digest,marker.revision,marker.committedAt,rowDigest];
    }
    if(own(bulk,requestId)){
      if(!exact(prior,['kind','digest','authorUid','committedAt','count','proof','rowDigests'])||prior.kind!=='bulk-status'||prior.digest!==digest||prior.authorUid!==uid||prior.count!==count||!Number.isSafeInteger(prior.committedAt)||prior.committedAt<=0||!digestHex(prior.proof)||!Array.isArray(prior.rowDigests)||prior.rowDigests.length!==count||Reflect.ownKeys(prior.rowDigests).length!==count+1)return deny('request-id-reused');
      const evidence=changed.map((item,i)=>childEvidence(room,item,prior.committedAt,prior.rowDigests[i]));
      if(evidence.some(x=>!x)||hash([digest,evidence])!==prior.proof)return deny('request-id-reused');
      // Unchanged selected tasks were reviewed but deliberately not written.
      // A later edit or tombstone does not undo that historical review.
      for(const item of items.filter(item=>item.expectedStatus===status)){
        if(!receiptState(tasks,tombstones,item.taskKey,'status',item.expectedRevision)||tasks[item.taskKey]?.revision===item.expectedRevision&&tasks[item.taskKey].status!==status)return deny('request-id-reused');
      }
      return {action:'replayed',requestId,count};
    }
    // Validate every selected row before producing any candidate. Ineligible
    // recurrence, missing rows and stale/no-op selection revisions all fail.
    for(const item of items){
      const row=own(tasks,item.taskKey)?tasks[item.taskKey]:null;
      if(!row||own(tombstones,item.taskKey)||row.revision!==item.expectedRevision||projectStagedTaskLifecycleStatus(row,item.taskKey,tasks,{includeCustom:true})!==item.expectedStatus)return deny('stale-or-unreviewed-task');
    }
    // Bulk completion reviews the original snapshot, not earlier staged children.
    // A selection cannot implicitly complete its own pending prerequisites.
    for(const item of changed){const issue=prerequisiteCompletionIssue(room,item.taskKey,status);if(issue)return deny(issue);}
    let next=room;
    const evidence=[],rowDigests=[];
    for(const item of changed){
      const command=child(item);
      if(own(writes,command.requestId))return deny('request-id-reused');
      const planned=planStagedTaskLifecycle(next,command,trusted);
      if(planned.action!=='commit')return planned.action==='deny'?planned:deny('request-id-reused');
      next=planned.room;
      const rowDigest=bulkRowDigest(next.shared.tasks[item.taskKey]),proof=childEvidence(next,item,now,rowDigest);
      if(!proof)return deny('room-unavailable');
      evidence.push(proof);rowDigests.push(rowDigest);
    }
    const marker={kind:'bulk-status',digest,authorUid:uid,committedAt:now,count,proof:hash([digest,evidence]),rowDigests};
    const candidate={...next,operations:{...next.operations,taskBulkWrites:{...allBulk,[uid]:{...bulk,[requestId]:marker}}}};
    if(scanStagedRoom(candidate).status!=='ok')return deny('room-capacity-headroom');
    return {action:'commit',requestId,count,room:candidate};
  }catch{return deny('invalid-room-or-intent');}
}

// Internal-only recurrence status mutation. Keep ordinary lifecycle, bulk and
// task-edit guards closed. The caller must supply one trusted room transaction.
export function planRoomRecurringTaskStatusV1(room,intent,trusted){return planRecurringStatus(room,intent,trusted,false);}
export function planRoomRecurringTaskStatusUnifiedV1(room,intent,trusted){return planRecurringStatus(room,intent,trusted,'unified');}
// Internal candidate only. The public dispatcher must not select this path
// until the completed recurrence lifecycle and deployment gates are approved.
export function planRoomRecurringTaskStatusAfterMiddleRemovalV1(room,intent,trusted){return planRecurringStatus(room,intent,trusted,true);}
export function planRoomRecurringTaskStatusAfterStopV1(room,intent,trusted){return planRecurringStatus(room,intent,trusted,'stopped');}
export function planRoomRecurringTaskStatusAfterTailSkipV1(room,intent,trusted){return planRecurringStatus(room,intent,trusted,'tail');}
export function planRoomRecurringTaskStatusAfterRootRemovalV1(room,intent,trusted){return planRecurringStatus(room,intent,trusted,'root');}
export function planRoomRecurringTaskStatusAfterRepeatedMiddleRemovalV1(room,intent,trusted){return planRecurringStatus(room,intent,trusted,'repeated');}
function planRecurringStatus(room,intent,trusted,afterRemoval){
  try{
    if(!record(room)||!validRecurringTaskStatusIntentV1(intent)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!Number.isSafeInteger(trusted.now)||trusted.now<=0||trusted.now>8640000000000000)return deny('invalid-intent');
    const {uid,roomId,now}=trusted,{requestId,taskKey:id,expectedRevision,status}=intent;
    const members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||!label(identities[uid].displayName))return deny('not-authorized');
    const author=identities[uid].displayName,completedMemo=intent.completedMemo.trim(),rev=expectedRevision+1;
    if(afterRemoval==='unified'){
      if(scanStagedRoom(room).status!=='ok'||!record(room.shared?.tasks)||!own(room.shared.tasks,id))return deny('unreviewed-series');
      const mode=recurringPlannerMode(room.operations,roomId,room.shared.tasks[id]?.recurrenceRule?.seriesId);
      if(mode===null)return deny('unreviewed-series');
      afterRemoval=mode;
    }
    const reviewSeries=recurringSeriesReviewer(afterRemoval);
    const series=reviewSeries(room,id,roomId);
    if(!series)return deny('unreviewed-series');
    const shared=room.shared,tasks=shared.tasks,before=tasks[id],operations=room.operations,allWrites=operations.taskLifecycleWrites,writes=map(allWrites,uid);
    if(!writes)return deny('room-unavailable');
    const digest=recurringStatusDigestV1(roomId,uid,intent);
    if(own(writes,requestId)){
      const receipt=writes[requestId],events=before.history.filter(event=>event?.id===stagedTaskHistoryId(uid,requestId));
      const suffix='」から「'+status+'」へ変更しました。'+(completedMemo?' 完了メモ：'+completedMemo:'');
      // A pre-removal completion can replay its exact historical successor
      // without resurrecting it. The composed reviewer proves the old edge.
      const removed=series.removals?.find(slot=>slot.id===receipt?.successorId)??series.removal;
      const historicalSuccessor=Boolean(afterRemoval&&removed&&receipt?.successorId===removed.id&&removed.parentId===id&&receipt.successorDate===removed.occurrenceDate&&receipt.committedAt<=removed.committedAt);
      if(!exact(receipt,['kind','taskKey','revision','digest','authorUid','committedAt','successorId','successorDate'])||receipt.kind!=='recurring-status'||receipt.taskKey!==id||receipt.revision!==rev||receipt.digest!==digest||receipt.authorUid!==uid||!Number.isSafeInteger(receipt.committedAt)||receipt.committedAt<=0||before.revision<rev||events.length!==1||events[0].createdAt!==receipt.committedAt||typeof events[0].text!=='string'||!events[0].text.startsWith('状態を「')||!events[0].text.endsWith(suffix)||typeof receipt.successorId!=='string'||typeof receipt.successorDate!=='string'||Boolean(receipt.successorId)!==Boolean(receipt.successorDate)||receipt.successorId&&(status!==completed||!historicalSuccessor&&(before.nextRecurringTaskId!==receipt.successorId||tasks[receipt.successorId]?.recurrenceRule?.occurrenceDate!==receipt.successorDate)))return deny('request-id-reused');
      if(before.revision===rev&&(before.status!==status||before.completedMemo!==completedMemo||before.completedAt!==(status===completed?receipt.committedAt:0)||before.updatedBy!==events[0].author||before.updatedAt<receipt.committedAt))return deny('request-id-reused');
      return {action:'replayed',taskKey:id,revision:rev,successorId:receipt.successorId,successorDate:receipt.successorDate};
    }
    if(before.revision!==expectedRevision)return deny('stale-or-missing-task');
    if(before.history.some(event=>event?.id===stagedTaskHistoryId(uid,requestId)))return deny('request-id-reused');
    const issue=reviewStagedTaskStatusTransition(room,uid,before.status,status);
    if(issue)return deny(issue);
    const prerequisiteIssue=prerequisiteCompletionIssue(room,id,status);if(prerequisiteIssue)return deny(prerequisiteIssue);
    const after=buildStagedTaskStatusRow(before,{taskKey:id,expectedRevision,status,completedMemo,uid,requestId,author,now});
    if(!after)return deny('unreviewed-task');
    const generation=(afterRemoval==='repeated'?prepareRecurringTaskGenerationAfterRepeatedMiddleRemovalV1:afterRemoval==='root'?prepareRecurringTaskGenerationAfterRootRemovalV1:afterRemoval==='tail'?prepareRecurringTaskGenerationAfterTailSkipV1:afterRemoval==='stopped'?prepareRecurringTaskGenerationAfterStopV1:afterRemoval?prepareRecurringTaskGenerationAfterMiddleRemovalV1:prepareRecurringTaskGenerationV1)(room,id,after,{uid,roomId,requestId,author,now});
    if(!generation||!inspectTaskEditContractV577(before,generation.parent,{taskKey:id,expectedRevision}).candidateCompatible)return deny('unreviewed-series');
    const {parent,child}=generation,successorId=child?.id??'',successorDate=child?.recurrenceRule.occurrenceDate??'';
    const nextTasks={...tasks,[id]:parent,...(child?{[child.id]:child}:{})};
    const receipt={kind:'recurring-status',taskKey:id,revision:rev,digest,authorUid:uid,committedAt:now,successorId,successorDate};
    const candidate={...room,shared:{...shared,tasks:nextTasks},operations:{...operations,taskLifecycleWrites:{...allWrites,[uid]:{...writes,[requestId]:receipt}}}};
    if(!reviewSeries(candidate,id,roomId))return deny('unreviewed-room');
    return {action:'commit',taskKey:id,revision:rev,successorId,successorDate,room:candidate};
  }catch{return deny('invalid-room-or-intent');}
}

// Internal V2 contract: the verified room scope and clock come from the
// trusted boundary, not the request. The current V1 validator rejects V2.
function mixedDeleteScope(room,scope){
  if(!record(room)||!record(scope)||!safeKey(scope.uid)||!safeKey(scope.roomId))return false;
  const {uid,role,displayName,canWriteShared}=scope,members=room.access?.members,identities=room.internal?.identities;
  return canWriteShared===true&&['editor','admin'].includes(role)&&label(displayName)&&record(members)&&own(members,uid)&&members[uid]===role&&record(identities)&&own(identities,uid)&&isActiveApprovedIdentity(identities[uid])&&identities[uid].displayName===displayName;
}
const validMixedPlain=intent=>validStagedTaskLifecycleIntent(intent)&&intent.kind==='delete'&&exact(intent,fields.delete);
export function validStagedTaskDeletionV2Intent(intent){
  if(!exact(intent,[...fields.delete,'effectsApproval'])||!digestHex(intent.effectsApproval))return false;
  const {effectsApproval,...plain}=intent;return validMixedPlain(plain);
}
const mixedParentDigest=(scope,intent,confirmation)=>hash(['task-lifecycle-delete-review-v2',scope.roomId,scope.uid,intent.requestId,intent.taskKey,intent.expectedRevision,confirmation]);
function verifyMixedDeletion(room,intent,scope,confirmation){
  const {uid,roomId}=scope,{taskKey:id,requestId,expectedRevision}=intent;
  if(!boundedDeleteReviewRoom(room))return null;
  const operations=room.operations,shared=room.shared;if(!record(operations)||!record(shared))return null;
  const tasks=map(shared,'tasks'),archives=map(operations,'taskKnowledgeArchives'),allWrites=map(operations,'taskLifecycleWrites'),writes=allWrites&&map(allWrites,uid);
  if(!tasks||!archives||!writes||!own(writes,requestId)||!own(archives,id))return null;
  const parent=writes[requestId],archive=archives[id];
  const proof=verifyStagedTaskKnowledgeArchive(room,id,roomId);
  if(!proof||archive.authorUid!==uid||archive.requestId!==requestId||archive.expectedRevision!==expectedRevision||archive.confirmation!==confirmation||parent.digest!==mixedParentDigest(scope,intent,confirmation))return null;
  const evidence=unlinkReceiptEvidence(room,uid,requestId,parent.committedAt);
  if(!evidence||evidence.digest!==parent.unlinkReceiptDigest||hasDependency(room,tasks,id,[...proof.allowedTaskReferencePaths,['operations','taskKnowledgeArchives',id]]))return null;
  return {taskKey:id,revision:parent.revision};
}
function prepareMixedDeletion(room,intent,scope,now){
  const trusted={uid:scope.uid,roomId:scope.roomId,now};
  const knowledgeReview=reviewStagedTaskKnowledgeEffects(room,intent,scope);
  if(knowledgeReview.status!=='reviewed')return deny('unreviewed-knowledge');
  const schedules=prepareScheduleUnlinks(room,intent,trusted);
  if(schedules.action!=='prepared')return schedules;
  const {before,affected}=schedules,{taskKey:id,requestId,expectedRevision}=intent,{uid,roomId,role,displayName}=scope;
  const start=reviewTaskStartV1(room.shared,id);if(!start)return deny('unreviewed-task-start');
  const confirmation=hash(['task-delete-review-v2',roomId,uid,role,displayName,requestId,id,expectedRevision,canonicalDeleteSnapshot(before),...(start.record?['task-start-date-v1',canonicalDeleteSnapshot(start.record)]:[]),affected.map(([key,row])=>[key,canonicalDeleteSnapshot(row)]),knowledgeReview.evidenceDigest]);
  const knowledge=prepareStagedTaskKnowledgeRemoval(schedules.candidate,intent,scope,{now,evidenceDigest:knowledgeReview.evidenceDigest,confirmation});
  if(knowledge.action!=='prepared')return knowledge;
  // Ordinary schedule-only deletion belongs to the unchanged V1 interface.
  if(!knowledge.archive)return deny('knowledge-review-not-needed');
  const parentIntent={...intent,expectedRevision:knowledge.archive.taskRevision};
  const deletion=planTaskLifecycle(knowledge.room,parentIntent,trusted,knowledge.allowedTaskReferencePaths);
  if(deletion.action!=='commit')return deny('unreviewed-task-deletion');
  const evidence=unlinkReceiptEvidence(deletion.room,uid,requestId,now);
  if(!evidence||evidence.count!==affected.length)return deny('unreviewed-schedule');
  const next=deletion.room,ops=next.operations,writes=ops.taskLifecycleWrites,marker=writes[uid][requestId];
  const candidate={...next,operations:{...ops,taskKnowledgeArchives:{...ops.taskKnowledgeArchives,[id]:knowledge.archive},taskLifecycleWrites:{...writes,[uid]:{...writes[uid],[requestId]:{...marker,digest:mixedParentDigest(scope,intent,confirmation),unlinkReceiptDigest:evidence.digest,knowledgeArchiveDigest:knowledge.archiveDigest}}}}};
  const ack=verifyMixedDeletion(candidate,intent,scope,confirmation);
  if(!ack)return deny('unreviewed-room');
  return {action:'prepared',candidate,ack,confirmation,task:{id,title:before.title,revision:before.revision},schedules:affected.map(([id,row])=>({id,title:row.title,startAt:row.startAt,endAt:row.endAt,revision:row.revision})),knowledge:knowledgeReview.knowledge};
}
export function reviewStagedTaskDeletionV2(room,intent,scope,now){
  try{
    if(!validMixedPlain(intent)||!Number.isSafeInteger(now)||now<=0||!record(room)||!record(scope)||!safeKey(scope.uid)||!safeKey(scope.roomId))return {status:'unreviewed'};
    if(!mixedDeleteScope(room,scope))return {status:'forbidden'};
    const result=prepareMixedDeletion(room,intent,scope,now);
    if(result.action!=='prepared')return {status:result.reason==='unreviewed-room'?'unreviewed':'conflict'};
    return {status:'eligible',task:result.task,schedules:result.schedules,knowledge:result.knowledge,confirmation:result.confirmation};
  }catch{return {status:'unreviewed'};}
}
export function planStagedTaskDeletionV2(room,intent,scope,now){
  try{
    if(!validStagedTaskDeletionV2Intent(intent)||!Number.isSafeInteger(now)||now<=0)return deny('invalid-intent');
    const {effectsApproval,...plain}=intent;
    if(!mixedDeleteScope(room,scope))return deny('not-authorized');
    const {uid}=scope,{taskKey:id,requestId}=plain,operations=map(room,'operations');
    if(!operations)return deny('room-unavailable');
    const allWrites=map(operations,'taskLifecycleWrites'),writes=allWrites&&map(allWrites,uid),tombstones=map(operations,'taskLifecycleTombstones');
    if(!writes||!tombstones)return deny('room-unavailable');
    if(own(writes,requestId)){
      const ack=verifyMixedDeletion(room,plain,scope,effectsApproval);
      return ack?{action:'replayed',...ack}:deny('request-id-reused');
    }
    if(own(tombstones,id))return deny('deleted-id');
    const prepared=prepareMixedDeletion(room,plain,scope,now);
    if(prepared.action!=='prepared')return prepared;
    if(prepared.confirmation!==effectsApproval)return deny('stale-delete-review');
    return {action:'commit',...prepared.ack,room:prepared.candidate};
  }catch{return deny('invalid-room-or-intent');}
}

// Read-only consistency check for a previously authorized knowledge replay.
// Reconstruct the historical parent identity solely for receipt verification;
// this is NOT current authentication or authorization to perform a write.
export function verifyStagedTaskDeletionV2Evidence(room,id,roomId){
  try{
    if(!record(room)||!taskKey(id)||!safeKey(roomId))return false;
    const archives=room.operations?.taskKnowledgeArchives;
    if(!record(archives)||!own(archives,id))return false;
    const a=archives[id];
    if(!record(a)||!safeKey(a.authorUid)||!safeKey(a.requestId)||!digestHex(a.confirmation))return false;
    const intent={kind:'delete',taskKey:id,requestId:a.requestId,expectedRevision:a.expectedRevision};
    return validMixedPlain(intent)&&Boolean(verifyMixedDeletion(room,intent,{uid:a.authorUid,roomId},a.confirmation));
  }catch{return false;}
}
