import {taskMergeAckV1} from './task-merge-wire-v1.mjs';
import {taskFollowupAckV1} from './task-followup-wire-v1.mjs';
import {taskLinkAckV1} from './task-link-wire-v1.mjs';
import {personalReminderAckV1} from './personal-reminder-wire-v1.mjs';
import {taskArchiveAckV1} from './task-archive-wire-v1.mjs';
import {todoPromotionAckV1} from './task-creation-fields-v1.mjs';
import {taskBulkAckV1} from './task-bulk-wire-v1.mjs';
// Trusted server-only gateway for the reviewed board mutation contracts.
// Identity is derived from the server session; existing planners remain the
// authority for every transaction attempt, ownership, revision and replay.
import {createHash} from 'node:crypto';
import {isScheduleBatchV1,scheduleBatchAckV1} from './schedule-batch-wire-v1.mjs';
import {knowledgeAck,mixedDeleteAck} from './board-knowledge-wire-v1.mjs';
const operations=Object.freeze({
  'task-edit':{key:'taskKey',shared:true},
  'task-lifecycle':{key:'taskKey',shared:true,createPrefix:'formalTask_',scoped:true},
  'schedule-write':{key:'scheduleId',shared:true,createPrefix:'formalSchedule_',scoped:true},
  'memo-write':{key:'memoId',shared:true,createPrefix:'formalMemo_',scoped:true},
  'config-write':{key:'requestId',shared:true,admin:true},
  'template-write':{key:'requestId',shared:true,admin:true},
  'todo-write':{key:'todoId',shared:false,createPrefix:'formalTodo_'},
  'inbox-write':{key:'inboxId',shared:false},
  'reminder-write':{key:'taskKey',shared:false},
  'task-link-write':{key:'taskKey',shared:true},
  'task-merge-write':{key:'taskKey',shared:true},
  'sticky-write':{key:'noteId',shared:false,createPrefix:'formalNote_'},
  'status-settings-write':{key:'requestId',shared:false},
  'knowledge-write':{key:'knowledgeId',shared:true},
  'task-delete-v2':{key:'taskKey',shared:true}
});
const scopeKeys=['uid','roomId','displayName','role','canWriteShared'];
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const safeKey=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const recordKey=value=>typeof value==='string'&&value.length>0&&Buffer.byteLength(value,'utf8')<=768&&
  !/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const revision=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER;
