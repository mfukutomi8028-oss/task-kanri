import test from 'node:test';
import assert from 'node:assert/strict';
import * as recurring from '../board-recurring-task-v1.mjs';

const scope={status:'bound',roomId:'room-a',uid:'alice',role:'editor',displayName:'Alice'};
const room='rooms/room-a/',now=500;
function fixture({implicit=false,descendant=false}={}){
 const id=descendant?'rec-root-2026-12-14':'root';
 const childId='rec-root-2026-12-21';
 const rule={interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'2026-12-07',occurrenceDate:'2026-12-14',seriesId:implicit?'':'root',endMode:'count',count:4,endDate:'',generatedCount:descendant?1:0};
 const currentParent={id,title:'Weekly task',status:'Open',revision:2,recurrence:'weekly',recurrenceRule:rule,nextRecurringTaskId:'',recurringParentId:descendant?'root':'',operationId:descendant?id:'',knowledgeId:'guide',createdBy:'Bob',createdAt:10,updatedBy:'Bob',updatedAt:20,completedAt:0,dueDate:'2026-12-14'};
 const completedParent={...currentParent,status:'\u5b8c\u4e86',revision:3,nextRecurringTaskId:childId,updatedBy:'Alice',updatedAt:now,completedAt:now,recurrenceRule:{...rule,seriesId:'root',generatedCount:rule.generatedCount+1}};
 const child={...completedParent,id:childId,revision:1,status:'Open',recurringParentId:id,operationId:childId,nextRecurringTaskId:'',knowledgeId:'',createdBy:'Alice',createdAt:now,updatedAt:now,completedAt:0,dueDate:'2026-12-21',recurrenceRule:{...completedParent.recurrenceRule,occurrenceDate:'2026-12-21'}};
 return {scope,roomId:'room-a',currentParent,completedParent,child};
}
const plan=input=>recurring.planFormalRecurringCompletion(input);
const expected=input=>{
 const {currentParent:p,completedParent:n,child:c}=input;
 return {[room+'tasks/'+p.id]:{...n,recurrenceRule:{...n.recurrenceRule,seriesId:p.recurrenceRule.seriesId}},[room+'tasks/'+c.id]:c,[room+'taskRefsV1/'+c.id+'/tasks/'+p.id+'/nextRecurringTaskId']:true,[room+'taskRefsV1/'+p.id+'/tasks/'+c.id+'/recurringParentId']:true,[room+'taskRefsV1/root/tasks/'+c.id+'/recurrenceSeriesId']:true};
};
test('completion creates exactly two records and three relationship edges in one patch',()=>{
 for(const options of [{},{implicit:true},{descendant:true}]){
  const input=fixture(options),before=structuredClone(input),result=plan(input);
  assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(result.patch,expected(input));
  assert.equal(result.createdId,input.child.id);assert.deepEqual(input,before);
 }
});
test('rejects stale revisions, existing successors and changes to protected identities',()=>{
 for(const mutate of [x=>{x.currentParent.revision++;},x=>{x.currentParent.nextRecurringTaskId='already';},x=>{x.currentParent.status='\u5b8c\u4e86';},x=>{x.completedParent.knowledgeId='changed';},x=>{x.completedParent.createdBy='Alice';},x=>{x.completedParent.recurringParentId='other';},x=>{x.completedParent.duplicateOf='other';},x=>{x.completedParent.recurrenceRule.seriesId='other';},x=>{x.child.recurringParentId='other';},x=>{x.child.operationId='wrong';},x=>{x.child.knowledgeId='guide';},x=>{x.child.revision=2;},x=>{x.child.duplicateOf='root';},x=>{x.child.id='wrong';}]){
  const input=fixture();mutate(input);const result=plan(input);assert.equal(result.ok,false);assert.equal(result.patch,undefined);
 }
});
test('rejects invalid occurrence dates, counters and ended series',()=>{
 for(const mutate of [x=>{x.child.recurrenceRule.occurrenceDate='2026-02-30';},x=>{x.child.recurrenceRule.occurrenceDate='2026-12-07';},x=>{x.child.recurrenceRule.generatedCount=4;},x=>{x.completedParent.recurrenceRule.generatedCount=3;},x=>{x.currentParent.recurrenceRule.generatedCount=4;},x=>{x.completedParent.recurrenceRule.endMode='date';x.completedParent.recurrenceRule.endDate='2026-12-20';x.child.recurrenceRule.endMode='date';x.child.recurrenceRule.endDate='2026-12-20';},x=>{x.child.recurrenceRule.interval=2;}]){
  const input=fixture();mutate(input);assert.equal(plan(input).ok,false);
 }
});
test('rejects unauthorized or malformed scope before dispatch',async()=>{
 for(const overrides of [{scope:{...scope,role:'viewer'}},{scope:{...scope,roomId:'room-b'}},{scope:{...scope,uid:'bad/id'}},{roomId:'bad/path'}]){
  const input={...fixture(),...overrides};assert.equal(plan(input).ok,false);
  let writes=0;await assert.rejects(recurring.commitFormalRecurringCompletion({...input,db:{},available:()=>true,firebaseModules:{ref:()=>'',update:async()=>{writes++;}}}));assert.equal(writes,0);
 }
});
test('writer submits one atomic patch, never retries, and reports only an active acknowledgement',async()=>{
 const input=fixture(),writes=[],db={};let active=true;
 const api={ref:target=>{assert.equal(target,db);return 'root';},update:async(path,patch)=>{assert.equal(path,'root');writes.push(structuredClone(patch));}};
 const args={...input,db,available:()=>active,firebaseModules:api};
 const result=await recurring.commitFormalRecurringCompletion(args);
 assert.deepEqual(writes,[expected(input)]);assert.equal(result.committed,true);assert.equal(result.createdId,input.child.id);assert.deepEqual(result.affectedPaths,Object.keys(expected(input)));
 active=false;await assert.rejects(recurring.commitFormalRecurringCompletion(args),/write-not-available/);assert.equal(writes.length,1);
 active=true;await assert.rejects(recurring.commitFormalRecurringCompletion({...args,firebaseModules:{...api,update:async(path,patch)=>{writes.push(patch);throw Error('permission-denied');}}}),/permission-denied/);assert.equal(writes.length,2);
 await assert.rejects(recurring.commitFormalRecurringCompletion({...args,firebaseModules:{...api,update:async(path,patch)=>{writes.push(patch);active=false;}}}),/write-not-available/);assert.equal(writes.length,3);
});

