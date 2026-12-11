// Proof only: synthetic paths and in-memory Rules, NEVER a deployment config.
// This probes a restricted Admin SDK actor and a co-located receipt, not the
// current board schema, actual domain mutations, or production credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {get,ref,set} from 'firebase/database';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getDatabase} from 'firebase-admin/database';

const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated loopback demo emulator required');
const memberPath='proofAccess/room-a/alice',sharedPath='proofRooms/room-a/shared';
const member={approved:true,role:'editor',epoch:1};
const original={tasks:{a:{id:'a',revision:3},b:{id:'b',revision:5}}};
const receipt={operationId:'op-a',sourceRevision:3,targetRevision:5,committedAt:100};
const proposed={tasks:{a:{id:'a',revision:4},b:{id:'b',revision:6}},receipts:{'op-a':receipt}};
const membership="root.child('proofAccess').child($room).child(auth.token.memberUid)";
const actor="auth != null && auth.uid === 'proof-only-service' && auth.token.proof === 'synthetic-v1' && auth.token.roomId === $room && auth.token.memberUid === 'alice' && "+membership+".child('approved').val() === true && "+membership+".child('role').val() === 'editor' && "+membership+".child('epoch').val() === auth.token.epoch";
const reader="auth != null && auth.uid === 'alice' && auth.token.email_verified === true && auth.token.firebase.sign_in_provider === 'password' && root.child('proofAccess').child($room).child(auth.uid).child('approved').val() === true";
// The parent grant is ONLY for a synthetic trusted actor on a synthetic shared
// subtree. It intentionally does not represent complete task schema validation.
const rules=JSON.stringify({rules:{'.read':false,'.write':false,proofRooms:{$room:{shared:{'.read':actor,'.write':actor,'.validate':"newData.hasChildren(['tasks'])",tasks:{'.read':reader,$id:{'.validate':"newData.hasChildren(['id','revision']) && newData.child('id').val() === $id && newData.child('revision').isNumber()"}},receipts:{$id:{'.validate':"newData.hasChildren(['operationId','sourceRevision','targetRevision','committedAt']) && newData.child('operationId').val() === $id && newData.child('committedAt').isNumber()"}}}}}}});
const denied=promise=>assert.rejects(promise,error=>/permission[ _-]denied/i.test(String(error?.code)+' '+String(error?.message)));

test('synthetic scoped commit and external membership fence',{timeout:120000},async t=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  let app;
  try{
    const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const reset=()=>admin(db=>set(ref(db),{proofAccess:{'room-a':{alice:member},'room-b':{alice:member}},proofRooms:{'room-a':{shared:original,private:{secret:'synthetic-private'}},'room-b':{shared:original}}}));
    const stored=()=>admin(async db=>(await get(ref(db,sharedPath))).val());
    const changeMember=patch=>admin(db=>set(ref(db,memberPath),{...member,...patch}));
    app=initializeApp({projectId,databaseURL:'https://'+projectId+'.firebaseio.com',databaseAuthVariableOverride:{uid:'proof-only-service',token:{proof:'synthetic-v1',roomId:'room-a',memberUid:'alice',epoch:1}}},'shared-commit-proof');
    const db=getDatabase(app),shared=db.ref(sharedPath);
    // Keep the real listener open so a cold transaction is not mistaken for
    // a revision conflict. No synthetic transaction adapter is used.
    async function withWarmShared(fn){
      let listener;
      try{
        await new Promise((resolve,reject)=>{listener=shared.on('value',snap=>resolve(snap.val()),reject)});
        return await fn();
      }finally{if(listener)shared.off('value',listener);}
    }
    const apply=current=>{
      if(current?.tasks?.a?.revision!==3||current?.tasks?.b?.revision!==5||current?.receipts?.['op-a'])return undefined;
      return {...current,tasks:{...current.tasks,a:{...current.tasks.a,revision:4},b:{...current.tasks.b,revision:6}},receipts:{...current.receipts,'op-a':receipt}};
    };
    await t.test('one real transaction commits both records and receipt together',async()=>{
      await reset();
      const result=await withWarmShared(()=>shared.transaction(apply,undefined,false));
      assert.equal(result.committed,true);assert.deepEqual(await stored(),proposed);
    });
    await t.test('stale intent cannot apply again or replace the committed receipt',async()=>{
      // Re-seed explicitly: this test is independent of the preceding result.
      await reset();await admin(db=>set(ref(db,sharedPath),proposed));
      const result=await withWarmShared(()=>shared.transaction(apply,undefined,false));
      assert.equal(result.committed,false);assert.deepEqual(await stored(),proposed);
    });
    await t.test('already-read intent is denied when approval is revoked before write',async()=>{
      await reset();assert.deepEqual((await shared.once('value')).val(),original);
      await changeMember({approved:false});
      await denied(shared.set(proposed));assert.deepEqual(await stored(),original);
    });
    await t.test('role downgrade or changed membership epoch also denies the old actor',async()=>{
      for(const patch of [{role:'viewer'},{epoch:2}]){
        await reset();assert.deepEqual((await shared.once('value')).val(),original);
        await changeMember(patch);await denied(shared.set(proposed));assert.deepEqual(await stored(),original);
      }
    });
    await t.test('restricted actor cannot access private sibling, other room or database root',async()=>{
      await reset();
      for(const path of ['proofRooms/room-a/private','proofRooms/room-b/shared','proofAccess/room-a','proofRooms/room-a','']){
        const target=path?db.ref(path):db.ref();
        await denied(target.once('value'));await denied(target.set({unexpected:true}));
      }
      assert.deepEqual(await stored(),original);
      assert.equal(await admin(async db=>(await get(ref(db,'proofRooms/room-a/private/secret'))).val()),'synthetic-private');
    });
    await t.test('ordinary account cannot use the privileged transaction or read its receipt',async()=>{
      await reset();await admin(db=>set(ref(db,sharedPath),proposed));
      const alice=env.authenticatedContext('alice',{email_verified:true,firebase:{sign_in_provider:'password'},proof:'synthetic-v1',roomId:'room-a',memberUid:'alice',epoch:1}).database();
      assert.equal((await get(ref(alice,sharedPath+'/tasks/a/revision'))).val(),4);
      for(const path of [sharedPath,sharedPath+'/receipts/op-a','proofAccess/room-a/alice'])await denied(get(ref(alice,path)));
      await denied(set(ref(alice,sharedPath),original));await denied(set(ref(alice,sharedPath+'/tasks/a/revision'),5));
      await denied(set(ref(alice,memberPath+'/role'),'editor'));assert.deepEqual(await stored(),proposed);
    });
    await t.test('one invalid changed record rejects the entire synthetic write',async()=>{
      await reset();
      await denied(shared.set({...proposed,tasks:{...proposed.tasks,b:{id:'b',revision:'invalid'}}}));
      assert.deepEqual(await stored(),original);
    });
  }finally{
    try{if(app)await deleteApp(app);}finally{await env.cleanup();}
  }
});
