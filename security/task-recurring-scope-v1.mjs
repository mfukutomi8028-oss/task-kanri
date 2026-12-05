// Pure helpers for a previously verified, bounded recurring series. These
// functions neither authenticate the caller nor authorize a database write.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const chain=series=>record(series)&&Array.isArray(series.ids)&&series.ids.length>0&&series.ids.length<=500&&series.ids[0]===series.root&&series.ids.every(key)&&new Set(series.ids).size===series.ids.length;
export function recurringScopeTargetsV1(series,selected,scope){
  if(!chain(series)||!['one','following','all'].includes(scope))return null;
  const index=series.ids.indexOf(selected);if(index<0)return null;
  return scope==='one'?[selected]:scope==='following'?series.ids.slice(index):[...series.ids];
}
// Rule inputs are already validated by validTaskRecurrenceV1. Termination
// changes are allowed only on the current tail; historic occurrences and
// their generated counts are immutable. A cadence edit on a generated
// series must be an explicit split, not a rewrite of committed history.
const cadence=v=>{const {endMode,count,endDate,...rule}=v.rule;return {...v,rule:{...rule,weekdays:[...rule.weekdays].sort((a,b)=>a-b)}};};
const semantic=v=>({...v,rule:{...v.rule,weekdays:[...v.rule.weekdays].sort((a,b)=>a-b)}});
export function recurringRuleChangeKindV1(series,selected,next){
  try{
    if(!chain(series)||series.ids.at(-1)!==selected||isDeepStrictEqual(semantic(series.repeat),semantic(next)))return null;
    return isDeepStrictEqual(cadence(series.repeat),cadence(next))?'termination':series.ids.length===1?'cadence':null;
  }catch{return null;}
}
export function recurringScopeConfirmationV1(series,tasks,intent,scope,effect){
  try{
    if(!chain(series)||!record(tasks)||!record(intent)||!record(scope)||!record(effect)||!key(scope.uid)||!key(scope.roomId)||!['editor','admin'].includes(scope.role)||typeof scope.displayName!=='string'||!scope.displayName||!series.ids.includes(intent.taskKey)||!series.ids.every(id=>own(tasks,id)&&record(tasks[id])&&tasks[id].id===id&&revision(tasks[id].revision)))return null;
    return hash(['recurring-scope-review-v1',scope.roomId,scope.uid,scope.role,scope.displayName,intent,series.ids.map(id=>[id,tasks[id]]),effect]);
  }catch{return null;}
}
// The generation reviewer separately proves each receipt against its root
// history event and author. This helper checks the immutable digest chain.
export function reviewRecurringRuleProofChainV1(initial,current,receipts){
  if(!digest(initial)||!digest(current)||!Array.isArray(receipts)||receipts.length>500||!receipts.every(r=>record(r)&&digest(r.previousRuleDigest)&&digest(r.recurrenceDigest)&&revision(r.revision)&&r.revision>1&&r.previousRuleDigest!==r.recurrenceDigest))return false;
  let proof=initial,revisionBefore=1;
  for(const receipt of [...receipts].sort((a,b)=>a.revision-b.revision)){
    if(receipt.revision<=revisionBefore||receipt.previousRuleDigest!==proof)return false;
    proof=receipt.recurrenceDigest;revisionBefore=receipt.revision;
  }
  return proof===current;
}
// Count dependency occurrences, not private names or values. Only known
// historical ledgers and verified recurrence links are excluded. This is
// a preview, not authorization to delete or unlink anything.
export function reviewRecurringDeleteReferencesV1(room,series,targetIds){
  try{
    if(!record(room)||!chain(series)||!Array.isArray(targetIds)||!targetIds.length||new Set(targetIds).size!==targetIds.length||!targetIds.every(id=>series.ids.includes(id)))return null;
    const targets=new Set(targetIds),members=new Set(series.ids),shared=room.shared;
    if(!record(shared)||!record(shared.tasks)||!series.ids.every(id=>own(shared.tasks,id)&&record(shared.tasks[id])))return null;
    const starts=own(shared,'taskStarts')?shared.taskStarts:{},schedules=own(shared,'schedules')?shared.schedules:{};
    if(!record(starts)||!record(schedules))return null;
    const startIds=targetIds.filter(id=>own(starts,id));
    const matchingSchedules=new Set(Object.entries(schedules).filter(([,row])=>record(row)&&targets.has(row.relatedTaskId)).map(([id])=>id));
    const matches=value=>typeof value==='string'&&[...targets].some(id=>value===id||id.length>=32&&value.includes(id));
    let otherReferenceCount=targetIds.filter(id=>Boolean(shared.tasks[id].knowledgeId)).length,visited=0;
    const excluded=path=>{
      const [a,b,c,d,e]=path;
      if(a==='operations'&&['taskLifecycleWrites','taskLifecycleTombstones','taskEdits'].includes(b))return true;
      if(a==='shared'&&b==='tasks'&&members.has(c)){
        if(targets.has(c))return true;
        // Only the structural fields of a reviewed series may refer to a
        // deleted occurrence. Their rewiring is a separate write contract.
        if(['id','operationId','recurringParentId','nextRecurringTaskId'].includes(d)&&path.length===4||d==='recurrenceRule'&&e==='seriesId'&&path.length===5)return true;
      }
      if(a==='shared'&&b==='taskStarts'&&targets.has(c))return true;
      if(a==='shared'&&b==='schedules'&&matchingSchedules.has(c)&&d==='relatedTaskId'&&path.length===4)return true;
      return false;
    };
    const stack=[[room,[]]];
    while(stack.length){
      const [value,path]=stack.pop();if(++visited>100000||path.length>64)return null;
      if(excluded(path))continue;
      if(matches(value))otherReferenceCount++;
      if(value!==null&&typeof value==='object'){
        if(!Array.isArray(value)&&!record(value))return null;
        for(const [name,child] of Object.entries(value)){
          const next=[...path,name];if(excluded(next))continue;
          // A surviving series member ID may contain the root ID; it is not
          // an additional dependency by itself.
          if(!(path.length===2&&path[0]==='shared'&&path[1]==='tasks'&&members.has(name))&&matches(name))otherReferenceCount++;
          stack.push([child,next]);
        }
      }
    }
    return {startIds,scheduleCount:matchingSchedules.size,otherReferenceCount};
  }catch{return null;}
}

