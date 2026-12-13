// Isolated series-deletion feasibility proof, never a deployable Rules file.
// Build on the previously verified batch receipt. Each original slot is
// witnessed, including unallocated slots and earlier deleted occurrences.
import {deriveScheduleBatchProbeRules} from './native-login-schedule-batch-rules-probe-v1.mjs';
import {FORMAL_SCHEDULE_SERIES_PREFIX} from '../board-schedule-batch-v1.mjs';
const and=(...xs)=>'('+xs.join(' && ')+')';
const or=(...xs)=>'('+xs.join(' || ')+')';
const child=(node,key)=>node+".child('"+key+"')";
const at=(node,key)=>node+'.child('+key+')';
const val=(node,key)=>child(node,key)+'.val()';
const safe=expr=>and(expr+'.matches(/^[A-Za-z0-9_-]+$/)',expr+'.length <= 128',expr+" !== '__proto__'",expr+" !== 'constructor'",expr+" !== 'prototype'");
const reservedSeries=expr=>expr+'.matches(/^'+FORMAL_SCHEDULE_SERIES_PREFIX+'.*$/)';
const newSeries=expr=>and(safe(expr),expr+'.matches(/^'+FORMAL_SCHEDULE_SERIES_PREFIX+'[A-Za-z0-9_-]+$/)');
const legacySeries=expr=>and(safe(expr),'!'+reservedSeries(expr));
const series=expr=>or(newSeries(expr),legacySeries(expr));
const int=(expr,min)=>and(expr+'.isNumber()',expr+'.val() >= '+min,expr+'.val() <= 9007199254740991',expr+'.val() % 1 === 0');
const slot=expr=>expr+'.matches(/^s(0|[1-9][0-9]?|1[0-9]{2})$/)';
const before="root.child('rooms').child($roomId)";
const schedules=room=>child(room,'schedules');
const fences=room=>child(room,'scheduleDeletionV1');
const commands=room=>child(room,'scheduleSeriesDeleteV1');
const slotNames=Array.from({length:200},(_,i)=>'s'+i);
const readReceipt=seriesId=>at(at(before,'('+reservedSeries(seriesId)+" ? 'scheduleBatchV1' : 'scheduleLegacySeriesV1')"),seriesId);
const member=(receipt,id)=>at(child(receipt,'items'),id);
const actor="root.child('boardAccessV1').child($roomId).child(auth.uid).child('displayName').val()";
const ordinary=row=>and(or("!"+child(row,'recurrenceSeriesId')+'.exists()',val(row,'recurrenceSeriesId')+" === ''"),or("!"+child(row,'recurrenceDate')+'.exists()',val(row,'recurrenceDate')+" === ''"));
function replaceOnce(s,old,next){
 if(s.split(old).length!==2)throw Error('Series deletion proof anchor changed');
 return s.replace(old,()=>next);
}
function targetMode(op,id,memberDate,selectedDate,selectedId){
 return or(val(op,'mode')+" === 'all'",id+' === '+selectedId,and(val(op,'mode')+" === 'following'",memberDate+' >= '+selectedDate));
}

