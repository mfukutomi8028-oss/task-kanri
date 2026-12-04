import test from 'node:test';
import assert from 'node:assert/strict';
import {createMessagingRuntime} from '../security/messaging-runtime.mjs';
import {createMessagingApiHandler} from '../security/messaging-api-handler.mjs';

const project='demo-formal-messaging',roomId='room-a',uid='alice',personId='p_'+'a'.repeat(32);
const conversationId='self_'+personId,attachmentId='01234567-89ab-4cde-8fab-0123456789ab';
const origin='https://board.example.test';
const claims=(id=uid,provider='password')=>({uid:id,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:provider}});
const actions=['history','message','directory','unread','people','conversation','attachmentMetadata','attachmentUsage','recordReserve','attachmentDownload','attachmentUpload'];
function request(action,token='synthetic-token',expectedPersonId=personId){
  const headers={Origin:origin,Authorization:'Bearer '+token};
  if(action==='attachmentUpload')return new Request('https://api.example.test/messaging',{method:'POST',headers:{...headers,'Content-Type':'application/octet-stream','X-Workboard-Upload':encodeURIComponent(JSON.stringify({expectedPersonId,roomId,conversationId,requestId:'q_'+'b'.repeat(32),slot:0,filename:'test.txt',mime:'text/plain',declaredBytes:4}))},body:new Uint8Array([1,2,3,4])});
  return new Request('https://api.example.test/messaging',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({action,expectedPersonId,payload:{roomId}})});
}
function fixture({formalAccounts=true,projectId=project}={}){
  const environment={WORKBOARD_MESSAGING_ENABLED:'true',WORKBOARD_FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:projectId,client_email:'synthetic@'+projectId+'.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nSYNTHETIC\n-----END PRIVATE KEY-----\n'}),WORKBOARD_FIREBASE_DATABASE_URL:'https://'+projectId+'-default-rtdb.firebaseio.com',WORKBOARD_MESSAGING_ALLOWED_ORIGINS:origin,WORKBOARD_MESSAGING_DIGEST_KEY_HEX:'a'.repeat(64),WORKBOARD_MESSAGING_ATTACHMENTS_ENABLED:'true',WORKBOARD_MESSAGING_RECORD_LINKS_ENABLED:'true',SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic'};
  const profile={approved:true,displayName:'Alice',personId};
  const bindings={alice:{uid,roomId,personId,displayName:'Alice',approved:true,active:true},oldDevice:{uid:'oldDevice',roomId,personId,displayName:'Alice',approved:true,active:true}};
  const state={roomsV2:{[roomId]:{access:{members:{alice:'editor'}},internal:{identities:{alice:profile},messagingAccountUids:{[personId]:uid}}}},messagingAccessV1:{[roomId]:bindings}};
  const calls=[],reads=[],apps=[],deleted=[],actorAdapters={};let credential=claims(),beforeOperation=()=>{},beforeBudget=()=>{},enabled=true,readFailure=false;
  const database={ref(path){return {async get(){reads.push(path);if(readFailure)throw Error('synthetic read failure');const val=structuredClone(path.split('/').reduce((value,key)=>value?.[key],state)??null);return {val:()=>val};}};}};
  const operation=action=>async input=>{calls.push(action);await beforeOperation(action,input);if(action==='attachmentDownload')return {status:'ok',filename:'test.txt',mime:'text/plain',bytes:new Uint8Array([1,2,3,4])};if(action==='attachmentUpload')return {status:'ok',attachmentId,filename:'test.txt',mime:'text/plain',bytes:4};return {status:'ok',secret:'synthetic-private-result'};};
  const deps={formalAccounts,getEnv:k=>environment[k],cert:()=>({getAccessToken:async()=>({access_token:'synthetic-admin-token',expires_in:3600})}),initializeApp(options,name){const app={options,name};apps.push(app);return app;},getAuth:()=>({async verifyIdToken(_token,checkRevoked){assert.equal(checkRevoked,true);if(!credential)throw Error('revoked');return structuredClone(credential);}}),getDatabase:()=>database,deleteApp:async app=>{deleted.push(app);},createSupabase:()=>({rpc:async()=>{await beforeBudget();return {data:{status:'ok'},error:null};}}),fetchControl:async()=>Response.json(enabled),createApiHandler:createMessagingApiHandler,
    createHistory:()=>({readHistory:operation('history')}),createMutation:options=>{actorAdapters.message=options.withActorDatabase;return {mutate:operation('message')};},createDirectory:()=>({directory:{readDirectory:operation('directory'),readUnread:operation('unread')}}),createConversations:options=>{actorAdapters.conversation=options.withActorDatabase;return {readPeople:operation('people'),execute:operation('conversation')};},createRecordOrigins:()=>({reserve:operation('recordReserve')}),createAttachments:()=>({upload:operation('attachmentUpload'),download:operation('attachmentDownload'),metadata:operation('attachmentMetadata'),usage:operation('attachmentUsage'),claim:async()=>{},acquireSend:async()=>{}})};
  return {server:createMessagingRuntime(deps),profile,state,bindings,calls,reads,apps,deleted,actorAdapters,setCredential:v=>{credential=v;},beforeOperation:fn=>{beforeOperation=fn;},beforeBudget:fn=>{beforeBudget=fn;},setEnabled:v=>{enabled=v;},failRead:()=>{readFailure=true;}};
}
const denied=async(res,status=403,body='forbidden')=>{assert.equal(res.status,status);assert.deepEqual(await res.json(),{status:body});assert.equal(res.headers.get('Cache-Control'),'no-store');assert.equal(res.headers.get('Content-Disposition'),null);};

