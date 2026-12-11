import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const m=await import('../security/staged-recurring-task-generation-v1.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND')return {};throw error;});
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const now=Date.parse('2026-12-05T12:00:00Z'),uid='alice',roomId='room-a',requestId='finish-a',root='formalTask_'+hash([uid,'create-a']);
const config={method:'monthlyDay',rule:{anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:2,endDate:'',selectedDates:[]}};
const rule={...config.rule,seriesId:root,occurrenceDate:'',generatedCount:0};delete rule.selectedDates;
const historyId=(u,op)=>'taskAction_'+hash([u,op]);
const row={id:root,title:'Inspection',description:'Memo',assignee:'Alice',category:'IT',priority:'中',requester:'Bob',dueDate:'2027-01-03',dueTime:'09:00',pinned:true,status:'未着手',recurrence:config.method,recurrenceRule:rule,recurringParentId:'',nextRecurringTaskId:'',revision:1,createdBy:'Alice',createdAt:now-1000,updatedAt:now-1000,updatedBy:'Alice',completedAt:0,completedMemo:'',tags:['IT'],checklist:[{id:'check-a',text:'Check',done:true}],comments:[{text:'Private old comment'}],knowledgeId:'knowledge-a',history:[{id:historyId(uid,'create-a'),author:'Alice',text:'タスクを作成しました。',createdAt:now-1000}]};
const receipt={kind:'create-recurring',taskKey:root,revision:1,digest:'a'.repeat(64),authorUid:uid,committedAt:row.createdAt,recurrenceDigest:hash(['task-recurring-rule-v1',roomId,root,config])};
const fixture=()=>({shared:{tasks:{[root]:structuredClone(row)},taskStarts:{other:{date:'2027-02-01'}}},operations:{taskLifecycleWrites:{[uid]:{'create-a':receipt}}}});
const actor={uid,roomId,requestId,author:'Alice',now};
const intent={kind:'recurring-status',requestId,taskKey:root,expectedRevision:1,status:'完了',completedMemo:'Done'};
const after=(base,status='完了',op=requestId,at=now)=>({...base,status,revision:base.revision+1,updatedAt:at,updatedBy:'Alice',completedAt:status==='完了'?at:0,completedMemo:status==='完了'?'Done':'',history:[...base.history,{id:historyId(uid,op),author:'Alice',text:'Status',createdAt:at}]});
const prepare=(r,key=root,actorOverride=actor,status='完了')=>m.prepareRecurringTaskGenerationV1(r,key,after(r.shared.tasks[key],status,actorOverride.requestId,actorOverride.now),actorOverride);
function save(r,p,a=actor){const next=structuredClone(r);next.shared.tasks[p.parent.id]=p.parent;if(p.child)next.shared.tasks[p.child.id]=p.child;next.operations.taskLifecycleWrites[a.uid][a.requestId]={kind:'recurring-status',taskKey:p.parent.id,revision:p.parent.revision,digest:'b'.repeat(64),authorUid:a.uid,committedAt:a.now,successorId:p.child?.id??'',successorDate:p.child?.recurrenceRule.occurrenceDate??''};return next;}
test('only reviewed room-bound root creation and explicit status commands are eligible',()=>{
  assert.equal(m.validRecurringTaskStatusIntentV1(intent),true);
  for(const bad of [{...intent,uid},{...intent,kind:'status'},{...intent,expectedRevision:-1},{...intent,status:'未着手'},{...intent,completedMemo:'x'.repeat(2001)}])assert.equal(m.validRecurringTaskStatusIntentV1(bad),false);
  assert.deepEqual(m.reviewRecurringTaskSeriesV1(fixture(),root,roomId).ids,[root]);
  assert.equal(m.reviewRecurringTaskSeriesV1(fixture(),root,'other-room'),null);
  const ordinary=fixture();ordinary.operations.taskLifecycleWrites[uid]['create-a']={...receipt,kind:'create'};
  assert.equal(m.reviewRecurringTaskSeriesV1(ordinary,root,roomId),null);
});
test('completion generates one deterministic future child, resets activity, preserves due offset and leaves source untouched',()=>{
  const source=fixture(),before=structuredClone(source),p=prepare(source);
  assert.ok(p);assert.equal(p.parent.status,'完了');assert.equal(p.parent.nextRecurringTaskId,'rec-'+root+'-2027-01-25');assert.equal(p.parent.recurrenceRule.generatedCount,1);
  assert.equal(p.child.id,'rec-'+root+'-2027-01-25');assert.equal(p.child.recurringParentId,root);assert.equal(p.child.recurrenceRule.occurrenceDate,'2027-01-25');assert.equal(p.child.dueDate,'2027-01-27');assert.equal(p.child.dueTime,'09:00');assert.equal(p.child.status,'未着手');assert.equal(p.child.revision,1);assert.equal(p.child.pinned,false);assert.equal(p.child.completedAt,0);assert.equal(p.child.completedMemo,'');assert.equal(Object.hasOwn(p.child,'comments'),false);assert.equal(p.child.knowledgeId,'');assert.deepEqual(p.child.tags,['IT']);assert.equal(p.child.checklist[0].text,'Check');assert.equal(p.child.checklist[0].done,false);assert.notEqual(p.child.checklist[0].id,'check-a');assert.equal(p.child.history.length,1);assert.deepEqual(p.parent.comments,row.comments);assert.deepEqual(source,before);
  assert.deepEqual(m.reviewRecurringTaskSeriesV1(save(source,p),root,roomId).ids,[root,p.child.id]);
});
test('reopen and recomplete parent retain committed successor and never create another',()=>{
  const source=fixture(),p=prepare(source),saved=save(source,p),reopen=prepare(saved,root,{...actor,requestId:'reopen-a'},'未着手');
  assert.equal(reopen.child,null);const open=save(saved,reopen,{...actor,requestId:'reopen-a'}),again=prepare(open,root,{...actor,requestId:'finish-again',now:now+86400000});
  assert.equal(again.child,null);assert.equal(again.parent.nextRecurringTaskId,p.child.id);assert.equal(again.parent.recurrenceRule.generatedCount,1);
});
test('count quota is consumed only by generated children, and completing exhausted tail creates none',()=>{
  const source=fixture(),first=prepare(source),r1=save(source,first),a2={...actor,requestId:'finish-b',now:Date.parse('2027-01-26T12:00:00Z')},second=prepare(r1,first.child.id,a2);
  assert.equal(second.child.recurrenceRule.occurrenceDate,'2027-02-25');assert.equal(second.child.recurrenceRule.generatedCount,2);
  const r2=save(r1,second,a2),a3={...actor,requestId:'finish-c',now:Date.parse('2027-02-26T12:00:00Z')},last=prepare(r2,second.child.id,a3);
  assert.equal(last.child,null);assert.equal(last.parent.status,'完了');assert.equal(last.parent.recurrenceRule.generatedCount,2);
});
test('broken, foreign, cyclic or unproven links and tombstone collisions fail closed',()=>{
  const source=fixture(),p=prepare(source),saved=save(source,p);
  for(const change of [r=>delete r.shared.tasks[p.child.id],r=>r.shared.tasks[p.child.id].recurringParentId='foreign',r=>r.shared.tasks[p.child.id].nextRecurringTaskId=root,r=>r.shared.tasks.extra={recurringParentId:root},r=>delete r.operations.taskLifecycleWrites[uid][requestId],r=>r.shared.tasks[p.child.id].recurrenceRule.generatedCount=0]){const damaged=structuredClone(saved);change(damaged);assert.equal(m.reviewRecurringTaskSeriesV1(damaged,root,roomId),null);}
  const tomb=fixture();tomb.operations.taskLifecycleTombstones={[p.child.id]:2};assert.equal(prepare(tomb),null);
  const conflict=fixture();conflict.shared.tasks[p.child.id]={title:'Occupied'};assert.equal(prepare(conflict),null);
});
test('future reservation is inferred from generated occurrence only, respecting explicit override including empty',()=>{
  const p=prepare(fixture());assert.equal(m.inferRecurringTaskStartV1(p.child),'2027-01-25');assert.equal(m.inferRecurringTaskStartV1(row),'');
  assert.deepEqual(m.appendRecurringTaskStartsV1([{id:p.child.id,date:''}],[row,p.child]),[{id:p.child.id,date:''}]);
  assert.deepEqual(m.appendRecurringTaskStartsV1([{id:'other',date:'2027-02-01'}],[row,p.child]),[{id:'other',date:'2027-02-01'},{id:p.child.id,date:'2027-01-25'}]);
});