const digest=value=>createHash('sha256').update(value).digest('hex');
const reply=(code,status)=>({code,body:{status}});
const uncertain=()=>({code:503,body:{status:'indeterminate',retrySameRequestId:true}});
function scopeFrom(result,roomId){
  const s=result?.session;
  if(result?.status!=='bound'||!record(s)||!safeKey(s.uid)||s.roomId!==roomId||
    typeof s.displayName!=='string'||!s.displayName||s.displayName.length>64||s.displayName!==s.displayName.trim()||
    /[\u0000-\u001f\u007f]/.test(s.displayName)||!['viewer','editor','admin'].includes(s.role)||s.canWriteShared!==(s.role!=='viewer'))return null;
  return Object.freeze(Object.fromEntries(scopeKeys.map(key=>[key,s[key]])));
}
function denial(result){
  const codes={unauthenticated:401,forbidden:403,'invalid-request':400,unavailable:503};
  return Object.hasOwn(codes,result?.status)?reply(codes[result.status],result.status):reply(503,'unavailable');
}
function expectedRecordId(spec,intent,scope){
  return spec.createPrefix+(spec.scoped?digest(JSON.stringify([scope.uid,intent.requestId])):digest(intent.requestId));
}
// Exact, minimal historical ACK. The planner's success status is not enough:
// bind it to the command's record identity, request and expected revision.
export function projectBoardWriteAckV1(operation,intent,result,scope){
  if(!Object.hasOwn(operations,operation)||!record(intent)||!safeKey(intent.requestId)||!record(result)||!safeKey(scope?.uid))return null;
  const spec=operations[operation],status=result.status;
  if(![operation==='task-edit'?'updated':'applied','already-applied'].includes(status))return null;
  if(operation==='reminder-write')return personalReminderAckV1(intent,result);
  if(operation==='task-link-write')return taskLinkAckV1(intent,result);
  if(operation==='task-merge-write')return taskMergeAckV1(intent,result);
  if(operation==='status-settings-write')return exact(result,['status','requestId'])&&result.requestId===intent.requestId?{status,requestId:intent.requestId}:null;
  if(operation==='knowledge-write'){
    if(!safeKey(scope.roomId))return null;
    const id=intent.kind==='create'?'formalKnowledge_'+digest(JSON.stringify(['knowledge-create-key-v1',scope.roomId,scope.uid,intent.requestId])):intent.knowledgeId;
    return knowledgeAck(intent,result,id);
  }
  if(operation==='task-delete-v2')return mixedDeleteAck(intent,result);
  if(operation==='task-lifecycle'&&intent.kind==='bulk-status')return taskBulkAckV1(intent,result);
  if(operation==='schedule-write'&&isScheduleBatchV1(intent))return scheduleBatchAckV1(intent,result);
  if(operation==='task-lifecycle'&&intent.kind==='create-followup')return taskFollowupAckV1(intent,result,expectedRecordId(spec,intent,scope));
  if(operation==='task-lifecycle'&&intent.kind==='create-from-todo')return todoPromotionAckV1(intent,result,expectedRecordId(spec,intent,scope));
  if(operation==='task-lifecycle'&&['task-archive','task-restore'].includes(intent.kind))return taskArchiveAckV1(intent,result);
  const composite=operation==='task-lifecycle'&&intent.kind==='create-from-schedule';
  const creating=operation!=='task-edit'&&(intent.kind==='create'||composite||operation==='task-lifecycle'&&intent.kind==='duplicate');
  const id=creating&&spec.createPrefix?expectedRecordId(spec,intent,scope):intent[spec.key];
  if(!recordKey(id)||result[spec.key]!==id)return null;
  if(operation==='sticky-write')return exact(result,['status','noteId'])?{status,noteId:id}:null;
  const expected=creating?1:revision(intent.expectedRevision)?intent.expectedRevision+1:null;
  if(!Number.isSafeInteger(expected)||result.revision!==expected)return null;
  if(composite){
    if(!exact(result,['status','taskKey','revision','scheduleId','scheduleRevision'])||!recordKey(intent.scheduleId)||
      result.scheduleId!==intent.scheduleId||!revision(intent.expectedScheduleRevision)||result.scheduleRevision!==intent.expectedScheduleRevision+1)return null;
    return {status,taskKey:id,revision:expected,scheduleId:intent.scheduleId,scheduleRevision:result.scheduleRevision};
  }
  return exact(result,['status',spec.key,'revision'])?{status,[spec.key]:id,revision:expected}:null;
}
// Contracts and identity inspector are trusted host dependencies, not request fields.
export function createProductionBoardWriteGatewayV1({inspect,contracts}={}){
  if(typeof inspect!=='function'||!record(contracts))throw new TypeError('Trusted board mutation dependencies required');
  const enabled=new Map();
  for(const [operation,contract] of Object.entries(contracts)){
    if(!Object.hasOwn(operations,operation)||typeof contract?.validate!=='function'||typeof contract?.write!=='function')throw new TypeError('Unknown board mutation contract');
    enabled.set(operation,Object.freeze({validate:contract.validate,write:contract.write}));
  }
  return async function writeBoard(operation,request){
    const contract=enabled.get(operation);
    if(!contract)return reply(404,'not-found');
    if(!exact(request,['authorizationHeader','roomId','intent'])||!safeKey(request.roomId)||!record(request.intent))return reply(400,'invalid-request');
    const {roomId,authorizationHeader}=request;
    if(typeof authorizationHeader!=='string'||!/^Bearer [A-Za-z0-9._~-]{16,8192}$/.test(authorizationHeader))return reply(401,'unauthenticated');
    let intent;
    try{
      const json=JSON.stringify(request.intent);
      if(typeof json!=='string')return reply(400,'invalid-request');
      const large=operation==='task-edit'&&Object.hasOwn(request.intent,'collections')||operation==='knowledge-write'||operation==='memo-write'||operation==='template-write'||operation==='sticky-write'||operation==='status-settings-write'||operation==='task-lifecycle'&&(request.intent.kind==='bulk-status'||request.intent.kind==='create-followup'||request.intent.kind==='create-from-todo'||request.intent.kind==='create-from-schedule'||request.intent.kind==='create'&&Object.hasOwn(request.intent,'values'));
      if(Buffer.byteLength(json,'utf8')>(large?131072:16384))return reply(400,'invalid-request');
      intent=JSON.parse(json);
      if(!record(intent)||!safeKey(intent.requestId)||!contract.validate(intent))return reply(400,'invalid-request');
    }catch{return reply(400,'invalid-request');}
    let first,scope;
    try{first=await inspect({authorizationHeader,roomId});scope=scopeFrom(first,roomId);}catch{return reply(503,'unavailable');}
    if(!scope)return denial(first);
    if(operations[operation].shared&&!scope.canWriteShared||operations[operation].admin&&scope.role!=='admin')return reply(403,'forbidden');
    try{
      const result=await contract.write({authorizationHeader,roomId,intent});
      // An explicit planner denial means no accepted write. Disclose only its status.
      const failures={'invalid-request':400,unauthenticated:401,forbidden:403,conflict:409,unavailable:503};
      if(exact(result,['status'])&&Object.hasOwn(failures,result.status))return reply(failures[result.status],result.status);
      const ack=projectBoardWriteAckV1(operation,intent,result,scope);
      if(!ack)return uncertain();
      const current=scopeFrom(await inspect({authorizationHeader,roomId}),roomId);
      if(!current||scopeKeys.some(key=>current[key]!==scope[key]))return uncertain();
      return {code:200,body:ack};
    }catch{return uncertain();}
  };
}
