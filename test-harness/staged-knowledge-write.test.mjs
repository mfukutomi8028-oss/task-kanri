import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {planStagedTaskLifecycle,reviewStagedTaskDeletion} from '../security/staged-task-lifecycle.mjs';
import {planStagedScheduleWrite} from '../security/staged-schedule-write.mjs';
const knowledge=await import('../security/staged-knowledge-write.mjs').catch(error=>{
 if(error.code==='ERR_MODULE_NOT_FOUND'&&error.url===new URL('../security/staged-knowledge-write.mjs',import.meta.url).href)return {};
 throw error;
});
const now=1796263200000,actor={uid:'alice',roomId:'room-a',now};
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const taskKey='formalTask_'+hash(['alice','createA']);
const knowledgeId='formalKnowledge_'+hash(['knowledge-create-v1','alice','knowledgeA']);
const values={title:' Equipment guide ',summary:'Summary',symptom:'',action:'  Steps  ',checkpoint:'Check A / Check B'};
const intent={kind:'create-from-task',requestId:'knowledgeA',taskKey,expectedTaskRevision:1,values};
const scope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const empty=()=>({access:{members:{alice:'editor',bob:'viewer',admin:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},admin:{approved:true,displayName:'Admin'}},meta:{users:['Alice','Admin'],categories:['Meeting']}},shared:{tasks:{peer:{id:'peer',title:'Peer',revision:1}},knowledge:{peerKnowledge:{id:'peerKnowledge',taskId:'peer',title:'Keep'}},schedules:{},taskStarts:{peer:{date:'2026-12-01'}}},personal:{bob:{todos:{p:{text:'Private'}}}},operations:{other:{keep:true}}});
function created(){const result=planStagedTaskLifecycle(empty(),{kind:'create',requestId:'createA',title:'Target task',description:'Task body'},actor);assert.equal(result.action,'commit',result.reason);return result.room;}
function valid(command){assert.equal(typeof knowledge.validStagedKnowledgeIntent,'function','knowledge intent validator missing');return knowledge.validStagedKnowledgeIntent(command);}
function apply(room,command=intent,who=actor){assert.equal(typeof knowledge.planStagedKnowledgeWrite,'function','knowledge planner missing');const before=structuredClone(room),captured=structuredClone(command);const result=knowledge.planStagedKnowledgeWrite(room,command,who);assert.deepEqual(room,before);assert.deepEqual(command,captured);return result;}
function commit(room,command=intent,who=actor){const result=apply(room,command,who);assert.equal(result.action,'commit',result.reason);return result;}
function deny(room,command=intent,who=actor){assert.equal(apply(room,command,who).action,'deny');}
test('create links one canonical knowledge record to a proven task and preserves unrelated state',()=>{
 const room=created(),before=room.shared.tasks[taskKey],result=commit(room),next=result.room;
 assert.deepEqual({knowledgeId:result.knowledgeId,revision:result.revision,taskKey:result.taskKey,taskRevision:result.taskRevision},{knowledgeId,revision:1,taskKey,taskRevision:2});
 assert.deepEqual(next.shared.knowledge[knowledgeId],{id:knowledgeId,taskId:taskKey,title:values.title,summary:values.summary,symptom:'',action:'Steps',checkpoint:values.checkpoint,author:'Alice',revision:1,createdAt:now});
 const task=next.shared.tasks[taskKey];assert.equal(task.knowledgeId,knowledgeId);assert.equal(task.revision,2);assert.equal(task.updatedBy,'Alice');assert.equal(task.updatedAt,now);assert.deepEqual(task.history.slice(0,-1),before.history);assert.equal(task.history.length,before.history.length+1);assert.equal(task.history.at(-1).author,'Alice');
 for(const key of Object.keys(before).filter(key=>!['knowledgeId','revision','updatedBy','updatedAt','history','lastChange'].includes(key)))assert.deepEqual(task[key],before[key]);
 for(const key of ['access','internal','personal'])assert.deepEqual(next[key],room[key]);for(const key of ['taskStarts','schedules'])assert.deepEqual(next.shared[key],room.shared[key]);assert.deepEqual(next.shared.tasks.peer,room.shared.tasks.peer);assert.deepEqual(next.shared.knowledge.peerKnowledge,room.shared.knowledge.peerKnowledge);assert.deepEqual(next.operations.other,room.operations.other);
});
test('initial writer accepts only exact bounded create commands and no caller-owned metadata',()=>{
 assert.equal(valid(intent),true);assert.equal(valid({...intent,values:{...values,title:'x'.repeat(80),summary:'x'.repeat(6000),symptom:'x'.repeat(6000),action:'x'.repeat(6000),checkpoint:'x'.repeat(6000)}}),true);
 const invalid=[{...intent,uid:'alice'},{...intent,roomId:'room-a'},{...intent,knowledgeId},{...intent,kind:'update'},{...intent,kind:'unlink'},{...intent,requestId:'__proto__'},{...intent,taskKey:'../bad'},{...intent,expectedTaskRevision:'1'},{...intent,expectedTaskRevision:Number.MAX_SAFE_INTEGER},{...intent,values:{...values,title:' '}},{...intent,values:{...values,title:'x'.repeat(81)}},{...intent,values:{...values,action:' '}},{...intent,values:{...values,checkpoint:'x'.repeat(6001)}},{...intent,values:{...values,author:'Alice'}},{...intent,values:{...values,taskId:taskKey}}];
 for(const command of invalid){assert.equal(valid(command),false);deny(created(),command);}
});
test('current approved shared editors may create but viewers or invalid trusted room scope may not',()=>{
 const room=created();for(const who of [{...actor,uid:'bob'},{...actor,uid:'unknown'},{...actor,roomId:'../bad'},{...actor,roomId:undefined},{...actor,now:0}])deny(room,intent,who);
 for(const mutate of [r=>r.internal.identities.alice.approved=false,r=>r.internal.identities.alice.suspendedAt=0,r=>r.internal.identities.alice.displayName=' ']){const r=created();mutate(r);deny(r);}
 const admin=commit(room,intent,{...actor,uid:'admin'});assert.equal(admin.room.shared.knowledge[admin.knowledgeId].author,'Admin');assert.equal(admin.room.shared.tasks[taskKey].updatedBy,'Admin');assert.notEqual(admin.knowledgeId,knowledgeId);
});
test('stale or noncanonical task and missing or corrupt staged creation proof cannot be linked',()=>{
 for(const mutate of [r=>r.shared.tasks[taskKey].revision++,r=>r.shared.tasks[taskKey].recurrence='monthly',r=>r.shared.tasks[taskKey].history={legacy:true},r=>delete r.operations.taskLifecycleWrites.alice.createA,r=>r.operations.taskLifecycleWrites.alice.createA.digest='invalid',r=>r.operations.taskLifecycleWrites.alice.createA.authorUid='bob',r=>r.operations.taskLifecycleTombstones={[taskKey]:2}]){const r=created();mutate(r);deny(r);}
 deny(created(),{...intent,taskKey:'peer'});
});
test('existing forward or reverse ownership, collision or another pointer prevents creation',()=>{
 for(const mutate of [r=>r.shared.tasks[taskKey].knowledgeId='missing',r=>r.shared.knowledge.old={id:'old',taskId:taskKey},r=>r.shared.knowledge[knowledgeId]={id:knowledgeId,taskId:'peer'},r=>r.shared.tasks.peer.knowledgeId=knowledgeId,r=>r.operations.knowledgeTombstones={[knowledgeId]:1},r=>r.personal.bob.reminders={[knowledgeId]:true},r=>r.operations.knowledgeWrites=[]]){const r=created();mutate(r);deny(r);}
});
test('exact create retry is historical and cannot duplicate or silently replace an existing knowledge record',()=>{
 const result=commit(created()),room=result.room,ack={action:'replayed',knowledgeId,revision:1,taskKey,taskRevision:2};
 assert.deepEqual(apply(room,intent,{...actor,now:now+100}),ack);deny(room,{...intent,values:{...values,summary:'Different'}});deny(room,intent,{...actor,roomId:'room-b'});
 const later=planStagedTaskLifecycle(room,{kind:'status',requestId:'laterTaskStatus',taskKey,expectedRevision:2,status:'\u5bfe\u5fdc\u4e2d',completedMemo:''},{...actor,now:now+200});assert.equal(later.action,'commit',later.reason);assert.deepEqual(apply(later.room),ack);
 for(const mutate of [r=>delete r.shared.knowledge[knowledgeId],r=>r.shared.knowledge[knowledgeId].taskId='peer',r=>r.shared.knowledge[knowledgeId].action='Corrupt at same revision',r=>r.shared.tasks[taskKey].knowledgeId='',r=>r.shared.tasks.peer.knowledgeId=knowledgeId,r=>delete r.operations.knowledgeWrites.alice.knowledgeA,r=>r.internal.identities.alice.approved=false]){const r=structuredClone(room);mutate(r);deny(r);}
});
test('oversized, malformed or over-limit room fails before creating a pair',()=>{
 for(const mutate of [r=>r.personal.bob.large='x'.repeat(2097153),r=>r.personal.bob.sparse=Array(2),r=>{let cur=r;for(let i=0;i<65;i++){cur.deep={};cur=cur.deep;}},r=>{for(let i=0;i<500;i++)r.shared.knowledge['extra'+i]={title:'Peer'};},r=>{for(let i=0;i<500;i++)r.shared.tasks['extra'+i]={title:'Peer'};}]){const r=created();mutate(r);deny(r);}
});
test('proven task created from schedule can receive knowledge without changing the existing schedule',()=>{
 const s=planStagedScheduleWrite(empty(),{kind:'create',requestId:'sourceA',title:'Meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',location:'',memo:''},actor);assert.equal(s.action,'commit',s.reason);
 const made=planStagedTaskLifecycle(s.room,{kind:'create-from-schedule',requestId:'compositeA',scheduleId:s.scheduleId,expectedScheduleRevision:1,values:{title:'Composite',description:'',assignee:'Alice',category:'Meeting',status:'\u672a\u7740\u624b',priority:'\u4e2d',dueDate:'',dueTime:'',requester:'',tags:[],checklist:[],pinned:false,recurrence:'none'}},actor);assert.equal(made.action,'commit',made.reason);
 const result=commit(made.room,{...intent,taskKey:made.taskKey});assert.equal(result.room.shared.knowledge[result.knowledgeId].taskId,made.taskKey);assert.deepEqual(result.room.shared.schedules,made.room.shared.schedules);
});
test('existing v1 task deletion cannot delete the newly owned knowledge even after successful creation',()=>{
 const room=commit(created()).room,remove={kind:'delete',requestId:'deleteA',taskKey,expectedRevision:2};assert.equal(planStagedTaskLifecycle(room,remove,actor).action,'deny');assert.deepEqual(reviewStagedTaskDeletion(room,remove,scope),{status:'conflict'});
});
