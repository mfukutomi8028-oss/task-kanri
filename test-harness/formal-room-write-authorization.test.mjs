import test from 'node:test';
import assert from 'node:assert/strict';
import {handleRoomTodoPromotionV572,handleRoomTaskEditV578} from '../security/room-promotion-request-v572.mjs';

const project='demo-task-kanri-v572';
const uid='alice';
const header='Bearer synthetic-token-alice';
const initial=()=>({
  access:{members:{alice:'editor',bob:'editor'}},
  internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},
  shared:{tasks:{task1:{id:'task1',title:'Before',description:'Previous',revision:1,history:[{body:'Original'}],legacyExtension:{keep:true}}}},
  personal:{alice:{todos:{todo1:{id:'todo1',ownerUid:'alice',text:'Own',revision:1,completed:false}}},bob:{todos:{foreign:{id:'foreign',ownerUid:'bob',text:'Foreign',revision:1,completed:false}}}}
});
const claims=()=>({uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'},role:'admin'});
const operations=[
  {name:'promotion',run:handleRoomTodoPromotionV572,intent:{todoId:'todo1',expectedRevision:1,requestId:'promote1',title:'New',description:'Text'},success:'created'},
  {name:'task edit',run:handleRoomTaskEditV578,intent:{taskKey:'task1',expectedRevision:1,requestId:'edit1',title:'After',description:'Edited'},success:'updated'}
];
function fixture(){
  let room=initial(),token=claims(),calls=0,writes=0,retry=null;
  const service={expectedProjectId:project,async verifyIdToken(value,checkRevoked){assert.equal(value,'synthetic-token-alice');assert.equal(checkRevoked,true);if(!token)throw Error('revoked');return structuredClone(token);},makeTaskId:()=> 'newTask',now:()=>1761876000000,
    async transactRoom(roomId,apply){assert.equal(roomId,'room-a');calls++;let next=apply(structuredClone(room));if(retry){retry(room);retry=null;next=apply(structuredClone(room));}if(next===undefined)return {committed:false,snapshot:{val:()=>structuredClone(room)}};room=structuredClone(next);writes++;return {committed:true,snapshot:{val:()=>structuredClone(room)}};}};
  return {service,setToken:value=>{token=value;},mutate:fn=>fn(room),retryWith:fn=>{retry=fn;},read:()=>structuredClone(room),stats:()=>({calls,writes})};
}
const request=op=>({authorizationHeader:header,roomId:'room-a',intent:structuredClone(op.intent)});
for(const op of operations){
  test(op.name+' requires verified password credentials before entering a transaction',async()=>{
    for(const value of [null,{...claims(),email_verified:false},{...claims(),email_verified:'true'},{...claims(),email_verified:undefined},{...claims(),firebase:{sign_in_provider:'anonymous'}},{...claims(),firebase:{sign_in_provider:'google.com'}},{...claims(),firebase:{sign_in_provider:'custom'}},{...claims(),firebase:undefined}]){
      const f=fixture();f.setToken(value);assert.deepEqual(await op.run(request(op),f.service),{status:'unauthenticated'});assert.deepEqual(f.stats(),{calls:0,writes:0});assert.deepEqual(f.read(),initial());
    }
  });
  test(op.name+' requires a current server-owned approval even for an editor',async()=>{
    for(const approval of [false,undefined,'true',null]){
      const f=fixture();f.mutate(r=>{r.internal.identities.alice.approved=approval;});const before=f.read();assert.deepEqual(await op.run(request(op),f.service),{status:'forbidden'});assert.deepEqual(f.stats(),{calls:1,writes:0});assert.deepEqual(f.read(),before);
    }
    const f=fixture();f.mutate(r=>{delete r.internal.identities.alice;});assert.deepEqual(await op.run(request(op),f.service),{status:'forbidden'});assert.equal(f.stats().writes,0);
  });
  test(op.name+' permits approved editor and admin but not viewer or missing membership',async()=>{
    for(const role of ['editor','admin','viewer',undefined]){
      const f=fixture();f.mutate(r=>{if(role===undefined)delete r.access.members.alice;else r.access.members.alice=role;});const before=f.read();const out=await op.run(request(op),f.service);
      if(role==='editor'||role==='admin'){
        assert.equal(out.status,op.success);assert.equal(f.stats().writes,1);const after=f.read();assert.deepEqual(after.personal.bob,before.personal.bob);assert.deepEqual(after.internal,before.internal);
        if(op.name==='task edit'){assert.deepEqual(after.shared.tasks.task1.history,before.shared.tasks.task1.history);assert.deepEqual(after.shared.tasks.task1.legacyExtension,before.shared.tasks.task1.legacyExtension);assert.equal(after.shared.tasks.task1.revision,2);}else{assert.equal(after.personal.alice.todos.todo1.completed,true);assert.equal(after.shared.tasks.newTask.revision,1);}
      }else{assert.deepEqual(out,{status:'forbidden'});assert.deepEqual(f.read(),before);assert.equal(f.stats().writes,0);}
    }
  });
  test(op.name+' rechecks approval during a transaction retry',async()=>{
    const f=fixture();f.retryWith(r=>{r.internal.identities.alice.approved=false;});assert.deepEqual(await op.run(request(op),f.service),{status:'forbidden'});assert.equal(f.stats().writes,0);const expected=initial();expected.internal.identities.alice.approved=false;assert.deepEqual(f.read(),expected);
  });
  test(op.name+' rejects replay after approval withdrawal without exposing prior result',async()=>{
    const f=fixture();assert.equal((await op.run(request(op),f.service)).status,op.success);assert.equal((await op.run(request(op),f.service)).status,'already-applied');f.mutate(r=>{r.internal.identities.alice.approved=false;});const before=f.read();assert.deepEqual(await op.run(request(op),f.service),{status:'forbidden'});assert.deepEqual(f.read(),before);assert.equal(f.stats().writes,1);
  });
}
test('promotion does not permit an approved editor to take over a different owner todo',async()=>{
  const f=fixture();const req=request(operations[0]);req.intent.todoId='foreign';assert.deepEqual(await handleRoomTodoPromotionV572(req,f.service),{status:'conflict'});assert.equal(f.stats().writes,0);assert.deepEqual(f.read(),initial());
});
