import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {planStagedKnowledgeLifecycle as plan,projectStagedKnowledgeEditor as projectDetail} from '../security/staged-knowledge-lifecycle.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const taskKey='formalTask_'+hash(['alice','taskA']);
const now=1796263200000,actor={uid:'alice',roomId:'room-a',now:now+100};
const values={title:'Guide',summary:' Details\n',symptom:'Issue',action:'Fix',checkpoint:''};
const intent={kind:'create',requestId:'knowledgeA',taskKey,expectedTaskRevision:1,values};
const id='formalKnowledge_'+hash(['knowledge-create-key-v1','room-a','alice','knowledgeA']);
function fixture(){return {access:{members:{alice:'editor',bob:'viewer',admin:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},admin:{approved:true,displayName:'Admin'}}},shared:{tasks:{[taskKey]:{id:taskKey,title:'Task',description:'Original',status:'未着手',recurrence:'none',revision:1,createdBy:'Alice',createdAt:now,updatedBy:'Alice',updatedAt:now,history:[{id:'taskAction_'+hash(['alice','taskA']),author:'Alice',text:'タスクを作成しました。',createdAt:now}]},legacy:{title:'Keep'}},knowledge:{other:{title:'Legacy',unknown:true}},schedules:{s:{relatedTaskId:taskKey}},taskStarts:{}},personal:{bob:{reminders:{other:{note:'Private'}}}},operations:{taskLifecycleWrites:{alice:{taskA:{kind:'create',taskKey,revision:1,digest:hash(['task-lifecycle-v1','create',taskKey,1,'Task','Original']),authorUid:'alice',committedAt:now}}},unrelated:{keep:true}}};}
function run(r,i=intent,a=actor){const before=structuredClone(r),result=plan(r,i,a);assert.deepEqual(r,before);return result;}
function commit(r=fixture(),i=intent,a=actor){const result=run(r,i,a);assert.equal(result.action,'commit',result.reason);return result;}
function rejected(r=fixture(),i=intent,a=actor){const result=run(r,i,a);assert.equal(result.action,'deny');assert.equal(Object.hasOwn(result,'room'),false);}
test('creates a single atomic candidate with trusted metadata, link and append-only history',()=>{
 const r=fixture(),result=commit(r),t=result.room.shared.tasks[taskKey];
 assert.equal(result.knowledgeId,id);assert.equal(result.knowledgeRevision,1);assert.equal(result.taskRevision,2);
 assert.deepEqual(result.room.shared.knowledge[id],{...values,id,taskId:taskKey,author:'Alice',revision:1,createdAt:actor.now});
 assert.equal(t.knowledgeId,id);assert.equal(t.revision,2);assert.equal(t.updatedBy,'Alice');assert.deepEqual(t.history.slice(0,-1),r.shared.tasks[taskKey].history);
 assert.equal(t.history.at(-1).text,'タスクをナレッジ化しました。');assert.equal(t.history.at(-1).author,'Alice');
 for(const k of ['access','internal','personal'])assert.deepEqual(result.room[k],r[k]);
 for(const k of ['schedules','taskStarts'])assert.deepEqual(result.room.shared[k],r.shared[k]);
 assert.deepEqual(result.room.shared.tasks.legacy,r.shared.tasks.legacy);assert.deepEqual(result.room.shared.knowledge.other,r.shared.knowledge.other);
 assert.deepEqual(result.room.operations.taskLifecycleWrites,r.operations.taskLifecycleWrites);assert.deepEqual(result.room.operations.unrelated,r.operations.unrelated);
 const receipt=result.room.operations.knowledgeWrites.alice.knowledgeA;assert.equal(receipt.knowledgeId,id);assert.equal(receipt.taskRevision,2);assert.equal(receipt.kind,'create');assert.equal(Object.hasOwn(receipt,'values'),false);
});
test('denies invalid actor, room, suspended approval and forged command even on replay',()=>{
 const saved=commit().room;
 for(const r of [fixture(),saved]){
  rejected(r,intent,{...actor,uid:'bob'});rejected(r,intent,{...actor,roomId:''});rejected(r,{...intent,author:'Admin'});rejected(r,intent,{...actor,uid:'unknown'});
  for(const patch of [{approved:false},{suspendedAt:0}]){const s=structuredClone(r);Object.assign(s.internal.identities.alice,patch);rejected(s);}
 }
});
test('rejects stale revision, unproven or recurring task, incompatible history and tombstone',()=>{
 for(const change of [r=>r.shared.tasks[taskKey].revision=2,r=>delete r.operations.taskLifecycleWrites.alice.taskA,r=>r.operations.taskLifecycleWrites.alice.taskA.digest='bad',r=>r.shared.tasks[taskKey].createdAt++,r=>r.shared.tasks[taskKey].recurrence='monthly',r=>r.shared.tasks[taskKey].history={},r=>r.operations.taskLifecycleTombstones={[taskKey]:2},r=>r.operations.taskLifecycleWrites.alice.taskA.kind='create-from-schedule']){const r=fixture();change(r);rejected(r);}
});
test('rejects existing association and generated ID collision anywhere in the snapshot',()=>{
 for(const change of [r=>r.shared.tasks[taskKey].knowledgeId='other',r=>r.shared.knowledge.other.taskId=taskKey,r=>r.shared.knowledge[id]={title:'Collision'},r=>r.personal.bob.reminders.other.knowledgeId=id,r=>r.operations.knowledgeTombstones={[id]:2}]){const r=fixture();change(r);rejected(r);}
 rejected(commit().room,{...intent,requestId:'another',expectedTaskRevision:2});
});
test('exact retry returns historical acknowledgement without a second candidate',()=>{
 const r=commit().room,ack={action:'replayed',taskKey,taskRevision:2,knowledgeId:id,knowledgeRevision:1};
 assert.deepEqual(run(r),ack);r.shared.tasks[taskKey].revision=3;assert.deepEqual(run(r),ack);
 rejected(r,{...intent,values:{...values,action:'Different'}});rejected(r,intent,{...actor,roomId:'other'});
});
test('corrupt receipt, changed saved knowledge, missing link or history deny replay',()=>{
 for(const change of [r=>r.operations.knowledgeWrites.alice.knowledgeA.digest='bad',r=>r.shared.knowledge[id].action='Changed',r=>delete r.shared.knowledge[id],r=>r.shared.tasks[taskKey].knowledgeId='',r=>r.shared.tasks[taskKey].history.pop(),r=>r.operations.knowledgeTombstones={[id]:2}]){const r=commit().room;change(r);rejected(r);}
});
test('rejects unproven edit, unsupported unlink and oversized room',()=>{
 rejected(fixture(),{...intent,kind:'edit',knowledgeId:id,expectedKnowledgeRevision:1});
 const {values:ignored,...base}=intent;rejected(fixture(),{...base,kind:'unlink',knowledgeId:id,expectedKnowledgeRevision:1});
 const r=fixture();r.internal.large='x'.repeat(2097152);rejected(r);
 const s=fixture();let p=s;for(let n=0;n<66;n++){p.deep={};p=p.deep;}rejected(s);
});
test('rejects malformed current display name during replay',()=>{
 const r=commit().room;r.internal.identities.alice.displayName=' ';rejected(r);
});
test('rejects malformed recurrence link fields instead of treating falsy values as empty',()=>{
 for(const patch of [{recurringParentId:null},{nextRecurringTaskId:false},{recurrenceRule:{occurrenceDate:0}}]){const r=fixture();Object.assign(r.shared.tasks[taskKey],patch);rejected(r);}
});

