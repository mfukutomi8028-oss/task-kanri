import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildRecurringMiddleRemovalV1,reviewRecurringMiddleRemovalHistoryV1} from '../security/task-recurring-middle-removal-v1.mjs';
const root='formalTask_root',a='rec-formalTask_root-2027-01-25',b='rec-formalTask_root-2027-02-25',c='rec-formalTask_root-2027-03-25',d='rec-formalTask_root-2027-04-25';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const time=date=>Date.parse(date+'T03:00:00Z');
const open='\u672a\u7740\u624b',completed='\u5b8c\u4e86';
const event=(op,at,text='original event')=>({id:'taskAction_'+hash(['alice',op]),author:'Alice',text,createdAt:at});
const rule={anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:4,endDate:'',seriesId:root};
const fields={title:'Inspection',description:'Keep',assignee:'Alice',category:'IT',priority:'\u4e2d',requester:'Bob',dueTime:'09:00',tags:['IT'],checklist:[{id:'check-a',text:'Check',done:true}],pinned:true,knowledgeId:''};
const row=(id,revision,parent,next,date,count,history,createdAt,dueDate)=>({...fields,id,revision,recurringParentId:parent,nextRecurringTaskId:next,recurrence:'monthlyDay',recurrenceRule:{...rule,occurrenceDate:date,generatedCount:count},history,createdAt,createdBy:'Alice',updatedAt:createdAt,operationId:id,status:open,completedAt:0,completedMemo:'',updatedBy:'Alice',dueDate});
const receipt=(taskKey,revision,successorId,successorDate,committedAt)=>({kind:'recurring-status',taskKey,revision,successorId,successorDate,committedAt,authorUid:'alice',digest:'a'.repeat(64)});
const actor={roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor',now:time('2027-02-01'),requestId:'delete-a'};
const topology={root,mode:'keep-existing',removed:[{id:a,revision:4,parentId:root,nextId:b,occurrenceDate:'2027-01-25',generatedCount:2}],survivorIds:[root,b],consumedCount:2,stopAfterId:'',replacement:null,requiresRootProof:false};
function fixture(){
  const first=time('2027-01-10'),second=time('2027-01-26');
  const room={shared:{tasks:{[root]:row(root,2,'',a,'',1,[event('first',first)],time('2027-01-01'),'2027-01-03'),[a]:row(a,3,root,b,'2027-01-25',2,[event('first',first),event('second',second)],first,'2027-01-27'),[b]:row(b,1,a,'','2027-02-25',2,[event('second',second)],second,'2027-02-27')}},operations:{taskLifecycleWrites:{alice:{first:receipt(root,2,a,'2027-01-25',first),second:receipt(a,3,b,'2027-02-25',second)}}}};
  const result=buildRecurringMiddleRemovalV1(room,{root,ids:[root,a,b]},topology,actor);assert.ok(result);return result.candidate;
}
function complete(room,id,op,now,childId='',date='',due=''){
  const row=room.shared.tasks[id],base=row.revision,previous=row.status;
  const text='\u72b6\u614b\u3092\u300c'+previous+'\u300d\u304b\u3089\u300c'+completed+'\u300d\u3078\u5909\u66f4\u3057\u307e\u3057\u305f\u3002';
  Object.assign(row,{status:completed,revision:base+1,updatedBy:'Alice',updatedAt:Math.max(row.updatedAt,now),completedAt:now,completedMemo:'',history:[...row.history,event(op,now,text)],lastChange:{label:'\u72b6\u614b\u5909\u66f4',summary:previous+' \u2192 '+completed,details:['\u72b6\u614b: '+previous+' \u2192 '+completed],historyText:text}});
  room.operations.taskLifecycleWrites.alice[op]={...receipt(id,base+1,childId,date,now),digest:hash(['task-recurring-status-v1','room-a','alice',id,base,completed,''])};
  if(childId){
    row.nextRecurringTaskId=childId;row.recurrenceRule={...row.recurrenceRule,generatedCount:row.recurrenceRule.generatedCount+1};
    room.shared.tasks[childId]={...fields,id:childId,revision:1,recurringParentId:id,nextRecurringTaskId:'',recurrence:'monthlyDay',recurrenceRule:{...rule,occurrenceDate:date,generatedCount:row.recurrenceRule.generatedCount},history:[event(op,now,'\u5b9a\u671f\u30bf\u30b9\u30af\u3068\u3057\u3066\u4f5c\u6210\u3055\u308c\u307e\u3057\u305f\uff08\u7e70\u308a\u8fd4\u3057\u4e88\u5b9a\u65e5\uff1a'+date+'\uff09\u3002')],createdAt:now,createdBy:'Alice',updatedAt:now,operationId:childId,status:open,completedAt:0,completedMemo:'',updatedBy:'Alice',dueDate:due,pinned:false,checklist:[{id:'taskChecklist_'+hash([childId,0]),text:'Check',done:false}]};
  }
}
const check=room=>reviewRecurringMiddleRemovalHistoryV1(room,'room-a','alice','delete-a');
const extended=()=>{const room=fixture();complete(room,b,'third',time('2027-02-26'),c,'2027-03-25','2027-03-27');return room;};
test('historical proof accepts a deterministic new successor after middle removal',()=>{
  const room=extended(),before=structuredClone(room);assert.equal(check(room),true);assert.deepEqual(room,before);assert.equal(room.shared.tasks[c].recurrenceRule.generatedCount,3);assert.equal(Object.hasOwn(room.shared.tasks,a),false);
});
test('two later generations exhaust original quota without refunding deleted occurrence',()=>{
  const room=extended();complete(room,c,'fourth',time('2027-03-26'),d,'2027-04-25','2027-04-27');complete(room,d,'last',time('2027-04-26'));assert.equal(check(room),true);assert.equal(room.shared.tasks[d].recurrenceRule.generatedCount,4);
});
test('rejects missing mandatory successor, wrong date or forged inherited values',()=>{
  const missing=fixture();complete(missing,b,'third',time('2027-02-26'));assert.equal(check(missing),false);
  for(const change of [r=>r.shared.tasks[c].dueDate='2027-03-28',r=>r.shared.tasks[c].title='Changed',r=>r.shared.tasks[c].checklist[0].done=true,r=>r.shared.tasks[c].recurrenceRule.generatedCount=2,r=>r.shared.tasks[c].recurringParentId=root,r=>r.operations.taskLifecycleWrites.alice.third.successorDate='2027-03-26',r=>r.shared.tasks[b].recurrenceRule.generatedCount=2]){const room=extended();change(room);assert.equal(check(room),false);}
});
test('rejects extra successor after quota, revived tombstones and cross-series edges',()=>{
  const room=extended();complete(room,c,'fourth',time('2027-03-26'),d,'2027-04-25','2027-04-27');complete(room,d,'fifth',time('2027-04-26'),'rec-formalTask_root-2027-05-25','2027-05-25','2027-05-27');assert.equal(check(room),false);
  for(const change of [r=>r.operations.taskLifecycleTombstones[c]=2,r=>r.shared.tasks[a]={id:a},r=>r.shared.tasks.other={id:'other',nextRecurringTaskId:c},r=>r.operations.taskLifecycleWrites.alice.duplicate=r.operations.taskLifecycleWrites.alice.third]){const candidate=extended();change(candidate);assert.equal(check(candidate),false);}
});
