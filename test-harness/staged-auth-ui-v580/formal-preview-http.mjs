// Fixed routes for the explicitly enabled loopback emulator preview only.
import {createHash} from 'node:crypto';
import {plain,scopeKey,recordKey,boardScope,deniedAuthority as projectDeniedAuthority,readFormalBoard as readBoardCore,readFormalStatusSettings as readSettingsCore} from '../../security/formal-board-read-v1.mjs';
import {validPersonalStatusSettingsIntent,projectPersonalStatusSettingsWriteAck,statusSettingsWriteBodyLimit} from '../../security/staged-status-settings-contract.mjs';
import {readFileSync} from 'node:fs';
import {stagedTaskCreateKey,validStagedTaskLifecycleIntent,reviewStagedTaskDeletion,validStagedTaskDeletionV2Intent,reviewStagedTaskDeletionV2} from '../../security/staged-task-lifecycle.mjs';
import {stagedScheduleCreateKey,validStagedScheduleIntent,projectStagedScheduleOptions,validStagedScheduleReviewIntent,reviewStagedScheduleIntent,reviewStagedScheduleDeletion} from '../../security/staged-schedule-write.mjs';
import {validStagedKnowledgeIntent} from '../../security/staged-knowledge-contract.mjs';
import {validStagedKnowledgeDetailIntent,projectStagedKnowledgeEditor} from '../../security/staged-knowledge-lifecycle.mjs';
import {validFormalMixedReviewIntent,projectFormalKnowledgeAck,projectFormalMixedDeleteAck} from './formal-knowledge-http-contract.mjs';
import {parseStagedSharedStatusRetirement} from '../../security/staged-shared-status-review.mjs';
import {validStagedSharedStatusWriteIntent} from '../../security/staged-shared-status-write.mjs';
const writeBodyLimit=16384;
// Knowledge text may exceed 16 KiB in UTF-8; retain the trusted service cap.
const knowledgeWriteBodyLimit=131072;
// Sticky content supports 512 formatting runs plus up to 2000 UTF-16 units.
// Keep the ordinary cap for all other commands; match the trusted sticky
// service's existing bounded parsed-command contract for this route only.
const stickyWriteBodyLimit=131072;
// Full bounded task form fields may exceed the ordinary 16 KiB UTF-8 cap.
// Use the existing trusted service cap only for the composite command.
const compositeWriteBodyLimit=131072;
const version='13.1.0';
const importMap=JSON.stringify({imports:{
  ['https://www.gstatic.com/firebasejs/'+version+'/firebase-app.js']:'/formal/vendor/firebase-app.js',
  '@firebase/app':'/formal/vendor/firebase-app.js'
}});
// Pin the exact stylesheet emitted by the reviewed Origin note editor.
// A changed stylesheet requires an explicit new digest, not unsafe-inline.
const noteEditorStyleHash='/k8e7r0BKy+EdT8g4zFuTrZRQolJ0fEfshAnZKVX2MU=';
const stickyCanvasStyleHash='GVopbDW/16yC5pm46djtIO2dcpcdtzztuCLBGflWJx4=';
const csp="default-src 'none'; script-src 'self' 'sha256-"+createHash('sha256').update(importMap).digest('base64')+"'; style-src 'self' 'sha256-"+noteEditorStyleHash+"' 'sha256-"+stickyCanvasStyleHash+"'; connect-src 'self' http://127.0.0.1:9099; form-action 'self'; frame-ancestors 'none'";
const baseHeaders={'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','content-security-policy':csp};
const assets=new Map([
  ['/formal/','index.html'],['/formal/style.css','style.css'],['/formal/formal-entry.mjs','formal-entry.mjs'],['/formal/formal-ui.mjs','formal-ui.mjs'],
  ['/formal/formal-task-status-label.mjs','formal-task-status-label.mjs'],
  ['/formal/formal-status-settings-reader.mjs','formal-status-settings-reader.mjs'],
  ['/formal/formal-task-recurrence-fields-v1.mjs','formal-task-recurrence-fields-v1.mjs'],
  ['/formal/formal-status-settings-editor.mjs','formal-status-settings-editor.mjs'],
  ['/formal/formal-shared-status-retirement.mjs','formal-shared-status-retirement.mjs'],
  ['/formal/formal-board-transport.mjs','formal-board-transport.mjs'],
  ['/formal/formal-knowledge-editor.mjs','formal-knowledge-editor.mjs'],
  ['/formal/formal-schedule-time.mjs','formal-schedule-time.mjs'],
  ['/formal/formal-schedule-display.mjs','formal-schedule-display.mjs'],
  ['/security/formal-schedule-display-v1.mjs','../../security/formal-schedule-display-v1.mjs'],
  ['/security/formal-schedule-filter-v1.mjs','../../security/formal-schedule-filter-v1.mjs'],
  ['/formal/formal-personal-reminder-runtime-v1.mjs','formal-personal-reminder-runtime-v1.mjs'],
  ['/formal/formal-schedule-editor.mjs','formal-schedule-editor.mjs'],
  ['/formal/formal-task-detail-editor-v1.mjs','formal-task-detail-editor-v1.mjs'],
  ['/security/task-detail-fields-v1.mjs','../../security/task-detail-fields-v1.mjs'],
  ['/security/task-collection-fields-v1.mjs','../../security/task-collection-fields-v1.mjs'],
  ['/security/task-activity-v1.mjs','../../security/task-activity-v1.mjs'],
  ['/security/task-mention-wire-v1.mjs','../../security/task-mention-wire-v1.mjs'],
  ['/security/inbox-state-v1.mjs','../../security/inbox-state-v1.mjs'],
  ['/security/task-creation-fields-v1.mjs','../../security/task-creation-fields-v1.mjs'],
  ['/security/task-followup-wire-v1.mjs','../../security/task-followup-wire-v1.mjs'],
  ['/security/task-archive-wire-v1.mjs','../../security/task-archive-wire-v1.mjs'],
  ['/security/personal-reminder-wire-v1.mjs','../../security/personal-reminder-wire-v1.mjs'],
  ['/security/task-link-wire-v1.mjs','../../security/task-link-wire-v1.mjs'],
  ['/security/task-link-board-v1.mjs','../../security/task-link-board-v1.mjs'],
  ['/security/task-merge-wire-v1.mjs','../../security/task-merge-wire-v1.mjs'],
  ['/security/task-merge-board-v1.mjs','../../security/task-merge-board-v1.mjs'],
  ['/security/formal-task-favorites-v1.mjs','../../security/formal-task-favorites-v1.mjs'],
  ['/security/formal-task-sort-v1.mjs','../../security/formal-task-sort-v1.mjs'],
  ['/security/formal-task-filter-v1.mjs','../../security/formal-task-filter-v1.mjs'],
  ['/security/formal-theme-v1.mjs','../../security/formal-theme-v1.mjs'],
  ['/security/formal-task-layout-v1.mjs','../../security/formal-task-layout-v1.mjs'],
  ['/security/task-template-wire-v1.mjs','../../security/task-template-wire-v1.mjs'],
  ['/security/business-memo-wire-v1.mjs','../../security/business-memo-wire-v1.mjs'],
  ['/security/board-config-wire-v1.mjs','../../security/board-config-wire-v1.mjs'],
  ['/security/schedule-batch-wire-v1.mjs','../../security/schedule-batch-wire-v1.mjs'],
  ['/security/task-recurring-editor-model-v1.mjs','../../security/task-recurring-editor-model-v1.mjs'],
  ['/security/task-recurrence-rule-v1.mjs','../../security/task-recurrence-rule-v1.mjs'],
  ['/security/task-recurrence-create-v1.mjs','../../security/task-recurrence-create-v1.mjs'],
  ['/security/task-recurring-scope-wire-v1.mjs','../../security/task-recurring-scope-wire-v1.mjs'],
  ['/security/task-recurring-delete-dispatch-v1.mjs','../../security/task-recurring-delete-dispatch-v1.mjs'],
  ['/security/task-recurring-status-wire-v1.mjs','../../security/task-recurring-status-wire-v1.mjs'],
  ['/security/task-reservation-view-v1.mjs','../../security/task-reservation-view-v1.mjs'],
  ['/security/task-start-date-v1.mjs','../../security/task-start-date-v1.mjs'],
  ['/security/task-duplicate-wire-v1.mjs','../../security/task-duplicate-wire-v1.mjs'],
  ['/security/task-bulk-wire-v1.mjs','../../security/task-bulk-wire-v1.mjs'],
  ['/note-text-format-v671.js','../../note-text-format-v671.js'],
  ['/origin-note-editor-v671.js','../../origin-note-editor-v671.js'],
  ['/origin-personal-sticky-v659.js','../../origin-personal-sticky-v659.js'],
  ['/formal/formal-sticky-canvas-adapter.mjs','formal-sticky-canvas-adapter.mjs'],
  ['/formal/vendor/firebase-app.js','../../node_modules/firebase/firebase-app.js'],['/formal/vendor/firebase-auth.js','../../node_modules/firebase/firebase-auth.js'],
  ['/security/staged-browser-account-session.mjs','../../security/staged-browser-account-session.mjs'],['/security/staged-status-settings-contract.mjs','../../security/staged-status-settings-contract.mjs']
]);
const response=(code,body,type='application/json; charset=utf-8')=>({code,body,headers:{...baseHeaders,'content-type':type}});
const json=(code,body)=>response(code,JSON.stringify(body));
const textAsset=name=>readFileSync(new URL(name,import.meta.url),'utf8');
// Use the same scoped projection in the loopback preview and future production server.
const deniedAuthority=result=>{const denied=projectDeniedAuthority(result);return json(denied.code,denied.body);};
async function readFormalBoard(authorizationHeader,inspect,readCollection,now,knowledgeAvailable){
  const result=await readBoardCore(authorizationHeader,inspect,typeof readCollection==='function'?path=>readCollection(path):undefined,now,knowledgeAvailable);
  return json(result.code,result.body);
}
async function readFormalStatusSettings(authorizationHeader,inspect,readCollection){
  const result=await readSettingsCore(authorizationHeader,inspect,typeof readCollection==='function'?path=>readCollection(path):undefined);
  return json(result.code,result.body);
}
// Only reviewed mutation contracts are reachable from the formal demo host.
// Their trusted handlers validate command fields, derive UID from the token,
// and recheck current authorization/revision in the room transaction itself.
const writePaths=new Set(['/formal/task-edit','/formal/todo-write','/formal/task-lifecycle','/formal/sticky-write','/formal/schedule-write','/formal/status-settings-write']);
const knowledgeWritePaths=new Set(['/formal/knowledge-write','/formal/task-delete-v2']);
const sharedStatusWritePath='/formal/shared-status-retirement';
const sharedStatusReviewPath='/formal/shared-status-review';
const uncertain=()=>json(503,{status:'indeterminate',retrySameRequestId:true});
const writeErrors=new Map([['invalid-request',400],['unauthenticated',401],['forbidden',403],['conflict',409],['unavailable',503]]);
async function readWriteIntent(contentType,bodyStream,limit=writeBodyLimit,expandedCommand){
  if(typeof contentType!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType)
    ||typeof bodyStream?.[Symbol.asyncIterator]!=='function')return null;
  try{
    const chunks=[];let size=0;
    // A Node IncomingMessage iterator can stop without destroying the socket
    // before the host has had a chance to send a rejection response.
    const input=typeof bodyStream.iterator==='function'?bodyStream.iterator({destroyOnReturn:false}):bodyStream;
    for await(const chunk of input){
      if(!(chunk instanceof Uint8Array))return null;
      size+=chunk.byteLength;if(size>limit)return null;
      chunks.push(Buffer.from(chunk));
    }
    const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
    return plain(value)&&(!expandedCommand||size<=writeBodyLimit||expandedCommand(value))?value:null;
  }catch{return null;}
}
// These read-only routes disclose only the reviewed option/conflict projection,
// never the full legacy metadata, identity map, private data or receipts.
// Bound the server-only candidate after retrieval. Never truncate a room:
// omitting a dependency could produce a false eligibility result.
function boundedDeletionRoom(room){
  if(!plain(room))return false;
  const limit=100000,byteLimit=2097152,stack=[room];let visited=0,bytes=0;
  while(stack.length){
    const value=stack.pop();if(++visited>limit)return false;
    if(typeof value==='string'){if(value.length>byteLimit)return false;bytes+=Buffer.byteLength(value,'utf8');}
    else if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))bytes+=8;
    else if(plain(value)||Array.isArray(value)){
      if(Array.isArray(value)&&value.length>limit)return false;
      for(const key in value){
        if(!Object.hasOwn(value,key))continue;
        if(visited+stack.length>=limit||key.length>byteLimit)return false;
        bytes+=Buffer.byteLength(key,'utf8')+8;if(bytes>byteLimit)return false;
        stack.push(value[key]);
      }
    }else return false;
    if(bytes>byteLimit)return false;
  }
  return true;
}
async function readFormalSchedule({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,readCollection,readScheduleSettings,readScheduleDeletionRoom}){
  const reviewing=pathname==='/formal/schedule-review';
  const deleting=pathname==='/formal/schedule-delete-review';
  const intent=(reviewing||deleting)&&hasBody?await readWriteIntent(contentType,bodyStream):null;
  if(reviewing&&!validStagedScheduleReviewIntent(intent)||deleting&&(!validStagedScheduleIntent(intent)||intent.kind!=='delete'))return json(400,{status:'invalid-request'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(!scope.canWriteShared)return json(403,{status:'forbidden'});
  let result;
  if(deleting){
    if(typeof readScheduleDeletionRoom!=='function')return json(503,{status:'unavailable'});
    const room=await readScheduleDeletionRoom(scope.roomId);
    if(!boundedDeletionRoom(room))return json(503,{status:'unavailable'});
    result=reviewStagedScheduleDeletion(room,intent,scope);
  }else{
    if(typeof readScheduleSettings!=='function'||(reviewing&&typeof readCollection!=='function'))return json(503,{status:'unavailable'});
    const meta=await readScheduleSettings(scope.roomId);
    const raw=reviewing?await readCollection('roomsV2/'+scope.roomId+'/shared/schedules'):null;
    // Only association-dependent reviews need an additional shared task read.
    // The path is derived from the verified scope, never the command's target.
    const needsTasks=reviewing&&(Object.hasOwn(intent,'relation')||
      intent.kind==='update'&&plain(raw)&&Object.hasOwn(raw,intent.scheduleId)&&
      typeof raw[intent.scheduleId]?.relatedTaskId==='string'&&raw[intent.scheduleId].relatedTaskId!=='');
    const tasks=needsTasks?await readCollection('roomsV2/'+scope.roomId+'/shared/tasks'):undefined;
    result=reviewing?reviewStagedScheduleIntent(raw===null?{}:raw,meta,intent,scope,tasks):projectStagedScheduleOptions(meta);
  }
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  if(deleting){
    if(result.status==='forbidden')return json(403,{status:'forbidden'});
    if(result.status==='conflict')return json(409,{status:'conflict'});
    if(result.status!=='eligible')return json(503,{status:'unavailable'});
    return json(200,{status:'ok',scope,review:{status:'eligible'}});
  }
  if(reviewing&&['unreviewed','conflict'].includes(result.status))return json(409,{status:result.status});
  return json(200,{status:'ok',scope,...(reviewing?{review:result}:{options:result})});
}
// A deletion review uses the existing fixed-room server adapter. The full
// snapshot remains server-side; only the bounded impact projection is returned.
async function readFormalTaskDeletion({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,readScheduleDeletionRoom,now}){
  const mixed=pathname==='/formal/task-delete-review-v2';
  const intent=hasBody?await readWriteIntent(contentType,bodyStream):null;
  if(mixed?!validFormalMixedReviewIntent(intent):(!validStagedTaskLifecycleIntent(intent)||intent.kind!=='delete'||Object.hasOwn(intent,'scheduleUnlinkApproval')))return json(400,{status:'invalid-request'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(!scope.canWriteShared)return json(403,{status:'forbidden'});
  if(typeof readScheduleDeletionRoom!=='function')return json(503,{status:'unavailable'});
  const room=await readScheduleDeletionRoom(scope.roomId);
  const result=mixed?reviewStagedTaskDeletionV2(room,intent,scope,now()):reviewStagedTaskDeletion(room,intent,scope);
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  if(result.status==='forbidden')return json(403,{status:'forbidden'});
  if(['conflict','unreviewed'].includes(result.status))return json(409,{status:result.status});
  if(result.status!=='eligible')return json(503,{status:'unavailable'});
  return json(200,{status:'ok',scope,review:result});
}
// The selected-task detail deliberately uses the fixed-room review reader,
// not the ordinary board's collection reads or any client-selected path.
async function readFormalKnowledgeDetail({authorizationHeader,hasBody,contentType,bodyStream},{inspect,readScheduleDeletionRoom}){
  const intent=hasBody?await readWriteIntent(contentType,bodyStream):null;
  if(!validStagedKnowledgeDetailIntent(intent))return json(400,{status:'invalid-request'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(!scope.canWriteShared)return json(403,{status:'forbidden'});
  if(typeof readScheduleDeletionRoom!=='function')return json(503,{status:'unavailable'});
  const room=await readScheduleDeletionRoom(scope.roomId),result=projectStagedKnowledgeEditor(room,intent,scope);
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  if(result.status==='forbidden')return json(403,{status:'forbidden'});
  if(['conflict','unreviewed'].includes(result.status))return json(409,{status:result.status});
  if(result.status!=='ok')return json(503,{status:'unavailable'});
  return json(200,{status:'ok',scope,detail:result.detail});
}
async function writeFormalBoard({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,writeTask,writeTodo,writeLifecycle,writeSticky,writeSchedule,writeKnowledge,writeMixedDeletion,writeStatusSettings,writeSharedStatus}){
  const edit=pathname==='/formal/task-edit',lifecycle=pathname==='/formal/task-lifecycle',task=edit||lifecycle;
  const sticky=pathname==='/formal/sticky-write',schedule=pathname==='/formal/schedule-write',settingsWrite=pathname==='/formal/status-settings-write';
  const knowledge=pathname==='/formal/knowledge-write',mixed=pathname==='/formal/task-delete-v2',sharedStatusWrite=pathname===sharedStatusWritePath;
  const writer=sharedStatusWrite?writeSharedStatus:settingsWrite?writeStatusSettings:knowledge?writeKnowledge:mixed?writeMixedDeletion:edit?writeTask:lifecycle?writeLifecycle:sticky?writeSticky:schedule?writeSchedule:writeTodo;
  if(typeof writer!=='function')return json(503,{status:'unavailable'});
  const intent=hasBody?await readWriteIntent(contentType,bodyStream,sharedStatusWrite?131072:settingsWrite?statusSettingsWriteBodyLimit:knowledge?knowledgeWriteBodyLimit:sticky?stickyWriteBodyLimit:lifecycle?compositeWriteBodyLimit:writeBodyLimit,
    lifecycle?value=>value.kind==='create-from-schedule':undefined):null;
  if(!intent||(settingsWrite&&!validPersonalStatusSettingsIntent(intent))||(sharedStatusWrite&&!validStagedSharedStatusWriteIntent(intent))||(lifecycle&&!validStagedTaskLifecycleIntent(intent))||(schedule&&!validStagedScheduleIntent(intent))||(knowledge&&!validStagedKnowledgeIntent(intent))||(mixed&&!validStagedTaskDeletionV2Intent(intent)))return json(400,{status:'invalid-request'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if((task||schedule||knowledge||mixed||sharedStatusWrite)&&!scope.canWriteShared)return json(403,{status:'forbidden'});
  // From invocation onward a thrown error can mean a lost post-commit ACK.
  // Never return a different request ID or imply that the mutation rolled back.
  try{
    const result=await writer({authorizationHeader,roomId:scope.roomId,intent});
    if(!plain(result))return uncertain();
    if(writeErrors.has(result.status))return json(writeErrors.get(result.status),{status:result.status});
    if(![edit?'updated':'applied','already-applied'].includes(result.status))return uncertain();
    if(knowledge||mixed||settingsWrite||sharedStatusWrite){
      const sharedAck=plain(result)&&Reflect.ownKeys(result).length===3&&
        ['status','requestId','count'].every(key=>Object.hasOwn(result,key))&&
        ['applied','already-applied'].includes(result.status)&&result.requestId===intent.requestId&&
        Number.isSafeInteger(result.count)&&result.count>=1&&result.count<=50
        ?{status:result.status,requestId:result.requestId,count:result.count}:null;
      const ack=sharedStatusWrite?sharedAck:settingsWrite?projectPersonalStatusSettingsWriteAck(intent,result):knowledge?projectFormalKnowledgeAck(intent,result,scope):projectFormalMixedDeleteAck(intent,result);
      if(!ack)return uncertain();
      const current=boardScope(await inspect(authorizationHeader));
      if(!current||Object.keys(scope).some(key=>scope[key]!==current[key]))return uncertain();
      return json(200,ack);
    }
    const key=sticky?'noteId':task?'taskKey':schedule?'scheduleId':'todoId',id=result[key];
    const composite=lifecycle&&intent.kind==='create-from-schedule';
    const creating=!edit&&intent.kind==='create';
    if(composite){
      const keys=['status','taskKey','revision','scheduleId','scheduleRevision'];
      if(Reflect.ownKeys(result).length!==keys.length||!keys.every(key=>Object.hasOwn(result,key))||
        id!==stagedTaskCreateKey(scope.uid,intent.requestId)||result.revision!==1||
        result.scheduleId!==intent.scheduleId||result.scheduleRevision!==intent.expectedScheduleRevision+1)return uncertain();
    }else if(lifecycle&&intent.kind==='delete'&&Object.hasOwn(intent,'scheduleUnlinkApproval')){
      const keys=['status','taskKey','revision'];
      if(Reflect.ownKeys(result).length!==keys.length||!keys.every(key=>Object.hasOwn(result,key))||id!==intent.taskKey||result.revision!==intent.expectedRevision+1)return uncertain();
    }else if(sticky){
      // The existing sticky planner owns validation and per-field revisions.
      // A sticky ACK has no aggregate revision; verify the exact note identity
      // (including the planner's deterministic create ID) and disclose no body.
      if(!scopeKey(intent.requestId)||!['create','update','move','delete'].includes(intent.kind)
        ||!recordKey(id)||!/^[A-Za-z0-9_-]{1,128}$/.test(id)
        ||id!==(creating?'formalNote_'+createHash('sha256').update(intent.requestId).digest('hex'):intent.noteId))return uncertain();
    }else{
      const expected=creating?1:intent.expectedRevision+1;
      if(!recordKey(id)||!Number.isSafeInteger(result.revision)||result.revision!==expected
        ||(!creating&&id!==intent[key])||(lifecycle&&creating&&id!==stagedTaskCreateKey(scope.uid,intent.requestId))
        ||(schedule&&creating&&id!==stagedScheduleCreateKey(scope.uid,intent.requestId)))return uncertain();
    }
    const current=boardScope(await inspect(authorizationHeader));
    if(!current||Object.keys(scope).some(key=>scope[key]!==current[key]))return uncertain();
    return json(200,{status:result.status,[key]:id,...(sticky?{}:{revision:result.revision}),
      ...(composite?{scheduleId:result.scheduleId,scheduleRevision:result.scheduleRevision}:{})});
  }catch{return uncertain();}
}
// Shared-status review is an internal server operation. The browser receives
// only the count, target label and opaque confirmation; task IDs and the room
// snapshot never cross this boundary.
async function readFormalSharedStatusReview({authorizationHeader,hasBody,contentType,bodyStream},{inspect,reviewSharedStatus}){
  const intent=hasBody?await readWriteIntent(contentType,bodyStream,131072):null;
  const parsed=parseStagedSharedStatusRetirement(intent);
  if(!parsed)return json(400,{status:'invalid-request'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(!scope.canWriteShared)return json(403,{status:'forbidden'});
  if(typeof reviewSharedStatus!=='function')return json(503,{status:'unavailable'});
  const result=await reviewSharedStatus({authorizationHeader,roomId:scope.roomId,intent});
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  if(plain(result)&&Reflect.ownKeys(result).length===1&&result.status==='not-in-use')return json(200,{status:'not-in-use'});
  if(plain(result)&&Reflect.ownKeys(result).length===5&&
    ['status','count','targetStatus','affected','confirmation'].every(key=>Object.hasOwn(result,key))&&
    result.status==='ready'&&Number.isSafeInteger(result.count)&&result.count>=1&&result.count<=50&&
    result.targetStatus===parsed.targetStatus&&typeof result.confirmation==='string'&&/^[0-9a-f]{64}$/.test(result.confirmation)&&
    Array.isArray(result.affected)&&Reflect.ownKeys(result.affected).length===result.affected.length+1&&
    result.affected.length===result.count&&result.affected.every(row=>plain(row)&&Reflect.ownKeys(row).length===2&&
      Object.hasOwn(row,'taskKey')&&Object.hasOwn(row,'expectedRevision')&&recordKey(row.taskKey)&&
      Number.isSafeInteger(row.expectedRevision)&&row.expectedRevision>=0))
    return json(200,{status:'ready',count:result.count,targetStatus:result.targetStatus,confirmation:result.confirmation});
  if(plain(result)&&Reflect.ownKeys(result).length===1&&writeErrors.has(result.status))return json(writeErrors.get(result.status),{status:result.status});
  if(plain(result)&&Reflect.ownKeys(result).length===1&&['unreviewed','over-limit'].includes(result.status))return json(409,{status:result.status});
  return json(503,{status:'unavailable'});
}
export async function dispatchFormalPreviewRequest({method,pathname,origin,originHeader,authorizationHeader,hasBody=false,contentType,bodyStream},{inspect,readAsset=textAsset,readCollection,writeTask,writeTodo,writeLifecycle,writeSticky,writeSchedule,readScheduleSettings,readScheduleDeletionRoom,now=Date.now,knowledgePreview=false,sharedStatusPreview=false,writeKnowledge,writeMixedDeletion,writeStatusSettings,reviewSharedStatus,writeSharedStatus}){
  if(!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(origin))throw Error('Local preview origin required');
  if(method==='GET'&&assets.has(pathname)){
    const name=assets.get(pathname);let body=readAsset(name);
    if(name==='index.html'){
      const original='<script type="module" src="./client.js"></script>';
      if(body.split(original).length!==2)throw Error('Shared preview template changed');
      body=body.replace(original,'<script type="importmap">'+importMap+'</script>\n  <script type="module" src="./formal-entry.mjs"></script>');
    }
    return response(200,body,name==='index.html'?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  }
  const newWrite=knowledgePreview===true&&knowledgeWritePaths.has(pathname)||sharedStatusPreview===true&&pathname===sharedStatusWritePath;
  const newReview=knowledgePreview===true&&pathname==='/formal/task-delete-review-v2',newDetail=knowledgePreview===true&&pathname==='/formal/knowledge-detail';
  const newSharedStatusReview=sharedStatusPreview===true&&pathname===sharedStatusReviewPath;
  if(method!=='POST'||(!newWrite&&!newReview&&!newDetail&&!newSharedStatusReview&&!['/formal/access','/formal/board','/formal/status-settings','/formal/schedule-options','/formal/schedule-review','/formal/schedule-delete-review','/formal/task-delete-review',...writePaths].includes(pathname)))return null;
  if(originHeader!==origin)return json(403,{status:'forbidden'});
  if(hasBody&&!newWrite&&!newReview&&!newDetail&&!newSharedStatusReview&&!writePaths.has(pathname)&&pathname!=='/formal/schedule-review'&&pathname!=='/formal/schedule-delete-review'&&pathname!=='/formal/task-delete-review')return json(400,{status:'invalid-request'});
  if(typeof authorizationHeader!=='string'||!/^Bearer \S{1,16384}$/.test(authorizationHeader))return json(401,{status:'unauthenticated'});
  try{
    if(newWrite||writePaths.has(pathname))return await writeFormalBoard({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,writeTask,writeTodo,writeLifecycle,writeSticky,writeSchedule,writeKnowledge,writeMixedDeletion,writeStatusSettings,writeSharedStatus});
    if(newSharedStatusReview)return await readFormalSharedStatusReview({authorizationHeader,hasBody,contentType,bodyStream},{inspect,reviewSharedStatus});
    if(newDetail)return await readFormalKnowledgeDetail({authorizationHeader,hasBody,contentType,bodyStream},{inspect,readScheduleDeletionRoom});
    if(newReview||pathname==='/formal/task-delete-review')return await readFormalTaskDeletion({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,readScheduleDeletionRoom,now});
    if(pathname==='/formal/schedule-options'||pathname==='/formal/schedule-review'||pathname==='/formal/schedule-delete-review')return await readFormalSchedule({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,readCollection,readScheduleSettings,readScheduleDeletionRoom});
    if(pathname==='/formal/status-settings')return await readFormalStatusSettings(authorizationHeader,inspect,readCollection);
    if(pathname==='/formal/board')return await readFormalBoard(authorizationHeader,inspect,readCollection,now,knowledgePreview===true&&typeof readScheduleDeletionRoom==='function'&&typeof writeKnowledge==='function'&&typeof writeMixedDeletion==='function');
    const result=await inspect(authorizationHeader);
    if(result?.status==='bound'){
      const {uid,roomId,displayName,role,canWriteShared}=result.session;
      return json(200,{status:'bound',session:{uid,roomId,displayName,role,canWriteShared,approved:true}});
    }
    if(result?.status==='forbidden')return json(403,{status:'forbidden'});
    if(result?.status==='unauthenticated')return json(401,{status:'unauthenticated'});
    return json(503,{status:'unavailable'});
  }catch{return json(503,{status:'unavailable'});}
}
