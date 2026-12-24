import test from 'node:test';
import assert from 'node:assert/strict';
import {createMessagingRecordLinkTransport,recordLinkKey} from '../workspace-messaging-record-links.js';
const personId='p_'+'a'.repeat(32),actor={roomId:'roomA',personId},conversationId='self_'+personId,messageId='msg_'+personId+'_q_'+'b'.repeat(32);
const ref={roomId:'roomA',type:'task',recordId:'task-1'};
const denied=()=>Object.assign(Error('PERMISSION_DENIED'),{code:'PERMISSION_DENIED'});
function fake(){const data=new Map();let fail=null;return {data,fail(v){fail=v;},sdk:{db:{},ref:(_,p)=>p,get:async p=>{if(fail)throw fail;return {val:()=>data.get(p)??null};}}};}
test('the messaging workspace only reads record links; it has no write path',async()=>{
  const f=fake(),t=createMessagingRecordLinkTransport(f.sdk);
  assert.deepEqual(Object.keys(t),['readLink']);
  f.data.set('messagingV1/roomA/recordLinks/task/task-1',{conversationId,messageId,createdBy:personId,createdAt:5});
  // Another person reads the same record-level link.
  assert.deepEqual(await t.readLink({roomId:'roomA',personId:'p_'+'c'.repeat(32)},ref),{status:'ok',conversationId,messageId});
  f.data.set('messagingV1/roomA/recordLinks/task/task-2',{conversationId,messageId:'forged',createdBy:personId,createdAt:5});
  assert.deepEqual(await t.readLink(actor,{...ref,recordId:'task-2'}),{status:'unavailable'});
});
test('invalid scopes, other rooms, memos and unsafe ids are rejected; permission errors map to forbidden',async()=>{
  const f=fake(),t=createMessagingRecordLinkTransport(f.sdk);
  for(const bad of [{...ref,type:'memo'},{...ref,roomId:'roomB'},{...ref,recordId:'a/b'},{...ref,recordId:''}])assert.equal((await t.readLink(actor,bad)).status,'invalid');
  assert.equal(recordLinkKey({type:'schedule',recordId:'e1'}),'schedule/e1');
  assert.deepEqual(await t.readLink(actor,ref),{status:'missing'});
  f.fail(denied());assert.deepEqual(await t.readLink(actor,ref),{status:'forbidden'});
  f.fail(Error('offline'));assert.deepEqual(await t.readLink(actor,ref),{status:'unavailable'});
});
test('earlier browser pending-link entries are removed and nothing new is stored',async()=>{
  const {removeLegacyPendingLinks}=await import('../origin-messaging-live.js');
  const data=new Map([['wb-messaging-pending-links-v1|roomA|'+personId,'{"task/t1":{}}'],['wb-messaging-pending-links-v1|roomB|'+personId,'{}'],['workBoardDisplayV356:roomA','modern']]);
  const storage={get length(){return data.size;},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  assert.equal(removeLegacyPendingLinks(storage),2);
  assert.deepEqual([...data.keys()],['workBoardDisplayV356:roomA']);
  assert.equal(removeLegacyPendingLinks({get length(){throw Error('blocked');}}),0);
});
