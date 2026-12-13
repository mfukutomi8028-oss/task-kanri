// Feasibility probe only. Do not deploy its generated rules. The production
// candidate remains unchanged until real emulator and migration review pass.
const and=(...xs)=>'('+xs.join(' && ')+')';
const or=(...xs)=>'('+xs.join(' || ')+')';
const child=(node,key)=>node+".child('"+key+"')";
const at=(node,key)=>node+'.child('+key+')';
const val=(node,key)=>child(node,key)+'.val()';
const safe=expr=>and(expr+'.matches(/^[A-Za-z0-9_-]+$/)',expr+'.length <= 128',expr+" !== '__proto__'",expr+" !== 'constructor'",expr+" !== 'prototype'");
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
 const ordinary=and(empty,'!'+receipt+'.exists()');
 const withBatch=and(safe(batchKey),'!'+original+'.exists()',receipt+'.exists()',val(receipt,'actorUid')+' === auth.uid',val(receipt,'seriesId')+" === newData.child('recurrenceSeriesId').val()",at(child(receipt,'items'),'$scheduleId')+'.exists()',at(child(receipt,'items'),'$scheduleId')+".val() === newData.child('recurrenceDate').val()");
 schedule['.validate']=schedule['.validate'].slice(0,-tail.length)+' && '+or(ordinary,withBatch)+'))';
 const source=sourceAt(beforeSchedules,'newData');
 const sourceAfter=sourceAt(child(roomAfter,'schedules'),'newData');
 const sourceId=val('newData','sourceId'),sourceRev=val('newData','sourceRevision');
 const draft=and(sourceId+" === ''",sourceRev+' === 0');
 const copy=and(safe(sourceId),sourceId+' !== $batchId',source+'.exists()',val(source,'id')+' === '+sourceId,child('newData','sourceRevision')+'.isNumber()',sourceRev+' >= 1',sourceRev+' <= 9007199254740991',sourceRev+' % 1 === 0',val(source,'revision')+' === '+sourceRev,sourceAfter+'.exists()',val(sourceAfter,'revision')+' === '+sourceRev);
 const series=val('newData','seriesId'),first=val('newData','firstId'),second=val('newData','secondId');
 const single=and(series+" === ''",first+' === $batchId',second+" === ''");
 const multiple=and(series+' === $batchId',first+' !== $batchId',safe(second),second+' !== '+first,second+' !== $batchId',at(child('newData','items'),second)+'.exists()');
 const manifest='newData.parent().parent()';
 const targetRoom='newData.parent().parent().parent().parent()';
 const targetSchedules=child(targetRoom,'schedules'),target=at(targetSchedules,'$targetId'),oldTarget=at(beforeSchedules,'$targetId');
 const origin=sourceAt(beforeSchedules,manifest),firstRecord=firstAt(targetSchedules,manifest);
 const same=(record)=>and(...fields.map(key=>val(target,key)+' === '+val(record,key)));
 const link=val(target,'relatedTaskId');
 const validLink=or(link+" === ''",and(safe(link),at(child(roomBefore,'tasks'),link)+'.exists()',at(child(targetRoom,'tasks'),link)+'.exists()'));
 const itemRule=and(safe('$targetId'),"newData.isString()",'newData.getPriority() === null','!'+oldTarget+'.exists()',target+'.exists()',val(target,'id')+' === $targetId',val(target,'revision')+' === 1',val(target,'recurrenceSeriesId')+' === '+val(manifest,'seriesId'),val(target,'recurrenceDate')+' === newData.val()',or(and(val(manifest,'seriesId')+" === ''",'$targetId === $batchId',"newData.val() === ''"),and(val(manifest,'seriesId')+' === $batchId','$targetId !== $batchId',"newData.val().matches(/^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/)")),or(and(val(manifest,'sourceId')+" === ''",link+" === ''",same(firstRecord)),and(val(manifest,'sourceId')+" !== ''",same(origin),validLink)));
 room.scheduleBatchV1={$batchId:{
  '.write':and(editor,safe('$batchId'),'!data.exists()','newData.exists()'),
  '.validate':and("newData.hasChildren(['actorUid','sourceId','sourceRevision','seriesId','firstId','secondId','items'])",'newData.getPriority() === null',"newData.child('actorUid').val() === auth.uid",or(draft,copy),safe(first),at(child('newData','items'),first)+'.exists()',or(single,multiple)),
  actorUid:{'.validate':'newData.getPriority() === null'},sourceId:{'.validate':'newData.isString() && newData.getPriority() === null'},sourceRevision:{'.validate':'newData.isNumber() && newData.getPriority() === null'},seriesId:{'.validate':'newData.isString() && newData.getPriority() === null'},firstId:{'.validate':'newData.isString() && newData.getPriority() === null'},secondId:{'.validate':'newData.isString() && newData.getPriority() === null'},
  items:{'.validate':'newData.hasChildren() && newData.getPriority() === null',$targetId:{'.validate':itemRule}},$other:{'.validate':false}
 }};
 return JSON.stringify(document);
}
