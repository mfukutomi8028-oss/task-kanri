import {validTaskMergeQueryV1,validTaskMergeIntentV1} from './task-merge-wire-v1.mjs';
import {reviewTaskMergeV1} from './staged-task-merge-v1.mjs';
import {handleProductionRoomTaskMergeV1} from './room-promotion-request-v572.mjs';
import {validTaskFollowupIntentV1} from './task-followup-wire-v1.mjs';
import {handleProductionRoomTaskFollowupV1} from './room-promotion-request-v572.mjs';
import {validTaskLinkIntentV1} from './task-link-wire-v1.mjs';
import {handleProductionRoomTaskLinkV1} from './room-promotion-request-v572.mjs';
import {validPersonalReminderIntentV1} from './personal-reminder-wire-v1.mjs';
import {handleProductionPersonalReminderWriteV1} from './room-promotion-request-v572.mjs';
import {validTaskArchiveIntentV1} from './task-archive-wire-v1.mjs';
import {handleProductionRoomTaskArchiveV1} from './room-promotion-request-v572.mjs';
import {validRecurringScopeIntentV1,projectRecurringScopeReviewV1} from './task-recurring-scope-wire-v1.mjs';
import {reviewRecurringUnifiedDeletionV1,reviewRecurringRuleUpdateV1} from './staged-recurring-task-scope-v1.mjs';
import {validRecurringTaskCreationV1} from './task-recurrence-create-v1.mjs';
import {validRecurringTaskStatusIntentV1} from './task-recurring-status-wire-v1.mjs';
import {handleProductionRoomRecurringLifecycleV1} from './room-promotion-request-v572.mjs';
import {validTaskBulkIntentV1} from './task-bulk-wire-v1.mjs';
import {handleProductionRoomTaskBulkStatusV1} from './room-promotion-request-v572.mjs';
import {validTaskDuplicateIntentV1} from './task-duplicate-wire-v1.mjs';
import {handleProductionRoomTaskDuplicateV1} from './room-promotion-request-v572.mjs';
// Runtime-neutral HTTPS boundary for production shared-status and opt-in board reads/writes.
// The hosting runtime supplies a Node IncomingMessage/ServerResponse pair.
// No Functions import, credential initialization, deployment or live access.
import {
  handleProductionRoomSharedStatusReviewV1,
  handleProductionRoomSharedStatusRetirementV1,
  handleRoomTaskEditV578,handleProductionRoomTaskDetailEditV1,handleProductionRoomTaskActivityV1,handleRoomTaskLifecycle,handleProductionRoomDetailedTaskCreationV1,handleRoomScheduleWrite,handleProductionRoomScheduleBatchV1,
  handlePersonalTodoWrite,handlePersonalStickyWrite,handlePersonalStatusSettingsWrite,handleProductionPersonalInboxWriteV1,handleProductionRoomBusinessMemoWriteV1,handleProductionRoomBoardConfigWriteV1,handleProductionRoomTaskTemplateWriteV1,
  handleProductionRoomTaskDeletionV2,handleProductionRoomKnowledgeWriteV1
} from './room-promotion-request-v572.mjs';

