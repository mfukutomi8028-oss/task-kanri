// Pure planner for the native-login schedule batch feasibility proof.
// It does not write or authorize data. The caller must submit every path in
// a single SDK update; the proposed server Rules must validate the receipt.
const reserved=new Set(['__proto__','constructor','prototype']);
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!reserved.has(v);
const safeRoom=v=>typeof v==='string'&&v.length>0&&v.length<=60&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v)&&!reserved.has(v);
const safeName=v=>typeof v==='string'&&v.length>0&&v.length<=12&&v===v.normalize('NFKC')&&!/\s/u.test(v);
const nonnegative=v=>Number.isSafeInteger(v)&&v>=0;
const validIso=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const validDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&validIso(v+'T00:00:00.000Z');
const sameFields=['title','assignee','category','location','memo','relatedTaskId'];
const fail=error=>({ok:false,error});

export function planFormalScheduleBatch({scope,source,sourceIsDraft,items}={}){
 if(scope?.status!=='bound'||!['editor','admin'].includes(scope.role)||!safeRoom(scope.roomId)||!safeId(scope.uid)||!safeName(scope.displayName))return fail('forbidden');
 if(typeof sourceIsDraft!=='boolean'||!safeId(source?.id)||!nonnegative(source.revision)||sourceIsDraft!==(source.revision===0)||!validIso(source.startAt)||!validIso(source.endAt)||source.startAt>=source.endAt||sameFields.some(key=>typeof source[key]!=='string')||(source.relatedTaskId!==''&&!safeId(source.relatedTaskId))||(sourceIsDraft&&source.relatedTaskId!==''))return fail('invalid-source');
 if(!Array.isArray(items)||items.length<1||items.length>200)return fail('invalid-batch');
 const multi=items.length>1,seriesId=multi?items[0]?.recurrenceSeriesId:'';
 if(multi&&(!safeId(seriesId)||seriesId===source.id))return fail('invalid-series');
 const ids=new Set(),dates=new Set(),records=[];
 for(const item of items){
  if(!safeId(item?.id)||item.id===source.id||item.id===seriesId||ids.has(item.id)||item.revision!==0||item.recurrenceSeriesId!==seriesId||item.createdBy!==scope.displayName||item.updatedBy!==scope.displayName||!nonnegative(item.createdAt)||!nonnegative(item.updatedAt)||item.updatedAt!==item.createdAt||sameFields.some(key=>item[key]!==source[key])||!validIso(item.startAt)||!validIso(item.endAt)||Date.parse(item.endAt)-Date.parse(item.startAt)!==Math.max(60000,Date.parse(source.endAt)-Date.parse(source.startAt)))return fail('invalid-item');
  if(multi?(!validDay(item.recurrenceDate)||dates.has(item.recurrenceDate)):item.recurrenceDate!=='')return fail('invalid-date');
  ids.add(item.id);dates.add(item.recurrenceDate);
  records.push({...structuredClone(item),revision:1});
 }
 const createdIds=[...ids],batchId=seriesId||createdIds[0],room='rooms/'+scope.roomId+'/';
 const receipt={actorUid:scope.uid,sourceId:sourceIsDraft?'':source.id,sourceRevision:source.revision,seriesId,firstId:createdIds[0],secondId:createdIds[1]||'',items:Object.fromEntries(records.map(item=>[item.id,item.recurrenceDate]))};
 const patch=Object.fromEntries(records.map(item=>[room+'schedules/'+item.id,item]));
 patch[room+'scheduleBatchV1/'+batchId]=receipt;
 return {ok:true,patch,createdIds,batchId};
}
