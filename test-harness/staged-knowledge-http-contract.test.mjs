import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validFormalMixedReviewIntent,projectFormalKnowledgeAck,projectFormalMixedDeleteAck} from './staged-auth-ui-v580/formal-knowledge-http-contract.mjs';
const scope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const taskKey='formalTask_'+'a'.repeat(64);
const knowledgeId='formalKnowledge_'+createHash('sha256').update(JSON.stringify(['knowledge-create-key-v1','room-a','alice','createA'])).digest('hex');
const values={title:'Guide',summary:'Summary',symptom:'Issue',action:'Fix',checkpoint:''};
const create={kind:'create',requestId:'createA',taskKey,expectedTaskRevision:2,values};
const edit={kind:'edit',requestId:'editA',taskKey,expectedTaskRevision:3,knowledgeId,expectedKnowledgeRevision:1,values};
const unlink={kind:'unlink',requestId:'unlinkA',taskKey,expectedTaskRevision:4,knowledgeId,expectedKnowledgeRevision:2};
const plain={kind:'delete',requestId:'deleteA',taskKey,expectedRevision:3};
const approved={...plain,effectsApproval:'b'.repeat(64)};
const created={status:'applied',taskKey,taskRevision:3,knowledgeId,knowledgeRevision:1};
const edited={...created,taskRevision:4,knowledgeRevision:2};
const unlinked={...created,taskRevision:5,knowledgeRevision:3};
test('mixed review only accepts an exact unapproved deletion command',()=>{
 assert.equal(validFormalMixedReviewIntent(plain),true);
 for(const i of [approved,{...plain,scheduleUnlinkApproval:'b'.repeat(64)},{...plain,uid:'alice'},{...plain,expectedRevision:0},{...plain,expectedRevision:Number.MAX_SAFE_INTEGER},{...plain,kind:'status'},null,[]])assert.equal(validFormalMixedReviewIntent(i),false);
});
test('knowledge acknowledgement binds deterministic creation identity and exact revisions for all operations',()=>{
 for(const [intent,ack] of [[create,created],[edit,edited],[unlink,unlinked]]){
  assert.deepEqual(projectFormalKnowledgeAck(intent,ack,scope),ack);
  assert.deepEqual(projectFormalKnowledgeAck(intent,{...ack,status:'already-applied'},scope),{...ack,status:'already-applied'});
 }
 assert.equal(projectFormalKnowledgeAck(create,created,{...scope,roomId:'other'}),null);
 assert.equal(projectFormalKnowledgeAck(create,created,{...scope,uid:'other'}),null);
});
test('knowledge acknowledgement refuses forged identity, revisions, unexpected fields and unknown status',()=>{
 for(const ack of [{...created,taskKey:'other'},{...created,knowledgeId:'formalKnowledge_'+'c'.repeat(64)},{...created,taskRevision:2},{...created,knowledgeRevision:2},{...created,status:'updated'},{...created,body:'private'},{...created,taskRevision:'3'},null,[]])assert.equal(projectFormalKnowledgeAck(create,ack,scope),null);
 assert.equal(projectFormalKnowledgeAck(edit,{...edited,knowledgeId:'other'},scope),null);
 assert.equal(projectFormalKnowledgeAck(unlink,{...unlinked,knowledgeRevision:2},scope),null);
 assert.equal(projectFormalKnowledgeAck({...create,uid:'alice'},created,scope),null);
});
test('mixed deletion acknowledgement permits only the two possible trusted revision outcomes',()=>{
 for(const revision of [4,5])for(const status of ['applied','already-applied']){
  const ack={status,taskKey,revision};assert.deepEqual(projectFormalMixedDeleteAck(approved,ack),ack);
 }
 for(const ack of [{status:'applied',taskKey,revision:3},{status:'applied',taskKey,revision:6},{status:'applied',taskKey:'other',revision:5},{status:'updated',taskKey,revision:5},{status:'applied',taskKey,revision:5,private:'secret'},{status:'applied',taskKey,revision:'5'},null])assert.equal(projectFormalMixedDeleteAck(approved,ack),null);
 assert.equal(projectFormalMixedDeleteAck(plain,{status:'applied',taskKey,revision:5}),null);
});
test('write acknowledgement rejects unsafe integer overflow and non-writer scope',()=>{
 const intent={...approved,expectedRevision:Number.MAX_SAFE_INTEGER-1};
 assert.equal(projectFormalMixedDeleteAck(intent,{status:'applied',taskKey,revision:Number.MAX_SAFE_INTEGER+1}),null);
 assert.equal(projectFormalKnowledgeAck(create,created,{...scope,canWriteShared:false}),null);
});
