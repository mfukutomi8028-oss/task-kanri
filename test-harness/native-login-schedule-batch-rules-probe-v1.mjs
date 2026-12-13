// Feasibility probe only. Do not deploy its generated rules. The production
// candidate remains unchanged until real emulator and migration review pass.
import {FORMAL_SCHEDULE_SERIES_PREFIX} from '../board-schedule-batch-v1.mjs';
const and=(...xs)=>'('+xs.join(' && ')+')';
const or=(...xs)=>'('+xs.join(' || ')+')';
const child=(node,key)=>node+".child('"+key+"')";
const at=(node,key)=>node+'.child('+key+')';
const val=(node,key)=>child(node,key)+'.val()';
const safe=expr=>and(expr+'.matches(/^[A-Za-z0-9_-]+$/)',expr+'.length <= 128',expr+" !== '__proto__'",expr+" !== 'constructor'",expr+" !== 'prototype'");
const reserved=expr=>expr+'.matches(/^'+FORMAL_SCHEDULE_SERIES_PREFIX+'.*$/)';
const newSeries=expr=>and(safe(expr),expr+'.matches(/^'+FORMAL_SCHEDULE_SERIES_PREFIX+'[A-Za-z0-9_-]+$/)');
const slot=expr=>expr+'.matches(/^s(0|[1-9][0-9]?|1[0-9]{2})$/)';
const day=expr=>expr+'.matches(/^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/)';
const dayKey=expr=>"("+expr+" === '' ? 'single' : "+expr+")";
const fields=['title','assignee','category','location','memo','relatedTaskId'];
const roomBefore="root.child('rooms').child($roomId)";
const beforeSchedules=child(roomBefore,'schedules');
const beforeReceipts=child(roomBefore,'scheduleBatchV1');
const sourceAt=(schedules,receipt)=>at(schedules,val(receipt,'sourceId'));
const firstAt=(schedules,receipt)=>at(schedules,val(receipt,'firstId'));

