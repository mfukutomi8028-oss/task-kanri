// Isolated proof of task + schedule + reciprocal knowledge + keyed start deletion.
// NOT a complete task graph contract. Incoming recurrence/duplicate edges and
// workflow relations still require authoritative coverage. Never deploy these Rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {captureScopedDeleteBase,prepareScopedDelete} from '../task-delete-v134.js';
import {scheduleTaskRefPatch} from '../board-schedule-batch-v1.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const original=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const c=(node,key)=>node+'.child('+key+')';
const f=(node,key)=>c(node,JSON.stringify(key));
const v=(node,key)=>f(node,key)+'.val()';
const exists=n=>n+'.exists()';
const absent=n=>'!'+exists(n);
const all=(...terms)=>'('+terms.join(' && ')+')';
const any=(...terms)=>'('+terms.join(' || ')+')';
const eq=(a,b)=>a+' === '+b;
const safe=x=>all(x+'.matches(/^[A-Za-z0-9_-]+$/)',x+'.length <= 128',x+" !== '__proto__'",x+" !== 'constructor'",x+" !== 'prototype'");
const number=(node,min=1,max=9007199254740990)=>all(node+'.isNumber()',node+'.val() >= '+min,node+'.val() <= '+max,node+'.val() % 1 === 0');
const blank=n=>any(absent(n),n+".val() === ''");
const before="root.child('rooms').child($roomId)",after='newData.parent().parent()';
const task=(r,id)=>c(f(r,'tasks'),id),fence=(r,id)=>c(f(r,'taskDeletionV1'),id),start=(r,id)=>c(f(r,'taskStarts'),id),knowledge=(r,id)=>c(f(r,'knowledge'),id),kf=(r,id)=>c(f(r,'knowledgeDeletionV1'),id);
const member="root.child('boardAccessV1').child($roomId).child(auth.uid)",name=v(member,'displayName');
function deriveRules(source){
 const parsed=JSON.parse(source),room=parsed.rules.rooms.$roomId,t=room.tasks.$taskId,s=room.schedules.$scheduleId,k=room.knowledgeDeletionV1.$knowledgeId,a=room.taskStarts.$taskId;
 assert.ok(!Object.hasOwn(room,'taskDeletionV1'));
 const editor=all(room.schedules['.read'],any(eq(v(member,'role'),"'editor'"),eq(v(member,'role'),"'admin'")),"$roomId === 'room-a'");
 // A reciprocal knowledge link and a complete initial schedule index are
 // prerequisites; this isolated proof deliberately excludes shared graphs.
 function deletion(id,old,receipt){
  const kid=v(receipt,'knowledgeId'),oldStart=start(before,id),oldK=knowledge(before,kid),newKf=kf(after,kid);
  const withoutK=all(blank(f(old,'knowledgeId')),eq(kid,"''"),eq(v(receipt,'knowledgeRevision'),'0'));
  const withK=all(f(receipt,'knowledgeId')+'.isString()',safe(kid),eq(v(old,'knowledgeId'),kid),exists(oldK),eq(v(oldK,'id'),kid),eq(v(oldK,'taskId'),id),number(f(oldK,'revision')),eq(v(receipt,'knowledgeRevision'),v(oldK,'revision')),absent(kf(before,kid)),absent(knowledge(after,kid)),exists(newKf),eq(v(newKf,'taskId'),id),eq(v(newKf,'taskRevision'),v(old,'revision')),eq(v(newKf,'knowledgeRevision'),v(oldK,'revision')),eq(v(newKf,'deletedAt'),v(receipt,'deletedAt')),eq(v(newKf,'deletedBy'),name));
  return all(safe(id),exists(old),eq(v(old,'id'),id),number(f(old,'revision')),absent(task(after,id)),absent(fence(before,id)),exists(receipt),eq(v(receipt,'actorUid'),'auth.uid'),eq(v(receipt,'deletedBy'),name),number(f(receipt,'deletedAt'),1,9007199254740991),eq(v(receipt,'taskRevision'),v(old,'revision')),
   absent(c(f(after,'taskRefsV1'),id)),absent(start(after,id)),any(all(absent(oldStart),eq(v(receipt,'startRevision'),'0')),all(exists(oldStart),number(f(oldStart,'revision')),eq(v(receipt,'startRevision'),v(oldStart,'revision')))),any(withoutK,withK),
   any(blank(f(old,'recurrence')),eq(v(old,'recurrence'),"'none'")),blank(f(old,'nextRecurringTaskId')),blank(f(old,'recurringParentId')),blank(f(old,'recurrenceRule/seriesId')),blank(f(old,'duplicateOf')),absent(f(before,'workflowSharedV1')),absent(f(after,'workflowSharedV1')));
 }
 const taskDelete=all(editor,deletion('$taskId','data',fence(after,'$taskId')));
 t['.write']=any(all(t['.write'],any(exists('data'),all(absent(fence(before,'$taskId')),absent(fence(after,'$taskId'))))),taskDelete);
 const markerFields=['actorUid','deletedBy','deletedAt','taskRevision','startRevision','knowledgeId','knowledgeRevision'];
 room.taskDeletionV1={$taskId:{'.write':all(editor,absent('data'),exists('newData'),deletion('$taskId',task(before,'$taskId'),'newData')),
  '.validate':all('newData.hasChildren('+JSON.stringify(markerFields)+')','newData.getPriority() === null'),
  ...Object.fromEntries(markerFields.map(key=>[key,{'.validate':all(['actorUid','deletedBy','knowledgeId'].includes(key)?'newData.isString()':number('newData',['startRevision','knowledgeRevision'].includes(key)?0:1,9007199254740991),'newData.getPriority() === null')}])), $other:{'.validate':false}}};
 a['.write']=any(a['.write'],all(editor,exists('data'),absent('newData'),deletion('$taskId',task(before,'$taskId'),fence(after,'$taskId'))));
 // Existing knowledge leaf deletion already requires its exact immutable fence.
 // Extend only the fence authorization for a simultaneously removed task.
 const tid=v('newData','taskId'),oldK=knowledge(before,'$knowledgeId'),oldT=task(before,tid),receipt=fence(after,tid);
 k['.write']=any(k['.write'],all(editor,safe('$knowledgeId'),absent('data'),exists('newData'),exists(oldK),eq(v(oldK,'id'),'$knowledgeId'),eq(v(oldK,'taskId'),tid),eq(v(oldT,'knowledgeId'),'$knowledgeId'),number(f(oldK,'revision')),eq(v('newData','knowledgeRevision'),v(oldK,'revision')),eq(v('newData','taskRevision'),v(oldT,'revision')),eq(v('newData','deletedBy'),name),eq(v('newData','deletedAt'),v(receipt,'deletedAt')),deletion(tid,oldT,receipt)));
 const linked=v('data','relatedTaskId'),unlink=all(exists('data'),exists('newData'),safe(linked),eq(v('newData','relatedTaskId'),"''"),deletion(linked,task(before,linked),fence(after,linked)),eq(v('newData','updatedAt'),v(fence(after,linked),'deletedAt')),
  ...['title','startAt','endAt','assignee','category','location','memo','lastChange/label','lastChange/summary','lastChange/historyText',...Array.from({length:6},(_,i)=>'lastChange/details/'+i)].map(key=>eq(v('newData',key),v('data',key))));
 const anchor="((data.child('relatedTaskId').exists() ? newData.child('relatedTaskId').val() === data.child('relatedTaskId').val() : newData.child('relatedTaskId').val() === '') || ";
 assert.equal(s['.validate'].split(anchor).length,2,'Expected candidate link predicate');
 s['.validate']=s['.validate'].replace(anchor,anchor+unlink+' || ');
 // A task deletion must never turn a required schedule unlink into a schedule delete.
 s['.write']=all(s['.write'],any(absent('data'),blank(f('data','relatedTaskId')),exists(task(after,linked)),unlink));
 return JSON.stringify(parsed);
}
const scope={status:'bound',roomId:'room-a',uid:'alice',role:'editor',displayName:'Alice'},base='rooms/room-a/',now=500;
const target={id:'a',title:'Synthetic A',revision:5,knowledgeId:'k',recurrence:'none',createdAt:10,createdBy:'Bob',updatedAt:20,updatedBy:'Bob'};
const other={id:'b',title:'Synthetic B',revision:2,knowledgeId:'',recurrence:'none',createdAt:10,createdBy:'Bob',updatedAt:20,updatedBy:'Bob'};
const newTask={id:'fresh',title:'New task',description:'',assignee:'Alice',status:'Open',priority:'\u4e2d',category:'IT',requester:'',dueDate:'',dueTime:'',recurrence:'none',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},pinned:false,createdBy:'Alice',updatedBy:'Alice',revision:1,createdAt:100,updatedAt:100,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''};
const row=(id,link='a',series='')=>({id,title:'Meeting '+id,startAt:'2026-12-14T01:00:00.000Z',endAt:'2026-12-14T02:00:00.000Z',assignee:'Alice',category:'IT',location:'Office',memo:'Preserve',relatedTaskId:link,recurrenceSeriesId:series,recurrenceDate:series?'2026-12-14':'',createdAt:10,createdBy:'Bob',updatedAt:20,updatedBy:'Bob',revision:3,lastChange:{label:'Edit',summary:'Prior edit',details:['Keep detail']}});
const guide={id:'k',taskId:'a',title:'Guide',summary:'Summary',symptom:'Symptom',action:'Procedure',checkpoint:'Check',author:'Bob',createdAt:30,revision:3};
const startRow={date:'2026-12-13',revision:2,updatedAt:20,updatedBy:'Bob'};
const memberRow=(role,approved=true)=>({role,approved,displayName:'Alice'});
const seed={boardAccessV1:{'room-a':{alice:memberRow('editor'),viewer:memberRow('viewer'),revoked:memberRow('editor',false)},'room-b':{other:memberRow('editor')}},rooms:{'room-a':{tasks:{a:target,b:other},schedules:{s:row('s'),t:row('t','a','copy-old'),u:row('u','b')},knowledge:{k:guide},taskStarts:{a:startRow,b:{...startRow,revision:1}},taskRefsV1:{a:{schedules:{s:true,t:true}},b:{schedules:{u:true}}}},'room-b':{tasks:{a:target}}},boardPrivateV1:{'room-a':{other:{marker:'unchanged'}}}};
const tp=base+'tasks/a',kp=base+'knowledge/k',sp=base+'taskStarts/a',fp=base+'taskDeletionV1/a',kfp=base+'knowledgeDeletionV1/k';
const schedulePath=id=>base+'schedules/'+id,edgePath=id=>base+'taskRefsV1/a/schedules/'+id;
const receipt={actorUid:'alice',deletedBy:'Alice',deletedAt:now,taskRevision:5,startRevision:2,knowledgeId:'k',knowledgeRevision:3};
const kReceipt={knowledgeRevision:3,taskId:'a',taskRevision:5,deletedBy:'Alice',deletedAt:now};
const unlinkRow=r=>({...r,relatedTaskId:'',revision:r.revision+1,updatedBy:'Alice',updatedAt:now});
const complete={[tp]:null,[kp]:null,[sp]:null,[fp]:receipt,[kfp]:kReceipt,[schedulePath('s')]:unlinkRow(seed.rooms['room-a'].schedules.s),[schedulePath('t')]:unlinkRow(seed.rooms['room-a'].schedules.t),[edgePath('s')]:null,[edgePath('t')]:null};
function projection(room){return Object.fromEntries(['tasks','schedules','knowledge','taskStarts','workflowSharedV1'].map(key=>[key,room[key]??null]));}
function planProbe(room,id){
 const root=projection(room),confirmation=captureScopedDeleteBase({scope,roomId:scope.roomId,id,root});assert.equal(confirmation.ok,true);
 const planned=prepareScopedDelete({scope,roomId:scope.roomId,root,base:confirmation.base,now});assert.equal(planned.ok,true);assert.equal(planned.requiresTrustedCommit,true);
 const patch={};for(const [path,value] of Object.entries(planned.updates)){
  patch[base+path]=value;const [group,key]=path.split('/');
  if(group==='schedules')Object.assign(patch,scheduleTaskRefPatch(scope.roomId,key,id,''));
 }
 // Test-only adapter for the core deletion feasibility proof.
 const old=room.tasks[id],kid=old.knowledgeId??'',item=kid?room.knowledge[kid]:null;
 patch[base+'taskDeletionV1/'+id]={actorUid:scope.uid,deletedBy:scope.displayName,deletedAt:now,taskRevision:old.revision,startRevision:room.taskStarts?.[id]?.revision??0,knowledgeId:kid,knowledgeRevision:item?.revision??0};
 if(item)patch[base+'knowledgeDeletionV1/'+kid]={knowledgeRevision:item.revision,taskId:id,taskRevision:old.revision,deletedBy:scope.displayName,deletedAt:now};
 return patch;
}
function expectedAfter(){const expected=structuredClone(seed),room=expected.rooms['room-a'];delete room.tasks.a;delete room.knowledge;delete room.taskStarts.a;delete room.taskRefsV1.a;room.schedules.s=complete[schedulePath('s')];room.schedules.t=complete[schedulePath('t')];room.taskDeletionV1={a:receipt};room.knowledgeDeletionV1={k:kReceipt};return expected;}
async function withRules(rules,fn){
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(uid,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(uid,claims).database(),alice=who('alice');
  const snapshot=async()=>{let value;await admin(async db=>{value=(await get(ref(db))).val();});assert.ok(value?.rooms?.['room-a']);return value;};
  const reset=(root=seed)=>admin(db=>set(ref(db),root));
  const deny=async(db,patch)=>{const before=await snapshot();await assertFails(update(ref(db),patch));assert.deepEqual(await snapshot(),before);};
  await fn({env,admin,who,alice,snapshot,reset,deny,write:patch=>update(ref(alice),patch)});
 }finally{await env.cleanup();}
}
test('core task deletion with actual candidate schema, isolated only',{timeout:120000},async t=>{
 await t.test('current candidate remains closed to task deletion',async()=>withRules(original,async({alice,reset,deny})=>{await reset();await deny(alice,complete);}));
 await withRules(deriveRules(original),async({env,admin,who,alice,snapshot,reset,deny,write})=>{
  await t.test('existing confirmation planner yields exact schedule, knowledge and start cleanup',async()=>{
   await reset();const patch=planProbe(seed.rooms['room-a'],'a');assert.deepEqual(patch,complete);await assertSucceeds(write(patch));assert.deepEqual(await snapshot(),expectedAfter());
  });
  await t.test('every required leaf and fence is atomic, with no independent cleanup',async()=>{
   await reset();for(const path of Object.keys(complete)){const omitted={...complete};delete omitted[path];await deny(alice,omitted);}
   for(const path of [tp,kp,sp,fp,kfp,edgePath('s'),schedulePath('s')])await deny(alice,{[path]:complete[path]});
   await deny(alice,{...complete,[fp]:{...receipt,extra:true}});
  });
  await t.test('stale task, knowledge, start and schedule revisions reject the old confirmation',async()=>{
   for(const change of [r=>r.tasks.a.revision++,r=>r.knowledge.k.revision++,r=>r.taskStarts.a.revision++,r=>r.schedules.t.revision++]){const newer=structuredClone(seed);change(newer.rooms['room-a']);await reset(newer);await deny(alice,complete);}
   await reset();const late={...row('late'),revision:1,createdBy:'Alice',updatedBy:'Alice'};await assertSucceeds(write({[schedulePath('late')]:late,[edgePath('late')]:true}));await deny(alice,complete);
  });
  await t.test('schedule contents and series identity survive task deletion',async()=>{
   await reset();for(const patch of [{title:'Altered'},{memo:'Altered'},{assignee:'Other'},{recurrenceSeriesId:'another'},{lastChange:{label:'Edit',summary:'Changed'}},{updatedAt:now+1},{relatedTaskId:'b'}])await deny(alice,{...complete,[schedulePath('t')]:{...complete[schedulePath('t')],...patch}});
   await deny(alice,{...complete,[schedulePath('s')]:null,[base+'scheduleDeletionV1/s']:{scheduleRevision:3,deletedBy:'Alice',deletedAt:now}});
  });
  await t.test('an ordinary task without knowledge, start or schedule can be deleted and cannot be recreated',async()=>{
   await reset();const path=base+'tasks/fresh',marker=base+'taskDeletionV1/fresh';
   await assertSucceeds(write({[path]:newTask}));const before=await snapshot(),patch=planProbe(before.rooms['room-a'],'fresh');
   const expectedReceipt={...receipt,taskRevision:1,startRevision:0,knowledgeId:'',knowledgeRevision:0};
   assert.deepEqual(patch,{[path]:null,[marker]:expectedReceipt});
   await assertSucceeds(write(patch));const expected=structuredClone(before);delete expected.rooms['room-a'].tasks.fresh;expected.rooms['room-a'].taskDeletionV1={fresh:expectedReceipt};
   assert.deepEqual(await snapshot(),expected);await deny(alice,{[path]:newTask});
  });
  await t.test('task fence is immutable and prevents ID reuse',async()=>{
   await reset();await assertSucceeds(write(complete));const expected=expectedAfter();assert.deepEqual(await snapshot(),expected);
   for(const patch of [{[fp]:null},{[fp]:{...receipt,deletedAt:now+1}},{[tp]:{...newTask,id:'a'}},{[schedulePath('late')]:{...row('late'),revision:1,createdBy:'Alice',updatedBy:'Alice'},[edgePath('late')]:true}])await deny(alice,patch);
   await assertFails(get(ref(alice,fp)));
  });
  await t.test('unsupported graph and recurrence cases stay out of the core proof',async()=>{
   for(const change of [r=>r.workflowSharedV1={relations:{a:{b:true}}},r=>r.tasks.a.nextRecurringTaskId='b',r=>r.tasks.a.recurrence='weekly']){const root=structuredClone(seed);change(root.rooms['room-a']);await reset(root);await deny(alice,complete);}
   const room=structuredClone(seed.rooms['room-a']);room.tasks.b.recurringParentId='a';assert.equal(captureScopedDeleteBase({scope,roomId:scope.roomId,id:'a',root:projection(room)}).reason,'series-protected');
  });
  await t.test('unauthorized actors cannot delete core records or forge receipts',async()=>{
   await reset();for(const db of [who('viewer'),who('revoked'),who('other'),who('alice',{email_verified:false,firebase:{sign_in_provider:'password'}}),who('alice',{email_verified:true,firebase:{sign_in_provider:'google.com'}}),env.unauthenticatedContext().database()])await deny(db,complete);
  });
 });
});
