import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as m from '../security/task-recurring-middle-removal-v1.mjs';
const root='formalTask_root',a='rec-formalTask_root-2027-01-25',b='rec-formalTask_root-2027-02-25';
const series={root,ids:[root,a,b]};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const event=(op,at,text='original event')=>({id:'taskAction_'+hash(['alice',op]),author:'Alice',text,createdAt:at});
const row=(id,revision,parent,next,date,count,history,createdAt)=>({id,revision,recurringParentId:parent,nextRecurringTaskId:next,recurrenceRule:{seriesId:root,occurrenceDate:date,generatedCount:count},history,createdAt,updatedAt:createdAt,operationId:id,title:'Keep',status:'\u672a\u7740\u624b',completedAt:0,completedMemo:'',updatedBy:'Alice'});
const receipt=(taskKey,revision,successorId,successorDate,committedAt)=>({kind:'recurring-status',taskKey,revision,successorId,successorDate,committedAt,authorUid:'alice',digest:'a'.repeat(64)});
const actor={roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor',now:300,requestId:'delete-a'};
const topology={root,mode:'keep-existing',removed:[{id:a,revision:4,parentId:root,nextId:b,occurrenceDate:'2027-01-25',generatedCount:2}],survivorIds:[root,b],consumedCount:2,stopAfterId:'',replacement:null,requiresRootProof:false};
function fixture(){
  const room={shared:{tasks:{[root]:row(root,2,'',a,'',1,[event('first',100)],10),[a]:row(a,3,root,b,'2027-01-25',2,[event('first',100),event('second',200)],100),[b]:row(b,1,a,'','2027-02-25',2,[event('second',200)],200)}},operations:{taskLifecycleWrites:{alice:{first:receipt(root,2,a,'2027-01-25',100),second:receipt(a,3,b,'2027-02-25',200)}}}};
  const result=m.buildRecurringMiddleRemovalV1(room,series,topology,actor);assert.ok(result);return result.candidate;
}
function status(room,id,op,next,now,memo=''){
  const row=room.shared.tasks[id],previous=row.status,base=row.revision;
  const text='\u72b6\u614b\u3092\u300c'+previous+'\u300d\u304b\u3089\u300c'+next+'\u300d\u3078\u5909\u66f4\u3057\u307e\u3057\u305f\u3002'+(memo?' \u5b8c\u4e86\u30e1\u30e2\uff1a'+memo:'');
  Object.assign(row,{status:next,revision:base+1,updatedBy:'Alice',updatedAt:Math.max(row.updatedAt,now),completedAt:next==='\u5b8c\u4e86'?now:0,completedMemo:memo,history:[...row.history,event(op,now,text)],lastChange:{label:'\u72b6\u614b\u5909\u66f4',summary:previous+' \u2192 '+next,details:['\u72b6\u614b: '+previous+' \u2192 '+next],historyText:text}});
  room.operations.taskLifecycleWrites.alice[op]={...receipt(id,base+1,'','',now),digest:hash(['task-recurring-status-v1','room-a','alice',id,base,next,memo])};
}
const check=room=>typeof m.reviewRecurringMiddleRemovalHistoryV1==='function'&&m.reviewRecurringMiddleRemovalHistoryV1(room,'room-a','alice','delete-a');
function advanced(){const room=fixture();status(room,root,'status-a','\u5b8c\u4e86',400,'\u78ba\u8a8d\u6e08');status(room,root,'status-b','\u5bfe\u5fdc\u4e2d',500);return room;}
test('historical proof accepts a contiguous sequence of receipt-backed status-only updates',()=>{
  const room=advanced(),before=structuredClone(room);assert.equal(check(room),true);assert.deepEqual(room,before);assert.equal(m.reviewRecurringMiddleRemovalV1(room,'room-a','alice','delete-a'),false);
});
test('same history remains valid before any subsequent edit',()=>assert.equal(check(fixture()),true));
test('rejects missing, duplicate, forged or generation-bearing later receipts',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['status-a'],r=>r.operations.taskLifecycleWrites.alice['status-a'].digest='b'.repeat(64),r=>r.operations.taskLifecycleWrites.alice['status-a'].revision++,r=>r.operations.taskLifecycleWrites.alice.duplicate=r.operations.taskLifecycleWrites.alice['status-a'],r=>r.operations.taskLifecycleWrites.alice['status-a'].successorId=b,r=>r.operations.taskLifecycleWrites.alice['status-b'].committedAt=299]){const room=advanced();change(room);assert.equal(check(room),false);}
});
test('rejects rewritten history, changed unrelated fields or forged latest status fields',()=>{
  for(const change of [r=>r.shared.tasks[root].history[0].text='changed',r=>r.shared.tasks[root].history.at(-1).text='changed',r=>r.shared.tasks[root].title='Changed',r=>r.shared.tasks[root].revision++,r=>r.shared.tasks[root].completedMemo='Changed',r=>r.shared.tasks[root].lastChange.summary='Changed',r=>r.shared.tasks[root].recurrenceRule.generatedCount++,r=>r.shared.tasks[root].updatedAt++]){const room=advanced();change(room);assert.equal(check(room),false);}
});
test('rejects resurrection, changed old edge receipt and new disconnected successor',()=>{
  for(const change of [r=>r.shared.tasks[a]={id:a},r=>delete r.operations.taskLifecycleTombstones[a],r=>r.operations.taskLifecycleWrites.alice.first.digest='b'.repeat(64),r=>r.shared.tasks.other={id:'other',recurrenceRule:{seriesId:root}}]){const room=advanced();change(room);assert.equal(check(room),false);}
});
