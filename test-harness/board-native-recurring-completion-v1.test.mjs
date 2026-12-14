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
