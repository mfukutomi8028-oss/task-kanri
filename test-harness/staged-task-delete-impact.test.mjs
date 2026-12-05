import test from 'node:test';
import assert from 'node:assert/strict';
import * as editor from './staged-auth-ui-v580/formal-schedule-editor.mjs';
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const id='formalTask_'+'a'.repeat(64),row={id,title:'Saved task',description:'Private body',revision:4,lifecycleStatus:'\u672a\u7740\u624b'};
const intent={kind:'delete',requestId:'deleteA',taskKey:id,expectedRevision:4},confirmation='b'.repeat(64);
const rows=Array.from({length:50},(_,i)=>({id:'schedule-'+String(i+1).padStart(2,'0'),title:'Schedule '+(i+1),startAt:'2026-12-04T14:30:12.345Z',endAt:'2026-12-04T16:15:00.000Z',revision:i+1}));
const response={status:'ok',review:{status:'eligible',task:{id,title:row.title,revision:4},schedules:rows,confirmation}};
const input=patch=>({scope,intent,row,isCurrent:()=>true,reviewTaskDeletion:async()=>structuredClone(response),...patch});
async function read(patch={}){assert.equal(typeof editor.readTaskDeletionImpact,'function','structured review unavailable');return editor.readTaskDeletionImpact(input(patch));}
async function renewed(reviewed,patch={}){assert.equal(typeof editor.reconfirmTaskDeletion,'function','fresh approval verification unavailable');return editor.reconfirmTaskDeletion({...input(patch),reviewed});}
test('the complete bounded server impact is available as immutable display data without approval or private fields',async()=>{
 const result=await read();assert.equal(result.status,'reviewed');assert.equal(result.confirmation,confirmation);assert.deepEqual(result.command,intent);
 const view=result.impact;assert.deepEqual(Object.keys(view).sort(),['schedules','title']);assert.equal(view.title,'Saved task');assert.equal(view.schedules.length,50);
 assert.deepEqual(view.schedules[0],{title:'Schedule 1',startLocal:'2026-12-04T23:30:12.345',endLocal:'2026-12-05T01:15:00.000'});assert.equal(view.schedules[49].title,'Schedule 50');
 for(const value of [result,result.scope,result.command,view,view.schedules,...view.schedules])assert.ok(Object.isFrozen(value));
 assert.ok(!JSON.stringify(view).includes(confirmation)&&!JSON.stringify(view).includes('Private body')&&!JSON.stringify(view).includes(id));
});
test('the structured display does not truncate or allow an over-limit or malformed review',async()=>{
 const overflow={...rows[49],id:'schedule-51',title:'Overflow'};
 for(const schedules of [[...rows,overflow],[rows[0],rows[0]],Array(1),[{...rows[0],memo:'Private'}],[{...rows[0],endAt:rows[0].startAt}]]){
  const result=await read({reviewTaskDeletion:async()=>({...response,review:{...response.review,schedules}})});assert.equal(result.status,'unreviewed');assert.equal(Object.hasOwn(result,'impact'),false);
 }
});
test('consent can be rechecked in a new verified generation of the same scope without replacing the command',async()=>{
 const reviewed=await read(),calls=[];const result=await renewed(reviewed,{scope:{...scope},intent:{...intent,requestId:'do-not-use'},reviewTaskDeletion:async(s,command,current)=>{calls.push({s,command,current:current()});return structuredClone(response);}});
 assert.deepEqual(calls,[{s:scope,command:intent,current:true}]);assert.deepEqual(result,{status:'ready',intent:{...intent,scheduleUnlinkApproval:confirmation}});assert.ok(Object.isFrozen(result.intent));
});
test('a renewed approval never silently accepts changed membership, digest, titles or revision',async()=>{
 const reviewed=await read();for(const review of [{...response.review,confirmation:'c'.repeat(64)},{...response.review,schedules:rows.slice(0,49)},{...response.review,schedules:[{...rows[0],title:'Changed'},...rows.slice(1)]},{...response.review,task:{...response.review.task,revision:5}}]){
  const result=await renewed(reviewed,{reviewTaskDeletion:async()=>({...response,review})});assert.notEqual(result.status,'ready');assert.equal(Object.hasOwn(result,'intent'),false);
 }
});
test('changed authority cannot renew a previous account review',async()=>{
 const reviewed=await read();let calls=0;const adapter=async()=>{calls++;return response;};
 for(const changed of [{...scope,uid:'bob'},{...scope,roomId:'room-b'},{...scope,role:'admin'},{...scope,displayName:'Renamed'},{...scope,status:'locked'}])assert.equal((await renewed(reviewed,{scope:changed,reviewTaskDeletion:adapter})).status,'stale');
 assert.equal(calls,0);
});
test('a late renewed read cannot authorize a write when its generation is lost',async()=>{
 const reviewed=await read();let current=true;const result=await renewed(reviewed,{isCurrent:()=>current,reviewTaskDeletion:async()=>{current=false;return response;}});assert.deepEqual(result,{status:'stale'});
});