import {handleProductionBoardReadV1,supportsProductionBoardReadsV1} from './production-board-read-v1.mjs';
import {createProductionBoardWriteGatewayV1} from './production-board-write-gateway-v1.mjs';
import {inspectApprovedAccount} from './staged-identity-session-v579.mjs';
import {validTaskEditCommandV578} from './staged-task-edit-contract-v577.mjs';
import {validTaskDetailEditCommandV1,validTaskCollectionEditCommandV1} from './task-detail-fields-v1.mjs';
import {validTaskActivityCommandV1,validTaskCommentThreadQueryV1,projectTaskCommentThreadV1} from './task-activity-v1.mjs';
import {verifiedTaskCommentOwnerV1} from './task-comment-owner-v1.mjs';
import {projectTaskMentionOptionsV1} from './task-comment-notifications-v1.mjs';
import {validDetailedTaskCreationV1,validTodoPromotionIntentV1} from './task-creation-fields-v1.mjs';
import {handleProductionRoomDetailedTodoPromotionV1} from './room-promotion-request-v572.mjs';
import {validStagedTaskLifecycleIntent,reviewStagedTaskDeletion,validStagedTaskDeletionV2Intent,reviewStagedTaskDeletionV2,projectStagedTaskLifecycleStatus} from './staged-task-lifecycle.mjs';
import {validStagedKnowledgeIntent} from './staged-knowledge-contract.mjs';
import {validStagedKnowledgeDetailIntent,projectStagedKnowledgeEditor} from './staged-knowledge-lifecycle.mjs';
import {validKnowledgeCommand,validMixedReviewCommand} from './board-knowledge-wire-v1.mjs';
import {validStagedScheduleIntent,validStagedScheduleReviewIntent,reviewStagedScheduleIntent,reviewStagedScheduleDeletion,projectStagedScheduleOptions} from './staged-schedule-write.mjs';
import {isScheduleBatchV1,validScheduleBatchIntentV1} from './schedule-batch-wire-v1.mjs';
import {reviewStagedScheduleBatchV1} from './staged-schedule-batch-v1.mjs';
import {validBusinessMemoIntentV1} from './business-memo-wire-v1.mjs';
import {validBoardConfigIntentV1} from './board-config-wire-v1.mjs';
import {validTaskTemplateIntentV1} from './task-template-wire-v1.mjs';
import {validPersonalTodoIntent} from './staged-personal-todo-write.mjs';
import {validInboxStateIntentV1} from './inbox-state-v1.mjs';
import {validPersonalStickyIntent} from './staged-personal-sticky-write.mjs';
import {validPersonalStatusSettingsIntent} from './staged-status-settings-contract.mjs';

import {boardReviewOperations} from './board-review-contract-v1.mjs';
import {createProductionBoardReviewGatewayV1} from './production-board-review-gateway-v1.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';

