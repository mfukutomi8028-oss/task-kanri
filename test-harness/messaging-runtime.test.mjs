import test from 'node:test';
import assert from 'node:assert/strict';
import * as runtime from '../security/messaging-runtime.mjs';
const {createMessagingRuntime}=runtime;
const base={SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-server-key',WORKBOARD_MESSAGING_ENABLED:'true',WORKBOARD_FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:'synthetic-project',client_email:'synthetic@synthetic-project.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nSYNTHETIC\n-----END PRIVATE KEY-----\n'}),WORKBOARD_FIREBASE_DATABASE_URL:'https://synthetic-project-default-rtdb.firebaseio.com',WORKBOARD_MESSAGING_ALLOWED_ORIGINS:'https://board.example.test',WORKBOARD_MESSAGING_DIGEST_KEY_HEX:'a'.repeat(64)};
const request=()=>new Request('https://api.example.test/messaging',{method:'POST',headers:{Origin:'https://board.example.test'}});
const personId='p_'+'a'.repeat(32);
function fixture(env=base){
  const apps=[],deleted=[],services=[],requests=[],authChecks=[],authorityReads=[];
  let failInit=false,failHandler=false;
  const authIdentity={uid:'formal-user',sub:'formal-user',email_verified:true,firebase:{sign_in_provider:'password'}};
  const authority=new Map([
    ['boardAccessV1/roomA/formal-user',{approved:true,role:'editor',displayName:'Alice'}],
    ['messagingAccessV1/roomA/formal-user',{uid:'formal-user',roomId:'roomA',personId,displayName:'Alice',approved:true,active:true}],
    ['messagingRosterV1/roomA/people/'+personId,{personId,displayName:'Alice'}]
  ]);
  const database=app=>({app,ref(path){return {async get(){authorityReads.push(path);return {val:()=>structuredClone(authority.get(path)??null)};}};}});
  const deps={
    getEnv:key=>env[key],
    createSupabase:()=>({rpc:async()=>({data:{status:'ok'},error:null})}),
    cert:value=>({syntheticCredential:value}),
    initializeApp(options,name){if(failInit)throw Error('private credential content');const app={options,name};apps.push(app);return app;},
    getAuth:app=>({app,async verifyIdToken(token,checkRevoked){authChecks.push([token,checkRevoked]);return token==='synthetic-token'?authIdentity:null;}}),
    getDatabase:app=>database(app),deleteApp:async app=>{deleted.push(app);},
    createHistory:options=>{services.push(['history',options]);return {kind:'history'};},
    createMutation:options=>{services.push(['mutation',options]);return {kind:'mutation'};},
    createDirectory:options=>{services.push(['directory',options]);return {directory:{kind:'directory'}};},
    createConversations:options=>{services.push(['conversations',options]);return {kind:'conversations'};},
    createApiHandler:options=>{services.push(['handler',options]);if(failHandler)throw Error('secret details');return async req=>{requests.push(req);return Response.json({status:'ok'});};},
    makeId:(()=>{let id=0;return ()=>String(++id);})()
  };
  return {deps,apps,deleted,services,requests,authChecks,authorityReads,authority,authIdentity,failInit:()=>{failInit=true;},failHandler:()=>{failHandler=true;}};
}
const closed=async response=>{assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});assert.equal(response.headers.get('Cache-Control'),'no-store');};
test('missing or disabled environment fails closed without initializing Firebase',async()=>{
  for(const patch of [{WORKBOARD_MESSAGING_ENABLED:'false'},{WORKBOARD_MESSAGING_ENABLED:undefined},{WORKBOARD_FIREBASE_SERVICE_ACCOUNT_JSON:undefined},{WORKBOARD_MESSAGING_DIGEST_KEY_HEX:'short'},{WORKBOARD_FIREBASE_DATABASE_URL:'https://example.test/db'},{WORKBOARD_MESSAGING_ALLOWED_ORIGINS:'https://board.example.test/path'},{WORKBOARD_FIREBASE_SERVICE_ACCOUNT_JSON:'{}'}]){
    const f=fixture({...base,...patch});const server=createMessagingRuntime(f.deps);await closed(await server(request()));assert.equal(f.apps.length,0);assert.equal(f.services.length,0);
  }
});
test('complete configuration initializes a single trusted API and reuses it across requests',async()=>{
  const f=fixture(),server=createMessagingRuntime(f.deps);const results=await Promise.all([server(request()),server(request())]);
  assert.deepEqual(await Promise.all(results.map(x=>x.json())),[{status:'ok'},{status:'ok'}]);assert.equal(f.apps.length,1);assert.equal(f.requests.length,2);
  assert.equal(f.apps[0].options.projectId,'synthetic-project');assert.equal(f.apps[0].options.databaseURL,base.WORKBOARD_FIREBASE_DATABASE_URL);
  const handler=f.services.find(([kind])=>kind==='handler')[1];assert.deepEqual(handler.allowedOrigins,['https://board.example.test']);assert.equal(handler.history.kind,'history');assert.equal(handler.directory.kind,'directory');assert.equal(handler.mutation.kind,'mutation');assert.equal(handler.conversations.kind,'conversations');
  const mutation=f.services.find(([kind])=>kind==='mutation')[1];assert.equal(mutation.digestKey.length,32);assert.equal(mutation.digestKey[0],170);
});
test('formal messaging authorization binds a verified board account to the existing personId',async()=>{
  const f=fixture();await createMessagingRuntime(f.deps)(request());
  const handler=f.services.find(([kind])=>kind==='handler')[1];
  const actor=await handler.authorizeRequest({token:'synthetic-token',roomId:'roomA',expectedPersonId:personId});
  assert.deepEqual(actor,{uid:'formal-user',roomId:'roomA',personId,role:'editor'});
  assert.deepEqual(f.authChecks,[['synthetic-token',true]]);
  assert.deepEqual(f.authorityReads.sort(),[
    'boardAccessV1/roomA/formal-user',
    'messagingAccessV1/roomA/formal-user',
    'messagingRosterV1/roomA/people/'+personId
  ].sort());
});
test('formal messaging authorization rejects anonymous, revoked and mismatched identities',async()=>{
  const f=fixture();await createMessagingRuntime(f.deps)(request());
  const authorize=f.services.find(([kind])=>kind==='handler')[1].authorizeRequest;
  f.authIdentity.firebase.sign_in_provider='anonymous';
  assert.equal(await authorize({token:'synthetic-token',roomId:'roomA',expectedPersonId:personId}),null);
  assert.deepEqual(f.authorityReads,[]);
  f.authIdentity.firebase.sign_in_provider='password';
  assert.equal(await authorize({token:'synthetic-token',roomId:'roomA',expectedPersonId:'p_'+'b'.repeat(32)}),null);
  assert.equal(f.authorityReads.length,3);
  f.authority.set('messagingAccessV1/roomA/formal-user',{uid:'formal-user',roomId:'roomA',personId,displayName:'Alice',approved:true,active:false});
  assert.equal(await authorize({token:'synthetic-token',roomId:'roomA',expectedPersonId:personId}),null);
  assert.equal(f.authorityReads.length,6);
});
test('actor databases are scoped, isolated and deleted even if an operation fails',async()=>{
  const f=fixture(),server=createMessagingRuntime(f.deps);await server(request());const {withActorDatabase}=f.services.find(([kind])=>kind==='mutation')[1];
  const override={uid:'synthetic',token:{workboardMessageMutationV1:true,roomId:'synthetic',conversationId:'self_p_'+'a'.repeat(32),personId:'p_'+'a'.repeat(32),joinedAt:1000,messageId:'msg_p_'+'a'.repeat(32)+'_q_'+'b'.repeat(32)}};
  const result=await withActorDatabase(override,async db=>{assert.deepEqual(db.app.options.databaseAuthVariableOverride,override);return 'success';});assert.equal(result,'success');
  await assert.rejects(withActorDatabase(override,async()=>{throw Error('failure');}),/failure/);
  assert.equal(f.apps.length,3);assert.notEqual(f.apps[1].name,f.apps[2].name);assert.deepEqual(f.deleted,f.apps.slice(1));assert.equal(f.apps[0].options.databaseAuthVariableOverride,undefined);
});
test('runtime construction errors do not return private configuration and clean up the base app',async()=>{
  const f=fixture();f.failHandler();const server=createMessagingRuntime(f.deps);await closed(await server(request()));assert.equal(f.apps.length,1);assert.deepEqual(f.deleted,f.apps);await closed(await server(request()));assert.equal(f.apps.length,1);
});
test('the runtime refuses a database URL belonging to another Firebase project',async()=>{
  const f=fixture({...base,WORKBOARD_FIREBASE_DATABASE_URL:'https://different-project-default-rtdb.firebaseio.com'});await closed(await createMessagingRuntime(f.deps)(request()));assert.equal(f.apps.length,0);
});

