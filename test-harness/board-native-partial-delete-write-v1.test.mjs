import {reduceDeleteSync} from '../task-delete-v134.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {planTaskReferenceIndex} from '../task-reference-index-v1.mjs';
import {captureRecurringDelete} from '../recurrence-series-v354.js';
import {commitFormalTaskSeriesDelete} from '../board-task-delete-v1.mjs';
const scope={status:'bound',roomId:'room-a',uid:'alice',role:'editor',displayName:'Alice'};
const a='a',b='rec-a-2027-01-01',c='rec-a-2027-02-01';
const task=(id,prev,next,date)=>({id,title:id,revision:2,status:next?'完了':'Open',recurrence:'monthly',recurrenceRule:{seriesId:a,occurrenceDate:date},recurringParentId:prev,nextRecurringTaskId:next,knowledgeId:'',duplicateOf:''});
const fixture=()=>{
 const tasks={[a]:task(a,'',b,'2026-12-01'),[b]:task(b,a,c,'2027-01-01'),[c]:task(c,b,'','2027-02-01'),other:{id:'other',revision:1,recurrence:'none',knowledgeId:''}};
 const schedules={s:{id:'s',revision:1,relatedTaskId:b},t:{id:'t',revision:1,relatedTaskId:'other'}};
 const refs=planTaskReferenceIndex({tasks,schedules});assert.equal(refs.ok,true);
 return {tasks,schedules,knowledge:{},taskStarts:{},workflowSharedV1:{},taskRefsV1:refs.taskRefsV1,taskRefsV1Meta:{version:1,complete:true,initialTaskCount:4,initialScheduleCount:2,initialLinkedSchedules:refs.counts.linkedSchedules,initialLinkedTaskReferences:refs.counts.linkedTaskReferences},taskDeletionV1:{},knowledgeDeletionV1:{}};
};
const run=(root,id,deleteScope,selection=captureRecurringDelete('task',root,id))=>{
 const writes=[];
 const promise=commitFormalTaskSeriesDelete({scope,roomId:scope.roomId,db:{},available:()=>true,selection,deleteScope,now:500,firebaseModules:{ref:(_,path='')=>path,get:async path=>({val:()=>root[path.split('/').at(-1)]??null}),update:async(_,patch)=>{writes.push(patch);}}});
 return {writes,promise};
};
test('new partial writer deletes suffix atomically and retains predecessor reference and unrelated schedule',async()=>{
 const root=fixture(),{writes,promise}=run(root,b,'following'),result=await promise;
 assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(result.deletedIds,[b,c]);assert.equal(writes.length,1);
 const p=writes[0],prefix='rooms/room-a/';
 assert.equal(p[prefix+'tasks/'+b],null);assert.equal(p[prefix+'tasks/'+c],null);
 assert.equal(p[prefix+'taskDeletionV1/'+b].recurrenceSeriesId,a);
 assert.equal(p[prefix+'schedules/s'].relatedTaskId,'');
 assert.equal(Object.hasOwn(p,prefix+'taskRefsV1/'+b+'/tasks/a/nextRecurringTaskId'),false);
 assert.equal(Object.hasOwn(p,prefix+'tasks/a'),false);assert.equal(Object.hasOwn(p,prefix+'schedules/t'),false);
});
test('new partial writer removes generated root only and refuses pending skip or stale survivor confirmation',async()=>{
 const root=fixture(),one=run(root,a,'one'),result=await one.promise;
 assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(result.deletedIds,[a]);assert.equal(one.writes.length,1);
 const p=one.writes[0],prefix='rooms/room-a/';
 assert.equal(p[prefix+'taskRefsV1/a/tasks/a/recurrenceSeriesId'],null);
 assert.equal(Object.hasOwn(p,prefix+'taskRefsV1/a/tasks/'+b+'/recurringParentId'),false);
 const pending=run(root,c,'one');assert.equal((await pending.promise).error,'series-successor-required');assert.equal(pending.writes.length,0);
 const selected=captureRecurringDelete('task',root,b);root.tasks[a].revision++;
 const stale=run(root,b,'following',selected);assert.equal((await stale.promise).ok,false);assert.equal(stale.writes.length,0);
});

function historicalRoot(){
 const root=fixture();delete root.tasks[a];delete root.taskRefsV1[a].tasks[a];
 delete root.taskRefsV1[b].tasks[a];
 root.taskDeletionV1[a]={actorUid:'alice',deletedBy:'Alice',deletedAt:1,taskRevision:2,startRevision:0,knowledgeId:'',knowledgeRevision:0,recurrenceSeriesId:a};
 return root;
}
test('new history-compatible writers permit independent deletion and all remaining series after partial deletion',async()=>{
 const root=historicalRoot();
 const {commitFormalTaskDelete}=await import('../board-task-delete-v1.mjs');
 const {captureDeleteBaseFromRoot}=await import('../task-delete-v134.js');
 const writes=[],result=await commitFormalTaskDelete({scope,roomId:scope.roomId,db:{},available:()=>true,
  confirmationBase:captureDeleteBaseFromRoot('other',root),now:500,firebaseModules:{ref:(_,path='')=>path,get:async path=>({val:()=>root[path.split('/').at(-1)]??null}),update:async(_,patch)=>{writes.push(patch);}}});
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(writes.length,1);
 assert.equal(writes[0]['rooms/room-a/tasks/other'],null);assert.equal(Object.hasOwn(writes[0],'rooms/room-a/taskDeletionV1/a'),false);
 const whole=run(root,b,'all'),remaining=await whole.promise;
 assert.equal(remaining.ok,true,JSON.stringify(remaining));assert.deepEqual(remaining.deletedIds,[b,c]);assert.equal(whole.writes.length,1);
 assert.equal(whole.writes[0]['rooms/room-a/taskRefsV1/a/tasks/'+b+'/recurrenceSeriesId'],null);
 assert.equal(whole.writes[0]['rooms/room-a/taskRefsV1/a/tasks/'+c+'/recurrenceSeriesId'],null);
 assert.equal(Object.hasOwn(whole.writes[0],'rooms/room-a/taskDeletionV1/a'),false);
});

test('new skip successor sync acknowledges Firebase elision and later revision without pinning the record',()=>{
 const roomId='room-a',id='rec-root-2027-01-01',parent='root';
 const old={id:parent,revision:2},child={id,revision:1,operationId:id,comments:[],lastChange:null};
 for(const revision of [1,2]){
  const before={roomId,collections:{tasks:{[parent]:old},schedules:{},knowledge:{}}};
  const committed=reduceDeleteSync(before,{type:'apply-delete-commit',roomId,snapshot:{tasks:{[id]:child}},
   affectedPaths:['rooms/'+roomId+'/tasks/'+parent,'rooms/'+roomId+'/tasks/'+id]});
  const stale=reduceDeleteSync(committed,{type:'receive-subscription',roomId,collection:'tasks',value:{[parent]:old}});
  assert.equal(stale.collections.tasks[parent],undefined);
  assert.deepEqual(stale.collections.tasks[id],child);
  const received={id,revision,operationId:id};
  const acknowledged=reduceDeleteSync(stale,{type:'receive-subscription',roomId,collection:'tasks',value:{[id]:received}});
  assert.equal(acknowledged.barrier.phase,'acknowledged');
  assert.deepEqual(acknowledged.collections.tasks,{[id]:received});
 }
});
