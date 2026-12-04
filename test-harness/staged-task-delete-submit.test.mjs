import test from 'node:test';
import assert from 'node:assert/strict';
import * as editor from './staged-auth-ui-v580/formal-schedule-editor.mjs';
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const id='formalTask_'+'a'.repeat(64),row={id,title:'Saved task',description:'Do not display this private body',revision:4,lifecycleStatus:'\u672a\u7740\u624b'};
const intent={kind:'delete',requestId:'deleteA',taskKey:id,expectedRevision:4},confirmation='b'.repeat(64);
const schedules=[{id:'schedule-a',title:'Morning meeting',startAt:'2026-12-04T14:30:12.345Z',endAt:'2026-12-04T16:15:00.000Z',revision:2},{id:'schedule-b',title:'Equipment check',startAt:'2026-12-05T01:00:00.000Z',endAt:'2026-12-05T02:00:00.000Z',revision:7}];
const eligible={status:'ok',review:{status:'eligible',task:{id,title:row.title,revision:4},schedules,confirmation}};
function fixture(){
 let current=true,response=structuredClone(eligible),consent=true,reviewHook=()=>{},confirmHook=()=>{};
 const calls=[],dialogs=[];
 const args={scope,intent,row,isCurrent:()=>current,reviewTaskDeletion:async(s,command,fence)=>{calls.push({s,command,frozen:Object.isFrozen(command),current:fence()});await reviewHook();return response;},confirmDeletion:message=>{dialogs.push(message);confirmHook();return consent;}};
 return {calls,dialogs,run:async(patch={})=>{assert.equal(typeof editor.prepareTaskDeletion,'function','task deletion confirmation helper missing');return editor.prepareTaskDeletion({...args,...patch});},response:r=>{response=r;},consent:v=>{consent=v;},current:v=>{current=v;},reviewHook:f=>{reviewHook=f;},confirmHook:f=>{confirmHook=f;}};
}
test('reviewed deletion presents every saved affected schedule in JST and returns exact frozen approval',async()=>{
 const f=fixture(),result=await f.run();assert.deepEqual(result,{status:'ready',intent:{...intent,scheduleUnlinkApproval:confirmation}});assert.ok(Object.isFrozen(result.intent));assert.deepEqual(f.calls,[{s:scope,command:intent,frozen:true,current:true}]);assert.equal(f.dialogs.length,1);
 const message=f.dialogs[0];for(const fragment of ['Saved task','Morning meeting','Equipment check','2026-12-04 23:30:12.345','2026-12-05 01:15:00.000','2026-12-05 10:00:00.000','2\u4ef6','\u4e88\u5b9a\u81ea\u4f53\u306f\u524a\u9664\u3057\u307e\u305b\u3093','\u672a\u4fdd\u5b58'])assert.ok(message.includes(fragment),fragment);assert.ok(!message.includes(confirmation)&&!message.includes(row.description));
});
test('standalone reviewed deletion is explicit; cancellation never produces a write command',async()=>{
 const f=fixture();f.response({...eligible,review:{...eligible.review,schedules:[]}});f.consent(false);assert.deepEqual(await f.run(),{status:'cancelled'});assert.equal(f.calls.length,1);assert.equal(f.dialogs.length,1);assert.match(f.dialogs[0],/0\u4ef6/);f.consent('true');assert.deepEqual(await f.run(),{status:'cancelled'});
});
test('unauthorized, legacy, stale and malformed commands never read or prompt',async()=>{
 const f=fixture();for(const s of [{...scope,status:'locked'},{...scope,role:'viewer',canWriteShared:false},{...scope,canWriteShared:false}])assert.deepEqual(await f.run({scope:s}),{status:'forbidden'});
 for(const patch of [{row:{...row,id:'legacy'}},{row:{...row,revision:5}},{row:{...row,lifecycleStatus:undefined}},{intent:{...intent,expectedRevision:5}},{intent:{...intent,requestId:'__proto__'}},{intent:{...intent,extra:undefined}},{intent:{...intent,scheduleUnlinkApproval:confirmation}}])assert.deepEqual(await f.run(patch),{status:'invalid-request'});
 f.current(false);assert.deepEqual(await f.run(),{status:'stale'});assert.deepEqual(f.calls,[]);assert.deepEqual(f.dialogs,[]);
});
test('scope change after review or consent prevents submission, and command is captured before read',async()=>{
 const f=fixture();f.reviewHook(()=>f.current(false));assert.deepEqual(await f.run(),{status:'stale'});assert.deepEqual(f.dialogs,[]);
 const g=fixture();g.confirmHook(()=>g.current(false));assert.deepEqual(await g.run(),{status:'stale'});assert.equal(g.dialogs.length,1);
 const h=fixture(),mutable={...intent};h.reviewHook(()=>{mutable.requestId='changed';mutable.taskKey='other';});assert.deepEqual((await h.run({intent:mutable})).intent,{...intent,scheduleUnlinkApproval:confirmation});
});
test('generic review failure never prompts or exposes unexpected response details',async()=>{
 const f=fixture();for(const status of ['conflict','unreviewed','forbidden','unauthenticated','unavailable','invalid-request']){f.response({status});assert.deepEqual(await f.run(),{status});}
 f.response({status:'conflict',private:'secret'});assert.deepEqual(await f.run(),{status:'unavailable'});f.reviewHook(()=>{throw Error('Private failure');});assert.deepEqual(await f.run(),{status:'unavailable'});assert.deepEqual(f.dialogs,[]);
});
test('review must match saved task identity and title; invalid schedules and approval are not displayed',async()=>{
 const f=fixture();for(const patch of [{confirmation:'wrong'},{task:{...eligible.review.task,id:'other'}},{task:{...eligible.review.task,title:'Changed without revision'}},{task:{...eligible.review.task,revision:5}},{task:{...eligible.review.task,description:'Private'}},{schedules:[{...schedules[0],memo:'Private'}]},{schedules:[schedules[0],schedules[0]]},{schedules:[...schedules].reverse()},{schedules:[{...schedules[0],endAt:schedules[0].startAt}]},{schedules:[{...schedules[0],startAt:'invalid'}]},{schedules:[{...schedules[0],title:''}]},{schedules:Array(1)}]){f.response({...eligible,review:{...eligible.review,...patch}});assert.notEqual((await f.run()).status,'ready');}
 assert.deepEqual(f.dialogs,[]);
});
test('large native confirmation fails closed rather than presenting a potentially truncated impact list',async()=>{
 const f=fixture();const many=Array.from({length:21},(_,i)=>({...schedules[0],id:'s-'+String(i).padStart(2,'0')}));f.response({...eligible,review:{...eligible.review,schedules:many}});assert.deepEqual(await f.run(),{status:'unreviewed'});assert.deepEqual(f.dialogs,[]);
});