const admin={uid:'admin',roomId:'room-a',now:actor.now+100};
const edit={kind:'edit',requestId:'editA',taskKey,expectedTaskRevision:2,knowledgeId:id,expectedKnowledgeRevision:1,values:{...values,action:'Updated'}};
const second={...edit,requestId:'editB',expectedTaskRevision:3,expectedKnowledgeRevision:2,values:{...values,title:'Revised',action:'Second update'}};
const edited=()=>commit(commit().room,edit,admin).room;
test('edits linked staged knowledge as another editor and retains immutable creation metadata',()=>{
 const old=commit().room,result=commit(old,edit,admin),next=result.room,t=next.shared.tasks[taskKey];
 assert.deepEqual(next.shared.knowledge[id],{...edit.values,id,taskId:taskKey,author:'Alice',revision:2,createdAt:actor.now});
 assert.equal(result.taskRevision,3);assert.equal(result.knowledgeRevision,2);assert.equal(t.knowledgeId,id);assert.equal(t.revision,3);assert.equal(t.updatedBy,'Admin');
 assert.deepEqual(t.history.slice(0,-1),old.shared.tasks[taskKey].history);assert.equal(t.history.at(-1).author,'Admin');
 assert.deepEqual(next.shared.knowledge.other,old.shared.knowledge.other);assert.deepEqual(next.shared.schedules,old.shared.schedules);assert.deepEqual(next.personal,old.personal);
 assert.deepEqual(next.operations.knowledgeWrites.alice,old.operations.knowledgeWrites.alice);
 const r=next.operations.knowledgeWrites.admin.editA;assert.equal(r.previousRowDigest,old.operations.knowledgeWrites.alice.knowledgeA.rowDigest);assert.equal(r.authorName,'Admin');assert.equal(Object.hasOwn(r,'values'),false);
});
test('historical create and edit retries do not roll back a later edit',()=>{
 const first=edited(),r=commit(first,second,{...actor,now:admin.now+1}).room;
 assert.deepEqual(run(r),{action:'replayed',taskKey,taskRevision:2,knowledgeId:id,knowledgeRevision:1});
 assert.deepEqual(run(r,edit,admin),{action:'replayed',taskKey,taskRevision:3,knowledgeId:id,knowledgeRevision:2});
 assert.deepEqual(run(r,second),{action:'replayed',taskKey,taskRevision:4,knowledgeId:id,knowledgeRevision:3});
 assert.equal(r.shared.knowledge[id].action,'Second update');
 rejected(r,{...edit,values:{...edit.values,action:'Forged'}},admin);
 rejected(r,edit,{...admin,roomId:'other'});
});
test('edit rejects stale task or knowledge revision, no-op, unauthorized actor, and reused request ID',()=>{
 const r=commit().room;
 for(const cmd of [{...edit,expectedTaskRevision:1},{...edit,expectedKnowledgeRevision:2},{...edit,values},{...edit,knowledgeId:'other'},{...edit,requestId:'knowledgeA'}])rejected(r,cmd);
 rejected(r,edit,{...actor,uid:'bob'});const next=edited();rejected(next,edit,{...admin,uid:'bob'});
 const suspended=structuredClone(next);suspended.internal.identities.admin.suspendedAt=0;rejected(suspended,edit,admin);
});
test('edit refuses imported or corrupted knowledge even when both links appear valid',()=>{
 for(const patch of [r=>delete r.operations.knowledgeWrites.alice.knowledgeA,r=>r.shared.knowledge[id].action='tampered',r=>r.shared.tasks[taskKey].history.pop(),r=>r.shared.tasks.legacy.knowledgeId=id,r=>r.shared.knowledge[id].createdAt++,r=>r.operations.knowledgeTombstones={[id]:2}]){const r=commit().room;patch(r);rejected(r,edit,admin);}
});
test('corrupted intermediate receipts or activity deny historical replay and new edit',()=>{
 const good=commit(edited(),second,{...actor,now:admin.now+1}).room;
 const next={...second,requestId:'editC',expectedTaskRevision:4,expectedKnowledgeRevision:3,values:{...second.values,action:'Third'}};
 for(const patch of [r=>delete r.operations.knowledgeWrites.admin.editA,r=>r.operations.knowledgeWrites.admin.editA.previousRowDigest='0'.repeat(64),r=>r.operations.knowledgeWrites.admin.editA.taskRevision=2,r=>r.operations.knowledgeWrites.admin.editA.knowledgeRevision=3,r=>r.shared.tasks[taskKey].history.splice(2,1),r=>r.operations.knowledgeWrites.admin.editA.authorName='Wrong',r=>r.shared.knowledge[id].title='Changed']){
  const r=structuredClone(good);patch(r);rejected(r);rejected(r,next,{...actor,now:admin.now+2});
 }
});
test('rejects duplicate or reordered knowledge activity in the historical chain',()=>{
 const original=commit(edited(),second,{...actor,now:admin.now+1}).room;
 for(const patch of [h=>h.push(h[1]),h=>[h[1],h[2]]=[h[2],h[1]]]){
  const r=structuredClone(original);patch(r.shared.tasks[taskKey].history);rejected(r);rejected(r,edit,admin);
 }
});

