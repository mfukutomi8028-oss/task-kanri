// Isolated proof only: the repository's deployable candidate Rules stay unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {planFormalScheduleBatch,commitFormalScheduleBatch} from '../board-schedule-batch-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const base=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');

// Keep the two exact creation predicates isolated from existing edit/delete,
// membership, revision, receipt and parent access boundaries. A link must
// identify an already existing task in this room, still present after commit.
function replaceOnce(value,anchor,replacement){
 assert.equal(value.split(anchor).length,2,'Expected exactly one creation predicate');
 return value.replace(anchor,replacement);
}
function linkAllowed(link,room){
 const id=link+'.val()',before="root.child('rooms').child($roomId).child('tasks').child("+id+")",after=room+".child('tasks').child("+id+")";
 return '('+id+" === '' || ("+link+'.isString() && '+id+'.matches(/^[A-Za-z0-9_-]+$/) && '+id+'.length <= 128 && '+id+" !== '__proto__' && "+id+" !== 'constructor' && "+id+" !== 'prototype' && "+before+'.exists() && '+after+'.exists()))';
}
function deriveLinkedScheduleRules(source){
 const parsed=JSON.parse(source),room=parsed.rules.rooms.$roomId;
 const single=room.schedules.$scheduleId,item=room.scheduleBatchV1.$batchId.items.$targetId;
 const localLink="newData.child('relatedTaskId')";
 const independent=" && newData.child('recurrenceSeriesId').val() === '' && newData.child('recurrenceDate').val() === ''";
 single['.validate']=replaceOnce(single['.validate'],localLink+".val() === ''"+independent,linkAllowed(localLink,'newData.parent().parent()')+independent);
 const postRoom='newData.parent().parent().parent().parent()';
 const targetLink=postRoom+".child('schedules').child($targetId).child('relatedTaskId')";
 const draft="newData.parent().parent().child('sourceId').val() === '' && ";
 item['.validate']=replaceOnce(item['.validate'],draft+targetLink+".val() === ''",draft+linkAllowed(targetLink,postRoom));
 return JSON.stringify(parsed);
}
const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const path='rooms/room-a/',taskPath=path+'tasks/task-a',series='native-batch-v1-linked',receiptPath=path+'scheduleBatchV1/'+series;
const task={id:'task-a',title:'Synthetic task',description:'',assignee:'Alice',status:'Open',priority:'\u4e2d',category:'IT',requester:'',dueDate:'',dueTime:'',recurrence:'none',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},pinned:false,createdBy:'Alice',updatedBy:'Alice',revision:1,createdAt:200,updatedAt:200,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''};
const draft={id:'draft',title:'Meeting',startAt:'2026-12-14T01:00:00.000Z',endAt:'2026-12-14T02:00:00.000Z',assignee:'Alice',category:'IT',location:'Office',memo:'Keep',relatedTaskId:'task-a',revision:0};
const row=(id,day,seriesId='')=>({...draft,id,startAt:day+'T01:00:00.000Z',endAt:day+'T02:00:00.000Z',relatedTaskId:'task-a',recurrenceSeriesId:seriesId,recurrenceDate:seriesId?day:'',createdBy:'Alice',updatedBy:'Alice',createdAt:30,updatedAt:30,revision:1});
const singlePath=path+'schedules/one',single={[singlePath]:row('one','2026-12-14')};
const aPath=path+'schedules/a',bPath=path+'schedules/b';
// Use the actual planner and writer for allowed operations, and crafted SDK patches for denials.
const items=[row('a','2026-12-14',series),row('b','2026-12-15',series)].map(r=>({...r,revision:0}));
const oneItem=[{...single[singlePath],revision:0}];
const intent=items=>({scope,source:draft,sourceIsDraft:true,items});
const plan=items=>{const result=planFormalScheduleBatch(intent(items));assert.equal(result.ok,true);return result.patch;};
const batch=plan(items),oneBatch=plan(oneItem);
const saveBatch=(db,items)=>commitFormalScheduleBatch({...intent(items),roomId:scope.roomId,db,available:()=>true,firebaseModules:{ref,update}});
const member=(displayName,role,approved=true)=>({displayName,role,approved});
async function withRules(rules,fn){
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database();
  const alice=who('alice');
  const reset=(local=true)=>admin(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),viewer:member('Alice','viewer'),revoked:member('Alice','editor',false)},'room-b':{other:member('Alice','editor')}},rooms:{'room-a':{tasks:{...(local?{'task-a':task}:{}),'task-b':{id:'task-b',title:'Other task'}}},'room-b':{tasks:{'task-a':task,'foreign':{id:'foreign',title:'Other room'}}}}}));
  // withSecurityRulesDisabled returns Promise<void>, not the callback value.
  const snapshot=async()=>{
   let value;
   await admin(async db=>{value=(await get(ref(db))).val();});
   assert.ok(value?.boardAccessV1 && value?.rooms,'Expected seeded demo database snapshot');
   return value;
  };
  const deny=async(db,patch)=>{const before=await snapshot();await assertFails(update(ref(db),patch));assert.deepEqual(await snapshot(),before);};
  const allow=async(patch,save=()=>update(ref(alice),patch))=>{
   const before=await snapshot();await assertSucceeds(save());
   const after=await snapshot();assert.deepEqual(after.boardAccessV1,before.boardAccessV1);assert.deepEqual(after.rooms['room-b'],before.rooms['room-b']);assert.deepEqual(after.rooms['room-a'].tasks,before.rooms['room-a'].tasks);
   for(const [p,value] of Object.entries(patch))assert.deepEqual(p.split('/').reduce((node,key)=>node[key],after),value);
  };
  await fn({env,alice,who,reset,deny,allow,snapshot});
 }finally{await env.cleanup();}
}

