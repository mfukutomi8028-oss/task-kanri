// Isolated trusted room planner. No public route, SDK writer or legacy migration.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { newSticky, updateSticky, canDeleteSticky, isStickyNote, isStickyId, isStickyRoomId,
  planStickyPlacement, planMobileMove, STICKY_PAGE_COUNT } from '../personal-sticky-core-v659.js';
import { record, own, safeKey, deny, resolvePersonalWriteScope } from './staged-personal-write-scope.mjs';

const groups=['content','appearance','layout','mobile'];
const fields={content:['text','format'],appearance:['color'],layout:['x','y','width','height','zIndex','page'],mobile:['order']};
const commands={create:['kind','requestId','page'],update:['kind','requestId','noteId','field','expectedRevision','values'],
  move:['kind','requestId','noteId','direction','expectedRevision','expectedLayoutRevision'],delete:['kind','requestId','noteId','expectedRevisions']};
const codec=globalThis.WorkBoardNoteTextFormatV671;
const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(k=>own(value,k));
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const noteKey=v=>isStickyId(v)&&!['constructor','prototype','__proto__'].includes(v);
const ownsNote=(value,id,uid,roomId)=>isStickyNote(value)&&value.id===id&&value.ownerUid===uid&&value.roomId===roomId;
const sha=value=>createHash('sha256').update(value).digest('hex');
const ordered=(value,keys)=>Object.fromEntries(keys.filter(k=>own(value,k)).map(k=>[k,value[k]]));

function normalizeValues(field,values) {
  if (!record(values) || !own(fields,field)) return null;
  const allowed=fields[field], keys=Reflect.ownKeys(values);
  if (!keys.length || keys.some(k=>!allowed.includes(k))) return null;
  const next=ordered(values,allowed);
  if (field==='content') {
    if (typeof next.text!=='string') return null;
    if (own(next,'format') && next.format!==null) {
      const format=next.format;
      if (!exact(format,['text','runs']) || format.text!==next.text || !Array.isArray(format.runs) || format.runs.length>512) return null;
      const runs=codec.read(next.text,format);
      if (!isDeepStrictEqual(runs,format.runs)) return null;
      next.format=runs.length?{text:next.text,runs}:null;
    }
  } else if (field==='appearance') {
    if (typeof next.color!=='string') return null;
  } else if (keys.some(k=>!Number.isSafeInteger(next[k]))) return null;
  return next;
}

function normalizeIntent(intent) {
  if (!record(intent) || !own(commands,intent.kind) || !exact(intent,commands[intent.kind]) || !safeKey(intent.requestId)) return null;
  if (intent.kind==='create') return Number.isInteger(intent.page)&&intent.page>=1&&intent.page<=STICKY_PAGE_COUNT?ordered(intent,commands.create):null;
  if (!noteKey(intent.noteId)) return null;
  const next=ordered(intent,commands[intent.kind]);
  if (intent.kind==='delete') {
    if (!exact(intent.expectedRevisions,groups)||!groups.every(k=>Number.isSafeInteger(intent.expectedRevisions[k])&&intent.expectedRevisions[k]>=0)) return null;
    next.expectedRevisions=ordered(intent.expectedRevisions,groups);
  } else {
    if (!revision(intent.expectedRevision)) return null;
    if (intent.kind==='move') {
      if (!['up','down'].includes(intent.direction)||!revision(intent.expectedLayoutRevision)) return null;
    } else {
      next.values=normalizeValues(intent.field,intent.values);
      if (!next.values) return null;
    }
  }
  return next;
}

export function validPersonalStickyIntent(intent) {
  try { return normalizeIntent(intent)!==null; } catch { return false; }
}

export function planPersonalStickyWrite(room,intent,trusted) {
  try {
    if (!record(room)) return deny('room-unavailable');
    const command=normalizeIntent(intent);
    if (!command || !record(trusted) || !safeKey(trusted.uid) || !safeKey(trusted.roomId) || !isStickyRoomId(trusted.roomId)
      || !Number.isSafeInteger(trusted.now) || trusted.now<=0) return deny('invalid-intent');
    const {uid,roomId,now}=trusted,{kind,requestId}=command;
    const scope=resolvePersonalWriteScope(room,uid,'stickyNotes','personalStickyWrites','personalStickyTombstones');
    if (scope.action==='deny') return scope;
    const {personal,operations,person,allWrites,allDeleted,records:notes,writes,deleted}=scope;
    const id=kind==='create'?'formalNote_'+sha(requestId):command.noteId;
    const digest=sha(JSON.stringify(['personal-sticky-v1',roomId,command]));
    if (own(writes,requestId)) {
      const previous=writes[requestId];
      if (!record(previous)||previous.digest!==digest||previous.kind!==kind||previous.noteId!==id) return deny('request-id-reused');
      return {action:'replayed',noteId:id};
    }
    if (own(deleted,id)) return deny('deleted-id');
    const nextNotes={...notes};
    if (kind==='create') {
      const entries=Object.entries(notes);
      if (entries.length>=200) return deny('limit-reached');
      if (own(notes,id)) return deny('record-conflict');
      if (!entries.every(([key,note])=>ownsNote(note,key,uid,roomId))) return deny('unmigrated-record');
      const placement=planStickyPlacement(entries.map(([,note])=>note),command.page);
      const created=newSticky({id,ownerUid:uid,roomId,now,page:command.page,...placement});
      if (!created.ok) return deny('invalid-intent');
      nextNotes[id]=created.note;
    } else {
      const before=own(notes,id)?notes[id]:null;
      if (!ownsNote(before,id,uid,roomId)) return deny('stale-or-foreign-note');
      if (kind==='delete') {
        if (!canDeleteSticky(before,{ownerUid:uid,roomId,expectedRevisions:command.expectedRevisions})) return deny('revision-conflict');
        delete nextNotes[id];
      } else {
        let field=command.field,values=command.values;
        if (kind==='move') {
          if (before.layout.revision!==command.expectedLayoutRevision||before.mobile.revision!==command.expectedRevision) return deny('revision-conflict');
          const entries=Object.entries(notes);
          if (!entries.every(([key,note])=>ownsNote(note,key,uid,roomId))) return deny('unmigrated-record');
          const move=planMobileMove(entries.map(([,note])=>note),id,command.direction);
          if (!move) return deny('reorder-unavailable');
          field='mobile';values={order:move.order};
        }
        const updated=updateSticky(before,{field,values,expectedRevision:command.expectedRevision,ownerUid:uid,roomId,now:Math.max(now,before.updatedAt)});
        if (!updated.ok) return deny(updated.error);
        nextNotes[id]=updated.note;
      }
    }
    const nextRoom={...room,personal:{...personal,[uid]:{...person,stickyNotes:nextNotes}},operations:{...operations,
      personalStickyWrites:{...allWrites,[uid]:{...writes,[requestId]:{kind,noteId:id,digest,committedAt:now}}},
      ...(kind==='delete'?{personalStickyTombstones:{...allDeleted,[uid]:{...deleted,[id]:true}}}:{})}};
    return {action:'commit',noteId:id,room:nextRoom};
  } catch { return deny('invalid-room-or-intent'); }
}
