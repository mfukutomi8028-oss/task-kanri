import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root={};vm.runInNewContext(readFileSync(new URL('../workspace-start-date-v548.js',import.meta.url),'utf8'),{window:root});
const repo=root.WorkBoardStartDatePersistenceV548;
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const base={id:'task-a',revision:3,title:'Before',dueDate:'2026-12-20',createdBy:'Bob',createdAt:100,updatedBy:'Bob'};
const next={...base,title:'After',revision:4,updatedBy:'Alice',updatedAt:200};
const start={date:'2026-12-15',revision:2,updatedBy:'Bob',updatedAt:100};
const taskPath='rooms/room-a/tasks/task-a',startPath='rooms/room-a/taskStarts/task-a';
const plain=v=>JSON.parse(JSON.stringify(v));
function fixture(extra={}){
 const db={},calls=[];let live=true,after=false,fail=false;
 const args={scope,roomId:'room-a',currentTask:base,currentStart:start,nextTask:next,create:false,date:'2026-12-16',expectedStartRevision:2,now:200,...extra};
 const api={ref(database){assert.equal(database,db);return 'root';},async update(target,patch){calls.push({target,patch:plain(patch)});if(fail)throw Error('network');if(after)live=false;}};
 const save=()=>repo.commitFormalTaskStart({...args,db,available:()=>live,firebaseModules:api});
 return {save,calls,deny:()=>{live=false;},retireAfter:()=>{after=true;},fail:()=>{fail=true;},args};
}
test('changed start date and task use one exact atomic multipath update',async()=>{
 const f=fixture();const result=await f.save();assert.deepEqual(plain(result),{committed:true,affectedPaths:[taskPath,startPath]});assert.deepEqual(f.calls,[{target:'root',patch:{[taskPath]:next,[startPath]:{date:'2026-12-16',revision:3,updatedBy:'Alice',updatedAt:200}}}]);assert.equal(start.revision,2);assert.equal(next.revision,4);
});
test('new task starts on the same write and no absent start is materialized for blank date',async()=>{
 const created={...next,revision:1,createdBy:'Alice'};const f=fixture({create:true,currentTask:null,currentStart:null,expectedStartRevision:0,nextTask:created});assert.equal((await f.save()).committed,true);assert.deepEqual(f.calls[0].patch[startPath],{date:'2026-12-16',revision:1,updatedBy:'Alice',updatedAt:200});const g=fixture({create:true,currentTask:null,currentStart:null,expectedStartRevision:0,nextTask:created,date:''});assert.equal(await g.save(),null);assert.deepEqual(g.calls,[]);
});
test('unchanged existing or inferred date stays on ordinary task writer',async()=>{
 const f=fixture({date:start.date});assert.equal(await f.save(),null);assert.deepEqual(f.calls,[]);
 const child={...base,recurringParentId:'parent',recurrenceRule:{occurrenceDate:'2026-12-15'}};const g=fixture({currentTask:child,currentStart:null,nextTask:{...child,revision:4,updatedBy:'Alice'},expectedStartRevision:0,date:'2026-12-15'});assert.equal(await g.save(),null);assert.deepEqual(g.calls,[]);
});
test('explicit empty start suppresses an inferred recurrence instead of deleting its record',async()=>{
 const child={...base,recurringParentId:'parent',recurrenceRule:{occurrenceDate:'2026-12-15'}};const f=fixture({currentTask:child,currentStart:null,nextTask:{...child,revision:4,updatedBy:'Alice'},expectedStartRevision:0,date:''});assert.equal((await f.save()).committed,true);assert.deepEqual(f.calls[0].patch[startPath],{date:'',revision:1,updatedBy:'Alice',updatedAt:200});
});
test('stale start revision, malformed legacy revision and colliding creation fail without writes',async()=>{
 for(const opts of [{expectedStartRevision:1},{currentStart:null},{currentStart:{...start,revision:0},expectedStartRevision:0},{currentStart:{...start,revision:'2'}},{currentTask:{...base,revision:4}},{create:true,nextTask:{...next,revision:1,createdBy:'Alice'}},{create:true,currentTask:null,nextTask:{...next,revision:1,createdBy:'Alice'},currentStart:start},{currentTask:{...base,revision:0},nextTask:{...next,revision:1}}]){const f=fixture(opts);await assert.rejects(f.save(),/revision-or-relation-mismatch/);assert.deepEqual(f.calls,[]);}
});
test('invalid dates, reversed deadline and unsafe identities or actor fail closed',async()=>{
 for(const opts of [{date:'2026-02-30'},{date:'2026-12-21'},{date:'2026-2-3'},{nextTask:{...next,dueDate:'invalid'}},{nextTask:{...next,id:'../task'}},{nextTask:{...next,updatedBy:'Bob'}},{scope:{...scope,role:'viewer'}},{roomId:'wrong-room'}]){const f=fixture(opts);await assert.rejects(f.save(),/invalid-input|permission-denied|revision-or-relation-mismatch/);assert.deepEqual(f.calls,[]);}
});
test('closed gate, retirement after acknowledgement and remote failure never fall back',async()=>{
 const f=fixture();f.deny();await assert.rejects(f.save(),/write-not-available/);assert.deepEqual(f.calls,[]);
 const g=fixture();g.retireAfter();await assert.rejects(g.save(),/write-not-available/);assert.equal(g.calls.length,1);
 const h=fixture();h.fail();await assert.rejects(h.save(),/network/);assert.equal(h.calls.length,1);
});
