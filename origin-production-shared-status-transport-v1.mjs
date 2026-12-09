import {validTaskSortBoardV1} from './security/formal-task-sort-v1.mjs';
import {validTaskMergeQueryV1,validTaskMergeIntentV1,taskMergeAckV1} from './security/task-merge-wire-v1.mjs';
import {validTaskFollowupIntentV1,taskFollowupAckV1} from './security/task-followup-wire-v1.mjs';
import {validTaskLinkBoardV1} from './security/task-link-board-v1.mjs';
import {validTaskLinkIntentV1,taskLinkAckV1} from './security/task-link-wire-v1.mjs';
import {validPersonalReminderIntentV1,personalReminderAckV1,validPersonalReminderBoardV1} from './security/personal-reminder-wire-v1.mjs';
import {validTaskArchiveIntentV1,validTaskArchiveBoardV1,taskArchiveAckV1} from './security/task-archive-wire-v1.mjs';
import {validRecurringBoardHintsV1} from './security/task-recurring-editor-model-v1.mjs';
import {validRecurringScopeIntentV1,prepareRecurringScopeWriteV1} from './security/task-recurring-scope-wire-v1.mjs';
import {validRecurringTaskCreationV1} from './security/task-recurrence-create-v1.mjs';
import {validRecurringTaskStatusIntentV1} from './security/task-recurring-status-wire-v1.mjs';
import {validTaskBulkIntentV1,taskBulkAckV1} from './security/task-bulk-wire-v1.mjs';
import {validTaskDuplicateIntentV1} from './security/task-duplicate-wire-v1.mjs';
import {validBusinessMemoIntentV1,validBusinessMemoProjectionV1} from './security/business-memo-wire-v1.mjs';
import {validBoardConfigIntentV1,validBoardConfigV1} from './security/board-config-wire-v1.mjs';
import {validTaskTemplateIntentV1,validTaskTemplatesV1} from './security/task-template-wire-v1.mjs';
import {isScheduleBatchV1,validScheduleBatchIntentV1,scheduleBatchAckV1} from './security/schedule-batch-wire-v1.mjs';
// Browser-safe production transport for authenticated board reads and mutations.
// No storage, cookies, automatic retry or client-side shared-task authority.
import {
  validStatusSettingsList,stagedTaskDefaultStatuses,
  validStagedTaskTransitionStatus,sameStagedTaskStatus,projectTaskStatusFields,
  validPersonalStatusSettingsIntent,projectPersonalStatusSettingsWriteAck
} from './security/staged-status-settings-contract.mjs';
import {boardReviewOperations,projectBoardReviewResponse} from './security/board-review-contract-v1.mjs';
import {validTaskDetailFieldsV1,validTaskDetailEditCommandV1,validTaskCollectionEditCommandV1} from './security/task-detail-fields-v1.mjs';
import {validTaskCollectionsV1} from './security/task-collection-fields-v1.mjs';
import {validTaskActivityCommandV1,validTaskCommentPreviewV1,validTaskCommentThreadQueryV1} from './security/task-activity-v1.mjs';
import {validInboxStateIntentV1,validInboxStateRowV1,validInboxFeedV1} from './security/inbox-state-v1.mjs';
import {validDetailedTaskCreationV1,validTodoPromotionIntentV1,todoPromotionAckV1} from './security/task-creation-fields-v1.mjs';
import {validKnowledgeQuery,validKnowledgeCommand,validMixedReviewCommand,knowledgeAck,mixedDeleteAck} from './security/board-knowledge-wire-v1.mjs';

const scopeKeys=['uid','roomId','displayName','role','canWriteShared'];
const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Reflect.ownKeys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const requestId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&
  !['constructor','prototype','__proto__'].includes(value);
const custom=value=>validStagedTaskTransitionStatus(value)&&!stagedTaskDefaultStatuses.includes(value);
const unavailable=()=>({status:'unavailable'});
const uncertain=()=>({status:'indeterminate',retrySameRequestId:true});
const readCodes=new Map([[200,new Set(['ready','not-in-use'])],[400,new Set(['invalid-request'])],[401,new Set(['unauthenticated'])],[403,new Set(['forbidden'])],[409,new Set(['conflict','unreviewed','over-limit'])],[503,new Set(['unavailable'])]]);
const writeCodes=new Map([[400,new Set(['invalid-request'])],[401,new Set(['unauthenticated'])],[403,new Set(['forbidden'])],[409,new Set(['conflict'])]]);
function validScope(scope,roomId){
  return !!scope&&(scope.status===undefined||scope.status==='bound')&&requestId(scope.uid)&&
    scope.roomId===roomId&&requestId(scope.roomId)&&typeof scope.displayName==='string'&&
    scope.displayName.length>0&&scope.displayName.length<=64&&scope.displayName===scope.displayName.trim()&&
    !/[\u0000-\u001f\u007f]/.test(scope.displayName)&&['viewer','editor','admin'].includes(scope.role)&&
    scope.canWriteShared===(scope.role!=='viewer');
}
const writableScope=(scope,roomId)=>validScope(scope,roomId)&&scope.canWriteShared===true;
const sameScope=(value,scope)=>scopeKeys.every(key=>value?.[key]===scope[key]);
const boardCollections=['tasks','schedules','knowledge','businessMemos','taskStarts','todos','stickyNotes','inbox','reminders'];
const shape=(value,required,optional=[])=>recordBody(value)&&required.every(k=>Object.hasOwn(value,k))&&
  Reflect.ownKeys(value).every(k=>required.includes(k)||optional.includes(k));
