import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as m from '../security/task-recurring-stopped-suffix-v1.mjs';

const root='formalTask_example',a='rec-formalTask_example-2027-01-25',b='rec-formalTask_example-2027-02-25',c='rec-formalTask_example-2027-03-25';
const series={root,ids:[root,a,b,c]};
const actor={uid:'alice',roomId:'room-a',requestId:'stop-a',role:'editor',displayName:'Alice',now:500};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const event=(op,at)=>({id:'taskAction_'+hash(['alice',op]),author:'Alice',text:'Private note',createdAt:at});
const row=(id,revision,parent,next,date,count,createdAt,history)=>({id,revision,recurringParentId:parent,nextRecurringTaskId:next,recurrence:'monthlyDay',recurrenceRule:{seriesId:root,occurrenceDate:date,generatedCount:count,endMode:'unlimited'},history,createdAt,createdBy:'Alice',updatedAt:createdAt,operationId:id,title:'Private title',status:'open',knowledgeId:''});
const receipt=(taskKey,revision,successorId,successorDate,committedAt)=>({kind:'recurring-status',taskKey,revision,successorId,successorDate,committedAt,authorUid:'alice',digest:'a'.repeat(64)});
function fixture(){
  return {shared:{tasks:{[root]:row(root,2,'',a,'',1,10,[event('first',100)]),[a]:row(a,2,root,b,'2027-01-25',2,100,[event('first',100),event('second',200)]),[b]:row(b,2,a,c,'2027-02-25',3,200,[event('second',200),event('third',300)]),[c]:row(c,1,b,'','2027-03-25',3,300,[event('third',300)]),other:{id:'other',title:'Keep'}},schedules:{keep:{title:'Keep'}}},personal:{bob:{note:'Keep'}},operations:{taskLifecycleWrites:{alice:{first:receipt(root,2,a,'2027-01-25',100),second:receipt(a,2,b,'2027-02-25',200),third:receipt(b,2,c,'2027-03-25',300)}}}};
}
const build=(room=fixture(),selected=b,who=actor)=>m.buildRecurringStoppedSuffixV1(room,series,selected,who);
const review=room=>m.reviewRecurringStoppedSuffixV1(room,actor.roomId,actor.uid,actor.requestId);

const check=room=>typeof m.reviewRecurringStoppedSuffixHistoryV1==='function'&&m.reviewRecurringStoppedSuffixHistoryV1(room,actor.roomId,actor.uid,actor.requestId);
const completed='\u5b8c\u4e86',reopened='\u672a\u7740\u624b';
function status(room,id,op,next,now,uid='alice',memo=''){
  const row=room.shared.tasks[id],previous=row.status,rev=row.revision,author=uid==='alice'?'Alice':'Bob';
  const text='\u72b6\u614b\u3092\u300c'+previous+'\u300d\u304b\u3089\u300c'+next+'\u300d\u3078\u5909\u66f4\u3057\u307e\u3057\u305f\u3002'+(memo?' \u5b8c\u4e86\u30e1\u30e2\uff1a'+memo:'');
  Object.assign(row,{status:next,revision:rev+1,updatedBy:author,updatedAt:Math.max(row.updatedAt,now),completedAt:next===completed?now:0,completedMemo:memo,history:[...row.history,{id:'taskAction_'+hash([uid,op]),author,text,createdAt:now}],lastChange:{label:'\u72b6\u614b\u5909\u66f4',summary:previous+' \u2192 '+next,details:['\u72b6\u614b: '+previous+' \u2192 '+next],historyText:text}});
  const writes=room.operations.taskLifecycleWrites;writes[uid]??={};writes[uid][op]={...receipt(id,rev+1,'','',now),authorUid:uid,digest:hash(['task-recurring-status-v1','room-a',uid,id,rev,next,memo])};
}
function stopped(){const result=build();assert.ok(result);return result.candidate;}
function changed(){const room=stopped();status(room,a,'complete-tail',completed,600,'bob','Done');status(room,a,'reopen-tail',reopened,700);status(room,root,'complete-root',completed,800);return room;}
test('stopped tail may complete and reopen with no new successor, and earlier survivors may change status',()=>{
  const room=changed(),before=structuredClone(room);assert.equal(check(room),true);assert.deepEqual(room,before);
  assert.equal(review(room),false);assert.equal(room.shared.tasks[a].nextRecurringTaskId,'');assert.equal(room.shared.tasks[a].recurrenceRule.generatedCount,2);
  assert.equal(room.operations.recurringStoppedSuffixV1.alice['stop-a'].consumedCount,3);
  assert.equal(Object.hasOwn(room.shared.tasks,b),false);assert.equal(Object.hasOwn(room.shared.tasks,c),false);
});
test('stopped history also accepts the immediate candidate',()=>assert.equal(check(stopped()),true));
test('rejects a later receipt claiming any successor, even a different date and id',()=>{
  const room=changed();room.operations.taskLifecycleWrites.bob['complete-tail'].successorId='rec-formalTask_example-2027-04-25';room.operations.taskLifecycleWrites.bob['complete-tail'].successorDate='2027-04-25';assert.equal(check(room),false);
});
test('rejects missing, duplicate or modified receipt or status audit',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.bob['complete-tail'],r=>r.operations.taskLifecycleWrites.bob.duplicate=r.operations.taskLifecycleWrites.bob['complete-tail'],r=>r.operations.taskLifecycleWrites.alice['reopen-tail'].digest='b'.repeat(64),r=>r.operations.taskLifecycleWrites.alice['reopen-tail'].committedAt=499,r=>r.shared.tasks[a].history[2].text='Changed stop audit',r=>r.shared.tasks[a].history.at(-1).text='Changed',r=>r.shared.tasks[a].completedMemo='Changed']){const room=changed();change(room);assert.equal(check(room),false);}
});
test('rejects unrelated row edits, altered counters, revived rows or dependencies',()=>{
  for(const change of [r=>r.shared.tasks[a].title='Changed',r=>r.shared.tasks[a].recurrenceRule.generatedCount=1,r=>r.shared.tasks[a].nextRecurringTaskId=b,r=>delete r.operations.taskLifecycleTombstones[b],r=>r.shared.tasks[b]={id:b},r=>r.personal.bob.inbox={note:{taskId:c}}]){const room=changed();change(room);assert.equal(check(room),false);}
});
