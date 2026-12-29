import test from 'node:test';
import assert from 'node:assert/strict';
import {createFirebaseMessagingMutationService as createFirebaseMessagingMutationServiceRaw} from '../security/messaging-mutation-service.mjs';
import {withCompanyMember} from './messaging-company-fixture.mjs';
const createFirebaseMessagingMutationService=withCompanyMember(createFirebaseMessagingMutationServiceRaw);
const personId='p_'+'a'.repeat(32),peer='p_'+'b'.repeat(32),roomId='roomA',conversationId='dm_'+personId+'_'+peer,requestId='q_'+'c'.repeat(32),messageId='msg_'+personId+'_'+requestId;
const req={token:'synthetic-secret-token',roomId,conversationId,expectedPersonId:personId,command:{type:'send',requestId,input:{body:'synthetic private body'}}};
const attachmentId='00000000-0000-4000-8000-000000000001';
const expected=['authorize','sendBudget','transaction','scopedRead','scopedTransaction','publishActivity','reauthorize'].sort();
function setup({failAt,reportTiming,attachments=false}={}){
  let stored=null,events=[],calls=[],authCalls=0;
  const record=stage=>{calls.push(stage);if(failAt===stage)throw new Error('synthetic private body synthetic-secret-token');};
  const ref={on(){},off(){},async once(){record('scopedRead');return {val:()=>stored};},async transaction(decide){record('scopedTransaction');const value=decide(stored);if(value===undefined)return {committed:false};stored=structuredClone(value);return {committed:true};}};
  const database={ref(path){return {async get(){if(path.startsWith('messagingAccessV1/')){record('binding');return {val:()=>({uid:'uidA',roomId,personId,approved:true,active:true})};}record('control');return {val:()=>({status:'active',revision:1,members:{[personId]:{active:true,joinedAt:1000},[peer]:{active:true,joinedAt:1000}}})};},async set(){record('publishActivity');}};}};
  const service=createFirebaseMessagingMutationService({auth:{async verifyIdToken(){record('verify');if(++authCalls===2&&failAt==='reauthorize')throw Error('revoked');return {uid:'uidA'};}},database,digestKey:new Uint8Array(32).fill(7),clock:()=>2000,
    withActorDatabase:async(_override,op)=>{record('actorOpen');try{return await op({ref:()=>ref});}finally{record('actorClose');}},reserveSend:async()=>{record('sendBudget');return {status:'ok'};},
    ...(attachments?{acquireAttachmentLease:async()=>{record('attachmentLease');return {status:'ok',release:async()=>{record('attachmentRelease');return {status:'ok'};}};},claimAttachments:async()=>{record('attachmentClaim');return {status:'ok'};}}:{}),
    reportTiming:reportTiming===undefined?event=>events.push(event):reportTiming});
  return {service,events,calls,get stored(){return stored;}};
}
function checkEvent(event,stages){
  assert.deepEqual(Object.keys(event).sort(),['command','stageMs','totalMs']);assert.equal(event.command,'send');
  assert.deepEqual(Object.keys(event.stageMs).sort(),[...stages].sort());
  for(const ms of [event.totalMs,...Object.values(event.stageMs)])assert.ok(Number.isFinite(ms)&&ms>=0);
  for(const s of [req.token,req.command.input.body,roomId,conversationId,personId,requestId,messageId,attachmentId])assert.ok(!JSON.stringify(event).includes(s));
}
test('successful mutation reports bounded internal stages without changing operation order',async()=>{
  const f=setup();assert.deepEqual(await f.service.mutate(req),{status:'sent',id:messageId});assert.equal(f.events.length,1);checkEvent(f.events[0],expected);
  assert.deepEqual(f.calls,['verify','binding','control','sendBudget','actorOpen','scopedRead','scopedTransaction','actorClose','publishActivity','verify','binding','control']);
  assert.equal(f.stored.body,req.command.input.body);
});
test('failed transaction reports attempted stages without returning private data',async()=>{
  const f=setup({failAt:'scopedTransaction'});assert.deepEqual(await f.service.mutate(req),{status:'unavailable'});assert.equal(f.events.length,1);checkEvent(f.events[0],expected.filter(k=>k!=='publishActivity'&&k!=='reauthorize'));assert.equal(f.stored,null);
});
test('revocation before response still rejects a committed send',async()=>{
  const f=setup({failAt:'reauthorize'});assert.deepEqual(await f.service.mutate(req),{status:'forbidden'});assert.equal(f.events.length,1);checkEvent(f.events[0],expected);assert.equal(f.stored.body,req.command.input.body);
});
test('attachment stages are timed and lease release remains after final authorization',async()=>{
  const f=setup({attachments:true});const r=await f.service.mutate({...req,command:{...req.command,input:{body:req.command.input.body,attachmentIds:[attachmentId]}}});assert.deepEqual(r,{status:'sent',id:messageId});assert.equal(f.events.length,1);checkEvent(f.events[0],[...expected,'attachmentLease','attachmentClaim','attachmentReauthorize','attachmentRelease']);assert.equal(f.calls.at(-1),'attachmentRelease');
});
test('invalid input is not logged and reporting is bounded per service',async()=>{
  const f=setup();assert.deepEqual(await f.service.mutate({...req,command:{type:'invalid'}}),{status:'invalid'});assert.equal(f.events.length,0);
  for(let i=0;i<35;i++)assert.equal((await f.service.mutate(req)).status,'sent');assert.equal(f.events.length,30);
});
test('disabled or failed diagnostic sink cannot change a mutation result',async()=>{
  for(const reportTiming of [null,()=>{throw Error('sink failure');},async()=>{throw Error('sink failure');}]){const f=setup({reportTiming});assert.deepEqual(await f.service.mutate(req),{status:'sent',id:messageId});}
});