const remove={kind:'unlink',requestId:'unlinkA',taskKey,expectedTaskRevision:3,knowledgeId:id,expectedKnowledgeRevision:2};
const remover={...actor,now:admin.now+100};
const removed=()=>commit(edited(),remove,remover).room;
test('unlink removes only the proven row and retains task, history and unrelated data',()=>{
 const old=edited(),result=commit(old,remove,remover),r=result.room,t=r.shared.tasks[taskKey];
 assert.equal(result.knowledgeRevision,3);assert.equal(result.taskRevision,4);assert.equal(Object.hasOwn(r.shared.knowledge,id),false);
 assert.equal(t.knowledgeId,'');assert.equal(t.revision,4);assert.equal(t.title,'Task');assert.equal(t.description,'Original');
 assert.deepEqual(t.history.slice(0,-1),old.shared.tasks[taskKey].history);assert.equal(t.history.at(-1).author,'Alice');
 assert.deepEqual(r.shared.knowledge.other,old.shared.knowledge.other);assert.deepEqual(r.shared.schedules,old.shared.schedules);assert.deepEqual(r.personal,old.personal);
 assert.deepEqual(r.operations.knowledgeWrites.admin,old.operations.knowledgeWrites.admin);
 const tomb=r.operations.knowledgeTombstones[id];assert.equal(tomb.knowledgeRevision,3);assert.equal(tomb.taskRevision,4);assert.equal(tomb.taskKey,taskKey);
 assert.equal(JSON.stringify(tomb).includes('Updated'),false);
});
test('historical create edit and unlink retries after removal or re-creation never resurrect old knowledge',()=>{
 const deleted=removed();const again={...intent,requestId:'createAgain',expectedTaskRevision:4};
 const restored=commit(deleted,again,{...remover,now:remover.now+1}).room;
 for(const r of [deleted,restored]){
  assert.deepEqual(run(r),{action:'replayed',taskKey,taskRevision:2,knowledgeId:id,knowledgeRevision:1});
  assert.deepEqual(run(r,edit,admin),{action:'replayed',taskKey,taskRevision:3,knowledgeId:id,knowledgeRevision:2});
  assert.deepEqual(run(r,remove,remover),{action:'replayed',taskKey,taskRevision:4,knowledgeId:id,knowledgeRevision:3});
  assert.equal(Object.hasOwn(r.shared.knowledge,id),false);rejected(r,{...remove,requestId:'another'},remover);
  rejected(r,{...intent,values:{...values,action:'Wrong'}});rejected(r,{...edit,values:{...edit.values,action:'Wrong'}},admin);
 }
});
test('unlink rejects references in private, shared, unknown and embedded values and keys',()=>{
 for(const patch of [r=>r.personal.bob.reminders.other.knowledgeId=id,r=>r.shared.tasks.legacy.knowledgeId=id,r=>r.shared.tasks[taskKey].description='See '+id,r=>r.operations.unrelated[id]=true,r=>r.internal.unknown={url:'https://example.invalid/'+id},r=>r.shared.knowledge.other.link=id,r=>r.operations.knowledgeWrites.admin.unknown={metadata:id}]){
  const r=edited();patch(r);rejected(r,remove,remover);
 }
});
test('unlink rejects stale commands, unproven rows, unauthorized actors and conflicts',()=>{
 const r=edited();for(const cmd of [{...remove,expectedTaskRevision:2},{...remove,expectedKnowledgeRevision:1},{...remove,knowledgeId:'other'},{...remove,requestId:'knowledgeA'},{...remove,values}])rejected(r,cmd,remover);
 rejected(r,remove,{...remover,uid:'bob'});rejected(r,remove,{...remover,roomId:'another'});
 const broken=structuredClone(r);delete broken.operations.knowledgeWrites.admin.editA;rejected(broken,remove,remover);
});
test('terminal proof rejects changed tombstone, broken historical chain, revived record or new dangling reference',()=>{
 for(const patch of [r=>delete r.operations.knowledgeTombstones[id],r=>r.operations.knowledgeTombstones[id].knowledgeRevision=4,r=>r.operations.knowledgeTombstones[id].receiptDigest='0'.repeat(64),r=>r.operations.knowledgeWrites.alice.knowledgeA.digest='0'.repeat(64),r=>r.operations.knowledgeWrites.alice.unlinkA.rowDigest='0'.repeat(64),r=>r.shared.tasks[taskKey].history.pop(),r=>r.shared.knowledge[id]=edited().shared.knowledge[id],r=>r.personal.bob.reminders.other.knowledgeId=id]){
  const r=removed();patch(r);rejected(r,remove,remover);rejected(r);rejected(r,edit,admin);
 }
 const r=removed();r.internal.identities.alice.approved=false;rejected(r,remove,remover);
});
test('terminal replay rejects tampering with original creation activity author',()=>{
 const r=removed();r.shared.tasks[taskKey].history[1].author='Other';
 rejected(r,remove,remover);rejected(r);rejected(r,edit,admin);
});

