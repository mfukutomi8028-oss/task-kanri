// Trusted planner for isolated standalone schedule mutations. No direct DB
// writes. Linked schedules, recurrence, assignee/category changes and explicit
// overlap acceptance require their own reviewed contracts before release.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
const fields=['title','startAt','endAt','location','memo'];
const shapes={create:['kind','requestId',...fields],update:['kind','requestId','scheduleId','expectedRevision',...fields],delete:['kind','requestId','scheduleId','expectedRevision']};
const text=(v,max,required=false)=>typeof v==='string'&&v.length<=max&&(!required||v.trim().length>0);
const label=v=>text(v,64,true)&&v===v.trim()&&!/[\u0000-\u001f\u007f]/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const range=v=>instant(v.startAt)&&instant(v.endAt)&&v.startAt<v.endAt;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const stagedScheduleCreateKey=(uid,requestId)=>'formalSchedule_'+hash([uid,requestId]);
const map=(parent,k)=>!own(parent,k)?{}:record(parent[k])?parent[k]:null;
export function validStagedScheduleIntent(intent){
  if(!record(intent)||typeof intent.kind!=='string'||!own(shapes,intent.kind)||!safeKey(intent.requestId))return false;
  const keys=shapes[intent.kind];
  if(Reflect.ownKeys(intent).length!==keys.length||!keys.every(k=>own(intent,k)))return false;
  if(intent.kind!=='create'&&(!key(intent.scheduleId)||!revision(intent.expectedRevision)))return false;
  return intent.kind==='delete'||(text(intent.title,80,true)&&range(intent)&&text(intent.location,60)&&text(intent.memo,1000));
}
const standalone=(row,id)=>record(row)&&(!own(row,'id')||row.id===id)&&revision(row.revision)&&range(row)&&
  text(row.title,80,true)&&label(row.assignee)&&label(row.category)&&text(row.location,60)&&text(row.memo,1000)&&
  ['relatedTaskId','recurrenceSeriesId','recurrenceDate'].every(k=>row[k]==='');