test('recurring completion start change joins the two tasks and three edges in one update',async()=>{
 const input=fixture(),currentStart={date:'2026-12-10',revision:2,updatedAt:20,updatedBy:'Bob'};
 const startChange={currentStart,expectedRevision:2,date:'2026-12-11',now};
 const result=plan({...input,startChange});
 assert.equal(result.ok,true,JSON.stringify(result));
 const want={...expected(input),[room+'taskStarts/root']:{date:'2026-12-11',revision:3,updatedAt:now,updatedBy:'Alice'}};
 assert.deepEqual(result.patch,want);
 const writes=[];
 const committed=await recurring.commitFormalRecurringCompletion({...input,startChange,db:{},available:()=>true,firebaseModules:{ref:()=>'',update:async(path,patch)=>writes.push(patch)}});
 assert.equal(committed.committed,true);assert.deepEqual(writes,[want]);
});
test('recurring completion start change preserves existing and inferred dates when unchanged',()=>{
 for(const [input,currentStart,expectedRevision,date] of [[fixture(),{date:'2026-12-10',revision:2},2,'2026-12-10'],[fixture({descendant:true}),null,0,'2026-12-14'],[fixture(),null,0,'']]){
  const result=plan({...input,startChange:{currentStart,expectedRevision,date,now}});
  assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(result.patch,expected(input));
 }
 const input=fixture(),result=plan({...input,startChange:{currentStart:null,expectedRevision:0,date:'2026-12-10',now}});
 assert.equal(result.ok,true);assert.deepEqual(result.patch[room+'taskStarts/root'],{date:'2026-12-10',revision:1,updatedAt:now,updatedBy:'Alice'});
});
test('recurring completion start change rejects stale revisions and invalid dates before writing',async()=>{
 const input=fixture(),base={date:'2026-12-10',revision:2},writes=[];
 for(const startChange of [null,{currentStart:base,expectedRevision:1,date:'2026-12-11',now},{currentStart:null,expectedRevision:1,date:'2026-12-11',now},{currentStart:base,expectedRevision:2,date:'2026-12-15',now},{currentStart:base,expectedRevision:2,date:'2026-02-30',now},{currentStart:base,expectedRevision:2,date:'2026-12-11',now:0},{currentStart:{date:'bad',revision:2},expectedRevision:2,date:'2026-12-11',now}]){
  assert.equal(plan({...input,startChange}).ok,false);
  await assert.rejects(recurring.commitFormalRecurringCompletion({...input,startChange,db:{},available:()=>true,firebaseModules:{ref:()=>'',update:async(path,patch)=>writes.push(patch)}}));
 }
 assert.deepEqual(writes,[]);
});

