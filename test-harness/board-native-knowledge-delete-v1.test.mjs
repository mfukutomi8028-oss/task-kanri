import test from 'node:test';
import assert from 'node:assert/strict';
import * as writer from '../board-knowledge-link-v1.mjs';

const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const task={id:'t-1',title:'Task',revision:5,createdBy:'Bob',createdAt:10,updatedBy:'Bob',updatedAt:20,knowledgeId:'k-1',nextRecurringTaskId:'next-1',legacy:{keep:true},history:[{id:'h1',author:'Bob',text:'Original',createdAt:20}]};
const knowledge={id:'k-1',taskId:'t-1',title:'Guide',summary:'Summary',symptom:'Symptom',action:'Procedure',checkpoint:'Check',author:'Bob',createdAt:30,revision:3};
const entry={id:'h2',author:'Alice',text:'Unlinked',createdAt:40};
const taskPath='rooms/room-a/tasks/t-1',knowledgePath='rooms/room-a/knowledge/k-1',fencePath='rooms/room-a/knowledgeDeletionV1/k-1';
const fence={knowledgeRevision:3,taskId:'t-1',taskRevision:5,deletedBy:'Alice',deletedAt:40};
const nextTask={...task,knowledgeId:'',revision:6,updatedBy:'Alice',updatedAt:40,history:[...task.history,entry]};
const clone=v=>JSON.parse(JSON.stringify(v));
function fixture(extra={}){
  const db={},calls=[];let live=true,fail=false,retire=false;
  const args={scope,roomId:'room-a',knowledgeId:'k-1',expectedKnowledgeRevision:3,expectedTaskId:'t-1',expectedTaskRevision:5,currentKnowledge:clone(knowledge),currentTask:clone(task),now:40,appendHistory:history=>[...(history||[]),entry].slice(-80),...extra};
  const save=async()=>writer.commitFormalKnowledgeDelete({...args,db,available:()=>live,firebaseModules:{ref(database){assert.equal(database,db);return 'root';},async update(target,patch){calls.push({target,patch:clone(patch)});if(fail)throw Error('network');if(retire)live=false;}}});
  return {args,calls,save,close:()=>{live=false;},fail:()=>{fail=true;},retire:()=>{retire=true;}};
}
test('linked deletion clears the exact task, deletes knowledge and creates its revision fence in one update',async()=>{
  const f=fixture();assert.deepEqual(await f.save(),{committed:true,affectedPaths:[taskPath,knowledgePath,fencePath]});
  assert.deepEqual(f.calls,[{target:'root',patch:{[taskPath]:nextTask,[knowledgePath]:null,[fencePath]:fence}}]);
  assert.deepEqual(f.args.currentTask,task);assert.deepEqual(f.args.currentKnowledge,knowledge);
});
test('unlinked knowledge or a missing referenced task requires no task write',async()=>{
  for(const taskId of ['', 't-1']){
    const f=fixture({currentTask:null,expectedTaskId:taskId,expectedTaskRevision:0,currentKnowledge:{...knowledge,taskId}});
    assert.deepEqual(await f.save(),{committed:true,affectedPaths:[knowledgePath,fencePath]});
    assert.deepEqual(f.calls,[{target:'root',patch:{[knowledgePath]:null,[fencePath]:{...fence,taskId,taskRevision:0}}}]);
  }
});
test('missing historical backlink is accepted only with no expected task',async()=>{
  const raw=clone(knowledge);delete raw.taskId;
  const f=fixture({currentKnowledge:raw,currentTask:null,expectedTaskId:'',expectedTaskRevision:0});await f.save();
  assert.deepEqual(f.calls[0].patch,{[knowledgePath]:null,[fencePath]:{...fence,taskId:'',taskRevision:0}});
});
test('stale knowledge or task revisions and changed backlinks fail before writing',async()=>{
  for(const extra of [{currentKnowledge:null},{currentKnowledge:{...knowledge,revision:4}},{currentKnowledge:{...knowledge,id:'different'}},{currentKnowledge:{...knowledge,taskId:'other'}},{currentKnowledge:{...knowledge,taskId:null}},{expectedKnowledgeRevision:'3'},{expectedKnowledgeRevision:0},{expectedTaskRevision:4},{currentTask:{...task,revision:6}},{currentTask:{...task,knowledgeId:'other'}},{currentTask:null},{currentTask:{...task,id:'other'}},{expectedTaskRevision:0},{currentTask:undefined},{currentTask:{...task,history:{2:entry}}}]){
    const f=fixture(extra);await assert.rejects(f.save(),/revision-or-relation-mismatch/);assert.deepEqual(f.calls,[]);
  }
});
test('unlinked expectation cannot silently delete an existing task backlink or a different reference',async()=>{
  for(const extra of [{expectedTaskRevision:0,currentTask:{...task,knowledgeId:''}},{expectedTaskRevision:0,currentTask:task},{expectedTaskId:'',expectedTaskRevision:0,currentTask:null},{expectedTaskId:'other',expectedTaskRevision:0,currentTask:null}]){
    const f=fixture(extra);await assert.rejects(f.save(),/revision-or-relation-mismatch/);assert.deepEqual(f.calls,[]);
  }
});
test('authorization, path and timestamp validation rejects unsafe commands',async()=>{
  for(const extra of [{scope:{...scope,role:'viewer'}},{scope:{...scope,status:'retired'}},{roomId:'other'},{knowledgeId:'bad/key'},{knowledgeId:'constructor'},{expectedTaskId:'../other'},{now:0},{now:1.2}]){
    const f=fixture(extra);await assert.rejects(f.save(),/permission-denied|revision-or-relation-mismatch|invalid-input/);assert.deepEqual(f.calls,[]);
  }
});
test('closed scope and unknown acknowledgement do not trigger a second write or fallback',async()=>{
  const f=fixture();f.close();await assert.rejects(f.save(),/write-not-available/);assert.deepEqual(f.calls,[]);
  const g=fixture();g.fail();await assert.rejects(g.save(),/network/);assert.equal(g.calls.length,1);
  const h=fixture();h.retire();await assert.rejects(h.save(),/write-not-available/);assert.equal(h.calls.length,1);
});
