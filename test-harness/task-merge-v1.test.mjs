import test from 'node:test';
import assert from 'node:assert/strict';
import * as merge from '../security/staged-task-merge-v1.mjs';
import * as wire from '../security/task-merge-wire-v1.mjs';
const now=1800000000000,actor={uid:'alice',roomId:'room',now};
const status='\u672a\u7740\u624b',done='\u5b8c\u4e86';
const comment=(id,text)=>({id,text,author:'Alice',type:'\u4f5c\u696d\u30e1\u30e2',createdAt:now-1,authorUid:'alice'});
const row=(id,extra={})=>({id,title:id,description:'',revision:1,status,recurrence:'none',pinned:false,completedAt:0,completedMemo:'',updatedAt:now-1,history:[],...extra});
const room=()=>({access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},workflowV148Rest:{savedViews:{keep:1},relations:{a:{b:true,c:true},b:{a:true},d:{a:true},e:{c:true}}},workflowV152Rest:{extra:{keep:1}}},shared:{tasks:{a:row('a',{description:'source',pinned:true,tags:['both','src'],checklist:[{id:'ca',text:'same',done:true},{id:'cb',text:'new',done:false}],comments:[comment('sa','source comment')]}),b:row('b',{description:'target',tags:['both','dst'],checklist:[{id:'ct',text:'same',done:false}],comments:[comment('ta','target comment')]}),c:row('c'),d:row('d'),e:row('e')},schedules:{keep:{relatedTaskId:'a'}}},personal:{alice:{reminders:{a:{at:now+60000,note:'own'}}},bob:{reminders:{a:{at:now+60000,note:'other'}}}}});
const query={taskKey:'a',targetKey:'b',expectedRevision:1,expectedTargetRevision:1};
const review=(r,q=query,a=actor)=>merge.reviewTaskMergeV1(r,q,a);
const command=(r,q=query,a=actor)=>({...q,kind:'task-merge',requestId:'merge-1',approval:review(r,q,a)?.approval});
const plan=(r,i=command(r),a=actor)=>merge.planRoomTaskMergeV1(r,i,a);
test('review reports precise effects without disclosing task contents or private reminders',()=>{
  const r=room(),before=structuredClone(r),out=review(r);
  assert.ok(out);assert.equal(wire.validTaskMergeReviewV1(query,out),true);
  assert.deepEqual({...out,approval:undefined},{...query,approval:undefined,addsDescription:true,addedTags:1,addedChecklist:1,addedComments:1,movedRelations:2});
  assert.deepEqual(r,before);assert.equal(JSON.stringify(out).includes('other'),false);assert.equal(JSON.stringify(out).includes('source comment'),false);
});
test('merge preserves source content and target history while archiving and redirecting related edges atomically',()=>{
  const r=room(),before=structuredClone(r),intent=command(r),out=plan(r,intent);assert.equal(out.action,'commit');
  const next=out.room,a=next.shared.tasks.a,b=next.shared.tasks.b;
  assert.equal(a.revision,2);assert.equal(a.status,done);assert.equal(a.pinned,false);assert.equal(a.duplicateOf,'b');assert.equal(a.description,'source');assert.deepEqual(a.comments,before.shared.tasks.a.comments);assert.equal(a.history.length,1);
  assert.equal(b.revision,2);assert.equal(b.status,status);assert.match(b.description,/^target\n\n---\n.*\nsource$/u);assert.deepEqual(b.tags,['both','dst','src']);assert.deepEqual(b.checklist,[{id:'ct',text:'same',done:false},{id:'cb',text:'new',done:false}]);assert.deepEqual(b.comments,[comment('ta','target comment'),comment('sa','source comment')]);assert.equal(b.history.length,1);
  assert.deepEqual(next.internal.workflowV152Rest,{extra:{keep:1},archives:{a:{archivedAt:now,archivedBy:'Alice',reason:'duplicate'}},duplicates:{a:{targetId:'b',mergedAt:now,mergedBy:'Alice'}}});
  assert.deepEqual(next.internal.workflowV148Rest,{savedViews:{keep:1},relations:{b:{c:true,d:true},c:{b:true},d:{b:true},e:{c:true}}});
  assert.deepEqual(next.shared.schedules,before.shared.schedules);assert.deepEqual(next.personal,before.personal);assert.deepEqual(r,before);
  assert.deepEqual(Object.keys(next.operations.taskMergeWrites.alice['merge-1']).sort(),['committedAt','digest']);
});
test('viewer, suspended or unapproved member cannot review, commit or replay',()=>{
  const r=room(),i=command(r),committed=plan(r,i).room;
  for(const a of [{...actor,uid:'bob'},{...actor,uid:'missing'}]){assert.equal(review(r,query,a),null);assert.equal(plan(r,i,a).reason,'not-authorized');}
  committed.internal.identities.alice.suspendedAt=now;assert.equal(plan(committed,i).reason,'not-authorized');
  r.internal.identities.alice.approved=false;assert.equal(review(r),null);
});
test('review digest fences same-revision content, relation and archive changes, and wrong actor or room',()=>{
  const base=room(),i=command(base);
  for(const mutate of [r=>r.shared.tasks.a.description='changed',r=>r.shared.tasks.b.revision++,r=>r.internal.workflowV148Rest.relations.c={a:true},r=>r.internal.workflowV152Rest.archives={b:{archivedAt:now,archivedBy:'Alice',reason:'manual'}}]){
    const r=room();mutate(r);assert.equal(plan(r,i).action,'deny');assert.equal(r.operations,undefined);
  }
  assert.equal(plan(base,i,{...actor,roomId:'different'}).action,'deny');
});
test('pending prerequisite links, recurrence, duplicate chains, existing archive and malformed graph prevent merge',()=>{
  for(const mutate of [r=>r.internal.workflowV148Rest.dependencies={a:{c:true}},r=>r.internal.workflowV148Rest.dependencies={c:{a:true}},r=>r.internal.workflowV148Rest.dependencies={gone:{a:true}},r=>r.shared.tasks.a.recurrence='weekly',r=>r.shared.tasks.d.recurringParentId='b',r=>r.internal.workflowV152Rest.duplicates={c:{targetId:'a',mergedAt:now,mergedBy:'Alice'}},r=>r.internal.workflowV152Rest.archives={a:{archivedAt:now,archivedBy:'Alice',reason:'manual'}},r=>r.internal.workflowV148Rest.relations.a.c=false]){
    const r=room();mutate(r);assert.equal(review(r),null);
  }
});
test('capacity and conflicting checklist/comment identity reject without clipping data',()=>{
  for(const mutate of [r=>r.shared.tasks.a.description='x'.repeat(2000),r=>r.shared.tasks.b.tags=Array.from({length:20},(_,i)=>'tag'+i),r=>r.shared.tasks.a.checklist=[{id:'ct',text:'different',done:false}],r=>r.shared.tasks.a.comments=[comment('ta','different')],r=>r.shared.tasks.a.comments=Array.from({length:200},(_,i)=>comment('s'+i,'x')),r=>r.shared.tasks.a.history=[{commentMutationV1:{activity:{kind:'comment-delete'}}}],r=>r.shared.tasks.a.comments[0].reactions={like:['Alice']}]){
    const r=room();mutate(r);const before=structuredClone(r);assert.equal(review(r),null);assert.deepEqual(r,before);
  }
});
test('historical retry cannot repeat the merge or restore later edited links',()=>{
  const r=room(),i=command(r),saved=plan(r,i).room;saved.shared.tasks.b.description='later edit';saved.shared.tasks.b.revision=3;delete saved.internal.workflowV148Rest.relations.b;const before=structuredClone(saved);
  assert.deepEqual(plan(saved,i),{action:'replayed',taskKey:'a',targetKey:'b',revision:2,targetRevision:2,requestId:'merge-1'});assert.deepEqual(saved,before);
  assert.equal(plan(saved,{...i,approval:'0'.repeat(64)}).reason,'request-id-reused');
});
test('wire binds both IDs, revisions, approval and request identity',()=>{
  const i=command(room()),ack={status:'applied',taskKey:'a',targetKey:'b',revision:2,targetRevision:2,requestId:'merge-1'};
  assert.equal(wire.validTaskMergeIntentV1(i),true);assert.deepEqual(wire.taskMergeAckV1(i,ack),ack);
  for(const bad of [{...i,uid:'alice'},{...i,targetKey:'a'},{...i,approval:'bad'},{...i,expectedRevision:Number.MAX_SAFE_INTEGER}])assert.equal(wire.validTaskMergeIntentV1(bad),false);
  for(const bad of [{...ack,targetKey:'c'},{...ack,targetRevision:3},{...ack,requestId:'wrong'},{...ack,extra:true}])assert.equal(wire.taskMergeAckV1(i,bad),null);
});
