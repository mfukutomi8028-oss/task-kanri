// Explicit finite copy batches reuse the ordinary create planner. No direct DB
// access. One room transaction includes all children and the parent receipt.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {planStagedScheduleWrite,reviewStagedScheduleIntent,projectStagedScheduleEditor,stagedScheduleCreateKey} from './staged-schedule-write.mjs';
import {validScheduleBatchIntentV1,shiftScheduleDateV1} from './schedule-batch-wire-v1.mjs';
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const rev=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const map=(v,k)=>!own(v,k)?{}:record(v[k])?v[k]:null;
const fields=['title','startAt','endAt','location','memo'];
const known=new Set(['id',...fields,'assignee','category','relatedTaskId','recurrenceSeriesId','recurrenceDate','revision','createdAt','createdBy','updatedAt','updatedBy','lastChange']);
const childOp=(scope,requestId,date)=>'scheduleCopy_'+hash([scope.roomId,scope.uid,requestId,date]);
const seriesId=(scope,intent)=>intent.dates.length===1?'':'copy-formal-'+hash([scope.roomId,scope.uid,intent.requestId]);
function authority(room,uid,roomId){
  const members=room?.access?.members,identities=room?.internal?.identities,actor=record(identities)&&own(identities,uid)?identities[uid]:null;
  if(!safeKey(uid)||!safeKey(roomId)||!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!isActiveApprovedIdentity(actor)||typeof actor.displayName!=='string'||!actor.displayName||actor.displayName.length>64||actor.displayName.trim()!==actor.displayName||/[\u0000-\u001f\u007f]/.test(actor.displayName))return null;
  return {uid,roomId,role:members[uid],displayName:actor.displayName,canWriteShared:true};
}
function collections(room,scope){
  const shared=map(room,'shared'),ops=map(room,'operations');if(!shared||!ops)return null;
  const rows=map(shared,'schedules'),allWrites=map(ops,'scheduleWrites'),tombstones=map(ops,'scheduleTombstones'),writes=allWrites&&map(allWrites,scope.uid);
  return rows&&writes&&tombstones?{rows,writes,tombstones}:null;
}
function sourceValues(room,rows,intent){
  if(intent.kind==='create-many')return {values:intent.values,source:null};
  const row=own(rows,intent.scheduleId)?rows[intent.scheduleId]:null;
  if(!record(row)||row.revision!==intent.expectedRevision||!Reflect.ownKeys(row).every(k=>known.has(k))||!projectStagedScheduleEditor(row,intent.scheduleId,room.shared.tasks))return null;
  const values={...Object.fromEntries(fields.map(k=>[k,row[k]])),assignment:{assignee:row.assignee,category:row.category}};
  if(row.relatedTaskId){const task=room.shared.tasks?.[row.relatedTaskId];if(!record(task)||!rev(task.revision))return null;values.relation={taskId:row.relatedTaskId,expectedTaskRevision:task.revision};}
  return {values,source:row};
}
function prepare(room,intent,scope,now){
  const state=collections(room,scope);if(!state||own(state.writes,intent.requestId)||Object.keys(state.rows).length+intent.dates.length>500)return null;
  const source=sourceValues(room,state.rows,intent);if(!source)return null;
  const {values}=source,conflictDates=[],children=[],steps=[],group=seriesId(scope,intent);
  let candidate=room;
  for(const date of intent.dates){
    const shifted=shiftScheduleDateV1(values,date),requestId=childOp(scope,intent.requestId,date);if(!shifted||requestId===intent.requestId||own(state.writes,requestId))return null;
    const id=stagedScheduleCreateKey(scope.uid,requestId),rows=candidate.shared?.schedules??{};
    if(own(rows,id)||own(state.tombstones,id))return null;
    const draft={kind:'create',requestId,...values,...shifted};
    const review=reviewStagedScheduleIntent(rows,candidate.internal.meta,draft,scope,candidate.shared.tasks);
    if(!['clear','overlap'].includes(review.status))return null;
    if(review.status==='overlap')conflictDates.push(date);
    const command=review.status==='overlap'?{...draft,overlapApproval:review.confirmation}:draft;
    const planned=planStagedScheduleWrite(candidate,command,{uid:scope.uid,roomId:scope.roomId,now});if(planned.action!=='commit'||planned.scheduleId!==id)return null;
    candidate=planned.room;
    const row={...candidate.shared.schedules[id],recurrenceSeriesId:group,recurrenceDate:group?date:''};
    candidate={...candidate,shared:{...candidate.shared,schedules:{...candidate.shared.schedules,[id]:row}}};
    const receipt=candidate.operations.scheduleWrites[scope.uid][requestId];
    children.push({receiptDigest:hash(receipt),rowDigest:hash(row)});steps.push(command);
  }
  const confirmation=hash(['schedule-batch-review-v1',scope,intent,source.source,steps]);
  return {candidate,children,review:{status:'ready',count:intent.dates.length,conflictDates,confirmation}};
}
export function reviewStagedScheduleBatchV1(room,intent,scope){
  try{
    if(!validScheduleBatchIntentV1(intent,{confirmed:false})||scanStagedRoom(room).status!=='ok')return {status:'unreviewed'};
    const actor=authority(room,scope?.uid,scope?.roomId);if(!actor||Object.keys(actor).some(k=>actor[k]!==scope[k]))return {status:'forbidden'};
    return prepare(room,intent,actor,1)?.review??{status:'conflict'};
  }catch{return {status:'unreviewed'};}
}
function replay(state,intent,scope,receipt,ids){
  if(!exact(receipt,['kind','authorUid','committedAt','digest','children'])||receipt.kind!=='schedule-batch'||receipt.authorUid!==scope.uid||!stamp(receipt.committedAt)||receipt.digest!==hash(['schedule-batch-v1',scope.roomId,scope.uid,intent])||!Array.isArray(receipt.children)||receipt.children.length!==ids.length||Reflect.ownKeys(receipt.children).length!==ids.length+1)return false;
  return ids.every((id,i)=>{
    const proof=receipt.children[i],op=childOp(scope,intent.requestId,intent.dates[i]),entry=state.writes[op],row=state.rows[id];
    if(!exact(proof,['receiptDigest','rowDigest'])||!digest(proof.rowDigest)||!exact(entry,['kind','scheduleId','revision','digest','authorUid','committedAt'])||entry.kind!=='create'||entry.scheduleId!==id||entry.revision!==1||entry.authorUid!==scope.uid||entry.committedAt!==receipt.committedAt||hash(entry)!==proof.receiptDigest)return false;
    if(own(state.tombstones,id))return !own(state.rows,id)&&rev(state.tombstones[id])&&state.tombstones[id]>1;
    return record(row)&&row.id===id&&rev(row.revision)&&row.revision>=1&&(row.revision!==1||hash(row)===proof.rowDigest)&&row.recurrenceSeriesId===seriesId(scope,intent)&&row.recurrenceDate===(intent.dates.length>1?intent.dates[i]:'');
  });
}
export function planStagedScheduleBatchV1(room,intent,trusted){
  try{
    if(!validScheduleBatchIntentV1(intent,{confirmed:true})||!stamp(trusted?.now))return deny('invalid-intent');
    if(scanStagedRoom(room).status!=='ok'||!record(room))return deny('room-unavailable');
    const scope=authority(room,trusted.uid,trusted.roomId);if(!scope)return deny('not-authorized');
    const state=collections(room,scope);if(!state)return deny('room-unavailable');
    const ids=intent.dates.map(date=>stagedScheduleCreateKey(scope.uid,childOp(scope,intent.requestId,date))),ack={requestId:intent.requestId,count:ids.length,scheduleIds:ids};
    if(own(state.writes,intent.requestId))return replay(state,intent,scope,state.writes[intent.requestId],ids)?{action:'replayed',...ack}:deny('request-id-reused');
    const {confirmation,...plain}=intent,prepared=prepare(room,plain,scope,trusted.now);
    if(!prepared||prepared.review.confirmation!==confirmation)return deny('stale-or-unreviewed-batch');
    const next=prepared.candidate,ops=next.operations,writes=ops.scheduleWrites,receipt={kind:'schedule-batch',authorUid:scope.uid,committedAt:trusted.now,digest:hash(['schedule-batch-v1',scope.roomId,scope.uid,intent]),children:prepared.children};
    const candidate={...next,operations:{...ops,scheduleWrites:{...writes,[scope.uid]:{...writes[scope.uid],[intent.requestId]:receipt}}}};
    if(scanStagedRoom(candidate).status!=='ok'||!replay(collections(candidate,scope),intent,scope,receipt,ids))return deny('room-unavailable');
    return {action:'commit',...ack,room:candidate};
  }catch{return deny('invalid-room-or-intent');}
}
