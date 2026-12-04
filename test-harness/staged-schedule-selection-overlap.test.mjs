import test from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../security/staged-schedule-write.mjs';
const old={id:'old',title:'Existing meeting',startAt:'2026-12-04T00:00:00.000Z',endAt:'2026-12-04T01:00:00.000Z',assignee:'Alice',category:'Meeting',location:'Room A',memo:'Memo',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',revision:4,createdBy:'Alice',createdAt:1000,updatedAt:1000};
const meta={users:['Alice','Bob'],categories:['Meeting','Other'],roomName:'System Team',privateSettings:{keep:true}};
const room=()=>({access:{members:{alice:'editor',bob:'admin',viewer:'viewer'}},internal:{meta:structuredClone(meta),identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},viewer:{approved:true,displayName:'Viewer'}}},shared:{schedules:{old:structuredClone(old)},tasks:{t:{title:'Keep'}}},personal:{alice:{todos:{a:{text:'Keep'}}}},operations:{other:{keep:true}}});
const create={kind:'create',requestId:'create1',title:'New meeting',startAt:'2026-12-04T00:30:00.000Z',endAt:'2026-12-04T01:30:00.000Z',location:'Room B',memo:'Agenda'};
const unchanged={title:old.title,startAt:old.startAt,endAt:old.endAt,location:old.location,memo:old.memo};
const update={kind:'update',requestId:'edit1',scheduleId:'old',expectedRevision:4,...unchanged};
const candidate={id:'formalSchedule_c64e6389c53df4344f2f0f58dc6c65f7437696555417834390013559c9fc95a0',revision:1,title:create.title,startAt:create.startAt,endAt:create.endAt,location:create.location,memo:create.memo,assignee:'Alice',category:'\u305d\u306e\u4ed6'};
const plan=(r,i,uid='alice')=>mod.planStagedScheduleWrite(r,i,{uid,now:2000});
const deny=(r,i,reason,uid)=>{const before=structuredClone(r);assert.deepEqual(plan(r,i,uid),{action:'deny',reason});assert.deepEqual(r,before);};
const options=m=>{assert.equal(typeof mod.projectStagedScheduleOptions,'function','schedule option projection missing');return mod.projectStagedScheduleOptions(m);};
const review=(r,c=candidate)=>{assert.equal(typeof mod.reviewStagedScheduleOverlap,'function','overlap review missing');return mod.reviewStagedScheduleOverlap(r.shared.schedules,c);};
test('option projection uses configured legacy labels, shared room name and ordering only',()=>{
 assert.deepEqual(options(meta),{assignees:['SystemTeam','Alice','Bob'],categories:['Meeting','Other']});
 assert.deepEqual(options({...meta,roomName:'ALICE'}),{assignees:['Alice','Bob'],categories:['Meeting','Other']});
 assert.deepEqual(options({...meta,roomName:''}),{assignees:['Alice','Bob'],categories:['Meeting','Other']});
});
test('missing, malformed, normalized-ambiguous or oversized option lists fail closed',()=>{
 for(const m of [null,{}, {...meta,users:['Alice','alice']},{...meta,users:['Alice',' Alice']},{...meta,users:['A\u0000']},{...meta,categories:['Meeting','meeting']},{...meta,categories:[' Meeting']},{...meta,users:[]},{...meta,users:{0:'Alice'}},{...meta,categories:[]},{...meta,roomName:123},{...meta,users:Array.from({length:501},(_,i)=>'U'+i)}])assert.equal(options(m),null,JSON.stringify(m));
});
test('selected assignment derives only from current room settings while creator remains verified actor',()=>{
 const r=room(),command={...create,assignment:{assignee:'Bob',category:'Meeting'}},result=plan(r,command);assert.equal(result.action,'commit');
 const saved=result.room.shared.schedules[candidate.id];assert.equal(saved.assignee,'Bob');assert.equal(saved.category,'Meeting');assert.equal(saved.createdBy,'Alice');assert.equal(saved.updatedBy,'Alice');
 assert.deepEqual(result.room.internal,r.internal);assert.deepEqual(result.room.personal,r.personal);assert.deepEqual(result.room.shared.tasks,r.shared.tasks);
 assert.equal(plan(room(),{...command,assignment:{assignee:'SystemTeam',category:'Other'}}).action,'commit');
});
test('assignment only edit preserves legacy metadata and validates changed labels without changing author',()=>{
 const r=room();r.shared.schedules.old.category='Retired';r.shared.schedules.old.extension={keep:true};
 const result=plan(r,{...update,assignment:{assignee:'Bob',category:'Retired'}});assert.equal(result.action,'commit');const saved=result.room.shared.schedules.old;
 assert.equal(saved.assignee,'Bob');assert.equal(saved.category,'Retired');assert.equal(saved.updatedBy,'Alice');assert.deepEqual(saved.extension,{keep:true});assert.ok(saved.lastChange.details.includes('\u62c5\u5f53\u5909\u66f4'));
 const category=plan(room(),{...update,assignment:{assignee:'Alice',category:'Other'}});assert.equal(category.action,'commit');assert.ok(category.room.shared.schedules.old.lastChange.details.includes('\u5206\u985e\u5909\u66f4'));
});
test('forged, missing, changed settings and viewer assignment requests cannot mutate room',()=>{
 const command={...create,assignment:{assignee:'Bob',category:'Meeting'}};
 const r=room();deny(r,{...command,assignment:{assignee:'Unknown',category:'Meeting'}},'unreviewed-assignment');deny(r,{...command,assignment:{assignee:'Bob',category:'Fake'}},'unreviewed-assignment');deny(r,{...command,assignment:{assignee:'Bob',category:'Meeting',uid:'bob'}},'invalid-intent');
 const missing=room();delete missing.internal.meta;deny(missing,command,'unreviewed-assignment');const removed=room();removed.internal.meta.users=['Alice'];deny(removed,command,'unreviewed-assignment');deny(r,command,'not-authorized','viewer');
 deny(r,{kind:'delete',requestId:'del1',scheduleId:'old',expectedRevision:4,assignment:command.assignment},'invalid-intent');
});
test('overlap review returns exact sorted conflict summary and allows only a matching approval',()=>{
 const r=room();r.shared.schedules.z={...old,id:'z',title:'Second meeting',revision:7};
 const result=review(r);assert.equal(result.status,'overlap');assert.match(result.confirmation,/^[0-9a-f]{64}$/);
 assert.deepEqual(result.conflicts,[{id:'old',revision:4,title:old.title,startAt:old.startAt,endAt:old.endAt,assignee:'Alice'},{id:'z',revision:7,title:'Second meeting',startAt:old.startAt,endAt:old.endAt,assignee:'Alice'}]);
 assert.equal(review({shared:{schedules:{z:r.shared.schedules.z,old:r.shared.schedules.old}}}).confirmation,result.confirmation);
 deny(r,create,'overlap-unreviewed');deny(r,{...create,overlapApproval:'0'.repeat(64)},'overlap-unreviewed');
 const saved=plan(r,{...create,overlapApproval:result.confirmation});assert.equal(saved.action,'commit');assert.equal(saved.room.shared.schedules[candidate.id].revision,1);assert.deepEqual(r.shared.schedules.old,old);
});
test('approval expires on changed candidate, conflict membership, revision, title or interval',()=>{
 const r=room(),approval=review(r).confirmation,command={...create,overlapApproval:approval};
 for(const patch of [{title:'Other'},{memo:'Other'},{requestId:'create2'},{endAt:'2026-12-04T01:45:00.000Z'}])deny(r,{...command,...patch},'overlap-unreviewed');
 for(const patch of [{revision:5},{title:'Changed'},{endAt:'2026-12-04T00:55:00.000Z'}]){const next=room();Object.assign(next.shared.schedules.old,patch);deny(next,command,'overlap-unreviewed');}
 const added=room();added.shared.schedules.peer={...old,id:'peer'};deny(added,command,'overlap-unreviewed');
 const removed=room();delete removed.shared.schedules.old;deny(removed,command,'overlap-unreviewed');
});
test('assignment change rechecks overlaps, even when dates are unchanged',()=>{
 const r=room();r.shared.schedules.peer={...old,id:'peer',assignee:'Bob'};
 const command={...update,assignment:{assignee:'Bob',category:'Meeting'}};deny(r,command,'overlap-unreviewed');
 const after={...old,revision:5,assignee:'Bob'};const approval=review(r,after).confirmation;assert.equal(plan(r,{...command,overlapApproval:approval}).action,'commit');
});
test('unknown relevant peers cannot be approved; adjacent intervals and other assignees do not conflict',()=>{
 for(const patch of [{revision:undefined},{title:''},{startAt:'bad'},{assignee:undefined}]){const r=room();Object.assign(r.shared.schedules.old,patch);assert.equal(review(r).status,'unreviewed');deny(r,{...create,overlapApproval:'0'.repeat(64)},'unreviewed-overlap');}
 const r=room();assert.deepEqual(review(r,{...candidate,startAt:old.endAt}),{status:'clear',conflicts:[]});assert.deepEqual(review(r,{...candidate,assignee:'Bob'}),{status:'clear',conflicts:[]});
 deny(r,{...create,startAt:old.endAt,overlapApproval:'0'.repeat(64)},'overlap-unreviewed');
});
test('new operation receipts bind approval and selection yet replay after configuration changes',()=>{
 const r=room(),command={...create,assignment:{assignee:'Bob',category:'Meeting'}},made=plan(r,command);assert.equal(made.action,'commit');
 made.room.internal.meta.users=['Alice'];assert.deepEqual(plan(made.room,command),{action:'replayed',scheduleId:candidate.id,revision:1});
 deny(made.room,{...command,assignment:{assignee:'Alice',category:'Meeting'}},'request-id-reused');deny(made.room,create,'request-id-reused');
 const approved={...create,overlapApproval:review(r).confirmation},overlapMade=plan(r,approved);assert.equal(overlapMade.action,'commit');overlapMade.room.shared.schedules.old.revision++;
 assert.deepEqual(plan(overlapMade.room,approved),{action:'replayed',scheduleId:candidate.id,revision:1});deny(overlapMade.room,{...approved,overlapApproval:'0'.repeat(64)},'request-id-reused');
});
