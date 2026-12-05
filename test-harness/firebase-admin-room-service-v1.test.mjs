import test from 'node:test';
import assert from 'node:assert/strict';
import {createFirebaseAdminRoomServiceV1} from '../security/firebase-admin-room-service-v1.mjs';

const project='task-kanri-2ad16';
const databaseURL='https://task-kanri-2ad16-default-rtdb.firebaseio.com';
function fixture(){
  const app={options:{projectId:project,databaseURL}},store={},paths=[];
  const auth={app,async verifyIdToken(token,checkRevoked){return {uid:'alice',token,checkRevoked};}};
  const database={app,ref(path){
    paths.push(path);
    return {
      async get(){return {val:()=>structuredClone(store[path]??null)};},
      on(event,listener){assert.equal(event,'value');queueMicrotask(()=>listener({val:()=>structuredClone(store[path]??null)}));},
      off(event,listener){assert.equal(event,'value');assert.equal(typeof listener,'function');},
      async transaction(update){
        const current=structuredClone(store[path]??null),next=update(current);
        if(next===undefined)return {committed:false,snapshot:{val:()=>structuredClone(store[path]??null)}};
        store[path]=structuredClone(next);
        return {committed:true,snapshot:{val:()=>structuredClone(store[path])}};
      }
    };
  }};
  const service=createFirebaseAdminRoomServiceV1({app,auth,database,expectedProjectId:project,databaseURL,
    environment:{},now:()=>1234,makeId:()=>'01234567-89ab-cdef-0123-456789abcdef'});
  return {service,store,paths,app,auth,database};
}

test('production adapter binds exact project, database, Admin instances and trusted utilities',async()=>{
  const {service}=fixture();
  assert.equal(service.expectedProjectId,project);
  assert.deepEqual(await service.verifyIdToken('synthetic-token',true),{
    uid:'alice',token:'synthetic-token',checkRevoked:true
  });
  assert.equal(service.now(),1234);
  assert.equal(service.makeTaskId(),'task_0123456789abcdef0123456789abcdef');
  assert.equal(Object.isFrozen(service),true);
});

test('production adapter rejects demo projects, emulator hosts and mismatched Admin instances',()=>{
  const {app,auth,database}=fixture();
  const base={app,auth,database,expectedProjectId:project,databaseURL,environment:{}};
  assert.throws(()=>createFirebaseAdminRoomServiceV1({...base,expectedProjectId:'demo-task-kanri-v568',
    app:{options:{projectId:'demo-task-kanri-v568',databaseURL}}}),/configuration rejected/);
  for(const environment of [
    {FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'},
    {FIREBASE_DATABASE_EMULATOR_HOST:'127.0.0.1:9001'}
  ])assert.throws(()=>createFirebaseAdminRoomServiceV1({...base,environment}),/configuration rejected/);
  for(const databaseURL of ['http://localhost:9000','https://127.0.0.2','https://[::1]','https://firebase.local'])
    assert.throws(()=>createFirebaseAdminRoomServiceV1({...base,databaseURL,app:{options:{projectId:project,databaseURL}}}),/configuration rejected/);
  assert.throws(()=>createFirebaseAdminRoomServiceV1({...base,app:{options:{projectId:'other-project',databaseURL}}}),/configuration rejected/);
  assert.throws(()=>createFirebaseAdminRoomServiceV1({...base,auth:{...auth,app:{}}}),/configuration rejected/);
  assert.throws(()=>createFirebaseAdminRoomServiceV1({...base,database:{...database,app:{}}}),/configuration rejected/);
});

test('identity binding requires approved active identity, membership role and unique display name',async()=>{
  const {service,store,paths}=fixture();
  store['roomsV2/room-a/access/members/alice']='editor';
  store['roomsV2/room-a/internal/identities']={
    alice:{displayName:'職員A',approved:true},
    bob:{displayName:'職員B',approved:true}
  };
  assert.deepEqual(await service.readIdentityBinding('room-a','alice'),{
    role:'editor',displayName:'職員A',approved:true
  });
  assert.equal(paths.includes('roomsV2/room-a/access/members/alice'),true);
  assert.equal(paths.includes('roomsV2/room-a/internal/identities'),true);
  store['roomsV2/room-a/internal/identities'].bob.displayName='職員A';
  assert.equal(await service.readIdentityBinding('room-a','alice'),null);
  store['roomsV2/room-a/internal/identities'].bob.displayName='職員B';
  store['roomsV2/room-a/internal/identities'].alice.suspendedAt=1;
  assert.equal(await service.readIdentityBinding('room-a','alice'),null);
  delete store['roomsV2/room-a/internal/identities'].alice.suspendedAt;
  store['roomsV2/room-a/internal/identities'].alice.approved=false;
  assert.equal(await service.readIdentityBinding('room-a','alice'),null);
});

test('room reads and writes are restricted to one validated roomsV2 root transaction',async()=>{
  const {service,store,paths}=fixture();
  store['roomsV2/room-a']={access:{members:{alice:'editor'}},shared:{tasks:{keep:{revision:1}}}};
  assert.deepEqual(await service.readRoom('room-a'),store['roomsV2/room-a']);
  const result=await service.transactRoom('room-a',current=>({
    ...current,shared:{...current.shared,tasks:{...current.shared.tasks,added:{revision:1}}}
  }));
  assert.equal(result.committed,true);
  assert.deepEqual(result.snapshot.val(),store['roomsV2/room-a']);
  assert.equal(paths.every(path=>path.startsWith('roomsV2/room-a')),true);
  assert.equal(paths.some(path=>path.startsWith('rooms/')),false);
  await assert.rejects(()=>service.readRoom('../other'),/Invalid room ID/);
  await assert.rejects(()=>service.transactRoom('room-a',null),/callback required/);
});

test('aborted transaction leaves the room unchanged and releases the read listener',async()=>{
  const {service,store}=fixture();
  store['roomsV2/room-a']={value:1};
  const before=structuredClone(store['roomsV2/room-a']);
  const result=await service.transactRoom('room-a',()=>undefined);
  assert.equal(result.committed,false);
  assert.deepEqual(store['roomsV2/room-a'],before);
});