const boardReviewPaths=new Map(boardReviewOperations.map(operation=>['/api/v1/board/'+operation,operation]));
const knowledgeOperations=new Set(['knowledge-detail','knowledge-write','task-delete-review-v2','task-delete-v2']);
// The exact existing planner functions own review semantics. Options and
// overlaps only read reviewed metadata/shared leaves; deletion checks alone
// receive a bounded server-side room snapshot.
function createBoardReviewer(service,enableKnowledge,enableTaskDetails,enableRecurrence,enableTaskMerge){
  const validScheduleDelete=intent=>validStagedScheduleIntent(intent)&&intent.kind==='delete';
  const validTaskDelete=intent=>validStagedTaskLifecycleIntent(intent)&&intent.kind==='delete'&&!Object.hasOwn(intent,'scheduleUnlinkApproval');
  const checkedRoom=async scope=>{
    const room=await service.readRoom(scope.roomId);
    if(!record(room)||scanStagedRoom(room).status!=='ok')throw Error('Review snapshot outside bounds');
    return room;
  };
  const checkedCollection=async(scope,leaf)=>{
    const value=await service.readBoardCollection('roomsV2/'+scope.roomId+'/shared/'+leaf,scope);
    if(value!==null&&(!record(value)||Object.keys(value).length>500||scanStagedRoom(value).status!=='ok'))
      throw Error('Review collection outside bounds');
    return value;
  };
  const checkedSettings=async scope=>{
    const meta=await service.readScheduleSettings(scope);
    if(!record(meta)||scanStagedRoom(meta).status!=='ok')throw Error('Review metadata outside bounds');
    return meta;
  };
  return createProductionBoardReviewGatewayV1({
    inspect:request=>inspectApprovedAccount(request,service),
    contracts:{
      'schedule-options':{validate:intent=>intent===undefined,review:async(_,scope)=>projectStagedScheduleOptions(await checkedSettings(scope))},
      'schedule-review':{validate:intent=>validStagedScheduleReviewIntent(intent)||enableTaskDetails&&validScheduleBatchIntentV1(intent,{confirmed:false}),review:async(intent,scope)=>{
        if(isScheduleBatchV1(intent))return reviewStagedScheduleBatchV1(await checkedRoom(scope),intent,scope);
        const meta=await checkedSettings(scope),raw=await checkedCollection(scope,'schedules');
        const needsTasks=Object.hasOwn(intent,'relation')||intent.kind==='update'&&record(raw)&&
          Object.hasOwn(raw,intent.scheduleId)&&typeof raw[intent.scheduleId]?.relatedTaskId==='string'&&raw[intent.scheduleId].relatedTaskId!=='';
        const tasks=needsTasks?await checkedCollection(scope,'tasks'):undefined;
        return reviewStagedScheduleIntent(raw===null?{}:raw,meta,intent,scope,tasks);
      }},
      'schedule-delete-review':{validate:validScheduleDelete,review:async(intent,scope)=>reviewStagedScheduleDeletion(await checkedRoom(scope),intent,scope)},
      'task-delete-review':{validate:validTaskDelete,review:async(intent,scope)=>reviewStagedTaskDeletion(await checkedRoom(scope),intent,scope)},
      ...(enableTaskMerge?{'task-merge-review':{validate:validTaskMergeQueryV1,review:async(intent,scope)=>reviewTaskMergeV1(await checkedRoom(scope),intent,{...scope,now:service.now()})??{status:'unreviewed'}}}:{}),
      ...(enableRecurrence?{'task-recurring-review':{
        validate:intent=>validRecurringScopeIntentV1(intent),
        review:async(intent,scope)=>{
          const room=await checkedRoom(scope),trusted={...scope,now:service.now()};
          const result=intent.kind==='recurring-delete'?reviewRecurringUnifiedDeletionV1(room,intent,trusted):reviewRecurringRuleUpdateV1(room,intent,trusted);
          return projectRecurringScopeReviewV1(intent,result);
        }
      }}:{}),
      ...(enableTaskDetails?{
        'task-mention-options':{validate:intent=>record(intent)&&Reflect.ownKeys(intent).length===0,review:async(_,scope)=>projectTaskMentionOptionsV1(await checkedRoom(scope),scope.uid)??{status:'unreviewed'}},
        'task-comment-thread':{validate:validTaskCommentThreadQueryV1,review:async(intent,scope)=>{
          // Ownership hints require the trusted creation ledger. Only the
          // explicit comment projection leaves this bounded server snapshot.
          const room=await checkedRoom(scope),tasks=room.shared?.tasks;
          if(!record(tasks)||!Object.hasOwn(tasks,intent.taskKey)||tasks[intent.taskKey]?.revision!==intent.expectedRevision)return {status:'conflict'};
          const task=tasks[intent.taskKey];
          if(projectStagedTaskLifecycleStatus(task,intent.taskKey,tasks,{includeCustom:true})===null)return {status:'unreviewed'};
          return projectTaskCommentThreadV1(task,intent,scope.canWriteShared,{uid:scope.uid,owns:comment=>verifiedTaskCommentOwnerV1(room,{uid:scope.uid,roomId:scope.roomId,taskKey:intent.taskKey,comment})})??{status:'unreviewed'};
        }}
      }:{}),
      ...(enableKnowledge?{
        'knowledge-detail':{validate:validStagedKnowledgeDetailIntent,review:async(intent,scope)=>{
          const result=projectStagedKnowledgeEditor(await checkedRoom(scope),intent,scope);
          return result.status==='ok'?result.detail:result;
        }},
        'task-delete-review-v2':{validate:intent=>validMixedReviewCommand(intent)&&validTaskDelete(intent),review:async(intent,scope)=>reviewStagedTaskDeletionV2(await checkedRoom(scope),intent,scope,service.now())}
      }:{})
    }
  });
}

