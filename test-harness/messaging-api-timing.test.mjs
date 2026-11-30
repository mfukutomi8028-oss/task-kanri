import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createMessagingApiHandler} from '../security/messaging-api-handler.mjs';

const origin='https://board.example.test',roomId='timing-test-room',p='p_'+'a'.repeat(32),token='synthetic-timing-token',conversationId='self_'+p;
function fixture({allowed=true,stops=[true,true],budget={status:'ok'},serviceError=false,reportTiming,serviceDelay=0}={}){
  const calls=[],events=[];
  const handler=createMessagingApiHandler({allowedOrigins:[origin],
    authorizeRequest:async()=>{calls.push('authorize');return allowed?{personId:p}:null;},
    checkAvailable:async()=>{calls.push('stop');return stops.shift()??true;},
    reserveRequest:async()=>{calls.push('budget');return budget;},
    history:{async readHistory(){calls.push('operation');if(serviceDelay)await delay(serviceDelay);if(serviceError)throw new Error('private-error-text');return {status:'ok',joinedAt:1000,messages:[],nextCursor:null,hasMore:false};}},
    mutation:{async mutate(){return {status:'sent'};}},
    directory:{async readDirectory(){return {status:'ok'};},async readUnread(){return {status:'ok'};}},
    conversations:{async readPeople(){return {status:'ok'};},async execute(){return {status:'ok'};}},
    reportTiming:reportTiming===undefined?event=>events.push(event):reportTiming});
  const post=(authorization='Bearer '+token,action='history')=>new Request('https://api.example.test/messaging',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Authorization:authorization},body:JSON.stringify({action,expectedPersonId:p,payload:{roomId,conversationId,limit:50}})});
  return {handler,calls,events,post};
}
function verifyEvent(event,status,stages){
  assert.deepEqual(Object.keys(event).sort(),['action','httpStatus','stageMs','totalMs'].sort());
  assert.equal(event.action,'history');assert.equal(event.httpStatus,status);
  assert.deepEqual(Object.keys(event.stageMs).sort(),[...stages].sort());
  for(const ms of [event.totalMs,...Object.values(event.stageMs)])assert.ok(Number.isFinite(ms)&&ms>=0);
  const serialized=JSON.stringify(event);for(const privateValue of [token,p,roomId,conversationId,'private-error-text'])assert.ok(!serialized.includes(privateValue));
}
test('timing records each protected stage without altering its order or HTTP payload',async()=>{
  const f=fixture({serviceDelay:25}),res=await f.handler(f.post());
  assert.equal(res.status,200);assert.deepEqual(await res.json(),{status:'ok',joinedAt:1000,messages:[],nextCursor:null,hasMore:false});
  assert.deepEqual(f.calls,['authorize','stop','budget','operation','stop']);assert.equal(f.events.length,1);
  verifyEvent(f.events[0],200,['authorize','stopBefore','budget','operation','stopAfter']);assert.ok(f.events[0].stageMs.operation>=15);assert.ok(f.events[0].totalMs>=15);
});
test('denied device does not invoke stop, budget or operation',async()=>{
  const f=fixture({allowed:false}),res=await f.handler(f.post());assert.equal(res.status,403);assert.deepEqual(f.calls,['authorize']);assert.equal(f.events.length,1);verifyEvent(f.events[0],403,['authorize']);
});
test('central stop before processing still denies without spending budget',async()=>{
  const f=fixture({stops:[false]}),res=await f.handler(f.post());assert.equal(res.status,503);assert.deepEqual(f.calls,['authorize','stop']);assert.equal(f.events.length,1);verifyEvent(f.events[0],503,['authorize','stopBefore']);
});
test('central stop after successful processing still withholds data',async()=>{
  const f=fixture({stops:[true,false]}),res=await f.handler(f.post());assert.equal(res.status,503);assert.deepEqual(await res.json(),{status:'unavailable'});assert.deepEqual(f.calls,['authorize','stop','budget','operation','stop']);assert.equal(f.events.length,1);verifyEvent(f.events[0],503,['authorize','stopBefore','budget','operation','stopAfter']);
});
test('budget rejection is timed without running the operation',async()=>{
  const f=fixture({budget:{status:'limit',retryAfter:30}}),res=await f.handler(f.post());assert.equal(res.status,429);assert.equal(res.headers.get('Retry-After'),'30');assert.deepEqual(f.calls,['authorize','stop','budget']);assert.equal(f.events.length,1);verifyEvent(f.events[0],429,['authorize','stopBefore','budget']);
});
test('operation failure records only bounded metadata, not error text',async()=>{
  const f=fixture({serviceError:true}),res=await f.handler(f.post());assert.equal(res.status,503);assert.deepEqual(await res.json(),{status:'unavailable'});assert.equal(f.events.length,1);verifyEvent(f.events[0],503,['authorize','stopBefore','budget','operation']);
});
test('diagnostic failures do not change the protected response',async()=>{
  for(const reportTiming of [()=>{throw Error('diagnostic failed');},async()=>{throw Error('diagnostic failed');},null]){
    const f=fixture({reportTiming}),res=await f.handler(f.post());assert.equal(res.status,200);assert.deepEqual(f.calls,['authorize','stop','budget','operation','stop']);
  }
});
test('malformed and unknown actions never reach timing reporter',async()=>{
  const f=fixture();assert.equal((await f.handler(f.post('not-bearer'))).status,401);assert.equal((await f.handler(f.post(undefined,'arbitrary-action'))).status,400);assert.deepEqual(f.events,[]);assert.deepEqual(f.calls,[]);
});
test('timing emission is bounded per handler even during a burst',async()=>{
  const f=fixture();const results=await Promise.all(Array.from({length:35},()=>f.handler(f.post())));assert.ok(results.every(res=>res.status===200));assert.equal(f.events.length,30);
});
