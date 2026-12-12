// Isolated demo only. No production configuration, credentials or deployment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {ref,onValue,runTransaction,get,set,update} from 'firebase/database';
import {createBoardPersonalStickyStore} from '../personal-sticky-store-v659.js';
import {newSticky} from '../personal-sticky-core-v659.js';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const room='room-a',uid='alice',prefix='boardPrivateV1/room-a/alice/stickyNotes',path=prefix+'/note-a';
const scope=Object.freeze({status:'bound',roomId:room,uid,displayName:'Alice',role:'viewer'});
const base=newSticky({id:'note-a',ownerUid:uid,roomId:room,now:1000}).note;
const member=(displayName,role)=>({displayName,role,approved:true});
const sdk={ref,onValue,runTransaction};
function waitFor(store,predicate){
 return new Promise((resolve,reject)=>{
  let stop=()=>{};const timeout=setTimeout(()=>{stop();reject(Error('Sticky subscription timeout'));},10000);
  const dispose=store.subscribe(snapshot=>{if(predicate(snapshot)){clearTimeout(timeout);queueMicrotask(()=>stop());resolve(snapshot);}});stop=dispose;
 });
}
test('own UID sticky record Rules and canonical store',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const who=(u,claims={email_verified:true,firebase:{sign_in_provider:'password'}})=>env.authenticatedContext(u,claims).database();
  const alice=who(uid),second=who(uid),chief=who('chief'),bob=who('bob'),other=who('other'),anon=who(uid,{email_verified:true,firebase:{sign_in_provider:'anonymous'}}),unverified=who(uid,{email_verified:false,firebase:{sign_in_provider:'password'}});
  const seed={boardAccessV1:{'room-a':{alice:member('Alice','viewer'),chief:member('Chief','admin'),bob:member('Bob','editor')},'room-b':{other:member('Other','editor')}},boardPrivateV1:{'room-a':{alice:{stickyNotes:{'note-a':base}},bob:{stickyNotes:{'note-a':newSticky({id:'note-a',ownerUid:'bob',roomId:room,now:1000}).note}}},'room-b':{alice:{stickyNotes:{'note-a':newSticky({id:'note-a',ownerUid:uid,roomId:'room-b',now:1000}).note}}}},rooms:{'room-a':{tasks:{untouched:{title:'Synthetic shared record'}}}}};
  const reset=()=>admin(db=>set(ref(db),seed));
  const readback=expected=>admin(async db=>{assert.deepEqual((await get(ref(db,path))).val(),expected);});
  const changed={...base,updatedAt:2000,content:{revision:2,text:'Important',updatedAt:2000,format:{revision:2,runs:[{start:0,end:9,flags:1,color:'blue'}]}}};
  await t.test('viewer own store creates, edits formatted content, changes layout, appearance and order, then deletes',async()=>{
   await reset();const make=db=>{const store=createBoardPersonalStickyStore({roomId:room,accountScope:scope,readScope:()=>scope,canWriteFormal:()=>true});store.setContext({accountScope:scope,mode:'remote-online',database:db,firebase:sdk});return store;};
   const a=make(alice),b=make(second);
   try{
    await Promise.all([waitFor(a,s=>s.status==='ready'),waitFor(b,s=>s.status==='ready')]);
    const send=(type,fields={})=>a.dispatch({type,ownerUid:uid,ownerRoom:room,id:'note-a',...fields});
    const created=await send('sticky.create',{page:3});assert.equal(created.ok,true);assert.equal(created.note.layout.page,3);
    const edited=await send('sticky.content',{expectedRevision:1,values:{text:'Important',format:{text:'Important',runs:[{start:0,end:9,flags:1,color:'blue'}]}}});assert.equal(edited.ok,true);
    await waitFor(b,s=>s.notes.find(n=>n.id==='note-a')?.content.revision===2);
    assert.equal((await b.dispatch({type:'sticky.content',ownerUid:uid,ownerRoom:room,id:'note-a',expectedRevision:1,values:{text:'Stale'}})).error,'conflict');
    for(const [type,values] of [['sticky.appearance',{color:'mint'}],['sticky.layout',{x:200,page:2}],['sticky.mobile',{order:2048}]])assert.equal((await send(type,{expectedRevision:1,values})).ok,true);
    const seen=await waitFor(b,s=>s.notes.find(n=>n.id==='note-a')?.mobile.revision===2),note=seen.notes.find(n=>n.id==='note-a');
    assert.equal(note.content.text,'Important');assert.deepEqual(note.content.format,{revision:2,runs:[{start:0,end:9,flags:1,color:'blue'}]});assert.equal(note.appearance.color,'mint');assert.equal(note.layout.page,2);await readback(note);
    assert.equal((await send('sticky.delete',{expectedRevisions:{content:1,appearance:2,layout:2,mobile:2}})).error,'conflict');
    assert.equal((await send('sticky.delete',{expectedRevisions:{content:2,appearance:2,layout:2,mobile:2}})).ok,true);
    await waitFor(b,s=>!s.notes.some(n=>n.id==='note-a'));await readback(null);
    await admin(async db=>{assert.equal((await get(ref(db,'rooms/room-a/tasks/untouched/title'))).val(),'Synthetic shared record');assert.equal((await get(ref(db,'boardPrivateV1/room-a/bob/stickyNotes/note-a/ownerUid'))).val(),'bob');});
   }finally{a.destroy();b.destroy();}
  });
  await t.test('foreign user, administrator, wrong room and invalid authentication have no private access',async()=>{
   await reset();for(const db of [chief,bob,other,anon,unverified,env.unauthenticatedContext().database()]){await assertFails(get(ref(db,path)));await assertFails(set(ref(db,path),changed));await assertFails(set(ref(db,path),null));}
   await assertFails(get(ref(alice,'boardPrivateV1/room-b/alice/stickyNotes')));await assertFails(set(ref(alice,'boardPrivateV1/room-b/alice/stickyNotes/note-a'),changed));await assertFails(get(ref(alice,'boardPrivateV1/room-a')));await assertFails(set(ref(alice,prefix),{'note-a':changed}));await readback(base);
  });
  await t.test('invalid identity, revision, bounds, missing group and mismatched format denied',async()=>{
   await reset();for(const record of [{...changed,ownerUid:'bob'},{...changed,roomId:'room-b'},{...changed,id:'wrong'},{...changed,createdAt:2000},{...changed,unknown:true},{...changed,content:{...changed.content,revision:3}},{...changed,content:{...changed.content,revision:1}},{...changed,layout:{...base.layout,page:2}},{...changed,layout:{...base.layout,revision:2}},{...changed,layout:null},{...changed,content:{...changed.content,text:'x'.repeat(2001)}},{...changed,content:{...changed.content,format:{revision:1,runs:changed.content.format.runs}}},{...changed,content:{...changed.content,format:{revision:2,runs:[{start:0,end:99,flags:1}]}}}])await assertFails(set(ref(alice,path),record));
   await assertFails(update(ref(alice,path),{'content/text':'No revision','updatedAt':2000}));await readback(base);
  });
  await t.test('approval revoked after read stops writes and deletes',async()=>{
   await reset();await assertSucceeds(get(ref(alice,path)));await admin(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(set(ref(alice,path),changed));await assertFails(set(ref(alice,path),null));await readback(base);
  });
 }finally{await env.cleanup();}
});