test('formal HTTP gateway rejects an otherwise approved anonymous device on every action',async()=>{
 const f=fixture();f.setCredential(claims('oldDevice','anonymous'));
 for(const action of actions)await denied(await f.server(request(action)));
 assert.deepEqual(f.calls,[]);assert.deepEqual(f.reads,[]);
});
test('formal HTTP gateway rejects stopped profiles despite active legacy bindings on every action',async()=>{
 const f=fixture();f.profile.approved=false;
 for(const action of actions)await denied(await f.server(request(action)));
 assert.deepEqual(f.calls,[]);
});
test('formal HTTP gateway rechecks before operation when budget reservation races suspension',async()=>{
 const f=fixture();f.beforeBudget(()=>{f.profile.approved=false;});
 await denied(await f.server(request('history')));assert.deepEqual(f.calls,[]);
});
test('formal HTTP gateway discards JSON or binary responses if suspension occurs during operation',async()=>{
 for(const action of actions){const f=fixture();f.beforeOperation(()=>{f.profile.approved=false;});await denied(await f.server(request(action)));assert.deepEqual(f.calls,[action]);}
});
test('formal HTTP gateway does not expose a successful response if final access read fails',async()=>{
 const f=fixture();f.beforeOperation(()=>f.failRead());await denied(await f.server(request('attachmentDownload')),503,'unavailable');assert.deepEqual(f.calls,['attachmentDownload']);
});
test('formal HTTP gateway rejects a changed identity before returning the response',async()=>{
 const f=fixture();f.beforeOperation(()=>{f.setCredential(claims('oldDevice'));});await denied(await f.server(request('directory')));assert.deepEqual(f.calls,['directory']);
});
test('formal HTTP gateway permits approved requests on every existing action including binary attachments',async()=>{
 const f=fixture();for(const action of actions){const res=await f.server(request(action));assert.equal(res.status,200,action);if(action==='attachmentDownload'){assert.deepEqual(new Uint8Array(await res.arrayBuffer()),new Uint8Array([1,2,3,4]));}else{assert.equal((await res.json()).status,'ok');}}
 assert.deepEqual(f.calls,actions);
});
test('legacy runtime preserves the original anonymous binding and does not consult formal identity data',async()=>{
 const f=fixture({formalAccounts:false});f.setCredential(claims('oldDevice','anonymous'));f.profile.approved=false;
 assert.equal((await f.server(request('history'))).status,200);assert.deepEqual(f.calls,['history']);assert.deepEqual(f.reads,['messagingAccessV1/'+roomId+'/oldDevice']);
});
test('formal candidate cannot boot against a non-demo project',async()=>{
 const f=fixture({projectId:'production-project'});await denied(await f.server(request('history')),503,'unavailable');assert.equal(f.apps.length,0);assert.deepEqual(f.calls,[]);
});
test('central stop still overrides a successful formal operation',async()=>{
 const f=fixture();f.beforeOperation(()=>f.setEnabled(false));await denied(await f.server(request('history')),503,'unavailable');assert.deepEqual(f.calls,['history']);
});

test('formal scoped message and conversation writes recheck current room authority before opening an actor database',async()=>{
 for(const action of ['message','conversation']){
  const f=fixture();assert.equal((await f.server(request(action))).status,200);
  const override={uid,token:{roomId,personId,conversationId,...(action==='message'?{workboardMessageMutationV1:true,joinedAt:1000,messageId:'msg_'+personId+'_q_'+'b'.repeat(32)}:{workboardConversationMutationV1:true,rosterRevision:1})}};
  const withActor=f.actorAdapters[action];let mutations=0;
  assert.equal(await withActor(override,async()=>{mutations++;return 'applied';}),'applied');assert.equal(f.apps.length,2);assert.equal(f.deleted.length,1);
  f.profile.approved=false;
  await assert.rejects(()=>withActor(override,async()=>{mutations++;return 'bad';}));
  assert.equal(f.apps.length,2);assert.equal(mutations,1);
 }
});
test('formal scoped writes cannot use an incorrect personId even for an approved UID',async()=>{
 const f=fixture();await f.server(request('message'));const other='p_'+'c'.repeat(32);
 const override={uid,token:{roomId,personId:other,conversationId:'self_'+other,workboardMessageMutationV1:true,joinedAt:1000,messageId:'msg_'+other+'_q_'+'b'.repeat(32)}};
 await assert.rejects(()=>f.actorAdapters.message(override,async()=>assert.fail('wrong actor opened')));assert.equal(f.apps.length,1);
});
