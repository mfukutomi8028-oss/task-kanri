import test from 'node:test';
import assert from 'node:assert/strict';
import {createFormalMessagingAccess} from '../security/messaging-authorization.mjs';
import {createFirebaseMessagingHistoryService} from '../security/messaging-history-service.mjs';
const project='demo-formal-messaging',roomId='room-a',uid='alice',personId='p_'+'a'.repeat(32),conversationId='self_'+personId,token='synthetic-token';
const request={token,roomId,conversationId,expectedPersonId:personId};
const profilePath='roomsV2/'+roomId+'/internal/identities/'+uid;
const messagesPath='messagingV1/'+roomId+'/messages/'+conversationId;
function fixture(){
  const profile={approved:true,displayName:'Alice',personId},reads=[];let provider='password',afterPage=()=>{};
  const paths={
    [profilePath]:profile,
    ['roomsV2/'+roomId+'/internal/messagingAccountUids/'+personId]:uid,
    ['roomsV2/'+roomId+'/access/members/'+uid]:'editor',
    ['messagingAccessV1/'+roomId+'/'+uid]:{uid,roomId,personId,displayName:'Alice',approved:true,active:true},
    ['messagingV1/'+roomId+'/control/'+conversationId+'/members/'+personId]:{active:true,joinedAt:1000}
  };
  const auth={async verifyIdToken(value,revoked){assert.equal(value,token);assert.equal(revoked,true);return {uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:provider}};}};
  const database={ref(path){const query={orderByChild(key){assert.equal(path,messagesPath);assert.equal(key,'createdAt');return query;},startAt(at){assert.equal(at,1001);return query;},limitToLast(limit){assert.equal(limit,50);return query;},async get(){reads.push(path);if(path===messagesPath){afterPage();return {forEach(){}};}const value=structuredClone(paths[path]??null);return {val:()=>value};}};return query;}};
  const messagingAccess=createFormalMessagingAccess({auth,database,expectedProjectId:project});
  return {auth,database,messagingAccess,profile,reads,setProvider:v=>{provider=v;},afterPage:fn=>{afterPage=fn;}};
}
const success={status:'ok',joinedAt:1000,messages:[],nextCursor:null,hasMore:false};
test('actual history factory uses formal authority and denies stopped profiles before querying history',async()=>{
  const f=fixture(),history=createFirebaseMessagingHistoryService(f);
  assert.deepEqual(await history.readHistory(request),success);
  f.profile.approved=false;f.reads.length=0;
  assert.deepEqual(await history.readHistory(request),{status:'forbidden'});assert.ok(!f.reads.includes(messagesPath));
});
test('actual history factory discards a page if the formal account is stopped during query',async()=>{
  const f=fixture(),history=createFirebaseMessagingHistoryService(f);f.afterPage(()=>{f.profile.approved=false;});
  assert.deepEqual(await history.readHistory(request),{status:'forbidden'});assert.ok(f.reads.includes(messagesPath));
});
test('history rejects an anonymous credential in formal mode while the existing legacy mode remains usable',async()=>{
  const f=fixture();f.setProvider('anonymous');const history=createFirebaseMessagingHistoryService(f);
  assert.deepEqual(await history.readHistory(request),{status:'forbidden'});assert.deepEqual(f.reads,[]);
  assert.deepEqual(await createFirebaseMessagingHistoryService({auth:f.auth,database:f.database}).readHistory(request),success);
});
