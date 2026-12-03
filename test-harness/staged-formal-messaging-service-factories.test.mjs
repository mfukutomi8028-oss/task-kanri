import test from 'node:test';
import assert from 'node:assert/strict';
import {createFormalMessagingAccess} from '../security/messaging-authorization.mjs';
import {createFirebaseMessagingMutationService} from '../security/messaging-mutation-service.mjs';
import {createFirebaseMessagingConversationService} from '../security/messaging-conversation-service.mjs';
import {createFirebaseMessagingDirectoryServices} from '../security/messaging-directory-service.mjs';
import {createFirebaseMessagingRecordOriginService} from '../security/messaging-record-origin-service.mjs';
import {createFirebaseSupabaseAttachmentUploadService} from '../security/messaging-attachment-storage.mjs';

const project='demo-formal-messaging',uid='alice',roomId='room-a',personId='p_'+'a'.repeat(32),conversationId='self_'+personId;
const token='synthetic-token',requestId='q_'+'b'.repeat(32),messageId='msg_'+personId+'_'+requestId,attachmentId='01234567-89ab-4cde-8fab-0123456789ab';
const base={token,roomId,expectedPersonId:personId}, conversation={...base,conversationId};
const root='roomsV2/'+roomId,profilePath=root+'/internal/identities/'+uid,bindingPath='messagingAccessV1/'+roomId+'/'+uid;
function fixture(){
  const profile={approved:true,displayName:'Alice',personId},reads=[],writes=[];
  let provider='password';
  const records={
    [profilePath]:profile,
    [root+'/internal/messagingAccountUids/'+personId]:uid,
    [root+'/access/members/'+uid]:'editor',
    [bindingPath]:{uid,roomId,personId,displayName:'Alice',approved:true,active:true},
    ['messagingRosterV1/'+roomId]:{revision:1,people:{[personId]:{displayName:'Alice'}}}
  };
  const auth={async verifyIdToken(value,revoked){assert.equal(value,token);assert.equal(revoked,true);return {uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:provider}};}};
  const unexpected=async()=>{writes.push('unexpected');throw Error('Unexpected operation');};
  const database={ref(path){const query={async get(){reads.push(path);if(!Object.hasOwn(records,path))throw Error('Unexpected protected read');const value=structuredClone(records[path]);return {val:()=>value};},orderByKey(){return query;},limitToFirst(){return query;},set:unexpected,update:unexpected,transaction:unexpected};return query;}};
  const supabase={rpc:unexpected,from(){writes.push('supabase table');throw Error('Unexpected table access');},storage:{from(){writes.push('supabase storage');throw Error('Unexpected storage access');}}};
  const messagingAccess=createFormalMessagingAccess({auth,database,expectedProjectId:project});
  const options={auth,database,messagingAccess,withActorDatabase:unexpected,digestKey:new Uint8Array(32),supabase,serverTimestamp:2000};
  return {profile,reads,writes,options,setProvider:v=>{provider=v;}};
}
function operations(options){
  const mutation=createFirebaseMessagingMutationService(options);
  const conversations=createFirebaseMessagingConversationService(options);
  const {directory}=createFirebaseMessagingDirectoryServices(options);
  const origins=createFirebaseMessagingRecordOriginService(options);
  const attachments=createFirebaseSupabaseAttachmentUploadService(options);
  return [
    ['send',()=>mutation.mutate({...conversation,command:{type:'send',requestId,input:{body:'Synthetic'}}})],
    ['edit',()=>mutation.mutate({...conversation,command:{type:'edit',messageId,expectedRevision:1,input:{body:'Synthetic edit'}}})],
    ['remove',()=>mutation.mutate({...conversation,command:{type:'remove',messageId,expectedRevision:1}})],
    ['people',()=>conversations.readPeople(base)],
    ['conversation',()=>conversations.execute({...conversation,command:{type:'createSelf'}})],
    ['directory',()=>directory.readDirectory(base)],
    ['unread',()=>directory.readUnread(conversation)],
    ['record origin',()=>origins.reserve({...conversation,messageId,requestId,recordType:'task',count:1})],
    ['attachment upload',()=>attachments.upload({...conversation,requestId,slot:0,filename:'test.txt',mime:'text/plain',declaredBytes:4,body:new Response('test').body})],
    ['attachment download',()=>attachments.download({...conversation,messageId,attachmentId})],
    ['attachment metadata',()=>attachments.metadata({...conversation,items:[{messageId,attachmentId}]})],
    ['attachment usage',()=>attachments.usage(conversation)]
  ];
}
test('all actual service factories refuse a stopped formal profile before reading protected conversation or storage data',async()=>{
  const f=fixture();f.profile.approved=false;
  for(const [name,call] of operations(f.options)){
    f.reads.length=0;assert.deepEqual(await call(),{status:'forbidden'},name);
    assert.deepEqual(f.reads,[bindingPath,profilePath],name);
  }
  assert.deepEqual(f.writes,[]);
});
test('all actual service factories reject an anonymous credential before querying either store',async()=>{
  const f=fixture();f.setProvider('anonymous');
  for(const [name,call] of operations(f.options))assert.deepEqual(await call(),{status:'forbidden'},name);
  assert.deepEqual(f.reads,[]);assert.deepEqual(f.writes,[]);
});
test('actual people service returns an approved formal user and stops after approval withdrawal',async()=>{
  const f=fixture(),service=createFirebaseMessagingConversationService(f.options);
  assert.deepEqual(await service.readPeople(base),{status:'ok',roomId,personId,people:[{personId,displayName:'Alice'}]});
  f.profile.approved=false;assert.deepEqual(await service.readPeople(base),{status:'forbidden'});
  // Existing operator/runtime mode remains independently selectable.
  const {messagingAccess,...legacy}=f.options;
  assert.deepEqual(await createFirebaseMessagingConversationService(legacy).readPeople(base),{status:'ok',roomId,personId,people:[{personId,displayName:'Alice'}]});
});
test('every service factory rejects a malformed explicitly supplied access adapter',()=>{
  const f=fixture(),bad={...f.options,messagingAccess:null};
  for(const create of [createFirebaseMessagingMutationService,createFirebaseMessagingConversationService,createFirebaseMessagingDirectoryServices,createFirebaseMessagingRecordOriginService,createFirebaseSupabaseAttachmentUploadService])assert.throws(()=>create(bad),/adapter/i,create.name);
});