const boardWritePaths=new Map([
  ['/api/v1/board/task-edit','task-edit'],
  ['/api/v1/board/task-lifecycle','task-lifecycle'],
  ['/api/v1/board/schedule-write','schedule-write'],
  ['/api/v1/board/memo-write','memo-write'],
  ['/api/v1/board/config-write','config-write'],
  ['/api/v1/board/template-write','template-write'],
  ['/api/v1/board/todo-write','todo-write'],
  ['/api/v1/board/inbox-write','inbox-write'],
  ['/api/v1/board/reminder-write','reminder-write'],
  ['/api/v1/board/task-link-write','task-link-write'],
  ['/api/v1/board/task-merge-write','task-merge-write'],
  ['/api/v1/board/sticky-write','sticky-write'],
  ['/api/v1/board/status-settings-write','status-settings-write'],
  ['/api/v1/board/knowledge-write','knowledge-write'],
  ['/api/v1/board/task-delete-v2','task-delete-v2']
]);
// Bind the already reviewed validators and transaction handlers at the trusted
// host boundary. No generic planner, UID, role or database path is selectable
// from a browser request.
function createBoardWriter(service,enableKnowledge,enableTaskDetails,enableRecurrence,enableArchive,enableReminders,enableTaskLinks,enableTaskMerge){
  const bind=(validate,writer)=>({validate,write:request=>writer(request,service)});
  return createProductionBoardWriteGatewayV1({
    inspect:request=>inspectApprovedAccount(request,service),
    contracts:{
      'task-edit':bind(intent=>validTaskEditCommandV578(intent)||(enableTaskDetails&&(validTaskDetailEditCommandV1(intent)||validTaskCollectionEditCommandV1(intent)||validTaskActivityCommandV1(intent))),
        (request,adapter)=>Object.hasOwn(request.intent,'activity')?handleProductionRoomTaskActivityV1(request,adapter):Object.hasOwn(request.intent,'details')?handleProductionRoomTaskDetailEditV1(request,adapter):handleRoomTaskEditV578(request,adapter)),
      'task-lifecycle':bind(intent=>validStagedTaskLifecycleIntent(intent)||(enableTaskLinks&&validTaskFollowupIntentV1(intent))||(enableArchive&&validTaskArchiveIntentV1(intent))||(enableTaskDetails&&(validDetailedTaskCreationV1(intent)||validTodoPromotionIntentV1(intent)||validTaskDuplicateIntentV1(intent)||validTaskBulkIntentV1(intent)))||(enableRecurrence&&(validRecurringTaskCreationV1(intent)||validRecurringTaskStatusIntentV1(intent)||validRecurringScopeIntentV1(intent,true))),
        (request,adapter)=>enableRecurrence&&(['recurring-status','recurring-delete','recurring-rule-update'].includes(request.intent.kind)||request.intent.kind==='create'&&Object.hasOwn(request.intent,'repeat'))?handleProductionRoomRecurringLifecycleV1(request,adapter):enableArchive&&['task-archive','task-restore'].includes(request.intent.kind)?handleProductionRoomTaskArchiveV1(request,adapter):request.intent.kind==='bulk-status'?handleProductionRoomTaskBulkStatusV1(request,adapter):enableTaskLinks&&request.intent.kind==='create-followup'?handleProductionRoomTaskFollowupV1(request,adapter):request.intent.kind==='create-from-todo'?handleProductionRoomDetailedTodoPromotionV1(request,adapter):request.intent.kind==='duplicate'?handleProductionRoomTaskDuplicateV1(request,adapter):request.intent.kind==='create'&&Object.hasOwn(request.intent,'values')?handleProductionRoomDetailedTaskCreationV1(request,adapter):handleRoomTaskLifecycle(request,adapter)),
      'schedule-write':bind(intent=>validStagedScheduleIntent(intent)||enableTaskDetails&&validScheduleBatchIntentV1(intent,{confirmed:true}),
        (request,adapter)=>isScheduleBatchV1(request.intent)?handleProductionRoomScheduleBatchV1(request,adapter):handleRoomScheduleWrite(request,adapter)),
      'todo-write':bind(validPersonalTodoIntent,handlePersonalTodoWrite),
      ...(enableReminders?{'reminder-write':bind(validPersonalReminderIntentV1,handleProductionPersonalReminderWriteV1)}:{}),
      ...(enableTaskLinks?{'task-link-write':bind(validTaskLinkIntentV1,handleProductionRoomTaskLinkV1)}:{}),
      ...(enableTaskMerge?{'task-merge-write':bind(validTaskMergeIntentV1,handleProductionRoomTaskMergeV1)}:{}),
      ...(enableTaskDetails?{'inbox-write':bind(validInboxStateIntentV1,handleProductionPersonalInboxWriteV1),'memo-write':bind(validBusinessMemoIntentV1,handleProductionRoomBusinessMemoWriteV1),...(typeof service.readBoardConfig==='function'?{'config-write':bind(validBoardConfigIntentV1,handleProductionRoomBoardConfigWriteV1)}:{}),...(typeof service.readTaskTemplates==='function'?{'template-write':bind(validTaskTemplateIntentV1,handleProductionRoomTaskTemplateWriteV1)}:{})}:{}),
      'sticky-write':bind(validPersonalStickyIntent,handlePersonalStickyWrite),
      'status-settings-write':bind(validPersonalStatusSettingsIntent,handlePersonalStatusSettingsWrite),
      ...(enableKnowledge?{
        'knowledge-write':bind(intent=>validKnowledgeCommand(intent)&&validStagedKnowledgeIntent(intent),handleProductionRoomKnowledgeWriteV1),
        'task-delete-v2':bind(validStagedTaskDeletionV2Intent,handleProductionRoomTaskDeletionV2)
      }:{})
    }
  });
}

