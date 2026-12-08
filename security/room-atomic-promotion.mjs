// Ver.570: future-only, trusted-service transaction planner (never a browser writer).
// A verified Auth UID and server-generated task ID MUST be supplied by a trusted
// backend. Execute this pure function inside ONE room-scoped RTDB transaction.
import { createHash } from 'node:crypto';
import {taskCreationFieldsV1,normalizedTaskCreationValuesV1,validTodoPromotionIntentV1,validTodoPromotionSourceV1} from './task-creation-fields-v1.mjs';
import {planRoomDetailedTaskCreationV1,stagedTaskCreateKey} from './staged-task-lifecycle.mjs';
import {planPersonalTodoWrite} from './staged-personal-todo-write.mjs';
import {record,own,resolvePersonalWriteScope} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';

const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const validId = value => typeof value === 'string' && idPattern.test(value)
  && !['constructor', 'prototype', '__proto__'].includes(value);
const deny = reason => ({ action: 'deny', reason });

export function planRoomTodoPromotionV570(room, intent, trusted) {
  if (!isMap(room)) return deny('room-unavailable');
  if (!isMap(intent) || !isMap(trusted)) return deny('invalid-intent');
  const allowed = ['todoId', 'expectedRevision', 'requestId', 'title', 'description'];
  if (Object.keys(intent).some(key => !allowed.includes(key))) return deny('invalid-intent');
  if (!validId(trusted.uid) || !validId(trusted.generatedTaskId)
    || !Number.isSafeInteger(trusted.now) || trusted.now <= 0) return deny('unverified-server-context');
  const { uid, generatedTaskId, now } = trusted;
  if (!validId(intent.todoId) || !validId(intent.requestId)
    || !Number.isSafeInteger(intent.expectedRevision) || intent.expectedRevision < 1
    || typeof intent.title !== 'string' || typeof (intent.description ?? '') !== 'string') {
    return deny('invalid-intent');
  }
  const title = intent.title.trim();
  const description = (intent.description ?? '').trim();
  if (!title || title.length > 120 || description.length > 2000) return deny('invalid-intent');
  const role = room.access?.members?.[uid];
  if (role !== 'editor' && role !== 'admin') return deny('not-authorized');
  const digest = createHash('sha256').update(JSON.stringify([
    intent.todoId, intent.expectedRevision, title, description
  ])).digest('hex');
  const past = room.operations?.promotions?.[uid]?.[intent.requestId];
  if (past !== undefined) {
    if (!isMap(past) || past.digest !== digest || !validId(past.taskId)) {
      return deny('request-id-reused');
    }
    const replayTask = room.shared?.tasks?.[past.taskId];
    const replayTodo = room.personal?.[uid]?.todos?.[intent.todoId];
    if (!isMap(replayTask) || !isMap(replayTodo) || replayTodo.completed !== true
      || !Number.isSafeInteger(replayTodo.revision)
      || replayTodo.revision < intent.expectedRevision + 1) return deny('replay-state-inconsistent');
    return { action: 'replayed', taskId: past.taskId, room };
  }
  const todo = room.personal?.[uid]?.todos?.[intent.todoId];
  if (!isMap(todo) || todo.ownerUid !== uid || todo.completed === true
    || todo.revision !== intent.expectedRevision) return deny('stale-or-foreign-todo');
  if (room.shared?.tasks?.[generatedTaskId] !== undefined) return deny('task-id-collision');
  // Intentionally only the three fields allowed by the candidate task schema.
  // Production task fields/history will require a separate schema review.
  const task = { title, description, revision: 1 };
  const done = {
    ...todo, completed: true, completedAt: now, updatedAt: now,
    updatedByUid: uid, revision: todo.revision + 1
  };
  const shared = isMap(room.shared) ? room.shared : {};
  const personal = isMap(room.personal) ? room.personal : {};
  const person = isMap(personal[uid]) ? personal[uid] : {};
  const operations = isMap(room.operations) ? room.operations : {};
  const promotions = isMap(operations.promotions) ? operations.promotions : {};
  const userOperations = isMap(promotions[uid]) ? promotions[uid] : {};
  const nextRoom = {
    ...room,
    shared: { ...shared, tasks: { ...(shared.tasks ?? {}), [generatedTaskId]: task } },
    personal: { ...personal, [uid]: { ...person, todos: { ...(person.todos ?? {}), [intent.todoId]: done } } },
    operations: { ...operations, promotions: { ...promotions, [uid]: {
      ...userOperations, [intent.requestId]: {
        taskId: generatedTaskId, todoId: intent.todoId, digest, committedAt: now
      }
    } } }
  };
  return { action: 'commit', taskId: generatedTaskId, room: nextRoom };
}