export function deriveScheduleBatchProbeRules(baseJson){
 const document=JSON.parse(baseJson),room=document.rules.rooms.$roomId,schedule=room.schedules.$scheduleId;
 if(room.scheduleBatchV1)throw Error('Batch probe already present');
 const writeAnchor=' && ($scheduleId.matches(';const pos=schedule['.write'].indexOf(writeAnchor);
 if(pos<0||schedule['.write'].split(writeAnchor).length!==2)throw Error('Schedule authorization anchor changed');
 const editor=schedule['.write'].slice(0,pos);
 const empty="newData.child('relatedTaskId').val() === '' && newData.child('recurrenceSeriesId').val() === '' && newData.child('recurrenceDate').val() === ''";
 const tail=' && '+empty+'))';
 if(!schedule['.validate'].endsWith(tail))throw Error('Schedule create validation anchor changed');
 const roomAfter='newData.parent().parent()';
 const batchKey="(newData.child('recurrenceSeriesId').val() === '' ? $scheduleId : newData.child('recurrenceSeriesId').val())";
 const receipt=at(child(roomAfter,'scheduleBatchV1'),batchKey);
 const original=at(beforeReceipts,batchKey);
 const ordinary=and(empty,'!'+receipt+'.exists()','!'+reserved('$scheduleId'));
 const withBatch=and(safe(batchKey),'!'+reserved('$scheduleId'),'!'+original+'.exists()',receipt+'.exists()',val(receipt,'actorUid')+' === auth.uid',val(receipt,'seriesId')+" === newData.child('recurrenceSeriesId').val()",at(child(receipt,'items'),'$scheduleId')+'.exists()',val(at(child(receipt,'items'),'$scheduleId'),'date')+" === newData.child('recurrenceDate').val()");
 schedule['.validate']=schedule['.validate'].slice(0,-tail.length)+' && '+or(ordinary,withBatch)+'))';
 const source=sourceAt(beforeSchedules,'newData');
 const sourceAfter=sourceAt(child(roomAfter,'schedules'),'newData');
 const sourceId=val('newData','sourceId'),sourceRev=val('newData','sourceRevision');
 const draft=and(sourceId+" === ''",sourceRev+' === 0');
 const copy=and(safe(sourceId),sourceId+' !== $batchId',source+'.exists()',val(source,'id')+' === '+sourceId,child('newData','sourceRevision')+'.isNumber()',sourceRev+' >= 1',sourceRev+' <= 9007199254740991',sourceRev+' % 1 === 0',val(source,'revision')+' === '+sourceRev,sourceAfter+'.exists()',val(sourceAfter,'revision')+' === '+sourceRev);
 const series=val('newData','seriesId'),first=val('newData','firstId'),second=val('newData','secondId');
 const single=and(series+" === ''",first+' === $batchId',second+" === ''",val(child('newData','slots'),'s0')+' === '+first);
 const multiple=and(newSeries(series),series+' === $batchId',val(child('newData','slots'),'s0')+' === '+first,val(child('newData','slots'),'s1')+' === '+second,first+' !== $batchId',safe(second),second+' !== '+first,second+' !== $batchId',at(child('newData','items'),second)+'.exists()');
 const manifest='newData.parent().parent()';
 const targetRoom='newData.parent().parent().parent().parent()';
 const targetSchedules=child(targetRoom,'schedules'),target=at(targetSchedules,'$targetId'),oldTarget=at(beforeSchedules,'$targetId');
 const origin=sourceAt(beforeSchedules,manifest),firstRecord=firstAt(targetSchedules,manifest);
 const same=(record)=>and(...fields.map(key=>val(target,key)+' === '+val(record,key)));
 const link=val(target,'relatedTaskId');
 const validLink=or(link+" === ''",and(safe(link),at(child(roomBefore,'tasks'),link)+'.exists()',at(child(targetRoom,'tasks'),link)+'.exists()'));
 // Each declared target has exactly one slot and one date key. Reciprocal
 // validation of all three maps bounds each batch to 200 distinct targets
 // and prevents duplicate recurrence labels without counting children.
 const itemDate=val('newData','date'),itemSlot=val('newData','slot');
 const itemRule=and(safe('$targetId'),'!'+reserved('$targetId'),"newData.hasChildren(['slot','date'])",'newData.getPriority() === null',slot(itemSlot),at(child(manifest,'slots'),itemSlot)+'.val() === $targetId',at(child(manifest,'days'),dayKey(itemDate))+'.val() === $targetId','!'+oldTarget+'.exists()',target+'.exists()',val(target,'id')+' === $targetId',val(target,'revision')+' === 1',val(target,'recurrenceSeriesId')+' === '+val(manifest,'seriesId'),val(target,'recurrenceDate')+' === '+itemDate,or(and(val(manifest,'seriesId')+" === ''",'$targetId === $batchId',itemDate+" === ''",itemSlot+" === 's0'"),and(val(manifest,'seriesId')+' === $batchId','$targetId !== $batchId',day(itemDate))),or(and(val(manifest,'sourceId')+" === ''",link+" === ''",same(firstRecord)),and(val(manifest,'sourceId')+" !== ''",same(origin),validLink)));
 const reverseItem=at(child(manifest,'items'),'newData.val()');
 const slotRule=and(slot('$slot'),'newData.isString()',safe('newData.val()'),'newData.getPriority() === null',reverseItem+'.exists()',val(reverseItem,'slot')+' === $slot');
 const dayRule=and(or("$day === 'single'",day('$day')),'newData.isString()',safe('newData.val()'),'newData.getPriority() === null',reverseItem+'.exists()',dayKey(val(reverseItem,'date'))+' === $day');
 room.scheduleBatchV1={$batchId:{
  '.write':and(editor,safe('$batchId'),'!data.exists()','newData.exists()'),
  '.validate':and("newData.hasChildren(['actorUid','sourceId','sourceRevision','seriesId','firstId','secondId','items','slots','days'])",'newData.getPriority() === null',"newData.child('actorUid').val() === auth.uid",or(draft,copy),safe(first),at(child('newData','items'),first)+'.exists()',or(single,multiple)),
  actorUid:{'.validate':'newData.getPriority() === null'},sourceId:{'.validate':'newData.isString() && newData.getPriority() === null'},sourceRevision:{'.validate':'newData.isNumber() && newData.getPriority() === null'},seriesId:{'.validate':'newData.isString() && newData.getPriority() === null'},firstId:{'.validate':'newData.isString() && newData.getPriority() === null'},secondId:{'.validate':'newData.isString() && newData.getPriority() === null'},
  items:{'.validate':'newData.hasChildren() && newData.getPriority() === null',$targetId:{'.validate':itemRule,slot:{'.validate':'newData.isString() && newData.getPriority() === null'},date:{'.validate':'newData.isString() && newData.getPriority() === null'},$other:{'.validate':false}}},
  slots:{'.validate':'newData.hasChildren() && newData.getPriority() === null',$slot:{'.validate':slotRule}},
  days:{'.validate':'newData.hasChildren() && newData.getPriority() === null',$day:{'.validate':dayRule}},$other:{'.validate':false}
 }};
 return JSON.stringify(document);
}
