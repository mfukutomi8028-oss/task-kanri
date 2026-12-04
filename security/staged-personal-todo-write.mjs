// Isolated trusted transaction planner. No HTTP route or direct client writer.
// The caller must verify a formal account token before deriving trusted.uid.
import { createHash } from 'node:crypto';
import { TODO_MAX_LENGTH, TODO_MEMO_MAX_LENGTH, isCanonicalTodoId } from '../todo-sync-v136.js';

import { record, own, safeKey, deny, resolvePersonalWriteScope } from './staged-personal-write-scope.mjs';

const todoKey = value => typeof value === 'string' && isCanonicalTodoId(value)
  && Buffer.byteLength(value, 'utf8') <= 768 && !/[\u0000-\u001f\u007f]/.test(value)
  && !['constructor', 'prototype', '__proto__'].includes(value);
const revision = value => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
const label = value => typeof value === 'string' && value.length > 0 && value.length <= 64
  && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value);
const fields = {
  create: ['kind','requestId','text','memo','completed'],
  update: ['kind','requestId','todoId','expectedRevision','text','memo','completed'],
  delete: ['kind','requestId','todoId','expectedRevision'],
  reorder: ['kind','requestId','todoId','expectedRevision','direction','baseline']
};

export function validPersonalTodoIntent(intent) {
  if (!record(intent) || typeof intent.kind !== 'string' || !own(fields,intent.kind)
    || !safeKey(intent.requestId)) return false;
  let allowed = intent.kind==='reorder'&&own(intent,'targetId')?
    ['kind','requestId','todoId','expectedRevision','targetId','after','baseline']:fields[intent.kind];
  if(intent.kind==='reorder'&&(own(intent,'segment')||own(intent,'day'))){
    if(intent.segment!=='completed-today'||typeof intent.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(intent.day))return false;
    allowed=[...allowed,'segment','day'];
  }
  if (Reflect.ownKeys(intent).length !== allowed.length || !allowed.every(key=>own(intent,key))) return false;
  if (intent.kind !== 'create' && (!todoKey(intent.todoId) || !revision(intent.expectedRevision))) return false;
  if (intent.kind==='reorder') return validReorder(intent);
  return intent.kind === 'delete' || (typeof intent.text === 'string' && intent.text.trim().length > 0
    && intent.text.trim().length <= TODO_MAX_LENGTH && typeof intent.memo === 'string'
    && intent.memo.trim().length <= TODO_MEMO_MAX_LENGTH && typeof intent.completed === 'boolean');
}

// Use the visible segment as the optimistic concurrency baseline. The
// server derives the actual neighbor and orders; the browser never writes ranks.
function validReorder(intent) {
  const {baseline,direction,todoId,expectedRevision,targetId,after}=intent;
  const drop=own(intent,'targetId');
  if (drop?(!todoKey(targetId)||targetId===todoId||typeof after!=='boolean'):!['up','down'].includes(direction)) return false;
  if (!Array.isArray(baseline)||baseline.length<2||baseline.length>500) return false;
  const ids=new Set(); let source=-1;
  for (const [index,entry] of baseline.entries()) {
    if (!Array.isArray(entry)||entry.length!==2||!todoKey(entry[0])||!revision(entry[1])||ids.has(entry[0])) return false;
    ids.add(entry[0]);
    if (entry[0]===todoId) { if (entry[1]!==expectedRevision) return false; source=index; }
  }
  return source>=0&&(drop?ids.has(targetId):source+(direction==='up'?-1:1)>=0&&source+(direction==='up'?-1:1)<baseline.length);
}
const compareTodoOrder=(a,b)=>a.order-b.order||(a.createdAt??0)-(b.createdAt??0)||a.id.localeCompare(b.id)||(a.id<b.id?-1:a.id>b.id?1:0);
// Read and write paths share the same active segment ordering. A null result
// means ordering cannot safely be established; it is not an authorization result.
// The board is operated in Japan. The trusted request time, never the client
// clock or server OS local timezone, determines the completed-today segment.
export function personalTodoJapanDay(timestamp) {
  if(!Number.isSafeInteger(timestamp)||timestamp<=0)return null;
  const date=new Date(timestamp+9*3600000);
  if(!Number.isFinite(date.getTime()))return null;
  const day=date.toISOString().slice(0,10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day)?day:null;
}
export function orderedActivePersonalTodos(todos,uid) {
  return orderedPersonalTodoSegment(todos,uid,'active');
}
export function orderedPersonalTodoSegment(todos,uid,segment,now) {
  if (!record(todos)||!safeKey(uid)||!['active','completed-today'].includes(segment)) return null;
  const completed=segment==='completed-today',day=completed?personalTodoJapanDay(now):null;
  if(completed&&!day)return null;
  const rows=[],entries=Object.entries(todos);
  if (entries.length>500) return null;
  for (const [id,item] of entries) {
    if (!todoKey(id)||!record(item)||item.id!==id||item.ownerUid!==uid||typeof item.completed!=='boolean') return null;
    if (item.completed!==completed) continue;
    if(completed){
      const timestamp=item.completedAt;
      // Older records without a known completion timestamp remain archived;
      // do not invent a completion date or include them in a movable segment.
      if(timestamp===undefined||timestamp===0)continue;
      const itemDay=personalTodoJapanDay(timestamp);
      if(!itemDay||timestamp>now)return null;
      if(itemDay!==day)continue;
    }
    if (!revision(item.revision)||!Number.isFinite(item.order)||Math.abs(item.order)>Number.MAX_SAFE_INTEGER||
        (own(item,'createdAt')&&(!Number.isSafeInteger(item.createdAt)||item.createdAt<0))) return null;
    rows.push(item);
  }
  return rows.sort(compareTodoOrder);
}
function reorderPersonalTodos(todos,deleted,uid,intent,now) {
  if (Object.keys(todos).length>500) return deny('unreviewed-collection-size');
  const segment=intent.segment??'active';
  if(segment==='completed-today'&&intent.day!==personalTodoJapanDay(now))return deny('stale-day');
  const rows=orderedPersonalTodoSegment(todos,uid,segment,now);
  if (!rows||Object.keys(todos).some(id=>own(deleted,id))) return deny('unmigrated-record');
  if (rows.length!==intent.baseline.length||rows.some((row,i)=>row.id!==intent.baseline[i][0]||row.revision!==intent.baseline[i][1])) return deny('stale-or-foreign-todo');
  const index=rows.findIndex(row=>row.id===intent.todoId),source=rows[index],drop=own(intent,'targetId');
  if (!source) return deny('stale-or-foreign-todo');
  let desired,ranks;
  if (drop) {
    desired=rows.filter(row=>row.id!==source.id);
    const targetIndex=desired.findIndex(row=>row.id===intent.targetId);
    if(targetIndex<0)return deny('stale-or-foreign-todo');
    const position=targetIndex+(intent.after?1:0);
    desired.splice(position,0,source);
    if(desired.every((row,i)=>row.id===rows[i].id))return deny('no-change');
    const before=desired[position-1],following=desired[position+1];
    const low=before?.order,high=following?.order;
    const rank=before&&following?low+(high-low)/2:before?low+1024:high-1024;
    // Prefer a single-record write as in the existing drag/drop behavior.
    // If a representable gap is exhausted, reindex only this segment.
    if(Number.isFinite(rank)&&Math.abs(rank)<=Number.MAX_SAFE_INTEGER&&(!before||rank>low)&&(!following||rank<high))ranks=new Map([[source.id,rank]]);
  }else{
    const neighbor=index+(intent.direction==='up'?-1:1),target=rows[neighbor];
    if(!target)return deny('stale-or-foreign-todo');
    desired=[...rows];[desired[index],desired[neighbor]]=[target,source];
    ranks=new Map([[source.id,target.order],[target.id,source.order]]);
  }
  // Confirm the rank changes yield the exact intended order even with ties.
  if(!ranks||rows.map(row=>({...row,order:ranks.get(row.id)??row.order})).sort(compareTodoOrder).some((row,i)=>row.id!==desired[i].id))
    ranks=new Map(desired.map((row,i)=>[row.id,i*1024]));
  const next={...todos};
  for (const [id,order] of ranks) {
    const row=todos[id];
    if (id!==source.id&&row.order===order) continue;
    if (!revision(row.revision+1)) return deny('revision-exhausted');
    next[id]={...row,order,revision:row.revision+1,updatedAt:Math.max(now,Number.isSafeInteger(row.updatedAt)?row.updatedAt:0)};
  }
  return {action:'reordered',todos:next};
}