test('reserves a terminal receipt at the live history limit without admitting another edit',()=>{
 let r=commit().room;
 // Build the complete history with the real planner, not forged receipts.
 for(let revision=2;revision<=500;revision++){
  const command={...edit,requestId:'limitEdit'+revision,expectedTaskRevision:revision,expectedKnowledgeRevision:revision-1,values:{...values,action:'Update '+revision}};
  const result=plan(r,command,{...actor,now:actor.now+revision});
  assert.equal(result.action,'commit','revision '+revision+': '+result.reason);
  r=result.room;
 }
 assert.equal(r.shared.knowledge[id].revision,500);
 assert.equal(r.shared.tasks[taskKey].revision,501);
 const later={...actor,now:actor.now+501};
 rejected(r,{...edit,requestId:'overLimit',expectedTaskRevision:501,expectedKnowledgeRevision:500,values:{...values,action:'Too many'}},later);
 const terminal={...remove,requestId:'limitUnlink',expectedTaskRevision:501,expectedKnowledgeRevision:500};
 const ended=commit(r,terminal,later).room;
 assert.equal(Object.hasOwn(ended.shared.knowledge,id),false);
 assert.equal(ended.shared.tasks[taskKey].knowledgeId,'');
 assert.equal(ended.shared.tasks[taskKey].revision,502);
 assert.equal(ended.operations.knowledgeTombstones[id].knowledgeRevision,501);
 assert.deepEqual(run(ended,terminal,later),{action:'replayed',taskKey,taskRevision:502,knowledgeId:id,knowledgeRevision:501});
 assert.deepEqual(run(ended),{action:'replayed',taskKey,taskRevision:2,knowledgeId:id,knowledgeRevision:1});
});

