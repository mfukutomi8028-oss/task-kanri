import test from 'node:test';
import assert from 'node:assert/strict';
import {createFormalBoardTransport} from './staged-auth-ui-v580/formal-board-transport.mjs';
const scope={uid:'alice',roomId:'room-a',role:'editor',canWriteShared:true};
const create={kind:'create',requestId:'create1',title:'Meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',location:'Room B',memo:'Agenda'};
const scheduleId='formalSchedule_c64e6389c53df4344f2f0f58dc6c65f7437696555417834390013559c9fc95a0';
const update={...create,kind:'update',requestId:'edit1',scheduleId,expectedRevision:1,title:'Changed'};
const remove={kind:'delete',requestId:'delete1',scheduleId,expectedRevision:2};
const unknown={status:'indeterminate',retrySameRequestId:true};
function fixture(){
 const requests=[],auth={currentUser:{uid:'alice',isAnonymous:false}};let reply,code=200,current=true,afterToken=()=>{},afterFetch=()=>{},fail=false,verified=true;
 const transport=createFormalBoardTransport({auth,sdk:{getIdTokenResult:async user=>{await afterToken();return {token:'synthetic',signInProvider:'password',claims:{sub:user.uid,email_verified:verified}};}},guard:{isPending:()=>false},roomId:'room-a',fetcher:async(path,options)=>{requests.push({path,method:options.method,credentials:options.credentials,cache:options.cache,headers:options.headers,body:options.body});await afterFetch();if(fail)throw Error('lost ACK');return new Response(JSON.stringify(reply),{status:code});}});
 return {requests,auth,reply:(body,status=200)=>{reply=body;code=status;},afterToken:f=>{afterToken=f;},afterFetch:f=>{afterFetch=f;},revoke:()=>{current=false;},fail:()=>{fail=true;},unverify:()=>{verified=false;},run:(command,s=scope)=>transport.writeBoard(s,'schedule-write',command,()=>current)};
}
test('schedule create update and delete use fixed bearer route with exact historical ACK',async()=>{
 for(const [command,revision] of [[create,1],[update,2],[remove,3]]){const f=fixture();for(const status of ['applied','already-applied']){const reply={status,scheduleId,revision};f.reply(reply);assert.deepEqual(await f.run(command),reply);}
  const expected={path:'/formal/schedule-write',method:'POST',credentials:'omit',cache:'no-store',headers:{authorization:'Bearer synthetic','content-type':'application/json'},body:JSON.stringify(command)};assert.deepEqual(f.requests,[expected,expected]);}
});
test('viewer, unverified identity, invalid kind or request ID and stale scope never dispatch',async()=>{
 for(const [command,s,setup] of [[create,{...scope,role:'viewer'},()=>{}],[create,{...scope,canWriteShared:false},()=>{}],[create,{...scope,uid:'bob'},()=>{}],[create,{...scope,roomId:'other'},()=>{}],[{...create,kind:'restore'},scope,()=>{}],[{...create,requestId:'../bad'},scope,()=>{}],[{...update,expectedRevision:-1},scope,()=>{}],[create,scope,f=>f.unverify()],[create,scope,f=>f.afterToken(()=>f.revoke())]]){const f=fixture();setup(f);assert.deepEqual(await f.run(command,s),{status:'unavailable'});assert.deepEqual(f.requests,[]);}
});
test('forged schedule ACK including a different valid-looking deterministic ID is indeterminate',async()=>{
 for(const [command,reply] of [[create,{status:'applied',scheduleId:'formalSchedule_'+'0'.repeat(64),revision:1}],[create,{status:'applied',scheduleId,revision:2}],[update,{status:'applied',scheduleId:'other',revision:2}],[update,{status:'updated',scheduleId,revision:2}],[remove,{status:'already-applied',scheduleId,revision:3,record:{memo:'not allowed'}}]]){const f=fixture();f.reply(reply);assert.deepEqual(await f.run(command),unknown);assert.equal(f.requests.length,1);}
});
test('command captured before credential lookup cannot be mutated while awaiting token or ACK',async()=>{
 const f=fixture(),command=structuredClone(create);f.reply({status:'applied',scheduleId,revision:1});f.afterToken(()=>{command.title='Tampered';command.requestId='other';});assert.deepEqual(await f.run(command),{status:'applied',scheduleId,revision:1});assert.equal(f.requests[0].body,JSON.stringify(create));
});
test('confirmed conflict is distinct from lost or late ACK and exact retry body is retained',async()=>{
 const f=fixture();f.reply({status:'conflict'},409);assert.deepEqual(await f.run(update),{status:'conflict'});f.reply({status:'conflict'});assert.deepEqual(await f.run(update),unknown);f.fail();assert.deepEqual(await f.run(update),unknown);assert.ok(f.requests.every(r=>r.body===JSON.stringify(update)));
 const g=fixture();g.reply({status:'applied',scheduleId,revision:1});g.afterFetch(()=>g.revoke());assert.deepEqual(await g.run(create),unknown);assert.equal(g.requests.length,1);
});
