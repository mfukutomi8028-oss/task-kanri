// Read-only topology plan for an already authenticated and verified linear
// series. This is NOT a removal receipt, authorization, or database mutation.
// Existing generation evidence must remain valid before any partial write.
import {readRecurringRemovalHistoryV1,readRecurringRemovalCandidateHistoryV1} from './task-recurring-removal-ledgers-v1.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!v.startsWith('0000-')&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER-1;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const childKey=(root,date)=>'rec-'+root+'-'+date;

function collectLiveSlots(tasks,ids,root,tombstones,positions=null){
  const slots=[];let lastDate='';
  for(const [i,id] of ids.entries()){
      const row=own(tasks,id)?tasks[id]:null,r=row?.recurrenceRule;
      const parentId=ids[i-1]??'',nextId=ids[i+1]??'';
      if(!record(row)||row.id!==id||!revision(row.revision)||own(tombstones,id)||!record(r)||r.seriesId!==root||row.recurringParentId!==parentId||row.nextRecurringTaskId!==nextId||r.generatedCount!==(positions?positions.get(id):i)+(nextId?1:0))return null;
      const date=r.occurrenceDate;
      if(i===0?date!=='':!day(date)||date<=lastDate||id!==childKey(root,date))return null;
      slots.push({id,revision:row.revision+1,parentId,nextId,occurrenceDate:date,generatedCount:r.generatedCount});lastDate=date;
    }
  return slots;
}

export function planRecurringRemovalProofV1(room,series,selected,scope,next=null){
  try{
    const tasks=room?.shared?.tasks,ops=room?.operations,ids=series?.ids,root=series?.root;
    if(!record(tasks)||!record(ops)||!record(series)||!Array.isArray(ids)||!ids.length||ids.length>500||Reflect.ownKeys(ids).length!==ids.length+1||ids[0]!==root||!ids.every(key)||new Set(ids).size!==ids.length||!['one','following','all'].includes(scope))return null;
    const index=ids.indexOf(selected);if(index<0)return null;
    const tombstones=own(ops,'taskLifecycleTombstones')?ops.taskLifecycleTombstones:{};
    if(!record(tombstones))return null;
    const slots=collectLiveSlots(tasks,ids,root,tombstones);if(!slots)return null;
    const lastDate=slots.at(-1).occurrenceDate;
    const consumedCount=slots.at(-1).generatedCount;
    const removed=scope==='all'?slots:scope==='following'?slots.slice(index):[slots[index]];
    const removedIds=new Set(removed.map(slot=>slot.id));
    const survivorIds=ids.filter(id=>!removedIds.has(id));
    let mode='stop',replacement=null,stopAfterId='';
    if(scope!=='one'){
      if(next!==null)return null;
      stopAfterId=survivorIds.at(-1)??'';
    }else if(index<ids.length-1){
      if(next!==null)return null;
      mode='keep-existing';
    }else{
      if(!exact(next,['date','dueDate','dueTime','generatedCount']))return null;
      if(next.date===''){
        if(next.dueDate!==''||next.dueTime!==''||next.generatedCount!==consumedCount)return null;
        mode='exhausted';stopAfterId=survivorIds.at(-1)??'';
      }else{
        if(!day(next.date)||next.date<=lastDate||next.generatedCount!==consumedCount+1||!(next.dueDate===''||day(next.dueDate))||!(next.dueTime===''||typeof next.dueTime==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(next.dueTime)&&next.dueDate))return null;
        const id=childKey(root,next.date);
        if(!key(id)||own(tasks,id)||own(tombstones,id)||Object.values(tasks).some(row=>row?.recurringParentId===id||row?.nextRecurringTaskId===id||row?.recurrenceRule?.seriesId===id))return null;
        mode='replace-tail';replacement={id,...next};
      }
    }
    return {root,mode,removed,survivorIds,consumedCount,stopAfterId,replacement,requiresRootProof:removedIds.has(root)&&(survivorIds.length>0||replacement!==null)};
  }catch{return null;}
}