test('a missing or ambiguous actor scope can never create an unrestricted Admin database',async()=>{
  const f=fixture(),server=createMessagingRuntime(f.deps);await server(request());const {withActorDatabase}=f.services.find(([kind])=>kind==='mutation')[1];
  for(const scope of [null,{}, {uid:'u',token:{}},{uid:'u',token:{workboardMessageMutationV1:true,workboardConversationMutationV1:true}}])await assert.rejects(withActorDatabase(scope,async()=>assert.fail('unscoped access')));
  assert.equal(f.apps.length,1);
});

test('the warm runtime checks the process kill switch on every request',async()=>{
  const env={...base},f=fixture(env),server=createMessagingRuntime(f.deps);
  assert.equal((await server(request())).status,200);
  env.WORKBOARD_MESSAGING_ENABLED='false';
  await closed(await server(request()));
  assert.equal(f.requests.length,1);
  env.WORKBOARD_MESSAGING_ENABLED='true';
  assert.equal((await server(request())).status,200);
});

test('the central stop always reads the uncached HTTPS control and fails closed on errors or invalid values',async()=>{
  const f=fixture(),requests=[];
  let value=true,tokenCalls=0;
  f.deps.cert=()=>({getAccessToken:async()=>{tokenCalls++;return {access_token:'fixture-token',expires_in:3600};}});
  f.deps.fetchControl=async (url,options)=>{
    requests.push({url,cache:options.headers['Cache-Control'],redirect:options.redirect});
    if(value instanceof Error)throw value;
    return Response.json(value);
  };
  await createMessagingRuntime(f.deps)(request());
  const {checkAvailable}=f.services.find(([kind])=>kind==='handler')[1];
  assert.equal(await checkAvailable(),true);
  for(const state of [false,'true',null,new Error('synthetic network error')]){
    value=state;
    assert.equal(await checkAvailable(),false);
  }
  assert.equal(requests.length,5);
  assert.equal(tokenCalls,1);
  assert.ok(requests.every(row=>row.url===base.WORKBOARD_FIREBASE_DATABASE_URL+'/messagingControlV1/enabled.json'&&row.cache==='no-cache, no-store'&&row.redirect==='error'));
});

