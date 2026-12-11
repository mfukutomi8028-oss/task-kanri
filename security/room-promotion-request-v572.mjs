import {validTaskMergeIntentV1} from './task-merge-wire-v1.mjs';
import {planRoomTaskMergeV1} from './staged-task-merge-v1.mjs';
import {planRoomTaskFollowupV1} from './staged-task-followup-v1.mjs';
import {validTaskFollowupIntentV1} from './task-followup-wire-v1.mjs';
import {planRoomTaskLinkV1} from './staged-task-link-v1.mjs';
import {validTaskLinkIntentV1} from './task-link-wire-v1.mjs';
import {validTaskArchiveIntentV1} from './task-archive-wire-v1.mjs';
import {planRoomTaskArchiveV1} from './staged-task-archive-v1.mjs';
import {validRecurringScopeIntentV1} from './task-recurring-scope-wire-v1.mjs';
import {planRoomRecurringUnifiedDeletionV1,planRoomRecurringRuleUpdateV1} from './staged-recurring-task-scope-v1.mjs';
import {validRecurringTaskCreationV1} from './task-recurrence-create-v1.mjs';
import {validRecurringTaskStatusIntentV1} from './task-recurring-status-wire-v1.mjs';
import {planRoomRecurringTaskCreationUnifiedV1,planRoomRecurringTaskStatusUnifiedV1} from './staged-task-lifecycle.mjs';
import {validTaskBulkIntentV1} from './task-bulk-wire-v1.mjs';
import {planRoomTaskBulkStatusV1} from './staged-task-lifecycle.mjs';
import {validTaskDuplicateIntentV1} from './task-duplicate-wire-v1.mjs';
import {planRoomTaskDuplicateV1} from './staged-task-lifecycle.mjs';
// Ver.572: future-only trusted-service request boundary. NOT an HTTP route or browser writer.
// A real backend must supply Firebase Admin Auth.verifyIdToken and a privileged,
// hydrated room transaction adapter. Do not expose the injected service to clients.
import { planRoomTodoPromotionV570,planRoomDetailedTodoPromotionV1 } from './room-atomic-promotion.mjs';
import { planRoomTaskEditV578, validTaskEditCommandV578, planRoomTaskDetailEditV1, planRoomTaskCollectionEditV1 } from './staged-task-edit-contract-v577.mjs';
import {validTaskDetailEditCommandV1,validTaskCollectionEditCommandV1} from './task-detail-fields-v1.mjs';
import {validTaskActivityCommandV1} from './task-activity-v1.mjs';
import {planRoomTaskActivityV1} from './staged-task-activity-write-v1.mjs';
import {validDetailedTaskCreationV1,validTodoPromotionIntentV1} from './task-creation-fields-v1.mjs';
import { planPersonalTodoWrite, validPersonalTodoIntent } from './staged-personal-todo-write.mjs';
import {planPersonalReminderWriteV1} from './staged-personal-reminder-v1.mjs';
import {validPersonalReminderIntentV1} from './personal-reminder-wire-v1.mjs';
import {planPersonalInboxWriteV1} from './staged-inbox-write-v1.mjs';
import {validInboxStateIntentV1} from './inbox-state-v1.mjs';
import { planPersonalStatusSettingsWrite, validPersonalStatusSettingsIntent } from './staged-status-settings-write.mjs';
import { planPersonalStickyWrite, validPersonalStickyIntent } from './staged-personal-sticky-write.mjs';
import { isActiveApprovedIdentity } from './staged-personal-write-scope.mjs';
import { planStagedTaskLifecycle, planRoomDetailedTaskCreationV1, validStagedTaskLifecycleIntent, planStagedTaskDeletionV2, validStagedTaskDeletionV2Intent, verifyStagedTaskDeletionV2Evidence } from './staged-task-lifecycle.mjs';
import { planStagedKnowledgeLifecycle } from './staged-knowledge-lifecycle.mjs';
import { validStagedKnowledgeIntent } from './staged-knowledge-contract.mjs';
import { planStagedScheduleWrite, validStagedScheduleIntent } from './staged-schedule-write.mjs';
import {planStagedScheduleBatchV1} from './staged-schedule-batch-v1.mjs';
import {validScheduleBatchIntentV1} from './schedule-batch-wire-v1.mjs';
import {validBusinessMemoIntentV1} from './business-memo-wire-v1.mjs';
import {planStagedBusinessMemoWriteV1} from './staged-business-memo-write-v1.mjs';
import {validBoardConfigIntentV1} from './board-config-wire-v1.mjs';
import {planStagedBoardConfigWriteV1} from './staged-board-config-write-v1.mjs';
import {validTaskTemplateIntentV1} from './task-template-wire-v1.mjs';
import {planStagedTaskTemplateWriteV1} from './staged-task-template-write-v1.mjs';
import { admitStagedRoomWrite } from './staged-room-capacity.mjs';
import { createStagedSharedStatusCommitEvidence, parseStagedSharedStatusRetirement, reviewStagedSharedStatusRetirement } from './staged-shared-status-review.mjs';
import { planStagedSharedStatusRetirement, validStagedSharedStatusWriteIntent } from './staged-shared-status-write.mjs';

const keyPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const projectPattern = /^[a-z0-9][a-z0-9-]{3,99}$/;
const requestFields = new Set(['authorizationHeader', 'roomId', 'intent']);
const commandFields = new Set(['todoId', 'expectedRevision', 'requestId', 'title', 'description']);
const isRecord = value => value !== null && typeof value === 'object'
  && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const validKey = value => typeof value === 'string' && keyPattern.test(value)
  && !['constructor', 'prototype', '__proto__'].includes(value);
const hasOnly = (object, allowed) => Reflect.ownKeys(object).every(key => allowed.has(key));
const indeterminate = () => ({ status: 'indeterminate', retrySameRequestId: true });

function validCommand(value) {
  return isRecord(value) && hasOnly(value, commandFields)
    && validKey(value.todoId) && validKey(value.requestId)
    && Number.isSafeInteger(value.expectedRevision) && value.expectedRevision >= 1
    && typeof value.title === 'string' && value.title.trim().length > 0
    && value.title.trim().length <= 120
    && (value.description === undefined || (typeof value.description === 'string'
      && value.description.trim().length <= 2000));
}
function bearerToken(header) {
  if (typeof header !== 'string') return null;
  const match = /^Bearer ([A-Za-z0-9._~-]{16,8192})$/.exec(header);
  return match && header === 'Bearer ' + match[1] ? match[1] : null;
}


// Shared Auth and SDK transaction-result gates. Service remains a trusted
// server injection; browser callers cannot supply identity/role or credentials.
async function verifiedIdentityV578(header,service){
  const idToken=bearerToken(header);
  if(!idToken)return null;
  try{
    const decoded=await service.verifyIdToken(idToken,true);
    if(!isRecord(decoded)||!validKey(decoded.uid)
      ||decoded.aud!==service.expectedProjectId
      ||decoded.iss!=='https://securetoken.google.com/'+service.expectedProjectId)return null;
    // Keep only the identity facts needed by trusted callers; do not pass
    // raw claims, email addresses or credentials across the session boundary.
    return Object.freeze({uid:decoded.uid,
      passwordEmailVerified:decoded.email_verified===true
        &&isRecord(decoded.firebase)&&decoded.firebase.sign_in_provider==='password'});
  }catch{return null;}
}
async function verifiedUidV578(header,service){
  return (await verifiedIdentityV578(header,service))?.uid??null;
}
export { verifiedIdentityV578, verifiedUidV578, validKey };
// Formal write requests use the same verified identity facts as the session gate.
async function verifiedFormalUid(header,service){
  const identity=await verifiedIdentityV578(header,service);
  return identity?.passwordEmailVerified===true?identity.uid:null;
}
// Check server-owned approval in every transaction attempt and on its final
// snapshot. Membership, ownership, revision and replay remain the existing
// planners' responsibility. Never accept approval or role from the request.
function planApprovedWrite(planner,room,intent,trusted){
  if(!isRecord(room))return {action:'deny',reason:'room-unavailable'};
  const identities=room.internal?.identities;
  if(!isRecord(identities)||!Object.hasOwn(identities,trusted.uid)
    ||!isActiveApprovedIdentity(identities[trusted.uid]))
    return {action:'deny',reason:'not-authorized'};
  return planner(room,intent,trusted);
}
// The opt-in is a trusted service property, never a parsed request field.
// Keep V1/default behavior unchanged. The allowlist is selected by each
// validated handler, not by a generic client-supplied terminal flag.
const mixedDemoProject='demo-task-kanri-v568';
const headroomEnabled=service=>service.expectedProjectId===mixedDemoProject&&service.capacityHeadroomPreview===true;
const deletionIntent=intent=>intent.kind==='delete';
const unlinkIntent=intent=>intent.kind==='unlink';
function checkedRoomPlan(plan,room,intent,trusted,enabled,terminal){
  const proposed=plan(room,intent,trusted);
  if(enabled&&proposed.action==='commit'&&!admitStagedRoomWrite(room,proposed.room,terminal))
    return {action:'deny',reason:'room-capacity-headroom'};
  // Replays and prior denials retain the original planner's proof and result.
  return proposed;
}
function transactionSnapshotV578(result){
  try{
    if(result===null||typeof result!=='object'||Array.isArray(result)
      || typeof result.committed !== 'boolean'
      ||!result.snapshot||typeof result.snapshot.val!=='function')return null;
    return {committed:result.committed,state:result.snapshot.val()};
  }catch{return null;}
}

