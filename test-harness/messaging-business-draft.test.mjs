import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareBusinessDraftFromMessage} from '../workspace-messaging-business-draft.js';
const roomId='roomA',personId='p_'+'a'.repeat(32);
test('message-to-business draft is read-only and retains the original conversation reference',()=>{
  const message={id:'msg_'+personId+'_q_'+'c'.repeat(32),senderId:personId,createdAt:2000,revision:1,body:'PC check\nFollow-up'};
  const context={roomId,conversationId:'self_'+personId,personId,joinedAt:1000};
  const draft=prepareBusinessDraftFromMessage(message,{kind:'task',context,canRead:true});
  assert.equal(draft.title,'PC check');assert.equal(draft.description,'PC check\nFollow-up');assert.deepEqual(draft.source,{roomId,conversationId:context.conversationId,messageId:message.id});
  assert.equal(prepareBusinessDraftFromMessage({...message,deletedAt:3000},{kind:'task',context,canRead:true}),null);
  assert.equal(prepareBusinessDraftFromMessage(message,{kind:'schedule',context,canRead:false}),null);
});


test('creating a business draft from an inline message does not copy storage markers or record ids',()=>{
  const message={id:'msg_'+personId+'_q_'+'c'.repeat(32),senderId:personId,createdAt:2000,revision:1,
    body:'［業務リンク形式:1］\n確認：［業務リンク:task:t1］\n電話対応',refs:[{roomId,type:'task',recordId:'t1'}]};
  const context={roomId,conversationId:'self_'+personId,personId,joinedAt:1000};
  const draft=prepareBusinessDraftFromMessage(message,{kind:'task',context,canRead:true});
  assert.equal(draft.title,'確認：［業務リンク］');
  assert.equal(draft.description,'確認：［業務リンク］\n電話対応');
});
