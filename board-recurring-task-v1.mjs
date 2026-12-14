// Scoped planner/writer for completing a recurring task and creating its successor.
// The existing recurrence engine chooses the next date and builds the two records.
// Rules must independently authorize every leaf, revision and relationship.
const own=(o,k)=>Object.hasOwn(o,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const reserved=new Set(['__proto__','constructor','prototype']);
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!reserved.has(v);
const safeRoom=v=>typeof v==='string'&&v.length>0&&v.length<=60&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v)&&!reserved.has(v);
const safeName=v=>typeof v==='string'&&v.length>0&&v.length<=12&&v===v.normalize('NFKC')&&!/\s/u.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const positive=v=>integer(v)&&v>0;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString().slice(0,10)===v;
const COMPLETE='\u5b8c\u4e86';
const modes=new Set(['dates','daily','weekdays','weekly','monthlyDay','monthlyNth','monthEnd','lastWeekday','yearly']);
const empty=v=>v===undefined||v==='';
const relation=(row,key)=>row[key]??'';
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':record(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
const fail=error=>({ok:false,error});

export function planFormalRecurringCompletion({scope,roomId,currentParent,completedParent,child,startChange}={}){
 if(scope?.status!=='bound'||scope.roomId!==roomId||!safeRoom(roomId)||!safeId(scope.uid)||!safeName(scope.displayName)||!['editor','admin'].includes(scope.role))return fail('permission-denied');
 const p=currentParent,n=completedParent,c=child;
 if(![p,n,c].every(record)||!safeId(p.id)||n.id!==p.id||!safeId(c.id)||c.id===p.id||!positive(p.revision)||p.revision===Number.MAX_SAFE_INTEGER||n.revision!==p.revision+1||c.revision!==1)return fail('revision-or-relation-mismatch');
 if(p.status===COMPLETE||n.status!==COMPLETE||typeof c.status!=='string'||!c.status||c.status===COMPLETE||!empty(p.nextRecurringTaskId)||n.nextRecurringTaskId!==c.id||!empty(c.nextRecurringTaskId))return fail('revision-or-relation-mismatch');
 if(n.updatedBy!==scope.displayName||c.updatedBy!==scope.displayName||c.createdBy!==scope.displayName||!positive(n.updatedAt)||!positive(n.completedAt)||!positive(c.createdAt)||c.updatedAt!==c.createdAt||c.completedAt!==0)return fail('invalid-input');
 if(['createdBy','createdAt'].some(k=>own(p,k)&&n[k]!==p[k])||['knowledgeId','recurringParentId','operationId','duplicateOf'].some(k=>typeof relation(p,k)!=='string'||relation(p,k)!==relation(n,k))||!empty(p.duplicateOf)||!empty(c.duplicateOf)||!empty(c.knowledgeId)||c.recurringParentId!==p.id||c.operationId!==c.id)return fail('revision-or-relation-mismatch');
 const pr=p.recurrenceRule,nr=n.recurrenceRule,cr=c.recurrenceRule;
 if(!modes.has(p.recurrence)||n.recurrence!==p.recurrence||c.recurrence!==p.recurrence||![pr,nr,cr].every(record))return fail('invalid-input');
 const series=pr.seriesId||p.id;
 if(!safeId(series)||!(empty(pr.seriesId)||safeId(pr.seriesId))||(nr.seriesId||p.id)!==series||cr.seriesId!==series||c.id!=='rec-'+series+'-'+cr.occurrenceDate)return fail('revision-or-relation-mismatch');
 // Keep the existing parent's explicit/implicit identity unchanged on disk.
 // Every new successor carries the stable explicit series ID.
 const previous=pr.generatedCount??0,generated=previous+1;
 if(!integer(previous)||!positive(generated)||nr.generatedCount!==generated||cr.generatedCount!==generated||!date(cr.occurrenceDate)||!date(nr.anchorDate)||cr.occurrenceDate<nr.anchorDate||(!empty(pr.occurrenceDate)&&(!date(pr.occurrenceDate)||cr.occurrenceDate<=pr.occurrenceDate)))return fail('invalid-input');
 if((nr.occurrenceDate??'')!==(pr.occurrenceDate??''))return fail('revision-or-relation-mismatch');
 const {occurrenceDate:nextDate,...childRule}=cr;
 const {occurrenceDate:parentDate,...parentRule}=nr;
 if(stable(childRule)!==stable({...parentRule,seriesId:series}))return fail('invalid-input');
 if(nr.endMode==='count'){
  if(!positive(nr.count)||nr.count>200||generated>nr.count)return fail('series-ended');
 }else if(nr.endMode==='date'){
  if(!date(nr.endDate)||nextDate>nr.endDate)return fail('series-ended');
 }else if(nr.endMode==='dates'){
  if(p.recurrence!=='dates'||!Array.isArray(nr.selectedDates)||!nr.selectedDates.includes(nextDate))return fail('series-ended');
 }else if(nr.endMode!=='unlimited')return fail('invalid-input');
 const parent=structuredClone(n),successor=structuredClone(c);
 parent.recurrenceRule.seriesId=pr.seriesId??'';
 const prefix='rooms/'+roomId+'/',edge=(target,source,kind)=>prefix+'taskRefsV1/'+target+'/tasks/'+source+'/'+kind;
 const patch={
  [prefix+'tasks/'+p.id]:parent,
  [prefix+'tasks/'+c.id]:successor,
  [edge(c.id,p.id,'nextRecurringTaskId')]:true,
  [edge(p.id,c.id,'recurringParentId')]:true,
  [edge(series,c.id,'recurrenceSeriesId')]:true
 };
 // A form may also change the parent's start date. Capture its independent
 // revision from the existing start-date owner; never write an inferred date.
 if(startChange!==undefined){
  if(!record(startChange))return fail('invalid-input');
  const {currentStart,expectedRevision,date:nextStart,now}=startChange;
  if(!integer(expectedRevision)||expectedRevision===Number.MAX_SAFE_INTEGER||!positive(now)||
   (currentStart===null?expectedRevision!==0:!record(currentStart)||!positive(currentStart.revision)||currentStart.revision!==expectedRevision))return fail('revision-or-relation-mismatch');
  const previousStart=currentStart===null?(p.recurringParentId?(pr.occurrenceDate??''):''):currentStart.date;
  const due=n.dueDate??'';
  if(![previousStart,nextStart,due].every(value=>value===''||date(value))||(nextStart&&due&&nextStart>due))return fail('invalid-input');
  if(nextStart!==previousStart)patch[prefix+'taskStarts/'+p.id]={date:nextStart,revision:expectedRevision+1,updatedAt:now,updatedBy:scope.displayName};
 }
 return {ok:true,createdId:c.id,patch};
}

// The caller supplies the existing operation lock and current subscribed base.
// No extra listener, read, retry or optimistic replacement of newer snapshots.
export async function commitFormalRecurringCompletion({db,available,firebaseModules,...intent}={}){
 if(!db||typeof available!=='function'||!available())throw Error('write-not-available');
 const result=planFormalRecurringCompletion(intent);
 if(!result.ok)throw Error(result.error);
 const {ref,update}=firebaseModules??{};
 if(typeof ref!=='function'||typeof update!=='function'||!available())throw Error('write-not-available');
 await update(ref(db),result.patch);
 if(!available())throw Error('write-not-available');
 return {committed:true,createdId:result.createdId,affectedPaths:Object.keys(result.patch),mutationKind:'recurring-completion'};
}
