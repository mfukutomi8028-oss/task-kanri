import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as m from '../security/task-recurring-root-removal-v1.mjs';
import {buildRecurringTaskSuccessorV1} from '../security/task-recurring-successor-v1.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const root='formalTask_'+hash(['alice','create-a']),a='rec-'+root+'-2027-01-25',b='rec-'+root+'-2027-02-25',c='rec-'+root+'-2027-03-25';
const open='\u672a\u7740\u624b',done='\u5b8c\u4e86';
const time=v=>Date.parse(v+'T03:00:00Z');
const scope={uid:'alice',roomId:'room-a'},actor={...scope,requestId:'remove-root',role:'editor',displayName:'Alice',now:time('2027-01-10')};
const event=(uid,op,at,author,text)=>({id:'taskAction_'+hash([uid,op]),author,text,createdAt:at});
function fixture(count=3){
  const now=time('2027-01-01'),rule={anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count,endDate:'',selectedDates:[]};
  const repeat={method:'monthlyDay',rule},r={...rule,seriesId:root,occurrenceDate:'',generatedCount:0};delete r.selectedDates;
  const row={id:root,operationId:root,revision:1,title:'Inspection',description:'Memo',assignee:'Alice',category:'IT',status:open,priority:'\u4e2d',dueDate:'2027-01-03',dueTime:'09:00',requester:'Bob',tags:['IT'],checklist:[{id:'check-a',text:'Check',done:true}],pinned:true,knowledgeId:'',recurrence:repeat.method,recurrenceRule:r,recurringParentId:'',nextRecurringTaskId:'',createdAt:now,createdBy:'Alice',updatedAt:now,updatedBy:'Alice',completedAt:0,completedMemo:'',history:[event('alice','create-a',now,'Alice','\u30bf\u30b9\u30af\u3092\u4f5c\u6210\u3057\u307e\u3057\u305f\u3002')]};
  return {shared:{tasks:{[root]:row,other:{id:'other',title:'Keep'}}},personal:{bob:{note:'Keep'}},operations:{taskLifecycleWrites:{alice:{'create-a':{kind:'create-recurring',taskKey:root,revision:1,digest:'a'.repeat(64),authorUid:'alice',committedAt:now,recurrenceDigest:hash(['task-recurring-rule-v1',scope.roomId,root,repeat])}}}}};
}
// Construct synthetic trusted lifecycle output, using the existing successor
// builder and the actual receipt/history contract. Dates/counts asserted below
// are independent literals; the new verifier must reject corrupted output.
function status(room,id,op,next,now,uid='alice',generate=true){
  const rows=room.shared.tasks,before=rows[id],rev=before.revision,author=uid==='alice'?'Alice':'Bob',previous=before.status;
  const text='\u72b6\u614b\u3092\u300c'+previous+'\u300d\u304b\u3089\u300c'+next+'\u300d\u3078\u5909\u66f4\u3057\u307e\u3057\u305f\u3002';
  let child=null;if(generate&&next===done&&!before.nextRecurringTaskId){const generated=buildRecurringTaskSuccessorV1(before,{uid,requestId:op,author,now});assert.ok(generated);child=generated.child;}
  rows[id]={...before,status:next,revision:rev+1,updatedBy:author,updatedAt:Math.max(before.updatedAt,now),completedAt:next===done?now:0,completedMemo:'',history:[...before.history,event(uid,op,now,author,text)],lastChange:{label:'\u72b6\u614b\u5909\u66f4',summary:previous+' \u2192 '+next,details:['\u72b6\u614b: '+previous+' \u2192 '+next],historyText:text},...(child?{nextRecurringTaskId:child.id,recurrenceRule:{...before.recurrenceRule,generatedCount:child.recurrenceRule.generatedCount}}:{})};
  if(child)rows[child.id]=child;
  const writes=room.operations.taskLifecycleWrites;writes[uid]??={};writes[uid][op]={kind:'recurring-status',taskKey:id,revision:rev+1,digest:hash(['task-recurring-status-v1',scope.roomId,uid,id,rev,next,'']),authorUid:uid,committedAt:now,successorId:child?.id??'',successorDate:child?.recurrenceRule.occurrenceDate??''};
}
function candidate(existing=false,count=3){
  const room=fixture(count);
  if(existing){status(room,root,'first',done,time('2027-01-05'));assert.ok(room.shared.tasks[a]);}
  const result=m.buildRecurringRootRemovalV1(room,{root,ids:existing?[root,a]:[root]},root,actor);assert.ok(result);return result.candidate;
}
const check=room=>typeof m.reviewRecurringRootRemovalHistoryV1==='function'?m.reviewRecurringRootRemovalHistoryV1(room,scope.roomId,scope.uid,actor.requestId):null;
const command=existing=>({kind:'recurring-root-delete',taskKey:root,expectedRevision:existing?2:1,requestId:actor.requestId,scope:'one',confirmation:'a'.repeat(64)});
const prepare=(room,intent)=>m.prepareRecurringRootRemovalReceiptV1?.(room,intent,scope)??null;
const verify=(room,intent)=>m.verifyRecurringRootRemovalReceiptV1?.(room,intent,scope)??null;
function committed(existing=false){const room=candidate(existing),intent=command(existing),receipt=prepare(room,intent);assert.ok(receipt);room.operations.taskLifecycleWrites.alice[actor.requestId]=receipt;return {room,intent,receipt};}
function later(existing=false){const room=candidate(existing);status(room,a,'finish-a',done,time('2027-01-26'),'bob');status(room,b,'finish-b',done,time('2027-02-26'));return room;}
test('both root-removal shapes accept later deterministic children and keep historical count',()=>{
  for(const existing of [true,false]){const room=later(existing),before=structuredClone(room),series=check(room);assert.ok(series);assert.deepEqual(series.ids,[a,b,c]);assert.equal(series.root,root);assert.equal(series.consumedCount,3);assert.equal(room.shared.tasks[c].dueDate,'2027-03-27');assert.equal(room.shared.tasks[c].recurrenceRule.generatedCount,3);assert.equal(Object.hasOwn(room.shared.tasks,root),false);assert.deepEqual(room,before);assert.equal(m.reviewRecurringRootRemovalV1(room,scope.roomId,scope.uid,actor.requestId),false);}
});
test('completion at original quota and reopening never recreate the root or another successor',()=>{
  const room=candidate(false,1);status(room,a,'finish-a',done,time('2027-01-26'));status(room,a,'reopen-a',open,time('2027-01-27'));status(room,a,'finish-again',done,time('2027-01-28'));
  const result=check(room);assert.ok(result);assert.deepEqual(result.ids,[a]);assert.equal(result.consumedCount,1);assert.equal(room.shared.tasks[a].nextRecurringTaskId,'');
});
test('later receipt and child verification rejects missing mandatory generation and corrupted children',()=>{
  const missing=candidate();status(missing,a,'finish-a',done,time('2027-01-26'),'bob',false);assert.equal(check(missing),null);
  for(const change of [r=>r.shared.tasks[b].dueDate='2027-02-28',r=>r.shared.tasks[c].recurrenceRule.generatedCount=2,r=>r.shared.tasks[c].checklist[0].done=true,r=>r.operations.taskLifecycleWrites.bob['finish-a'].digest='b'.repeat(64),r=>r.operations.taskLifecycleWrites.bob.duplicate=r.operations.taskLifecycleWrites.bob['finish-a'],r=>r.operations.taskLifecycleWrites.alice.forged={...r.operations.taskLifecycleWrites.alice['finish-b'],revision:1},r=>r.shared.tasks[root]={id:root},r=>r.personal.bob.note=root,r=>delete r.operations.taskLifecycleTombstones[root],r=>r.operations.taskLifecycleWrites.alice['create-a'].recurrenceDigest='c'.repeat(64)]){const room=later();change(room);assert.equal(check(room),null);}
});
test('receipt binds the exact deletion and persists across later generation',()=>{
  for(const existing of [true,false]){const {room,intent,receipt}=committed(existing),before=structuredClone(room);assert.equal(receipt.rootId,root);assert.equal(receipt.successorId,existing?'':a);assert.equal(receipt.confirmation,intent.confirmation);assert.equal(prepare(room,intent),null);assert.deepEqual(verify(room,intent),receipt);assert.deepEqual(room,before);
    status(room,a,'finish-a',done,time('2027-01-26'),'bob');assert.deepEqual(verify(room,intent),receipt);assert.deepEqual(check(room).ids,[a,b]);assert.equal(m.locateCommittedRecurringRootRemovalV1(room,scope.roomId,root)?.uid,'alice');
  }
});
test('committed locator and replay reject mismatched intent, receipt, room or proof',()=>{
  const {room,intent}=committed();assert.equal(m.locateCommittedRecurringRootRemovalV1(candidate(),scope.roomId,root),null);
  for(const change of [{confirmation:'b'.repeat(64)},{expectedRevision:2},{requestId:'another'},{scope:'all'},{taskKey:a}])assert.equal(verify(room,{...intent,...change}),null);
  assert.equal(m.locateCommittedRecurringRootRemovalV1(room,'room-b',root),null);
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice[actor.requestId],r=>r.operations.taskLifecycleWrites.alice[actor.requestId].successorDate='2027-01-26',r=>r.shared.tasks[a].title='Changed',r=>r.operations.recurringRootRemovalsV1.alice[actor.requestId].ruleDigest='b'.repeat(64)]){const damaged=structuredClone(room);change(damaged);assert.equal(verify(damaged,intent),null);}
});
