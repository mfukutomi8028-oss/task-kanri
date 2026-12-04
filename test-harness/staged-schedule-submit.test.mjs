import test from 'node:test';
import assert from 'node:assert/strict';
import * as mod from './staged-auth-ui-v580/formal-schedule-editor.mjs';
const scope={status:'bound',uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const intent={kind:'create',requestId:'submit1',title:'Meeting',startAt:'2026-12-04T00:30:00.000Z',endAt:'2026-12-04T01:30:00.000Z',location:'Room B',memo:'Agenda',assignment:{assignee:'Bob',category:'Meeting'}};
const clear={status:'ok',review:{status:'clear',conflicts:[]}};
const overlap={status:'ok',review:{status:'overlap',confirmation:'a'.repeat(64),conflicts:[{id:'peer',revision:1,title:'Other meeting',startAt:'2026-12-04T00:00:00.000Z',endAt:'2026-12-04T01:00:00.000Z',assignee:'Bob'}]}};
function fixture(response=clear){
 let current=true,approve=true,afterReview=()=>{},afterConfirm=()=>{},requests=[],messages=[];
 const run=(command=intent)=>{assert.equal(typeof mod.prepareScheduleSubmission,'function','schedule review submission gate missing');return mod.prepareScheduleSubmission({scope,intent:command,isCurrent:()=>current,reviewSchedule:async(s,c,valid)=>{assert.equal(s,scope);assert.ok(valid());requests.push(structuredClone(c));await afterReview();return response;},confirmOverlap:message=>{messages.push(message);afterConfirm();return approve;}});};
 return {run,requests,messages,cancel:()=>{approve=false;},revoke:()=>{current=false;},afterReview:f=>{afterReview=f;},afterConfirm:f=>{afterConfirm=f;}};
}
test('clear review permits the exact captured command without consent prompt',async()=>{
 const f=fixture(),command=structuredClone(intent);f.afterReview(()=>{command.assignment.assignee='Alice';command.title='Tampered';});const result=await f.run(command);
 assert.deepEqual(result,{status:'ready',intent});assert.deepEqual(f.requests,[intent]);assert.deepEqual(f.messages,[]);assert.throws(()=>{result.intent.assignment.assignee='Alice';},TypeError);
});
test('overlap requires explicit consent and binds only the reviewed approval to the original command',async()=>{
 const f=fixture(overlap);const result=await f.run();assert.deepEqual(result,{status:'ready',intent:{...intent,overlapApproval:'a'.repeat(64)}});assert.deepEqual(f.requests,[intent]);assert.equal(f.messages.length,1);assert.match(f.messages[0],/Other meeting/);assert.match(f.messages[0],/2026-12-04 09:00/);assert.match(f.messages[0],/2026-12-04 10:00/);assert.match(f.messages[0],/Bob/);
});
test('declined review cannot return a write command',async()=>{const f=fixture(overlap);f.cancel();assert.deepEqual(await f.run(),{status:'cancelled'});assert.equal(f.messages.length,1);});
test('late read or scope loss during confirmation cannot approve a write',async()=>{
 const f=fixture(overlap);f.afterReview(()=>f.revoke());assert.deepEqual(await f.run(),{status:'stale'});assert.deepEqual(f.messages,[]);
 const g=fixture(overlap);g.afterConfirm(()=>g.revoke());assert.deepEqual(await g.run(),{status:'stale'});assert.equal(g.messages.length,1);
});
test('read errors are not uncertain writes and never yield approval',async()=>{
 for(const status of ['conflict','unreviewed','forbidden','unauthenticated','unavailable','invalid-request']){const f=fixture({status});assert.deepEqual(await f.run(),{status});assert.deepEqual(f.messages,[]);}
 const f=fixture();f.afterReview(()=>{throw Error('offline');});assert.deepEqual(await f.run(),{status:'unavailable'});
});
test('malformed or impractically long native confirmation is refused without partial consent',async()=>{
 for(const review of [{...overlap.review,confirmation:'bad'},{...overlap.review,conflicts:[]},{...overlap.review,conflicts:[{...overlap.review.conflicts[0],startAt:'bad'}]},{...overlap.review,conflicts:Array.from({length:21},(_,i)=>({...overlap.review.conflicts[0],id:'peer'+i}))}]){const f=fixture({status:'ok',review});assert.deepEqual(await f.run(),{status:'unreviewed'});assert.deepEqual(f.messages,[]);}
});
test('preapproved command never bypasses review gate',async()=>{const f=fixture(overlap);assert.deepEqual(await f.run({...intent,overlapApproval:'b'.repeat(64)}),{status:'invalid-request'});assert.deepEqual(f.requests,[]);});
