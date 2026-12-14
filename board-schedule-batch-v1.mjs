// Shared planner and scoped writer for native-login schedule batches.
// The client never authorizes database access; Rules validate the entire
// receipt and all new leaves in one atomic SDK update.
export const FORMAL_SCHEDULE_SERIES_PREFIX='native-batch-v1-';
const reserved=new Set(['__proto__','constructor','prototype']);
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!reserved.has(v);
const reservedSeries=v=>typeof v==='string'&&v.startsWith(FORMAL_SCHEDULE_SERIES_PREFIX);
const safeSeries=v=>safeId(v)&&reservedSeries(v)&&v.length>FORMAL_SCHEDULE_SERIES_PREFIX.length;
const safeScheduleId=v=>safeId(v)&&!reservedSeries(v);
const safeRoom=v=>typeof v==='string'&&v.length>0&&v.length<=60&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v)&&!reserved.has(v);
const safeName=v=>typeof v==='string'&&v.length>0&&v.length<=12&&v===v.normalize('NFKC')&&!/\s/u.test(v);
const nonnegative=v=>Number.isSafeInteger(v)&&v>=0;
const validIso=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const validDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&validIso(v+'T00:00:00.000Z');
const sameFields=['title','assignee','category','location','memo','relatedTaskId'];
const fail=error=>({ok:false,error});

// Build only the changed inverse relationship leaves. No read or cache.
// The caller includes them in the same atomic update as the schedule.
export function scheduleTaskRefPatch(roomId,scheduleId,previousTaskId,nextTaskId){
 if(!safeRoom(roomId)||!safeScheduleId(scheduleId)||[previousTaskId,nextTaskId].some(v=>v!==''&&!safeId(v)))throw Error('invalid-input');
 const patch={};if(previousTaskId===nextTaskId)return patch;
 const edge=id=>'rooms/'+roomId+'/taskRefsV1/'+id+'/schedules/'+scheduleId;
 if(previousTaskId)patch[edge(previousTaskId)]=null;
 if(nextTaskId)patch[edge(nextTaskId)]=true;
 return patch;
}

export function planFormalScheduleBatch({scope,source,sourceIsDraft,items}={}){
 if(scope?.status!=='bound'||!['editor','admin'].includes(scope.role)||!safeRoom(scope.roomId)||!safeId(scope.uid)||!safeName(scope.displayName))return fail('forbidden');
 if(typeof sourceIsDraft!=='boolean'||!safeScheduleId(source?.id)||!nonnegative(source.revision)||sourceIsDraft!==(source.revision===0)||!validIso(source.startAt)||!validIso(source.endAt)||source.startAt>=source.endAt||sameFields.some(key=>typeof source[key]!=='string')||(source.relatedTaskId!==''&&!safeId(source.relatedTaskId)))return fail('invalid-source');
 if(!Array.isArray(items)||items.length<1||items.length>200)return fail('invalid-batch');
 const multi=items.length>1,seriesId=multi?items[0]?.recurrenceSeriesId:'';
 if(multi&&(!safeSeries(seriesId)||seriesId===source.id))return fail('invalid-series');
 const ids=new Set(),dates=new Set(),records=[];
 for(const item of items){
  if(!safeScheduleId(item?.id)||item.id===source.id||item.id===seriesId||ids.has(item.id)||item.revision!==0||item.recurrenceSeriesId!==seriesId||item.createdBy!==scope.displayName||item.updatedBy!==scope.displayName||!nonnegative(item.createdAt)||!nonnegative(item.updatedAt)||item.updatedAt!==item.createdAt||sameFields.some(key=>item[key]!==source[key])||!validIso(item.startAt)||!validIso(item.endAt)||Date.parse(item.endAt)-Date.parse(item.startAt)!==Math.max(60000,Date.parse(source.endAt)-Date.parse(source.startAt)))return fail('invalid-item');
  if(multi?(!validDay(item.recurrenceDate)||dates.has(item.recurrenceDate)):item.recurrenceDate!=='')return fail('invalid-date');
  ids.add(item.id);dates.add(item.recurrenceDate);
  records.push({...structuredClone(item),revision:1});
 }
 const createdIds=[...ids],batchId=seriesId||createdIds[0],room='rooms/'+scope.roomId+'/';
 const receipt={actorUid:scope.uid,sourceId:sourceIsDraft?'':source.id,sourceRevision:source.revision,seriesId,firstId:createdIds[0],secondId:createdIds[1]||'',items:Object.fromEntries(records.map((item,i)=>[item.id,{slot:'s'+i,date:item.recurrenceDate}])),slots:Object.fromEntries(records.map((item,i)=>['s'+i,item.id])),days:Object.fromEntries(records.map(item=>[item.recurrenceDate||'single',item.id]))};
 const patch=Object.fromEntries(records.map(item=>[room+'schedules/'+item.id,item]));
 patch[room+'scheduleBatchV1/'+batchId]=receipt;
 for(const item of records)Object.assign(patch,scheduleTaskRefPatch(scope.roomId,item.id,'',item.relatedTaskId));
 return {ok:true,patch,createdIds,batchId};
}

// available() must bind the current account, database and collection readiness.
// Never replay a rejected or uncertain write, or replace the authoritative
// subscription with the client patch. The caller owns operation locking.
export async function commitFormalScheduleBatch({scope,roomId,source,sourceIsDraft,items,db,available,firebaseModules}={}){
 if(typeof available!=='function'||!db||!available())throw new Error('write-not-available');
 if(scope?.roomId!==roomId)throw new Error('permission-denied');
 const intent=planFormalScheduleBatch({scope,source,sourceIsDraft,items});
 if(!intent.ok)throw new Error(intent.error==='forbidden'?'permission-denied':'invalid-input');
 const {ref,update}=firebaseModules??{};
 if(typeof ref!=='function'||typeof update!=='function'||!available())throw new Error('write-not-available');
 await update(ref(db),intent.patch);
 if(!available())throw new Error('write-not-available');
 return {committed:true,createdIds:intent.createdIds,affectedPaths:Object.keys(intent.patch)};
}

// First-cutover namespace audit only. Never rename historical records or infer
// that a snapshot is complete. Call after the canonical envelope validation.
export function auditInitialScheduleBatchNamespace(room){
 const map=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
 if(!map(room)||(room.schedules!=null&&!map(room.schedules)))return {status:'INVALID_INPUT',issues:{}};
 const issues={};
 for(const [key,row] of Object.entries(room.schedules??{})){
  if(!map(row))return {status:'INVALID_INPUT',issues:{}};
  if(reservedSeries(key)||reservedSeries(row.id))issues.reservedScheduleIds=(issues.reservedScheduleIds??0)+1;
  if(reservedSeries(row.recurrenceSeriesId))issues.reservedSeriesIds=(issues.reservedSeriesIds??0)+1;
 }
 if(Object.hasOwn(room,'scheduleBatchV1'))issues.initializedReceipts=1;
 return {status:Object.keys(issues).length?'REVIEW':'CLEAR',issues};
}