test('concurrent cold stop checks share the OAuth refresh but each reads the stop value',async()=>{
  const f=fixture();
  let refreshCalls=0,reads=0,replyStatus=200;
  f.deps.cert=()=>({async getAccessToken(){
    refreshCalls++;
    await new Promise(resolve=>setImmediate(resolve));
    return {access_token:'synthetic-access-'+refreshCalls,expires_in:3600};
  }});
  f.deps.fetchControl=async ()=>{reads++;return Response.json(true,{status:replyStatus});};
  await createMessagingRuntime(f.deps)(request());
  const {checkAvailable}=f.services.find(([kind])=>kind==='handler')[1];
  assert.deepEqual(await Promise.all(Array.from({length:8},()=>checkAvailable())),Array(8).fill(true));
  assert.equal(refreshCalls,1);
  assert.equal(reads,8);
  replyStatus=401;
  assert.equal(await checkAvailable(),false);
  replyStatus=200;
  assert.equal(await checkAvailable(),true);
  assert.equal(refreshCalls,2);
  assert.equal(reads,10);
});
test('record links are deferred: the reservation service is wired only when explicitly enabled',async()=>{
  const created=[];
  const handlerOptions=async env=>{
    const f=fixture(env);f.deps.createRecordOrigins=options=>{created.push(options);return {reserve:async()=>({status:'ok'})};};
    await createMessagingRuntime(f.deps)(request());
    return f.services.find(([kind])=>kind==='handler')[1];
  };
  assert.equal((await handlerOptions(base)).recordOrigins,null);
  assert.equal((await handlerOptions({...base,WORKBOARD_MESSAGING_RECORD_LINKS_ENABLED:'yes'})).recordOrigins,null);
  assert.equal(created.length,0);
  assert.equal(typeof (await handlerOptions({...base,WORKBOARD_MESSAGING_RECORD_LINKS_ENABLED:'true'})).recordOrigins.reserve,'function');
  assert.equal(created.length,1);
});
