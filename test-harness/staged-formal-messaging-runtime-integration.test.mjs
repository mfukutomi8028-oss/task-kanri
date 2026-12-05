import test from 'node:test';
import assert from 'node:assert/strict';
import {createMessagingRuntime} from '../security/messaging-runtime.mjs';
import * as authority from '../security/messaging-authorization.mjs';

const project='demo-formal-messaging',roomId='room-a',uid='alice',personId='p_'+'a'.repeat(32);
const token='synthetic-token',conversationId='self_'+personId,messageId='msg_'+personId+'_q_'+'b'.repeat(32);
const claims=()=>({uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}});
const binding={uid,roomId,personId,displayName:'Alice',approved:true,active:true};
const actor={uid,personId};
const messageOverride=()=>({uid,token:{workboardMessageMutationV1:true,roomId,conversationId,personId,joinedAt:1000,messageId}});
const conversationOverride=()=>({uid,token:{workboardConversationMutationV1:true,roomId,conversationId,personId,rosterRevision:1}});
function fixture(formalAccounts=true){
  const profile={approved:true,personId,displayName:'Alice'};
  const state={roomsV2:{[roomId]:{access:{members:{[uid]:'editor'}},internal:{identities:{[uid]:profile},messagingAccountUids:{[personId]:uid}}}},messagingAccessV1:{[roomId]:{[uid]:binding}}};
  const apps=[],deleted=[],services={},reads=[];let decoded=claims(),beforeRead=()=>{};
  const auth={async verifyIdToken(value,revoked){assert.equal(value,token);assert.equal(revoked,true);return structuredClone(decoded);}};
  const database={ref(path){return {async get(){reads.push(path);await beforeRead(path);const value=structuredClone(path.split('/').reduce((v,k)=>v?.[k],state)??null);return {val:()=>value};}};}};
  const environment={WORKBOARD_MESSAGING_ENABLED:'true',WORKBOARD_FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:project,client_email:'synthetic@'+project+'.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nSYNTHETIC\n-----END PRIVATE KEY-----'}),WORKBOARD_FIREBASE_DATABASE_URL:'https://'+project+'-default-rtdb.firebaseio.com',WORKBOARD_MESSAGING_ALLOWED_ORIGINS:'https://board.example.test',WORKBOARD_MESSAGING_DIGEST_KEY_HEX:'a'.repeat(64),WORKBOARD_MESSAGING_ATTACHMENTS_ENABLED:'true',WORKBOARD_MESSAGING_RECORD_LINKS_ENABLED:'true',SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic'};
  const capture=(name,result={})=>options=>{services[name]=options;return result;};
  const handle=createMessagingRuntime({formalAccounts,getEnv:k=>environment[k],cert:()=>({getAccessToken:async()=>({access_token:'synthetic-admin',expires_in:3600})}),initializeApp(options,name){const app={options,name};apps.push(app);return app;},getAuth:()=>auth,getDatabase:()=>database,deleteApp:async app=>{deleted.push(app);},createSupabase:()=>({rpc:async()=>({data:{status:'ok'},error:null})}),createHistory:capture('history'),createMutation:capture('mutation'),createDirectory:capture('directory',{directory:{}}),createConversations:capture('conversations'),createAttachments:capture('attachments',{upload:async()=>{},download:async()=>{},claim:async()=>{},acquireSend:async()=>{}}),createRecordOrigins:capture('origins'),createApiHandler:options=>{services.api=options;return async()=>Response.json({status:'ok'});}});
  return {auth,database,profile,apps,deleted,services,reads,setClaims:value=>{decoded=value;},beforeRead:fn=>{beforeRead=fn;},async boot(){assert.equal((await handle(new Request('https://api.example.test'))).status,200);}};
}
const request={token,roomId};
const authorize=access=>authority.readApprovedMessagingActor({...request,...access});