// Detailed authenticated promotion shares the two existing planners and
// their original receipts. The older V570 minimal-schema entry remains closed
// to the production board route. This composition performs no I/O itself.
const promotionHash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const promotionExact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>own(value,key));
const promotionMap=(parent,key)=>!own(parent,key)?{}:record(parent[key])?parent[key]:null;
const promotionDigest=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const promotionKind='detailed-todo-promotion-v1';
export function planRoomDetailedTodoPromotionV1(room,intent,trusted){
  try{
    if(!record(room))return deny('room-unavailable');
    if(!validTodoPromotionIntentV1(intent)||!record(trusted)||!validId(trusted.uid)||!validId(trusted.roomId)||!Number.isSafeInteger(trusted.now)||trusted.now<=0)return deny('invalid-intent');
    const {uid,roomId,now}=trusted,{todoId,expectedTodoRevision,requestId,values}=intent;
    const scope=resolvePersonalWriteScope(room,uid,'todos','personalTodoWrites','personalTodoTombstones');
    if(scope.action==='deny')return scope;
    if(!['editor','admin'].includes(room.access.members[uid]))return deny('not-authorized');
    if(scanStagedRoom(room).status!=='ok')return deny('unreviewed-room');
    const promotions=promotionMap(scope.operations,'promotions'),markers=promotions&&promotionMap(promotions,uid);
    if(!markers)return deny('room-unavailable');
    const taskKey=stagedTaskCreateKey(uid,requestId),todoRevision=expectedTodoRevision+1;
    const childId='todoPromotion_'+promotionHash([roomId,uid,requestId]);
    const normalized=normalizedTaskCreationValuesV1(values);
    const digest=promotionHash([promotionKind,roomId,uid,requestId,todoId,expectedTodoRevision,...taskCreationFieldsV1.map(key=>normalized[key])]);
    const ack={taskKey,revision:1,todoId,todoRevision};
    const create={kind:'create',requestId,values};
    const source=own(scope.records,todoId)?scope.records[todoId]:null;
    const task=planRoomDetailedTaskCreationV1(room,create,trusted);
    if(own(markers,requestId)){
      const marker=markers[requestId],taskReceipt=scope.operations.taskLifecycleWrites?.[uid]?.[requestId],child=scope.writes[childId];
      if(!promotionExact(marker,['kind','digest','committedAt','taskReceiptDigest','todoReceiptDigest'])||marker.kind!==promotionKind||marker.digest!==digest||
        !Number.isSafeInteger(marker.committedAt)||marker.committedAt<=0||!promotionDigest(marker.taskReceiptDigest)||!promotionDigest(marker.todoReceiptDigest)||
        task.action!=='replayed'||task.taskKey!==taskKey||task.revision!==1||taskReceipt?.kind!=='create'||taskReceipt.digest!==marker.taskReceiptDigest||taskReceipt.committedAt!==marker.committedAt||
        !promotionExact(child,['kind','todoId','revision','digest','committedAt'])||child.kind!=='update'||child.todoId!==todoId||child.revision!==todoRevision||child.committedAt!==marker.committedAt||child.digest!==marker.todoReceiptDigest)return deny('request-id-reused');
      // A later edit or deletion is a legitimate historical ACK, not a
      // reason to recreate a deleted task or complete the ToDo again.
      if(own(scope.deleted,todoId)){
        if(source||!Number.isSafeInteger(scope.deleted[todoId])||scope.deleted[todoId]<=todoRevision)return deny('replay-state-inconsistent');
      }else{
        if(!record(source)||source.id!==todoId||source.ownerUid!==uid||typeof source.completed!=='boolean'||!Number.isSafeInteger(source.revision)||source.revision<todoRevision)return deny('replay-state-inconsistent');
        if(source.revision===todoRevision&&(source.completed!==true||source.completedAt!==marker.committedAt||typeof source.text!=='string'||typeof source.memo!=='string'||promotionHash(['personal-todo-v1','update',todoId,todoRevision,source.text,source.memo,true])!==child.digest))return deny('replay-state-inconsistent');
      }
      return {action:'replayed',...ack};
    }
    if(!validTodoPromotionSourceV1(source)||source.id!==todoId||source.ownerUid!==uid||source.revision!==expectedTodoRevision||own(scope.deleted,todoId))return deny('stale-or-foreign-todo');
    // An independent create/ToDo write replay cannot be used as proof of an
    // atomic promotion. Both children must be new in this transaction.
    if(task.action!=='commit')return task.action==='deny'?task:deny('request-id-reused');
    const completed=planPersonalTodoWrite(task.room,{kind:'update',requestId:childId,todoId,expectedRevision:expectedTodoRevision,text:source.text,memo:source.memo??'',completed:true},trusted);
    if(completed.action!=='commit')return completed.action==='deny'?completed:deny('request-id-reused');
    const taskReceipt=completed.room.operations.taskLifecycleWrites?.[uid]?.[requestId],child=completed.room.operations.personalTodoWrites?.[uid]?.[childId];
    if(!promotionDigest(taskReceipt?.digest)||!promotionDigest(child?.digest)||taskReceipt.committedAt!==now||child.committedAt!==now)return deny('room-unavailable');
    // No raw task/ToDo ID in the parent marker: historical evidence must not
    // look like an extra live dependency or expose private content.
    const marker={kind:promotionKind,digest,committedAt:now,taskReceiptDigest:taskReceipt.digest,todoReceiptDigest:child.digest};
    const candidate={...completed.room,operations:{...completed.room.operations,promotions:{...promotions,[uid]:{...markers,[requestId]:marker}}}};
    return scanStagedRoom(candidate).status==='ok'?{action:'commit',...ack,room:candidate}:deny('unreviewed-room');
  }catch{return deny('invalid-room-or-intent');}
}