const text=(value,max)=>typeof value==='string'&&value.length<=max;
const titled=row=>text(row.title,512)&&!!row.title.trim();
const integer=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const revision=value=>integer(value,0,Number.MAX_SAFE_INTEGER-1);
const id=value=>typeof value==='string'&&value.length>0&&new TextEncoder().encode(value).length<=768&&
  !/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&
  new Date(value).toISOString().slice(0,10)===value;
const instant=value=>text(value,64)&&Number.isFinite(Date.parse(value));
const list=(values,max,check)=>Array.isArray(values)&&values.length<=max&&
  Reflect.ownKeys(values).length===values.length+1&&Array.from({length:values.length},(_,i)=>Object.hasOwn(values,i)&&check(values[i])).every(Boolean);
function validStatusFields(row){
  const fields=['lifecycleStatus','customLifecycleStatus','readOnlyStatus'].filter(key=>Object.hasOwn(row,key));
  if(!fields.length)return true;
  if(fields.length!==1)return false;
  const key=fields[0],value=row[key];
  const projected=projectTaskStatusFields(value,key==='readOnlyStatus'?null:value);
  return exact(projected,[key])&&projected[key]===value;
}
function validScheduleEditor(value){
  return shape(value,['revision','assignee','category','location','memo'],['relatedTaskId'])&&revision(value.revision)&&
    text(value.assignee,64)&&text(value.category,64)&&text(value.location,60)&&text(value.memo,1000)&&
    (!Object.hasOwn(value,'relatedTaskId')||id(value.relatedTaskId));
}
function validStickyEditor(value,noteText){
  if(!shape(value,['revisions','formatRuns','color','layout','mobileOrder'])||
    !exact(value.revisions,['content','appearance','layout','mobile'])||!Object.values(value.revisions).every(revision)||
    !['ivory','lemon','peach','mint','sky','lavender'].includes(value.color)||!integer(value.mobileOrder,0,1000000000)||
    !exact(value.layout,['x','y','width','height','zIndex','page']))return false;
  const l=value.layout;
  if(!integer(l.x,0,1400)||!integer(l.y,0,900)||!integer(l.width,220,760)||!integer(l.height,160,720)||
    !integer(l.zIndex,-1000000000,1000000000)||!integer(l.page,1,5))return false;
  let end=0;
  return list(value.formatRuns,512,run=>{
    if(!shape(run,['start','end'],['flags','color','size'])||!integer(run.start,end,noteText.length)||
      !integer(run.end,run.start+1,noteText.length)||
      (Object.hasOwn(run,'flags')&&!integer(run.flags,1,15))||
      (Object.hasOwn(run,'color')&&!['red','blue','green','purple','amber'].includes(run.color))||
      (Object.hasOwn(run,'size')&&!['small','large','xlarge','xxlarge','huge','display'].includes(run.size))||
      !(run.flags||run.color||run.size))return false;
    end=run.end;return true;
  });
}
function validBoardRow(key,row,scope){
  if(!recordBody(row)||!id(row.id))return false;
  switch(key){
    case 'tasks':return shape(row,['id','title','description','revision'],['lifecycleStatus','customLifecycleStatus','readOnlyStatus','details','collections','commentPreview','recurrenceEditor'])&&
      titled(row)&&text(row.description,2000)&&revision(row.revision)&&validStatusFields(row)&&
      (!Object.hasOwn(row,'details')||scope.canWriteShared&&(Object.hasOwn(row,'lifecycleStatus')||Object.hasOwn(row,'customLifecycleStatus'))&&validTaskDetailFieldsV1(row.details))&&(!Object.hasOwn(row,'collections')||Object.hasOwn(row,'details')&&validTaskCollectionsV1(row.collections))&&(!Object.hasOwn(row,'commentPreview')||(!Object.hasOwn(row,'readOnlyStatus')&&(Object.hasOwn(row,'lifecycleStatus')||Object.hasOwn(row,'customLifecycleStatus'))&&validTaskCommentPreviewV1(row.commentPreview)&&(scope.canWriteShared||!row.commentPreview.canAppend)));
    case 'schedules':return shape(row,['id','title','startAt','endAt'],['editor'])&&titled(row)&&instant(row.startAt)&&instant(row.endAt)&&
      (!Object.hasOwn(row,'editor')||scope.canWriteShared&&validScheduleEditor(row.editor));
    case 'knowledge':return exact(row,['id','title'])&&titled(row);
    case 'businessMemos':return exact(row,['id','title'])&&titled(row)||validBusinessMemoProjectionV1(row);
    case 'taskStarts':return exact(row,['id','date'])&&(row.date===''||day(row.date));
    case 'todos':return shape(row,['id','text','memo','completed','revision'],['completedToday'])&&text(row.text,100)&&!!row.text.trim()&&
      text(row.memo,1000)&&typeof row.completed==='boolean'&&revision(row.revision)&&(!Object.hasOwn(row,'completedToday')||row.completedToday===true&&row.completed);
    case 'stickyNotes':return shape(row,['id','text'],['editor','mobileMoves'])&&text(row.text,2000)&&
      (!Object.hasOwn(row,'editor')||validStickyEditor(row.editor,row.text))&&
      (!Object.hasOwn(row,'mobileMoves')||Object.hasOwn(row,'editor')&&list(row.mobileMoves,2,v=>v==='up'||v==='down')&&new Set(row.mobileMoves).size===row.mobileMoves.length);
    case 'inbox':return validInboxStateRowV1(row)||exact(row,['id','taskId','title','read'])&&id(row.taskId)&&text(row.title,120)&&!!row.title.trim()&&typeof row.read==='boolean';
    case 'reminders':return (exact(row,['id','at','note'])||exact(row,['id','at','note','updatedAt']))&&integer(row.at,1,8640000000000000)&&text(row.note,240);
    default:return false;
  }
}
function validBoard(board,scope){
  const hints=['inboxArchive','taskArchives','taskLinks','taskSortHints','personalReminderTaskIds','personalReminderCompletedTaskIds','knowledgePreviewAvailable','taskRecurrenceAvailable','taskCreationDetailsAvailable','businessMemoWriteAvailable','boardConfig','taskTemplates','stickyCanvasOrder','todoReorderAvailable','todoDropAvailable','todoCompletedReorderDay','todoCompletedDropAvailable'];
  if(!shape(board,[...scopeKeys,...boardCollections],hints)||!sameScope(board,scope)||!validRecurringBoardHintsV1(board,scope)||!validTaskArchiveBoardV1(board)||!validTaskLinkBoardV1(board)||!validTaskSortBoardV1(board)||
    !boardCollections.every(key=>list(board[key],key==='stickyNotes'?200:500,row=>validBoardRow(key,row,scope))&&
      new Set(board[key].map(row=>row.id)).size===board[key].length))return false;
  if((Object.hasOwn(board,'personalReminderTaskIds')||Object.hasOwn(board,'personalReminderCompletedTaskIds')||board.reminders.some(row=>Object.hasOwn(row,'updatedAt')))&&!validPersonalReminderBoardV1(board))return false;
  if(Object.hasOwn(board,'inboxArchive')&&(!list(board.inboxArchive,500,validInboxStateRowV1)||new Set([...board.inbox,...board.inboxArchive].map(row=>row.id)).size!==board.inbox.length+board.inboxArchive.length))return false;
  if(!Object.hasOwn(board,'inboxArchive')&&board.inbox.some(row=>Object.hasOwn(row,'revision')))return false;
  if(Object.hasOwn(board,'taskTemplates')&&(!scope.canWriteShared||!validTaskTemplatesV1(board.taskTemplates)))return false;
  if(Object.hasOwn(board,'boardConfig')&&(scope.role!=='admin'||!scope.canWriteShared||!validBoardConfigV1(board.boardConfig)))return false;
  if(Object.hasOwn(board,'businessMemoWriteAvailable')&&(board.businessMemoWriteAvailable!==true||!scope.canWriteShared))return false;
  if(Object.hasOwn(board,'taskCreationDetailsAvailable')&&(board.taskCreationDetailsAvailable!==true||!scope.canWriteShared))return false;
  if(Object.hasOwn(board,'knowledgePreviewAvailable')&&(board.knowledgePreviewAvailable!==true||!scope.canWriteShared))return false;
  if(Object.hasOwn(board,'stickyCanvasOrder')&&(!list(board.stickyCanvasOrder,200,id)||
    board.stickyCanvasOrder.length!==board.stickyNotes.length||new Set(board.stickyCanvasOrder).size!==board.stickyNotes.length||
    !board.stickyNotes.every(row=>row.editor&&board.stickyCanvasOrder.includes(row.id))))return false;
  return ['todoReorderAvailable','todoDropAvailable','todoCompletedDropAvailable'].every(k=>!Object.hasOwn(board,k)||board[k]===true)&&
    (!board.todoDropAvailable||board.todoReorderAvailable===true)&&
    (!Object.hasOwn(board,'todoCompletedReorderDay')||day(board.todoCompletedReorderDay))&&
    (!board.todoCompletedDropAvailable||day(board.todoCompletedReorderDay));
}
function validCommand(intent,withConfirmation){
  const rename=intent?.kind==='rename-shared';
  const fields=rename?['kind','requestId','baseline','status','nextStatus']:
    intent?.kind==='delete-shared'?['kind','requestId','baseline','status','replacementStatus']:[];
  if(!fields.length)return false;
  if(withConfirmation)fields.push('confirmation');
  if(!exact(intent,fields)||!requestId(intent.requestId)||!validStatusSettingsList(intent.baseline)||
    !custom(intent.status)||!intent.baseline.includes(intent.status))return false;
  const target=rename?intent.nextStatus:intent.replacementStatus;
  if(!validStagedTaskTransitionStatus(target)||target==='完了'||target===intent.status)return false;
  if(rename)return custom(target)&&!intent.baseline.some(value=>sameStagedTaskStatus(value,target));
  return intent.baseline.includes(target);
}
function snapshotIntent(intent,withConfirmation){
  try{
    if(!validCommand(intent,withConfirmation))return null;
    const encoded=JSON.stringify(intent);
    if(typeof encoded!=='string'||new TextEncoder().encode(encoded).length>131072)return null;
    const copy=JSON.parse(encoded);
    return validCommand(copy,withConfirmation)?copy:null;
  }catch{return null;}
}
function checkedRead(responseStatus,body,intent){
  if(!recordBody(body))return unavailable();
  const accepted=readCodes.get(responseStatus);
  if(!accepted?.has(body.status))return unavailable();
  if(body.status==='ready'){
    const target=intent.kind==='rename-shared'?intent.nextStatus:intent.replacementStatus;
    return exact(body,['status','count','targetStatus','confirmation'])&&
      Number.isSafeInteger(body.count)&&body.count>=1&&body.count<=50&&body.targetStatus===target&&
      typeof body.confirmation==='string'&&/^[0-9a-f]{64}$/.test(body.confirmation)
      ?{status:'ready',count:body.count,targetStatus:body.targetStatus,confirmation:body.confirmation}:unavailable();
  }
  return exact(body,['status'])?body:unavailable();
}
function recordBody(value){return value!==null&&typeof value==='object'&&!Array.isArray(value);}
function checkedWrite(responseStatus,body,intent){
  if(responseStatus===200&&exact(body,['status','requestId','count'])&&
    ['applied','already-applied'].includes(body.status)&&body.requestId===intent.requestId&&
    Number.isSafeInteger(body.count)&&body.count>=1&&body.count<=50)return body;
  const accepted=writeCodes.get(responseStatus);
  if(accepted?.has(body?.status)&&exact(body,['status']))return body;
  if(responseStatus===503&&exact(body,['status','retrySameRequestId'])&&
    body.status==='indeterminate'&&body.retrySameRequestId===true)return uncertain();
  return uncertain();
}

