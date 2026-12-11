import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as m from '../security/task-comment-owner-v1.mjs';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const uid='alice',roomId='room-a',taskKey='task-a',op='post-a',now=1796428800000;
const original={id:'taskComment_'+hash([roomId,uid,taskKey,op]),author:'Alice',authorUid:uid,text:'Original',type:'作業メモ',createdAt:now};
const event={id:'taskActivity_'+hash([roomId,uid,taskKey,op]),author:'Alice',text:'作業メモを追加しました。',createdAt:now};
const receipt={taskKey,revision:4,digest:hash(['task-activity-v1',roomId,uid,taskKey,3,'comment-add','作業メモ','Original']),authorUid:uid,committedAt:now};
const row={id:taskKey,revision:5,comments:[original],history:[event]};
const room={shared:{tasks:{[taskKey]:row}},operations:{taskEdits:{[uid]:{[op]:receipt}}}};
const verify=(r=room,comment=original,who=uid,target=taskKey,scope=roomId)=>m.verifiedTaskCommentOwnerV1(r,{uid:who,roomId:scope,taskKey:target,comment});
test('exact creation receipt proves original UID even after display-name change',()=>{
  assert.equal(verify(),true);assert.equal(verify({...room,internal:{identities:{alice:{displayName:'New Name'}}}}),true);
});
test('display name, imported UID, other task or other room never prove ownership',()=>{
  assert.equal(verify(room,{...original,id:'legacy'}),false);assert.equal(verify(room,original,'bob'),false);assert.equal(verify(room,original,uid,'task-b'),false);assert.equal(verify(room,original,uid,taskKey,'room-b'),false);
  assert.equal(verify({...room,operations:{}}),false);assert.equal(verify(room,{...original,authorUid:undefined}),false);
});
test('altered original or receipt or history denies ownership',()=>{
  for(const change of [r=>r.operations.taskEdits.alice[op].digest='0'.repeat(64),r=>r.shared.tasks[taskKey].history=[],r=>r.shared.tasks[taskKey].history[0].author='Forged',r=>r.shared.tasks[taskKey].comments[0].text='Changed',r=>r.operations.taskEdits.alice[op].revision=6]){
    const damaged=structuredClone(room);change(damaged);assert.equal(verify(damaged,damaged.shared.tasks[taskKey].comments[0]),false);
  }
});
test('reply creation proof includes exact same-task reply parent',()=>{
  const reply={...original,replyTo:'parent'},replyEvent={...event,text:'作業メモで返信しました。'};
  const r={...room,shared:{tasks:{[taskKey]:{...row,comments:[{id:'parent'},reply],history:[replyEvent]}}},operations:{taskEdits:{alice:{[op]:{...receipt,digest:hash(['task-activity-v1',roomId,uid,taskKey,3,'comment-reply','作業メモ','Original','parent'])}}}}};
  assert.equal(verify(r,reply),true);assert.equal(verify(r,{...reply,replyTo:'other'}),false);
});
