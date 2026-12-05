// Read-only topology plan for an already authenticated and verified linear
// series. This is NOT a removal receipt, authorization, or database mutation.
// Existing generation evidence must remain valid before any partial write.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!v.startsWith('0000-')&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER-1;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const childKey=(root,date)=>'rec-'+root+'-'+date;

export function planRecurringRemovalProofV1(room,series,selected,scope,next=null){
  try{
    const tasks=room?.shared?.tasks,ops=room?.operations,ids=series?.ids,root=series?.root;
    if(!record(tasks)||!record(ops)||!record(series)||!Array.isArray(ids)||!ids.length||ids.length>500||Reflect.ownKeys(ids).length!==ids.length+1||ids[0]!==root||!ids.every(key)||new Set(ids).size!==ids.length||!['one','following','all'].includes(scope))return null;
    const index=ids.indexOf(selected);if(index<0)return null;
    const tombstones=own(ops,'taskLifecycleTombstones')?ops.taskLifecycleTombstones:{};
    if(!record(tombstones))return null;
    const slots=[];let lastDate='';
    for(const [i,id] of ids.entries()){
      const row=own(tasks,id)?tasks[id]:null,r=row?.recurrenceRule;
      const parentId=ids[i-1]??'',nextId=ids[i+1]??'';
      if(!record(row)||row.id!==id||!revision(row.revision)||own(tombstones,id)||!record(r)||r.seriesId!==root||row.recurringParentId!==parentId||row.nextRecurringTaskId!==nextId||r.generatedCount!==i+(nextId?1:0))return null;
      const date=r.occurrenceDate;
      if(i===0?date!=='':!day(date)||date<=lastDate||id!==childKey(root,date))return null;
      slots.push({id,revision:row.revision+1,parentId,nextId,occurrenceDate:date,generatedCount:r.generatedCount});lastDate=date;
    }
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
