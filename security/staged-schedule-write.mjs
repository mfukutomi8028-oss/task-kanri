// Trusted planner for isolated nonrecurring schedule mutations. No direct DB
// writes. Linked deletion, reverse task creation and recurrence remain excluded.
// Assignment, overlap approval and existing-task association are bounded extensions.
import {createHash} from 'node:crypto';
import {validTaskStartDateV1} from './task-start-date-v1.mjs';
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
// Match the existing Origin label rules without silently normalizing stored
// choices or merging ambiguous users. These labels grant no access rights.
const normalizedLabel=v=>v.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const userLabel=v=>v.normalize('NFKC').replace(/\s+/g,'').slice(0,12);
const categoryLabel=v=>v.normalize('NFKC').trim().slice(0,20);
function configuredLabels(values,canonical){
  if(!Array.isArray(values)||values.length===0||values.length>500||Object.keys(values).length!==values.length)return null;
  const seen=new Set(),result=[];
  for(const value of values){
    if(!label(value)||canonical(value)!==value||seen.has(normalizedLabel(value)))return null;
    seen.add(normalizedLabel(value));result.push(value);
  }
  return result;
}
export function projectStagedScheduleOptions(meta){
  if(!record(meta))return null;
  const assignees=configuredLabels(meta.users,userLabel),categories=configuredLabels(meta.categories,categoryLabel);
  if(!assignees||!categories)return null;
  if(own(meta,'roomName')){
    if(typeof meta.roomName!=='string'||meta.roomName.length>256||/[\u0000-\u001f\u007f]/.test(meta.roomName))return null;
    const group=userLabel(meta.roomName);
    if(group&&!assignees.some(name=>normalizedLabel(name)===normalizedLabel(group)))assignees.unshift(group);
  }
  return {assignees,categories};
}
const validAssignment=value=>record(value)&&Reflect.ownKeys(value).length===2&&own(value,'assignee')&&own(value,'category')&&label(value.assignee)&&label(value.category);
const validRelation=value=>record(value)&&Reflect.ownKeys(value).length===2&&own(value,'taskId')&&own(value,'expectedTaskRevision')&&
  (value.taskId===''?value.expectedTaskRevision===null:key(value.taskId)&&revision(value.expectedTaskRevision));
function selectedAssignment(meta,intent,before,author){
  if(!own(intent,'assignment'))return {assignee:before?.assignee??author,category:before?.category??'\u305d\u306e\u4ed6'};
  const options=projectStagedScheduleOptions(meta),{assignee,category}=intent.assignment;
  if(!options||(!options.assignees.includes(assignee)&&assignee!==before?.assignee)||(!options.categories.includes(category)&&category!==before?.category))return null;
  return {assignee,category};
}
export function validStagedScheduleIntent(intent){
  if(!record(intent)||typeof intent.kind!=='string'||!own(shapes,intent.kind)||!safeKey(intent.requestId))return false;
  const keys=[...shapes[intent.kind]];
  if(intent.kind!=='delete'){
    if(own(intent,'assignment')){if(!validAssignment(intent.assignment))return false;keys.push('assignment');}
    if(own(intent,'relation')){if(!validRelation(intent.relation))return false;keys.push('relation');}
    if(own(intent,'overlapApproval')){if(typeof intent.overlapApproval!=='string'||! /^[0-9a-f]{64}$/.test(intent.overlapApproval))return false;keys.push('overlapApproval');}
  }
  if(Reflect.ownKeys(intent).length!==keys.length||!keys.every(k=>own(intent,k)))return false;
  if(intent.kind!=='create'&&(!key(intent.scheduleId)||!revision(intent.expectedRevision)))return false;
  return intent.kind==='delete'||(text(intent.title,80,true)&&range(intent)&&text(intent.location,60)&&text(intent.memo,1000));
}
const nonrecurring=(row,id)=>record(row)&&(!own(row,'id')||row.id===id)&&revision(row.revision)&&range(row)&&
  text(row.title,80,true)&&label(row.assignee)&&label(row.category)&&text(row.location,60)&&text(row.memo,1000)&&
  // Older alternate recurrence representations require review, even when
  // the current copy-series markers are explicitly empty.
  (row.recurrenceSeriesId===''&&row.recurrenceDate===''||/^copy-formal-[a-f0-9]{64}$/.test(row.recurrenceSeriesId)&&/^formalSchedule_[a-f0-9]{64}$/.test(id)&&validTaskStartDateV1(row.recurrenceDate)&&row.recurrenceDate!==''&&knownSchedule(row))&&!own(row,'recurrence')&&!own(row,'recurrenceRule');
