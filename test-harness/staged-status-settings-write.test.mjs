import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('../security/staged-status-settings-write.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.message.includes('staged-status-settings-write.mjs'))return {};throw e;});
const done='\u5b8c\u4e86',a='Waiting A',b='Review A',c='New label';
const actor={uid:'alice',now:1796263200000};
const initial=()=>({access:{members:{alice:'editor',bob:'viewer',admin:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Same'},bob:{approved:true,displayName:'Same'},admin:{approved:true,displayName:'Admin'}},meta:{statuses:['Global',done],statusesByUser:{Same:[a,done]}}},shared:{tasks:{taskA:{status:a,revision:1},taskB:{status:'Peer',revision:2}},schedules:{s:{relatedTaskId:'taskA'}}},personal:{alice:{statusSettings:{ownerUid:'alice',statuses:[a,b,done]},todos:{t:{text:'Keep'}}},bob:{statusSettings:{ownerUid:'bob',statuses:['Peer',done]}}},operations:{unrelated:{keep:true}}});
const add=(patch={})=>({kind:'add',requestId:'addA',baseline:[a,b,done],status:c,...patch});
const reorder=(patch={})=>({kind:'reorder',requestId:'reorderA',baseline:[a,b,done],statuses:[b,a,done],...patch});
const plan=(room,command,context=actor)=>{assert.equal(typeof api.planPersonalStatusSettingsWrite,'function','missing status-settings write planner');const before=structuredClone(room),copy=structuredClone(command);const result=api.planPersonalStatusSettingsWrite(room,command,context);assert.deepEqual(room,before);assert.deepEqual(command,copy);return result;};
const deny=(room,command,reason,context=actor)=>assert.deepEqual(plan(room,command,context),{action:'deny',reason});
const commit=(room,command,context=actor)=>{const result=plan(room,command,context);assert.equal(result.action,'commit',result.reason);return result.room;};
test('add appends exactly one custom label without touching any other task, user or archived settings',()=>{
 const room=initial(),next=commit(room,add());
 assert.deepEqual(next.personal.alice.statusSettings,{ownerUid:'alice',statuses:[a,b,done,c]});
 assert.deepEqual(next.personal.alice.todos,room.personal.alice.todos);assert.deepEqual(next.personal.bob,room.personal.bob);
 assert.deepEqual(next.shared,room.shared);assert.deepEqual(next.internal,room.internal);assert.deepEqual(next.access,room.access);assert.deepEqual(next.operations.unrelated,room.operations.unrelated);
 const receipt=next.operations.personalStatusSettingsWrites.alice.addA;assert.deepEqual(Object.keys(receipt).sort(),['authorUid','committedAt','digest','kind']);assert.equal(receipt.authorUid,'alice');assert.equal(receipt.committedAt,actor.now);assert.match(receipt.digest,/^[0-9a-f]{64}$/);assert.equal(JSON.stringify(receipt).includes(c),false);
});
test('reorder preserves exact names including completion and never rewrites shared tasks',()=>{
 const room=initial(),next=commit(room,reorder({statuses:[done,b,a]}));assert.deepEqual(next.personal.alice.statusSettings.statuses,[done,b,a]);assert.deepEqual(next.shared,room.shared);assert.deepEqual(next.internal,room.internal);
});
test('viewer may edit only own preferences and cannot target another UID',()=>{
 const room=initial(),next=commit(room,add({baseline:['Peer',done]}),{...actor,uid:'bob'});assert.deepEqual(next.personal.bob.statusSettings.statuses,['Peer',done,c]);assert.deepEqual(next.personal.alice,room.personal.alice);assert.deepEqual(next.shared,room.shared);
 for(const patch of [{uid:'alice'},{ownerUid:'alice'},{roomId:'other'}])deny(room,add(patch),'invalid-intent',{...actor,uid:'bob'});
});
test('unapproved, suspended and missing membership cannot mutate or replay',()=>{
 const room=commit(initial(),add());for(const mutate of [r=>{r.internal.identities.alice.approved=false;},r=>{r.internal.identities.alice.suspendedAt=0;},r=>{r.internal.identities.alice.suspendedByUid='admin';},r=>{delete r.access.members.alice;},r=>{r.access.members.alice='owner';}]){const copy=structuredClone(room);mutate(copy);deny(copy,add(),'not-authorized');}
});
test('missing or corrupt settings are not silently repaired or assigned a legacy fallback',()=>{
 for(const raw of [null,[],{}, {ownerUid:'bob',statuses:[a,b,done]}, {ownerUid:'alice',statuses:[a,b]}, {ownerUid:'alice',statuses:[a,b,done],extra:true}]){const room=initial();room.personal.alice.statusSettings=raw;assert.equal(plan(room,add()).action,'deny');}
 const room=initial();delete room.personal.alice.statusSettings;deny(room,add(),'unreviewed-settings');
});
test('new labels must be canonical nonduplicate custom states and bounded',()=>{
 for(const value of [a,'waiting a','Waiting  A',done,'\u5b8c \u4e86','\u5bfe\u5fdc\u4e2d',' x','\uff21','x\n','A\u202eB','\ud800','x'.repeat(21),null])assert.equal(plan(initial(),add({status:value})).action,'deny',JSON.stringify(value));
 const room=initial(),full=[done,...Array.from({length:499},(_,i)=>'Label '+i)];room.personal.alice.statusSettings.statuses=full;deny(room,add({baseline:full}),'invalid-intent');
});
test('reorder is a permutation only, not rename, removal, duplicate or insertion',()=>{
 for(const statuses of [[a,done],[a,b,c,done],[a,c,done],[a,b,b,done],[a,b]])deny(initial(),reorder({statuses}),'invalid-intent');
 deny(initial(),reorder({statuses:[a,b,done]}),'no-change');
 deny(initial(),{...add(),kind:'rename'},'invalid-intent');deny(initial(),{...add(),kind:'delete'},'invalid-intent');
});
test('exact ordered baseline prevents a lost concurrent addition or reorder',()=>{
 const room=commit(initial(),add());deny(room,add({requestId:'second',status:'Other'}),'stale-settings');deny(room,reorder(),'stale-settings');
 const moved=commit(initial(),reorder());deny(moved,add(),'stale-settings');
});
test('historical replay never restores an old list or accepts changed payload',()=>{
 const command=add(),first=commit(initial(),command),second=commit(first,reorder({baseline:[a,b,done,c],statuses:[c,b,a,done]}));
 assert.deepEqual(plan(second,command),{action:'replayed'});deny(second,add({status:'Different'}),'request-id-reused');
 const bad=structuredClone(second);bad.operations.personalStatusSettingsWrites.alice.addA.authorUid='bob';deny(bad,command,'request-id-reused');
});
test('room capacity and malformed receipt ledgers fail closed',()=>{
 const room=initial();room.extension='x'.repeat(2097152);deny(room,add(),'unreviewed-room');
 const bad=initial();bad.operations.personalStatusSettingsWrites=[];deny(bad,add(),'room-unavailable');
});
test('the existing read and transition contracts consume the changed list without borrowing peer choices',async()=>{
 const {projectOwnStatusSettings}=await import('../security/legacy-status-settings.mjs');
 const {reviewStagedTaskStatusTransition}=await import('../security/staged-task-status-transition.mjs');
 const room=initial(),next=commit(room,add());
 assert.equal(reviewStagedTaskStatusTransition(room,'alice',a,c),'unreviewed-status');
 assert.equal(reviewStagedTaskStatusTransition(next,'alice',a,c),null);
 assert.equal(reviewStagedTaskStatusTransition(next,'bob','Peer',c),'unreviewed-status');
 assert.deepEqual(projectOwnStatusSettings(next.personal.alice.statusSettings,'alice'),{statuses:[a,b,done,c]});
 const moved=commit(next,reorder({baseline:[a,b,done,c],statuses:[c,done,b,a]}));
 assert.deepEqual(projectOwnStatusSettings(moved.personal.alice.statusSettings,'alice'),{statuses:[c,done,b,a]});
 assert.equal(reviewStagedTaskStatusTransition(moved,'alice',a,c),null);
 assert.equal(reviewStagedTaskStatusTransition(moved,'bob','Peer',c),'unreviewed-status');
});
test('same request ID is scoped by UID even when display names match',()=>{
 const one=commit(initial(),add()),two=commit(one,add({baseline:['Peer',done],status:'Bob extra'}),{...actor,uid:'bob'});
 assert.deepEqual(two.personal.alice.statusSettings.statuses,[a,b,done,c]);assert.deepEqual(two.personal.bob.statusSettings.statuses,['Peer',done,'Bob extra']);
 assert.deepEqual(plan(two,add()),{action:'replayed'});assert.deepEqual(plan(two,add({baseline:['Peer',done],status:'Bob extra'}),{...actor,uid:'bob'}),{action:'replayed'});
});
