// Real demo SDK/Auth/RTDB. No new HTTP route and no production data.
import assert from 'node:assert/strict';
import {getDatabase} from 'firebase-admin/database';
import {handleRoomSharedStatusReview,handleRoomSharedStatusRetirement,handleRoomTaskLifecycle,handlePersonalStatusSettingsWrite} from '../../security/room-promotion-request-v572.mjs';
import {DEMO_PROJECT_V573,DEMO_DB_URL_V573} from '../../security/firebase-admin-staging-v573.mjs';

export async function verifyFormalSharedStatusTransaction({app,service,alice,bob}){
 if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9001'||app?.options?.projectId!==DEMO_PROJECT_V573||app?.options?.databaseURL!==DEMO_DB_URL_V573||service?.expectedProjectId!==DEMO_PROJECT_V573)throw Error('Local demo emulators required');
 const roomId='room-shared-status-transaction',room=getDatabase(app).ref('roomsV2/'+roomId);
 const read=async()=>(await room.get()).val();
 assert.equal(await read(),null,'isolated status transaction room must not exist');
 const done='\u5b8c\u4e86',open='\u672a\u7740\u624b',working='\u5bfe\u5fdc\u4e2d',source='Waiting A',target='Review A',replacement='Other A';
 const baseline=[source,replacement,done],row=(status,revision)=>({title:'Synthetic task',description:'Keep body',status,revision,recurrence:'none',completedAt:0,completedMemo:'',history:[{text:'Retain earlier history'}],comments:[{text:'Retain comment'}]});
 const initial={access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Status editor'},bob:{approved:true,displayName:'Status viewer'}},meta:{statuses:[source,done]}},shared:{tasks:{a:row(source,1),z:row(source,3),other:row(open,1)},schedules:{s:{relatedTaskId:'a',title:'Retain linked schedule'}}},personal:{alice:{statusSettings:{ownerUid:'alice',statuses:baseline},todos:{keep:{text:'Retain private item'}}},bob:{statusSettings:{ownerUid:'bob',statuses:[source,done]}}},operations:{unrelated:{keep:true}}};
 const run=(handler,intent,authorizationHeader=alice,adapter=service)=>handler({authorizationHeader,roomId,intent},adapter);
 const plain={kind:'rename-shared',requestId:'sharedRenameA',baseline,status:source,nextStatus:target};
 const ready=async intent=>{
  const before=await read(),review=await run(handleRoomSharedStatusReview,intent);
  assert.equal(review.status,'ready',JSON.stringify(review));assert.equal(review.count,2);assert.match(review.confirmation,/^[0-9a-f]{64}$/);
  assert.deepEqual(await read(),before);
  return {...intent,confirmation:review.confirmation};
 };
 const applied=(status,intent)=>({status,requestId:intent.requestId,count:2});
 const unchanged=(before,after)=>{
  assert.deepEqual(after.access,before.access);assert.deepEqual(after.internal,before.internal);
  assert.deepEqual(after.personal.bob,before.personal.bob);assert.deepEqual(after.personal.alice.todos,before.personal.alice.todos);
  assert.deepEqual(after.shared.tasks.other,before.shared.tasks.other);assert.deepEqual(after.shared.schedules,before.shared.schedules);
  assert.deepEqual(after.operations.unrelated,before.operations.unrelated);
 };
 function changed(before,after,status,statuses){
  unchanged(before,after);
  assert.deepEqual(after.personal.alice.statusSettings,{ownerUid:'alice',statuses});
  for(const key of ['a','z']){
   const previous=before.shared.tasks[key],current=after.shared.tasks[key];
   assert.equal(current.status,status);assert.equal(current.revision,previous.revision+1);assert.equal(current.completedAt,0);assert.equal(current.completedMemo,'');
   assert.equal(current.updatedBy,'Status editor');assert.equal(current.history.length,previous.history.length+1);assert.deepEqual(current.history.slice(0,-1),previous.history);
   assert.equal(current.history.at(-1).author,'Status editor');assert.ok(current.history.at(-1).text.includes(status));assert.deepEqual(current.comments,previous.comments);assert.equal(current.description,previous.description);
  }
 }
 try{
  await room.set(initial);
  const original=await read(),first=await ready(plain);
  assert.deepEqual(await run(handleRoomSharedStatusReview,{...plain,baseline:[source,done]},bob),{status:'forbidden'});
  assert.deepEqual(await run(handleRoomSharedStatusRetirement,first,bob),{status:'forbidden'});
  assert.deepEqual(await run(handlePersonalStatusSettingsWrite,first),{status:'invalid-request'});
  assert.deepEqual(await read(),original);
  // An actual ordinary write between review and bulk transaction invalidates
  // the full-room proof. Nothing in the original affected set may change.
  const competing={kind:'status',requestId:'competingOrdinary',taskKey:'other',expectedRevision:1,status:working,completedMemo:''};
  assert.deepEqual(await run(handleRoomTaskLifecycle,competing),{status:'applied',taskKey:'other',revision:2});
  const raced=await read();assert.deepEqual(await run(handleRoomSharedStatusRetirement,first),{status:'conflict'});assert.deepEqual(await read(),raced);
  assert.deepEqual(raced.personal,original.personal);assert.deepEqual(raced.shared.tasks.a,original.shared.tasks.a);assert.deepEqual(raced.shared.tasks.z,original.shared.tasks.z);
  // Real concurrent SDK transactions from the same reviewed room.
  const a=await ready(plain),b=await ready({...plain,requestId:'sharedRenameB'});
  const results=await Promise.all([run(handleRoomSharedStatusRetirement,a),run(handleRoomSharedStatusRetirement,b)]);
  assert.deepEqual(results.map(x=>x.status).sort(),['applied','conflict']);
  const winner=results[0].status==='applied'?a:b,loser=winner===a?b:a;
  assert.deepEqual(results.find(x=>x.status==='applied'),applied('applied',winner));assert.deepEqual(results.find(x=>x.status==='conflict'),{status:'conflict'});
  const renamed=await read();changed(raced,renamed,target,[target,replacement,done]);
  assert.equal(Object.hasOwn(renamed.operations.personalStatusSettingsWrites.alice,loser.requestId),false);
  assert.equal(Object.keys(renamed.operations.taskLifecycleWrites.alice).length,3);
  assert.deepEqual(await run(handleRoomSharedStatusRetirement,winner),applied('already-applied',winner));assert.deepEqual(await read(),renamed);
  // The trusted adapter reports a committed result, then loses its ACK.
  // Readback must show every delete/replacement effect together.
  const remove=await ready({kind:'delete-shared',requestId:'sharedRemoveA',baseline:[target,replacement,done],status:target,replacementStatus:replacement});
  let lostCount=0;
  const lost={...service,async transactRoom(id,apply){
   const result=await service.transactRoom(id,apply);assert.equal(result.committed,true);lostCount++;throw Error('Synthetic post-commit ACK loss');
  }};
  assert.deepEqual(await run(handleRoomSharedStatusRetirement,remove,alice,lost),{status:'indeterminate',retrySameRequestId:true});assert.equal(lostCount,1);
  const deleted=await read();changed(renamed,deleted,replacement,[replacement,done]);assert.equal(Object.keys(deleted.operations.taskLifecycleWrites.alice).length,5);
  assert.deepEqual(await run(handleRoomSharedStatusRetirement,remove),applied('already-applied',remove));
  assert.deepEqual(await run(handleRoomSharedStatusRetirement,winner),applied('already-applied',winner));assert.deepEqual(await read(),deleted);
  // Later ordinary status edits must not break historical proof or be rolled back.
  const ordinary={kind:'status',requestId:'laterOrdinary',taskKey:'a',expectedRevision:3,status:done,completedMemo:'Synthetic completion'};
  assert.deepEqual(await run(handleRoomTaskLifecycle,ordinary),{status:'applied',taskKey:'a',revision:4});
  const completed=await read();assert.equal(completed.shared.tasks.a.status,done);assert.equal(completed.shared.tasks.a.completedMemo,'Synthetic completion');assert.ok(completed.shared.tasks.a.completedAt>0);
  assert.deepEqual(await run(handleRoomSharedStatusRetirement,remove),applied('already-applied',remove));assert.deepEqual(await run(handleRoomSharedStatusRetirement,winner),applied('already-applied',winner));assert.deepEqual(await read(),completed);
  await room.child('access/members/alice').set('viewer');const revoked=await read();
  assert.deepEqual(await run(handleRoomSharedStatusRetirement,remove),{status:'forbidden'});assert.deepEqual(await read(),revoked);
  console.log('FORMAL_ORIGIN_SHARED_STATUS_TRANSACTION_EMULATOR_PASSED: demo only');
 }finally{await room.remove();assert.equal(await read(),null);}
}
