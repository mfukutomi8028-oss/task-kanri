// Isolated trusted transaction planner. No HTTP route or direct client writer.
// The caller must verify a formal account token before deriving trusted.uid.
import { createHash } from 'node:crypto';
import { TODO_MAX_LENGTH, TODO_MEMO_MAX_LENGTH, isCanonicalTodoId } from '../todo-sync-v136.js';

const record = value => value !== null && typeof value === 'object'
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const own = (value, key) => Object.hasOwn(value, key);
const safeKey = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)
  && !['constructor', 'prototype', '__proto__'].includes(value);
const todoKey = value => typeof value === 'string' && isCanonicalTodoId(value)
  && Buffer.byteLength(value, 'utf8') <= 768 && !/[\u0000-\u001f\u007f]/.test(value)
  && !['constructor', 'prototype', '__proto__'].includes(value);
const revision = value => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
const label = value => typeof value === 'string' && value.length > 0 && value.length <= 64
  && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value);
const roles = new Set(['viewer', 'editor', 'admin']);
const deny = reason => ({action:'deny',reason});
const map = (parent, key) => !own(parent,key) ? {} : record(parent[key]) ? parent[key] : null;
const fields = {
  create: ['kind','requestId','text','memo','completed'],
  update: ['kind','requestId','todoId','expectedRevision','text','memo','completed'],
  delete: ['kind','requestId','todoId','expectedRevision']
};

export function validPersonalTodoIntent(intent) {
  if (!record(intent) || typeof intent.kind !== 'string' || !own(fields,intent.kind)
    || !safeKey(intent.requestId)) return false;
  const allowed = fields[intent.kind];
  if (Reflect.ownKeys(intent).length !== allowed.length || !allowed.every(key=>own(intent,key))) return false;
  if (intent.kind !== 'create' && (!todoKey(intent.todoId) || !revision(intent.expectedRevision))) return false;
  return intent.kind === 'delete' || (typeof intent.text === 'string' && intent.text.trim().length > 0
    && intent.text.trim().length <= TODO_MAX_LENGTH && typeof intent.memo === 'string'
    && intent.memo.trim().length <= TODO_MEMO_MAX_LENGTH && typeof intent.completed === 'boolean');
}

export function planPersonalTodoWrite(room,intent,trusted) {
  try {
    if (!record(room)) return deny('room-unavailable');
    if (!validPersonalTodoIntent(intent) || !record(trusted) || !safeKey(trusted.uid)
      || !Number.isSafeInteger(trusted.now) || trusted.now <= 0) return deny('invalid-intent');
    const {uid,now}=trusted, {kind,requestId}=intent;
    const members=room.access?.members, identities=room.internal?.identities;
    if (!record(members) || !own(members,uid) || !roles.has(members[uid])
      || !record(identities) || !own(identities,uid) || !record(identities[uid])
      || identities[uid].approved !== true) return deny('not-authorized');
    // The record path and ownerUid are authority; a legacy owner label is not.
    const personal=map(room,'personal'), operations=map(room,'operations');
    if (!personal || !operations) return deny('room-unavailable');
    const person=map(personal,uid), allWrites=map(operations,'personalTodoWrites'), allDeleted=map(operations,'personalTodoTombstones');
    if (!person || !allWrites || !allDeleted) return deny('room-unavailable');
    const todos=map(person,'todos'), writes=map(allWrites,uid), deleted=map(allDeleted,uid);
    if (!todos || !writes || !deleted) return deny('room-unavailable');
    // The existing ToDo promotion contract limits its record key to 80 characters.
    const id=kind==='create' ? 'formalTodo_'+createHash('sha256').update(requestId).digest('hex') : intent.todoId;
    const nextRevision=kind==='create' ? 1 : intent.expectedRevision+1;
    const text=kind==='delete' ? null : intent.text.trim(), memo=kind==='delete' ? null : intent.memo.trim();
    const digest=createHash('sha256').update(JSON.stringify(['personal-todo-v1',kind,id,nextRevision,text,memo,kind==='delete'?null:intent.completed])).digest('hex');
    if (own(writes,requestId)) {
      const previous=writes[requestId];
      // Historical ACK only: replay must never recreate a later-deleted record.
      if (!record(previous) || previous.digest!==digest || previous.kind!==kind
        || previous.todoId!==id || previous.revision!==nextRevision) return deny('request-id-reused');
      return {action:'replayed',todoId:id,revision:nextRevision};
    }
    if (own(deleted,id)) return deny('deleted-id');
    const nextTodos={...todos}, nextDeleted={...deleted};
    if (kind==='create') {
      if (own(todos,id) || !label(identities[uid].displayName)) return deny('record-conflict');
      let order=0;
      const existing=Object.values(todos);
      if (existing.length) {
        let min=Infinity;
        for (const item of existing) {
          if (!record(item) || item.ownerUid!==uid || !Number.isFinite(item.order)) return deny('unmigrated-record');
          min=Math.min(min,item.order);
        }
        order=min-1024;
        if (!Number.isFinite(order) || Math.abs(order)>Number.MAX_SAFE_INTEGER || order>=min) return deny('order-exhausted');
      }
      nextTodos[id]={id,ownerUid:uid,owner:identities[uid].displayName,text,memo,
        completed:intent.completed,completedAt:intent.completed?now:0,order,createdAt:now,updatedAt:now,revision:1};
    } else {
      const before=own(todos,id)?todos[id]:null;
      if (!record(before) || before.id!==id || before.ownerUid!==uid || before.revision!==intent.expectedRevision)
        return deny('stale-or-foreign-todo');
      if (kind==='delete') {
        delete nextTodos[id]; nextDeleted[id]=nextRevision;
      } else {
        if (typeof before.completed!=='boolean') return deny('unmigrated-record');
        const completedAt=before.completed===intent.completed ? (before.completedAt??0) : intent.completed?now:0;
        if (!Number.isSafeInteger(completedAt) || completedAt<0) return deny('unmigrated-record');
        nextTodos[id]={...before,text,memo,completed:intent.completed,completedAt,
          updatedAt:Math.max(now,Number.isSafeInteger(before.updatedAt)?before.updatedAt:0),revision:nextRevision};
      }
    }
    const nextRoom={...room,personal:{...personal,[uid]:{...person,todos:nextTodos}},operations:{...operations,
      personalTodoWrites:{...allWrites,[uid]:{...writes,[requestId]:{kind,todoId:id,revision:nextRevision,digest,committedAt:now}}},
      ...(kind==='delete'?{personalTodoTombstones:{...allDeleted,[uid]:nextDeleted}}:{})}};
    return {action:'commit',todoId:id,revision:nextRevision,room:nextRoom};
  } catch { return deny('invalid-room-or-intent'); }
}
