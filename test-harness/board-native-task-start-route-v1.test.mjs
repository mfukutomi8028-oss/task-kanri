import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const between=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start);assert.ok(start>=0&&end>start);return source.slice(start,end);};
const code=between('async function transactionRecord(','// Formal shared writes')+between('function applyTaskDraft(','async function persistTaskWithScheduleLink(');
const adapter=readFileSync(new URL('../workspace-start-date-v548.js',import.meta.url),'utf8');
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const base={id:'task-a',revision:3,title:'Before',status:'open',recurrence:'none',dueDate:'2026-12-20',createdBy:'Bob',createdAt:100,updatedBy:'Bob',updatedAt:101,history:[]};
const draft={...base,title:'After',updatedBy:'Alice',updatedAt:200};
const start={date:'2026-12-15',revision:2,updatedBy:'Bob',updatedAt:100};
const taskPath='rooms/room-a/tasks/task-a',startPath='rooms/room-a/taskStarts/task-a';
const intent={date:'2026-12-16',revision:2};
function fixture({current=base,record=start,loaded=true,role='editor',ready='ready',recurring=false,denyAfter=false,fail=false}={}){
 let live=true;const db={},calls=[],paint=[];
 const accountScope={...scope,role};
 const state={db,connectionMode:'remote-online',collectionState:{formalWrites:ready,tasks:'ready'},deleteBaseRoot:{tasks:current?{'task-a':current}:{}},tasks:current?[current]:[]};
 const window={WorkBoardOriginStartBridge:{readFormalBase(id,bound,database){assert.equal(id,'task-a');assert.equal(bound,accountScope);assert.equal(database,db);return loaded?{record}:null;}}};
 const ref=(database,path)=>{assert.equal(database,db);return path??'root';};
 const context=vm.createContext({window,state,accountScope,ROOM_ID:'room-a',boardScopeCurrent:()=>live,ref,
   update:async(target,patch)=>{calls.push({target,patch:JSON.parse(JSON.stringify(patch))});if(fail)throw Error('network');if(denyAfter)live=false;},
   runTransaction:async(target,prepare,options)=>{calls.push({target,options});const proposed=prepare(current);return proposed===undefined?{committed:false}:{committed:true,snapshot:{val:()=>proposed}};},
   normalizeRevision:v=>Number.isSafeInteger(v)&&v>=0?v:0,isCompletedStatus:v=>v==='done',appendHistory:(h,x)=>[...h,x],nextRecurringChild:()=>recurring?{id:'child',repeatDate:'2026-12-17',task:{id:'child',recurrenceRule:{generatedCount:2}}}:null,
   executeWrite:async(_kind,_id,fn)=>{try{return {ok:true,...await fn()};}catch(e){return {ok:false,error:e.message};}},applyCommittedResult:x=>paint.push(x)});
 vm.runInContext(adapter+'\n'+code,context);
 return {calls,paint,edit:(a=base,b=draft,startIntent=intent)=>context.commitTaskDraft('task-form',a,b,{startIntent}),create:(task,startIntent)=>context.persistTask(task,{create:true,startIntent})};
}
test('canonical task form edit with changed start uses both records, not leaf-only transaction',async()=>{
 const f=fixture();assert.equal((await f.edit()).ok,true);assert.equal(f.calls.length,1);assert.equal(f.calls[0].target,'root');assert.deepEqual(f.calls[0].patch[taskPath],{...draft,revision:4});assert.equal(f.calls[0].patch[startPath].date,intent.date);assert.equal(f.calls[0].patch[startPath].revision,3);assert.deepEqual(f.paint,[]);
});
test('unchanged start keeps existing task transaction; new task with start saves both leaves',async()=>{
 const f=fixture();assert.equal((await f.edit(base,draft,{date:start.date,revision:2})).ok,true);assert.equal(f.calls.length,1);assert.equal(f.calls[0].target,taskPath);assert.equal(f.calls[0].options.applyLocally,false);
 const g=fixture({current:null,record:null});assert.equal((await g.create({...draft,revision:0,createdBy:'Alice'},{date:intent.date,revision:0})).ok,true);assert.equal(g.calls[0].patch[taskPath].revision,1);assert.equal(g.calls[0].patch[startPath].revision,1);
});
test('unread start collection or stale task/start revision stops before any write',async()=>{
 for(const options of [{loaded:false},{current:{...base,revision:4}},{record:{...start,revision:3}},{ready:'blocked'},{role:'viewer'}]){const f=fixture(options);assert.equal((await f.edit()).ok,false);assert.deepEqual(f.calls,[]);}
});
test('cross-record child creation remains blocked rather than partially saving task and start',async()=>{
 const f=fixture({recurring:true});assert.equal((await f.edit(base,{...draft,status:'done',recurrence:'daily'})).ok,false);assert.deepEqual(f.calls,[]);
});
test('network failure or retirement after paired write never falls through to ordinary task write',async()=>{
 for(const options of [{fail:true},{denyAfter:true}]){const f=fixture(options);assert.equal((await f.edit()).ok,false);assert.equal(f.calls.length,1);assert.equal(f.calls[0].target,'root');assert.deepEqual(f.paint,[]);}
});
