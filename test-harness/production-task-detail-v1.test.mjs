import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createProductionSharedStatusHttpHandlerV1} from '../security/room-shared-status-http-v1.mjs';
import {createProductionSharedStatusTransportV1} from '../origin-production-shared-status-transport-v1.mjs';
const project='example-board',roomId='room-a',origin='https://board.example',token='synthetic-token-alice-123';
const details={assignee:'Alice',category:'IT',priority:'中',requester:'',dueDate:'',dueTime:'',pinned:false};
const command={requestId:'detail-a',taskKey:'task-a',expectedRevision:1,title:'Updated',description:'New',details:{...details,assignee:'Carol',priority:'高',pinned:true}};
function fixture(role='editor',enabled=true){
  let writes=0,room={access:{members:{alice:role}},internal:{identities:{alice:{approved:true,displayName:'Alice'}},meta:{users:['Alice','Carol'],categories:['IT','General']}},shared:{tasks:{'task-a':{id:'task-a',title:'Original',description:'',revision:1,status:'未着手',recurrence:'none',...details}}}};
  const service={expectedProjectId:project,now:()=>1796428800000,
    async verifyIdToken(value,revoked){assert.equal(value,token);assert.equal(revoked,true);return {uid:'alice',aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}};},
    async readIdentityBinding(_,uid){return {...room.internal.identities[uid],role:room.access.members[uid]};},
    async readScheduleSettings(){return structuredClone(room.internal.meta);},
    async readRoom(){return structuredClone(room);},
    async readBoardCollection(path){const leaf=path.split('/').slice(2);return structuredClone(leaf.reduce((v,k)=>v?.[k],room)??null);},
    async transactRoom(_,update){writes++;const next=update(structuredClone(room));if(next!==undefined)room=structuredClone(next);return {committed:next!==undefined,snapshot:{val:()=>structuredClone(room)}};}
  };
  const handler=createProductionSharedStatusHttpHandlerV1({service,allowedOrigins:[origin],enableBoardReads:true,enableBoardWrites:true,enableBoardReviews:true,enableBoardTaskDetails:enabled});
  async function send(path,body,auth='Bearer '+token){
    const req=Readable.from([Buffer.from(JSON.stringify(body))]);Object.assign(req,{method:'POST',url:path,headers:{origin,authorization:auth,'content-type':'application/json'}});
    const response={status:0,body:null,writeHead(code){this.status=code;},end(body){this.body=JSON.parse(body);}};
    await handler(req,response);return {status:response.status,body:response.body};
  }
  const user={uid:'alice',isAnonymous:false},scope={uid:'alice',roomId,displayName:'Alice',role,canWriteShared:role!=='viewer'};
  const transport=createProductionSharedStatusTransportV1({auth:{currentUser:user},sdk:{getIdTokenResult:async()=>({token,signInProvider:'password',claims:{sub:'alice',email_verified:true}})},roomId,apiBaseUrl:'https://api.example',fetcher:async(url,options)=>{const result=await send(new URL(url).pathname,JSON.parse(options.body),options.headers.authorization);return {status:result.status,json:async()=>result.body};}});
  return {send,transport,scope,writes:()=>writes,state:()=>structuredClone(room)};
}
test('opt-in editor can read and save ordinary task details through actual transport and handler',async()=>{
  const f=fixture(),current=()=>true;
  const first=await f.transport.readBoard(f.scope,current);assert.deepEqual(first.tasks[0].details,details);
  const ack=await f.transport.writeBoard(f.scope,'task-edit',command,current);
  assert.deepEqual(ack,{status:'updated',taskKey:'task-a',revision:2});
  const saved=await f.transport.readBoard(f.scope,current);assert.deepEqual(saved.tasks[0].details,command.details);
  const after=f.state();
  assert.deepEqual(await f.transport.writeBoard(f.scope,'task-edit',command,current),{status:'already-applied',taskKey:'task-a',revision:2});
  assert.deepEqual(f.state(),after);
});
test('disabled feature and viewer do not expose or accept task detail writes',async()=>{
  for(const f of [fixture('editor',false),fixture('viewer',true)]){
    const data=await f.transport.readBoard(f.scope,()=>true);assert.equal(Object.hasOwn(data.tasks[0],'details'),false);
    const response=await f.send('/api/v1/board/task-edit',{roomId,intent:command});
    assert.equal(response.status,f.scope.role==='viewer'?403:400);assert.equal(f.writes(),0);
  }
});