const {reviewStagedTaskKnowledgeEffects: reviewKnowledge}=await import('../security/staged-knowledge-lifecycle.mjs');
const reviewScope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
function reviewEffects(r,scope=reviewScope,overrides={}){
 assert.equal(typeof reviewKnowledge,'function','knowledge deletion preflight is missing');
 const before=structuredClone(r);
 const result=reviewKnowledge(r,{kind:'delete',requestId:'reviewDelete',taskKey,expectedRevision:r.shared.tasks[taskKey].revision,...overrides},scope);
 assert.deepEqual(r,before);
 return result;
}
test('knowledge deletion preflight projects only the live affected title and revision',()=>{
 const r=edited(),result=reviewEffects(r);
 assert.equal(result.status,'reviewed');
 assert.deepEqual(Object.keys(result).sort(),['evidenceDigest','knowledge','status']);
 assert.deepEqual(result.knowledge,[{id,title:'Guide',revision:2}]);
 assert.match(result.evidenceDigest,/^[0-9a-f]{64}$/);
 assert.equal(reviewEffects(r).evidenceDigest,result.evidenceDigest);
 assert.notEqual(reviewEffects(r,reviewScope,{requestId:'different'}).evidenceDigest,result.evidenceDigest);
 assert.equal(JSON.stringify(result).includes('Updated'),false);
});
test('preflight validates terminal history and projects only a later live knowledge',()=>{
 const r=removed(),historical=reviewEffects(r);
 assert.equal(historical.status,'reviewed');assert.deepEqual(historical.knowledge,[]);
 const recreated=commit(r,{...intent,requestId:'newKnowledge',expectedTaskRevision:4,values:{...values,title:'New guide'}},{...actor,now:remover.now+1});
 const result=reviewEffects(recreated.room);
 assert.equal(result.status,'reviewed');
 assert.deepEqual(result.knowledge,[{id:recreated.knowledgeId,title:'New guide',revision:1}]);
 assert.notEqual(result.evidenceDigest,historical.evidenceDigest);
 assert.equal(reviewEffects(fixture()).status,'reviewed');
});
test('preflight rejects stale revision, scope mismatch and revoked authority',()=>{
 const r=edited();
 for(const scope of [{...reviewScope,uid:'bob',role:'viewer',displayName:'Bob'},{...reviewScope,role:'admin'},{...reviewScope,displayName:'Other'},{...reviewScope,canWriteShared:false}])assert.deepEqual(reviewEffects(r,scope),{status:'forbidden'});
 assert.equal(reviewEffects(r,reviewScope,{expectedRevision:1}).status,'conflict');
 assert.equal(reviewEffects(r,{...reviewScope,roomId:'other'}).status,'conflict');
 const suspended=structuredClone(r);suspended.internal.identities.alice.suspendedAt=0;
 assert.deepEqual(reviewEffects(suspended),{status:'forbidden'});
});
test('preflight denies corrupted history, missing tombstones and orphan knowledge activity',()=>{
 for(const patch of [r=>delete r.operations.knowledgeTombstones[id],r=>r.operations.knowledgeTombstones[id].receiptDigest='0'.repeat(64),r=>r.shared.tasks[taskKey].history[1].author='Other',r=>{delete r.operations.knowledgeTombstones;delete r.operations.knowledgeWrites;},r=>r.operations.knowledgeWrites.admin.editA.taskKey='other']){
  const r=removed();patch(r);assert.deepEqual(reviewEffects(r),{status:'conflict'});
 }
});
test('preflight refuses unproven live records and residual references without disclosing them',()=>{
 for(const patch of [r=>delete r.operations.knowledgeWrites,r=>r.shared.knowledge[id].action='Changed',r=>r.personal.bob.reminders.other.note='Private '+id,r=>r.operations.unrelated[id]=true,r=>r.shared.tasks.legacy.knowledgeId=id]){
  const r=edited();patch(r);assert.deepEqual(reviewEffects(r),{status:'conflict'});
 }
 const r=removed();r.internal.hidden={url:'https://example.invalid/'+id};assert.deepEqual(reviewEffects(r),{status:'conflict'});
});
test('preflight rejects inconsistent ordering across separate knowledge lifecycles',()=>{
 const r=commit(removed(),{...intent,requestId:'newKnowledge',expectedTaskRevision:4},{...actor,now:remover.now+1}).room;
 const h=r.shared.tasks[taskKey].history;[h[3],h[4]]=[h[4],h[3]];
 assert.deepEqual(reviewEffects(r),{status:'conflict'});
});
test('preflight evidence binds selected body and historical receipts, not object key order',()=>{
 const original=commit().room;
 const alternative=commit(fixture(),{...intent,values:{...values,action:'Different'}}).room;
 assert.equal(original.shared.knowledge[id].revision,alternative.shared.knowledge[id].revision);
 assert.notEqual(reviewEffects(original).evidenceDigest,reviewEffects(alternative).evidenceDigest);
 const unlink={...remove,expectedTaskRevision:2,expectedKnowledgeRevision:1};
 const first=commit(original,unlink,remover).room,second=commit(alternative,unlink,remover).room;
 assert.notEqual(reviewEffects(first).evidenceDigest,reviewEffects(second).evidenceDigest);
 const reorder=value=>Array.isArray(value)?value.map(reorder):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).reverse().map(k=>[k,reorder(value[k])])):value;
 assert.deepEqual(reviewEffects(reorder(first)),reviewEffects(first));
});
test('preflight checks every historical chain beyond the former 50-chain cap and permits new creation',()=>{
 let r=fixture(),firstId;
 for(let i=1;i<=64;i++){
  const c=plan(r,{...intent,requestId:'cycleCreate'+i,expectedTaskRevision:2*i-1},{...actor,now:actor.now+2*i});
  assert.equal(c.action,'commit',c.reason);if(i===1)firstId=c.knowledgeId;
  const u=plan(c.room,{...remove,requestId:'cycleUnlink'+i,knowledgeId:c.knowledgeId,expectedTaskRevision:2*i,expectedKnowledgeRevision:1},{...actor,now:actor.now+2*i+1});
  assert.equal(u.action,'commit',u.reason);r=u.room;
  if(i===50)assert.deepEqual(reviewEffects(r),{status:'reviewed',knowledge:[],evidenceDigest:'3f4a79b45eae00be638220667ea13e59b685903612d95fe3c0b4fd1db0612743'});
 }
 const expected=reviewEffects(r);assert.equal(expected.status,'reviewed');assert.deepEqual(expected.knowledge,[]);
 const query={taskKey,expectedTaskRevision:129};
 assert.deepEqual(projectDetail(r,query,reviewScope),{status:'ok',detail:{taskKey,taskRevision:129,knowledge:null,actions:['create']}});
 const live=commit(r,{...intent,requestId:'after64',expectedTaskRevision:129},{...actor,now:actor.now+130});
 const reviewed=reviewEffects(live.room);assert.equal(reviewed.status,'reviewed');assert.deepEqual(reviewed.knowledge,[{id:live.knowledgeId,title:'Guide',revision:1}]);
 assert.notEqual(reviewed.evidenceDigest,expected.evidenceDigest);
 // Early and late receipts are all checked, including a collision in another task.
 for(const patch of [s=>s.operations.knowledgeWrites.alice.cycleCreate1.rowDigest='0'.repeat(64),s=>delete s.operations.knowledgeTombstones[firstId],s=>s.operations.knowledgeWrites.admin={unknown:{...s.operations.knowledgeWrites.alice.cycleCreate1,taskKey:'other',authorUid:'admin'}},s=>s.operations.knowledgeWrites.alice.cycleUnlink64.chainDigest='0'.repeat(64),s=>s.personal.bob.reminders.other.note='prefix '+firstId+' suffix',s=>s.personal.bob.reminders.other['prefix '+firstId]=true,s=>s.operations.knowledgeWrites.alice.cycleCreate1.extra=firstId,s=>s.shared.knowledge[live.knowledgeId].summary='Reference '+firstId]){
  const changed=structuredClone(live.room);patch(changed);assert.deepEqual(reviewEffects(changed),{status:'conflict'});
 }
 // A fully proven live record can itself contain a historical ID. The
 // historical scan must inspect it, not the simulated live-row removal.
 const referenced=commit(r,{...intent,requestId:'after64WithReference',expectedTaskRevision:129,values:{...values,summary:'Reference '+firstId}},{...actor,now:actor.now+130});
 assert.deepEqual(reviewEffects(referenced.room),{status:'conflict'});
 const reordered=JSON.parse(JSON.stringify(live.room));reordered.operations.knowledgeWrites.alice=Object.fromEntries(Object.entries(reordered.operations.knowledgeWrites.alice).reverse());
 assert.deepEqual(reviewEffects(reordered),reviewed);
});

