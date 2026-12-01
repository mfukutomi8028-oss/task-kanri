import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDailyReport,prepareBusinessDraftFromMessage} from '../workspace-messaging-report.js';
import {decodeInlineBody,inlineBodyPreview} from '../workspace-messaging-inline-refs.js';
const roomId='roomA',personId='p_'+'a'.repeat(32),dayISO='2026-11-26';
const ts=s=>Date.parse(s);const user='Staff A';
const tasks=[{id:'t1',title:'PC setup',assignee:user,completed:true,completedAt:ts('2026-11-25T15:00:00Z')},{id:'t2',title:'Old',assignee:user,completed:true,completedAt:ts('2026-11-25T14:59:59Z')},{id:'t3',title:'Unknown',assignee:user,completed:true,updatedAt:ts('2026-11-26T02:00:00Z')},{id:'t4',title:'Active',assignee:user,completed:false,status:'進行中'},{id:'t5',title:'Other staff',assignee:'Staff B',completed:true,completedAt:ts('2026-11-26T03:00:00Z')},{id:'t6',title:'Tomorrow',assignee:user,completed:true,completedAt:ts('2026-11-26T15:00:00Z')}];
const schedules=[{id:'s1',title:'Install PC',assignee:user,startAt:'2026-11-26T00:00:00Z',endAt:'2026-11-26T01:00:00Z'},{id:'s2',title:'Spans midnight',assignee:user,startAt:'2026-11-25T14:30:00Z',endAt:'2026-11-25T15:30:00Z'},{id:'s3',title:'Other staff',assignee:'Staff B',startAt:'2026-11-26T00:00:00Z',endAt:'2026-11-26T01:00:00Z'},{id:'s4',title:'Previous day',assignee:user,startAt:'2026-11-25T13:00:00Z',endAt:'2026-11-25T15:00:00Z'}];
const args={dayISO,personId,roomId,tasks,schedules,resolvePerson:id=>id===personId?user:null};
test('report uses actual completion timestamps and Tokyo day boundaries',()=>{
  const r=buildDailyReport(args);assert.deepEqual(r.completedTasks.map(t=>t.id),['t1']);assert.deepEqual(r.unknownCompletion.map(t=>t.id),['t3']);assert.deepEqual(r.inProgress.map(t=>t.id),['t4']);
  assert.equal(r.body.includes('Old'),false);assert.equal(r.body.includes('Other staff'),false);assert.equal(r.body.includes('Tomorrow'),false);
});
test('schedule overlap is listed as planned, not treated as an actual completion',()=>{
  const r=buildDailyReport(args);assert.deepEqual(r.plannedSchedules.map(s=>s.id),['s2','s1']);
  assert.ok(r.body.includes('予定'));assert.equal(r.body.includes('Previous day'),false);
  assert.deepEqual(r.refs.map(r=>r.recordId),['t1','s2','s1','t4']);
});
test('unknown identity and impossible date do not generate someone else\'s report',()=>{
  assert.throws(()=>buildDailyReport({...args,personId:'p_'+'b'.repeat(32)}),TypeError);
  assert.throws(()=>buildDailyReport({...args,dayISO:'2026-02-30'}),TypeError);
});
test('selected items and supplementary text produce an editable draft without writing',()=>{
  const r=buildDailyReport({...args,selectedRefs:[{roomId,type:'task',recordId:'t1'},{roomId,type:'schedule',recordId:'s1'}],supplement:'Follow-up tomorrow'});
  assert.deepEqual(r.refs.map(r=>r.recordId),['t1','s1']);assert.ok(r.body.includes('Follow-up tomorrow'));assert.equal(r.body.includes('Active'),false);
});
test('message-to-business draft is read-only and retains the original conversation reference',()=>{
  const message={id:'msg_'+personId+'_q_'+'c'.repeat(32),senderId:personId,createdAt:2000,revision:1,body:'PC check\nFollow-up'};
  const context={roomId,conversationId:'self_'+personId,personId,joinedAt:1000};
  const draft=prepareBusinessDraftFromMessage(message,{kind:'task',context,canRead:true});
  assert.equal(draft.title,'PC check');assert.equal(draft.description,'PC check\nFollow-up');assert.deepEqual(draft.source,{roomId,conversationId:context.conversationId,messageId:message.id});
  assert.equal(prepareBusinessDraftFromMessage({...message,deletedAt:3000},{kind:'task',context,canRead:true}),null);
  assert.equal(prepareBusinessDraftFromMessage(message,{kind:'schedule',context,canRead:false}),null);
});


test('generated report preserves headings and free text without storing record titles',()=>{
  const r=buildDailyReport({...args,selectedRefs:[{roomId,type:'task',recordId:'t1'},{roomId,type:'schedule',recordId:'s1'}],supplement:'電話での問い合わせ対応'});
  assert.equal(r.withinMessageLimits,true);
  assert.deepEqual(decodeInlineBody(r.body,r.refs),[
    {type:'text',text:'日次業務報告 2026-11-26\n\n完了タスク\n・'},
    {type:'reference',index:0},
    {type:'text',text:'\n\n本日の予定（実施未確認）\n・'},
    {type:'reference',index:1},
    {type:'text',text:'\n\n進行中\nなし\n\n補足\n電話での問い合わせ対応'}
  ]);
  assert.ok(!r.body.includes('PC setup'));
  assert.ok(!r.body.includes('Install PC'));
});

test('selecting a task does not select a schedule with the same record id',()=>{
  const sameIdSchedule={...schedules[0],id:'t1'};
  const r=buildDailyReport({...args,schedules:[sameIdSchedule],selectedRefs:[{roomId,type:'task',recordId:'t1'}]});
  assert.deepEqual(r.refs,[{roomId,type:'task',recordId:'t1'}]);
  assert.deepEqual(r.plannedSchedules,[]);
  assert.throws(()=>buildDailyReport({...args,selectedRefs:[{roomId:'foreign',type:'task',recordId:'t1'}]}),TypeError);
});

test('over-limit reports retain the full candidate list and reject rather than truncate',()=>{
  const many=Array.from({length:21},(_,i)=>({id:'active'+i,title:'Task '+i,assignee:user,completed:false,status:'進行中'}));
  const r=buildDailyReport({...args,tasks:many,schedules:[]});
  assert.equal(r.inProgress.length,21);
  assert.equal(r.withinMessageLimits,false);
  assert.equal(buildDailyReport({...args,tasks:[],schedules:[],supplement:'x'.repeat(6000)}).withinMessageLimits,false);
});

test('creating a business draft from an inline message does not copy storage markers or record ids',()=>{
  const message={id:'msg_'+personId+'_q_'+'c'.repeat(32),senderId:personId,createdAt:2000,revision:1,
    body:'［業務リンク形式:1］\n確認：［業務リンク:task:t1］\n電話対応',refs:[{roomId,type:'task',recordId:'t1'}]};
  const context={roomId,conversationId:'self_'+personId,personId,joinedAt:1000};
  const draft=prepareBusinessDraftFromMessage(message,{kind:'task',context,canRead:true});
  assert.equal(draft.title,'確認：［業務リンク］');
  assert.equal(draft.description,'確認：［業務リンク］\n電話対応');
});
