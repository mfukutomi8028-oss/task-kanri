import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
import {planStagedTaskLifecycle} from '../security/staged-task-lifecycle.mjs';
const origin='http://127.0.0.1:12345',base='roomsV2/room-a',now=1796263200000;
const request={method:'POST',pathname:'/formal/board',origin,originHeader:origin,authorizationHeader:'Bearer synthetic'};
const task=(id,patch={})=>({id,title:'Task '+id,description:'Keep body',revision:1,recurrence:'none',status:'対応中',...patch});
async function read(tasks,role='editor',afterRead=role){
 const uid=role==='viewer'?'bob':'alice',paths=[],checks=[];
 const inspect=async token=>{checks.push(token);const current=checks.length===1?role:afterRead;return current?{status:'bound',session:{uid,roomId:'room-a',displayName:'Synthetic',role:current,canWriteShared:current!=='viewer'}}:{status:'forbidden'};};
 const permitted=new Set(['shared/tasks','shared/schedules','shared/knowledge','shared/businessMemos','shared/taskStarts',...['todos','stickyNotes','inbox','reminders'].map(k=>'personal/'+uid+'/'+k)].map(p=>base+'/'+p));
 const readCollection=async path=>{assert.ok(permitted.has(path),'Unexpected read '+path);paths.push(path);return path===base+'/shared/tasks'?structuredClone(tasks):null;};
 const response=await dispatchFormalPreviewRequest(request,{inspect,readCollection});
 assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);
 assert.equal(checks.length,2);assert.deepEqual(paths.sort(),[...permitted].sort());
 return {code:response.code,body:JSON.parse(response.body)};
}
const projected=(id,extra={})=>({id,title:'Task '+id,description:'Keep body',revision:1,...extra});
test('reviewed standalone status is projected to both viewer and editor without disclosing history, memo or ownership',async()=>{
 const statuses=['未着手','対応中','確認待ち','保留','完了'];
 const tasks=Object.fromEntries(statuses.map((status,i)=>['t'+i,task('t'+i,{status,completedMemo:'Not projected',history:[{text:'History'}],comments:[{text:'Comment'}],createdBy:'Internal author',extension:{secret:'Not projected'}})]));
 for(const role of ['editor','viewer']){const result=await read(tasks,role);assert.equal(result.code,200);assert.deepEqual(result.body.board.tasks,statuses.map((lifecycleStatus,i)=>projected('t'+i,{lifecycleStatus})));assert.equal(result.body.board.canWriteShared,role==='editor');}
});
test('reviewed ordinary custom source is projected separately from unsupported legacy and recurrence',async()=>{
 const patches=[{recurrence:'monthly'},{recurrence:undefined},{status:'custom'},{status:undefined},{recurrenceRule:{seriesId:'other'}},{recurrenceRule:{occurrenceDate:'2026-12-03'}},{recurringParentId:'parent'},{nextRecurringTaskId:'next'},{history:{old:'Legacy'}},{comments:{old:'Legacy'}}];
 const tasks=Object.fromEntries(patches.map((patch,i)=>{const id='t'+i;const item=task(id,patch);for(const k of Object.keys(item))if(item[k]===undefined)delete item[k];return [id,item];}));
 const result=await read(tasks);assert.equal(result.code,200);assert.deepEqual(result.body.board.tasks,patches.map((_,i)=>projected('t'+i,i===2?{customLifecycleStatus:'custom'}:{})));
});
test('actual planner-created task and subsequent completion/reopening retain status across reads',async()=>{
 const trusted={uid:'alice',roomId:'room-a',now},room={access:{members:{alice:'editor'}},internal:{identities:{alice:{approved:true,displayName:'Alice'}}},shared:{tasks:{}}};
 const made=planStagedTaskLifecycle(room,{kind:'create',requestId:'createA',title:'New',description:'Body'},trusted);assert.equal(made.action,'commit');
 const complete=planStagedTaskLifecycle(made.room,{kind:'status',requestId:'finishA',taskKey:made.taskKey,expectedRevision:1,status:'完了',completedMemo:'Done'},trusted);assert.equal(complete.action,'commit');
 const reopened=planStagedTaskLifecycle(complete.room,{kind:'status',requestId:'reopenA',taskKey:made.taskKey,expectedRevision:2,status:'対応中',completedMemo:''},trusted);assert.equal(reopened.action,'commit');
 for(const [state,lifecycleStatus,revision] of [[made.room,'未着手',1],[complete.room,'完了',2],[reopened.room,'対応中',3]]){const result=await read(state.shared.tasks);assert.equal(result.code,200);assert.deepEqual(result.body.board.tasks,[{id:made.taskKey,title:'New',description:'Body',revision,lifecycleStatus}]);}
});
test('scope loss or role change discards status projection with all board content',async()=>{
 for(const role of [null,'viewer']){const result=await read({t1:task('t1')},'editor',role);assert.deepEqual(result,{code:403,body:{status:'forbidden'}});}
});

test('custom labels are returned as exact read-only text without adding configuration reads or write authority',async()=>{
 const labels=['\u696d\u8005\u78ba\u8a8d\u4e2d','<b>pending</b>','\u5b8c \u4e86','x'.repeat(20),'x'.repeat(21),' a','A\u202eB','\uff23ustom'];
 const tasks=Object.fromEntries(labels.map((status,i)=>['t'+i,task('t'+i,{status,completedMemo:'Private memo',history:[{text:'Private history'}]})]));
 for(const role of ['editor','viewer']){
  const r=await read(tasks,role);assert.equal(r.code,200);
  assert.deepEqual(r.body.board.tasks,labels.map((label,i)=>projected('t'+i,i<4?{readOnlyStatus:label}:{})));
 }
 for(const role of [null,'viewer'])assert.deepEqual(await read(tasks,'editor',role),{code:403,body:{status:'forbidden'}});
});

test('custom transition projection uses the same recurrence and completion metadata fence as the planner',async()=>{
 const status='Waiting A',patches=[{}, {completedAt:1},{completedMemo:'Old memo'},{recurrence:'monthly'},{history:{old:'Legacy'}},{recurringParentId:'parent'}];
 const tasks=Object.fromEntries(patches.map((patch,i)=>['c'+i,task('c'+i,{status,...patch})]));
 tasks.incoming=task('incoming',{status:'Waiting B'});
 tasks.reverse=task('reverse',{recurringParentId:'incoming'});
 for(const role of ['editor','viewer']){
  const result=await read(tasks,role);assert.equal(result.code,200);
  for(let i=0;i<patches.length;i++)assert.deepEqual(result.body.board.tasks.find(row=>row.id==='c'+i),projected('c'+i,i===0?{customLifecycleStatus:status}:{readOnlyStatus:status}));
  assert.deepEqual(result.body.board.tasks.find(row=>row.id==='incoming'),projected('incoming',{readOnlyStatus:'Waiting B'}));
 }
});