export function deriveScheduleSeriesDeleteProbeRules(baseJson){
 const document=JSON.parse(deriveScheduleBatchProbeRules(baseJson)),room=document.rules.rooms.$roomId;
 const schedule=room.schedules.$scheduleId,fence=room.scheduleDeletionV1.$scheduleId;
 if(room.scheduleSeriesDeleteV1||room.scheduleLegacySeriesV1)throw Error('Series deletion probe already present');
 const anchor=' && ($scheduleId.matches(',index=schedule['.write'].indexOf(anchor);
 if(index<0||schedule['.write'].split(anchor).length!==2)throw Error('Authorization anchor changed');
 const editor=schedule['.write'].slice(0,index);
 // Read only an exact series on demand. The legacy inventory is initialized
 // exclusively by trusted migration; no client can modify any member.
 room.scheduleBatchV1.$batchId['.read']=and(editor,newSeries('$batchId'),"data.child('seriesId').val() === $batchId");
 room.scheduleLegacySeriesV1={'.write':false,$legacyId:{'.read':and(editor,legacySeries('$legacyId'),"data.child('seriesId').val() === $legacyId")}};
 // Both the deleted record and its new immutable fence point to the same
 // fresh operation. Its separate validation proves the entire selected set.
 function linkedOperation(row,roomAfter,newFence){
  const seriesId=val(row,'recurrenceSeriesId'),receipt=readReceipt(seriesId);
  const opId=val(newFence,'seriesDeleteId'),op=at(commands(roomAfter),opId);
  const entry=member(receipt,'$scheduleId');
  return and(series(seriesId),val(receipt,'seriesId')+' === '+seriesId,entry+'.exists()',val(entry,'date')+' === '+val(row,'recurrenceDate'),safe(opId),'!'+at(commands(before),opId)+'.exists()',op+'.exists()',val(op,'actorUid')+' === auth.uid',val(op,'seriesId')+' === '+seriesId,val(op,'deletedAt')+' === '+val(newFence,'deletedAt'),at(child(op,'revisions'),val(entry,'slot'))+'.val() === '+val(row,'revision'));
 }
 const after='newData.parent().parent()';
 const newFence=at(fences(after),'$scheduleId'),oldRow=at(schedules(before),'$scheduleId');
 const rawOrdinary=row=>"(!"+child(row,'recurrenceSeriesId')+".exists() || "+val(row,'recurrenceSeriesId')+" === '') && (!"+child(row,'recurrenceDate')+".exists() || "+val(row,'recurrenceDate')+" === '')";
 schedule['.write']=replaceOnce(schedule['.write'],rawOrdinary('data'),or(ordinary('data'),linkedOperation('data',after,newFence)));
 fence['.write']=replaceOnce(fence['.write'],rawOrdinary(oldRow),or(and(ordinary(oldRow),'!'+child('newData','seriesDeleteId')+'.exists()'),linkedOperation(oldRow,after,'newData')));
 fence.seriesDeleteId={'.validate':and('newData.isString()',safe('newData.val()'),'newData.getPriority() === null')};

 const seriesId=val('newData','seriesId'),receipt=readReceipt(seriesId);
 const selected=at(schedules(before),'$operationId'),selectedEntry=member(receipt,'$operationId');
 const mode=val('newData','mode');
 const op='newData.parent().parent()',roomAfter='newData.parent().parent().parent().parent()';
 const originalReceipt=readReceipt(val(op,'seriesId')),id=at(child(originalReceipt,'slots'),'$slot')+'.val()';
 const entry=member(originalReceipt,id),row=at(schedules(before),id),rowAfter=at(schedules(roomAfter),id);
 const oldFence=at(fences(before),id),nextFence=at(fences(roomAfter),id);
 const selectedDate=val(member(originalReceipt,'$operationId'),'date');
 const shouldDelete=targetMode(op,id,val(entry,'date'),selectedDate,'$operationId');
 const deleted=and('!'+rowAfter+'.exists()','!'+oldFence+'.exists()',nextFence+'.exists()',val(nextFence,'seriesDeleteId')+' === $operationId',val(nextFence,'scheduleRevision')+' === newData.val()',val(nextFence,'deletedAt')+' === '+val(op,'deletedAt'),val(nextFence,'deletedBy')+' === '+actor);
 const retained=and(rowAfter+'.exists()',val(rowAfter,'revision')+' === newData.val()','!'+oldFence+'.exists()','!'+nextFence+'.exists()');
 const priorDeleted=and('!'+row+'.exists()','newData.val() === 0',oldFence+'.exists()','!'+rowAfter+'.exists()');
 const live=and(row+'.exists()',val(row,'id')+' === '+id,val(row,'recurrenceSeriesId')+' === '+val(op,'seriesId'),val(row,'recurrenceDate')+' === '+val(entry,'date'),int(child(row,'revision'),1),val(row,'revision')+' === newData.val()',or(and(shouldDelete,deleted),and('!'+shouldDelete,retained)));
 const allocated=and(safe(id),entry+'.exists()',val(entry,'slot')+' === $slot',or(priorDeleted,live));
 const slotExists=at(child(originalReceipt,'slots'),'$slot')+'.exists()';
 const witness=and(slot('$slot'),int('newData',0),'newData.getPriority() === null',or(and('!'+slotExists,'newData.val() === 0'),and(slotExists,allocated)));
 room.scheduleSeriesDeleteV1={$operationId:{
  '.write':and(editor,safe('$operationId'),'!data.exists()','newData.exists()'),
  '.validate':and("newData.hasChildren(['seriesId','actorUid','mode','deletedAt','revisions'])",'newData.getPriority() === null',series(seriesId),val(receipt,'seriesId')+' === '+seriesId,val('newData','actorUid')+' === auth.uid',or(mode+" === 'one'",mode+" === 'following'",mode+" === 'all'"),int(child('newData','deletedAt'),1),selected+'.exists()',val(selected,'id')+' === $operationId',val(selected,'recurrenceSeriesId')+' === '+seriesId,selectedEntry+'.exists()',val(selected,'recurrenceDate')+' === '+val(selectedEntry,'date'),'!'+at(schedules(after),'$operationId')+'.exists()'),
  seriesId:{'.validate':'newData.isString() && newData.getPriority() === null'},
  actorUid:{'.validate':'newData.isString() && newData.getPriority() === null'},
  mode:{'.validate':'newData.isString() && newData.getPriority() === null'},
  deletedAt:{'.validate':'newData.getPriority() === null'},
  revisions:{'.validate':"newData.hasChildren(["+slotNames.map(k=>"'"+k+"'").join(',')+"]) && newData.getPriority() === null",$slot:{'.validate':witness}},
  $other:{'.validate':false}
 }};
 return JSON.stringify(document);
}
