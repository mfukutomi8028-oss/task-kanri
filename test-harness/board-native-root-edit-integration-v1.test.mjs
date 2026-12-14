import test from 'node:test';
import assert from 'node:assert/strict';
import * as recurring from '../board-recurring-task-v1.mjs';

const id='native-task-v1-0123456789abcdef0123456789abcdef',roomId='room-a',prefix='rooms/'+roomId+'/';
const taskPath=prefix+'tasks/'+id,edge=prefix+'taskRefsV1/'+id+'/tasks/'+id+'/recurrenceSeriesId',startPath=prefix+'taskStarts/'+id;
const scope={status:'bound',roomId,uid:'alice',displayName:'Alice',role:'editor'},now=1000;
const rule=(mode,seriesId=mode==='none'?'':id)=>({interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:14,anchorDate:mode==='none'?'':'2026-12-14',occurrenceDate:'',seriesId,endMode:'count',count:4,endDate:'',generatedCount:0,selectedDates:[]});
function fixture(mode='none',next='weekly',implicit=false){
 const current={id,title:'Before',status:'Open',revision:2,createdBy:'Bob',createdAt:10,updatedBy:'Bob',updatedAt:20,dueDate:'2026-12-21',knowledgeId:'guide',recurrence:mode,recurrenceRule:rule(mode,implicit?'':undefined),nextRecurringTaskId:'',recurringParentId:'',operationId:''};
 const nextTask={...structuredClone(current),title:'After',revision:3,updatedBy:'Alice',updatedAt:now,recurrence:next,recurrenceRule:rule(next)};
 const root={tasks:{[id]:current},schedules:{schedule:{id:'schedule',relatedTaskId:id}},taskRefsV1:{[id]:{schedules:{schedule:true},...(mode==='none'?{}:{tasks:{[id]:{recurrenceSeriesId:true}}})}},taskRefsV1Meta:{version:1,complete:true,initialTaskCount:1,initialScheduleCount:1,initialLinkedSchedules:1,initialLinkedTaskReferences:mode==='none'?0:1},workflowSharedV1:null,taskDeletionV1:null};
 const db={},reads=[],writes=[];
 const firebaseModules={ref:(database,path='')=>{assert.equal(database,db);return path;},get:async path=>{reads.push(path);return {val:()=>root[path.slice(prefix.length)]};},update:async(path,patch)=>{assert.equal(path,'');writes.push(structuredClone(patch));}};
 const startChange={currentStart:{date:'2026-12-15',revision:1,updatedAt:20,updatedBy:'Bob'},expectedRevision:1,date:'2026-12-16'};
 return {current,root,reads,writes,intent:{scope,roomId,id,expectedRevision:2,now,nextTask,startChange,tasks:root.tasks,schedules:root.schedules,db,available:()=>true,firebaseModules}};
}
const commit=f=>recurring.commitFormalRecurringRootEdit(f.intent);
test('mode edit saves the draft, self edge and changed start in one update using subscribed task and schedule data',async()=>{
 const f=fixture(),before=structuredClone(f.root),draft=structuredClone(f.intent.nextTask);
 const result=await commit(f);
 assert.deepEqual(f.writes,[{[taskPath]:draft,[edge]:true,[startPath]:{date:'2026-12-16',revision:2,updatedAt:now,updatedBy:'Alice'}}]);
 assert.deepEqual(f.reads.sort(),['taskRefsV1','taskRefsV1Meta','workflowSharedV1','taskDeletionV1'].map(k=>prefix+k).sort());
 assert.deepEqual(result,{committed:true,affectedPaths:[taskPath,edge,startPath],mutationKind:'recurring-root-edit'});
 assert.deepEqual(f.root,before);assert.deepEqual(f.intent.nextTask,draft);
});
test('mode edit removes only the self edge on disable and preserves implicit identity on active mode change',async()=>{
 for(const [mode,next,implicit,expectedEdge,series] of [['daily','none',false,null,''],['daily','weekly',true,undefined,'']]){
  const f=fixture(mode,next,implicit);f.intent.startChange.date=f.intent.startChange.currentStart.date;
  await commit(f);const expected={[taskPath]:{...f.intent.nextTask,recurrenceRule:{...f.intent.nextTask.recurrenceRule,seriesId:series}}};if(expectedEdge!==undefined)expected[edge]=expectedEdge;
  assert.deepEqual(f.writes,[expected]);
 }
});
test('mode edit rejects stale or protected tasks and changed immutable fields or start revision without sending writes',async()=>{
 for(const mutate of [f=>{f.intent.expectedRevision=1;},f=>{f.current.recurrenceRule.generatedCount=1;},f=>{f.root.taskRefsV1Meta.complete=false;},f=>{f.root.workflowSharedV1={a:true};},f=>{f.intent.nextTask.createdAt=99;},f=>{f.intent.nextTask.knowledgeId='different';},f=>{f.intent.nextTask.status='Done';},f=>{f.intent.startChange.expectedRevision=0;},f=>{f.intent.startChange.date='2026-12-22';},f=>{f.intent.id='legacy';},f=>{f.intent.scope={...scope,role:'viewer'};}]){
  const f=fixture();mutate(f);await assert.rejects(()=>commit(f));assert.deepEqual(f.writes,[]);
 }
});
test('mode edit does not retry or fall back when the server denies positive proof or the account retires',async()=>{
 const f=fixture();let calls=0;f.intent.firebaseModules.update=async()=>{calls++;throw Error('PERMISSION_DENIED');};
 await assert.rejects(()=>commit(f),/PERMISSION_DENIED/);assert.equal(calls,1);
 const retired=fixture();let live=true;retired.intent.available=()=>live;const originalGet=retired.intent.firebaseModules.get;retired.intent.firebaseModules.get=async path=>{const snap=await originalGet(path);live=false;return snap;};
 await assert.rejects(()=>commit(retired),/write-not-available/);assert.deepEqual(retired.writes,[]);
});