// Exercise the formal branch of the existing shared Classic/Origin caller.
// The calendar engine is represented by a previously computed two-record plan;
// the new writer and its validation/patch logic execute without substitutes.
import {readFileSync} from 'node:fs';
function recurringRoute(input=fixture(),options={}){
 const writes=[],ordinary=[],plans=[];const db={};const state={db,connectionMode:'remote-online',collectionState:{tasks:'ready',formalWrites:options.ready===false?'blocked':'ready'},deleteBaseRoot:{tasks:{[input.currentParent.id]:input.currentParent}}};
 if(options.remoteRevision)state.deleteBaseRoot.tasks[input.currentParent.id]={...input.currentParent,revision:options.remoteRevision};
 if(options.existingChild)state.deleteBaseRoot.tasks[input.child.id]=input.child;
 const currentStart={date:'2026-12-10',revision:2,updatedAt:20,updatedBy:'Bob'};
 const dependencies={accountScope:input.scope,ROOM_ID:input.roomId,state,isolatedFormalWritePreview:options.preview!==false,boardScopeCurrent:()=>options.current!==false,
  isCompletedStatus:status=>status==='\u5b8c\u4e86',
  window:{WorkBoardOriginStartBridge:{readFormalBase:()=>options.missingStart?null:{record:currentStart,revision:2,date:currentStart.date}}},
  applyTaskDraft:(records,base,intent)=>{
   plans.push(records);const p=records[base.id];assert.equal(p.id,base.id);
   if(options.ended)return {records:{[base.id]:{...input.completedParent,nextRecurringTaskId:'',recurrenceRule:{...input.currentParent.recurrenceRule}}},recurring:null};
   return {records:{[base.id]:input.completedParent,[input.child.id]:input.child},recurring:{id:input.child.id}};
  },
  executeWrite:async(kind,id,writer)=>{try{return {ok:true,...await writer()};}catch(error){return {ok:false,error:error.message};}},
  transactionRecord:async(collection,id,revision,prepare,opts)=>{ordinary.push({collection,id,revision,opts});return {committed:true,record:prepare(state.deleteBaseRoot.tasks[id])};},
  commitFormalRecurringCompletion:recurring.commitFormalRecurringCompletion,
  ref:target=>{assert.equal(target,db);return '';},update:async(path,patch)=>{writes.push(structuredClone(patch));if(options.reject)throw Error('permission-denied');}
 };
 const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 const first=source.indexOf('async function commitTaskDraft(kind, original, draft, { startIntent } = {}) {'),last=source.indexOf('\n  return executeWrite(kind, original.id, async () => {',first);
 assert.ok(first>=0&&last>first);
 const fn=new Function(...Object.keys(dependencies),source.slice(first,last)+'\nthrow Error("unexpected legacy branch");\n}\nreturn commitTaskDraft;')(...Object.values(dependencies));
 return {writes,ordinary,plans,run:(kind='task-status',startIntent)=>fn(kind,input.currentParent,input.completedParent,{startIntent})};
}
test('recurring completion route uses the shared writer for status and form changes',async()=>{
 for(const [kind,startIntent] of [['task-status',undefined],['task-form',{date:'2026-12-11',revision:2}]]){
  const input=fixture(),r=recurringRoute(input),result=await r.run(kind,startIntent);
  assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.committed,true);assert.equal(r.ordinary.length,0);assert.equal(r.writes.length,1);
  const patch=r.writes[0],want=expected(input);
  if(startIntent){const row=patch[room+'taskStarts/root'];assert.equal(row.date,startIntent.date);assert.equal(row.revision,3);assert.equal(row.updatedBy,'Alice');assert.ok(Number.isSafeInteger(row.updatedAt)&&row.updatedAt>0);want[room+'taskStarts/root']=row;}
  assert.deepEqual(patch,want);
 }
});
test('recurring completion route refuses stale or unavailable commands without partial writes',async()=>{
 for(const options of [{preview:false},{ready:false},{current:false},{remoteRevision:3},{existingChild:true},{missingStart:true},{reject:true}]){
  const r=recurringRoute(fixture(),options),result=await r.run('task-form',{date:'2026-12-11',revision:2});
  assert.equal(result.ok,false,JSON.stringify(options));assert.equal(r.writes.length,options.reject?1:0);
  if(options.preview===false)assert.equal(r.ordinary.length,1);else assert.equal(r.ordinary.length,0);
 }
});
test('recurring completion route keeps ended series on the ordinary task writer',async()=>{
 const r=recurringRoute(fixture(),{ended:true}),result=await r.run();
 assert.equal(result.ok,true);assert.deepEqual(r.writes,[]);assert.equal(r.ordinary.length,1);assert.equal(result.record.nextRecurringTaskId,'');
});
