import test from 'node:test';
import assert from 'node:assert/strict';
const formal=await import('./staged-auth-ui-v580/formal-preview-http.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND')return {};throw error;});
const origin='http://127.0.0.1:12345';
const page='<!doctype html><script type="module" src="./client.js"></script>';
const request=(method,pathname,extra={})=>({method,pathname,origin,originHeader:origin,...extra});
const fixture=()=>{
 const calls=[];
 const inspect=async token=>{calls.push(token);return {status:'bound',session:{uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true}};};
 const readAsset=name=>name==='index.html'?page:'// '+name;
 return {calls,inspect,readAsset,run:r=>formal.dispatchFormalPreviewRequest(r,{inspect,readAsset})};
};
test('formal page reuses the shared template and pins only local SDK imports',async()=>{
 const f=fixture(),response=await f.run(request('GET','/formal/'));assert.equal(response.code,200);assert.match(response.body,/formal-entry\.mjs/);assert.doesNotMatch(response.body,/src="\.\/client\.js"/);assert.match(response.body,/13\.1\.0\/firebase-app\.js/);assert.match(response.body,/\/formal\/vendor\/firebase-app\.js/);assert.match(response.headers['content-security-policy'],/connect-src 'self' http:\/\/127\.0\.0\.1:9099/);assert.match(response.headers['content-security-policy'],/sha256-/);assert.equal(response.headers['cache-control'],'no-store');assert.deepEqual(f.calls,[]);
});
test('only reviewed static assets are served and unknown paths do not resolve',async()=>{
 const f=fixture();for(const path of ['/formal/style.css','/formal/formal-entry.mjs','/formal/formal-ui.mjs','/formal/formal-task-detail-editor-v1.mjs','/security/task-detail-fields-v1.mjs','/security/task-collection-fields-v1.mjs','/security/task-activity-v1.mjs','/security/task-mention-wire-v1.mjs','/security/inbox-state-v1.mjs','/security/task-creation-fields-v1.mjs','/formal/formal-task-status-label.mjs','/formal/formal-status-settings-reader.mjs','/formal/formal-status-settings-editor.mjs','/formal/formal-shared-status-retirement.mjs','/formal/formal-board-transport.mjs','/formal/vendor/firebase-app.js','/formal/vendor/firebase-auth.js','/security/staged-browser-account-session.mjs','/security/staged-status-settings-contract.mjs'])assert.equal((await f.run(request('GET',path))).code,200);
 for(const path of ['/formal/vendor/package.json','/formal/../package.json','/formal/access','/formal/vendor/firebase-admin.js'])assert.equal(await f.run(request('GET',path)),null);
});
test('formal access requires same origin and a bearer token before calling authority',async()=>{
 const f=fixture();assert.equal((await f.run(request('POST','/formal/access',{originHeader:'https://other.test',authorizationHeader:'Bearer synthetic'}))).code,403);assert.equal((await f.run(request('POST','/formal/access'))).code,401);assert.equal((await f.run(request('POST','/formal/access',{authorizationHeader:'Basic fake'}))).code,401);assert.equal((await f.run(request('POST','/formal/access',{authorizationHeader:'Bearer synthetic',hasBody:true}))).code,400);assert.deepEqual(f.calls,[]);
});
test('formal access returns only the trusted current account projection and no cookie',async()=>{
 const f=fixture(),response=await f.run(request('POST','/formal/access',{authorizationHeader:'Bearer synthetic'}));assert.equal(response.code,200);assert.deepEqual(JSON.parse(response.body),{status:'bound',session:{uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true,approved:true}});assert.deepEqual(f.calls,['Bearer synthetic']);assert.equal(response.headers['set-cookie'],undefined);assert.equal(response.headers['cache-control'],'no-store');
});
test('denials and authority failures do not leak stale projection or exception details',async()=>{
 for(const [check,code,status] of [[()=>({status:'forbidden',session:{displayName:'Secret'}}),403,'forbidden'],[()=>({status:'unauthenticated'}),401,'unauthenticated'],[()=>{throw Error('private error');},503,'unavailable']]){
  const r=await formal.dispatchFormalPreviewRequest(request('POST','/formal/access',{authorizationHeader:'Bearer synthetic'}),{inspect:check,readAsset:()=>page});assert.equal(r.code,code);assert.deepEqual(JSON.parse(r.body),{status});
 }
});

test('formal preview serves the exact reviewed formatting codec without widening static file access',async()=>{
 const f=fixture(),response=await f.run(request('GET','/note-text-format-v671.js'));
 assert.equal(response.code,200);assert.equal(response.headers['content-type'],'text/javascript; charset=utf-8');assert.equal(response.body,'// ../../note-text-format-v671.js');assert.deepEqual(f.calls,[]);
 assert.equal(await f.run(request('GET','/personal-sticky-core-v659.js')),null);
});