test('linked new schedules: isolated before/after Rules proof', {timeout:120000}, async t=>{
 await t.test('current candidate rejects both existing-task link shapes',async()=>withRules(base,async({alice,reset,deny,allow})=>{
  await reset();await deny(alice,single);await deny(alice,batch);await deny(alice,oneBatch);
  await allow({[singlePath]:{...single[singlePath],relatedTaskId:''}});
 }));
 await withRules(deriveLinkedScheduleRules(base),async({env,alice,who,reset,deny,allow,snapshot})=>{
  await t.test('one independent schedule may link an existing same-room task',async()=>{await reset();await allow(single);});
  await t.test('every occurrence retains the same existing task and the complete receipt',async()=>{await reset();await allow(batch,()=>saveBatch(alice,items));});
  await t.test('a one-occurrence draft uses its independent receipt and retains the task',async()=>{await reset();await allow(oneBatch,()=>saveBatch(alice,oneItem));});
  await t.test('missing and foreign-room task IDs reject all leaves',async()=>{
   await reset(false);await deny(alice,single);await deny(alice,batch);await deny(alice,oneBatch);
   await reset();await deny(alice,{[singlePath]:{...single[singlePath],relatedTaskId:'foreign'}});
   await deny(alice,{...batch,[aPath]:{...batch[aPath],relatedTaskId:'foreign'},[bPath]:{...batch[bPath],relatedTaskId:'foreign'}});
  });
  await t.test('a newly created task cannot be substituted for an existing link target',async()=>{
   await reset(false);await deny(alice,{...single,[taskPath]:task});await deny(alice,{...batch,[taskPath]:task});
   await assertSucceeds(update(ref(alice),{[taskPath]:task}));assert.deepEqual((await snapshot()).rooms['room-a'].tasks['task-a'],task);
  });
  await t.test('mixed task links, malformed IDs and incomplete receipts remain rejected',async()=>{
   await reset();await deny(alice,{...batch,[bPath]:{...batch[bPath],relatedTaskId:'task-b'}});
   for(const id of ['task-a/other','__proto__','constructor','prototype','a'.repeat(129)])await deny(alice,{[singlePath]:{...single[singlePath],relatedTaskId:id}});
   await deny(alice,{...batch,[bPath]:{...batch[bPath],relatedTaskId:''}});
   await deny(alice,{[aPath]:batch[aPath],[bPath]:batch[bPath]});
   await deny(alice,{[aPath]:batch[aPath],[receiptPath]:batch[receiptPath]});
  });
  await t.test('unapproved, viewer, other room and non-password identities cannot create links',async()=>{
   await reset();for(const db of [who('viewer'),who('revoked'),who('other'),who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),who('alice',{email_verified:true,firebase:{sign_in_provider:'google.com'}}),env.unauthenticatedContext().database()]){
    await deny(db,single);await deny(db,batch);
   }
  });
 });
});
