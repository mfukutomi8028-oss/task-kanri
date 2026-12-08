// Focused, synthetic SDK-to-server smoke. Run only in a fresh disposable
// demo emulator session. No production credentials, network or Supabase API.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeApp as initializeAdmin,deleteApp as deleteAdmin} from 'firebase-admin/app';
import {getAuth as getAdminAuth} from 'firebase-admin/auth';
import {getDatabase as getAdminDatabase} from 'firebase-admin/database';
import {initializeApp,deleteApp} from 'firebase/app';
import * as authSdk from 'firebase/auth';
import * as dbSdk from 'firebase/database';
import {createDemoAdminServiceV573,DEMO_PROJECT_V573,DEMO_DB_URL_V573} from '../security/firebase-admin-staging-v573.mjs';
import {inspectApprovedAccount} from '../security/staged-identity-session-v579.mjs';
import {readFormalBoard} from '../security/formal-board-read-v1.mjs';
import {createStagedBrowserAccountSession,createTabLogoutGuard} from '../security/staged-browser-account-session.mjs';
import {createLoopbackFormalMessagingConnectionV1} from '../security/formal-messaging-browser-auth-v1.mjs';
import {createFormalMessagingBoardBridgeV1} from '../security/formal-messaging-board-bridge-v1.mjs';
import {planFormalMessagingMigrationV1} from '../security/formal-messaging-migration-v1.mjs';
import {createFormalMessagingAccess,readApprovedMessagingActor} from '../security/messaging-authorization.mjs';
import {createFormalMessagingRulesCandidate} from '../security/staged-formal-messaging-rules.mjs';
import {createFirebaseMessagingHistoryService} from '../security/messaging-history-service.mjs';
import {createMessagingApiHandler} from '../security/messaging-api-handler.mjs';