// Read projection shares the exact standalone eligibility used by the writer.
// It is a presentation hint, not proof of deletion authority or availability.
export function projectStagedScheduleEditor(row,id){
  if(!standalone(row,id))return null;
  const {revision,assignee,category,location,memo}=row;
  return {revision,assignee,category,location,memo};
}
const createdFields=new Set(['id',...fields,'assignee','category','relatedTaskId','recurrenceSeriesId','recurrenceDate','revision','createdAt','createdBy','updatedAt','updatedBy','lastChange']);
function createdHere(writes,id){
  return /^formalSchedule_[0-9a-f]{64}$/.test(id)&&Object.entries(writes).some(([uid,entries])=>safeKey(uid)&&record(entries)&&Object.entries(entries).some(([requestId,r])=>safeKey(requestId)&&record(r)&&r.kind==='create'&&r.authorUid===uid&&r.scheduleId===id&&r.revision===1&&id===stagedScheduleCreateKey(uid,requestId)));
}
function receiptState(rows,tombstones,id,kind,rev){
  if(own(tombstones,id))return !own(rows,id)&&Number.isSafeInteger(tombstones[id])&&(kind==='delete'?tombstones[id]===rev:tombstones[id]>rev);
  return kind!=='delete'&&record(rows[id])&&(!own(rows[id],'id')||rows[id].id===id)&&Number.isSafeInteger(rows[id].revision)&&rows[id].revision>=rev;
}
function hasDependency(room,rows,id){
  const remaining={...rows};delete remaining[id];
  const operations={...room.operations};delete operations.scheduleWrites;delete operations.scheduleTombstones;
  const stack=[{...room,shared:{...room.shared,schedules:remaining},operations}];let visited=0;
  while(stack.length){
    const value=stack.pop();if(++visited>100000||value===id)return true;
    if(value!==null&&typeof value==='object')for(const [k,child] of Object.entries(value)){if(k===id)return true;stack.push(child);}
  }
  return false;
}
function overlapProblem(rows,id,candidate){
  for(const [otherId,row] of Object.entries(rows)){
    if(otherId===id)continue;
    // An unknown assignee or ambiguous interval is not proof of availability.
    if(!record(row)||!label(row.assignee))return 'unreviewed-overlap';
    if(row.assignee!==candidate.assignee)continue;
    if(!range(row))return 'unreviewed-overlap';
    if(candidate.startAt<row.endAt&&candidate.endAt>row.startAt)return 'overlap-unreviewed';
  }
  return null;
}
function activity(before,after){
  const labels=['\u65e5\u6642\u5909\u66f4','\u5834\u6240\u5909\u66f4','\u4ef6\u540d\u5909\u66f4','\u30e1\u30e2\u66f4\u65b0'];
  const details=before?[before.startAt!==after.startAt||before.endAt!==after.endAt,before.location!==after.location,before.title!==after.title,before.memo!==after.memo].flatMap((changed,i)=>changed?[labels[i]]:[]):['\u65b0\u898f\u4e88\u5b9a'];
  const label=details[0],summary=details.slice(0,2).join(' / ');
  return {label,summary,details,historyText:details.join('\u3001')};
}
export function planStagedScheduleWrite(room,intent,trusted){
  try{
    if(!record(room))return deny('room-unavailable');
    if(!validStagedScheduleIntent(intent)||!record(trusted)||!safeKey(trusted.uid)||!Number.isSafeInteger(trusted.now)||trusted.now<=0)return deny('invalid-intent');
    const {uid,now}=trusted,{kind,requestId}=intent,members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||!label(identities[uid].displayName))return deny('not-authorized');
    const author=identities[uid].displayName,shared=map(room,'shared'),operations=map(room,'operations');
    if(!shared||!operations)return deny('room-unavailable');
    const rows=map(shared,'schedules'),allWrites=map(operations,'scheduleWrites'),tombstones=map(operations,'scheduleTombstones');
    if(!rows||!allWrites||!tombstones)return deny('room-unavailable');
    const writes=map(allWrites,uid);if(!writes)return deny('room-unavailable');
    const id=kind==='create'?stagedScheduleCreateKey(uid,requestId):intent.scheduleId,rev=kind==='create'?1:intent.expectedRevision+1;
    const values=kind==='delete'?{}:Object.fromEntries(fields.map(k=>[k,intent[k].trim()]));
    const digest=hash(['schedule-write-v1',kind,id,rev,...fields.map(k=>values[k]??null)]);
    if(own(writes,requestId)){
      const previous=writes[requestId];
      if(!record(previous)||previous.digest!==digest||previous.kind!==kind||previous.scheduleId!==id||previous.revision!==rev||previous.authorUid!==uid||!receiptState(rows,tombstones,id,kind,rev))return deny('request-id-reused');
      return {action:'replayed',scheduleId:id,revision:rev};
    }
    if(own(tombstones,id))return deny('deleted-id');
    const nextRows={...rows},nextTombstones={...tombstones};
    if(kind==='create'){
      if(own(rows,id))return deny('record-conflict');
      const row={id,...values,assignee:author,category:'\u305d\u306e\u4ed6',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',revision:1,createdAt:now,createdBy:author,updatedAt:now,updatedBy:author};
      const problem=overlapProblem(rows,id,row);if(problem)return deny(problem);
      nextRows[id]={...row,lastChange:activity(null,row)};
    }else{
      const before=own(rows,id)?rows[id]:null;
      if(!record(before)||before.revision!==intent.expectedRevision)return deny('stale-or-missing-schedule');
      if(!standalone(before,id))return deny('unreviewed-schedule');
      if(kind==='delete'){
        if(!createdHere(allWrites,id)||Object.keys(before).some(k=>!createdFields.has(k)))return deny('unreviewed-schedule');
        if(hasDependency(room,rows,id))return deny('dependent-schedule');
        delete nextRows[id];nextTombstones[id]=rev;
      }else{
        if(fields.every(k=>before[k]===values[k]))return deny('no-change');
        const after={...before,...values,revision:rev,updatedAt:Math.max(now,Number.isSafeInteger(before.updatedAt)?before.updatedAt:0),updatedBy:author};
        if(before.startAt!==after.startAt||before.endAt!==after.endAt){const problem=overlapProblem(rows,id,after);if(problem)return deny(problem);}
        nextRows[id]={...after,lastChange:activity(before,after)};
      }
    }
    return {action:'commit',scheduleId:id,revision:rev,room:{...room,shared:{...shared,schedules:nextRows},operations:{...operations,scheduleWrites:{...allWrites,[uid]:{...writes,[requestId]:{kind,scheduleId:id,revision:rev,digest,authorUid:uid,committedAt:now}}},...(kind==='delete'?{scheduleTombstones:nextTombstones}:{})}}};
  }catch{return deny('invalid-room-or-intent');}
}
