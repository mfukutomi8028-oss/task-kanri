import test from 'node:test';
import assert from 'node:assert/strict';
import * as planner from '../security/staged-personal-sticky-write.mjs';

const groups=['content','appearance','layout','mobile'];
const actor={uid:'alice',roomId:'room-a',now:2000};
const versions={content:1,appearance:1,layout:1,mobile:1};
const note=(id='old',uid='alice',roomId='room-a',order=1024)=>({schemaVersion:1,id,ownerUid:uid,roomId,createdAt:1000,updatedAt:1000,
  content:{revision:1,text:'Hello',updatedAt:1000,format:{revision:1,runs:[{start:0,end:5,flags:1,color:'red'}]}},
  appearance:{revision:1,color:'lemon',updatedAt:1000},layout:{revision:1,x:24,y:24,width:280,height:220,zIndex:1,page:2,updatedAt:1000},
  mobile:{revision:1,order,updatedAt:1000},unknown:{keep:true}});
const fixture=()=>({access:{members:{alice:'viewer',bob:'admin'}},internal:{identities:{alice:{approved:true},bob:{approved:true}}},shared:{tasks:{a:{title:'Keep'}}},personal:{alice:{stickyNotes:{old:note()},todos:{todo:{text:'Keep'}}},bob:{stickyNotes:{foreign:note('foreign','bob')}}}});
const create={kind:'create',requestId:'createA',page:2};
const update=(field,values,extras={})=>({kind:'update',requestId:'updateA',noteId:'old',field,expectedRevision:1,values,...extras});
const remove={kind:'delete',requestId:'deleteA',noteId:'old',expectedRevisions:versions};
const run=(room,intent,who=actor)=>{assert.equal(typeof planner.planPersonalStickyWrite,'function','formal sticky planner not implemented');return planner.planPersonalStickyWrite(room,intent,who);};
const notes=result=>result.room.personal.alice.stickyNotes;

