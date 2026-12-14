// A single non-recurring schedule can be deleted without touching its task.
// The immutable fence lets Rules compare the confirmed revision even on null.
import {scheduleTaskRefPatch} from './board-schedule-batch-v1.mjs';
export async function commitFormalScheduleDelete({scope,roomId,id,expectedRevision,currentSchedule,now,db,available,firebaseModules}) {
  if (typeof available !== 'function' || !available() || !db) throw new Error('write-not-available');
  const safeId=value=>typeof value==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
    && !['__proto__','constructor','prototype'].includes(value);
  if (scope?.status!=='bound' || scope.roomId!==roomId || !safeId(roomId)
      || !['editor','admin'].includes(scope.role) || typeof scope.displayName!=='string'
      || !scope.displayName || scope.displayName.length>64) throw new Error('permission-denied');
  if (!safeId(id) || !Number.isSafeInteger(expectedRevision) || expectedRevision<1
      || !currentSchedule || typeof currentSchedule!=='object' || Array.isArray(currentSchedule)
      || currentSchedule.id!==id || currentSchedule.revision!==expectedRevision
      || ['recurrenceSeriesId','recurrenceDate'].some(key=>Object.hasOwn(currentSchedule,key) && currentSchedule[key]!==''))
    throw new Error('revision-or-relation-mismatch');
  if (!Number.isSafeInteger(now) || now<1) throw new Error('invalid-input');
  const schedulePath=`rooms/${roomId}/schedules/${id}`,fencePath=`rooms/${roomId}/scheduleDeletionV1/${id}`;
  const patch={[schedulePath]:null,[fencePath]:{scheduleRevision:expectedRevision,deletedBy:scope.displayName,deletedAt:now},...scheduleTaskRefPatch(roomId,id,currentSchedule.relatedTaskId??'','')};
  const {ref,update}=firebaseModules;
  if (!available()) throw new Error('write-not-available');
  // A rejection or lost acknowledgement never triggers another deletion.
  await update(ref(db),patch);
  if (!available()) throw new Error('write-not-available');
  return {committed:true,affectedPaths:Object.keys(patch)};
}