const boardReadPaths=new Map([
  ['/api/v1/board/access','access'],
  ['/api/v1/board/read','board'],
  ['/api/v1/board/status-settings','status-settings'],
  ['/api/v1/board/inbox-feed','inbox-feed']
]);
const reviewPath='/api/v1/shared-status/review';
const writePath='/api/v1/shared-status/retire';
const bodyLimit=131072;
const roomKey=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&
  !['constructor','prototype','__proto__'].includes(value);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const jsonContentType=value=>typeof value==='string'&&/^application\/json(?:;\s*charset=utf-8)?$/i.test(value);
const bearer=value=>typeof value==='string'&&/^Bearer [A-Za-z0-9._~-]{16,8192}$/.test(value);
const writeCodes={ 'invalid-request':400, unauthenticated:401, forbidden:403, conflict:409, unavailable:503, indeterminate:503 };
const reviewCodes={ 'invalid-request':400, unauthenticated:401, forbidden:403, conflict:409, unreviewed:409, 'over-limit':409, unavailable:503 };
const noStore={'cache-control':'no-store','content-type':'application/json; charset=utf-8','x-content-type-options':'nosniff','vary':'Origin'};
const isAllowedOrigin=value=>{
  if(typeof value!=='string')return false;
  try{
    const url=new URL(value),hostname=url.hostname.toLowerCase().replace(/^\[|\]$/g,'');
    const ipAddress=/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(hostname)||hostname.includes(':');
    const localHost=hostname==='localhost'||hostname.endsWith('.localhost')||hostname.endsWith('.local')||
      hostname.startsWith('127.')||hostname==='0.0.0.0';
    return url.protocol==='https:'&&url.origin===value&&hostname.includes('.')&&!ipAddress&&!localHost&&
      !url.username&&!url.password&&url.pathname==='/';
  }catch{return false;}
};
class BodyTooLarge extends Error{}
class InvalidBody extends Error{}
function readBoundedBody(request){
  return new Promise((resolve,reject)=>{
    let size=0,settled=false;
    const chunks=[];
    request.on('data',chunk=>{
      if(settled)return;
      const buffer=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
      size+=buffer.length;
      if(size>bodyLimit){
        settled=true;chunks.length=0;request.pause();reject(new BodyTooLarge());
        // Drain the remainder without buffering so a rejected request does
        // not leave an unread body on a keep-alive connection.
        request.resume();return;
      }
      chunks.push(buffer);
    });
    request.once('end',()=>{
      if(settled)return;
      settled=true;resolve(Buffer.concat(chunks));
    });
    request.once('error',error=>{if(!settled){settled=true;reject(error);}});
  });
}
function send(response,status,payload,origin,extra={}){
  const headers={...noStore,...extra};
  if(origin)headers['access-control-allow-origin']=origin;
  response.writeHead(status,headers);
  response.end(payload===null?'':JSON.stringify(payload));
}
function statusResponse(result,codes){
  if(!record(result)||typeof result.status!=='string')return {code:503,body:{status:'unavailable'}};
  if(Object.hasOwn(codes,result.status)&&exact(result,['status']))return {code:codes[result.status],body:{status:result.status}};
  if(result.status==='indeterminate'&&exact(result,['status','retrySameRequestId'])&&result.retrySameRequestId===true)
    return {code:503,body:{status:'indeterminate',retrySameRequestId:true}};
  return {code:503,body:{status:'unavailable'}};
}
function projectReview(result){
  if(exact(result,['status'])&&result.status==='not-in-use')return {code:200,body:{status:'not-in-use'}};
  if(exact(result,['status','count','targetStatus','affected','confirmation'])&&
    result.status==='ready'&&Number.isSafeInteger(result.count)&&result.count>=1&&result.count<=50&&
    typeof result.targetStatus==='string'&&result.targetStatus.length>0&&result.targetStatus.length<=20&&
    typeof result.confirmation==='string'&&/^[0-9a-f]{64}$/.test(result.confirmation)&&
    Array.isArray(result.affected)&&Reflect.ownKeys(result.affected).length===result.affected.length+1&&
    result.affected.length===result.count&&result.affected.every(row=>exact(row,['taskKey','expectedRevision'])&&
      roomKey(row.taskKey)&&Number.isSafeInteger(row.expectedRevision)&&row.expectedRevision>=0)){
    // Deliberately omit task IDs and revisions from the browser projection.
    return {code:200,body:{status:'ready',count:result.count,targetStatus:result.targetStatus,confirmation:result.confirmation}};
  }
  return statusResponse(result,reviewCodes);
}
function projectWrite(result,requestId){
  if(exact(result,['status','requestId','count'])&&
    ['applied','already-applied'].includes(result.status)&&result.requestId===requestId&&
    Number.isSafeInteger(result.count)&&result.count>=1&&result.count<=50)
    return {code:200,body:{status:result.status,requestId:result.requestId,count:result.count}};
  return statusResponse(result,writeCodes);
}
function parseRequestUrl(value){
  if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//'))return null;
  try{return new URL(value,'https://request.invalid');}catch{return null;}
}
function validPreflightHeaders(value){
  if(value===undefined||value==='')return true;
  if(typeof value!=='string')return false;
  const headers=value.toLowerCase().split(',').map(item=>item.trim()).filter(Boolean);
  return headers.length>0&&headers.every(item=>item==='authorization'||item==='content-type');
}
function validProductionService(service){
  return record(service)&&typeof service.expectedProjectId==='string'&&
    /^[a-z0-9][a-z0-9-]{3,99}$/.test(service.expectedProjectId)&&
    !service.expectedProjectId.startsWith('demo-')&&typeof service.verifyIdToken==='function'&&
    typeof service.readRoom==='function'&&typeof service.transactRoom==='function'&&typeof service.now==='function';
}