const {prepareStagedTaskKnowledgeRemoval:prepareRemoval}=await import('../security/staged-knowledge-lifecycle.mjs');
const parentConfirmation='a'.repeat(64);
const parentNow=remover.now+100;
function prepareTaskRemoval(r,scope=reviewScope,changes={}){
 assert.equal(typeof prepareRemoval,'function','terminal knowledge preparation is missing');
 const command={kind:'delete',requestId:'reviewDelete',taskKey,expectedRevision:r.shared.tasks[taskKey].revision};
 const approval={now:parentNow,evidenceDigest:reviewEffects(r).evidenceDigest,confirmation:parentConfirmation,...changes};
 const snapshot=structuredClone(r),result=prepareRemoval(r,command,scope,approval);
 assert.deepEqual(r,snapshot);
 return result;
}
function preparedRemoval(r){const result=prepareTaskRemoval(r);assert.equal(result.action,'prepared',result.reason);return result;}
function finalizedTask(prepared){
 // Synthetic parent state only: actual task-planner integration is a separate gate.
 const r=structuredClone(prepared.room),a=prepared.archive,revision=a.taskRevision+1;
 delete r.shared.tasks[taskKey];
 r.operations.taskLifecycleTombstones={[taskKey]:revision};
 r.operations.taskKnowledgeArchives={[taskKey]:a};
 r.operations.taskLifecycleWrites.alice.reviewDelete={kind:'delete',taskKey,revision,digest:hash(['task-lifecycle-delete-review-v2','room-a','alice','reviewDelete',taskKey,a.expectedRevision,parentConfirmation]),authorUid:'alice',committedAt:parentNow,unlinkReceiptDigest:'b'.repeat(64),knowledgeArchiveDigest:prepared.archiveDigest};
 return r;
}
test('prepares live knowledge unlink and minimal archive for the parent without deleting the task',()=>{
 const r=edited();r.shared.tasks[taskKey].description='Task body must not be archived';
 r.shared.tasks[taskKey].history.push({id:'otherActivity',author:'Alice',text:'Private unrelated comment',createdAt:actor.now});
 const p=preparedRemoval(r),t=p.room.shared.tasks[taskKey],a=p.archive;
 assert.equal(t.revision,4);assert.equal(t.knowledgeId,'');assert.equal(Object.hasOwn(p.room.shared.knowledge,id),false);
 assert.equal(t.description,'Task body must not be archived');assert.deepEqual(t.history.slice(0,-1),r.shared.tasks[taskKey].history);
 assert.deepEqual(p.room.shared.schedules,r.shared.schedules);assert.deepEqual(p.room.personal,r.personal);
 assert.equal(Object.hasOwn(p.room.operations,'taskKnowledgeArchives'),false);
 assert.equal(a.expectedRevision,3);assert.equal(a.taskRevision,4);assert.equal(a.requestId,'reviewDelete');assert.equal(a.confirmation,parentConfirmation);
 assert.deepEqual(a.history.map(x=>x.text),['\u30bf\u30b9\u30af\u3092\u4f5c\u6210\u3057\u307e\u3057\u305f\u3002','\u30bf\u30b9\u30af\u3092\u30ca\u30ec\u30c3\u30b8\u5316\u3057\u307e\u3057\u305f\u3002','\u30ca\u30ec\u30c3\u30b8\u3092\u66f4\u65b0\u3057\u307e\u3057\u305f\u3002','\u30ca\u30ec\u30c3\u30b8\u5316\u3092\u89e3\u9664\u3057\u307e\u3057\u305f\u3002']);
 const serialized=JSON.stringify(a);for(const secret of ['Private unrelated comment','Task body must not be archived','Updated','Guide',id])assert.equal(serialized.includes(secret),false);
 assert.match(p.archiveDigest,/^[a-f0-9]{64}$/);
 const childId='knowledgeDelete_'+hash(['task-knowledge-unlink-v1','room-a','alice','reviewDelete',id]);
 assert.equal(p.room.operations.knowledgeWrites.alice[childId].kind,'unlink');
 const paths=p.allowedTaskReferencePaths.map(x=>JSON.stringify(x)).sort();
 assert.deepEqual(paths,[['operations','knowledgeWrites','alice','knowledgeA','taskKey'],['operations','knowledgeWrites','admin','editA','taskKey'],['operations','knowledgeWrites','alice',childId,'taskKey'],['operations','knowledgeTombstones',id,'taskKey']].map(x=>JSON.stringify(x)).sort());
});
test('historical-only preparation adds no child mutation and no-history task needs no archive',()=>{
 const r=removed(),p=preparedRemoval(r);assert.deepEqual(p.room,r);assert.equal(p.archive.taskRevision,4);assert.equal(p.archive.expectedRevision,4);
 assert.equal(p.archive.history.length,4);assert.equal(p.allowedTaskReferencePaths.length,4);
 const plain=fixture(),noHistory=preparedRemoval(plain);assert.deepEqual(noHistory.room,plain);assert.equal(noHistory.archive,null);assert.equal(noHistory.archiveDigest,null);assert.deepEqual(noHistory.allowedTaskReferencePaths,[]);
});
test('preparation fails closed on stale knowledge approval, revoked scope or invalid clock',()=>{
 const r=edited();for(const [scope,changes] of [[reviewScope,{evidenceDigest:'0'.repeat(64)}],[reviewScope,{confirmation:'wrong'}],[reviewScope,{now:1}],[{...reviewScope,canWriteShared:false},{}],[{...reviewScope,displayName:'Other'},{}]]){
  const result=prepareTaskRemoval(r,scope,changes);assert.equal(result.action,'deny');assert.equal(Object.hasOwn(result,'room'),false);
 }
 const conflict=structuredClone(r);conflict.personal.bob.reminders.other.knowledgeId=id;
 const result=prepareTaskRemoval(conflict);assert.equal(result.action,'deny');assert.equal(Object.hasOwn(result,'room'),false);
});
test('exact old knowledge commands replay after the parent task is deleted, without resurrection',()=>{
 const r=finalizedTask(preparedRemoval(removed()));
 assert.deepEqual(run(r),{action:'replayed',taskKey,taskRevision:2,knowledgeId:id,knowledgeRevision:1});
 assert.deepEqual(run(r,edit,admin),{action:'replayed',taskKey,taskRevision:3,knowledgeId:id,knowledgeRevision:2});
 assert.deepEqual(run(r,remove,remover),{action:'replayed',taskKey,taskRevision:4,knowledgeId:id,knowledgeRevision:3});
 assert.equal(Object.hasOwn(r.shared.tasks,taskKey),false);assert.equal(Object.hasOwn(r.shared.knowledge,id),false);
 rejected(r,{...intent,requestId:'newAfterDelete',expectedTaskRevision:5});rejected(r,{...edit,values:{...edit.values,action:'Forged'}},admin);
 const liveDeleted=finalizedTask(preparedRemoval(edited()));
 assert.deepEqual(run(liveDeleted),{action:'replayed',taskKey,taskRevision:2,knowledgeId:id,knowledgeRevision:1});
 assert.deepEqual(run(liveDeleted,edit,admin),{action:'replayed',taskKey,taskRevision:3,knowledgeId:id,knowledgeRevision:2});
});
test('archived replay refuses corrupted parent evidence, modified archive, live records, residual references and revoked authority',()=>{
 const original=finalizedTask(preparedRemoval(removed()));
 for(const patch of [r=>delete r.operations.taskKnowledgeArchives[taskKey],r=>r.operations.taskKnowledgeArchives[taskKey].history[1].author='Other',r=>r.operations.taskKnowledgeArchives[taskKey].confirmation='0'.repeat(64),r=>r.operations.taskLifecycleWrites.alice.reviewDelete.knowledgeArchiveDigest='0'.repeat(64),r=>r.operations.taskLifecycleWrites.alice.reviewDelete.digest='0'.repeat(64),r=>r.operations.taskLifecycleTombstones[taskKey]++,r=>r.operations.knowledgeWrites.admin.editA.rowDigest='0'.repeat(64),r=>r.shared.knowledge[id]=edited().shared.knowledge[id],r=>r.shared.knowledge.other.taskId=taskKey,r=>r.shared.tasks[taskKey]=removed().shared.tasks[taskKey],r=>r.personal.bob.reminders.other.note='Reference '+id,r=>r.internal.identities.alice.approved=false]){
  const r=structuredClone(original);patch(r);rejected(r);
 }
 rejected(original,intent,{...actor,roomId:'different'});rejected(original,intent,{...actor,uid:'bob'});
});
test('archive replay accepts reordered JSON object keys but not unrelated activity added to archive',()=>{
 const original=finalizedTask(preparedRemoval(removed()));
 const reorder=value=>Array.isArray(value)?value.map(reorder):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).reverse().map(k=>[k,reorder(value[k])])):value;
 assert.deepEqual(run(reorder(original)),{action:'replayed',taskKey,taskRevision:2,knowledgeId:id,knowledgeRevision:1});
 const r=structuredClone(original);r.operations.taskKnowledgeArchives[taskKey].history.push({id:'other',author:'Alice',text:'unrelated',createdAt:1});rejected(r);
});
test('preparation rejects parent request ID collision and archives already present on a live task',()=>{
 const r=edited();r.operations.taskLifecycleWrites.alice.reviewDelete={kind:'status',taskKey,revision:2,digest:'c'.repeat(64),authorUid:'alice',committedAt:actor.now};
 const result=prepareTaskRemoval(r);assert.equal(result.action,'deny');assert.equal(Object.hasOwn(result,'room'),false);
 const live=edited();live.operations.taskKnowledgeArchives={[taskKey]:{version:1}};
 rejected(live,edit,admin);assert.equal(prepareTaskRemoval(live).action,'deny');
});
test('terminal archive cannot claim the wrong parent-child revision relation even with recomputed checksums',()=>{
 const r=finalizedTask(preparedRemoval(edited())),a=r.operations.taskKnowledgeArchives[taskKey],p=r.operations.taskLifecycleWrites.alice.reviewDelete;
 a.expectedRevision=a.taskRevision; // Pretend the actual parent child unlink was historical only.
 p.digest=hash(['task-lifecycle-delete-review-v2','room-a','alice','reviewDelete',taskKey,a.expectedRevision,a.confirmation]);
 p.knowledgeArchiveDigest=hash(['task-knowledge-archive-v1','room-a',taskKey,a.version,a.authorUid,a.requestId,a.expectedRevision,a.taskRevision,a.committedAt,a.confirmation,a.history.map(h=>Object.keys(h).sort().map(k=>[k,h[k]])),a.chainDigest]);
 rejected(r);
});
