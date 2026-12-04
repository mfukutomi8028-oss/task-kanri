// Real modular Auth SDK + trusted Admin RTDB, synthetic local data only.
// Node in-memory persistence and injected connection observation are not a
// proof of browser storage, real network reconnects or cross-tab behavior.
import assert from 'node:assert/strict';
import {initializeApp as initializeAdmin,deleteApp as deleteAdmin} from 'firebase-admin/app';
import {getAuth as getAdminAuth} from 'firebase-admin/auth';
import {getDatabase as getAdminDatabase} from 'firebase-admin/database';
import {initializeApp,deleteApp} from 'firebase/app';
import * as sdk from 'firebase/auth';
import {createDemoAdminServiceV573,DEMO_PROJECT_V573,DEMO_DB_URL_V573} from '../security/firebase-admin-staging-v573.mjs';
import {inspectApprovedAccount} from '../security/staged-identity-session-v579.mjs';
import {createStagedBrowserAccountSession,createTabLogoutGuard} from '../security/staged-browser-account-session.mjs';

const authHost='127.0.0.1:9099',dbHost='127.0.0.1:9001';
if(process.env.FIREBASE_AUTH_EMULATOR_HOST!==authHost||process.env.FIREBASE_DATABASE_EMULATOR_HOST!==dbHost||DEMO_PROJECT_V573!=='demo-task-kanri-v568')throw Error('Local demo emulators required');
const admin=initializeAdmin({projectId:DEMO_PROJECT_V573,databaseURL:DEMO_DB_URL_V573},'formal-sdk-admin');
const client=initializeApp({projectId:DEMO_PROJECT_V573,apiKey:'demo',authDomain:DEMO_PROJECT_V573+'.firebaseapp.com'},'formal-sdk-client');
const auth=sdk.initializeAuth(client,{persistence:sdk.inMemoryPersistence});
sdk.connectAuthEmulator(auth,'http://'+authHost,{disableWarnings:true});
const uid='sdk-demo-member',email='sdk-demo@example.invalid',roomId='room-sdk-demo';
const password='SDK-Demo-Only!123',newPassword='SDK-Demo-Changed!123';
const db=getAdminDatabase(admin),room=db.ref('roomsV2/'+roomId),adminAuth=getAdminAuth(admin);
const service=createDemoAdminServiceV573(admin),markers=new Map();
const guard=createTabLogoutGuard({getItem:k=>markers.get(k)??null,setItem:(k,v)=>markers.set(k,v),removeItem:k=>markers.delete(k)},DEMO_PROJECT_V573);
let session,reads=0;
async function waitFor(predicate){
 const until=Date.now()+15000;
 while(Date.now()<until){const state=session.getSnapshot();if(predicate(state))return state;await new Promise(resolve=>setTimeout(resolve,25));}
 assert.fail('Timed out waiting for staged SDK session: '+JSON.stringify(session.getSnapshot()));
}
async function actionCode(type){
 const response=await fetch('http://'+authHost+'/emulator/v1/projects/'+DEMO_PROJECT_V573+'/oobCodes',{signal:AbortSignal.timeout(5000)});
 assert.equal(response.ok,true);
 const body=await response.json(),code=body.oobCodes.find(item=>item.email===email&&item.requestType===type)?.oobCode;
 assert.ok(typeof code==='string'&&code.length>0,'Expected synthetic OOB code');return code;
}
try{
 await adminAuth.createUser({uid,email,password,emailVerified:false});
 await room.set({access:{members:{[uid]:'editor'}},internal:{identities:{[uid]:{approved:true,displayName:'SDK Demo'}}}});
 session=createStagedBrowserAccountSession({auth,sdk:{...sdk,browserSessionPersistence:sdk.inMemoryPersistence,browserLocalPersistence:sdk.inMemoryPersistence},logoutGuard:guard,
  async readAccess({uid:expectedUid,roomId,token}){
   reads++;const check=await inspectApprovedAccount({authorizationHeader:'Bearer '+token,roomId},service);
   return check.status==='bound'&&check.session.uid===expectedUid?{...check.session,approved:true}:null;
  },watchAccess({uid:target,roomId},next,error){
   const refs=[db.ref('roomsV2/'+roomId+'/access/members/'+target),db.ref('roomsV2/'+roomId+'/internal/identities/'+target)];
   for(const ref of refs)ref.on('value',next,error);return()=>{for(const ref of refs)ref.off('value',next);};
  },watchConnection(next){next(true);return()=>{};},clearPrivateState(){}});
 await session.setRoom(roomId);await waitFor(s=>s.reason==='signed-out');
 await session.signIn({email,password});await waitFor(s=>s.reason==='email-unverified');assert.equal(reads,0);
 assert.equal((await session.requestEmailVerification()).status,'verification-requested');
 await sdk.applyActionCode(auth,await actionCode('VERIFY_EMAIL'));
 await session.checkEmailVerification();
 const bound=await waitFor(s=>s.status==='bound');assert.equal(bound.uid,uid);assert.equal(bound.role,'editor');assert.ok(reads>0);
 await room.child('internal/identities/'+uid+'/approved').set(false);await waitFor(s=>s.reason==='not-authorized');
 assert.equal((await session.signOut()).status,'signed-out');assert.equal(auth.currentUser,null);assert.equal(guard.isPending(),false);
 assert.equal((await session.requestPasswordReset(email)).status,'reset-requested');
 await sdk.confirmPasswordReset(auth,await actionCode('PASSWORD_RESET'),newPassword);
 assert.equal((await session.signIn({email,password})).status,'sign-in-failed');assert.equal(auth.currentUser,null);
 await room.child('internal/identities/'+uid+'/approved').set(true); // synthetic fixture only
 await session.signIn({email,password:newPassword});await waitFor(s=>s.status==='bound'&&s.uid===uid);
 assert.equal((await session.signOut()).status,'signed-out');
 console.log('FORMAL_BROWSER_ACCOUNT_SDK_AUTH_RTDB_PASSED: demo only');
}finally{
 await session?.dispose();await sdk.signOut(auth).catch(()=>{});await deleteApp(client);
 await room.remove();await adminAuth.deleteUser(uid).catch(()=>{});await deleteAdmin(admin);
}
