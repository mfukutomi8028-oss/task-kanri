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
const code=['boardScopeCurrent','canWriteScopedTodoPromotion','persistScopedTodoPromotion','promoteTodo','persistPromotedTaskV559','saveTaskFromForm'].map(extract).join('\n');
const owner={status:'bound',roomId:'room-a',uid:'alice-uid',displayName:'Alice',role:'editor'};
const todo={id:'todo-a',owner:'Alice',text:'Private title',memo:'Private memo',completed:false,completedAt:0,order:10,revision:4,createdAt:100,updatedAt:110};
const intent={todoId:'todo-a',owner:'Alice',baseRevision:4,taskId:'task-new'};
const task={id:'task-new',title:'Approved shared title',description:'Approved shared description',revision:0,createdBy:'Alice',updatedBy:'Alice',createdAt:120,updatedAt:120};
const plain=v=>JSON.parse(JSON.stringify(v));
function fixture({ready=true,role='editor',beforeWriter,afterUpdate,formal=true}={}){
  const accountScope=formal?Object.freeze({...owner,role}):null;
  let scope=accountScope,counter=0,context;
  const state={formalPromotionReady:ready,collectionState:{formalWrites:'ready',tasks:'ready',todos:'ready'},connectionMode:'remote-online',db:{id:'db'},tasks:[],todos:[{...todo}],schedules:[],inFlightOperations:new Map(),todoPromotionContext:{...intent},pendingScheduleTaskLink:''};
  const calls=[],legacy=[],seeds=[],errors=[],closed=[],rendered=[],ids=[];
  const form=Object.fromEntries(['taskId','taskStartDateV167','taskStatus','taskRecurrence','taskTitle','taskAssignee','taskPriority','taskCategory','taskDueDate','taskDueTime','taskRequester','taskTags','taskDescription','taskChecklist','taskPinned'].map(id=>[id,{value:'',checked:false}]));
  Object.assign(form.taskTitle,{value:'Shared title'});Object.assign(form.taskAssignee,{value:'Alice'});Object.assign(form.taskStatus,{value:'Open'});Object.assign(form.taskPriority,{value:'\u4e2d'});Object.assign(form.taskCategory,{value:'IT'});
  const retire=()=>{scope=null;};
  context=vm.createContext({window:{WorkBoardOriginStartBridge:{readFormalBase:()=>({record:null,revision:0,date:''})}},accountScope,formalStorage:formal,ROOM_ID:'room-a',state,boardStorage:{readScope:()=>scope},canPromoteTodo,planTodoPromotionRecords,planScopedTodoPromotion,todoDataSignature,
    todoOwner:()=>scope?.displayName||'Alice',getCurrentUser:()=>scope?.displayName||'Alice',normalizeUser:v=>v,operationKey:(kind,id)=>kind+':'+id,
    generateId:()=>{counter++;return 'generated-'+counter;},toast:()=>{},openTaskDialogWithSeed:seed=>{seeds.push(plain(seed));state.todoPromotionContext=null;},
    executeWrite:async(kind,id,writer)=>{try{if(beforeWriter)await beforeWriter({state,retire});return {ok:true,...await writer()};}catch(e){return {ok:false,error:e.message};}},
    ref:db=>{assert.equal(db,state.db);return 'database-root';},update:async(target,patch)=>{calls.push({target,patch:plain(patch)});if(afterUpdate)await afterUpdate({state,retire});},
    onValue:()=>{legacy.push('root-read');throw Error('unexpected-root-read');},transactionRoom:()=>{legacy.push('legacy-tx');throw Error('unexpected-legacy-tx');},applyTodoSync:()=>rendered.push('manual'),
    $:id=>form[id],readTaskDialogBase:()=>null,normalizeRecurrence:v=>v,getRecurrenceRuleFromForm:()=>({}),taskRecurrenceValidationMessage:()=>'',normalizeTask:v=>v,splitTags:()=>[],parseChecklist:()=>[],isCompletedStatus:()=>false,makeTaskChangeInfo:()=>({}),appendHistory:(list,text)=>[...list,text],summarizeTaskChanges:()=>'',showWriteFailure:r=>errors.push(r.error),journalShowTaskSaveFeedbackV607:()=>{},clearTaskDialogContexts:()=>{state.todoPromotionContext=null;},clearTodoPromotionContext:()=>{state.todoPromotionContext=null;},elements:{taskDialog:{dataset:{formalStartBase:JSON.stringify({date:'',revision:0})},close:()=>closed.push(true)}},
    persistTask:()=>{legacy.push('ordinary');return {ok:false};},persistTaskWithScheduleLink:()=>{legacy.push('linked');return {ok:false};},commitTaskDraft:()=>{legacy.push('edit');return {ok:false};}});
  vm.runInContext(code,context);
  return {state,context,calls,legacy,seeds,errors,closed,rendered,ids,form,retire,idCount:()=>counter,open:()=>context.promoteTodo({...todo}),save:()=>context.persistPromotedTaskV559({...task},state.todoPromotionContext,{startIntent:{date:form.taskStartDateV167.value,revision:0}}),submit:()=>context.saveTaskFromForm()};
}
test('formal promotion prepares one stable new task ID using existing dialog',()=>{
  const f=fixture();const result=f.open();assert.equal(result.ok,true);assert.deepEqual(f.seeds,[{title:'Private title',description:'Private memo'}]);assert.equal(f.state.todoPromotionContext.taskId,'generated-1');assert.equal(f.idCount(),1);
});
test('formal promotion uses a single root-relative atomic update, without a root read or manual commit',async()=>{
  const f=fixture();const result=await f.save();assert.equal(result.ok,true);assert.equal(f.calls.length,1);assert.equal(f.calls[0].target,'database-root');assert.deepEqual(Object.keys(f.calls[0].patch),['rooms/room-a/tasks/task-new','boardPrivateV1/room-a/alice-uid/todos/todo-a','boardPrivateV1/room-a/alice-uid/todoPromotions/todo-a/4']);assert.deepEqual(result.affectedPaths,Object.keys(f.calls[0].patch));assert.deepEqual(f.legacy,[]);assert.deepEqual(f.rendered,[]);assert.equal(f.state.todos[0].completed,false);
});
test('unproven promotion capability, viewer or retired scope cannot open or save',async()=>{
  for(const f of [fixture({ready:false}),fixture({role:'viewer'}),fixture()]){if(f.state.formalPromotionReady&&f.context.accountScope?.role==='editor')f.retire();assert.equal(f.open().ok,false);assert.equal((await f.save()).ok,false);assert.equal(f.calls.length,0);assert.equal(f.seeds.length,0);}
});
test('queued promotion refuses a changed source, occupied task ID, or replaced dialog',async()=>{
  for(const beforeWriter of [({state})=>{state.todos[0].revision++;},({state})=>{state.tasks.push({id:'task-new'});},({state})=>{state.todoPromotionContext={...intent};}]){const f=fixture({beforeWriter});const result=await f.save();assert.equal(result.ok,false);assert.equal(result.error,'revision-or-relation-mismatch');assert.deepEqual(f.calls,[]);assert.deepEqual(f.legacy,[]);}
});
test('denied remote update and retirement after acceptance never apply a synthetic acknowledgement',async()=>{
  for(const afterUpdate of [()=>{throw Error('permission-denied');},({retire})=>retire()]){const f=fixture({afterUpdate});const result=await f.save();assert.equal(result.ok,false);assert.equal(f.calls.length,1);assert.deepEqual(f.rendered,[]);assert.deepEqual(f.legacy,[]);}
});
test('failed dialog retries reuse the same task ID and preserve entered form data',async()=>{
  const f=fixture();f.context.persistPromotedTaskV559=async task=>{f.ids.push(task.id);return {ok:false,error:'permission-denied'};};await f.submit();await f.submit();assert.deepEqual(f.ids,['task-new','task-new']);assert.equal(f.idCount(),0);assert.equal(f.form.taskTitle.value,'Shared title');assert.equal(f.state.todoPromotionContext.taskId,'task-new');assert.deepEqual(f.closed,[]);
});
test('late successful acknowledgement cannot close a replacement dialog or retired scope',async()=>{
  for(const change of [f=>{f.state.todoPromotionContext={...intent,taskId:'other-task'};},f=>f.retire()]){const f=fixture();f.context.persistPromotedTaskV559=async()=>{change(f);return {ok:true};};await f.submit();assert.deepEqual(f.closed,[]);assert.equal(f.state.selectedId,undefined);}
});