export function planPersonalTodoWrite(room,intent,trusted) {
  try {
    if (!record(room)) return deny('room-unavailable');
    if (!validPersonalTodoIntent(intent) || !record(trusted) || !safeKey(trusted.uid)
      || !Number.isSafeInteger(trusted.now) || trusted.now <= 0) return deny('invalid-intent');
    const {uid,now}=trusted, {kind,requestId}=intent;
    // The record path and ownerUid are authority; a legacy owner label is not.
    const scope=resolvePersonalWriteScope(room,uid,'todos','personalTodoWrites','personalTodoTombstones');
    if (scope.action==='deny') return scope;
    const {personal,operations,person,allWrites,allDeleted,records:todos,writes,deleted,identities}=scope;
    // The existing ToDo promotion contract limits its record key to 80 characters.
    const id=kind==='create' ? 'formalTodo_'+createHash('sha256').update(requestId).digest('hex') : intent.todoId;
    const nextRevision=kind==='create' ? 1 : intent.expectedRevision+1;
    const editsText=kind==='create'||kind==='update';
    const text=editsText?intent.text.trim():null, memo=editsText?intent.memo.trim():null;
    // Keep old adjacent-move receipts byte-for-byte compatible. Bind the
    // new drop placement to its own digest domain, never reuse an old ACK.
    const payload=kind==='reorder'?(own(intent,'targetId')?
      ['personal-todo-drop-v1',kind,id,nextRevision,intent.targetId,intent.after,intent.baseline]:
      ['personal-todo-reorder-v1',kind,id,nextRevision,intent.direction,intent.baseline]):
      ['personal-todo-v1',kind,id,nextRevision,text,memo,kind==='delete'?null:intent.completed];
    // Completed-day requests include the exact day in a separate digest
    // domain, while historical active-segment receipts remain compatible.
    const digestPayload=kind==='reorder'&&own(intent,'segment')?['personal-todo-completed-day-v1',intent.day,payload]:payload;
    const digest=createHash('sha256').update(JSON.stringify(digestPayload)).digest('hex');
    if (own(writes,requestId)) {
      const previous=writes[requestId];
      // Historical ACK only: replay must never recreate a later-deleted record.
      if (!record(previous) || previous.digest!==digest || previous.kind!==kind
        || previous.todoId!==id || previous.revision!==nextRevision) return deny('request-id-reused');
      return {action:'replayed',todoId:id,revision:nextRevision};
    }
    if (own(deleted,id)) return deny('deleted-id');
    let nextTodos={...todos};const nextDeleted={...deleted};
    if (kind==='reorder') {
      const reordered=reorderPersonalTodos(todos,deleted,uid,intent,now);
      if (reordered.action==='deny') return reordered;
      nextTodos=reordered.todos;
    } else if (kind==='create') {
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
