import test from 'node:test';
import assert from 'node:assert/strict';
import * as editor from './staged-auth-ui-v580/formal-schedule-editor.mjs';
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const id='formalTask_'+'a'.repeat(64),row={id,title:'Saved task',description:'Do not display this private body',revision:4,lifecycleStatus:'\u672a\u7740\u624b'};
const intent={kind:'delete',requestId:'deleteA',taskKey:id,expectedRevision:4},confirmation='b'.repeat(64);
const schedules=[{id:'schedule-a',title:'Morning meeting',startAt:'2026-12-04T14:30:12.345Z',endAt:'2026-12-04T16:15:00.000Z',revision:2},{id:'schedule-b',title:'Equipment check',startAt:'2026-12-05T01:00:00.000Z',endAt:'2026-12-05T02:00:00.000Z',revision:7}];
const eligible={status:'ok',review:{status:'eligible',task:{id,title:row.title,revision:4},schedules,confirmation}};
function fixture(){
 let current=true,response=structuredClone(eligible),consent=true,reviewHook=()=>{},confirmHook=()=>{},freshScope=scope,freshRow=row,secondCurrent=true;
 const calls=[],dialogs=[];
 const args={scope,intent,row,isCurrent:()=>current,reviewTaskDeletion:async(s,command,fence)=>{calls.push({s,command,frozen:Object.isFrozen(command),current:fence()});await reviewHook();return response;},requestConsent:async(impact,s)=>{dialogs.push({impact,scope:s});await confirmHook();return consent;},verifiedContext:()=>current?{scope:freshScope,row:freshRow,isCurrent:()=>secondCurrent}:null};
 return {calls,dialogs,run:async(patch={})=>{assert.equal(typeof editor.prepareTaskDeletion,'function','task deletion confirmation helper missing');return editor.prepareTaskDeletion({...args,...patch});},response:r=>{response=r;},consent:v=>{consent=v;},current:v=>{current=v;},reviewHook:f=>{reviewHook=f;},confirmHook:f=>{confirmHook=f;},freshScope:s=>{freshScope=s;},freshRow:r=>{freshRow=r;},secondCurrent:v=>{secondCurrent=v;}};
}
test('reviewed deletion presents every saved affected schedule in JST and returns exact frozen approval',async()=>{
 const f=fixture(),result=await f.run();assert.deepEqual(result,{status:'ready',intent:{...intent,scheduleUnlinkApproval:confirmation}});assert.ok(Object.isFrozen(result.intent));assert.deepEqual(f.calls,Array(2).fill({s:scope,command:intent,frozen:true,current:true}));assert.equal(f.dialogs.length,1);
 assert.deepEqual(f.dialogs[0],{scope,impact:{title:'Saved task',schedules:[{title:'Morning meeting',startLocal:'2026-12-04T23:30:12.345',endLocal:'2026-12-05T01:15:00.000'},{title:'Equipment check',startLocal:'2026-12-05T10:00:00.000',endLocal:'2026-12-05T11:00:00.000'}]}});assert.ok(!JSON.stringify(f.dialogs[0]).includes(confirmation)&&!JSON.stringify(f.dialogs[0]).includes(row.description));
});
test('standalone reviewed deletion is explicit; cancellation never produces a write command',async()=>{
 const f=fixture();f.response({...eligible,review:{...eligible.review,schedules:[]}});f.consent(false);assert.deepEqual(await f.run(),{status:'cancelled'});assert.equal(f.calls.length,1);assert.equal(f.dialogs.length,1);assert.deepEqual(f.dialogs[0].impact.schedules,[]);f.consent('true');assert.deepEqual(await f.run(),{status:'cancelled'});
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
test('all 50 schedules can be approved, and over-limit impact never prompts',async()=>{
 const f=fixture();const many=Array.from({length:50},(_,i)=>({...schedules[0],id:'s-'+String(i).padStart(2,'0')}));f.response({...eligible,review:{...eligible.review,schedules:many}});assert.equal((await f.run()).status,'ready');assert.equal(f.dialogs[0].impact.schedules.length,50);assert.equal(f.calls.length,2);
 const g=fixture();g.response({...eligible,review:{...eligible.review,schedules:[...many,{...many[0],id:'s-50'}]}});assert.deepEqual(await g.run(),{status:'unreviewed'});assert.deepEqual(g.dialogs,[]);
});
test('same verified scope after consent can renew the original review in a new generation',async()=>{
 const f=fixture();const next={...scope};f.confirmHook(()=>f.freshScope(next));const result=await f.run();assert.equal(result.status,'ready');assert.equal(f.calls.length,2);assert.equal(f.calls[1].s,next);assert.deepEqual(f.calls[0].command,f.calls[1].command);
});
test('scope loss or a stale target after consent never authorizes deletion',async()=>{
 for(const change of [f=>f.freshScope({...scope,uid:'bob'}),f=>f.freshScope({...scope,role:'admin'}),f=>f.freshRow({...row,revision:5}),f=>f.secondCurrent(false)]){const f=fixture();f.confirmHook(()=>change(f));assert.notEqual((await f.run()).status,'ready');assert.equal(f.calls.length,1);}
});
test('changed impact during consent or a late second read refuses the old approval',async()=>{
 const f=fixture();f.confirmHook(()=>f.response({...eligible,review:{...eligible.review,confirmation:'c'.repeat(64)}}));assert.deepEqual(await f.run(),{status:'conflict'});assert.equal(f.calls.length,2);
 const g=fixture();g.confirmHook(()=>g.reviewHook(()=>g.secondCurrent(false)));assert.deepEqual(await g.run(),{status:'stale'});assert.equal(g.calls.length,2);
});