// request is a *server-parsed* header/body. service is injected ONLY by a trusted
// backend; the caller cannot select the expected project, UID, role, clock or task ID.
// Do not catch/log the raw token or database exceptions in a user-visible response.
export async function handleRoomTodoPromotionV572(request, service) {
  if (!isRecord(service) || !projectPattern.test(service.expectedProjectId)
    || typeof service.verifyIdToken !== 'function'
    || typeof service.transactRoom !== 'function'
    || typeof service.makeTaskId !== 'function'
    || typeof service.now !== 'function') {
    throw new TypeError('Trusted service adapter is not configured');
  }
  if (!isRecord(request) || !hasOnly(request, requestFields)
    || !validKey(request.roomId) || !validCommand(request.intent)) {
    return { status: 'invalid-request' };
  }
  const uid = await verifiedFormalUid(request.authorizationHeader, service);
  if (!uid) return { status: 'unauthenticated' };

  // Generate once outside the retryable transaction callback. Never use the
  // browser's claimed UID/role/task ID or current date as server authority.
  let trusted;
  try {
    trusted = {
      uid,
      generatedTaskId: service.makeTaskId(),
      now: service.now()
    };
  } catch {
    return { status: 'unavailable' };
  }
  if (!validKey(trusted.generatedTaskId)
    || !Number.isSafeInteger(trusted.now) || trusted.now <= 0) {
    return { status: 'unavailable' };
  }

  const plan=(room,intent,trusted)=>planApprovedWrite(planRoomTodoPromotionV570,room,intent,trusted);
  const enabled=headroomEnabled(service);
  let result;
  try {
    result = await service.transactRoom(request.roomId, currentRoom => {
      const planned = checkedRoomPlan(plan,currentRoom,request.intent,trusted,enabled,false);
      return planned.action === 'commit' ? planned.room : undefined;
    });
  } catch {
    // A timeout may happen AFTER the server committed. Do not claim failure.
    return indeterminate();
  }
  // Firebase returns TransactionResult class instances; do not require a plain prototype.
  // Invalid shapes and throwing getters are still treated as indeterminate.
  const transaction = transactionSnapshotV578(result);
  if (!transaction) return indeterminate();
  const { committed, state } = transaction;
  // A transaction can retry/abort, so inspect its final snapshot, not a mutable
  // "last callback result" which might describe an earlier retry.
  let finalState;
  try {
    finalState = checkedRoomPlan(plan,state,request.intent,trusted,enabled,false);
  } catch {
    return indeterminate();
  }
  if (committed) {
    return finalState.action === 'replayed' && finalState.taskId === trusted.generatedTaskId
      ? { status: 'created', taskId: finalState.taskId }
      : indeterminate();
  }
  if (finalState.action === 'replayed') {
    return { status: 'already-applied', taskId: finalState.taskId };
  }
  if (finalState.reason === 'not-authorized') return { status: 'forbidden' };
  if (finalState.reason === 'invalid-intent') return { status: 'invalid-request' };
  if (finalState.reason === 'room-unavailable' || finalState.action === 'commit') return indeterminate();
  return { status: 'conflict' };
}


