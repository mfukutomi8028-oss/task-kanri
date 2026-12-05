import test from 'node:test';
import assert from 'node:assert/strict';
import {validPersonalStatusSettingsIntent} from '../security/staged-status-settings-contract.mjs';
import {planPersonalStatusSettingsWrite} from '../security/staged-status-settings-write.mjs';
const api=await import('../security/staged-shared-status-review.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.message.includes('staged-shared-status-review.mjs'))return {};throw e;});
const done='\u5b8c\u4e86',open='\u672a\u7740\u624b',old='Waiting A',replacement='Review A',base=[open,old,'Other A',done];
const actor={uid:'alice',roomId:'room-a'};
const row=(status=old,revision=1)=>({title:'Synthetic',description:'Keep body',status,revision,recurrence:'none',completedAt:0,completedMemo:'',history:[{text:'Preserve prior history'}]});
const initial=()=>({access:{members:{alice:'editor',bob:'viewer',admin:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},admin:{approved:true,displayName:'Admin'}},meta:{statuses:[old,done]}},shared:{tasks:{z:row(old,3),a:row(old,1),other:row(open)},schedules:{s:{relatedTaskId:'a'}},knowledge:{k:{taskId:'other',title:'Historical discussion'}},taskStarts:{a:{date:'2026-12-03'}}},personal:{alice:{statusSettings:{ownerUid:'alice',statuses:[...base]}},bob:{statusSettings:{ownerUid:'bob',statuses:[old,done]}},admin:{statusSettings:{ownerUid:'admin',statuses:[...base]}}},operations:{unrelated:{keep:true}}});
const rename=(patch={})=>({kind:'rename-shared',requestId:'renameA',baseline:[...base],status:old,nextStatus:replacement,...patch});
const remove=(patch={})=>({kind:'delete-shared',requestId:'deleteA',baseline:[...base],status:old,replacementStatus:'Other A',...patch});
function review(room,intent=rename(),context=actor){assert.equal(typeof api.reviewStagedSharedStatusRetirement,'function','missing shared status review');const before=structuredClone(room),command=structuredClone(intent);const result=api.reviewStagedSharedStatusRetirement(room,intent,context);assert.deepEqual(room,before);assert.deepEqual(intent,command);return result;}
function ready(room,intent=rename(),context=actor){const r=review(room,intent,context);assert.equal(r.status,'ready',JSON.stringify(r));assert.match(r.confirmation,/^[0-9a-f]{64}$/);return r;}
function blocked(room,intent,reason,context=actor){assert.deepEqual(review(room,intent,context),{status:reason});}
function verify(room,intent,confirmation,context=actor){assert.equal(typeof api.verifyStagedSharedStatusReview,'function','missing current review verification');return api.verifyStagedSharedStatusReview(room,intent,context,confirmation);}
test('exact used rename reviews all target keys and revisions without changing settings, tasks or history',()=>{
 const room=initial(),r=ready(room);assert.deepEqual(r,{status:'ready',count:2,targetStatus:replacement,affected:[{taskKey:'a',expectedRevision:1},{taskKey:'z',expectedRevision:3}],confirmation:r.confirmation});assert.equal(verify(room,rename(),r.confirmation),true);
 assert.equal(validPersonalStatusSettingsIntent(rename()),false);const {kind,...rest}=rename();assert.deepEqual(planPersonalStatusSettingsWrite(room,{...rest,kind:'rename'},{uid:'alice',now:1796428800000}),{action:'deny',reason:'shared-status-in-use'});
});
test('delete requires an explicit existing noncompleted replacement, not a silent fallback',()=>{
 const room=initial();assert.equal(ready(room,remove()).targetStatus,'Other A');assert.equal(ready(room,remove({replacementStatus:open})).targetStatus,open);
 for(const value of [undefined,done,'\u5b8c \u4e86',old,'waiting a','Peer status',''])blocked(room,remove({replacementStatus:value}),'invalid-request');
});
test('viewers, unapproved identities, suspended identities and invalid scope cannot receive impact evidence',()=>{
 const room=initial();blocked(room,rename({baseline:[old,done]}),'forbidden',{...actor,uid:'bob'});blocked(room,rename(),'forbidden',{...actor,uid:'unknown'});blocked(room,rename(),'invalid-request',{uid:'alice'});
 for(const change of [r=>{r.internal.identities.alice.approved=false;},r=>{r.internal.identities.alice.suspendedAt=0;},r=>{r.access.members.alice='viewer';}]){const copy=initial();change(copy);blocked(copy,rename(),'forbidden');}
 assert.equal(ready(room,rename(),{...actor,uid:'admin'}).count,2);
});
test('review requires exact current owned list and protects all defaults and exact command shape',()=>{
 const room=initial();blocked(room,rename({baseline:[old,open,'Other A',done]}),'conflict');
 for(const command of [rename({status:open}),remove({status:done}),rename({nextStatus:done}),rename({nextStatus:'waiting a'}),rename({nextStatus:'Other A'}),rename({force:true}),rename({uid:'bob'}),remove({tasks:['a']}),rename({requestId:'../bad'})])blocked(room,command,'invalid-request');
 delete room.personal.alice.statusSettings;blocked(room,rename(),'conflict');
});
test('normalized aliases, shared extension references and unknown task shapes block all rather than partially migrating',()=>{
 for(const change of [r=>{r.shared.tasks.alias=row('waiting a');},r=>{r.shared.schedules.s.statusFilter=old;},r=>{r.shared.extension={[old]:true};},r=>{r.shared.tasks.broken={title:'No status'};}]){const room=initial();change(room);blocked(room,rename(),'unreviewed');}
 const empty=initial();empty.shared.tasks={other:row(open)};blocked(empty,rename(),'not-in-use');
});
test('recurrence, incoming links, invalid revisions, completion metadata and activity shape block an entire review',()=>{
 for(const patch of [{recurrence:'monthly'},{recurringParentId:'parent'},{nextRecurringTaskId:'child'},{revision:Number.MAX_SAFE_INTEGER},{revision:1.5},{completedAt:1},{completedMemo:'Old completion'},{history:{old:'Legacy'}},{comments:{old:'Legacy'}},{id:'wrong'}]){const room=initial();Object.assign(room.shared.tasks.z,patch);blocked(room,rename(),'unreviewed');}
 const room=initial();room.shared.tasks.other.nextRecurringTaskId='z';blocked(room,rename(),'unreviewed');
});
test('knowledge and tombstone references block all even when the current source looks ordinary',()=>{
 for(const change of [r=>{r.shared.tasks.z.knowledgeId='k';},r=>{r.shared.knowledge.k.taskId='z';},r=>{r.operations.knowledgeWrites={alice:{op:{taskKey:'z'}}};},r=>{r.operations.taskKnowledgeArchives={z:{keep:true}};},r=>{r.operations.taskLifecycleTombstones={z:4};},r=>{r.operations.knowledgeTombstones=[];}]){const room=initial();change(room);blocked(room,rename(),'unreviewed');}
});
test('confirmation invalidates on exact revision, same-revision content, new matching task, settings or authority change',()=>{
 const room=initial(),confirmation=ready(room).confirmation;
 for(const change of [r=>{r.shared.tasks.a.revision++;},r=>{r.shared.tasks.a.title='Changed';},r=>{r.shared.tasks.new=row();},r=>{r.shared.schedules.s.title='Changed';},r=>{r.personal.alice.statusSettings.statuses.reverse();},r=>{r.access.members.alice='viewer';},r=>{r.personal.bob.statusSettings.statuses.push('Other B');}]){const copy=initial();change(copy);assert.equal(verify(copy,rename(),confirmation),false);}
 for(const command of [rename({requestId:'other'}),rename({nextStatus:'Different'}),remove()])assert.equal(verify(room,command,confirmation),false);
 assert.equal(verify(room,rename(),confirmation,{...actor,roomId:'room-b'}),false);assert.equal(verify(room,rename(),confirmation,{...actor,uid:'admin'}),false);assert.equal(verify(room,rename(),'bad'),false);
});
test('canonical key ordering has no effect on confirmation but array ordering remains significant',()=>{
 const reverse=value=>Array.isArray(value)?value.map(reverse):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).reverse().map(([key,child])=>[key,reverse(child)])):value;
 const room=initial(),confirmation=ready(room).confirmation;assert.equal(ready(reverse(room),reverse(rename())).confirmation,confirmation);assert.equal(verify(reverse(room),rename(),confirmation),true);
});
test('full scan includes tasks outside visible 500 and rejects bulk above 50 without partial target list',()=>{
 const room=initial();room.shared.tasks=Object.fromEntries(Array.from({length:501},(_,i)=>['task-'+String(i).padStart(3,'0'),row(i===500?old:open)]));
 assert.deepEqual(ready(room).affected,[{taskKey:'task-500',expectedRevision:1}]);room.shared.tasks=Object.fromEntries(Array.from({length:51},(_,i)=>['t'+i,row()]));blocked(room,rename(),'over-limit');
 const boundary=initial();boundary.shared.tasks=Object.fromEntries(Array.from({length:50},(_,i)=>['t'+i,row()]));assert.equal(ready(boundary).count,50);
 const huge=initial();huge.extension='x'.repeat(2097152);blocked(huge,rename(),'unreviewed');
});