test('approved viewer creates only their own blank note on the selected page',()=>{
  const room=fixture(),before=structuredClone(room),r=run(room,create);assert.equal(r.action,'commit');
  const n=notes(r)[r.noteId];assert.equal(n.ownerUid,'alice');assert.equal(n.roomId,'room-a');assert.equal(n.id,r.noteId);assert.equal(n.content.text,'');assert.equal(n.layout.page,2);assert.equal(n.layout.x,328);assert.equal(n.layout.y,24);assert.equal(n.appearance.color,'lemon');assert.deepEqual(groups.map(k=>n[k].revision),[1,1,1,1]);
  assert.deepEqual(notes(r).old,room.personal.alice.stickyNotes.old);assert.deepEqual(r.room.personal.bob,before.personal.bob);assert.deepEqual(r.room.personal.alice.todos,before.personal.alice.todos);assert.deepEqual(r.room.shared,before.shared);assert.deepEqual(room,before);
});
test('new note cap and owner mismatch in existing collection fail without deleting anything',()=>{
  const room=fixture();room.personal.alice.stickyNotes=Object.fromEntries(Array.from({length:200},(_,i)=>['n'+i,note('n'+i)]));const before=structuredClone(room);assert.deepEqual(run(room,create),{action:'deny',reason:'limit-reached'});assert.deepEqual(room,before);
  const mixed=fixture();mixed.personal.alice.stickyNotes.old.ownerUid='bob';assert.equal(run(mixed,create).action,'deny');
});
test('layout and content updates from separate devices preserve each other and formatting',()=>{
  const room=fixture();const layout=run(room,update('layout',{x:300,page:3},{requestId:'layoutA'}));assert.equal(layout.action,'commit');assert.deepEqual(notes(layout).old.content,room.personal.alice.stickyNotes.old.content);
  const body=run(layout.room,update('content',{text:'Hello!',format:{text:'Hello!',runs:[{start:0,end:5,flags:3,color:'blue',size:'large'}]}}));assert.equal(body.action,'commit');assert.equal(notes(body).old.layout.page,3);assert.equal(notes(body).old.layout.x,300);assert.equal(notes(body).old.content.revision,2);assert.deepEqual(notes(body).old.content.format,{revision:2,runs:[{start:0,end:5,flags:3,color:'blue',size:'large'}]});assert.deepEqual(notes(body).old.unknown,{keep:true});assert.equal(notes(body).old.appearance.revision,1);
});
test('color and mobile order updates leave desktop and content revisions intact',()=>{
  const room=fixture(),color=run(room,update('appearance',{color:'mint'}));assert.equal(color.action,'commit');assert.equal(notes(color).old.appearance.color,'mint');const moved=run(color.room,update('mobile',{order:4096},{requestId:'mobileA'}));assert.equal(moved.action,'commit');assert.equal(notes(moved).old.mobile.order,4096);assert.deepEqual(notes(moved).old.content,room.personal.alice.stickyNotes.old.content);assert.deepEqual(notes(moved).old.layout,room.personal.alice.stickyNotes.old.layout);
});
test('mobile move uses latest own same-page ordering and refuses stale page revision',()=>{
  const room=fixture();room.personal.alice.stickyNotes.second=note('second','alice','room-a',2048);const move={kind:'move',requestId:'moveA',noteId:'second',expectedRevision:1,expectedLayoutRevision:1,direction:'up'};const r=run(room,move);assert.equal(r.action,'commit');assert.equal(notes(r).second.mobile.order,1023);assert.deepEqual(notes(r).second.layout,room.personal.alice.stickyNotes.second.layout);assert.deepEqual(notes(r).old,room.personal.alice.stickyNotes.old);assert.equal(run(room,{...move,expectedLayoutRevision:0}).action,'deny');
});
test('deletion compares all four revisions and keeps an ID tombstone',()=>{
  const room=fixture(),layout=run(room,update('layout',{x:300}));assert.equal(run(layout.room,remove).action,'deny');const r=run(layout.room,{...remove,expectedRevisions:{...versions,layout:2}});assert.equal(r.action,'commit');assert.equal(notes(r).old,undefined);assert.equal(r.room.operations.personalStickyTombstones.alice.old,true);assert.deepEqual(r.room.personal.bob,room.personal.bob);
});
test('another owner or room and unapproved actors cannot mutate even as admin',()=>{
  for(const intent of [create,update('content',{text:'x'}),remove]){
    for(const change of [r=>delete r.access.members.alice,r=>r.internal.identities.alice.approved=false,r=>r.access.members.alice='removed']){const room=fixture();change(room);assert.deepEqual(run(room,intent),{action:'deny',reason:'not-authorized'});}
    assert.equal(run(fixture(),{...intent,ownerUid:'bob'}).action,'deny');
  }
  const room=fixture();room.access.members.alice='admin';assert.equal(run(room,update('content',{text:'x'},{noteId:'foreign'})).action,'deny');assert.equal(run(room,{...remove,noteId:'foreign'}).action,'deny');room.personal.alice.stickyNotes.old.roomId='room-b';assert.equal(run(room,update('content',{text:'x'})).action,'deny');assert.equal(run(room,remove).action,'deny');
});
test('stale same-field update and unsafe IDs fail without mutation',()=>{
  const room=fixture(),r=run(room,update('content',{text:'A'}));assert.equal(r.action,'commit');assert.equal(run(r.room,update('content',{text:'B'},{requestId:'updateB'})).action,'deny');for(const x of [{...remove,noteId:'../bad'},{...remove,noteId:'constructor'},{...create,requestId:'__proto__'},update('content',{text:'X'},{expectedRevision:Number.MAX_SAFE_INTEGER})])assert.equal(run(room,x).action,'deny');
});
test('invalid style, text, geometry and unknown fields are rejected rather than silently erased',()=>{
  const room=fixture();for(const x of [update('content',{text:'x'.repeat(2001)}),update('content',{text:'Hello',format:{text:'other',runs:[{start:0,end:1,flags:1}]}}),update('content',{text:'Hello',format:{text:'Hello',runs:[{start:0,end:5,color:'bad'}]}}),update('layout',{x:1401}),update('layout',{page:6}),update('appearance',{color:'bad'}),update('content',{text:'x',ownerUid:'bob'}),update('mobile',{order:-1}),{...create,page:0}])assert.equal(run(room,x).action,'deny');
  const cleared=run(room,update('content',{text:'Hello',format:null}));assert.equal(cleared.action,'commit');assert.equal(notes(cleared).old.content.format,undefined);
});
test('same request is replayed, differing payload with same ID is refused, revoked actor cannot replay',()=>{
  for(const intent of [create,update('layout',{x:310}),remove]){const first=run(fixture(),intent);assert.equal(first.action,'commit');assert.deepEqual(run(first.room,intent),{action:'replayed',noteId:first.noteId});const bad=intent.kind==='create'?{...intent,page:1}:intent.kind==='delete'?{...intent,expectedRevisions:{...versions,layout:2}}:{...intent,values:{x:312}};assert.equal(run(first.room,bad).action,'deny');first.room.internal.identities.alice.approved=false;assert.equal(run(first.room,intent).reason,'not-authorized');}
});
test('a retried create cannot resurrect a deleted note even after its replay marker is absent',()=>{
  const first=run(fixture(),create);assert.equal(first.action,'commit');const r=run(first.room,{...remove,noteId:first.noteId});assert.equal(r.action,'commit');assert.deepEqual(run(r.room,create),{action:'replayed',noteId:first.noteId});assert.equal(notes(r)[first.noteId],undefined);delete r.room.operations.personalStickyWrites.alice[create.requestId];assert.equal(run(r.room,create).action,'deny');
});
test('malformed private or replay collection fails closed',()=>{
  for(const mutate of [r=>r.personal.alice.stickyNotes=[],r=>r.personal.alice.stickyNotes='bad',r=>r.operations={personalStickyWrites:{alice:[]}},r=>r.operations={personalStickyTombstones:{alice:'bad'}}]){const room=fixture();mutate(room);const before=structuredClone(room);assert.equal(run(room,create).action,'deny');assert.deepEqual(room,before);}
});