// Ver.578: NEW task-edit operation, SAME trusted Auth and RTDB transaction
// adapter as Ver.572 ToDo promotion. No HTTP route or browser writer exists.
export async function handleRoomTaskEditV578(request,service){
  if(!isRecord(service)||!projectPattern.test(service.expectedProjectId)
    ||typeof service.verifyIdToken!=='function'
    ||typeof service.transactRoom!=='function'
    ||typeof service.now!=='function')
    throw new TypeError('Trusted service adapter is not configured');
  try{
    if(!isRecord(request)||!hasOnly(request,requestFields)
      ||!validKey(request.roomId)||!validTaskEditCommandV578(request.intent))
      return {status:'invalid-request'};
  }catch{return {status:'invalid-request'};}
  const uid=await verifiedFormalUid(request.authorizationHeader,service);
  if(!uid)return {status:'unauthenticated'};
  let now;
  try{now=service.now();}catch{return {status:'unavailable'};}
  if(!Number.isSafeInteger(now)||now<=0)return {status:'unavailable'};
  const trusted={uid,now};
  const plan=(room,intent,trusted)=>planApprovedWrite(planRoomTaskEditV578,room,intent,trusted);
  const enabled=headroomEnabled(service);
  let result;
  try{
    result=await service.transactRoom(request.roomId,current=>{
      const planned=checkedRoomPlan(plan,current,request.intent,trusted,enabled,false);
      return planned.action==='commit'?planned.room:undefined;
    });
  }catch{return indeterminate();} // Lost ACK can occur after commit.
  const parsed=transactionSnapshotV578(result);
  if(!parsed)return indeterminate();
  let finalState;
  try{finalState=checkedRoomPlan(plan,parsed.state,request.intent,trusted,enabled,false);}
  catch{return indeterminate();}
  if(parsed.committed){
    return finalState.action==='replayed'
      &&finalState.revision===request.intent.expectedRevision+1
      ? {status:'updated',taskKey:finalState.taskKey,revision:finalState.revision}
      : indeterminate();
  }
  if(finalState.action==='replayed')
    return {status:'already-applied',taskKey:finalState.taskKey,
      revision:finalState.revision};
  if(finalState.reason==='not-authorized')return {status:'forbidden'};
  if(finalState.reason==='invalid-intent')return {status:'invalid-request'};
  if(finalState.reason==='room-unavailable'||finalState.action==='commit')
    return indeterminate();
  return {status:'conflict'};
}