// Build only the rule/history delta for every reviewed series member. The
// caller validates the rule, current authority, series proof and confirmation.
export function buildRecurringRuleRowsV1(tasks,series,next,actor){
  try{
    if(!record(tasks)||!chain(series)||!record(next)||!record(next.rule)||!record(actor)||!key(actor.uid)||!key(actor.requestId)||typeof actor.author!=='string'||!actor.author||!Number.isSafeInteger(actor.now)||actor.now<=0||actor.now>8640000000000000)return null;
    const id='taskAction_'+hash([actor.uid,actor.requestId]),message='\u7e70\u308a\u8fd4\u3057\u6761\u4ef6\u3092\u5909\u66f4\u3057\u307e\u3057\u305f\u3002',out={...tasks};
    for(const taskKey of series.ids){
      const row=own(tasks,taskKey)?tasks[taskKey]:null;
      if(!record(row)||row.id!==taskKey||!revision(row.revision)||row.revision>=Number.MAX_SAFE_INTEGER-1||!record(row.recurrenceRule)||row.recurrenceRule.seriesId!==series.root||!Array.isArray(row.history)||row.history.some(event=>event?.id===id))return null;
      const {seriesId,occurrenceDate,generatedCount}=row.recurrenceRule;
      const rule={...structuredClone(next.rule),seriesId,occurrenceDate,generatedCount};
      if(!rule.selectedDates.length)delete rule.selectedDates;
      out[taskKey]={...row,recurrence:next.method,recurrenceRule:rule,revision:row.revision+1,updatedBy:actor.author,updatedAt:Math.max(actor.now,Number.isSafeInteger(row.updatedAt)?row.updatedAt:0),history:[...row.history,{id,author:actor.author,text:message,createdAt:actor.now}],lastChange:{label:'\u7e70\u308a\u8fd4\u3057\u6761\u4ef6',summary:message,details:[message],historyText:message}};
    }
    return out;
  }catch{return null;}
}
// A full-series removal is the only destructive candidate supported here.
// Partial deletion requires independent survivor/continuation proof handling.
export function buildFullRecurringDeleteV1(room,series,targetIds){
  try{
    if(!chain(series)||!isDeepStrictEqual(targetIds,series.ids))return null;
    const effect=reviewRecurringDeleteReferencesV1(room,series,targetIds);
    if(!effect||effect.scheduleCount||effect.otherReferenceCount||!record(room.operations))return null;
    const shared=room.shared,tasks={...shared.tasks},starts={...(shared.taskStarts??{})};
    const oldTombstones=own(room.operations,'taskLifecycleTombstones')?room.operations.taskLifecycleTombstones:{};
    if(!record(oldTombstones))return null;
    const tombstones={...oldTombstones};
    for(const id of targetIds){
      const row=tasks[id];
      if(!record(row)||row.id!==id||!revision(row.revision)||row.revision>=Number.MAX_SAFE_INTEGER-1||own(tombstones,id))return null;
      tombstones[id]=row.revision+1;delete tasks[id];
    }
    for(const id of effect.startIds){
      const row=starts[id];
      if(!record(row)||Reflect.ownKeys(row).length!==1||!own(row,'date')||typeof row.date!=='string'||row.date!==''&&(!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||row.date.startsWith('0000-')||!Number.isFinite(Date.parse(row.date))||new Date(row.date).toISOString().slice(0,10)!==row.date))return null;
      delete starts[id];
    }
    const nextShared={...shared};
    if(Object.keys(tasks).length)nextShared.tasks=tasks;else delete nextShared.tasks;
    if(Object.keys(starts).length)nextShared.taskStarts=starts;else delete nextShared.taskStarts;
    return {...room,shared:nextShared,operations:{...room.operations,taskLifecycleTombstones:tombstones}};
  }catch{return null;}
}
