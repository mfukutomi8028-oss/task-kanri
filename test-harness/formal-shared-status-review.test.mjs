import test from 'node:test';
import assert from 'node:assert/strict';
import * as contract from '../security/staged-status-settings-contract.mjs';
const storeApi=await import('./staged-auth-ui-v580/formal-shared-status-review-store.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND'&&error.message.includes('formal-shared-status-review-store.mjs'))return {};throw error;});
const done='\u5b8c\u4e86',open='\u672a\u7740\u624b',base=['Waiting A','Other A',done];
const scope={uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const rename=(patch={})=>({kind:'rename-shared',requestId:'opA',baseline:[...base],status:'Waiting A',nextStatus:'Review A',...patch});
const remove=(patch={})=>({kind:'delete-shared',requestId:'opB',baseline:[...base],status:'Waiting A',replacementStatus:'Other A',...patch});
const internal=(patch={})=>({status:'ready',count:2,targetStatus:'Review A',affected:[{taskKey:'task-a',expectedRevision:1},{taskKey:'task-z',expectedRevision:3}],confirmation:'a'.repeat(64),...patch});
function parse(command){assert.equal(typeof contract.parseStagedSharedStatusRetirement,'function','missing browser-safe shared command parser');return contract.parseStagedSharedStatusRetirement(command);}
function project(command,result){assert.equal(typeof contract.projectSharedStatusReview,'function','missing review projection validator');return contract.projectSharedStatusReview(command,result);}
function fixture(){assert.equal(typeof storeApi.createFormalSharedStatusReviewStore,'function','missing review store');let now=1000;const store=storeApi.createFormalSharedStatusReviewStore({now:()=>now});return {store,setNow:value=>{now=value;}};}
test('shared command uses the same canonical custom source and explicit noncomplete destination',()=>{
 assert.deepEqual(parse(rename()),{privateIntent:{kind:'rename',requestId:'opA',baseline:base,status:'Waiting A',nextStatus:'Review A'},targetStatus:'Review A',desired:['Review A','Other A',done]});
 assert.equal(parse(remove({replacementStatus:open})).targetStatus,open);
 for(const command of [rename({uid:'bob'}),rename({nextStatus:done}),rename({nextStatus:'waiting a'}),rename({status:done}),remove({replacementStatus:done}),remove({replacementStatus:'Waiting A'}),remove({replacementStatus:'Peer label'}),remove({force:true})])assert.equal(parse(command),null);
 assert.equal(contract.validPersonalStatusSettingsIntent(rename()),false);
});
test('only exact aggregate review projection is accepted, never internal digest or task IDs',()=>{
 const command=rename(),answer={status:'ready',requestId:'opA',count:2,sourceStatus:'Waiting A',targetStatus:'Review A',reviewId:'statusReview_'+'b'.repeat(64),expiresAt:301000};
 assert.deepEqual(project(command,answer),answer);
 for(const patch of [{count:0},{count:51},{count:1.5},{sourceStatus:'Other A'},{targetStatus:'Other A'},{requestId:'opB'},{reviewId:'a'.repeat(64)},{expiresAt:0},{confirmation:'a'.repeat(64)},{affected:['task-a']},{scope:scope}])assert.equal(project(command,{...answer,...patch}),null);
});
test('opaque ticket is tied to exact command and scope, and stores only immutable write command and count',()=>{
 const {store}=fixture(),command=rename(),result=store.issue(scope,command,internal());
 assert.equal(result.count,2);assert.equal(result.expiresAt,301000);assert.match(result.reviewId,/^statusReview_[0-9a-f]{64}$/);assert.deepEqual(project(command,result),result);
 assert.equal(JSON.stringify(result).includes('task-a'),false);assert.equal(JSON.stringify(result).includes('a'.repeat(64)),false);
 const expected={intent:{...command,confirmation:'a'.repeat(64)},count:2};assert.deepEqual(store.resolve(scope,command,result.reviewId),expected);
 for(const other of [{...scope,uid:'bob'},{...scope,roomId:'room-b'},{...scope,role:'admin'},{...scope,displayName:'Other'},{...scope,role:'viewer',canWriteShared:false}])assert.equal(store.resolve(other,command,result.reviewId),null);
 for(const other of [rename({requestId:'opB'}),rename({nextStatus:'Changed'}),rename({baseline:[done,'Waiting A','Other A']}),remove()])assert.equal(store.resolve(scope,other,result.reviewId),null);
 const resolved=store.resolve(scope,command,result.reviewId);assert.equal(Object.isFrozen(resolved.intent.baseline),true);assert.equal(Object.isFrozen(resolved.intent),true);command.baseline.reverse();assert.equal(store.resolve(scope,command,result.reviewId),null);
});
test('duplicate review does not extend expiry; new snapshot creates independent ticket; expired proof cannot resolve',()=>{
 const {store,setNow}=fixture(),command=rename(),first=store.issue(scope,command,internal());setNow(2000);
 assert.deepEqual(store.issue(scope,command,internal()),first);
 const changed=store.issue(scope,command,internal({confirmation:'c'.repeat(64)}));assert.notEqual(changed.reviewId,first.reviewId);assert.equal(changed.expiresAt,302000);
 setNow(301000);assert.equal(store.resolve(scope,command,first.reviewId),null);assert.ok(store.resolve(scope,command,changed.reviewId));
 setNow(302000);assert.equal(store.resolve(scope,command,changed.reviewId),null);
});
test('invalid trusted outcome, malformed commands and nonediting scope issue no ticket',()=>{
 const {store}=fixture();for(const result of [null,{status:'forbidden'},internal({count:51}),internal({count:1}),internal({targetStatus:'Wrong'}),internal({confirmation:'bad'}),internal({affected:[]})])assert.equal(store.issue(scope,rename(),result),null);
 assert.equal(store.issue({...scope,role:'viewer',canWriteShared:false},rename(),internal()),null);assert.equal(store.issue(scope,rename({force:true}),internal()),null);
});
test('bounded storage never evicts a live review to accept more tickets',()=>{
 const {store,setNow}=fixture(),first=store.issue(scope,rename(),internal());
 for(let i=1;i<16;i++)assert.ok(store.issue(scope,rename({requestId:'op'+i}),internal()));
 assert.equal(store.issue(scope,rename({requestId:'overflow'}),internal()),null);assert.ok(store.resolve(scope,rename(),first.reviewId));
 for(let u=1;u<16;u++)for(let i=0;i<16;i++)assert.ok(store.issue({...scope,uid:'user'+u},rename({requestId:'op'+i}),internal()));
 assert.equal(store.issue({...scope,uid:'more'},rename(),internal()),null);setNow(301000);assert.ok(store.issue({...scope,uid:'more'},rename(),internal()));
});