// Staged shared lifecycle and private writes reuse one trusted transaction boundary.
// Each planner enforces current role/approval and applicable UID ownership,
// including on replay. The response is a historical ACK, never record content.
async function handleStagedRoomWrite(request,service,{validIntent,plan,ack,roomLimit=80,terminalIntent=()=>false,exactCommitEvidence=false}){
  if(!isRecord(service)||!projectPattern.test(service.expectedProjectId)
    ||typeof service.verifyIdToken!=='function'||typeof service.transactRoom!=='function'
    ||typeof service.now!=='function')throw new TypeError('Trusted service adapter is not configured');
  let roomId,intent,authorizationHeader;
  try{
    if(!isRecord(request)||!hasOnly(request,requestFields)||!validKey(request.roomId)
      ||request.roomId.length>roomLimit||!validIntent(request.intent))return {status:'invalid-request'};
    ({roomId,authorizationHeader}=request);
    // This is the parsed request boundary, not a streaming HTTP body limit.
    // Snapshot the command before any async work and bound its JSON size.
    const encoded=JSON.stringify(request.intent);
    if(typeof encoded!=='string'||Buffer.byteLength(encoded,'utf8')>131072)return {status:'invalid-request'};
    intent=JSON.parse(encoded);
    if(!validIntent(intent))return {status:'invalid-request'};
  }catch{return {status:'invalid-request'};}
  const uid=await verifiedFormalUid(authorizationHeader,service);
  if(!uid)return {status:'unauthenticated'};
  let now;
  try{now=service.now();}catch{return {status:'unavailable'};}
  if(!Number.isSafeInteger(now)||now<=0)return {status:'unavailable'};
  const trusted={uid,roomId,now};
  const enabled=headroomEnabled(service),terminal=terminalIntent(intent);
  // Opt-in only for the reviewed multi-record status operation. Capture the
  // last SDK proposal, clearing proof whenever the callback is retried/denied.
  const evidence=exactCommitEvidence?createStagedSharedStatusCommitEvidence():null;
  let result;
  try{
    result=await service.transactRoom(roomId,current=>{
      const proposed=checkedRoomPlan(plan,current,intent,trusted,enabled,terminal);
      if(evidence&&!evidence.capture(proposed))return undefined;
      return proposed.action==='commit'?proposed.room:undefined;
    });
  }catch{return indeterminate();}
  const transaction=transactionSnapshotV578(result);
  if(!transaction)return indeterminate();
  if(transaction.committed&&evidence&&!evidence.matches(transaction.state))return indeterminate();
  let finalState;
  try{finalState=checkedRoomPlan(plan,transaction.state,intent,trusted,enabled,terminal);}catch{return indeterminate();}
  // Never infer a successful save from the callback or committed flag alone.
  // Check the final durable operation marker and current authorization.
  if(finalState.action==='replayed')return ack(transaction.committed?'applied':'already-applied',finalState,intent);
  if(transaction.committed)return indeterminate();
  if(finalState.reason==='not-authorized')return {status:'forbidden'};
  if(['invalid-intent','invalid-update','invalid-create'].includes(finalState.reason))return {status:'invalid-request'};
  if(finalState.action==='commit'||['room-unavailable','invalid-room-or-intent'].includes(finalState.reason))return indeterminate();
  return {status:'conflict'};
}
// Production-only extended task edit; reuses the same task-edit ledger and
// exact committed-room evidence. The demo V578 handler retains its old shape.
export async function handleProductionRoomTaskDetailEditV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:intent=>validTaskDetailEditCommandV1(intent)||validTaskCollectionEditCommandV1(intent),
    plan:(room,intent,trusted)=>planApprovedWrite(Object.hasOwn(intent,'collections')?planRoomTaskCollectionEditV1:planRoomTaskDetailEditV1,room,intent,trusted),exactCommitEvidence:true,
    ack:(status,result)=>({status:status==='applied'?'updated':status,taskKey:result.taskKey,revision:result.revision})});
}
// Production-only narrow activity edit. Same historical ACK and ledger as
// task edits, without allowing the client to replace unrelated task fields.
export async function handleProductionRoomTaskActivityV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validTaskActivityCommandV1,plan:planRoomTaskActivityV1,exactCommitEvidence:true,
    ack:(status,result)=>({status:status==='applied'?'updated':status,taskKey:result.taskKey,revision:result.revision})});
}
// Private preference change; shared edit permissions are intentionally not
// a prerequisite. The planner rechecks membership and approval every attempt.
export function handlePersonalStatusSettingsWrite(request,service){
  return handleStagedRoomWrite(request,service,{validIntent:validPersonalStatusSettingsIntent,plan:planPersonalStatusSettingsWrite,
    ack:(status,finalState,intent)=>({status,requestId:intent.requestId})});
}
export async function handleProductionRoomTaskLinkV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validTaskLinkIntentV1,plan:planRoomTaskLinkV1,exactCommitEvidence:true,
    terminalIntent:intent=>intent.linked===false,
    ack:(status,result)=>({status,taskKey:result.taskKey,peerKey:result.peerKey,requestId:result.requestId,kind:result.kind,linked:result.linked})});
}
export async function handleProductionPersonalReminderWriteV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validPersonalReminderIntentV1,plan:planPersonalReminderWriteV1,exactCommitEvidence:true,
    terminalIntent:intent=>['reminder-clear','reminder-completed-clear'].includes(intent.kind),
    ack:(status,result)=>({status,taskKey:result.taskKey,requestId:result.requestId,cleared:result.cleared})});
}
export async function handleProductionPersonalInboxWriteV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validInboxStateIntentV1,plan:planPersonalInboxWriteV1,exactCommitEvidence:true,
    ack:(status,result)=>({status,inboxId:result.inboxId,revision:result.revision})});
}
export function handlePersonalTodoWrite(request,service){
  return handleStagedRoomWrite(request,service,{validIntent:validPersonalTodoIntent,plan:planPersonalTodoWrite,terminalIntent:deletionIntent,
    ack:(status,finalState)=>({status,todoId:finalState.todoId,revision:finalState.revision})});
}
export function handlePersonalStickyWrite(request,service){
  return handleStagedRoomWrite(request,service,{validIntent:validPersonalStickyIntent,plan:planPersonalStickyWrite,terminalIntent:deletionIntent,roomLimit:60,
    ack:(status,finalState)=>({status,noteId:finalState.noteId})});
}