const jsonStream=value=>({async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify(value),'utf8');}});
const sharedRename={kind:'rename-shared',requestId:'httpStatusRenameA',baseline:['未着手','Waiting','完了'],status:'Waiting',nextStatus:'Review'};
const formalPost=(pathname,intent)=>request('POST',pathname,{
 authorizationHeader:'Bearer synthetic',hasBody:true,contentType:'application/json',bodyStream:jsonStream(intent)
});
test('shared status review is opt-in and returns only the minimal confirmation projection',async()=>{
 const f=fixture(),review={status:'ready',count:2,targetStatus:'Review',confirmation:'a'.repeat(64),
  affected:[{taskKey:'private-task-a',expectedRevision:1},{taskKey:'private-task-b',expectedRevision:4}]};
 assert.equal(await f.run(formalPost('/formal/shared-status-review',sharedRename)),null);
 const response=await formal.dispatchFormalPreviewRequest(formalPost('/formal/shared-status-review',sharedRename),{
  inspect:f.inspect,readAsset:f.readAsset,sharedStatusPreview:true,
  reviewSharedStatus:async input=>{assert.equal(input.roomId,'room-a');assert.deepEqual(input.intent,sharedRename);return review;}
 });
 assert.equal(response.code,200);
 assert.deepEqual(JSON.parse(response.body),{status:'ready',count:2,targetStatus:'Review',confirmation:'a'.repeat(64)});
 assert.doesNotMatch(response.body,/private-task-a|private-task-b|expectedRevision/);
});
test('shared status review rejects a changed authority scope after the server-side scan',async()=>{
 let count=0;
 const response=await formal.dispatchFormalPreviewRequest(formalPost('/formal/shared-status-review',sharedRename),{
  inspect:async()=>{count++;return {status:'bound',session:{uid:'alice',roomId:'room-a',displayName:'Alice',
   role:count===1?'editor':'viewer',canWriteShared:count===1}};},
  sharedStatusPreview:true,
  reviewSharedStatus:async()=>({status:'ready',count:1,targetStatus:'Review',confirmation:'b'.repeat(64),
   affected:[{taskKey:'private-task',expectedRevision:1}]})
 });
 assert.equal(response.code,403);assert.deepEqual(JSON.parse(response.body),{status:'forbidden'});assert.equal(count,2);
});
test('shared status retirement write is opt-in and returns only its strict receipt acknowledgement',async()=>{
 const f=fixture(),intent={...sharedRename,confirmation:'c'.repeat(64)};
 assert.equal(await f.run(formalPost('/formal/shared-status-retirement',intent)),null);
 const response=await formal.dispatchFormalPreviewRequest(formalPost('/formal/shared-status-retirement',intent),{
  inspect:f.inspect,sharedStatusPreview:true,
  writeSharedStatus:async input=>({status:'applied',requestId:input.intent.requestId,count:2})
 });
 assert.equal(response.code,200);
 assert.deepEqual(JSON.parse(response.body),{status:'applied',requestId:intent.requestId,count:2});
});
test('shared status retirement write rejects viewers before invoking the trusted writer',async()=>{
 let writes=0;
 const response=await formal.dispatchFormalPreviewRequest(formalPost('/formal/shared-status-retirement',{...sharedRename,confirmation:'d'.repeat(64)}),{
  inspect:async()=>({status:'bound',session:{uid:'bob',roomId:'room-a',displayName:'Bob',role:'viewer',canWriteShared:false}}),
  sharedStatusPreview:true,writeSharedStatus:async()=>{writes++;return {status:'applied',requestId:'bad',count:1};}
 });
 assert.equal(response.code,403);assert.deepEqual(JSON.parse(response.body),{status:'forbidden'});assert.equal(writes,0);
});

test('newly connected task template, memo, config and batch schedule modules are served by the isolated preview',async()=>{
  const paths=['task-template-wire-v1.mjs','business-memo-wire-v1.mjs','board-config-wire-v1.mjs','schedule-batch-wire-v1.mjs'];
  const f=fixture();
  for(const name of paths){
    const response=await f.run(request('GET','/security/'+name));
    assert.ok(response,'Expected reviewed browser module '+name);
    assert.equal(response.code,200);
    assert.equal(response.headers['content-type'],'text/javascript; charset=utf-8');
    assert.equal(response.headers['cache-control'],'no-store');
    assert.equal(response.body,'// ../../security/'+name);
  }
  assert.equal(await f.run(request('GET','/security/firebase-admin-room-service-v1.mjs')),null);
  assert.equal(await f.run(request('GET','/security/staged-task-lifecycle.mjs')),null);
  assert.deepEqual(f.calls,[]);
});
