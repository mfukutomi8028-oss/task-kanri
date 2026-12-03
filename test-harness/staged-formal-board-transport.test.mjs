import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('./staged-auth-ui-v580/formal-board-transport.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND')return {};throw error;});
const scope={uid:'alice',roomId:'room-a',role:'editor'};
const intent={taskKey:'task-a',expectedRevision:1,requestId:'fixed-1',title:'Updated',description:'Keep body'};
const ack={status:'updated',taskKey:'task-a',revision:2};
const unknown={status:'indeterminate',retrySameRequestId:true};
function fixture(){
  let stopped=false,provider='password',verified=true,afterToken=()=>{},afterFetch=()=>{},reply=ack,code=200,fail=false;
  const auth={currentUser:{uid:'alice',isAnonymous:false}},requests=[];
  const sdk={async getIdTokenResult(user){await afterToken();return {token:'synthetic-token',signInProvider:provider,claims:{sub:user.uid,email_verified:verified}};}};
  const guard={isPending:()=>stopped};
  const fetcher=async(path,options)=>{requests.push({path,method:options.method,credentials:options.credentials,cache:options.cache,headers:options.headers,body:options.body});await afterFetch();if(fail)throw Error('lost ACK');return new Response(JSON.stringify(reply),{status:code});};
  assert.equal(typeof mod.createFormalBoardTransport,'function','transport missing');
  const transport=mod.createFormalBoardTransport({auth,sdk,guard,roomId:'room-a',fetcher});
  return {auth,requests,transport,stop:()=>{stopped=true;},setProvider:v=>{provider=v;},setVerified:v=>{verified=v;},afterToken:fn=>{afterToken=fn;},afterFetch:fn=>{afterFetch=fn;},setReply:(status,value)=>{code=status;reply=value;},fail:()=>{fail=true;}};
}
test('write uses fixed bearer route, original command, and no cookie or persistent cache',async()=>{
 const f=fixture();assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',intent,()=>true),ack);
 assert.deepEqual(f.requests,[{path:'/formal/task-edit',method:'POST',credentials:'omit',cache:'no-store',headers:{authorization:'Bearer synthetic-token','content-type':'application/json'},body:JSON.stringify(intent)}]);
});
test('wrong UID or room, unknown route, unverified or non-password identity never sends a write',async()=>{
 for(const [s,route,setup] of [[{...scope,uid:'bob'},'task-edit',()=>{}],[{...scope,roomId:'other'},'task-edit',()=>{}],[scope,'../bad',()=>{}],[scope,'todo-write',f=>f.stop()],[scope,'task-edit',f=>f.setProvider('anonymous')],[scope,'task-edit',f=>f.setVerified(false)]]){const f=fixture();setup(f);assert.notEqual((await f.transport.writeBoard(s,route,intent,()=>true)).status,'updated');assert.deepEqual(f.requests,[]);}
});
test('scope invalidated while obtaining token does not dispatch request',async()=>{
 const f=fixture();let current=true;f.afterToken(()=>{current=false;});assert.notEqual((await f.transport.writeBoard(scope,'task-edit',intent,()=>current)).status,'updated');assert.deepEqual(f.requests,[]);
});
test('auth changed during token or guard stopped during response never accepts success',async()=>{
 const f=fixture();f.afterToken(()=>{f.auth.currentUser={uid:'bob'};});assert.notEqual((await f.transport.writeBoard(scope,'task-edit',intent,()=>true)).status,'updated');assert.deepEqual(f.requests,[]);
 const g=fixture();g.afterFetch(()=>g.stop());assert.deepEqual(await g.transport.writeBoard(scope,'task-edit',intent,()=>true),unknown);assert.equal(g.requests.length,1);
});
test('HTTP conflict is distinguished from unknown outcome and inconsistent response',async()=>{
 const f=fixture();f.setReply(409,{status:'conflict'});assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',intent,()=>true),{status:'conflict'});
 f.setReply(200,{status:'conflict'});assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',intent,()=>true),unknown);f.fail();assert.deepEqual(await f.transport.writeBoard(scope,'task-edit',intent,()=>true),unknown);
});
test('read transport preserves existing bodyless account and board contracts',async()=>{
 const f=fixture();const bound={uid:'alice',roomId:'room-a',approved:true,role:'editor',displayName:'Alice'};f.setReply(200,{status:'bound',session:bound});assert.deepEqual(await f.transport.readAccess({...scope,token:'existing-token'}),bound);assert.equal(f.requests[0].body,undefined);assert.deepEqual(f.requests[0].headers,{authorization:'Bearer existing-token'});
 const board={uid:'alice',roomId:'room-a',tasks:[]};f.setReply(200,{status:'ok',board});assert.deepEqual(await f.transport.readBoard(scope),board);assert.equal(f.requests[1].path,'/formal/board');f.setReply(403,{status:'forbidden'});assert.equal(await f.transport.readBoard(scope),null);
});
