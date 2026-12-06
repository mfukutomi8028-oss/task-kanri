import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createProductionSharedStatusHttpHandlerV1} from '../security/room-shared-status-http-v1.mjs';

const project='example-board',roomId='room-a',origin='https://board.example';
const authorization='Bearer synthetic-token-alice-123';
const edit={taskKey:'task-a',expectedRevision:1,requestId:'edit-a',title:'Updated',description:''};
const baseline=['Waiting','\u5b8c\u4e86'];
const settings={kind:'add',requestId:'settings-a',baseline,status:'Review'};
function fixture(role='editor'){
  let writes=0;
  let room={access:{members:{alice:role,bob:'viewer'}},
    internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},
    shared:{tasks:{'task-a':{id:'task-a',title:'Original',description:'',revision:1,status:'Waiting',updatedAt:1}}},
    personal:{alice:{statusSettings:{ownerUid:'alice',statuses:[...baseline]}},
      bob:{statusSettings:{ownerUid:'bob',statuses:[...baseline]}}}};
  const service={expectedProjectId:project,now:()=>1796428800000,
    async verifyIdToken(token,revoked){assert.equal(token,'synthetic-token-alice-123');assert.equal(revoked,true);return {uid:'alice',aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}};},
    async readIdentityBinding(requestRoom,uid){assert.equal(requestRoom,roomId);const identity=room.internal.identities[uid];return identity?{role:room.access.members[uid],...identity}:null;},
    async readBoardCollection(){throw Error('Unexpected collection read');},
    async readRoom(){return structuredClone(room);},
    async transactRoom(requestRoom,update){assert.equal(requestRoom,roomId);writes++;const next=update(structuredClone(room));if(next!==undefined)room=structuredClone(next);return {committed:next!==undefined,snapshot:{val:()=>structuredClone(room)}};}
  };
  async function send(operation,intent,enabled=true,extra={}){
    const handler=createProductionSharedStatusHttpHandlerV1({service,allowedOrigins:[origin],enableBoardReads:true,enableBoardWrites:enabled});
    const req=Readable.from([Buffer.from(JSON.stringify({roomId,intent,...extra}))]);
    Object.assign(req,{method:'POST',url:'/api/v1/board/'+operation,headers:{origin,authorization,'content-type':'application/json'}});
    const response={code:0,body:null,writeHead(code){this.code=code;},end(body){this.body=JSON.parse(body);}};
    await handler(req,response);return {code:response.code,body:response.body};
  }
  return {service,send,writes:()=>writes,state:()=>structuredClone(room)};
}
test('write routes are disabled by default and cannot be enabled without board reads',async()=>{
  const f=fixture();assert.equal((await f.send('task-edit',edit,false)).code,404);assert.equal(f.writes(),0);
  assert.throws(()=>createProductionSharedStatusHttpHandlerV1({service:f.service,allowedOrigins:[origin],enableBoardWrites:true}),/explicitly enabled board reads/);
});
test('actual task-edit planner preserves revision, status, and replays the original receipt',async()=>{
  const f=fixture();assert.deepEqual(await f.send('task-edit',edit),{code:200,body:{status:'updated',taskKey:'task-a',revision:2}});
  assert.equal(f.state().shared.tasks['task-a'].title,'Updated');
  assert.equal(f.state().shared.tasks['task-a'].status,'Waiting');
  const after=f.state();
  assert.deepEqual(await f.send('task-edit',edit),{code:200,body:{status:'already-applied',taskKey:'task-a',revision:2}});
  assert.deepEqual(f.state(),after);
});
test('viewer can save own preferences but cannot mutate shared tasks or other owners',async()=>{
  const f=fixture('viewer');assert.equal((await f.send('task-edit',edit)).code,403);assert.equal(f.writes(),0);
  assert.equal((await f.send('status-settings-write',{...settings,ownerUid:'bob'})).code,400);
  assert.equal((await f.send('status-settings-write',settings,true,{uid:'bob'})).code,400);
  assert.equal(f.writes(),0);
  assert.deepEqual(await f.send('status-settings-write',settings),{code:200,body:{status:'applied',requestId:'settings-a'}});
  assert.deepEqual(f.state().personal.alice.statusSettings.statuses,[...baseline,'Review']);
  assert.deepEqual(f.state().personal.bob.statusSettings.statuses,baseline);
});
