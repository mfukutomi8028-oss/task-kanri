import test from 'node:test';
import assert from 'node:assert/strict';
import {createFormalSharedStatusRetirement} from './staged-auth-ui-v580/formal-shared-status-retirement.mjs';
const scope={status:'bound',uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const statuses=['未着手','Waiting','Review','完了'];
function fixture(){
 const views=[],reviews=[],writes=[];let reply=null,hold=null,reloads=0,id=0;
 const editor=createFormalSharedStatusRetirement({publish:v=>views.push(structuredClone(v)),makeRequestId:()=>`shared-${++id}`,
  review:async(s,c,current)=>{reviews.push({s,c,current});if(hold)await hold.promise;return reply??{status:'ready',count:2,targetStatus:c.kind==='rename-shared'?c.nextStatus:c.replacementStatus,confirmation:'a'.repeat(64)};},
  write:async(s,c,current)=>{writes.push({s,c,current});return reply??{status:'applied',requestId:c.requestId,count:2};},reload:()=>reloads++});
 editor.setScope(scope);editor.setStatuses(statuses);editor.select('Waiting');editor.setReplacement('Review');
 return {editor,views,reviews,writes,last:()=>views.at(-1),reply:v=>reply=v,reloads:()=>reloads,pause(){let release;const promise=new Promise(r=>release=r);hold={promise};return()=>{hold=null;release();};}};
}
test('review is read-only, returns only count and target, then exact confirmation is written',async()=>{
 const f=fixture(),review=await f.editor.beginRename();assert.deepEqual(review,{status:'reviewed',count:2,targetStatus:'Review'});
 assert.equal(f.writes.length,0);assert.deepEqual(await f.editor.confirm(true),{status:'confirmed'});
 assert.equal(f.writes.length,1);assert.equal(f.writes[0].c.kind,'rename-shared');
});
test('an unused status can be delegated to the existing private settings writer',async()=>{
 const f=fixture();f.reply({status:'not-in-use'});
 assert.deepEqual(await f.editor.beginRename(),{status:'not-in-use'});
 assert.equal(f.writes.length,0);
});
test('cancelling a reviewed operation clears the confirmation handle',async()=>{
 const f=fixture();await f.editor.beginRename();
 assert.deepEqual(await f.editor.confirm(false),{status:'cancelled'});
 assert.deepEqual(await f.editor.confirm(true),{status:'cancelled'});
 assert.equal(f.writes.length,0);
});
test('scope change invalidates a delayed review and prevents stale confirmation',async()=>{
 const f=fixture(),release=f.pause(),pending=f.editor.beginRename();f.editor.setScope({...scope,uid:'bob'});release();
 assert.deepEqual(await pending,{status:'stale'});assert.equal(f.last().canConfirm,false);
});
test('unknown write result retains the same immutable operation for explicit retry',async()=>{
 const f=fixture();await f.editor.beginDelete();f.reply({status:'indeterminate',retrySameRequestId:true});
 assert.deepEqual(await f.editor.confirm(true),{status:'uncertain',retrySameRequestId:true});
 const first=f.writes.at(-1).c;f.reply({status:'already-applied',requestId:first.requestId,count:2});
 assert.deepEqual(await f.editor.retry(),{status:'confirmed'});assert.equal(f.writes.at(-1).c.requestId,first.requestId);
});
test('viewer and invalid replacement never reach review or write',async()=>{
 const f=fixture();f.editor.setScope({...scope,role:'viewer',canWriteShared:false});assert.deepEqual(await f.editor.beginRename(),{status:'invalid-request'});
 assert.equal(f.reviews.length,0);assert.equal(f.writes.length,0);
});
test('status refresh invalidates a pending confirmation',async()=>{
 const f=fixture();await f.editor.beginRename();f.editor.setStatuses([...statuses,'New']);assert.deepEqual(await f.editor.confirm(true),{status:'cancelled'});
});
