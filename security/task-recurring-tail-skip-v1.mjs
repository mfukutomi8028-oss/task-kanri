// Internal candidate only, for a single tail occurrence with a surviving root.
// The caller MUST review the original series and current authorization first.
import {createHash} from 'node:crypto';
import {appendRecurringRemovalProofV1,readRecurringRemovalProofV1,isRecurringRemovalProofPathV1} from './task-recurring-removal-ledgers-v1.mjs';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {planRecurringRemovalProofV1} from './task-recurring-removal-proof-v1.mjs';
import {nextTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
import {buildRecurringTaskSuccessorV1} from './task-recurring-successor-v1.mjs';
import {survivorProof,reviewStatusHistory} from './task-recurring-survivor-history-v1.mjs';
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const historyId=(uid,op)=>'taskAction_'+hash([uid,op]);
const event=(row,uid,op,at)=>Array.isArray(row?.history)&&row.history.filter(e=>e?.id===historyId(uid,op)).length===1?row.history.find(e=>e.id===historyId(uid,op)&&e.createdAt===at&&typeof e.author==='string'&&e.author&&typeof e.text==='string'):null;
const message='Recurring tail skipped; historical generation count retained.';
const proofKey='recurringTailSkipsV1';
const ledgers=new Set(['taskLifecycleWrites','taskLifecycleTombstones','taskEdits']);
const absentReference=(room,id,uid,requestId)=>{const scan=scanStagedRoom(room,(v,path)=>!(path[0]==='operations'&&ledgers.has(path[1]))&&!isRecurringRemovalProofPathV1(path,proofKey,uid,requestId)&&typeof v==='string'&&(v===id||id.length>=32&&v.includes(id)));return scan.status==='ok'&&!scan.found;};
function originalEdge(writes,removed,parent,at){
  if(!record(writes))return null;
  let found=null;
  for(const [uid,entries] of Object.entries(writes)){
    if(!safeKey(uid)||!record(entries))return null;
    for(const [op,r] of Object.entries(entries)){
      if(!safeKey(op)||!record(r))return null;
      if(r.kind==='recurring-rule-update'&&r.selectedId===removed.id)return null;
      if(r.kind!=='recurring-status'||!r.successorId||r.taskKey!==parent.id&&r.taskKey!==removed.id&&r.successorId!==removed.id)continue;
      if(found||!exact(r,['kind','taskKey','revision','digest','authorUid','committedAt','successorId','successorDate'])||r.authorUid!==uid||r.taskKey!==parent.id||r.successorId!==removed.id||r.successorDate!==removed.occurrenceDate||!revision(r.revision)||r.revision>parent.revision||!digest(r.digest)||!stamp(r.committedAt)||r.committedAt>at||!event(parent,uid,op,r.committedAt))return null;
      found={uid,op,receiptDigest:hash(r)};
    }
  }
  return found;
}
export function buildRecurringTailSkipV1(room,series,selected,actor){
  try{
    if(scanStagedRoom(room).status!=='ok'||!record(actor)||!safeKey(actor.uid)||!safeKey(actor.roomId)||!safeKey(actor.requestId)||!['editor','admin'].includes(actor.role)||!stamp(actor.now)||typeof actor.displayName!=='string'||!actor.displayName||actor.displayName.length>64)return null;
    if(!Array.isArray(series?.ids)||series.ids.length<2||series.ids.at(-1)!==selected)return null;
    const tasks=room.shared?.tasks,ops=room.operations,old=tasks?.[selected];
    if(!record(tasks)||!record(ops)||!record(old)||!record(ops.taskLifecycleWrites)||own(ops.taskLifecycleWrites[actor.uid]??{},actor.requestId))return null;
    const starts=room.shared.taskStarts??{},tombstones=ops.taskLifecycleTombstones??{};
    if(!record(starts)||!record(tombstones)||own(starts,selected)||old.knowledgeId)return null;
    const next=nextTaskRecurrenceV1(old,actor.now);if(!next)return null;
    const topology=planRecurringRemovalProofV1(room,series,selected,'one',next);
    if(!topology||topology.requiresRootProof||!['replace-tail','exhausted'].includes(topology.mode))return null;
    const {root,mode,consumedCount,survivorIds}=topology,removed=topology.removed[0],parent=tasks[removed.parentId];
    const edge=originalEdge(ops.taskLifecycleWrites,removed,parent,actor.now);if(!edge)return null;
    const incoming=ops.taskLifecycleWrites[edge.uid][edge.op],created=event(old,edge.uid,edge.op,incoming.committedAt);
    if(old.createdAt!==incoming.committedAt||old.operationId!==selected||!created||created.author!==old.createdBy)return null;
    const generated=buildRecurringTaskSuccessorV1(old,{uid:actor.uid,requestId:actor.requestId,author:actor.displayName,now:actor.now});if(!generated)return null;
    const child=generated.child;
    if(Boolean(child)!==Boolean(topology.replacement)||child&&(child.id!==topology.replacement.id||child.dueDate!==next.dueDate||child.dueTime!==next.dueTime||child.recurrenceRule.occurrenceDate!==next.date||child.recurrenceRule.generatedCount!==next.generatedCount))return null;
    const auditId=historyId(actor.uid,actor.requestId);
    if(!Array.isArray(parent.history)||parent.history.some(e=>e?.id===auditId)||!revision(parent.revision+1))return null;
    const nextTasks={...tasks,[parent.id]:{...parent,nextRecurringTaskId:child?.id??'',revision:parent.revision+1,updatedBy:actor.displayName,updatedAt:Math.max(actor.now,parent.updatedAt??0),history:[...parent.history,{id:auditId,author:actor.displayName,text:message,createdAt:actor.now}]}};
    delete nextTasks[selected];
    if(child)nextTasks[child.id]={...child,recurringParentId:parent.id};
    const replacement=child?{...topology.replacement,snapshot:survivorProof(nextTasks[child.id])}:null;
    const body={version:1,roomId:actor.roomId,uid:actor.uid,requestId:actor.requestId,committedAt:actor.now,root,mode,removed,consumedCount,edge,survivors:survivorIds.map(id=>survivorProof(nextTasks[id])),replacement};
    const proof={...body,proofDigest:hash(['recurring-tail-skip-v1',body])};
    const nextOps=appendRecurringRemovalProofV1(ops,proofKey,proof);if(!nextOps)return null;
    const candidate={...room,shared:{...room.shared,tasks:nextTasks},operations:{...nextOps,taskLifecycleTombstones:{...tombstones,[selected]:removed.revision}}};
    return reviewRecurringTailSkipV1(candidate,actor.roomId,actor.uid,actor.requestId)?{candidate,proof}:null;
  }catch{return null;}
}
// Share one topology check between immediate and historical candidate views.
// Neither view authorizes storage.
export function reviewRecurringTailSkipV1(room,roomId,uid,requestId){return reviewTailSkip(room,roomId,uid,requestId,false);}
export function reviewRecurringTailSkipHistoryV1(room,roomId,uid,requestId){return reviewTailSkip(room,roomId,uid,requestId,true);}
const snapshotKeys=['id','rowDigest','revision','historyLength','historyDigest','staticDigest','status','updatedAt'];
function reviewTailSkip(room,roomId,uid,requestId,historical){
  try{
    if(!safeKey(roomId)||!safeKey(uid)||!safeKey(requestId)||scanStagedRoom(room).status!=='ok')return false;
    const ops=room.operations,tasks=room.shared?.tasks,tombstones=ops?.taskLifecycleTombstones;
    if(!record(ops)||!record(tasks)||!record(tombstones))return false;
    const proof=readRecurringRemovalProofV1(ops,roomId,proofKey,uid,requestId);
    if(!exact(proof,['version','roomId','uid','requestId','committedAt','root','mode','removed','consumedCount','edge','survivors','replacement','proofDigest'])||proof.version!==1||proof.roomId!==roomId||proof.uid!==uid||proof.requestId!==requestId||!stamp(proof.committedAt)||!key(proof.root)||!digest(proof.proofDigest))return false;
    const {proofDigest,...body}=proof;if(hash(['recurring-tail-skip-v1',body])!==proofDigest)return false;
    const {root,mode,removed,consumedCount,edge,survivors,replacement,committedAt}=proof;
    if(!exact(removed,['id','revision','parentId','nextId','occurrenceDate','generatedCount'])||!key(removed.id)||removed.id===root||removed.nextId!==''||!revision(removed.revision-1)||removed.id!=='rec-'+root+'-'+removed.occurrenceDate||own(tasks,removed.id)||!own(tombstones,removed.id)||tombstones[removed.id]!==removed.revision||!Array.isArray(survivors)||!survivors.length||survivors.length>=500||survivors[0]?.id!==root||survivors.at(-1)?.id!==removed.parentId||consumedCount!==survivors.length||removed.generatedCount!==consumedCount)return false;
    let following=null;
    if(mode==='replace-tail'){
      if(!exact(replacement,['id','date','dueDate','dueTime','generatedCount','snapshot'])||!key(replacement.id)||replacement.id!=='rec-'+root+'-'+replacement.date||replacement.date<=removed.occurrenceDate||replacement.generatedCount!==consumedCount+1||!exact(replacement.snapshot,snapshotKeys)||replacement.snapshot.id!==replacement.id||replacement.snapshot.revision!==1||!own(tasks,replacement.id)||own(tombstones,replacement.id))return false;
      const child=tasks[replacement.id],r=child?.recurrenceRule;
      if(!record(child)||child.id!==replacement.id||child.recurringParentId!==removed.parentId||child.operationId!==child.id||child.createdAt!==committedAt||event(child,uid,requestId,committedAt)?.author!==child.createdBy||r?.seriesId!==root||r.occurrenceDate!==replacement.date||child.dueDate!==replacement.dueDate||child.dueTime!==replacement.dueTime)return false;
      if(historical){
        const reviewed=reviewStatusHistory(child,replacement.snapshot,ops.taskLifecycleWrites,roomId,committedAt,replacement.generatedCount,buildRecurringTaskSuccessorV1);if(!reviewed)return false;
        following=reviewed.child;
      }else if(child.nextRecurringTaskId!==''||child.revision!==1||r.generatedCount!==replacement.generatedCount||!isDeepStrictEqual(replacement.snapshot,survivorProof(child)))return false;
    }else if(mode!=='exhausted'||replacement!==null)return false;
    const ids=survivors.map(s=>s?.id),live=new Set([...ids,...(replacement?[replacement.id]:[])]);
    if(!ids.every(key)||live.size!==ids.length+Number(Boolean(replacement)))return false;
    for(const [i,s] of survivors.entries()){
      const row=own(tasks,s.id)?tasks[s.id]:null;
      if(!exact(s,snapshotKeys)||!digest(s.rowDigest)||!record(row)||row.id!==s.id||own(tombstones,s.id)||row.recurrenceRule?.seriesId!==root||row.recurrenceRule.generatedCount!==i+1||row.recurringParentId!==(ids[i-1]??'')||row.nextRecurringTaskId!==(ids[i+1]??replacement?.id??'')||!(historical?reviewStatusHistory(row,s,ops.taskLifecycleWrites,roomId,committedAt):isDeepStrictEqual(s,survivorProof(row))))return false;
    }
    const parent=tasks[removed.parentId],incoming=originalEdge(ops.taskLifecycleWrites,removed,parent,committedAt);
    if(!incoming||!isDeepStrictEqual(edge,incoming)||ops.taskLifecycleWrites[edge.uid][edge.op].revision>=survivors.at(-1).revision||event(parent,uid,requestId,committedAt)?.text!==message||parent.history[survivors.at(-1).historyLength-1]?.id!==historyId(uid,requestId))return false;
    let last=replacement?.id??removed.parentId;
    // Later children are rederived from the shared status receipt history,
    // never from a client-supplied next date or the deleted row.
    while(following){
      if(live.size>=499||live.has(following.id)||following.id===removed.id||!own(tasks,following.id)||own(tombstones,following.id))return false;
      const row=tasks[following.id];
      if(!record(row)||row.id!==following.id||row.recurringParentId!==last)return false;
      const reviewed=reviewStatusHistory(row,survivorProof(following),ops.taskLifecycleWrites,roomId,following.createdAt,following.recurrenceRule.generatedCount,buildRecurringTaskSuccessorV1);
      if(!reviewed)return false;
      live.add(following.id);last=following.id;following=reviewed.child;
    }
    const historicalIds=new Set([...live,removed.id]);
    for(const [id,row] of Object.entries(tasks))if(!live.has(id)&&record(row)&&(row.recurrenceRule?.seriesId===root||historicalIds.has(row.recurringParentId)||historicalIds.has(row.nextRecurringTaskId)))return false;
    return absentReference(room,removed.id,uid,requestId);
  }catch{return false;}
}
