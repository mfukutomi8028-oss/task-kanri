import test from 'node:test';
import assert from 'node:assert/strict';
import * as wire from '../security/personal-reminder-wire-v1.mjs';
const {projectPersonalReminderRowV1:project,validPersonalReminderBoardV1:valid,personalReminderTargetV1:target,canSetPersonalReminderForTaskV1:canSet}=wire;
const scope={uid:'alice',roomId:'room'},raw={at:1800000000000,note:'check',updatedAt:1799999990000};
const row={id:'task',...raw};
const board=(reminders=[],ids=['task'])=>({tasks:[{id:'task'},{id:'done'}],reminders,personalReminderTaskIds:ids});
test('legacy read stays unchanged when candidate writes are disabled',()=>{
  assert.deepEqual(project(raw,'task',scope,false),{id:'task',at:raw.at,note:'check'});
  assert.equal(valid({tasks:[{id:'task'}],reminders:[{id:'task',at:raw.at,note:'check'}]}),true);
  assert.equal(valid({tasks:[{id:'task'}],reminders:[row]}),false);
});
test('editable projection binds the own baseline and distinguishes a missing legacy timestamp',()=>{
  assert.deepEqual(project({...raw,ownerUid:'alice',roomId:'room'},'task',scope,true),row);
  assert.deepEqual(project({at:raw.at,note:'check'},'task',scope,true),{id:'task',at:raw.at,note:'check',updatedAt:null});
  assert.equal(project({...raw,ownerUid:'bob'},'task',scope,true),null);
  assert.equal(project({...raw,roomId:'other'},'task',scope,true),null);
});
test('unreviewed stored fields stay visible but cannot be silently replaced',()=>{
  const readonly=project({...raw,extra:'keep'},'task',scope,true);
  assert.deepEqual(readonly,{id:'task',at:raw.at,note:'check'});
  assert.equal(target(board([readonly]),'task',false),null);
  assert.equal(target(board([readonly]),'task',true),null);
});
test('capability validation rejects duplicate or invented task IDs and invalid timestamps',()=>{
  assert.equal(valid(board([row])),true);
  assert.equal(valid(board([row],['task','task'])),false);
  assert.equal(valid(board([row],['missing'])),false);
  assert.equal(valid(board([{...row,updatedAt:-1}])),false);
  assert.equal(valid(board([row,row])),false);
  assert.equal(valid(board([row],false)),false);
});
test('only eligible shared tasks can receive reminders, existing own reminders can be cleared after task deletion',()=>{
  assert.deepEqual(target(board(),'task',false),{expected:null});
  assert.equal(target(board(),'done',false),null);
  assert.equal(target(board(),'task',true),null);
  assert.deepEqual(target(board([row],[]),'task',true),{expected:raw});
  assert.deepEqual(target(board([{...row,id:'orphan'}],[]),'orphan',true),{expected:raw});
  assert.equal(target(board([row],[]),'task',false),null);
  assert.equal(target({tasks:[{id:'task'}],reminders:[]},'task',false),null);
});
test('shared task eligibility uses the same completion and identity checks on both server paths',()=>{
  assert.equal(canSet({id:'task',status:'\u5bfe\u5fdc\u4e2d'},'task'),true);
  for(const item of [null,{id:'wrong',status:'open'},{status:''},{status:'\u5b8c\u4e86'},{status:' \u5b8c \u4e86 '}])assert.equal(canSet(item,'task'),false);
});