const projectId='demo-task-kanri-v568',databaseURL='https://'+projectId+'-default-rtdb.firebaseio.com',ns=projectId+'-default-rtdb';
const authHost='127.0.0.1:9099',dbHost='127.0.0.1:9001';
if(process.env.FIREBASE_AUTH_EMULATOR_HOST!==authHost||process.env.FIREBASE_DATABASE_EMULATOR_HOST!==dbHost||DEMO_PROJECT_V573!==projectId||DEMO_DB_URL_V573!==databaseURL)throw Error('Fresh loopback Auth/RTDB emulators required');
const rulesFile=name=>JSON.parse(readFileSync(new URL('../security/'+name,import.meta.url),'utf8'));
const candidate=createFormalMessagingRulesCandidate(rulesFile('database.rules.v577.candidate.json'),rulesFile('database.rules.messaging.candidate.json'));
const rulesUrl='http://'+dbHost+'/.settings/rules.json?ns='+ns;
const rulesRequest=(method,body)=>fetch(rulesUrl,{method,headers:{Authorization:'Bearer owner'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(10000)});
const admin=initializeAdmin({projectId,databaseURL},'formal-messaging-smoke-admin');
const adminAuth=getAdminAuth(admin),database=getAdminDatabase(admin),root=database.ref('/');
const roomId='formal-messaging-smoke',uid='formal-smoke-account',personId='p_'+'a'.repeat(32),conversationId='self_'+personId;
const messageId='msg_'+personId+'_q_'+'b'.repeat(32),displayName='Synthetic Alice',email='formal-smoke@example.invalid',password='Synthetic-Only-123!';
const roomPath='roomsV2/'+roomId,rosterPath='messagingRosterV1/'+roomId,bindingPath='messagingAccessV1/'+roomId,messagePath='messagingV1/'+roomId;
const message={id:messageId,senderId:personId,createdAt:2000,revision:1,body:'Synthetic existing message',sendDigest:'a'.repeat(64),refs:[{roomId,type:'task',recordId:'task-a'}]};
const appOptions={projectId,databaseURL,apiKey:'demo',authDomain:projectId+'.firebaseapp.com'};
let client,legacyClient,auth,legacyAuth,session,bridge,connection,projection=null,legacyUid,priorRules,changedRules=false,seeded=false,createdAccount=false;
const read=async path=>(await database.ref(path).get()).val();
async function waitFor(predicate){const until=Date.now()+15000;while(Date.now()<until){const scope=session.getSnapshot();if(predicate(scope))return scope;await new Promise(resolve=>setTimeout(resolve,25));}assert.fail('Formal session did not reach expected state');}
const readMessagePath=messagePath+'/messages/'+conversationId+'/'+messageId;
function initAuth(app){const instance=authSdk.initializeAuth(app,{persistence:authSdk.inMemoryPersistence});authSdk.connectAuthEmulator(instance,'http://'+authHost,{disableWarnings:true});return instance;}
try{
  // Refuse a reused emulator containing any application data or Auth accounts.
  assert.equal((await root.get()).val(),null,'Use a fresh disposable emulator database');
  assert.equal((await adminAuth.listUsers(1)).users.length,0,'Use a fresh disposable Auth emulator');
  const prior=await rulesRequest('GET');assert.equal(prior.ok,true);priorRules=await prior.json();
  changedRules=true;assert.equal((await rulesRequest('PUT',candidate)).ok,true);
  legacyClient=initializeApp(appOptions,'formal-messaging-smoke-legacy');legacyAuth=initAuth(legacyClient);
  const legacyDb=dbSdk.getDatabase(legacyClient);dbSdk.connectDatabaseEmulator(legacyDb,'127.0.0.1',9001);
  const legacyUser=(await authSdk.signInAnonymously(legacyAuth)).user;legacyUid=legacyUser.uid;
  const legacyToken=await authSdk.getIdToken(legacyUser);
  await adminAuth.createUser({uid,email,password,emailVerified:true});createdAccount=true;
  const oldBinding={uid:legacyUid,roomId,personId,displayName,approved:true,active:true};
  const initialRoom={access:{members:{[uid]:'editor'}},internal:{identities:{[uid]:{approved:true,displayName}}},shared:{tasks:{'task-a':{title:'Synthetic task',revision:1,description:'Synthetic task body'}}}};
  const roster={revision:1,people:{[personId]:{displayName}}};
  const thread={control:{[conversationId]:{id:conversationId,roomId,kind:'self',status:'active',revision:1,createdAt:1000,updatedAt:2000,members:{[personId]:{active:true,joinedAt:1000,role:'owner'}}}},messages:{[conversationId]:{[messageId]:message}}};
  seeded=true;await root.update({[roomPath]:initialRoom,[rosterPath]:roster,[bindingPath]:{[legacyUid]:oldBinding},[messagePath]:thread,'messagingControlV1/enabled':true});
  const account=await adminAuth.getUser(uid),trustedAccount={uid:account.uid,disabled:account.disabled,emailVerified:account.emailVerified,email:account.email,providerData:account.providerData.map(p=>({providerId:p.providerId}))};
  const scope={roomId,room:await read(roomPath),roster:await read(rosterPath),bindings:await read(bindingPath)};
  const planned=planFormalMessagingMigrationV1(scope,{roomId,uid,legacyUid,personId},trustedAccount);
  assert.equal(planned.status,'planned');
  // Apply only the synthetic fixture in this disposable, freshly checked DB.
  // This is not the production migration writer or a live cutover transaction.
  await root.update({[roomPath]:planned.scope.room,[bindingPath]:planned.scope.bindings});
  assert.deepEqual(await read(rosterPath),scope.roster);assert.deepEqual(await read(bindingPath+'/'+legacyUid),oldBinding);assert.deepEqual(await read(messagePath),thread);
  const service=createDemoAdminServiceV573(admin),inspect=header=>inspectApprovedAccount({authorizationHeader:header,roomId},service);
  const access=createFormalMessagingAccess({auth:adminAuth,database,expectedProjectId:projectId});
  const authorizeRequest=request=>readApprovedMessagingActor({...request,...access});
  const unavailable=async()=>({status:'unavailable'});
  // Exercise the real HTTP/history/authorization layers in-process. Unrelated
  // operations are deliberately closed; no deployed Edge or Storage is used.
  const origin='https://formal-smoke.example.invalid';
  const handler=createMessagingApiHandler({allowedOrigins:[origin],history:createFirebaseMessagingHistoryService({auth:adminAuth,database,messagingAccess:access}),mutation:{mutate:unavailable},directory:{readDirectory:unavailable,readUnread:unavailable},conversations:{readPeople:unavailable,execute:unavailable},authorizeRequest,requireCurrentActor:true,checkAvailable:async()=>await read('messagingControlV1/enabled')===true});
  async function history(token,expectedPersonId=personId){const response=await handler(new Request(origin+'/api',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'history',expectedPersonId,payload:{roomId,conversationId}})}));return {code:response.status,body:await response.json()};}
  assert.equal((await history(legacyToken)).code,403);
  await assert.rejects(()=>dbSdk.get(dbSdk.ref(legacyDb,readMessagePath)),/permission.denied/i);
  client=initializeApp(appOptions,'formal-messaging-smoke-client');auth=initAuth(client);
  const sdk={...authSdk,browserSessionPersistence:authSdk.inMemoryPersistence,browserLocalPersistence:authSdk.inMemoryPersistence},markers=new Map();
  const logoutGuard=createTabLogoutGuard({getItem:k=>markers.get(k)??null,setItem:(k,v)=>markers.set(k,v),removeItem:k=>markers.delete(k)},projectId);
  session=createStagedBrowserAccountSession({auth,sdk,logoutGuard,async readAccess({uid:expectedUid,token}){const checked=await inspect('Bearer '+token);return checked.status==='bound'&&checked.session.uid===expectedUid?{...checked.session,approved:true}:null;},watchAccess(){return()=>{};},watchConnection(next){next(true);return()=>{};},clearPrivateState(){projection=null;bridge?.purge();}});
  bridge=createFormalMessagingBoardBridgeV1({readScope:()=>session.getSnapshot(),readProjection:()=>projection,focusRecord:()=>false});
  connection=createLoopbackFormalMessagingConnectionV1({auth,sdk,session,logoutGuard,projectId,roomId,databaseSdk:dbSdk,board:bridge.board});
  await session.setRoom(roomId);await waitFor(s=>s.reason==='signed-out');await session.signIn({email,password});
  const bound=await waitFor(s=>s.status==='bound'&&s.uid===uid);
  const token=await connection.auth.getToken();assert.ok(token);
  assert.deepEqual(await authorizeRequest({token,roomId}),{uid,personId});
  const boardResult=await readFormalBoard('Bearer '+token,inspect,read,Date.now);
  assert.equal(boardResult.code,200);assert.equal(session.getSnapshot(),bound);projection=boardResult.body.board;bridge.publish();
  const connected=await connection.connect();assert.ok(connected);assert.equal(connected.sdk.db.app,client);
  assert.equal((await dbSdk.get(dbSdk.ref(connected.sdk.db,readMessagePath))).val().id,messageId);
  assert.equal(await connection.board.canReadRecord(message.refs[0]),true);
  assert.equal(await connection.board.canReadRecord({...message.refs[0],roomId:'other-room'}),false);
  const result=await history(token);assert.equal(result.code,200);assert.deepEqual(result.body.messages.map(row=>[row.id,row.senderId,row.body]),[[messageId,personId,message.body]]);assert.deepEqual(result.body.messages[0].refs,message.refs);
  assert.equal((await history(token,'p_'+'c'.repeat(32))).code,403);
  // Current server authority must deny the still-valid old token immediately.
  // The session explicitly rechecks here; browser listener timing is separate.
  await database.ref(roomPath+'/internal/identities/'+uid).update({approved:false,suspendedAt:3000,suspendedByUid:'synthetic-admin'});
  const denied=await history(token);assert.equal(denied.code,403);assert.equal(Object.hasOwn(denied.body,'messages'),false);
  await session.refresh();assert.equal(session.getSnapshot().reason,'not-authorized');assert.equal(await connection.connect(),null);assert.equal(connection.board.readSnapshot().tasks.length,0);
  assert.deepEqual(await read(messagePath),thread);assert.deepEqual(await read(bindingPath+'/'+legacyUid),oldBinding);
  await session.signOut();assert.equal(auth.currentUser,null);assert.equal(await connection.auth.getToken(),null);
  console.log('FORMAL_MESSAGING_SAME_PROJECT_SMOKE_PASSED: synthetic history only');
}finally{
  // This script never deletes existing data: writes begin only after the empty
  // database/account preflight. Cleanup covers every created synthetic path.
  const cleanup=[];
  async function attempt(fn){try{await fn();}catch(error){cleanup.push(error);}}
  await attempt(async()=>connection?.dispose());await attempt(async()=>bridge?.dispose());await attempt(async()=>session?.dispose());
  if(client)await attempt(()=>deleteApp(client));if(legacyClient)await attempt(()=>deleteApp(legacyClient));
  if(seeded)await attempt(()=>root.update({[roomPath]:null,[rosterPath]:null,[bindingPath]:null,[messagePath]:null,'messagingControlV1':null}));
  if(createdAccount)await attempt(()=>adminAuth.deleteUser(uid));if(legacyUid)await attempt(()=>adminAuth.deleteUser(legacyUid));
  if(changedRules)await attempt(async()=>assert.equal((await rulesRequest('PUT',priorRules)).ok,true));
  await attempt(()=>deleteAdmin(admin));if(cleanup.length)throw new AggregateError(cleanup,'Synthetic smoke cleanup failed');
}
