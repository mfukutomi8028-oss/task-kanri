// Scoped series deletion for immutable new or migrated series inventories.
// The caller must use the canonical recurrence selection and semantic check;
// Rules must independently prove the complete confirmed revision witness.
import {FORMAL_SCHEDULE_SERIES_PREFIX,scheduleTaskRefPatch} from './board-schedule-batch-v1.mjs';
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const scheduleId=v=>safeId(v)&&!v.startsWith(FORMAL_SCHEDULE_SERIES_PREFIX);
const seriesKey=v=>safeId(v)&&(!v.startsWith(FORMAL_SCHEDULE_SERIES_PREFIX)||v.length>FORMAL_SCHEDULE_SERIES_PREFIX.length);
const revision=v=>Number.isSafeInteger(v)&&v>=1;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString().slice(0,10)===v;
const own=(o,k)=>Object.hasOwn(o,k);
const slotNames=Array.from({length:200},(_,i)=>'s'+i);
const slotKeys=new Set(slotNames);
const mismatch=()=>{throw new Error('revision-or-relation-mismatch');};

export async function commitFormalScheduleSeriesDelete({scope,roomId,selection,deleteScope,currentSchedules,receipt,now,db,available,firebaseModules}={}){
 if(typeof available!=='function'||!db||!available())throw new Error('write-not-available');
 if(scope?.status!=='bound'||scope.roomId!==roomId||!safeId(roomId)||!safeId(scope.uid)||!['editor','admin'].includes(scope.role)||typeof scope.displayName!=='string'||!scope.displayName||scope.displayName.length>12)throw new Error('permission-denied');
 if(!revision(now)||!['one','following','all'].includes(deleteScope))throw new Error('invalid-input');
 const selectedId=selection?.selectedId;
 if(selection?.kind!=='schedule'||selection.collection!=='schedules'||!scheduleId(selectedId)||!record(currentSchedules)||!record(selection.fingerprints)||!Array.isArray(selection.memberIds))mismatch();
 const selected=own(currentSchedules,selectedId)?currentSchedules[selectedId]:null,seriesId=selected?.recurrenceSeriesId;
 if(!seriesKey(seriesId)||!record(receipt)||receipt.seriesId!==seriesId||!record(receipt.items)||!record(receipt.slots)||!record(receipt.days))mismatch();
 const count=Object.keys(receipt.items).length;
 const nativeSeries=seriesId.startsWith(FORMAL_SCHEDULE_SERIES_PREFIX);
 if(count<(nativeSeries?2:1)||count>200||Object.keys(receipt.slots).length!==count||Object.keys(receipt.days).length!==count||Object.keys(receipt.slots).some(k=>!slotKeys.has(k))||receipt.slots.s0!==receipt.firstId||(count===1?(receipt.secondId!==''||own(receipt.slots,'s1')):(receipt.slots.s1!==receipt.secondId||receipt.firstId===receipt.secondId)))mismatch();
 const members=[],revisions=Object.fromEntries(slotNames.map(k=>[k,0]));
 for(const [id,entry] of Object.entries(receipt.items)){
  if(!scheduleId(id)||!record(entry)||!slotKeys.has(entry.slot)||!date(entry.date)||receipt.slots[entry.slot]!==id||receipt.days[entry.date]!==id)mismatch();
  if(!own(currentSchedules,id))continue; // server verifies a prior deletion fence
  const row=currentSchedules[id];
  if(!record(row)||row.id!==id||row.recurrenceSeriesId!==seriesId||row.recurrenceDate!==entry.date||!revision(row.revision))mismatch();
  members.push({id,date:entry.date,revision:row.revision});revisions[entry.slot]=row.revision;
 }
 for(const [id,row] of Object.entries(currentSchedules))if(row?.recurrenceSeriesId===seriesId&&!own(receipt.items,id))mismatch();
 members.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 if(members.length!==selection.memberIds.length||Object.keys(selection.fingerprints).length!==members.length||members.some((m,i)=>m.id!==selection.memberIds[i]||!own(selection.fingerprints,m.id)||selection.fingerprints[m.id]?.revision!==m.revision))mismatch();
 const index=members.findIndex(m=>m.id===selectedId);if(index<0)mismatch();
 const targets=deleteScope==='one'?[members[index]]:deleteScope==='following'?members.slice(index):members;
 const room='rooms/'+roomId+'/',patch={};
 for(const m of targets){
  patch[room+'schedules/'+m.id]=null;
  patch[room+'scheduleDeletionV1/'+m.id]={scheduleRevision:m.revision,deletedBy:scope.displayName,deletedAt:now,seriesDeleteId:selectedId};
  Object.assign(patch,scheduleTaskRefPatch(roomId,m.id,currentSchedules[m.id].relatedTaskId??'',''));
 }
 patch[room+'scheduleSeriesDeleteV1/'+selectedId]={seriesId,actorUid:scope.uid,mode:deleteScope,deletedAt:now,revisions};
 const {ref,update}=firebaseModules??{};
 if(typeof ref!=='function'||typeof update!=='function'||!available())throw new Error('write-not-available');
 await update(ref(db),patch);
 if(!available())throw new Error('write-not-available');
 return {committed:true,deletedIds:targets.map(m=>m.id),affectedPaths:Object.keys(patch)};
}

// Read on demand, never subscribe to a receipt collection. Server Rules must
// independently enforce the same account/room boundary and immutability.
export async function readFormalScheduleSeriesReceipt({scope,roomId,seriesId,db,available,firebaseModules}={}){
 if(typeof available!=='function'||!db||!available())throw new Error('write-not-available');
 if(scope?.status!=='bound'||scope.roomId!==roomId||!safeId(roomId)||!safeId(scope.uid)||!['editor','admin'].includes(scope.role))throw new Error('permission-denied');
 if(!seriesKey(seriesId))mismatch();
 const {ref,get}=firebaseModules??{};
 if(typeof ref!=='function'||typeof get!=='function'||!available())throw new Error('write-not-available');
 const collection=seriesId.startsWith(FORMAL_SCHEDULE_SERIES_PREFIX)?'scheduleBatchV1':'scheduleLegacySeriesV1';
 const snapshot=await get(ref(db,'rooms/'+roomId+'/'+collection+'/'+seriesId));
 if(!available())throw new Error('write-not-available');
 const receipt=snapshot?.val();
 if(!record(receipt)||receipt.seriesId!==seriesId)mismatch();
 return receipt;
}