export async function handleProductionRoomTaskFollowupV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validTaskFollowupIntentV1,plan:(room,intent,trusted)=>planRoomTaskFollowupV1(room,intent,trusted,planRoomDetailedTaskCreationV1),exactCommitEvidence:true,
    ack:(status,result)=>({status,taskKey:result.taskKey,revision:result.revision,sourceTaskKey:result.sourceTaskKey})});
}
export async function handleProductionRoomDetailedTaskCreationV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validDetailedTaskCreationV1,plan:planRoomDetailedTaskCreationV1,exactCommitEvidence:true,
    ack:(status,result)=>({status,taskKey:result.taskKey,revision:result.revision})});
}

export async function handleProductionRoomTaskMergeV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validTaskMergeIntentV1,plan:planRoomTaskMergeV1,exactCommitEvidence:true,
    ack:(status,result)=>({status,taskKey:result.taskKey,targetKey:result.targetKey,revision:result.revision,targetRevision:result.targetRevision,requestId:result.requestId})});
}
export async function handleProductionRoomTaskArchiveV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validTaskArchiveIntentV1,plan:planRoomTaskArchiveV1,exactCommitEvidence:true,
    ack:(status,result)=>({status,taskKey:result.taskKey,revision:result.revision,archived:result.archived})});
}
export async function handleProductionRoomDetailedTodoPromotionV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validTodoPromotionIntentV1,plan:planRoomDetailedTodoPromotionV1,exactCommitEvidence:true,
    ack:(status,result)=>({status,taskKey:result.taskKey,revision:result.revision,todoId:result.todoId,todoRevision:result.todoRevision})});
}
export async function handleProductionRoomTaskDuplicateV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validTaskDuplicateIntentV1,plan:planRoomTaskDuplicateV1,exactCommitEvidence:true,
    ack:(status,result)=>({status,taskKey:result.taskKey,revision:result.revision})});
}

export async function handleProductionRoomTaskBulkStatusV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validTaskBulkIntentV1,plan:planRoomTaskBulkStatusV1,exactCommitEvidence:true,
    ack:(status,result)=>({status,requestId:result.requestId,count:result.count})});
}

// The explicit host-only recurrence gate lives in the HTTP dispatcher. Keep
// all authority and proof checks in the existing transaction boundary.
export async function handleProductionRoomRecurringLifecycleV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  const kind=request?.intent?.kind,create=kind==='create',deletion=kind==='recurring-delete',rule=kind==='recurring-rule-update';
  return handleStagedRoomWrite(request,service,{
    validIntent:create?validRecurringTaskCreationV1:deletion||rule?intent=>intent.kind===kind&&validRecurringScopeIntentV1(intent,true):validRecurringTaskStatusIntentV1,
    plan:create?planRoomRecurringTaskCreationUnifiedV1:deletion?planRoomRecurringUnifiedDeletionV1:rule?planRoomRecurringRuleUpdateV1:planRoomRecurringTaskStatusUnifiedV1,
    exactCommitEvidence:true,
    // The ordinary historical ACK binds the exact selected record/revision.
    // Read the current scoped board again for successor and reservation data.
    ack:(status,result)=>({status,taskKey:result.taskKey,revision:result.revision})
  });
}

