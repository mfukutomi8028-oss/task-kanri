import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as m from '../security/task-recurring-middle-history-v1.mjs';
import * as receipts from '../security/task-recurring-middle-receipt-v1.mjs';
import {survivorProof} from '../security/task-recurring-survivor-history-v1.mjs';
import {buildRecurringTaskSuccessorV1} from '../security/task-recurring-successor-v1.mjs';
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const rawHash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const root='formalTask_'+hash(['alice','create-a']),[a,b,c,d,e,f]=Array.from({length:6},(_,i)=>'rec-'+root+'-2027-0'+(i+1)+'-25');
const roomId='room-a',ledger='recurringMiddleRemovalsV1',kind='recurring-middle-delete',open='\u672a\u7740\u624b',done='\u5b8c\u4e86';
const time=v=>Date.parse(v+'T03:00:00Z');
const actor=(requestId,uid='alice')=>({roomId,uid,requestId,role:'editor',displayName:uid==='alice'?'Alice':'Bob',now:time('2027-05-29')});
const history=(uid,op,at,author,text)=>({id:'taskAction_'+hash([uid,op]),author,text,createdAt:at});
const audit='Recurring occurrence removed; existing successor retained.';
function generatedRoom(){
  const created=time('2027-01-01'),rule={anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:8,endDate:'',selectedDates:[]},repeat={method:'monthlyDay',rule},recurrenceRule={...rule,seriesId:root,occurrenceDate:'',generatedCount:0};delete recurrenceRule.selectedDates;
  const row={id:root,operationId:root,revision:1,title:'Inspection',description:'Memo',assignee:'Alice',category:'IT',status:open,priority:'\u4e2d',dueDate:'2027-01-03',dueTime:'09:00',requester:'Bob',tags:['IT'],checklist:[{id:'check-a',text:'Check',done:true}],pinned:true,knowledgeId:'',recurrence:repeat.method,recurrenceRule,recurringParentId:'',nextRecurringTaskId:'',createdAt:created,createdBy:'Alice',updatedAt:created,updatedBy:'Alice',completedAt:0,completedMemo:'',history:[history('alice','create-a',created,'Alice','\u30bf\u30b9\u30af\u3092\u4f5c\u6210\u3057\u307e\u3057\u305f\u3002')]};
  const room={shared:{tasks:{[root]:row,other:{id:'other',title:'Keep'}},schedules:{keep:{title:'Keep'}}},personal:{bob:{note:'Keep'}},operations:{taskLifecycleWrites:{alice:{'create-a':{kind:'create-recurring',taskKey:root,revision:1,digest:'a'.repeat(64),authorUid:'alice',committedAt:created,recurrenceDigest:rawHash(['task-recurring-rule-v1',roomId,root,repeat])}}}}};
  for(const [i,id] of [root,a,b,c,d].entries())status(room,id,'gen-'+i,done,time(i?'2027-0'+i+'-26':'2027-01-10'));
  return room;
}
function status(room,id,op,next,now){
  const rows=room.shared.tasks,before=rows[id],rev=before.revision,previous=before.status,uid='alice',author='Alice';
  const text='\u72b6\u614b\u3092\u300c'+previous+'\u300d\u304b\u3089\u300c'+next+'\u300d\u3078\u5909\u66f4\u3057\u307e\u3057\u305f\u3002';
  let child=null;if(next===done&&!before.nextRecurringTaskId){const built=buildRecurringTaskSuccessorV1(before,{uid,requestId:op,author,now});assert.ok(built);child=built.child;}
  rows[id]={...before,status:next,revision:rev+1,updatedAt:Math.max(before.updatedAt,now),updatedBy:author,completedAt:next===done?now:0,completedMemo:'',history:[...before.history,history(uid,op,now,author,text)],lastChange:{label:'\u72b6\u614b\u5909\u66f4',summary:previous+' \u2192 '+next,details:['\u72b6\u614b: '+previous+' \u2192 '+next],historyText:text},...(child?{nextRecurringTaskId:child.id,recurrenceRule:{...before.recurrenceRule,generatedCount:child.recurrenceRule.generatedCount}}:{})};
  if(child)rows[child.id]=child;
  room.operations.taskLifecycleWrites.alice[op]={kind:'recurring-status',taskKey:id,revision:rev+1,digest:hash(['task-recurring-status-v1',roomId,uid,id,rev,next,'']),authorUid:uid,committedAt:now,successorId:child?.id??'',successorDate:child?.recurrenceRule.occurrenceDate??''};
}
function intent(p,confirmation='a'.repeat(64)){return {kind,taskKey:p.removed.id,expectedRevision:p.removed.revision-1,requestId:p.requestId,scope:'one',confirmation};}
function first(){
  const room=generatedRoom(),rows=room.shared.tasks,now=time('2027-05-27'),old=rows[a],removed={id:a,revision:old.revision+1,parentId:root,nextId:b,occurrenceDate:'2027-01-25',generatedCount:2};
  const edges=[[root,a,'gen-0'],[a,b,'gen-1']].map(([from,to,op])=>({from,to,uid:'alice',op,receiptDigest:hash(room.operations.taskLifecycleWrites.alice[op])}));
  for(const [id,field,value] of [[root,'nextRecurringTaskId',b],[b,'recurringParentId',root]]){const row=rows[id];rows[id]={...row,[field]:value,revision:row.revision+1,updatedAt:now,updatedBy:'Alice',history:[...row.history,history('alice','first',now,'Alice',audit)]};}
  delete rows[a];const body={version:1,roomId,uid:'alice',requestId:'first',committedAt:now,root,removed,consumedCount:5,edges,survivors:[root,b,c,d,e].map(id=>survivorProof(rows[id]))},proof={...body,proofDigest:hash(['recurring-middle-removal-v1',body])};
  room.operations[ledger]={alice:{first:proof}};room.operations.taskLifecycleTombstones={[a]:removed.revision};const cmd=intent(proof),receipt=receipts.prepareRecurringMiddleDeletionReceiptV1(room,cmd,{roomId,uid:'alice'});assert.ok(receipt);room.operations.taskLifecycleWrites.alice.first=receipt;
  return {room,proof,cmd,receipt};
}
const check=(room,pending=null)=>m.reviewRecurringMiddleHistoryStateV1?.(room,root,roomId,pending)??null;
const build=(room,selected,who=actor('second','bob'))=>m.buildRecurringMiddleHistoryRemovalV1?.(room,selected,who)??null;
function commit(candidate,proof){const cmd=intent(proof),scope={roomId,uid:proof.uid},receipt=receipts.prepareRecurringMiddleHistoryDeletionReceiptV1?.(candidate,cmd,scope);assert.ok(receipt);candidate.operations.taskLifecycleWrites[scope.uid]??={};candidate.operations.taskLifecycleWrites[scope.uid][cmd.requestId]=receipt;return {cmd,scope,receipt};}
test('second deletion rewires adjacent historical gaps and preserves original generation edges',()=>{
  const {room,proof}=first(),before=structuredClone(room),result=build(room,b);assert.ok(result);assert.deepEqual(room,before);
  const {candidate,proof:p}=result;assert.equal(p.previousProofDigest,proof.proofDigest);assert.equal(p.removed.parentId,root);assert.equal(p.removed.nextId,c);assert.deepEqual(p.edges.map(x=>[x.from,x.to]),[[a,b],[b,c]]);assert.equal(p.consumedCount,5);assert.equal(candidate.shared.tasks[root].nextRecurringTaskId,c);assert.equal(candidate.shared.tasks[c].recurringParentId,root);assert.equal(candidate.shared.tasks[c].recurrenceRule.generatedCount,4);assert.equal(candidate.operations.taskLifecycleTombstones[b],4);assert.deepEqual(candidate.operations[ledger].alice.first,proof);assert.deepEqual(candidate.operations.taskLifecycleWrites,before.operations.taskLifecycleWrites);assert.deepEqual(candidate.shared.tasks.other,before.shared.tasks.other);assert.equal(check(candidate),null);assert.deepEqual(check(candidate,{uid:p.uid,requestId:p.requestId})?.ids,[root,c,d,e]);
});
test('committed second and third removals keep exact receipts for every earlier operation',()=>{
  const {room,cmd,receipt}=first(),second=build(room,b);assert.ok(second);const saved=commit(second.candidate,second.proof);assert.deepEqual(check(second.candidate)?.ids,[root,c,d,e]);
  const third=build(second.candidate,d,actor('third'));assert.ok(third);const saved3=commit(third.candidate,third.proof);assert.deepEqual(check(third.candidate)?.ids,[root,c,e]);assert.equal(check(third.candidate)?.consumedCount,5);
  for(const x of [{cmd,scope:{roomId,uid:'alice'},receipt},saved,saved3])assert.deepEqual(receipts.verifyRecurringMiddleHistoryDeletionReceiptV1?.(third.candidate,x.cmd,x.scope),x.receipt);
  assert.equal(receipts.verifyRecurringMiddleHistoryDeletionReceiptV1?.(third.candidate,{...saved.cmd,confirmation:'b'.repeat(64)},saved.scope),null);
  assert.equal(receipts.verifyRecurringMiddleDeletionReceiptV1(third.candidate,cmd,{roomId,uid:'alice'}),null);
  const fourth=build(third.candidate,c,actor('fourth','bob'));assert.ok(fourth);commit(fourth.candidate,fourth.proof);assert.deepEqual(check(fourth.candidate)?.ids,[root,e]);assert.equal(check(fourth.candidate)?.consumedCount,5);
});
test('later status generation before and after the second removal retains the original consumed count',()=>{
  const {room}=first();status(room,e,'gen-5',done,time('2027-05-28'));assert.ok(room.shared.tasks[f]);const result=build(room,b);assert.ok(result);commit(result.candidate,result.proof);assert.equal(check(result.candidate)?.consumedCount,6);
  status(result.candidate,c,'reopen-c',open,time('2027-05-30'));assert.deepEqual(check(result.candidate)?.ids,[root,c,d,e,f]);
  status(result.candidate,f,'gen-6',done,time('2027-06-26'));const g='rec-'+root+'-2027-07-25';assert.deepEqual(check(result.candidate)?.ids,[root,c,d,e,f,g]);assert.equal(check(result.candidate)?.consumedCount,7);
});
test('generation and archived status receipt corruption cannot silently authorize another deletion',()=>{
  for(const change of [r=>delete r.operations.taskLifecycleWrites.alice['gen-1'],r=>r.operations.taskLifecycleWrites.alice['gen-3'].successorDate='2027-04-26',r=>r.operations.taskLifecycleWrites.alice['gen-0'].digest='c'.repeat(64),r=>r.shared.tasks[b].history[0].text='changed',r=>r.shared.tasks[c].title='changed']){const {room}=first();change(room);assert.equal(build(room,b),null);}
  const {room}=first();status(room,c,'reopen-before',open,time('2027-05-28'));const result=build(room,b);assert.ok(result);commit(result.candidate,result.proof);
  const changed=structuredClone(result.candidate);changed.operations.taskLifecycleWrites.alice['gen-3'].digest='c'.repeat(64);assert.equal(check(changed),null);
  result.candidate.operations.taskLifecycleWrites.alice['reopen-before'].digest='c'.repeat(64);assert.equal(check(result.candidate),null);
});
test('dependent rows, stale revisions, duplicate requests and unapproved role candidates are rejected',()=>{
  for(const change of [r=>r.shared.taskStarts={[b]:{date:''}},r=>r.personal.bob.note=b,r=>r.shared.schedules.keep.relatedTaskId=b,r=>r.shared.tasks[b].knowledgeId='knowledge',r=>r.shared.tasks[b].revision++,r=>r.shared.tasks[a]={id:a}]){const {room}=first();change(room);const before=structuredClone(room);assert.equal(build(room,b),null);assert.deepEqual(room,before);}
  const {room}=first();assert.equal(build(room,b,{...actor('second','bob'),role:'viewer'}),null);assert.equal(build(room,b,actor('first')),null);assert.equal(build(room,e),null);assert.equal(build(room,root),null);
});