// Draft-only planning for an additional interior removal. Restore the
// historical positions from committed proofs without restoring deleted rows.
// The caller must separately validate authority, row history, generation
// receipts and external dependencies before any candidate can be written.
export function reviewRecurringMiddleHistoryTopologyV1(room,series,roomId,pending=null){
  try{
    if(scanStagedRoom(room).status!=='ok')return null;
    const tasks=room?.shared?.tasks,ops=room?.operations,ids=series?.ids,root=series?.root;
    if(!record(tasks)||Object.keys(tasks).length>500||!record(ops)||!record(series)||!Array.isArray(ids)||ids.length<2||ids.length>500||ids[0]!==root||!ids.every(key)||new Set(ids).size!==ids.length)return null;
    const history=pending?readRecurringRemovalCandidateHistoryV1(ops,roomId,root,pending.uid,pending.requestId):readRecurringRemovalHistoryV1(ops,roomId,root),tombstones=ops.taskLifecycleTombstones,starts=room.shared.taskStarts??{};
    if(!history?.length||history.some(e=>e.ledger!=='recurringMiddleRemovalsV1')||ids.length+history.length>500||!record(tombstones)||!record(starts))return null;
    const dates=new Map(),removedIds=new Set();
    for(const id of ids){
      const date=own(tasks,id)?tasks[id]?.recurrenceRule?.occurrenceDate:null;
      if(id===root?date!=='':!day(date)||id!==childKey(root,date))return null;
      dates.set(id,date);
    }
    for(const {proof:p} of history){
      const slot=p.removed;
      if(!exact(slot,['id','revision','parentId','nextId','occurrenceDate','generatedCount'])||!key(slot.id)||!day(slot.occurrenceDate)||slot.id!==childKey(root,slot.occurrenceDate)||dates.has(slot.id)||own(tasks,slot.id)||own(starts,slot.id)||!revision(slot.revision-1)||!own(tombstones,slot.id)||tombstones[slot.id]!==slot.revision)return null;
      dates.set(slot.id,slot.occurrenceDate);removedIds.add(slot.id);
    }
    const historicalIds=[...dates.keys()].sort((a,b)=>dates.get(a)<dates.get(b)?-1:dates.get(a)>dates.get(b)?1:0);
    if(historicalIds[0]!==root||historicalIds.at(-1)!==ids.at(-1)||historicalIds.filter(id=>!removedIds.has(id)).some((id,i)=>id!==ids[i]))return null;
    const positions=new Map(historicalIds.map((id,i)=>[id,i])),consumedCount=historicalIds.length-1;
    const slots=collectLiveSlots(tasks,ids,root,tombstones,positions);if(!slots||slots.at(-1).generatedCount!==consumedCount)return null;
    // Replay each structural removal at its original consumed-count prefix.
    // A later generated occurrence may not appear in an earlier snapshot.
    const previouslyRemoved=new Set();let priorCount=0;
    for(const {proof:p} of history){
      const slot=p.removed,ordinal=positions.get(slot.id);
      if(!Number.isSafeInteger(p.consumedCount)||p.consumedCount<priorCount||p.consumedCount>consumedCount||ordinal<=0||ordinal>=p.consumedCount||slot.generatedCount!==ordinal+1||!Array.isArray(p.survivors))return null;
      const before=historicalIds.slice(0,p.consumedCount+1).filter(id=>!previouslyRemoved.has(id)),i=before.indexOf(slot.id);
      if(i<=0||i>=before.length-1||slot.parentId!==before[i-1]||slot.nextId!==before[i+1])return null;
      const after=before.filter(id=>id!==slot.id);
      if(p.survivors.length!==after.length||p.survivors.some((s,j)=>!record(s)||s.id!==after[j]))return null;
      previouslyRemoved.add(slot.id);priorCount=p.consumedCount;
    }
    const live=new Set(ids);
    for(const [id,row] of Object.entries(tasks))if(!live.has(id)&&record(row)&&(row.recurrenceRule?.seriesId===root||positions.has(row.recurringParentId)||positions.has(row.nextRecurringTaskId)))return null;
    return {root,ids,slots,consumedCount,historicalIds,history};
  }catch{return null;}
}

// Plan only after the complete structural history has been reconstructed.
export function planRecurringMiddleHistoryRemovalV1(room,series,selected,roomId){
  const state=reviewRecurringMiddleHistoryTopologyV1(room,series,roomId);if(!state)return null;
  const {root,ids,slots,consumedCount,history,historicalIds}=state,index=ids.indexOf(selected);
  if(index<=0||index>=ids.length-1)return null;
  return {root,mode:'keep-existing',removed:[slots[index]],survivorIds:ids.filter(id=>id!==selected),consumedCount,stopAfterId:'',replacement:null,requiresRootProof:false,previousProofDigest:history.at(-1).proof.proofDigest,historicalIds};
}