// Browser-side wire validation is not write authority. Semantic validation,
// ownership and concurrency remain with the existing trusted server planners.
const boardWrites=Object.freeze({
  'task-edit':{key:'taskKey',shared:true},
  'task-lifecycle':{key:'taskKey',shared:true,prefix:'formalTask_',scoped:true},
  'schedule-write':{key:'scheduleId',shared:true,prefix:'formalSchedule_',scoped:true},
  'memo-write':{key:'memoId',shared:true,prefix:'formalMemo_',scoped:true},
  'config-write':{key:'requestId',shared:true,admin:true},
  'template-write':{key:'requestId',shared:true,admin:true},
  'todo-write':{key:'todoId',shared:false,prefix:'formalTodo_'},
  'inbox-write':{key:'inboxId',shared:false},
  'reminder-write':{key:'taskKey',shared:false},
  'task-link-write':{key:'taskKey',shared:true},
  'task-merge-write':{key:'taskKey',shared:true},
  'sticky-write':{key:'noteId',shared:false,prefix:'formalNote_'},
  'status-settings-write':{key:'requestId',shared:false},
  'knowledge-write':{key:'knowledgeId',shared:true}
});
const commandBase=['kind','requestId'];
const scheduleFields=['title','startAt','endAt','location','memo'];
const existingFields=key=>[key,'expectedRevision'];
function validBoardWriteIntent(route,intent){
  if(!Object.hasOwn(boardWrites,route)||!recordBody(intent)||!requestId(intent.requestId))return false;
  if(route==='status-settings-write')return validPersonalStatusSettingsIntent(intent);
  if(route==='inbox-write')return validInboxStateIntentV1(intent);
  if(route==='reminder-write')return validPersonalReminderIntentV1(intent);
  if(route==='task-link-write')return validTaskLinkIntentV1(intent);
  if(route==='task-merge-write')return validTaskMergeIntentV1(intent);
  if(route==='knowledge-write')return validKnowledgeCommand(intent);
  if(route==='memo-write')return validBusinessMemoIntentV1(intent);
  if(route==='config-write')return validBoardConfigIntentV1(intent);
  if(route==='template-write')return validTaskTemplateIntentV1(intent);
  if(route==='schedule-write'&&isScheduleBatchV1(intent))return validScheduleBatchIntentV1(intent);
  const spec=boardWrites[route],kind=intent.kind;
  if(route==='task-edit')return Object.hasOwn(intent,'activity')?validTaskActivityCommandV1(intent):Object.hasOwn(intent,'collections')?validTaskCollectionEditCommandV1(intent):Object.hasOwn(intent,'details')?validTaskDetailEditCommandV1(intent):exact(intent,['requestId',...existingFields(spec.key),'title','description'])&&id(intent.taskKey)&&revision(intent.expectedRevision)&&text(intent.title,120)&&!!intent.title.trim()&&text(intent.description,2000);
  // Recurring create/status reuse the existing task-lifecycle ACK and
  // generation fence. The trusted host must independently enable recurrence.
  if(route==='task-lifecycle'&&['recurring-delete','recurring-rule-update'].includes(kind))return validRecurringScopeIntentV1(intent,true);
  if(route==='task-lifecycle'&&kind==='recurring-status')return validRecurringTaskStatusIntentV1(intent);
  if(route==='task-lifecycle'&&kind==='create'&&Object.hasOwn(intent,'repeat'))return validRecurringTaskCreationV1(intent);
  if(route==='task-lifecycle'&&kind==='bulk-status')return validTaskBulkIntentV1(intent);
  if(route==='task-lifecycle'&&kind==='duplicate')return validTaskDuplicateIntentV1(intent);
  if(route==='task-lifecycle'&&['task-archive','task-restore'].includes(kind))return validTaskArchiveIntentV1(intent);
  if(route==='task-lifecycle'&&kind==='create-followup')return validTaskFollowupIntentV1(intent);
  if(route==='task-lifecycle'&&kind==='create-from-todo')return validTodoPromotionIntentV1(intent);
  if(route==='task-lifecycle'&&kind==='create-from-schedule')return exact(intent,[...commandBase,'scheduleId','expectedScheduleRevision','values'])&&id(intent.scheduleId)&&revision(intent.expectedScheduleRevision)&&recordBody(intent.values);
  if(route==='sticky-write'){
    if(kind==='create')return exact(intent,[...commandBase,'page'])&&integer(intent.page,1,5);
    if(!id(intent.noteId))return false;
    if(kind==='delete')return exact(intent,[...commandBase,'noteId','expectedRevisions'])&&exact(intent.expectedRevisions,['content','appearance','layout','mobile'])&&Object.values(intent.expectedRevisions).every(revision);
    if(kind==='update')return exact(intent,[...commandBase,...existingFields(spec.key),'field','values'])&&revision(intent.expectedRevision)&&['content','appearance','layout','mobile'].includes(intent.field)&&recordBody(intent.values);
    return kind==='move'&&exact(intent,[...commandBase,...existingFields(spec.key),'direction','expectedLayoutRevision'])&&revision(intent.expectedRevision)&&revision(intent.expectedLayoutRevision)&&['up','down'].includes(intent.direction);
  }
  const creating=kind==='create',base=creating?commandBase:[...commandBase,...existingFields(spec.key)];
  if(!creating&&(!id(intent[spec.key])||!revision(intent.expectedRevision)))return false;
  if(route==='task-lifecycle'){
    if(kind==='create')return Object.hasOwn(intent,'values')?validDetailedTaskCreationV1(intent):exact(intent,[...base,'title','description'])&&text(intent.title,120)&&!!intent.title.trim()&&text(intent.description,2000);
    if(kind==='status')return exact(intent,[...base,'status','completedMemo'])&&validStagedTaskTransitionStatus(intent.status)&&typeof intent.completedMemo==='string';
    return kind==='delete'&&shape(intent,base,['scheduleUnlinkApproval'])&&(!Object.hasOwn(intent,'scheduleUnlinkApproval')||typeof intent.scheduleUnlinkApproval==='string'&&/^[0-9a-f]{64}$/.test(intent.scheduleUnlinkApproval));
  }
  if(route==='schedule-write'){
    if(kind==='delete')return exact(intent,base);
    return ['create','update'].includes(kind)&&shape(intent,[...base,...scheduleFields],['assignment','relation','overlapApproval']);
  }
  if(route==='todo-write'){
    if(kind==='delete')return exact(intent,base);
    if(kind==='reorder'){
      const move=Object.hasOwn(intent,'targetId')?['targetId','after']:['direction'];
      const segment=Object.hasOwn(intent,'segment')||Object.hasOwn(intent,'day')?['segment','day']:[];
      return exact(intent,[...base,...move,'baseline',...segment])&&Array.isArray(intent.baseline);
    }
    return ['create','update'].includes(kind)&&exact(intent,[...base,'text','memo','completed'])&&text(intent.text,100)&&!!intent.text.trim()&&text(intent.memo,1000)&&typeof intent.completed==='boolean';
  }
  return false;
}
function snapshotBoardWrite(route,intent,roomId){
  try{
    if(!validBoardWriteIntent(route,intent))return null;
    const encoded=JSON.stringify(intent);
    const large=route==='task-edit'&&Object.hasOwn(intent,'collections')||route==='knowledge-write'||route==='memo-write'||route==='template-write'||route==='sticky-write'||route==='status-settings-write'||route==='task-lifecycle'&&(intent.kind==='bulk-status'||intent.kind==='create-followup'||intent.kind==='create-from-todo'||intent.kind==='create-from-schedule'||intent.kind==='create'&&Object.hasOwn(intent,'values'));
    const copy=JSON.parse(encoded),encoder=new TextEncoder();
    if(encoder.encode(encoded).length>(large?131072:16384)||encoder.encode(JSON.stringify({roomId,intent:copy})).length>131072)return null;
    return validBoardWriteIntent(route,copy)?copy:null;
  }catch{return null;}
}
const digestHex=async value=>Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),byte=>byte.toString(16).padStart(2,'0')).join('');
async function expectedBoardWriteId(route,intent,scope){
  if(route==='task-lifecycle'&&intent.kind==='bulk-status')return intent.requestId;
  if(route==='schedule-write'&&isScheduleBatchV1(intent))return intent.requestId;
  if(route==='knowledge-write')return intent.kind==='create'?'formalKnowledge_'+await digestHex(JSON.stringify(['knowledge-create-key-v1',scope.roomId,scope.uid,intent.requestId])):intent.knowledgeId;
  const spec=boardWrites[route],creating=route!=='task-edit'&&(intent.kind==='create'||intent.kind==='create-from-schedule'||route==='task-lifecycle'&&['duplicate','create-from-todo','create-followup'].includes(intent.kind));
  return creating?spec.prefix+await digestHex(spec.scoped?JSON.stringify([scope.uid,intent.requestId]):intent.requestId):intent[spec.key];
}
function checkedBoardWrite(route,intent,expectedId,responseStatus,body){
  const errors=writeCodes.get(responseStatus);
  if(errors?.has(body?.status)&&exact(body,['status']))return body;
  if(responseStatus!==200||!recordBody(body)||![route==='task-edit'?'updated':'applied','already-applied'].includes(body.status))return uncertain();
  if(route==='status-settings-write')return projectPersonalStatusSettingsWriteAck(intent,body)??uncertain();
  if(route==='reminder-write')return body.taskKey===expectedId?personalReminderAckV1(intent,body)??uncertain():uncertain();
  if(route==='task-link-write')return body.taskKey===expectedId?taskLinkAckV1(intent,body)??uncertain():uncertain();
  if(route==='task-merge-write')return body.taskKey===expectedId?taskMergeAckV1(intent,body)??uncertain():uncertain();
  if(route==='knowledge-write')return knowledgeAck(intent,body,expectedId)??uncertain();
  if(route==='task-lifecycle'&&['task-archive','task-restore'].includes(intent.kind))return body.taskKey===expectedId?taskArchiveAckV1(intent,body)??uncertain():uncertain();
  if(route==='task-lifecycle'&&intent.kind==='create-followup')return taskFollowupAckV1(intent,body,expectedId)??uncertain();
  if(route==='task-lifecycle'&&intent.kind==='create-from-todo')return todoPromotionAckV1(intent,body,expectedId)??uncertain();
  if(route==='task-lifecycle'&&intent.kind==='bulk-status')return taskBulkAckV1(intent,body)??uncertain();
  if(route==='schedule-write'&&isScheduleBatchV1(intent))return scheduleBatchAckV1(intent,body)??uncertain();
  const spec=boardWrites[route];
  if(body[spec.key]!==expectedId||!id(expectedId))return uncertain();
  if(route==='sticky-write')return exact(body,['status','noteId'])?body:uncertain();
  const composite=route==='task-lifecycle'&&intent.kind==='create-from-schedule';
  const expectedRevision=route!=='task-edit'&&(intent.kind==='create'||composite||route==='task-lifecycle'&&intent.kind==='duplicate')?1:intent.expectedRevision+1;
  if(!Number.isSafeInteger(expectedRevision)||body.revision!==expectedRevision)return uncertain();
  if(composite)return exact(body,['status','taskKey','revision','scheduleId','scheduleRevision'])&&body.scheduleId===intent.scheduleId&&body.scheduleRevision===intent.expectedScheduleRevision+1?body:uncertain();
  return exact(body,['status',spec.key,'revision'])?body:uncertain();
}

