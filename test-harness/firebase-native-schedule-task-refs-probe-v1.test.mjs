// Verify the adopted candidate Rules and actual writers in the isolated demo.
// All positive writer calls use the real SDK update without a test adapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {planInitialScheduleTaskRefs} from '../security/native-login-schedule-task-refs-v1.mjs';
import {planLegacyScheduleSeries} from '../security/native-login-legacy-schedule-series-v1.mjs';
import {planFormalScheduleBatch,commitFormalScheduleBatch} from '../board-schedule-batch-v1.mjs';
import {commitFormalScheduleDelete} from '../board-schedule-delete-v1.mjs';
import {commitFormalScheduleSeriesDelete} from '../board-schedule-series-delete-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const window={};runInNewContext(readFileSync(new URL('../workspace-start-date-v548.js',import.meta.url),'utf8'),{window});
const createFromSchedule=window.WorkBoardStartDatePersistenceV548.commitFormalTaskStart;

const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const roomPath='rooms/room-a/',sp=id=>roomPath+'schedules/'+id,tp=id=>roomPath+'tasks/'+id,ep=(task,id)=>roomPath+'taskRefsV1/'+task+'/schedules/'+id;
const task={id:'task-a',title:'Synthetic task',description:'',assignee:'Alice',status:'Open',priority:'\u4e2d',category:'IT',requester:'',dueDate:'',dueTime:'',recurrence:'none',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},pinned:false,createdBy:'Alice',updatedBy:'Alice',revision:1,createdAt:200,updatedAt:200,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''};
const row=(id,date,series='',link='task-a',revision=2)=>({id,title:'Meeting',startAt:date+'T01:00:00.000Z',endAt:date+'T02:00:00.000Z',assignee:'Alice',category:'IT',location:'Office',memo:'Keep',relatedTaskId:link,recurrenceSeriesId:series,recurrenceDate:series?date:'',createdBy:'Alice',updatedBy:'Alice',createdAt:30,updatedAt:30,revision});
const source=row('source','2026-12-13'),from={...row('from','2026-12-20','','',4),assignee:'Bob',createdBy:'Bob',updatedBy:'Bob',lastChange:{label:'Edit',summary:'Previous edit',details:['original detail']}};
const member=(role,approved=true)=>({displayName:'Alice',role,approved});
function fixture(){
 const room={meta:{users:['Alice']},tasks:{'task-a':task,'task-b':{...task,id:'task-b'}},schedules:{source,from,a:row('a','2026-12-14','copy-old'),b:row('b','2026-12-15','copy-old')}};
 const refs=planInitialScheduleTaskRefs(room),legacy=planLegacyScheduleSeries(room);assert.equal(refs.status,'CLEAR');assert.equal(legacy.status,'CLEAR');room.taskRefsV1=refs.taskRefsV1;room.scheduleLegacySeriesV1=legacy.manifests;
 return {boardAccessV1:{'room-a':{alice:member('editor'),viewer:member('viewer'),revoked:member('editor',false)},'room-b':{other:member('editor')}},rooms:{'room-a':room,'room-b':{tasks:{foreign:{id:'foreign'}},schedules:{source:row('source','2026-12-13','','foreign')}}},boardPrivateV1:{'room-a':{other:{marker:'synthetic private'}}}};
}
function applyPatch(root,patch){
 const next=structuredClone(root);for(const [path,value] of Object.entries(patch)){
  const keys=path.split('/'),parents=[next];let at=next;
  for(const k of keys.slice(0,-1)){at[k]??={};at=at[k];parents.push(at);}
  if(value!==null){at[keys.at(-1)]=structuredClone(value);continue;}
  delete at[keys.at(-1)];for(let i=parents.length-1;i>0&&!Object.keys(parents[i]).length;i--)delete parents[i-1][keys[i-1]];
 }return next;
}
function assertIndex(room){
 const expected={};for(const [id,item] of Object.entries(room.schedules??{}))if(item.relatedTaskId){assert.ok(room.tasks[item.relatedTaskId]);(expected[item.relatedTaskId]??={schedules:{}}).schedules[id]=true;}
 assert.deepEqual(room.taskRefsV1??{},expected);
}
function selection(room,id){const series=room.schedules[id].recurrenceSeriesId,rows=Object.values(room.schedules).filter(r=>r.recurrenceSeriesId===series).sort((a,b)=>a.recurrenceDate.localeCompare(b.recurrenceDate));return {kind:'schedule',collection:'schedules',selectedId:id,memberIds:rows.map(r=>r.id),fingerprints:Object.fromEntries(rows.map(r=>[r.id,{revision:r.revision}]))};}

