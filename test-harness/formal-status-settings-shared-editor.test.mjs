import test from 'node:test';
import assert from 'node:assert/strict';
import {createFormalStatusSettingsEditor} from './staged-auth-ui-v580/formal-status-settings-editor.mjs';
const done='\u5b8c\u4e86',base=['Waiting A','Review A','Other A',done];
const alice={status:'bound',uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const viewer={...alice,uid:'bob',role:'viewer',canWriteShared:false};
const review=Object.freeze({status:'ready',requestId:'op-1',count:2,sourceStatus:'Review A',targetStatus:'New review',reviewId:'statusReview_'+'a'.repeat(64),expiresAt:301000});
function fixture({reviewResult={status:'ok',review},commitResult={status:'applied',requestId:'op-1',count:2},privateResult={status:'applied',requestId:'op-1'}}={}){
 const views=[],privateWrites=[],reviews=[],commits=[];let reloads=0,boardReloads=0,ids=0,hold=null;
 const editor=createFormalStatusSettingsEditor({
  makeRequestId:()=>'op-'+(++ids),
  publish:view=>views.push(structuredClone(view)),
  reload:()=>{reloads++;},refreshBoard:()=>{boardReloads++;},
  writeStatusSettings:async(scope,command,current)=>{assert.equal(current(),true);privateWrites.push({uid:scope.uid,command:structuredClone(command)});return privateResult;},
  reviewSharedStatus:async(scope,command,current)=>{assert.equal(current(),true);reviews.push({uid:scope.uid,command:structuredClone(command)});const pending=hold;if(pending)await pending.promise;return reviewResult;},
  writeReviewedSharedStatus:async(scope,ticket,current)=>{assert.equal(current(),true);commits.push({uid:scope.uid,ticket});if(hold)await hold.promise;return commitResult;}
 });
 editor.setScope(alice);editor.setRead({status:'ready',statuses:base});
 return {editor,last:()=>views.at(-1),privateWrites,reviews,commits,reloads:()=>reloads,boardReloads:()=>boardReloads,
  setReviewResult:fn=>{reviewResult=fn;},setCommitResult:fn=>{commitResult=fn;},
  pause:()=>{let release;const promise=new Promise(resolve=>release=resolve);hold={promise};return ()=>{hold=null;release();};}};
}
test('used rename requires a separate impact confirmation before the same ticket is committed',async()=>{
 const f=fixture();const e=f.editor;e.select('Review A');e.setRenameDraft('New review');
 await e.rename();
 assert.equal(f.last().phase,'review-ready');assert.equal(f.last().impact.count,2);
 assert.equal(f.last().impact.sourceStatus,'Review A');assert.equal(f.last().impact.targetStatus,'New review');
 assert.equal(f.commits.length,0);assert.equal(f.privateWrites.length,0);
 await e.confirmShared();
 assert.equal(f.commits.length,1);assert.equal(f.commits[0].ticket,review);
 assert.equal(f.last().phase,'confirmed');
 e.setRead({status:'ready',statuses:['Waiting A','New review','Other A',done]});assert.equal(f.last().selected,'New review');
 assert.equal(f.reloads(),1);assert.equal(f.boardReloads(),1);
});
test('used delete requires a chosen noncompleted replacement and explicit impact confirmation',async()=>{
 const f=fixture(),e=f.editor;e.select('Review A');
 assert.equal(f.last().canDelete,false);await e.deleteSelected('Review A');assert.equal(f.reviews.length,0);
 e.setReplacementDraft('Other A');assert.equal(f.last().canDelete,true);
 f.setReviewResult({status:'ok',review:Object.freeze({...review,sourceStatus:'Review A',targetStatus:'Other A'})});
 await e.deleteSelected('Review A');
 assert.equal(f.last().impact.kind,'delete-shared');assert.equal(f.last().impact.targetStatus,'Other A');
 assert.equal(f.commits.length,0);e.cancelSharedReview();assert.equal(f.commits.length,0);assert.equal(f.last().impact,null);
});
test('unused status falls back to the existing private writer with the same operation ID',async()=>{
 const f=fixture({reviewResult:{status:'not-in-use'}}),e=f.editor;e.select('Review A');e.setRenameDraft('New review');
 await e.rename();assert.equal(f.reviews.length,1);assert.equal(f.privateWrites.length,1);assert.equal(f.commits.length,0);
 assert.deepEqual(f.privateWrites[0].command,{kind:'rename',requestId:'op-1',baseline:base,status:'Review A',nextStatus:'New review'});
 assert.equal(f.last().phase,'confirmed');assert.equal(f.reloads(),1);assert.equal(f.boardReloads(),1);
});
test('viewer keeps private settings editing but cannot invoke shared review or bulk writer',async()=>{
 const f=fixture({reviewResult:{status:'ready',review}}),e=f.editor;e.setScope(viewer);e.setRead({status:'ready',statuses:base});
 e.select('Review A');e.setRenameDraft('Private rename');await e.rename();
 assert.equal(f.reviews.length,0);assert.equal(f.commits.length,0);assert.equal(f.privateWrites[0].uid,'bob');
});
test('uncertain bulk write retries only the same review object and request',async()=>{
 const f=fixture(),e=f.editor;e.select('Review A');e.setRenameDraft('New review');await e.rename();
 f.setCommitResult({status:'indeterminate',retrySameRequestId:true});await e.confirmShared();
 assert.equal(f.last().phase,'uncertain');assert.equal(f.last().canRetry,true);
 f.setCommitResult({status:'already-applied',requestId:'op-1',count:2});await e.retry();
 assert.equal(f.commits.length,2);assert.equal(f.commits[0].ticket,review);assert.equal(f.commits[1].ticket,review);
 assert.equal(f.last().phase,'confirmed');assert.equal(f.reloads(),1);
});
test('expired ticket after an uncertain write blocks a new operation until explicit discard',async()=>{
 const f=fixture(),e=f.editor;e.select('Review A');e.setRenameDraft('New review');await e.rename();
 f.setCommitResult({status:'indeterminate',retrySameRequestId:true});await e.confirmShared();
 f.setCommitResult({status:'review-unavailable'});await e.retry();
 assert.equal(f.last().phase,'uncertain-expired');assert.equal(f.last().canRetry,false);assert.equal(f.last().canDiscard,true);
 assert.equal(f.commits.length,2);assert.equal(f.reviews.length,1);
 e.discard();assert.equal(f.last().phase,'discarded');assert.equal(f.last().canRename,false);
 assert.equal(f.reloads(),2);assert.equal(f.boardReloads(),2);
});
test('a pre-dispatch unavailable ticket requires a fresh review instead of an uncertain retry',async()=>{
 const f=fixture(),e=f.editor;e.select('Review A');e.setRenameDraft('New review');await e.rename();
 f.setCommitResult({status:'unavailable'});await e.confirmShared();
 assert.equal(f.last().phase,'review-unavailable');assert.equal(f.last().canRetry,false);assert.equal(f.last().canDiscard,false);
 assert.equal(f.commits.length,1);assert.equal(f.reloads(),1);assert.equal(f.boardReloads(),1);
});
test('a late review response after scope lock cannot open the confirmation panel',async()=>{
 const f=fixture(),e=f.editor;e.select('Review A');e.setRenameDraft('New review');
 const release=f.pause();const first=e.rename();e.setScope({status:'locked',reason:'checking'});release();await first;
 assert.equal(f.last().visible,false);assert.equal(f.last().impact,null);assert.equal(f.commits.length,0);
});
test('over-limit review is rejected without private or shared writes',async()=>{
 const f=fixture({reviewResult:{status:'over-limit'}}),e=f.editor;e.select('Review A');e.setRenameDraft('New review');
 await e.rename();assert.equal(f.last().phase,'retirement-conflict');
 assert.equal(f.privateWrites.length,0);assert.equal(f.commits.length,0);
});
