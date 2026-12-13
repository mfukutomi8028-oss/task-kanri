// Synthetic RTDB Rules feasibility only. Never import the live board config.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {get,ref,set,update,onValue,runTransaction} from 'firebase/database';

const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
const room='rooms/room-a/',personal='boardPrivateV1/room-a/',membership='boardAccessV1/room-a/';
const account=(displayName,role,approved=true)=>({displayName,role,approved});
const task={id:'task-a',title:'Synthetic task',description:'Preserve this',createdBy:'Alice',updatedBy:'Alice',revision:1,history:[{text:'Legacy history'}]};
const taskB={...task,id:'task-b',title:'Second synthetic task'};
const todo=(id,owner)=>({id,owner,text:'Synthetic private ToDo',memo:'Private',completed:false,completedAt:0,order:0,revision:1,createdAt:1,updatedAt:1});
const taskPath=room+'tasks/task-a',taskBPath=room+'tasks/task-b',todoPath=personal+'alice/todos/todo-a';

// Fail closed if invoked without the isolated emulator started by the CLI.
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)
  throw Error('Run only with the dedicated demo database emulator');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');

test('native login direct database access and atomic revision feasibility', {timeout:120000}, async t=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const admin=async fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    // Each task-write subtest starts from the same authoritative baseline.
    // Earlier tests deliberately advance revisions, so re-seed before testing
    // another write contract rather than accidentally testing a stale revision.
    const resetTaskFixtures=()=>admin(db=>set(ref(db,room+'tasks'),{'task-a':task,'task-b':taskB}));
    // Firebase requires an omitted path for a root reference, not an empty string.
    const at=(ctx,path)=>path===''?ref(ctx.database()):ref(ctx.database(),path);
    const verified=(uid,options={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...options});
    await admin(db=>set(ref(db),{
      boardAccessV1:{'room-a':{alice:account('Alice','editor'),bob:account('Bob','viewer'),chief:account('Chief','admin'),retired:account('Retired','editor',false),longName:account('LongDisplayName','editor'),spacedName:account('Alice Smith','editor')},'room-b':{bob:account('Bob','editor')}},
      rooms:{'room-a':{tasks:{'task-a':task,'task-b':taskB},schedules:{s1:{title:'Shared schedule'}},knowledge:{k1:{title:'Shared knowledge'}},businessMemos:{m1:{body:'Shared memo'}},taskStarts:{'task-a':{at:1,date:''}},meta:{users:['Alice','Bob'],categories:['IT'],statusesByUser:{bob:['Private']}},todos:{old:{owner:'Bob',text:'Legacy private'}},personalStickyNotes:{bob:{old:{text:'Legacy private'}}},workflowV152:{inbox:{bob:{old:{text:'Legacy private'}}}}},'room-b':{tasks:{other:{title:'Other room'}}}},
      boardPrivateV1:{'room-a':{alice:{todos:{'todo-a':todo('todo-a','Alice')},stickyNotes:{s1:{text:'Alice only'}},workflowV1:{inbox:{i1:{text:'Alice only'}},reminders:{r1:{text:'Alice only'}}},statusSettings:{statuses:['Alice only']}},bob:{todos:{'todo-b':todo('todo-b','Bob')}}}}
    }));
    const alice=verified('alice'),bob=verified('bob'),chief=verified('chief'),retired=verified('retired'),outsider=verified('outsider'),longName=verified('longName'),spacedName=verified('spacedName');
    const oauth=verified('alice',{firebase:{sign_in_provider:'google.com'}});
    const anonymous=verified('alice',{firebase:{sign_in_provider:'anonymous'}}),unverified=verified('alice',{email_verified:false}),signedOut=env.unauthenticatedContext();
    await t.test('approved members read existing shared collections and only their own membership',async()=>{
      for(const leaf of ['tasks','schedules','knowledge','businessMemos','taskStarts','meta/users','meta/categories']){
        for(const who of [alice,bob,chief])await assertSucceeds(get(at(who,room+leaf)));
        for(const who of [retired,outsider,anonymous,oauth,unverified,signedOut,longName,spacedName])await assertFails(get(at(who,room+leaf)));
      }
      assert.deepEqual((await assertSucceeds(get(at(alice,membership+'alice')))).val(),account('Alice','editor'));
      assert.equal((await assertSucceeds(get(at(retired,membership+'retired')))).val().approved,false);
      assert.equal((await assertSucceeds(get(at(longName,membership+'longName')))).val().displayName,'LongDisplayName');
      assert.equal((await assertSucceeds(get(at(spacedName,membership+'spacedName')))).val().displayName,'Alice Smith');
      assert.equal((await assertSucceeds(get(at(outsider,membership+'outsider')))).exists(),false);
      for(const who of [bob,chief,outsider,anonymous,oauth,unverified,signedOut])await assertFails(get(at(who,membership+'alice')));
      await assertFails(get(at(alice,'rooms/room-b/tasks')));
      await assertSucceeds(get(at(bob,'rooms/room-b/tasks')));
      for(const who of [alice,chief])await assertFails(set(at(who,membership+'alice/role'),'admin'));
    });
    await t.test('private and legacy data cannot be exposed by parent reads',async()=>{
      for(const leaf of ['todos','stickyNotes','workflowV1','statusSettings']){
        await assertSucceeds(get(at(alice,personal+'alice/'+leaf)));
        for(const who of [bob,chief,retired,outsider,anonymous,oauth,unverified,signedOut])await assertFails(get(at(who,personal+'alice/'+leaf)));
      }
      for(const path of ['','rooms','rooms/room-a',room+'meta',room+'meta/statusesByUser',room+'todos',room+'personalStickyNotes',room+'workflowV152','boardAccessV1',membership,'boardPrivateV1',personal,personal+'alice'])await assertFails(get(at(alice,path)));
      await assertFails(get(at(alice,personal+'bob/todos')));
      await assertSucceeds(get(at(bob,personal+'bob/todos')));
    });
    await t.test('viewer may change only their own private status settings with a single revision step',async()=>{
      const own=personal+'bob/statusSettings';
      const next={statuses:['未着手','進行中','完了'],revision:1,updatedAt:2};
      const aliceSettings=personal+'alice/statusSettings';
      await admin(db=>set(ref(db,aliceSettings),{...next,updatedAt:1}));
      await assertSucceeds(set(at(bob,own),next));
      // Both foreign targets have a valid current revision; deny ownership,
      // not an unrelated invalid-revision or legacy-schema condition.
      const edit={...next,revision:2,updatedAt:3};
      await assertFails(set(at(bob,aliceSettings),edit));
      await assertFails(set(at(alice,own),edit));
      await assertSucceeds(set(at(alice,aliceSettings),edit));
      await assertFails(set(at(bob,own),{...next,revision:3,updatedAt:3}));
      await assertFails(set(at(bob,own),{...next,revision:2,updatedAt:3,unexpected:true}));
    });
    await t.test('existing record transaction needs no custom API and denies invalid revisions or roles',async()=>{
      await resetTaskFixtures();
      const target=at(alice,taskPath);let stop;
      try{
        await new Promise((resolve,reject)=>{stop=onValue(target,resolve,reject);});
        const result=await assertSucceeds(runTransaction(target,current=>current?.revision===1?{...current,title:'Edited',revision:2}:undefined,{applyLocally:false}));
        assert.equal(result.committed,true);assert.equal(result.snapshot.val().title,'Edited');
        assert.equal(result.snapshot.val().history[0].text,'Legacy history');
      }finally{stop?.();}
      const changed={...task,title:'Edited',revision:2};
      await assertFails(set(target,{...changed,title:'Stale'}));
      await assertFails(set(target,{...changed,revision:3,updatedBy:'Bob'}));
      await assertFails(set(target,null));
      await assertFails(set(at(bob,taskPath),{...changed,revision:3,updatedBy:'Bob'}));
      await assertFails(set(at(retired,taskPath),{...changed,revision:3,updatedBy:'Retired'}));
      for(const who of [outsider,anonymous,oauth,unverified,signedOut])await assertFails(set(at(who,taskPath),{...changed,revision:3}));
      await assertFails(set(at(alice,room+'tasks/new'),{...task,id:'new'}));
      await assertFails(set(at(alice,room+'meta/users'),['Forged']));
      await assertFails(set(at(alice,'rooms/room-a'),{tasks:{'task-a':changed}}));
    });
    await t.test('editor bulk updates multiple task leaves atomically without a room-root read',async()=>{
      await resetTaskFixtures();
      const root=at(alice,'');
      const nextA={...task,title:'Bulk A',updatedBy:'Alice',revision:2};
      const nextB={...taskB,title:'Bulk B',updatedBy:'Alice',revision:2};
      await assertSucceeds(update(root,{[taskPath]:nextA,[taskBPath]:nextB}));
      const staleA={...nextA,title:'Must roll back',revision:3};
      // task-b is also currently revision 2; revision 4 must be rejected
      // while task-a's revision 3 is otherwise valid, proving atomic rollback.
      const staleB={...nextB,title:'Stale revision',revision:4};
      await assertFails(update(root,{[taskPath]:staleA,[taskBPath]:staleB}));
      await assertFails(update(at(bob,''),{[taskPath]:{...nextA,title:'Viewer attempt',updatedBy:'Bob',revision:3}}));
      await admin(async db=>{
        assert.deepEqual((await get(ref(db,taskPath))).val(),nextA);
        assert.deepEqual((await get(ref(db,taskBPath))).val(),nextB);
      });
    });
    await t.test('one atomic update can span shared and own private records; one rejection aborts all',async()=>{
      await resetTaskFixtures();
      const root=at(alice,''),changed={...task,title:'Together',revision:2},own={...todo('todo-a','Alice'),completed:true,completedAt:2,updatedAt:2,revision:2};
      await assertSucceeds(update(root,{[taskPath]:changed,[todoPath]:own}));
      const freshTask={...changed,title:'Must not persist',revision:3};
      const freshOwn={...own,text:'Must not persist',updatedAt:3,revision:3};
      const bobPath=personal+'bob/todos/todo-b';
      const bobEdit={...todo('todo-b','Bob'),text:'My edit',revision:2,updatedAt:3};
      // Change only one condition at a time so a passing denial cannot hide
      // an independent failure in revision enforcement or UID isolation.
      await assertFails(update(root,{[taskPath]:freshTask,[todoPath]:{...freshOwn,revision:2}}));
      await assertFails(update(root,{[taskPath]:{...freshTask,revision:4},[todoPath]:freshOwn}));
      await assertFails(update(root,{[taskPath]:freshTask,[bobPath]:bobEdit}));
      await assertFails(update(root,{[taskPath]:freshTask,[bobPath]:{...bobEdit,owner:'Alice'}}));
      await assertFails(set(at(alice,todoPath),{...own,owner:'Bob',revision:3}));
      // Owners may now delete their own ToDo; another account must still be denied.
      await assertFails(set(at(bob,todoPath),null));
      await admin(async db=>{
        assert.deepEqual((await get(ref(db,taskPath))).val(),changed);
        assert.deepEqual((await get(ref(db,todoPath))).val(),own);
        assert.deepEqual((await get(ref(db,personal+'bob/todos/todo-b'))).val(),todo('todo-b','Bob'));
      });
      await assertSucceeds(set(at(bob,bobPath),bobEdit));
      await admin(db=>set(ref(db,membership+'alice/approved'),false));
      // New context avoids a locally cached SDK value; same issued token claims.
      const revoked=verified('alice');
      await assertFails(get(at(revoked,taskPath)));
      await assertFails(set(at(revoked,taskPath),freshTask));
      await assertFails(get(at(revoked,todoPath)));
      assert.equal((await assertSucceeds(get(at(revoked,membership+'alice')))).val().approved,false);
    });
  }finally{await env.cleanup();}
});