test('adopted schedule schema: actual atomic reverse-reference writers',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice'),reset=()=>admin(db=>set(ref(db),fixture()));
  const snapshot=async()=>{let value;await admin(async db=>{value=(await get(ref(db))).val();});assert.ok(value?.rooms?.['room-a']);return value;};
  const write=(db,patch)=>update(ref(db),patch);
  const deny=async(db,patch)=>{const before=await snapshot();await assertFails(write(db,patch));assert.deepEqual(await snapshot(),before);};
  const allow=async(patch,save=()=>write(alice,patch))=>{const before=await snapshot();await assertSucceeds(save());const after=await snapshot();assert.deepEqual(after,applyPatch(before,patch));assertIndex(after.rooms['room-a']);return after.rooms['room-a'];};
  const modules={ref,update};
  await t.test('linked single creation requires backlink while ordinary edits do not write the index',async()=>{
   await reset();const linked=row('new','2026-12-16','','task-a',1),unlinked=row('ordinary','2026-12-17','','',1);
   await deny(alice,{[sp('new')]:linked});await deny(alice,{[ep('task-a','new')]:true});await deny(alice,{[sp('new')]:linked,[ep('task-b','new')]:true});
   await allow({[sp('new')]:linked,[ep('task-a','new')]:true});await allow({[sp('ordinary')]:unlinked});
   await allow({[sp('new')]:{...linked,title:'Edited',revision:2,updatedAt:31}});
   await deny(alice,{[ep('task-a','new')]:null});await deny(alice,{[roomPath+'taskRefsV1/task-a']:null});await deny(alice,{[ep('task-b','new')]:true});await deny(alice,{[ep('task-a','new')]:false});
  });
  for(const isDraft of [true,false])await t.test((isDraft?'linked draft batch':'linked existing copy')+' maintains every edge and receipt',async()=>{
   await reset();const draft=isDraft?{...source,id:'draft',revision:0}:source,series='native-batch-v1-new';
   const items=[row('n1','2026-12-16',series,'task-a',0),row('n2','2026-12-17',series,'task-a',0)],intent={scope,source:draft,sourceIsDraft:isDraft,items};
   const plan=planFormalScheduleBatch(intent);assert.equal(plan.ok,true);
   const missing={...plan.patch};delete missing[ep('task-a','n1')];delete missing[ep('task-a','n2')];
   const expected={...missing,[ep('task-a','n1')]:true,[ep('task-a','n2')]:true};assert.deepEqual(plan.patch,expected);
   await deny(alice,missing);await deny(alice,{...missing,[ep('task-a','n1')]:true});
   const after=await allow(expected,()=>commitFormalScheduleBatch({...intent,roomId:scope.roomId,db:alice,available:()=>true,firebaseModules:modules}));assert.equal(after.scheduleBatchV1[series].secondId,'n2');
   if(!isDraft){
    const receipt=after.scheduleBatchV1[series],selected=selection(after,'n1'),now=40,revisions=Object.fromEntries(Array.from({length:200},(_,i)=>['s'+i,i<2?1:0]));
    const deletion={[sp('n1')]:null,[sp('n2')]:null,[ep('task-a','n1')]:null,[ep('task-a','n2')]:null,[roomPath+'scheduleDeletionV1/n1']:{scheduleRevision:1,deletedBy:'Alice',deletedAt:now,seriesDeleteId:'n1'},[roomPath+'scheduleDeletionV1/n2']:{scheduleRevision:1,deletedBy:'Alice',deletedAt:now,seriesDeleteId:'n1'},[roomPath+'scheduleSeriesDeleteV1/n1']:{seriesId:series,actorUid:'alice',mode:'all',deletedAt:now,revisions}};
    const incomplete={...deletion};delete incomplete[ep('task-a','n2')];await deny(alice,incomplete);
    await allow(deletion,()=>commitFormalScheduleSeriesDelete({scope,roomId:scope.roomId,selection:selected,deleteScope:'all',currentSchedules:after.schedules,receipt,now,db:alice,available:()=>true,firebaseModules:modules}));
   }
  });
  await t.test('task created from schedule requires the same atomic backlink and start date',async()=>{
   await reset();const nextTask={...task,id:'task-new',title:'Prepare',dueDate:'2026-12-20'},linked={...from,relatedTaskId:'task-new',updatedBy:'Alice',updatedAt:200,revision:5},start={date:'2026-12-16',revision:1,updatedBy:'Alice',updatedAt:200};
   const patch={[tp('task-new')]:nextTask,[sp('from')]:linked,[roomPath+'taskStarts/task-new']:start};await deny(alice,patch);
   await allow({...patch,[ep('task-new','from')]:true},()=>createFromSchedule({scope,roomId:scope.roomId,currentTask:null,currentStart:null,nextTask,create:true,date:start.date,expectedStartRevision:0,now:200,db:alice,available:()=>true,firebaseModules:modules,scheduleLink:{currentSchedule:from,expectedRevision:4}}));
  });
  await t.test('single and migrated series deletion remove exactly the existing edges',async()=>{
   await reset();let before=(await snapshot()).rooms['room-a'];const now=40,fence={scheduleRevision:2,deletedBy:'Alice',deletedAt:now};
   await deny(alice,{[sp('source')]:null,[roomPath+'scheduleDeletionV1/source']:fence});
   before=await allow({[sp('source')]:null,[roomPath+'scheduleDeletionV1/source']:fence,[ep('task-a','source')]:null},()=>commitFormalScheduleDelete({scope,roomId:scope.roomId,id:'source',expectedRevision:2,currentSchedule:source,now,db:alice,available:()=>true,firebaseModules:modules}));
   const receipt=before.scheduleLegacySeriesV1['copy-old'],selected=selection(before,'a'),revisions=Object.fromEntries(Array.from({length:200},(_,i)=>['s'+i,i<2?2:0]));
   const patch={[sp('a')]:null,[sp('b')]:null,[ep('task-a','a')]:null,[ep('task-a','b')]:null,[roomPath+'scheduleDeletionV1/a']:{...fence,seriesDeleteId:'a'},[roomPath+'scheduleDeletionV1/b']:{...fence,seriesDeleteId:'a'},[roomPath+'scheduleSeriesDeleteV1/a']:{seriesId:'copy-old',actorUid:'alice',mode:'all',deletedAt:now,revisions}};
   const incomplete={...patch};delete incomplete[ep('task-a','b')];await deny(alice,incomplete);
   await allow(patch,()=>commitFormalScheduleSeriesDelete({scope,roomId:scope.roomId,selection:selected,deleteScope:'all',currentSchedules:before.schedules,receipt,now,db:alice,available:()=>true,firebaseModules:modules}));
  });
  await t.test('no broader access, forged links, task deletion or stale edits are authorized',async()=>{
   await reset();const patch={[sp('new')]:row('new','2026-12-16','','task-a',1),[ep('task-a','new')]:true};
   for(const db of [who('viewer'),who('other'),who('revoked'),who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),who('alice',{email_verified:true,firebase:{sign_in_provider:'google.com'}}),env.unauthenticatedContext().database()])await deny(db,patch);
   await deny(alice,{[sp('foreign')]:row('foreign','2026-12-16','','foreign',1),[ep('foreign','foreign')]:true});
   await deny(alice,{[tp('task-a')]:null});await deny(alice,{[sp('source')]:{...source,title:'Stale',revision:2}});
   for(const p of [roomPath+'taskRefsV1',roomPath+'taskRefsV1/task-a','rooms/room-a','boardPrivateV1/room-a/other'])await assertFails(get(ref(alice,p)));
  });
 }finally{await env.cleanup();}
});
