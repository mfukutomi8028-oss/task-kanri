// Proof only: a schedule reverse index on synthetic paths. No candidate Rules
// or live schema changes. Other task references are deliberately NOT modeled.
import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const member="root.child('proofAccess').child($roomId).child(auth.uid)";
const editor="auth != null && auth.token.email_verified === true && auth.token.firebase.sign_in_provider === 'password' && "+member+".child('approved').val() === true && ("+member+".child('role').val() === 'editor' || "+member+".child('role').val() === 'admin')";
const room='newData.parent().parent()',indexRoom=room+'.parent().parent()';
const oldRoom="root.child('proofRooms').child($roomId)";
const task=(r,id)=>r+".child('tasks').child("+id+")";
const fence=(r,id)=>r+".child('taskDeletionV1').child("+id+")";
const links=(r,id)=>r+".child('taskRefsV1').child("+id+")";
const edge=(r,id)=>links(r,id)+".child('schedules').child($scheduleId)";
const schedule=(r)=>r+".child('schedules').child($scheduleId)";
const relation=n=>n+".child('relatedTaskId').val()";
const revision=n=>n+".child('revision').val()";
const oldLink=relation('data'),newLink=relation('newData');
const oldFence=fence(oldRoom,'$taskId'),newFence=fence(room,'$taskId');
const taskDeletion="data.exists() && !newData.exists() && !"+oldFence+".exists() && "+newFence+".child('actorUid').val() === auth.uid && "+newFence+".child('expectedRevision').val() === "+revision('data')+" && !"+links(room,'$taskId')+".exists()";
const taskCreate="!data.exists() && newData.exists() && !"+oldFence+".exists() && !"+newFence+".exists() && "+revision('newData')+" === 1";
const taskEdit="data.exists() && newData.exists() && "+revision('newData')+" === "+revision('data')+" + 1";
const validTaskLink="("+newLink+" === '' || ("+newLink+".matches(/^[A-Za-z0-9_-]+$/) && "+task(oldRoom,newLink)+".exists() && "+task(room,newLink)+".exists() && "+edge(room,newLink)+".val() === true))";
const releaseOldLink="(!data.exists() || "+oldLink+" === '' || (newData.exists() && "+newLink+" === "+oldLink+") || !"+edge(room,oldLink)+".exists())";
// During task deletion, clearing its reverse edge must retain the schedule.
const preserveOnTaskDelete="(!data.exists() || "+oldLink+" === '' || "+task(room,oldLink)+".exists() || (newData.exists() && "+newLink+" === '' && newData.child('title').val() === data.child('title').val()))";
const scheduleWrite="(!newData.exists() || (newData.child('relatedTaskId').isString() && "+validTaskLink+" && ((!data.exists() && "+revision('newData')+" === 1) || (data.exists() && "+revision('newData')+" === "+revision('data')+" + 1)))) && "+releaseOldLink+" && "+preserveOnTaskDelete;
const indexLink=relation(schedule(indexRoom));
const indexWrite="((newData.val() === true && "+task(indexRoom,'$taskId')+".exists() && "+indexLink+" === $taskId) || (data.val() === true && !newData.exists() && "+indexLink+" !== $taskId))";
const rules=JSON.stringify({rules:{'.read':false,'.write':false,proofRooms:{$roomId:{
 tasks:{$taskId:{'.write':editor+' && ('+[taskCreate,taskEdit,taskDeletion].map(s=>'('+s+')').join(' || ')+')','.validate':"newData.hasChildren(['id','title','revision']) && newData.child('id').val() === $taskId && newData.child('title').isString() && newData.child('revision').isNumber()"}},
 schedules:{$scheduleId:{'.write':editor+' && '+scheduleWrite,'.validate':"newData.hasChildren(['id','title','relatedTaskId','revision']) && newData.child('id').val() === $scheduleId && newData.child('title').isString() && newData.child('revision').isNumber()"}},
 taskRefsV1:{$taskId:{schedules:{$scheduleId:{'.write':editor+' && '+indexWrite,'.validate':'newData.val() === true'}}}},
 taskDeletionV1:{$taskId:{'.write':editor+" && !data.exists() && newData.exists() && "+task(oldRoom,'$taskId')+".exists() && !"+task(room,'$taskId')+".exists() && !"+links(room,'$taskId')+".exists() && newData.child('actorUid').val() === auth.uid && newData.child('expectedRevision').val() === "+revision(task(oldRoom,'$taskId')),'.validate':"newData.hasChildren(['actorUid','expectedRevision'])",actorUid:{'.validate':'newData.isString()'},expectedRevision:{'.validate':'newData.isNumber()'},$other:{'.validate':false}}}
}}}});
const p='proofRooms/room-a/',target=p+'tasks/a',fencePath=p+'taskDeletionV1/a',edgePath=id=>p+'taskRefsV1/a/schedules/'+id,sPath=id=>p+'schedules/'+id;
const taskA={id:'a',title:'Task A',revision:3},taskB={id:'b',title:'Task B',revision:1};
const row=(id,link='a',revision=1)=>({id,title:'Schedule '+id,relatedTaskId:link,revision});
const first=row('s1'),second=row('s2'),other=row('other','b');
const memberRow=role=>({approved:true,role});
const seed={proofAccess:{'room-a':{alice:memberRow('editor'),viewer:memberRow('viewer')},'room-b':{outsider:memberRow('editor')}},proofRooms:{'room-a':{tasks:{a:taskA,b:taskB},schedules:{s1:first,s2:second,other},taskRefsV1:{a:{schedules:{s1:true,s2:true}},b:{schedules:{other:true}}}},'room-b':{tasks:{a:taskA}}},proofPrivate:{'room-a':{other:{marker:'unchanged'}}}};
const receipt={actorUid:'alice',expectedRevision:3};
const unlink=row=>({...row,relatedTaskId:'',revision:row.revision+1});
const removeTask={[target]:null,[fencePath]:receipt};
const complete={...removeTask,[sPath('s1')]:unlink(first),[sPath('s2')]:unlink(second),[edgePath('s1')]:null,[edgePath('s2')]:null};
function assertCompleteIndex(room){
 const expected={};
 for(const [id,row] of Object.entries(room.schedules??{}))if(row.relatedTaskId){
  assert.ok(room.tasks?.[row.relatedTaskId],'Dangling schedule reference');
  (expected[row.relatedTaskId]??={schedules:{}}).schedules[id]=true;
 }
 assert.deepEqual(room.taskRefsV1??{},expected,'Incomplete schedule reverse index');
}
test('schedule reverse index feasibility: synthetic deletion only',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice');
  const snapshot=async()=>{let value;await admin(async db=>{value=(await get(ref(db))).val();});assert.ok(value?.proofRooms);return value;};
  const reset=()=>admin(db=>set(ref(db),seed));
  const write=(db,patch)=>update(ref(db),patch);
  const deny=async(db,patch)=>{const before=await snapshot();await assertFails(write(db,patch));assert.deepEqual(await snapshot(),before);};
  const readRoom=async()=>(await snapshot()).proofRooms['room-a'];
  await t.test('migration must establish complete forward/backward correspondence',()=>{
   assertCompleteIndex(seed.proofRooms['room-a']);
   const incomplete=structuredClone(seed.proofRooms['room-a']);delete incomplete.taskRefsV1.a.schedules.s2;
   assert.throws(()=>assertCompleteIndex(incomplete),/Incomplete schedule reverse index/);
  });
  await t.test('linked schedule creation and deletion require its matching atomic backlink',async()=>{
   await reset();const created=row('new');await deny(alice,{[sPath('new')]:created});await deny(alice,{[edgePath('new')]:true});
   await assertSucceeds(write(alice,{[sPath('new')]:created,[edgePath('new')]:true}));assertCompleteIndex(await readRoom());
   await deny(alice,{[sPath('new')]:null});await deny(alice,{[edgePath('new')]:null});
   await assertSucceeds(write(alice,{[sPath('new')]:null,[edgePath('new')]:null}));assertCompleteIndex(await readRoom());
  });
  await t.test('omitted schedule, fabricated empty index and stale receipt cannot delete a task',async()=>{
   await reset();await deny(alice,removeTask);await deny(alice,{...removeTask,[edgePath('s1')]:null,[edgePath('s2')]:null});
   const partial={...complete};delete partial[sPath('s2')];delete partial[edgePath('s2')];await deny(alice,partial);
   await deny(alice,{...complete,[fencePath]:{...receipt,expectedRevision:2}});
   await deny(alice,{...complete,[fencePath]:{...receipt,actorUid:'viewer'}});
   await deny(alice,{...complete,[sPath('s1')]:null});await deny(alice,{...complete,[sPath('s1')]:{...unlink(first),title:'Altered'}});
   await deny(alice,{[p+'taskRefsV1/a']:null});
  });
  await t.test('complete atomic deletion preserves both schedules and unrelated scopes',async()=>{
   await reset();await assertSucceeds(write(alice,complete));const actual=await snapshot(),expected=structuredClone(seed),r=expected.proofRooms['room-a'];
   delete r.tasks.a;delete r.taskRefsV1.a;r.schedules.s1=unlink(first);r.schedules.s2=unlink(second);r.taskDeletionV1={a:receipt};
   assert.deepEqual(actual,expected);assertCompleteIndex(actual.proofRooms['room-a']);
   await deny(alice,{[target]:{...taskA,revision:1}});await deny(alice,{[fencePath]:null});await deny(alice,{[sPath('late')]:row('late'),[edgePath('late')]:true});
  });
  await t.test('concurrent new reference or revision advance rejects the old confirmation',async()=>{
   await reset();await assertSucceeds(write(alice,{[sPath('late')]:row('late'),[edgePath('late')]:true}));await deny(alice,complete);
   await reset();await assertSucceeds(write(alice,{[sPath('s1')]:{...first,title:'Changed',revision:2}}));await deny(alice,complete);
   await reset();await assertSucceeds(write(alice,{[target]:{...taskA,title:'Changed',revision:4}}));await deny(alice,complete);
  });
  await t.test('unauthorized actors cannot change the index or delete records',async()=>{
   await reset();for(const db of [who('viewer'),who('outsider'),who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),who('alice',{email_verified:true,firebase:{sign_in_provider:'google.com'}}),env.unauthenticatedContext().database()])await deny(db,complete);
   await admin(db=>set(ref(db,'proofAccess/room-a/alice/approved'),false));await deny(alice,complete);
  });
 }finally{await env.cleanup();}
});
