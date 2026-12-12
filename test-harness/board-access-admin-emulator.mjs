// Exercise the actual Firebase Admin Auth and RTDB adapters only in loopback emulators.
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getDatabase} from 'firebase-admin/database';
import {initializeApp as initializeClientApp,deleteApp as deleteClientApp} from 'firebase/app';
import {getAuth as getClientAuth,connectAuthEmulator,signInWithEmailAndPassword,getIdTokenResult,signOut} from 'firebase/auth';
import {createFirebaseBoardAccessAdmin,boardAccessAdminProject} from '../security/board-access-admin.mjs';

const projectId='demo-task-kanri-native-login';
if(process.env.GCLOUD_PROJECT!==projectId
  ||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9097'
  ||process.env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9017')
  throw new Error('Dedicated native-login Auth/RTDB emulators required');
const app=initializeApp(boardAccessAdminProject(projectId,true,process.env),'board-access-admin-emulator');
const auth=getAuth(app),database=getDatabase(app);
const admin=createFirebaseBoardAccessAdmin({auth,database});
const roomId='synthetic-board-access-admin-v1';
const room=database.ref('boardAccessV1/'+roomId);
const emails=[
  'board-admin@example.invalid','board-editor@example.invalid',
  'board-unverified@example.invalid','board-new@example.invalid'
];
const uids=[];
let clientApp=null,clientAuth=null;
try{
  await room.remove();
  const chief=await auth.createUser({email:emails[0],password:'Synthetic-Chief-Only!1',emailVerified:true,disabled:false});uids.push(chief.uid);
  const editor=await auth.createUser({email:emails[1],password:'Synthetic-Editor-Only!1',emailVerified:true,disabled:false});uids.push(editor.uid);
  const unverified=await auth.createUser({email:emails[2],password:'Synthetic-Unverified-Only!1',emailVerified:false,disabled:false});uids.push(unverified.uid);

  const createdDry=await admin.run({action:'create-account',email:emails[3]});
  assert.equal(createdDry.status,'ok');assert.equal(createdDry.applied,false);
  assert.equal((await auth.getUserByEmail(emails[3]).catch(()=>null)),null);
  const created=await admin.run({action:'create-account',email:emails[3]},{apply:true});
  assert.equal(created.status,'ok');assert.equal(created.emailVerified,false);uids.push(created.uid);
  assert.equal((await auth.getUser(created.uid)).emailVerified,false);
  assert.equal((await admin.run({action:'create-account',email:emails[3]},{apply:true})).status,'already-exists');

  const grantChief={action:'grant-access',roomId,uid:chief.uid,displayName:'Chief',role:'admin'};
  assert.equal((await admin.run(grantChief)).applied,false);
  assert.equal((await room.get()).exists(),false);
  assert.equal((await admin.run(grantChief,{apply:true})).applied,true);
  assert.deepEqual((await room.child(chief.uid).get()).val(),{approved:true,role:'admin',displayName:'Chief'});
  const grantEditor={action:'grant-access',roomId,uid:editor.uid,displayName:'Editor',role:'editor'};
  assert.equal((await admin.run(grantEditor,{apply:true})).applied,true);
  assert.deepEqual((await room.child(editor.uid).get()).val(),{approved:true,role:'editor',displayName:'Editor'});
  assert.equal((await admin.run({action:'grant-access',roomId,uid:unverified.uid,displayName:'Unverified',role:'viewer'},{apply:true})).status,'forbidden');
  assert.equal((await admin.run({action:'grant-access',roomId,uid:created.uid,displayName:'NewUser',role:'viewer'},{apply:true})).status,'forbidden');

  await auth.updateUser(created.uid,{emailVerified:true,password:'Synthetic-NewUser-Only!1'});
  // Prove the new account can actually sign in with email/password. Admin
  // UserRecord.providerData is a linked-provider list, not the access proof.
  clientApp=initializeClientApp({
    apiKey:'fake-api-key',authDomain:'localhost',projectId
  },'board-access-admin-client');
  clientAuth=getClientAuth(clientApp);
  connectAuthEmulator(clientAuth,'http://127.0.0.1:9097',{disableWarnings:true});
  const credential=await signInWithEmailAndPassword(clientAuth,emails[3],'Synthetic-NewUser-Only!1');
  const token=await getIdTokenResult(credential.user,true);
  assert.equal(token.signInProvider,'password');
  assert.equal(token.claims.email_verified,true);
  await signOut(clientAuth);
  assert.equal((await admin.run({action:'grant-access',roomId,uid:created.uid,displayName:'NewUser',role:'viewer'},{apply:true})).applied,true);
  const roomAfterGrants=(await room.get()).val();
  assert.deepEqual(roomAfterGrants,{
    [chief.uid]:{approved:true,role:'admin',displayName:'Chief'},
    [editor.uid]:{approved:true,role:'editor',displayName:'Editor'},
    [created.uid]:{approved:true,role:'viewer',displayName:'NewUser'}
  },'each successful grant must preserve every existing room member');
  const changedEditor=await admin.run({action:'change-role',roomId,uid:editor.uid,role:'viewer'},{apply:true});
  assert.equal(changedEditor.status,'ok',`change-role result: ${JSON.stringify(changedEditor)}; room: ${JSON.stringify((await room.get()).val())}`);
  assert.equal(changedEditor.changed,true,`change-role did not change the editor role: ${JSON.stringify(changedEditor)}`);
  assert.equal(changedEditor.applied,true,`change-role did not commit: ${JSON.stringify(changedEditor)}`);
  assert.deepEqual((await room.child(editor.uid).get()).val(),{approved:true,role:'viewer',displayName:'Editor'});
  assert.equal((await admin.run({action:'change-role',roomId,uid:chief.uid,role:'editor'},{apply:true})).status,'last-admin');
  assert.equal((await admin.run({action:'grant-access',roomId,uid:created.uid,displayName:'NewUser',role:'viewer'},{apply:true})).changed,false);

  assert.equal((await admin.run({action:'grant-access',roomId,uid:editor.uid,displayName:'Editor',role:'admin'},{apply:true})).status,'conflict');
  // Reactivation restores the same membership record without changing name or role.
  assert.equal((await admin.run({action:'revoke-access',roomId,uid:editor.uid},{apply:true})).applied,true);
  assert.deepEqual((await room.child(editor.uid).get()).val(),{approved:false,role:'viewer',displayName:'Editor'});
  assert.equal((await admin.run({action:'reactivate-access',roomId,uid:editor.uid},{apply:true})).applied,true);
  assert.deepEqual((await room.child(editor.uid).get()).val(),{approved:true,role:'viewer',displayName:'Editor'});
  assert.equal((await admin.run({action:'revoke-access',roomId,uid:chief.uid},{apply:true})).status,'last-admin');

  const inspected=await admin.run({action:'inspect-access',roomId,uid:chief.uid});
  assert.deepEqual(inspected.membership,{approved:true,role:'admin',displayName:'Chief'});
  const listed=await admin.run({action:'list-access',roomId});
  assert.equal(listed.members.length,3);
  assert.deepEqual(listed.members.map(x=>x.uid),[...uids.slice(0,2),uids[3]].sort());
  console.log('Board access administration: isolated Auth creation and RTDB transaction checks passed.');
}finally{
  try{
    if(clientAuth)await signOut(clientAuth).catch(()=>{});
    if(clientApp)await deleteClientApp(clientApp).catch(()=>{});
    await room.remove();
    for(const uid of uids)await auth.deleteUser(uid).catch(()=>{});
  }finally{await deleteApp(app);}
}