test('formal runtime shares the current account authority with all six server service factories',async()=>{
  const f=fixture();await f.boot();
  for(const name of ['history','mutation','directory','conversations','attachments','origins']){
    const access=f.services[name].messagingAccess;assert.equal(typeof access?.readBinding,'function',name);assert.equal(typeof access?.verifyToken,'function',name);
    assert.deepEqual(await authorize(access),actor);assert.equal(access,f.services.history.messagingAccess);
  }
  f.profile.approved=false;
  for(const name of ['history','mutation','directory','conversations','attachments','origins'])assert.equal(await authorize(f.services[name].messagingAccess),null,name);
  assert.equal(await f.services.api.authorizeRequest(request),null);
});
test('formal scoped message and conversation apps receive a server-derived marker and no extra permissions',async()=>{
  const f=fixture();await f.boot();
  for(const [name,make] of [['mutation',messageOverride],['conversations',conversationOverride]]){
    const override=make(),before=structuredClone(override);
    assert.equal(await f.services[name].withActorDatabase(override,async()=> 'applied'),'applied');
    assert.deepEqual(f.apps.at(-1).options.databaseAuthVariableOverride,{uid,token:{...before.token,workboardFormalAccountV1:true}});
    assert.deepEqual(override,before);assert.equal(f.deleted.at(-1),f.apps.at(-1));
  }
  assert.equal(f.apps[0].options.databaseAuthVariableOverride,undefined);
});
test('a caller cannot inject the server-only formal marker or scope a stopped account',async()=>{
  const f=fixture();await f.boot();const invoke=f.services.mutation.withActorDatabase;
  const forged=messageOverride();forged.token.workboardFormalAccountV1=true;
  await assert.rejects(()=>invoke(forged,async()=>assert.fail('unexpected actor')));
  f.profile.approved=false;await assert.rejects(()=>invoke(messageOverride(),async()=>assert.fail('unexpected actor')));assert.equal(f.apps.length,1);
});
test('the scope captured before authorization is the scope issued after asynchronous reads',async()=>{
  const f=fixture();await f.boot();const override=messageOverride(),before=structuredClone(override);
  let entered,release;const started=new Promise(resolve=>entered=resolve),held=new Promise(resolve=>release=resolve);
  f.beforeRead(async path=>{if(path==='messagingAccessV1/'+roomId+'/'+uid){entered();await held;}});
  const pending=f.services.mutation.withActorDatabase(override,async()=> 'applied');await started;
  override.token.conversationId='group_g_'+'c'.repeat(32);override.token.messageId='msg_'+personId+'_q_'+'d'.repeat(32);release();
  assert.equal(await pending,'applied');assert.deepEqual(f.apps.at(-1).options.databaseAuthVariableOverride,{uid,token:{...before.token,workboardFormalAccountV1:true}});
});
test('legacy runtime keeps the previous service options and scoped override unchanged',async()=>{
  const f=fixture(false);await f.boot();for(const name of ['history','mutation','directory','conversations','attachments','origins'])assert.equal(f.services[name].messagingAccess,undefined);
  const override=messageOverride();assert.equal(await f.services.mutation.withActorDatabase(override,async()=> 'applied'),'applied');assert.deepEqual(f.apps.at(-1).options.databaseAuthVariableOverride,override);
  assert.deepEqual(f.reads,[]);
});
test('shared Firebase factory authority preserves legacy behavior and refuses incomplete supplied adapters',async()=>{
  const f=fixture(false);assert.equal(typeof authority.resolveFirebaseMessagingAccess,'function');
  const legacy=authority.resolveFirebaseMessagingAccess({auth:f.auth,database:f.database});f.setClaims({...claims(),email_verified:false,firebase:{sign_in_provider:'anonymous'}});assert.deepEqual(await authorize(legacy),actor);
  assert.throws(()=>authority.resolveFirebaseMessagingAccess({auth:f.auth,database:f.database,messagingAccess:{verifyToken:async()=>({uid})}}),/adapter/i);
  assert.throws(()=>authority.resolveFirebaseMessagingAccess({auth:f.auth,database:f.database,messagingAccess:null}),/adapter/i);
});
test('shared factory authority never falls back to legacy binding when formal mode denies',async()=>{
  const f=fixture();const formal=authority.createFormalMessagingAccess({auth:f.auth,database:f.database,expectedProjectId:project});
  assert.equal(typeof authority.resolveFirebaseMessagingAccess,'function');const selected=authority.resolveFirebaseMessagingAccess({auth:f.auth,database:f.database,messagingAccess:formal});
  assert.deepEqual(await authorize(selected),actor);f.profile.approved=false;assert.equal(await authorize(selected),null);
});
test('a browser token carrying a server-only scoped marker is not a formal messaging credential',async()=>{
  const f=fixture();const access=authority.createFormalMessagingAccess({auth:f.auth,database:f.database,expectedProjectId:project});
  for(const key of ['workboardFormalAccountV1','workboardMessageMutationV1','workboardConversationMutationV1']){f.setClaims({...claims(),[key]:true});assert.equal(await authorize(access),null,key);}
  assert.deepEqual(f.reads,[]);
});

test('the shared adapter exposes only authorization functions, not injected service configuration',()=>{
  const f=fixture(),access=authority.createFormalMessagingAccess({auth:f.auth,database:f.database,expectedProjectId:project});
  const selected=authority.resolveFirebaseMessagingAccess({auth:f.auth,database:f.database,messagingAccess:{...access,clock:()=>0}});
  assert.deepEqual(Object.keys(selected).sort(),['readBinding','verifyToken']);
});