export function handleRoomTaskLifecycle(request,service){
  return handleStagedRoomWrite(request,service,{validIntent:validStagedTaskLifecycleIntent,plan:planStagedTaskLifecycle,terminalIntent:deletionIntent,
    ack:(status,finalState,intent)=>({status,taskKey:finalState.taskKey,revision:finalState.revision,
      ...(intent.kind==='create-from-schedule'?{scheduleId:finalState.scheduleId,scheduleRevision:finalState.scheduleRevision}:{})})});
}

export function handleRoomScheduleWrite(request,service){
  return handleStagedRoomWrite(request,service,{validIntent:validStagedScheduleIntent,plan:planStagedScheduleWrite,terminalIntent:deletionIntent,
    ack:(status,finalState)=>({status,scheduleId:finalState.scheduleId,revision:finalState.revision})});
}

// Batch creates use the same trusted transaction and final snapshot gate.
export async function handleProductionRoomScheduleBatchV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:intent=>validScheduleBatchIntentV1(intent,{confirmed:true}),plan:planStagedScheduleBatchV1,exactCommitEvidence:true,
    ack:(status,result)=>({status,requestId:result.requestId,count:result.count})});
}

// Shared memo commands reuse the verified transaction and durable ACK.
export async function handleProductionRoomBusinessMemoWriteV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validBusinessMemoIntentV1,plan:planStagedBusinessMemoWriteV1,terminalIntent:deletionIntent,exactCommitEvidence:true,
    ack:(status,result)=>({status,memoId:result.memoId,revision:result.revision})});
}

// Admin-only assignment labels; not authentication or membership management.
export async function handleProductionRoomBoardConfigWriteV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validBoardConfigIntentV1,plan:planStagedBoardConfigWriteV1,exactCommitEvidence:true,
    ack:(status,result)=>({status,requestId:result.requestId,revision:result.revision})});
}

// Shared templates use the same approved-account transaction and receipt gate.
export async function handleProductionRoomTaskTemplateWriteV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleStagedRoomWrite(request,service,{validIntent:validTaskTemplateIntentV1,plan:planStagedTaskTemplateWriteV1,exactCommitEvidence:true,
    ack:(status,result)=>({status,requestId:result.requestId,revision:result.revision})});
}

// Trusted planners shared by the separate demo and production entry points.
// The existing V1 lifecycle handler still does not accept a V2 command.
function planMixedDeleteInRoom(room,intent,trusted){
  if(!isRecord(room))return {action:'deny',reason:'room-unavailable'};
  const members=room.access?.members,identities=room.internal?.identities,{uid,roomId,now}=trusted;
  if(!isRecord(members)||!Object.hasOwn(members,uid)||!['editor','admin'].includes(members[uid])
    ||!isRecord(identities)||!Object.hasOwn(identities,uid)||!isActiveApprovedIdentity(identities[uid]))return {action:'deny',reason:'not-authorized'};
  // Derive scope again on each SDK retry and when verifying the final snapshot.
  return planStagedTaskDeletionV2(room,intent,{uid,roomId,role:members[uid],displayName:identities[uid].displayName,canWriteShared:true},now);
}
function planKnowledgeInRoom(room,intent,trusted){
  const result=planStagedKnowledgeLifecycle(room,intent,trusted);
  // The knowledge planner authenticates the current actor and checks its
  // own archive. For a deleted parent, also verify schedule and task evidence
  // with the historical parent identity (not a substitute for authorization).
  if(result.action==='replayed'&&Object.hasOwn(room.operations?.taskLifecycleTombstones??{},intent.taskKey)
    &&!verifyStagedTaskDeletionV2Evidence(room,intent.taskKey,trusted.roomId))return {action:'deny',reason:'request-id-reused'};
  return result;
}
function handleTaskDeletionV2Core(request,service){
  return handleStagedRoomWrite(request,service,{validIntent:validStagedTaskDeletionV2Intent,plan:planMixedDeleteInRoom,terminalIntent:deletionIntent,
    ack:(status,result)=>({status,taskKey:result.taskKey,revision:result.revision})});
}
function handleKnowledgeWriteCore(request,service){
  return handleStagedRoomWrite(request,service,{validIntent:validStagedKnowledgeIntent,plan:planKnowledgeInRoom,terminalIntent:unlinkIntent,
    ack:(status,result)=>({status,taskKey:result.taskKey,taskRevision:result.taskRevision,knowledgeId:result.knowledgeId,knowledgeRevision:result.knowledgeRevision})});
}
// Existing demo-only entry points remain fenced to the demo project.
export async function handleRoomTaskDeletionV2(request,service){
  if(service?.expectedProjectId!==mixedDemoProject)return {status:'unavailable'};
  return handleTaskDeletionV2Core(request,service);
}
export async function handleRoomKnowledgeWrite(request,service){
  if(service?.expectedProjectId!==mixedDemoProject)return {status:'unavailable'};
  return handleKnowledgeWriteCore(request,service);
}
// Production entry points reuse the exact durable replay checks, not the
// demo service or a browser-controlled project selection.
export async function handleProductionRoomTaskDeletionV2(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleTaskDeletionV2Core(request,service);
}
export async function handleProductionRoomKnowledgeWriteV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleKnowledgeWriteCore(request,service);
}


