// Only the isolated demo RTDB emulator is permitted. No live credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const room='rooms/room-a/',own='boardPrivateV1/room-a/alice/',other='boardPrivateV1/room-a/bob/';
const todoPath=own+'todos/todo-a',receiptPath=own+'todoPromotions/todo-a/4',taskPath=room+'tasks/task-new';
const member=(displayName,role,approved=true)=>({displayName,role,approved});
const todo={id:'todo-a',owner:'Alice',text:'Private title',memo:'Private memo',completed:false,completedAt:0,order:3,revision:4,createdAt:10,updatedAt:20};
const task=(id='task-new',author='Alice')=>({id,title:'Shared title',description:'Shared description',assignee:'Alice',status:'Open',priority:'\u4e2d',category:'IT',requester:'',dueDate:'',dueTime:'',recurrence:'none',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},pinned:false,createdBy:author,updatedBy:author,revision:1,createdAt:30,updatedAt:30,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:'',tags:['IT'],checklist:[{text:'Check',done:false}],history:[{id:'h1',author,text:'Created',createdAt:30}],lastChange:{label:'New',summary:'Shared',details:['Created'],historyText:'Created'}});
const completed={...todo,ownerUid:'alice',completed:true,completedAt:30,updatedAt:30,revision:5};
const receipt={taskId:'task-new',sourceRevision:4,completedRevision:5,committedAt:30};
const patch={[taskPath]:task(),[todoPath]:completed,[receiptPath]:receipt};

test('candidate task creation and owner promotion receipt contract',{timeout:120000},async t=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const who=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
    const alice=who('alice'),bob=who('bob'),chief=who('chief');
    const at=(ctx,p)=>p?ref(ctx.database(),p):ref(ctx.database());
    const restore=()=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),bob:member('Bob','viewer'),chief:member('Chief','admin'),retired:member('Retired','editor',false)},'room-b':{alice:member('Alice','viewer')}},rooms:{'room-a':{tasks:{old:{id:'old',title:'Legacy',createdBy:'Alice',updatedBy:'Alice',revision:2,legacy:{keep:true}}}}},boardPrivateV1:{'room-a':{alice:{todos:{'todo-a':todo}},bob:{todos:{'todo-b':{...todo,id:'todo-b',owner:'Bob'}}}}}}));
    const unchanged=()=>admin(async db=>{assert.equal((await get(ref(db,taskPath))).exists(),false);assert.equal((await get(ref(db,receiptPath))).exists(),false);assert.deepEqual((await get(ref(db,todoPath))).val(),todo);});
    await t.test('normal task creation is independent of private receipts and legacy edit still works',async()=>{
      await restore();
      for(const ctx of [bob,who('retired'),who('outsider'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()])await assertFails(set(at(ctx,taskPath),task()));
      await assertFails(set(at(alice,'rooms/room-b/tasks/task-new'),task()));
      await assertSucceeds(set(at(alice,taskPath),task()));
      await assertSucceeds(set(at(chief,room+'tasks/admin-task'),task('admin-task','Chief')));
      await assertSucceeds(update(at(alice,room+'tasks/old'),{title:'Edited',revision:3}));
      assert.deepEqual((await get(at(alice,room+'tasks/old/legacy'))).val(),{keep:true});
    });
    await t.test('new record shape, identity, initial revision and relationship boundaries',async()=>{
      await restore();
      for(const invalid of [{...task(),id:'wrong'},{...task(),revision:2},{...task(),createdBy:'Bob'},{...task(),updatedBy:'Bob'},{...task(),title:''},{...task(),title:8},{...task(),createdAt:-1},{...task(),priority:'bad'},{...task(),ownerUid:'alice'},{...task(),todoId:'todo-a'},{...task(),nextRecurringTaskId:'old'},{...task(),recurrenceRule:{...task().recurrenceRule,private:'x'}},{...task(),checklist:[{text:'Check',done:'true'}]},{...task(),history:[{id:'h1',author:'Bob',text:'Forged',createdAt:30}]},{...task(),comments:[{text:'Forged'}]}])await assertFails(set(at(alice,taskPath),invalid));
      await assertFails(set(at(alice,room+'tasks'),{'task-new':task()}));
      await assertFails(set(at(alice,taskPath+'/title'),'partial create'));
      await unchanged();
    });
    await t.test('one atomic promotion creates all three records and receipt read is owner-only',async()=>{
      await restore();await assertSucceeds(update(at(alice),patch));
      assert.equal((await get(at(alice,taskPath+'/revision'))).val(),1);
      assert.deepEqual((await get(at(alice,todoPath))).val(),completed);
      assert.deepEqual((await get(at(alice,receiptPath))).val(),receipt);
      for(const ctx of [bob,chief,who('outsider'),env.unauthenticatedContext()])await assertFails(get(at(ctx,receiptPath)));
      for(const p of ['',own,own+'todoPromotions',own+'todoPromotions/todo-a'])await assertFails(get(at(alice,p)));
      await assertFails(set(at(alice,receiptPath),null));await assertFails(set(at(alice,receiptPath),{...receipt,committedAt:31}));
    });
    await t.test('receipt without source transition or new task, wrong revision and mixed scope fail atomically',async()=>{
      await restore();
      for(const invalid of [{[receiptPath]:receipt},{[receiptPath]:receipt,[taskPath]:task()},{[receiptPath]:receipt,[todoPath]:completed},{...patch,[todoPath]:{...completed,text:'Changed'}},{...patch,[todoPath]:{...completed,revision:6}},{...patch,[receiptPath]:{...receipt,sourceRevision:3}},{...patch,[receiptPath]:{...receipt,taskId:'old'}},{...patch,[receiptPath]:{...receipt,taskId:'../old'}},{...patch,[receiptPath]:{...receipt,unknown:true}},{...patch,[other+'todos/todo-b']:{...todo,id:'todo-b',owner:'Bob',revision:5}}]){
        await assertFails(update(at(alice),invalid));await unchanged();
      }
      await assertFails(update(at(chief),patch));await unchanged();
    });
    await t.test('competing promotions on the same revision cannot both create receipts or tasks',async()=>{
      await restore();const rivalPath=room+'tasks/task-rival';
      const rival={[rivalPath]:task('task-rival'),[todoPath]:completed,[receiptPath]:{...receipt,taskId:'task-rival'}};
      const results=await Promise.allSettled([update(at(alice),patch),update(at(who('alice')),rival)]);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);
      await admin(async db=>{const saved=(await get(ref(db,receiptPath))).val();assert.ok(['task-new','task-rival'].includes(saved.taskId));assert.equal((await get(ref(db,taskPath))).exists(),saved.taskId==='task-new');assert.equal((await get(ref(db,rivalPath))).exists(),saved.taskId==='task-rival');});
      await assertFails(update(at(alice),patch));await assertFails(update(at(alice),rival));
      await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(get(at(who('alice'),receiptPath)));
    });
  }finally{await env.cleanup();}
});
