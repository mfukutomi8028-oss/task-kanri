import test from 'node:test';
import assert from 'node:assert/strict';
import * as wire from '../security/inbox-state-v1.mjs';
const scope={uid:'alice',roomId:'room-a',role:'viewer',canWriteShared:false,displayName:'Alice'};
const raw={id:'n1',ownerUid:'alice',roomId:'room-a',taskId:'t1',title:'Notice',readAt:0,body:'PRIVATE',inboxStateRevision:1};
const row={id:'n1',taskId:'t1',title:'Notice',read:false,revision:1};
const feed={inbox:[row],inboxArchive:[]};
test('one private snapshot projects only allowed notification fields and preserves archived state',()=>{
  const archived={...raw,id:'n2',readAt:10,inboxArchivedAt:11,inboxStateRevision:2};
  assert.deepEqual(wire.projectInboxFeedV1({inbox:{n1:raw},inboxArchive:{n2:archived},todos:{secret:'not returned'}},scope),{inbox:[row],inboxArchive:[{...row,id:'n2',read:true,revision:2}]});
  assert.deepEqual(wire.projectInboxFeedV1(null,scope),{inbox:[],inboxArchive:[]});
});
test('invalid owner, malformed records, duplicates and capacity overflow fail closed',()=>{
  for(const person of [{inbox:{n1:{...raw,ownerUid:'bob'}}},{inbox:{n1:raw},inboxArchive:{n1:{...raw,inboxArchivedAt:1}}},{inbox:[]},{inbox:{n1:{...raw,inboxStateRevision:-1}}},{inbox:Object.fromEntries(Array.from({length:501},(_,i)=>['n'+i,{...raw,id:'n'+i}]))}])assert.equal(wire.projectInboxFeedV1(person,scope),null);
  assert.equal(wire.validInboxFeedV1({...feed,uid:'alice'}),false);
  assert.equal(wire.validInboxFeedV1({inbox:[row],inboxArchive:[row]}),false);
});
test('refresh rejects older or contradictory revisions and allows a confirmed archive move',()=>{
  assert.equal(wire.reconcileInboxFeedV1(feed,{inbox:[{...row,revision:0}],inboxArchive:[]}),null);
  assert.equal(wire.reconcileInboxFeedV1(feed,{inbox:[{...row,read:true}],inboxArchive:[]}),null);
  assert.equal(wire.reconcileInboxFeedV1(feed,{inbox:[],inboxArchive:[row]}),null);
  const moved={inbox:[],inboxArchive:[{...row,read:true,revision:2}]};
  assert.deepEqual(wire.reconcileInboxFeedV1(feed,moved),{changed:true,feed:moved});
  assert.deepEqual(wire.reconcileInboxFeedV1(moved,moved),{changed:false,feed:moved});
});
test('new and removed notices reconcile without replacing unrelated board data',()=>{
  const next={inbox:[{...row,id:'n3'}],inboxArchive:[]};
  assert.deepEqual(wire.reconcileInboxFeedV1(feed,next),{changed:true,feed:next});
  assert.equal(wire.reconcileInboxFeedV1(feed,{inbox:[{...row,title:'Changed',extra:'secret'}],inboxArchive:[]}),null);
});