// Shared-status request cores are runtime-neutral trusted server handlers.
// The loopback demo and a future production HTTPS adapter expose separate
// entry points so a demo Admin service can never be pointed at live data.
async function handleSharedStatusReviewCore(request,service){
  if(!isRecord(service)||typeof service.verifyIdToken!=='function'||typeof service.readRoom!=='function')
    throw new TypeError('Trusted service adapter is not configured');
  let roomId,intent,authorizationHeader;
  try{
    if(!isRecord(request)||!hasOnly(request,requestFields)||!validKey(request.roomId)||!parseStagedSharedStatusRetirement(request.intent))return {status:'invalid-request'};
    ({roomId,authorizationHeader}=request);
    const encoded=JSON.stringify(request.intent);
    if(typeof encoded!=='string'||Buffer.byteLength(encoded,'utf8')>131072)return {status:'invalid-request'};
    intent=JSON.parse(encoded);
    if(!parseStagedSharedStatusRetirement(intent))return {status:'invalid-request'};
  }catch{return {status:'invalid-request'};}
  const uid=await verifiedFormalUid(authorizationHeader,service);
  if(!uid)return {status:'unauthenticated'};
  try{
    const room=await service.readRoom(roomId);
    return reviewStagedSharedStatusRetirement(room,intent,{uid,roomId});
  }catch{return {status:'unavailable'};}
}
function handleSharedStatusRetirementCore(request,service){
  return handleStagedRoomWrite(request,service,{validIntent:validStagedSharedStatusWriteIntent,
    plan:planStagedSharedStatusRetirement,exactCommitEvidence:true,
    ack:(status,result,intent)=>({status,requestId:intent.requestId,count:result.count})});
}
function productionTrustedRoomService(service,operation){
  return isRecord(service)&&typeof service.expectedProjectId==='string'&&
    projectPattern.test(service.expectedProjectId)&&!service.expectedProjectId.startsWith('demo-')&&
    typeof service.verifyIdToken==='function'&&
    (operation==='review'?typeof service.readRoom==='function':
      typeof service.transactRoom==='function'&&typeof service.now==='function');
}

// Existing loopback-only entry points. Preserve their explicit demo-project gate.
export async function handleRoomSharedStatusReview(request,service){
  if(service?.expectedProjectId!==mixedDemoProject)return {status:'unavailable'};
  return handleSharedStatusReviewCore(request,service);
}
export async function handleRoomSharedStatusRetirement(request,service){
  if(service?.expectedProjectId!==mixedDemoProject)return {status:'unavailable'};
  return handleSharedStatusRetirementCore(request,service);
}

// Production-only trusted entry points for a future HTTPS runtime. They do not
// start a server, initialize credentials, deploy or expose a browser route.
// The supplied adapter must independently reject emulator configuration.
export async function handleProductionRoomSharedStatusReviewV1(request,service){
  if(!productionTrustedRoomService(service,'review'))return {status:'unavailable'};
  return handleSharedStatusReviewCore(request,service);
}
export async function handleProductionRoomSharedStatusRetirementV1(request,service){
  if(!productionTrustedRoomService(service,'write'))return {status:'unavailable'};
  return handleSharedStatusRetirementCore(request,service);
}