export function createProductionSharedStatusTransportV1({
  auth,sdk,guard={isPending:()=>false},roomId,apiBaseUrl,fetcher=globalThis.fetch
}={}){
  let base;
  try{
    const url=new URL(apiBaseUrl);
    const hostname=url.hostname.toLowerCase().replace(/^\[|\]$/g,'');
    const ipAddress=/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(hostname)||hostname.includes(':');
    const localHost=hostname==='localhost'||hostname.endsWith('.localhost')||hostname.endsWith('.local')||
      hostname.startsWith('127.')||hostname==='0.0.0.0';
    if(url.protocol!=='https:'||!hostname.includes('.')||ipAddress||localHost||url.username||url.password||
      url.pathname!=='/'||url.search||url.hash)throw Error();
    base=url.origin;
  }catch{throw new TypeError('Exact HTTPS API origin required');}
  if(!requestId(roomId)||!auth||!sdk||typeof sdk.getIdTokenResult!=='function'||
    typeof fetcher!=='function'||typeof guard?.isPending!=='function')
    throw new TypeError('Authenticated browser transport dependencies required');

  const identityUser=uid=>requestId(uid)&&auth.currentUser?.uid===uid&&
    auth.currentUser.isAnonymous===false&&guard.isPending()===false?auth.currentUser:null;
  const userFor=scope=>validScope(scope,roomId)?identityUser(scope.uid):null;
  async function credentialFor(user,scope){
    const result=await sdk.getIdTokenResult(user,false);
    return userFor(scope)===user&&result?.signInProvider==='password'&&
      result.claims?.sub===scope.uid&&result.claims?.email_verified===true&&
      typeof result.token==='string'&&result.token?result.token:null;
  }
  async function post(path,token,intent){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
    try{
      const response=await fetcher(base+path,{
        method:'POST',credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal,
        headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:JSON.stringify({roomId,intent})
      });
      let body;
      try{body=await response.json();}catch{return {status:response.status,body:null};}
      return {status:response.status,body};
    }finally{clearTimeout(timer);}
  }
  async function readAccess(input,isCurrent=()=>true){
    try{
      if(!exact(input,['uid','roomId','token'])||input.roomId!==roomId||typeof input.token!=='string'||!input.token||
        typeof isCurrent!=='function'||!isCurrent())return null;
      const {uid,token}=input,user=identityUser(uid);if(!user)return null;
      const result=await post('/api/v1/board/access',token);
      if(!isCurrent()||identityUser(uid)!==user||result.status!==200||!exact(result.body,['status','session'])||result.body.status!=='bound')return null;
      const session=result.body.session;
      return exact(session,[...scopeKeys,'approved'])&&validScope(session,roomId)&&session.uid===uid&&session.approved===true?session:null;
    }catch{return null;}
  }
  async function readScoped(scope,isCurrent,path){
    if(typeof isCurrent!=='function'||!isCurrent()||!validScope(scope,roomId))return null;
    scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
    const user=userFor(scope);if(!user)return null;
    const token=await credentialFor(user,scope);
    if(!token||!isCurrent()||userFor(scope)!==user)return null;
    const result=await post(path,token);
    return isCurrent()&&userFor(scope)===user?{result,scope,user}:null;
  }
  async function readBoard(scope,isCurrent){
    try{
      const read=await readScoped(scope,isCurrent,'/api/v1/board/read');
      if(!read||!isCurrent()||userFor(read.scope)!==read.user||read.result.status!==200||!exact(read.result.body,['status','board'])||read.result.body.status!=='ok')return null;
      const board=read.result.body.board;
      return validBoard(board,read.scope)?board:null;
    }catch{return null;}
  }
  async function readInboxFeed(scope,isCurrent){
    try{
      const read=await readScoped(scope,isCurrent,'/api/v1/board/inbox-feed');
      if(!read||!isCurrent()||userFor(read.scope)!==read.user)return unavailable();
      const {status,body}=read.result;
      if(status!==200){
        const expected={401:'unauthenticated',403:'forbidden',404:'not-found',503:'unavailable'}[status];
        return expected&&exact(body,['status'])&&body.status===expected?body:unavailable();
      }
      return exact(body,['status','scope','feed'])&&body.status==='ok'&&exact(body.scope,scopeKeys)&&sameScope(body.scope,read.scope)&&validInboxFeedV1(body.feed)?{status:'ok',feed:body.feed}:unavailable();
    }catch{return unavailable();}
  }
  async function readStatusSettings(scope,isCurrent){
    try{
      const read=await readScoped(scope,isCurrent,'/api/v1/board/status-settings');
      if(!read||!isCurrent()||userFor(read.scope)!==read.user)return unavailable();
      const {status,body}=read.result;
      if(status!==200){
        const expected={400:'invalid-request',401:'unauthenticated',403:'forbidden',503:'unavailable'}[status];
        return expected&&exact(body,['status'])&&body.status===expected?body:unavailable();
      }
      if(!exact(body,['status','scope','settings'])||body.status!=='ok'||!exact(body.scope,scopeKeys)||!sameScope(body.scope,read.scope))return unavailable();
      if(body.settings===null)return {status:'ok',settings:null};
      return exact(body.settings,['statuses'])&&validStatusSettingsList(body.settings.statuses)
        ?{status:'ok',settings:{statuses:[...body.settings.statuses]}}:unavailable();
    }catch{return unavailable();}
  }
  async function review(scope,intent,isCurrent){
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!writableScope(scope,roomId))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      intent=snapshotIntent(intent,false);if(!intent)return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      const result=await post('/api/v1/shared-status/review',token,intent);
      if(!isCurrent()||userFor(scope)!==user)return unavailable();
      return checkedRead(result.status,result.body,intent);
    }catch{return unavailable();}
  }
  async function write(scope,intent,isCurrent){
    let dispatched=false;
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!writableScope(scope,roomId))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      intent=snapshotIntent(intent,true);if(!intent)return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      dispatched=true;
      const result=await post('/api/v1/shared-status/retire',token,intent);
      if(!isCurrent()||userFor(scope)!==user)return uncertain();
      return checkedWrite(result.status,result.body,intent);
    }catch{return dispatched?uncertain():unavailable();}
  }
  async function writeBoard(scope,route,intent,isCurrent){
    let dispatched=false;
    try{
      if(!Object.hasOwn(boardWrites,route)||typeof isCurrent!=='function'||!isCurrent()||!validScope(scope,roomId)||
        (boardWrites[route].shared&&!writableScope(scope,roomId))||boardWrites[route].admin&&scope.role!=='admin')return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      intent=snapshotBoardWrite(route,intent,roomId);if(!intent||route==='schedule-write'&&isScheduleBatchV1(intent)&&!validScheduleBatchIntentV1(intent,{confirmed:true}))return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const expectedId=route==='status-settings-write'?intent.requestId:await expectedBoardWriteId(route,intent,scope);
      if(!isCurrent()||userFor(scope)!==user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      dispatched=true;
      const result=await post('/api/v1/board/'+route,token,intent);
      if(!isCurrent()||userFor(scope)!==user)return uncertain();
      return checkedBoardWrite(route,intent,expectedId,result.status,result.body);
    }catch{return dispatched?uncertain():unavailable();}
  }
  async function readBoardReview(scope,operation,intent,isCurrent){
    try{
      if(!boardReviewOperations.includes(operation)||typeof isCurrent!=='function'||!isCurrent()||!(operation==='task-comment-thread'?validScope(scope,roomId):writableScope(scope,roomId)))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      if(operation==='task-mention-options'){
        if(!exact(intent,[]))return unavailable();intent={};
      }else if(operation==='task-comment-thread'){
        if(!validTaskCommentThreadQueryV1(intent))return unavailable();
        intent=JSON.parse(JSON.stringify(intent));if(!validTaskCommentThreadQueryV1(intent))return unavailable();
      }else if(operation==='task-merge-review'){
        if(!validTaskMergeQueryV1(intent))return unavailable();
        intent=JSON.parse(JSON.stringify(intent));if(!validTaskMergeQueryV1(intent))return unavailable();
      }else if(operation==='task-recurring-review'){
        if(!validRecurringScopeIntentV1(intent))return unavailable();
        intent=JSON.parse(JSON.stringify(intent));if(!validRecurringScopeIntentV1(intent))return unavailable();
      }else if(operation==='knowledge-detail'||operation==='task-delete-review-v2'){
        const validate=operation==='knowledge-detail'?validKnowledgeQuery:validMixedReviewCommand;
        if(!validate(intent))return unavailable();
        intent=JSON.parse(JSON.stringify(intent));if(!validate(intent))return unavailable();
      }else if(operation!=='schedule-options'){
        const route=operation==='task-delete-review'?'task-lifecycle':'schedule-write';
        intent=snapshotBoardWrite(route,intent,roomId);if(!intent)return unavailable();
        if(operation==='schedule-review'){
          if(isScheduleBatchV1(intent)?!validScheduleBatchIntentV1(intent,{confirmed:false}):!['create','update'].includes(intent.kind)||Object.hasOwn(intent,'overlapApproval'))return unavailable();
        }else if(intent.kind!=='delete'||Object.hasOwn(intent,'scheduleUnlinkApproval'))return unavailable();
      }else if(intent!==undefined)return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      const result=await post('/api/v1/board/'+operation,token,intent);
      if(!isCurrent()||userFor(scope)!==user)return unavailable();
      return projectBoardReviewResponse(operation,result.status,result.body,intent,scope)??unavailable();
    }catch{return unavailable();}
  }
  // Only the original frozen review object carries a deletion confirmation.
  // Retain it in memory for an explicit retry with the same request ID.
  const mixedReviews=new WeakMap();
  async function reviewTaskDeletionV2(scope,intent,isCurrent){
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!writableScope(scope,roomId)||!validMixedReviewCommand(intent))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));intent=JSON.parse(JSON.stringify(intent));
      if(!validMixedReviewCommand(intent))return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const checked=await readBoardReview(scope,'task-delete-review-v2',intent,isCurrent);
      if(!isCurrent()||userFor(scope)!==user)return unavailable();
      if(checked.status!=='ok')return checked;
      const v=checked.review,review=Object.freeze({...v,task:Object.freeze({...v.task}),schedules:Object.freeze(v.schedules.map(row=>Object.freeze({...row}))),knowledge:Object.freeze(v.knowledge.map(row=>Object.freeze({...row})))});
      mixedReviews.set(review,{scope,user,isCurrent,intent:Object.freeze({...intent,effectsApproval:review.confirmation}),expectedRevision:intent.expectedRevision+1+review.knowledge.length,pending:false});
      return {status:'ok',review};
    }catch{return unavailable();}
  }
  async function writeReviewedTaskDeletionV2(scope,review,isCurrent){
    let entry,locked=false,dispatched=false;
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!writableScope(scope,roomId))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));entry=mixedReviews.get(review);
      if(!entry||entry.pending||!sameScope(scope,entry.scope)||!entry.isCurrent()||userFor(scope)!==entry.user)return unavailable();
      entry.pending=true;locked=true;
      const current=()=>isCurrent()&&entry.isCurrent()&&userFor(scope)===entry.user;
      const token=await credentialFor(entry.user,scope);if(!token||!current())return unavailable();
      dispatched=true;
      const result=await post('/api/v1/board/task-delete-v2',token,entry.intent);
      if(!current())return uncertain();
      if(writeCodes.get(result.status)?.has(result.body?.status)&&exact(result.body,['status']))return result.body;
      return result.status===200?mixedDeleteAck(entry.intent,result.body,entry.expectedRevision)??uncertain():uncertain();
    }catch{return dispatched?uncertain():unavailable();}
    finally{if(locked)entry.pending=false;}
  }
  // Bind the exact reviewed command to the original account/scope generation.
  // The server still recomputes the confirmation inside its transaction.
  const recurringReviews=new WeakMap();
  async function reviewRecurringScope(scope,intent,isCurrent){
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!writableScope(scope,roomId)||!validRecurringScopeIntentV1(intent))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      intent=JSON.parse(JSON.stringify(intent));if(!validRecurringScopeIntentV1(intent))return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const checked=await readBoardReview(scope,'task-recurring-review',intent,isCurrent);
      if(!isCurrent()||userFor(scope)!==user)return unavailable();
      if(checked.status!=='ok')return checked;
      const v=checked.review,field=intent.kind==='recurring-delete'?'targets':'affected';
      const reviewed=Object.freeze({...v,[field]:Object.freeze(v[field].map(row=>Object.freeze({...row})))});
      const command=prepareRecurringScopeWriteV1(intent,reviewed);if(!command)return unavailable();
      recurringReviews.set(reviewed,{scope,user,isCurrent,command,pending:false});
      return {status:'ok',review:reviewed};
    }catch{return unavailable();}
  }
  async function writeReviewedRecurringScope(scope,reviewed,isCurrent){
    let entry,locked=false;
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!writableScope(scope,roomId))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));entry=recurringReviews.get(reviewed);
      if(!entry||entry.pending||!sameScope(scope,entry.scope)||!entry.isCurrent()||userFor(scope)!==entry.user)return unavailable();
      entry.pending=true;locked=true;
      return await writeBoard(scope,'task-lifecycle',entry.command,()=>isCurrent()&&entry.isCurrent()&&userFor(scope)===entry.user);
    }catch{return uncertain();}
    finally{if(locked)entry.pending=false;}
  }
  return Object.freeze({review,write,readAccess,readBoard,readInboxFeed,readStatusSettings,writeBoard,reviewRecurringScope,writeReviewedRecurringScope,
    readTaskCommentThread:(scope,intent,current)=>readBoardReview(scope,'task-comment-thread',intent,current),
    readTaskMentionOptions:(scope,current)=>readBoardReview(scope,'task-mention-options',{},current),
    readKnowledgeDetail:(scope,intent,current)=>readBoardReview(scope,'knowledge-detail',intent,current),
    writeKnowledge:(scope,intent,current)=>writeBoard(scope,'knowledge-write',intent,current),
    reviewTaskDeletionV2,writeReviewedTaskDeletionV2,
    readScheduleOptions:(scope,current)=>readBoardReview(scope,'schedule-options',undefined,current),
    reviewSchedule:(scope,intent,current)=>readBoardReview(scope,'schedule-review',intent,current),
    reviewScheduleDeletion:(scope,intent,current)=>readBoardReview(scope,'schedule-delete-review',intent,current),
    reviewTaskDeletion:(scope,intent,current)=>readBoardReview(scope,'task-delete-review',intent,current),
    reviewTaskMerge:(scope,intent,current)=>readBoardReview(scope,'task-merge-review',intent,current),
    writeStatusSettings:(scope,intent,isCurrent)=>writeBoard(scope,'status-settings-write',intent,isCurrent),
    reviewSharedStatusRetirement:review,writeSharedStatusRetirement:write});
}