const standalone=(row,id)=>nonrecurring(row,id)&&row.relatedTaskId==='';
const createdFields=new Set(['id',...fields,'assignee','category','relatedTaskId','recurrenceSeriesId','recurrenceDate','revision','createdAt','createdBy','updatedAt','updatedBy','lastChange']);
const knownSchedule=row=>Reflect.ownKeys(row).every(k=>createdFields.has(k));
function relatedTask(tasks,id){
  if(!key(id)||!record(tasks)||Object.keys(tasks).length>500||!own(tasks,id))return null;
  const task=tasks[id];
  return record(task)&&(!own(task,'id')||task.id===id)&&text(task.title,512,true)&&revision(task.revision)?task:null;
}
// Editing a valid association does not confer deletion authority. Unknown or
// dangling linked records remain read-only, as do recurring occurrences.
const editable=(row,id,tasks)=>standalone(row,id)||(nonrecurring(row,id)&&knownSchedule(row)&&Boolean(relatedTask(tasks,row.relatedTaskId)));
export function projectStagedScheduleEditor(row,id,tasks){
  if(!editable(row,id,tasks))return null;
  const {revision,assignee,category,location,memo,relatedTaskId}=row;
  return {revision,assignee,category,location,memo,...(relatedTaskId?{relatedTaskId}:{})};
}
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
// Bind confirmation to the complete, deterministically ordered overlapping
// set and the exact normalized candidate. This is a freshness check, not
// an authentication token; the room transaction still checks authority.
export function reviewStagedScheduleOverlap(rows,candidate,relation){
  const unavailable={status:'unreviewed'};
  if(!record(rows)||!record(candidate)||!key(candidate.id)||!Number.isSafeInteger(candidate.revision)||candidate.revision<1||!range(candidate)||!label(candidate.assignee)||!label(candidate.category)||!text(candidate.title,80,true)||!text(candidate.location,60)||!text(candidate.memo,1000))return unavailable;
  const conflicts=[];
  for(const [id,row] of Object.entries(rows)){
    if(id===candidate.id)continue;
    if(!record(row)||!label(row.assignee))return unavailable;
    // Keep the existing exact label match, but do not silently ignore an
    // ambiguous spelling of the same configured assignee.
    if(row.assignee!==candidate.assignee){
      if(normalizedLabel(row.assignee)===normalizedLabel(candidate.assignee))return unavailable;
      continue;
    }
    if(!range(row))return unavailable;
    if(candidate.startAt<row.endAt&&candidate.endAt>row.startAt){
      if(conflicts.length>=500||!key(id)||(own(row,'id')&&row.id!==id)||!revision(row.revision)||!text(row.title,80,true))return unavailable;
      conflicts.push({id,revision:row.revision,title:row.title,startAt:row.startAt,endAt:row.endAt,assignee:row.assignee});
    }
  }
  if(!conflicts.length)return {status:'clear',conflicts};
  conflicts.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const confirmation=hash([relation===undefined?'schedule-overlap-v1':'schedule-overlap-v2',candidate.id,candidate.revision,candidate.assignee,candidate.category,...fields.map(k=>candidate[k]),conflicts.map(row=>[row.id,row.revision,row.title,row.startAt,row.endAt,row.assignee]),...(relation===undefined?[]:[relation.taskId,relation.expectedTaskRevision])]);
  return {status:'overlap',conflicts,confirmation};
}
function overlapProblem(rows,candidate,approval,relation){
  const review=reviewStagedScheduleOverlap(rows,candidate,relation);
  if(review.status==='unreviewed')return 'unreviewed-overlap';
  if(review.status==='overlap')return approval===review.confirmation?null:'overlap-unreviewed';
  return approval===undefined?null:'overlap-unreviewed';
}
const scheduleValues=intent=>Object.fromEntries(fields.map(k=>[k,intent[k].trim()]));
// Use the same candidate for the read-only review and the actual mutation.
// Receipts/tombstones remain exclusive to the trusted write transaction.
function prepareScheduleCandidate(rows,meta,intent,uid,author,values,tasks){
  const creating=intent.kind==='create',id=creating?stagedScheduleCreateKey(uid,intent.requestId):intent.scheduleId;
  const rev=creating?1:intent.expectedRevision+1;
  const before=creating?null:own(rows,id)?rows[id]:null;
  if(creating){if(own(rows,id))return deny('record-conflict');}
  else{
    if(!record(before)||before.revision!==intent.expectedRevision)return deny('stale-or-missing-schedule');
    if(!editable(before,id,tasks))return deny('unreviewed-schedule');
  }
  const assignment=selectedAssignment(meta,intent,before,author);if(!assignment)return deny('unreviewed-assignment');
  const relatedTaskId=own(intent,'relation')?intent.relation.taskId:before?.relatedTaskId??'';
  if(relatedTaskId){
    const task=relatedTask(tasks,relatedTaskId);
    if(!task||(before&&!knownSchedule(before))||(own(intent,'relation')&&task.revision!==intent.relation.expectedTaskRevision))return deny('unreviewed-relation');
  }
  if(before&&fields.every(k=>before[k]===values[k])&&before.assignee===assignment.assignee&&before.category===assignment.category&&before.relatedTaskId===relatedTaskId)return deny('no-change');
  const candidate={id,...values,...assignment,relatedTaskId,revision:rev};
  const checkOverlap=creating||before.startAt!==candidate.startAt||before.endAt!==candidate.endAt||before.assignee!==candidate.assignee||own(intent,'overlapApproval');
  return {before,assignment,candidate,checkOverlap};
}
export function validStagedScheduleReviewIntent(intent){
  return validStagedScheduleIntent(intent)&&intent.kind!=='delete'&&!own(intent,'overlapApproval');
}
// Called only by the verified read boundary. This result is not a reservation,
// a receipt, or proof that any future write will be accepted.
export function reviewStagedScheduleIntent(rows,meta,intent,scope,tasks){
  if(!validStagedScheduleReviewIntent(intent)||!record(scope)||!safeKey(scope.uid)||!label(scope.displayName)||!['editor','admin'].includes(scope.role)||scope.canWriteShared!==true)return {status:'unreviewed'};
  if(!record(rows)||Object.keys(rows).length>500)return {status:'unreviewed'};
  const draft=prepareScheduleCandidate(rows,meta,intent,scope.uid,scope.displayName,scheduleValues(intent),tasks);
  if(draft.action==='deny')return {status:'conflict'};
  return draft.checkOverlap?reviewStagedScheduleOverlap(rows,draft.candidate,intent.relation):{status:'clear',conflicts:[]};
}
// Read-only deletion review for an explicitly selected schedule. The caller
// must supply a trusted snapshot of the exact verified room, never client data.
// Reuse the existing pure transaction planner so the review and mutation
// cannot disagree on provenance, revisions, dependencies or tombstones.
// Return only eligibility; never expose private references, receipts or a room.
export function reviewStagedScheduleDeletion(room,intent,scope){
  try{
    if(!validStagedScheduleIntent(intent)||intent.kind!=='delete'||!record(room)||!record(scope)||!safeKey(scope.uid))return {status:'unreviewed'};
    const {uid,role,displayName,canWriteShared}=scope,members=room.access?.members,identities=room.internal?.identities;
    if(canWriteShared!==true||!['editor','admin'].includes(role)||!label(displayName)||!record(members)||!own(members,uid)||members[uid]!==role||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||identities[uid].displayName!==displayName)return {status:'forbidden'};
    // The positive synthetic timestamp is used only in a discarded candidate;
    // this read never reserves an operation ID, writes a receipt or deletes data.
    const result=planStagedScheduleWrite(room,intent,{uid,now:1});
    return {status:result.action==='commit'?'eligible':'conflict'};
  }catch{return {status:'unreviewed'};}
}
function activity(before,after){
  const labels=['\u65e5\u6642\u5909\u66f4','\u5834\u6240\u5909\u66f4','\u4ef6\u540d\u5909\u66f4','\u30e1\u30e2\u66f4\u65b0','\u62c5\u5f53\u5909\u66f4','\u5206\u985e\u5909\u66f4','\u95a2\u9023\u30bf\u30b9\u30af\u5909\u66f4'];
  const details=before?[before.startAt!==after.startAt||before.endAt!==after.endAt,before.location!==after.location,before.title!==after.title,before.memo!==after.memo,before.assignee!==after.assignee,before.category!==after.category,before.relatedTaskId!==after.relatedTaskId].flatMap((changed,i)=>changed?[labels[i]]:[]):['\u65b0\u898f\u4e88\u5b9a'];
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
    const values=kind==='delete'?{}:scheduleValues(intent);
    // Preserve historical v1 receipts exactly. Explicit choices and approvals
    // use a new digest shape, including the distinction between omitted and
    // supplied values; never reinterpret an earlier request ID.
    const related=own(intent,'relation'),extended=own(intent,'assignment')||own(intent,'overlapApproval');
    const digest=hash([related?'schedule-write-v3':extended?'schedule-write-v2':'schedule-write-v1',kind,id,rev,...fields.map(k=>values[k]??null),
      ...(extended||related?[intent.assignment?.assignee??null,intent.assignment?.category??null,intent.overlapApproval??null]:[]),
      ...(related?[intent.relation.taskId,intent.relation.expectedTaskRevision]:[])]);
    if(own(writes,requestId)){
      const previous=writes[requestId];
      if(!record(previous)||previous.digest!==digest||previous.kind!==kind||previous.scheduleId!==id||previous.revision!==rev||previous.authorUid!==uid||!receiptState(rows,tombstones,id,kind,rev))return deny('request-id-reused');
      return {action:'replayed',scheduleId:id,revision:rev};
    }
    if(own(tombstones,id))return deny('deleted-id');
    const nextRows={...rows},nextTombstones={...tombstones};
    if(kind==='delete'){
      const before=own(rows,id)?rows[id]:null;
      if(!record(before)||before.revision!==intent.expectedRevision)return deny('stale-or-missing-schedule');
      if(!standalone(before,id))return deny('unreviewed-schedule');
      if(!createdHere(allWrites,id)||Object.keys(before).some(k=>!createdFields.has(k)))return deny('unreviewed-schedule');
      if(hasDependency(room,rows,id))return deny('dependent-schedule');
      delete nextRows[id];nextTombstones[id]=rev;
    }else{
      const draft=prepareScheduleCandidate(rows,room.internal?.meta,intent,uid,author,values,shared.tasks);
      if(draft.action==='deny')return draft;
      const {before,assignment,candidate,checkOverlap}=draft;
      if(checkOverlap){const problem=overlapProblem(rows,candidate,intent.overlapApproval,intent.relation);if(problem)return deny(problem);}
      const after=before?{...before,...values,...assignment,relatedTaskId:candidate.relatedTaskId,revision:rev,updatedAt:Math.max(now,Number.isSafeInteger(before.updatedAt)?before.updatedAt:0),updatedBy:author}:
        {...candidate,recurrenceSeriesId:'',recurrenceDate:'',createdAt:now,createdBy:author,updatedAt:now,updatedBy:author};
      nextRows[id]={...after,lastChange:activity(before,after)};
    }
    return {action:'commit',scheduleId:id,revision:rev,room:{...room,shared:{...shared,schedules:nextRows},operations:{...operations,scheduleWrites:{...allWrites,[uid]:{...writes,[requestId]:{kind,scheduleId:id,revision:rev,digest,authorUid:uid,committedAt:now}}},...(kind==='delete'?{scheduleTombstones:nextTombstones}:{})}}};
  }catch{return deny('invalid-room-or-intent');}
}
