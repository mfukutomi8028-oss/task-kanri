import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {handleProductionBoardReadV1} from '../security/production-board-read-v1.mjs';
import {createProductionSharedStatusHttpHandlerV1} from '../security/room-shared-status-http-v1.mjs';

const project='example-board',roomId='room-a',authorizationHeader='Bearer synthetic-token-alice-123';
const request={roomId,authorizationHeader};
function fixture(){
  const paths=[],state={active:true,role:'viewer',claims:{email_verified:true,firebase:{sign_in_provider:'password'}},revokeOnRead:false,wrongOwner:false};
  const service={
    expectedProjectId:project,now:()=>1796428800000,readRoom(){throw Error('unexpected room-root read');},transactRoom(){throw Error('unexpected write');},
    async verifyIdToken(token){assert.equal(token,'synthetic-token-alice-123');return {uid:'alice',aud:project,iss:'https://securetoken.google.com/'+project,...state.claims};},
    async readIdentityBinding(room,uid){assert.equal(room,roomId);assert.equal(uid,'alice');return state.active?{role:state.role,displayName:'Alice',approved:true}:null;},
    async readBoardCollection(path,scope){
      assert.equal(scope.uid,'alice');assert.equal(scope.roomId,roomId);paths.push(path);
      if(state.revokeOnRead)state.active=false;
      if(path.endsWith('/todos'))return {todoA:{id:'todoA',ownerUid:state.wrongOwner?'bob':'alice',text:'Own todo',completed:false,revision:1,order:1}};
      if(path.endsWith('/statusSettings'))return {ownerUid:'alice',statuses:['Waiting','完了']};
      return null;
    }
  };
  return {service,paths,state};
}
test('access derives verified scope and does not read board collections',async()=>{
  const f=fixture();
  assert.deepEqual(await handleProductionBoardReadV1('access',request,f.service),{code:200,body:{status:'bound',session:{uid:'alice',roomId,displayName:'Alice',role:'viewer',canWriteShared:false,approved:true}}});
  assert.equal(f.paths.length,0);
});
test('board and settings read only reviewed shared leaves and the authenticated private leaves',async()=>{
  const f=fixture();
  const result=await handleProductionBoardReadV1('board',request,f.service);
  assert.equal(result.code,200);
  assert.equal(result.body.board.uid,'alice');
  assert.deepEqual(result.body.board.todos,[{id:'todoA',text:'Own todo',completed:false,memo:'',revision:1}]);
  assert.deepEqual(f.paths.sort(),[
    'roomsV2/room-a/shared/tasks','roomsV2/room-a/shared/schedules','roomsV2/room-a/shared/knowledge',
    'roomsV2/room-a/shared/businessMemos','roomsV2/room-a/shared/taskStarts','roomsV2/room-a/personal/alice/todos',
    'roomsV2/room-a/personal/alice/stickyNotes','roomsV2/room-a/personal/alice/inbox','roomsV2/room-a/personal/alice/reminders'
  ].sort());
  assert.deepEqual((await handleProductionBoardReadV1('status-settings',request,f.service)).body.settings,{statuses:['Waiting','完了']});
  assert.equal(f.paths.at(-1),'roomsV2/room-a/personal/alice/statusSettings');
});
test('unverified identity or caller-selected UID cannot read any collection',async()=>{
  const f=fixture();f.state.claims.email_verified=false;
  assert.equal((await handleProductionBoardReadV1('board',request,f.service)).code,401);
  assert.equal((await handleProductionBoardReadV1('board',{...request,uid:'bob'},f.service)).code,400);
  assert.equal(f.paths.length,0);
});
test('revoked authority during reads and conflicting private owner never disclose records',async()=>{
  const f=fixture();f.state.revokeOnRead=true;
  assert.deepEqual(await handleProductionBoardReadV1('board',request,f.service),{code:403,body:{status:'forbidden'}});
  const g=fixture();g.state.wrongOwner=true;
  assert.deepEqual(await handleProductionBoardReadV1('board',request,g.service),{code:503,body:{status:'unavailable'}});
});
test('HTTP board read routes are explicit opt-in and reject arbitrary UID fields',async()=>{
  const f=fixture(),origin='https://board.example';
  async function send(enabled,body,path='/api/v1/board/access'){
    const handler=createProductionSharedStatusHttpHandlerV1({service:f.service,allowedOrigins:[origin],enableBoardReads:enabled});
    const req=Readable.from([Buffer.from(JSON.stringify(body))]);
    Object.assign(req,{method:'POST',url:path,headers:{origin,authorization:authorizationHeader,'content-type':'application/json'}});
    const res={code:0,body:null,writeHead(code){this.code=code;},end(body){this.body=JSON.parse(body);}};
    await handler(req,res);return res;
  }
  assert.equal((await send(false,{roomId})).code,404);
  assert.equal((await send(true,{roomId,uid:'bob'})).code,400);
  assert.equal((await send(true,{roomId},'/api/v1/board/../board/access')).code,400);
  const result=await send(true,{roomId});
  assert.equal(result.code,200);assert.equal(result.body.session.uid,'alice');
});
