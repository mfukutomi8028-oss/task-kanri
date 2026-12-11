// New owner-collection operations only. Never connect to the production board.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {get,ref,set,onValue,runTransaction} from 'firebase/database';

const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)
  throw Error('Run only with the dedicated demo database emulator');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const base='boardPrivateV1/room-a/';
const membership='boardAccessV1/room-a/';
const record=(id,owner,order)=>({id,owner,text:'Synthetic '+id,memo:'Keep',completed:false,completedAt:0,order,revision:1,createdAt:1,updatedAt:1});

test('native private ToDo collection preserves ordinary create, edit, reorder and delete with owner isolation',{timeout:120000},async()=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const who=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
    const a=record('todo-a','Alice',0),b=record('todo-b','Alice',1024),other=record('todo-other','Bob',0),c=record('todo-c','Alice',-1024);
    await admin(db=>set(ref(db),{
      boardAccessV1:{'room-a':{alice:{approved:true,role:'viewer',displayName:'Alice'},bob:{approved:true,role:'admin',displayName:'Bob'},retired:{approved:false,role:'editor',displayName:'Retired'}}},
      boardPrivateV1:{'room-a':{alice:{todos:{'todo-a':a,'todo-b':b},stickyNotes:{s1:{text:'Private'}}},bob:{todos:{'todo-other':other}}}}
    }));
    const alice=who('alice'),bob=who('bob'),retired=who('retired'),unverified=who('alice',{email_verified:false});
    const target=ref(alice.database(),base+'alice/todos');
    let stop;
    try{
      await new Promise((resolve,reject)=>{stop=onValue(target,resolve,reject);});
      const created=await assertSucceeds(runTransaction(target,current=>({...current,'todo-c':c}),{applyLocally:false}));
      assert.equal(created.committed,true);
      assert.deepEqual(created.snapshot.val(),{'todo-a':a,'todo-b':b,'todo-c':c});
      const reordered=await assertSucceeds(runTransaction(target,current=>({...current,
        'todo-a':{...current['todo-a'],order:1024,revision:2,updatedAt:2},
        'todo-b':{...current['todo-b'],order:0,revision:2,updatedAt:2}
      }),{applyLocally:false}));
      assert.equal(reordered.committed,true);
      const expected={'todo-a':{...a,order:1024,revision:2,updatedAt:2},'todo-b':{...b,order:0,revision:2,updatedAt:2},'todo-c':c};
      assert.deepEqual(reordered.snapshot.val(),expected);
      // A collection write must not bypass record validation.
      await assertFails(set(target,{...expected,'todo-a':{...expected['todo-a'],text:'Stale'}}));
      await assertFails(set(target,{...expected,'todo-a':{...expected['todo-a'],owner:'Bob',revision:3}}));
      await assertFails(set(target,{...expected,'todo-a':{...expected['todo-a'],createdAt:999,revision:3}}));
      await assertFails(set(target,{...expected,'todo-a':{...expected['todo-a'],revision:4}}));
      await assertFails(set(target,{...expected,'todo-c':{...c,text:'x'.repeat(101),revision:2}}));
      await assertFails(set(target,{...expected,'todo-c':{...c,ownerUid:'bob',revision:2}}));
      await assertFails(set(target,{...expected,'todo-c':{...c,unexpected:'field',revision:2}}));
      await assertFails(set(target,{...expected,'bad-id':record('wrong-id','Alice',5)}));
      await assertFails(set(target,{...expected,'new-id':{...record('new-id','Alice',5),revision:2}}));
      for(const ctx of [bob,retired,unverified,env.unauthenticatedContext()])await assertFails(set(ref(ctx.database(),base+'alice/todos'),{}));
      await assertFails(set(ref(bob.database(),base+'alice/todos/todo-c'),null));
      await assertFails(set(ref(alice.database(),base+'bob/todos'),null));
      await assertFails(set(ref(alice.database(),base+'alice'),null));
      await assertFails(set(ref(alice.database(),base+'alice/stickyNotes/s1'),null));
      const edited=await assertSucceeds(runTransaction(ref(alice.database(),base+'alice/todos/todo-c'),current=>({...current,text:'Edited',revision:2,updatedAt:3}),{applyLocally:false}));
      assert.equal(edited.committed,true);
      const deleted=await assertSucceeds(runTransaction(ref(alice.database(),base+'alice/todos/todo-c'),()=>null,{applyLocally:false}));
      assert.equal(deleted.committed,true);delete expected['todo-c'];
      await admin(async db=>{
        assert.deepEqual((await get(ref(db,base+'alice/todos'))).val(),expected);
        assert.deepEqual((await get(ref(db,base+'bob/todos'))).val(),{'todo-other':other});
        assert.deepEqual((await get(ref(db,base+'alice/stickyNotes'))).val(),{s1:{text:'Private'}});
      });
      await admin(db=>set(ref(db,membership+'alice/approved'),false));
      const revoked=who('alice');
      await assertFails(get(ref(revoked.database(),base+'alice/todos')));
      await assertFails(set(ref(revoked.database(),base+'alice/todos/todo-a'),null));
    }finally{stop?.();}
  }finally{await env.cleanup();}
});
