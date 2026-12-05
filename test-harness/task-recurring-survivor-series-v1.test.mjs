import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as reviewer from '../security/staged-recurring-task-generation-v1.mjs';
import {buildRecurringMiddleRemovalV1} from '../security/task-recurring-middle-removal-v1.mjs';
import {buildRecurringTaskSuccessorV1} from '../security/task-recurring-successor-v1.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const root='formalTask_'+hash(['alice','create-a']);
const id=date=>'rec-'+root+'-'+date;
const a=id('2027-01-25'),b=id('2027-02-25'),c=id('2027-03-25'),d=id('2027-04-25');
const time=date=>Date.parse(date+'T03:00:00Z');
const open='\u672a\u7740\u624b',done='\u5b8c\u4e86';
const repeat={method:'monthlyDay',rule:{anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:4,endDate:'',selectedDates:[]}};
const actor={roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor',now:time('2027-03-01'),requestId:'delete-b'};
const event=(op,at,text)=>({id:'taskAction_'+hash(['alice',op]),author:'Alice',text,createdAt:at});
function complete(room,taskKey,requestId,now){
  const row=room.shared.tasks[taskKey],base=row.revision,previous=row.status;
  const text='\u72b6\u614b\u3092\u300c'+previous+'\u300d\u304b\u3089\u300c'+done+'\u300d\u3078\u5909\u66f4\u3057\u307e\u3057\u305f\u3002';
  const result=buildRecurringTaskSuccessorV1(row,{uid:'alice',requestId,author:'Alice',now});assert.ok(result);
  const {child}=result;
  Object.assign(row,{status:done,revision:base+1,updatedBy:'Alice',updatedAt:Math.max(row.updatedAt,now),completedAt:now,completedMemo:'',history:[...row.history,event(requestId,now,text)],lastChange:{label:'\u72b6\u614b\u5909\u66f4',summary:previous+' \u2192 '+done,details:['\u72b6\u614b: '+previous+' \u2192 '+done],historyText:text}});
  if(child){row.nextRecurringTaskId=child.id;row.recurrenceRule={...row.recurrenceRule,generatedCount:child.recurrenceRule.generatedCount};room.shared.tasks[child.id]=child;}
  room.operations.taskLifecycleWrites.alice[requestId]={kind:'recurring-status',taskKey,revision:base+1,digest:hash(['task-recurring-status-v1','room-a','alice',taskKey,base,done,'']),authorUid:'alice',committedAt:now,successorId:child?.id??'',successorDate:child?.recurrenceRule.occurrenceDate??''};
}
function fixture(){
  const now=time('2027-01-01'),{selectedDates,...rule}=repeat.rule;
  const row={id:root,revision:1,title:'Inspection',description:'Memo',assignee:'Alice',category:'IT',status:open,priority:'\u4e2d',dueDate:'2027-01-03',dueTime:'09:00',requester:'Bob',pinned:false,recurrence:repeat.method,recurrenceRule:{...rule,seriesId:root,occurrenceDate:'',generatedCount:0},recurringParentId:'',nextRecurringTaskId:'',operationId:root,createdBy:'Alice',updatedBy:'Alice',createdAt:now,updatedAt:now,completedAt:0,completedMemo:'',knowledgeId:'',history:[event('create-a',now,'\u30bf\u30b9\u30af\u3092\u4f5c\u6210\u3057\u307e\u3057\u305f\u3002')]};
  const room={shared:{tasks:{[root]:row}},operations:{taskLifecycleWrites:{alice:{'create-a':{kind:'create-recurring',taskKey:root,revision:1,digest:'a'.repeat(64),authorUid:'alice',committedAt:now,recurrenceDigest:hash(['task-recurring-rule-v1','room-a',root,repeat])}}}}};
  complete(room,root,'first',time('2027-01-10'));complete(room,a,'second',time('2027-01-26'));complete(room,b,'third',time('2027-02-26'));
  assert.deepEqual(reviewer.reviewRecurringTaskSeriesV1(room,b,'room-a')?.ids,[root,a,b,c]);return room;
}
function removed(){
  const room=fixture(),topology={root,mode:'keep-existing',removed:[{id:b,revision:3,parentId:a,nextId:c,occurrenceDate:'2027-02-25',generatedCount:3}],survivorIds:[root,a,c],consumedCount:3,stopAfterId:'',replacement:null,requiresRootProof:false};
  const result=buildRecurringMiddleRemovalV1(room,{root,ids:[root,a,b,c]},topology,actor);assert.ok(result);return result.candidate;
}
const check=(room,selected=c,roomId='room-a',uid='alice',requestId='delete-b')=>reviewer.reviewRecurringTaskSeriesAfterMiddleRemovalV1?.(room,selected,roomId,uid,requestId)??null;
test('composed reviewer returns live chain and original consumed count after reviewed removal',()=>{
  const room=removed(),before=structuredClone(room),result=check(room);assert.deepEqual(result,{root,ids:[root,a,c],repeat,removedId:b,consumedCount:3});assert.deepEqual(room,before);
  assert.equal(reviewer.reviewRecurringTaskSeriesV1(room,c,'room-a'),null);assert.equal(check(room,b),null);
});
test('composed reviewer follows deterministic later generation while keeping removed slot consumed',()=>{
  const room=removed();complete(room,c,'fourth',time('2027-03-26'));assert.deepEqual(check(room,d),{root,ids:[root,a,c,d],repeat,removedId:b,consumedCount:4});
});
test('rejects absent or altered root creation receipt and ordinary edge evidence',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['create-a'],r=>r.operations.taskLifecycleWrites.alice['create-a'].recurrenceDigest='b'.repeat(64),r=>r.operations.taskLifecycleWrites.alice.first.committedAt++,r=>r.operations.taskLifecycleWrites.alice.first.successorDate='2027-01-26',r=>r.operations.taskLifecycleWrites.alice.third.revision=3]){const room=removed();change(room);assert.equal(check(room),null);}
});
test('rejects wrong room or proof locator, duplicate proof ledger, resurrected occurrence and foreign edge',()=>{
  const room=removed();assert.equal(check(room,c,'room-b'),null);assert.equal(check(room,c,'room-a','bob'),null);assert.equal(check(room,c,'room-a','alice','wrong'),null);
  for(const change of [r=>r.operations.recurringMiddleRemovalsV1.alice.extra=r.operations.recurringMiddleRemovalsV1.alice['delete-b'],r=>r.shared.tasks[b]={id:b},r=>r.operations.taskLifecycleWrites.alice.foreign={...r.operations.taskLifecycleWrites.alice.third,taskKey:'other',successorId:c}]){const altered=removed();change(altered);assert.equal(check(altered),null);}
});
