import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {canPromoteTodo,planTodoPromotionRecords,planScopedTodoPromotion,todoDataSignature} from '../todo-sync-v136.js';

const source=readFileSync(process.env.BOARD_SOURCE||new URL('../app.js',import.meta.url),'utf8');
function extract(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  if(!match)return '';
  const next=source.slice(match.index+1).search(/\n(?:async )?function \w+\(/);
  return source.slice(match.index,next<0?source.length:match.index+1+next).trimEnd();
}
const code=['boardScopeCurrent','canWriteScopedTodoPromotion','confirmScopedTodoPromotionReceipt','finishScopedTodoPromotionRecovery','persistScopedTodoPromotion','promoteTodo','persistPromotedTaskV559','saveTaskFromForm'].map(extract).join('\n');
const owner={status:'bound',roomId:'room-a',uid:'alice-uid',displayName:'Alice',role:'editor'};
const todo={id:'todo-a',owner:'Alice',text:'Private title',memo:'Private memo',completed:false,completedAt:0,order:10,revision:4,createdAt:100,updatedAt:110};
const intent={todoId:'todo-a',owner:'Alice',baseRevision:4,taskId:'task-new'};
const task={id:'task-new',title:'Approved shared title',description:'Approved shared description',revision:0,createdBy:'Alice',updatedBy:'Alice',createdAt:120,updatedAt:120};
const plain=v=>JSON.parse(JSON.stringify(v));
function fixture({ready=true,role='editor',beforeWriter,afterUpdate,formal=true}={}){
  const accountScope=formal?Object.freeze({...owner,role}):null;
  let scope=accountScope,counter=0,context;
  const state={formalPromotionReady:ready,collectionState:{formalWrites:'ready',tasks:'ready',todos:'ready'},connectionMode:'remote-online',db:{id:'db'},tasks:[],todos:[{...todo}],schedules:[],inFlightOperations:new Map(),todoPromotionContext:{...intent},pendingScheduleTaskLink:''};
  const calls=[],legacy=[],seeds=[],errors=[],closed=[],rendered=[],ids=[],messages=[];
  const form=Object.fromEntries(['taskId','taskStartDateV167','taskStatus','taskRecurrence','taskTitle','taskAssignee','taskPriority','taskCategory','taskDueDate','taskDueTime','taskRequester','taskTags','taskDescription','taskChecklist','taskPinned'].map(id=>[id,{value:'',checked:false}]));
  Object.assign(form.taskTitle,{value:'Shared title'});Object.assign(form.taskAssignee,{value:'Alice'});Object.assign(form.taskStatus,{value:'Open'});Object.assign(form.taskPriority,{value:'\u4e2d'});Object.assign(form.taskCategory,{value:'IT'});
  const retire=()=>{scope=null;};
  context=vm.createContext({window:{WorkBoardOriginStartBridge:{readFormalBase:()=>({record:null,revision:0,date:''})}},accountScope,formalStorage:formal,ROOM_ID:'room-a',state,boardStorage:{readScope:()=>scope},canPromoteTodo,planTodoPromotionRecords,planScopedTodoPromotion,todoDataSignature,
    todoOwner:()=>scope?.displayName||'Alice',getCurrentUser:()=>scope?.displayName||'Alice',normalizeUser:v=>v,operationKey:(kind,id)=>kind+':'+id,
    generateId:()=>{counter++;return 'generated-'+counter;},toast:(message)=>messages.push(message),openTaskDialogWithSeed:seed=>{seeds.push(plain(seed));state.todoPromotionContext=null;},
    executeWrite:async(kind,id,writer)=>{try{if(beforeWriter)await beforeWriter({state,retire});return {ok:true,...await writer()};}catch(e){return {ok:false,error:e.message};}},
    ref:(db,path)=>{assert.equal(db,state.db);return path||'database-root';},update:async(target,patch)=>{calls.push({target,patch:plain(patch)});if(afterUpdate)await afterUpdate({state,retire,target,patch:plain(patch),count:calls.length});},get:()=>{throw Error('cached get is not authoritative');},
    onValue:()=>{legacy.push('root-read');throw Error('unexpected-root-read');},transactionRoom:()=>{legacy.push('legacy-tx');throw Error('unexpected-legacy-tx');},applyTodoSync:()=>rendered.push('manual'),
    $:id=>form[id],readTaskDialogBase:()=>null,normalizeRecurrence:v=>v,getRecurrenceRuleFromForm:()=>({}),taskRecurrenceValidationMessage:()=>'',normalizeTask:v=>v,splitTags:()=>[],parseChecklist:()=>[],isCompletedStatus:()=>false,makeTaskChangeInfo:()=>({}),appendHistory:(list,text)=>[...list,text],summarizeTaskChanges:()=>'',showWriteFailure:r=>errors.push(r.error),journalShowTaskSaveFeedbackV607:()=>{},clearTaskDialogContexts:()=>{state.todoPromotionContext=null;},clearTodoPromotionContext:()=>{state.todoPromotionContext=null;},elements:{taskDialog:{dataset:{formalStartBase:JSON.stringify({date:'',revision:0})},close:()=>closed.push(true)}},
    persistTask:()=>{legacy.push('ordinary');return {ok:false};},persistTaskWithScheduleLink:()=>{legacy.push('linked');return {ok:false};},commitTaskDraft:()=>{legacy.push('edit');return {ok:false};}});
  vm.runInContext(code,context);
  return {state,context,calls,legacy,seeds,errors,closed,rendered,ids,messages,form,retire,idCount:()=>counter,open:()=>context.promoteTodo({...todo}),save:()=>context.persistPromotedTaskV559({...task},state.todoPromotionContext,{startIntent:{date:form.taskStartDateV167.value,revision:0}}),submit:()=>context.saveTaskFromForm()};
}
const receiptPath='boardPrivateV1/room-a/alice-uid/todoPromotions/todo-a/4';
const taskPath='rooms/room-a/tasks/task-new';
const unknown=()=>Object.assign(new Error('connection lost'),{code:'NETWORK_ERROR'});
test('ordinary accepted write sends no confirmation request',async()=>{
  const f=fixture();assert.equal((await f.save()).ok,true);assert.equal(f.calls.length,1);assert.equal(f.calls[0].target,'database-root');
});
test('definitive permission rejection does not probe or retain an ambiguous attempt',async()=>{
  const f=fixture({afterUpdate:()=>{throw Object.assign(Error('Permission denied'),{code:'PERMISSION_DENIED'});}});
  assert.equal((await f.save()).ok,false);assert.equal(f.calls.length,1);assert.equal(f.state.todoPromotionContext.pendingReceipt,undefined);
});
test('lost acknowledgement is confirmed only by an exact receipt-only acknowledged update',async()=>{
  const f=fixture({afterUpdate:({count})=>{if(count===1)throw unknown();}});
  const result=await f.save();assert.equal(result.ok,true);assert.equal(result.recovered,true);assert.equal(f.calls.length,2);
  assert.equal(f.calls[0].target,'database-root');assert.deepEqual(f.calls[1],{target:receiptPath,patch:f.calls[0].patch[receiptPath]});
  assert.deepEqual(plain(result.affectedPaths),Object.keys(f.calls[0].patch));assert.deepEqual(f.rendered,[]);
});
test('unconfirmed original write is never resent; explicit retry confirms the same receipt despite newer snapshots',async()=>{
  const f=fixture({afterUpdate:({count})=>{if(count<=2)throw unknown();}});
  const first=await f.save();assert.equal(first.ok,false);assert.equal(first.error,'promotion-outcome-unknown');
  const expected=f.calls[0].patch[receiptPath];
  f.state.tasks.push({id:'task-new',revision:1});f.state.todos[0].completed=true;f.state.todos[0].revision=5;
  f.form.taskTitle.value='Later unsaved input';await f.submit();
  assert.equal(f.calls.length,3);assert.deepEqual(f.calls[2],{target:receiptPath,patch:expected});assert.equal(f.state.selectedId,'task-new');assert.equal(f.form.taskTitle.value,'Later unsaved input');assert.deepEqual(f.closed,[]);
  await f.submit();assert.equal(f.calls.length,3);assert.deepEqual(f.closed,[]);
});
test('receipt confirmation denial remains unknown, not a successful save or replay',async()=>{
  const f=fixture({afterUpdate:({count})=>{if(count===1)throw unknown();throw Error('permission-denied');}});
  const first=await f.save();assert.equal(first.ok,false);assert.equal(first.error,'promotion-outcome-unknown');
  const second=await f.save();assert.equal(second.ok,false);assert.equal(second.error,'promotion-outcome-unknown');assert.equal(f.calls.length,3);assert.equal(f.calls.filter(c=>c.target==='database-root').length,1);
});
test('retirement during first failure prevents the exceptional confirmation request',async()=>{
  const f=fixture({afterUpdate:({retire})=>{retire();throw unknown();}});const result=await f.save();assert.equal(result.ok,false);assert.equal(f.calls.length,1);
});
test('replaced dialog or retired identity during confirmation cannot acknowledge a stale attempt',async()=>{
  for(const change of [({state})=>{state.todoPromotionContext={...intent,taskId:'other'};},({retire})=>retire()]){
    const f=fixture({afterUpdate:({count,state,retire})=>{if(count===1)throw unknown();change({state,retire});}});
    await f.submit();assert.equal(f.calls.length,2);assert.deepEqual(f.closed,[]);assert.equal(f.state.selectedId,undefined);
  }
});
test('blocked readiness prevents retrying an uncertain attempt',async()=>{
  const f=fixture({afterUpdate:()=>{throw unknown();}});await f.save();assert.equal(f.calls.length,2);
  f.state.formalPromotionReady=false;const result=await f.save();assert.equal(result.ok,false);assert.equal(f.calls.length,2);
});
