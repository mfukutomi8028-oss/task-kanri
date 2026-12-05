import test from 'node:test';
import assert from 'node:assert/strict';
import * as writer from '../security/room-promotion-request-v572.mjs';

const project='demo-task-kanri-v568', header='Bearer synthetic-token-alice';
const credentials=()=>({uid:'alice',aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}});
const initial=()=>({access:{members:{alice:'viewer',bob:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},shared:{tasks:{keep:{title:'Keep'}}},personal:{bob:{todos:{foreign:{id:'foreign',ownerUid:'bob',text:'private',revision:1,order:0}},stickyNotes:{foreign:{id:'foreign',ownerUid:'bob'}}}}});
const ops=[
  {name:'ToDo',fn:'handlePersonalTodoWrite',id:'todoId',collection:'todos',intent:{kind:'create',requestId:'createA',text:'Task',memo:'Note',completed:false},edit:id=>({kind:'update',requestId:'updateA',todoId:id,expectedRevision:1,text:'Updated',memo:'Note',completed:true}),remove:id=>({kind:'delete',requestId:'deleteA',todoId:id,expectedRevision:2}),bad:{text:' '},editField:'text'},
  {name:'sticky',fn:'handlePersonalStickyWrite',id:'noteId',collection:'stickyNotes',intent:{kind:'create',requestId:'createA',page:2},edit:id=>({kind:'update',requestId:'updateA',noteId:id,field:'content',expectedRevision:1,values:{text:'Note',format:{text:'Note',runs:[{start:0,end:4,flags:1,color:'blue'}]}}}),remove:id=>({kind:'delete',requestId:'deleteA',noteId:id,expectedRevisions:{content:2,appearance:1,layout:1,mobile:1}}),bad:{page:0},editField:'content'}
];
function fixture(){
  let room=initial(),claims=credentials(),calls=0,writes=0,retry,loseAck=false,responseOverride;
  const service={expectedProjectId:project,async verifyIdToken(value,revoked){assert.equal(value,'synthetic-token-alice');assert.equal(revoked,true);if(!claims)throw Error('disabled');return structuredClone(claims);},now:()=>2000,
    async transactRoom(roomId,apply){assert.equal(roomId,'room-a');calls++;let next=apply(structuredClone(room));if(retry){retry(room);retry=null;next=apply(structuredClone(room));}if(next!==undefined){room=structuredClone(next);writes++;}if(loseAck){loseAck=false;throw Error('ACK lost');}if(responseOverride!==undefined)return responseOverride;return {committed:next!==undefined,snapshot:{val:()=>structuredClone(room)}};}};
  return {service,read:()=>structuredClone(room),stats:()=>({calls,writes}),setClaims:v=>{claims=v;},mutate:fn=>fn(room),retryWith:fn=>{retry=fn;},loseAck:()=>{loseAck=true;},override:v=>{responseOverride=v;}};
}
const req=intent=>({authorizationHeader:header,roomId:'room-a',intent:structuredClone(intent)});
const run=(op,f,intent=op.intent)=>{assert.equal(typeof writer[op.fn],'function','personal request handler not implemented');return writer[op.fn](req(intent),f.service);};
const expectedAck=(op,status,id,revision)=>({status,[op.id]:id,...(op.name==='ToDo'?{revision}:{})});
for(const op of ops){
  test(op.name+' rejects unverified or revoked credentials before transaction',async()=>{
    for(const claims of [null,{...credentials(),email_verified:false},{...credentials(),firebase:{sign_in_provider:'anonymous'}},{...credentials(),aud:'other-project'},{...credentials(),uid:'../bob'}]){
      const f=fixture();f.setClaims(claims);assert.deepEqual(await run(op,f),{status:'unauthenticated'});assert.deepEqual(f.stats(),{calls:0,writes:0});assert.deepEqual(f.read(),initial());
    }
  });
  test(op.name+' refuses forged identity and malformed intent before transaction',async()=>{
    const f=fixture();assert.equal(typeof writer[op.fn],'function','personal request handler not implemented');
    for(const request of [{...req(op.intent),uid:'bob'},{...req(op.intent),roomId:'../room'},req({...op.intent,ownerUid:'bob'}),req({...op.intent,...op.bad})]){
      assert.deepEqual(await writer[op.fn](request,f.service),{status:'invalid-request'});
    }
    assert.deepEqual(f.stats(),{calls:0,writes:0});
  });
  test(op.name+' create update delete are atomic and scoped to own data',async()=>{
    const f=fixture();const a=await run(op,f);assert.equal(a.status,'applied');const id=a[op.id];assert.match(id,/^formal(?:Todo|Note)_[0-9a-f]{64}$/);assert.deepEqual(a,expectedAck(op,'applied',id,1));
    assert.equal(f.read().personal.alice[op.collection][id].ownerUid,'alice');assert.deepEqual(f.read().personal.bob,initial().personal.bob);
    const b=await run(op,f,op.edit(id));assert.deepEqual(b,expectedAck(op,'applied',id,2));
    const item=f.read().personal.alice[op.collection][id];if(op.name==='ToDo'){assert.equal(item.text,'Updated');assert.equal(item.completed,true);}else{assert.equal(item.content.text,'Note');assert.deepEqual(item.content.format,{revision:2,runs:[{start:0,end:4,flags:1,color:'blue'}]});}
    const d=await run(op,f,op.remove(id));assert.deepEqual(d,expectedAck(op,'applied',id,3));assert.equal(f.read().personal.alice[op.collection][id],undefined);assert.deepEqual(f.read().personal.bob,initial().personal.bob);assert.deepEqual(f.read().shared,initial().shared);assert.equal(f.stats().writes,3);
  });
  test(op.name+' denies foreign target even to an approved admin',async()=>{
    const f=fixture();f.mutate(r=>r.access.members.alice='admin');const before=f.read();assert.deepEqual(await run(op,f,op.edit('foreign')),{status:'conflict'});assert.deepEqual(await run(op,f,op.remove('foreign')),{status:'conflict'});assert.deepEqual(f.read(),before);assert.equal(f.stats().writes,0);
  });
  test(op.name+' approval or membership withdrawn during transaction retry prevents commit',async()=>{
    for(const revoke of [r=>r.internal.identities.alice.approved=false,r=>delete r.access.members.alice]){
      const f=fixture();f.retryWith(revoke);assert.deepEqual(await run(op,f),{status:'forbidden'});assert.equal(f.stats().writes,0);assert.equal(f.read().personal.alice,undefined);
    }
  });
  test(op.name+' lost acknowledgment uses same operation ID and does not duplicate or resurrect data',async()=>{
    const f=fixture();f.loseAck();assert.deepEqual(await run(op,f),{status:'indeterminate',retrySameRequestId:true});assert.equal(f.stats().writes,1);
    const a=await run(op,f),id=a[op.id];assert.deepEqual(a,expectedAck(op,'already-applied',id,1));assert.equal(f.stats().writes,1);
    await run(op,f,op.edit(id));f.loseAck();assert.deepEqual(await run(op,f,op.remove(id)),{status:'indeterminate',retrySameRequestId:true});assert.deepEqual(await run(op,f,op.remove(id)),expectedAck(op,'already-applied',id,3));
    assert.deepEqual(await run(op,f),expectedAck(op,'already-applied',id,1));assert.equal(f.read().personal.alice[op.collection][id],undefined);assert.equal(f.stats().writes,3);
    f.mutate(r=>r.internal.identities.alice.approved=false);assert.deepEqual(await run(op,f),{status:'forbidden'});assert.equal(f.stats().writes,3);
  });
  test(op.name+' refuses to claim success when transaction result lacks a matching durable marker',async()=>{
    const f=fixture();f.override({committed:true,snapshot:{val:()=>initial()}});assert.deepEqual(await run(op,f),{status:'indeterminate',retrySameRequestId:true});
    const g=fixture();g.override({committed:true,snapshot:{val(){throw Error('bad result');}}});assert.deepEqual(await run(op,g),{status:'indeterminate',retrySameRequestId:true});
  });
}

// Exercise actual private planners through the shared opt-in boundary.
for(const op of ops)test(op.name+' headroom refuses ordinary growth, preserves deletion and exact historical retries',async()=>{
  const f=fixture();f.service.capacityHeadroomPreview=true;
  const a=await run(op,f);assert.equal(a.status,'applied');const id=a[op.id];
  assert.deepEqual(await run(op,f,op.edit(id)),expectedAck(op,'applied',id,2));
  f.mutate(r=>{r.internal.syntheticHeadroomPadding='';const n=Buffer.byteLength(JSON.stringify(r),'utf8');assert.ok(n<1800000);r.internal.syntheticHeadroomPadding='x'.repeat(1800000-n);});
  const before=f.read(),counts=f.stats();
  const extra={...op.intent,requestId:'headroomCreate'};
  assert.deepEqual(await run(op,f,extra),{status:'conflict'});
  assert.deepEqual(f.read(),before);assert.equal(f.stats().writes,counts.writes);
  assert.deepEqual(await run(op,f,op.remove(id)),expectedAck(op,'applied',id,3));
  const saved=f.read();assert.equal(saved.personal.alice[op.collection][id],undefined);
  assert.deepEqual(saved.personal.bob,before.personal.bob);
  assert.deepEqual(await run(op,f,op.remove(id)),expectedAck(op,'already-applied',id,3));
  assert.deepEqual(await run(op,f),expectedAck(op,'already-applied',id,1));
  assert.deepEqual(f.read(),saved);assert.equal(f.stats().writes,counts.writes+1);
  f.service.capacityHeadroomPreview=false;
  assert.equal((await run(op,f,extra)).status,'applied');
});
