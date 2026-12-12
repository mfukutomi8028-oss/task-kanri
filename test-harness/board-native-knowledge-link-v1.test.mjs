import test from 'node:test';
import assert from 'node:assert/strict';
import {commitFormalKnowledgeLink} from '../board-knowledge-link-v1.mjs';

const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const task={id:'t-1',title:'Task',revision:4,createdBy:'Bob',createdAt:10,updatedBy:'Bob',updatedAt:20,knowledgeId:'',nextRecurringTaskId:'next-1',legacy:{keep:true},history:[{id:'h1',author:'Bob',text:'Original',createdAt:20}]};
const item={id:'k-1',taskId:'t-1',title:'Guide',summary:'Summary',symptom:'Symptom',action:'Procedure',checkpoint:'Check',author:'Alice',createdAt:30,revision:0};
const entry={id:'h2',author:'Alice',text:'Knowledge linked',createdAt:30};
const taskPath='rooms/room-a/tasks/t-1',knowledgePath='rooms/room-a/knowledge/k-1';
const expectedTask={...task,knowledgeId:'k-1',revision:5,updatedBy:'Alice',updatedAt:30,history:[...task.history,entry]};
const clone=v=>JSON.parse(JSON.stringify(v));
function fixture(overrides={}){
  const db={},calls=[];let live=true,fail=false,retire=false;
  const args={scope,roomId:'room-a',currentTask:clone(task),expectedTaskRevision:4,currentKnowledge:null,item:clone(item),now:30,appendHistory:history=>[...(history||[]),entry].slice(-80),...overrides};
  const save=()=>commitFormalKnowledgeLink({...args,db,available:()=>live,firebaseModules:{ref(database){assert.equal(database,db);return 'root';},async update(target,patch){calls.push({target,patch:clone(patch)});if(fail)throw Error('network');if(retire)live=false;}}});
  return {args,calls,save,close:()=>{live=false;},fail:()=>{fail=true;},retire:()=>{retire=true;}};
}
test('one update creates knowledge and advances the existing task without losing unrelated raw fields',async()=>{
  const f=fixture();assert.deepEqual(await f.save(),{committed:true,affectedPaths:[taskPath,knowledgePath]});
  assert.deepEqual(f.calls,[{target:'root',patch:{[taskPath]:expectedTask,[knowledgePath]:{...item,revision:1}}}]);
  assert.deepEqual(f.args.currentTask,task);assert.deepEqual(f.args.item,item);
});
test('a legacy absent knowledgeId can become linked, without normalizing other fields',async()=>{
  const raw=clone(task);delete raw.knowledgeId;const f=fixture({currentTask:raw});await f.save();assert.deepEqual(f.calls[0].patch[taskPath],expectedTask);
});
test('stale or malformed task, linked task or occupied knowledge ID fails before writing',async()=>{
  for(const opts of [{currentTask:null},{expectedTaskRevision:3},{expectedTaskRevision:'4'},{currentTask:{...task,knowledgeId:'other'}},{currentTask:{...task,knowledgeId:0}},{currentTask:{...task,id:'wrong'}},{currentTask:{...task,revision:Number.MAX_SAFE_INTEGER},expectedTaskRevision:Number.MAX_SAFE_INTEGER},{currentTask:{...task,history:{2:entry}}},{currentKnowledge:{...item,revision:1}},{currentKnowledge:undefined}]){
    const f=fixture(opts);await assert.rejects(f.save(),/revision-or-relation-mismatch/);assert.deepEqual(f.calls,[]);
  }
});
test('forged identities, invalid field lengths and unauthorized roles cannot create a link',async()=>{
  for(const opts of [{scope:{...scope,role:'viewer'}},{scope:{...scope,status:'retired'}},{roomId:'other'},{item:{...item,author:'Bob'}},{item:{...item,taskId:'other'}},{item:{...item,id:'bad/key'}},{item:{...item,id:'__proto__'}},{item:{...item,revision:1}},{item:{...item,action:''}},{item:{...item,title:'x'.repeat(81)}},{item:{...item,summary:'x'.repeat(6001)}},{item:{...item,unknown:true}}]){
    const f=fixture(opts);await assert.rejects(f.save(),/permission-denied|revision-or-relation-mismatch|invalid-input/);assert.deepEqual(f.calls,[]);
  }
});
test('unavailable scope or unknown write result never retries or falls back',async()=>{
  const f=fixture();f.close();await assert.rejects(f.save(),/write-not-available/);assert.deepEqual(f.calls,[]);
  const g=fixture();g.fail();await assert.rejects(g.save(),/network/);assert.equal(g.calls.length,1);
  const h=fixture();h.retire();await assert.rejects(h.save(),/write-not-available/);assert.equal(h.calls.length,1);
});