/**
 * Create a Node-compatible handler for shared-status routes and opt-in board reads/writes.
 * allowedOrigins must be an explicit HTTPS origin allowlist (no wildcards).
 */
export function createProductionSharedStatusHttpHandlerV1({service,allowedOrigins,enableBoardReads=false,enableBoardWrites=false,enableBoardReviews=false,enableBoardKnowledge=false,enableBoardTaskDetails=false,enableBoardRecurrence=false,enableBoardTaskArchive=false,enableBoardPersonalReminders=false,enableBoardTaskLinks=false,enableBoardTaskMerge=false,enableBoardTaskSort=false,
  reviewHandler=handleProductionRoomSharedStatusReviewV1,
  writeHandler=handleProductionRoomSharedStatusRetirementV1}={}){
  if(!validProductionService(service))throw new TypeError('Production trusted service required');
  if(typeof enableBoardReads!=='boolean'||(enableBoardReads&&!supportsProductionBoardReadsV1(service)))
    throw new TypeError('Explicit trusted board-read configuration required');
  if(typeof enableBoardWrites!=='boolean'||(enableBoardWrites&&!enableBoardReads))
    throw new TypeError('Board writes require explicitly enabled board reads');
  if(typeof enableBoardReviews!=='boolean'||(enableBoardReviews&&(!enableBoardReads||typeof service.readScheduleSettings!=='function')))
    throw new TypeError('Board reviews require explicitly enabled board reads and trusted schedule metadata');
  if(typeof enableBoardKnowledge!=='boolean'||(enableBoardKnowledge&&(!enableBoardReads||!enableBoardWrites||!enableBoardReviews)))
    throw new TypeError('Knowledge requires explicitly enabled board reads, writes and reviews');
  if(typeof enableBoardTaskDetails!=='boolean'||(enableBoardTaskDetails&&(!enableBoardReads||!enableBoardWrites||!enableBoardReviews)))
    throw new TypeError('Task details require explicitly enabled board reads, writes and reviews');
  if(typeof enableBoardRecurrence!=='boolean'||(enableBoardRecurrence&&!enableBoardTaskDetails))
    throw new TypeError('Recurrence requires explicitly enabled task details');
  if(typeof enableBoardTaskArchive!=='boolean'||(enableBoardTaskArchive&&!enableBoardTaskDetails))throw new TypeError('Task archive requires explicitly enabled task details');
  if(typeof enableBoardPersonalReminders!=='boolean'||(enableBoardPersonalReminders&&!enableBoardWrites))throw new TypeError('Personal reminders require explicitly enabled board reads and writes');
  if(typeof enableBoardTaskLinks!=='boolean'||(enableBoardTaskLinks&&!enableBoardTaskDetails))throw new TypeError('Task links require explicitly enabled task details');
  if(typeof enableBoardTaskMerge!=='boolean'||(enableBoardTaskMerge&&(!enableBoardTaskLinks||!enableBoardTaskArchive||!enableBoardReviews||!enableBoardWrites)))throw new TypeError('Task merge requires explicitly enabled links, archive, reviews and writes');
  if(typeof enableBoardTaskSort!=='boolean')throw new TypeError('Invalid task sort opt-in');
  const boardWriter=enableBoardWrites?createBoardWriter(service,enableBoardKnowledge,enableBoardTaskDetails,enableBoardRecurrence,enableBoardTaskArchive,enableBoardPersonalReminders,enableBoardTaskLinks,enableBoardTaskMerge):null;
  const boardReviewer=enableBoardReviews?createBoardReviewer(service,enableBoardKnowledge,enableBoardTaskDetails,enableBoardRecurrence,enableBoardTaskMerge):null;
  if(typeof reviewHandler!=='function'||typeof writeHandler!=='function')throw new TypeError('Trusted status handlers required');
  if(!Array.isArray(allowedOrigins)||allowedOrigins.length<1||allowedOrigins.length>20||
    !allowedOrigins.every(isAllowedOrigin)||new Set(allowedOrigins).size!==allowedOrigins.length)
    throw new TypeError('Exact HTTPS Origin allowlist required');
  const origins=new Set(allowedOrigins);

  return async function handleSharedStatusHttp(request,response){
    const url=parseRequestUrl(request?.url);
    if(!url||url.search||url.hash){send(response,400,{status:'invalid-request'});return true;}
    const path=url.pathname;
    const requestedRead=boardReadPaths.get(path);
    const boardOperation=enableBoardReads&&(requestedRead!=='inbox-feed'||enableBoardTaskDetails===true)?requestedRead:undefined;
    const operationEnabled=operation=>(enableBoardTaskMerge||!['task-merge-review','task-merge-write'].includes(operation))&&(enableBoardTaskLinks||operation!=='task-link-write')&&(enableBoardPersonalReminders||operation!=='reminder-write')&&(enableBoardRecurrence||operation!=='task-recurring-review')&&(enableBoardKnowledge||!knowledgeOperations.has(operation))&&(enableBoardTaskDetails||!['task-comment-thread','task-mention-options','inbox-write','memo-write','config-write','template-write'].includes(operation));
    const mutation=boardWritePaths.get(path),review=boardReviewPaths.get(path);
    const mutationOperation=boardWriter&&operationEnabled(mutation)?mutation:undefined;
    const reviewOperation=boardReviewer&&operationEnabled(review)?review:undefined;
    const noIntent=Boolean(boardOperation)||reviewOperation==='schedule-options';
    if(request.url!==path){send(response,400,{status:'invalid-request'});return true;}
    if(path!==reviewPath&&path!==writePath&&!boardOperation&&!mutationOperation&&!reviewOperation){send(response,404,{status:'not-found'});return true;}
    const origin=request.headers?.origin;
    if(typeof origin!=='string'||!origins.has(origin)){send(response,403,{status:'forbidden'});return true;}

    if(request.method==='OPTIONS'){
      const requestedMethod=request.headers?.['access-control-request-method'];
      const requestedHeaders=request.headers?.['access-control-request-headers'];
      if(requestedMethod!=='POST'||!validPreflightHeaders(requestedHeaders)){
        send(response,403,{status:'forbidden'});return true;
      }
      send(response,204,null,origin,{
        'access-control-allow-methods':'POST, OPTIONS',
        'access-control-allow-headers':'Authorization, Content-Type',
        'access-control-max-age':'600'
      });
      return true;
    }
    if(request.method!=='POST'){
      send(response,405,{status:'method-not-allowed'},origin,{allow:'POST, OPTIONS'});return true;
    }
    if(!jsonContentType(request.headers?.['content-type'])){
      send(response,415,{status:'invalid-content-type'},origin);return true;
    }
    const authorizationHeader=request.headers?.authorization;
    if(!bearer(authorizationHeader)){
      send(response,401,{status:'unauthenticated'},origin);return true;
    }
    const length=request.headers?.['content-length'];
    if(length!==undefined&&(!/^[0-9]+$/.test(String(length))||Number(length)>bodyLimit)){
      request.resume?.();send(response,413,{status:'request-too-large'},origin);return true;
    }

    let body;
    try{
      const bytes=await readBoundedBody(request);
      if(!bytes.length)throw new InvalidBody();
      const text=bytes.toString('utf8');
      if(!Buffer.from(text,'utf8').equals(bytes))throw new InvalidBody();
      body=JSON.parse(text);
      if(!exact(body,noIntent?['roomId']:['roomId','intent'])||!roomKey(body.roomId)||
        (!noIntent&&!record(body.intent)))throw new InvalidBody();
    }catch(error){
      send(response,error instanceof BodyTooLarge?413:400,
        {status:error instanceof BodyTooLarge?'request-too-large':'invalid-request'},origin);
      return true;
    }

    if(boardOperation){
      const result=await handleProductionBoardReadV1(boardOperation,{authorizationHeader,roomId:body.roomId},service,{knowledgeAvailable:enableBoardKnowledge,taskDetailsAvailable:enableBoardTaskDetails,recurrenceAvailable:enableBoardRecurrence,archiveAvailable:enableBoardTaskArchive,reminderAvailable:enableBoardPersonalReminders,taskLinksAvailable:enableBoardTaskLinks,taskSortAvailable:enableBoardTaskSort});
      send(response,result.code,result.body,origin);
      return true;
    }
    if(reviewOperation){
      const result=await boardReviewer(reviewOperation,{authorizationHeader,roomId:body.roomId,...(noIntent?{}:{intent:body.intent})});
      send(response,result.code,result.body,origin);
      return true;
    }
    if(mutationOperation){
      const result=await boardWriter(mutationOperation,{authorizationHeader,roomId:body.roomId,intent:body.intent});
      send(response,result.code,result.body,origin);
      return true;
    }
    if(path===reviewPath){
      try{
        const result=await reviewHandler({authorizationHeader,roomId:body.roomId,intent:body.intent},service);
        const projected=projectReview(result);
        send(response,projected.code,projected.body,origin);
      }catch{
        send(response,503,{status:'unavailable'},origin);
      }
      return true;
    }

    let result;
    try{
      result=await writeHandler({authorizationHeader,roomId:body.roomId,intent:body.intent},service);
    }catch{
      // A write-side exception can happen after a durable commit. Never tell
      // the browser it failed definitively; it must retry the same request ID.
      result={status:'indeterminate',retrySameRequestId:true};
    }
    const projected=projectWrite(result,body.intent.requestId);
    send(response,projected.code,projected.body,origin);
    return true;
  };
}

export const productionSharedStatusRoutesV1=Object.freeze({review:reviewPath,retire:writePath});
