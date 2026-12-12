import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoardAccessAdmin} from '../security/board-access-admin-service.mjs';

const roomId='room-a',adminUid='chief',editorUid='alice',viewerUid='bob';
const adminProfile={approved:true,role:'admin',displayName:'Chief'};
const editorProfile={approved:true,role:'editor',displayName:'Alice'};
function fixture(seed=null){
  let room=structuredClone(seed),users=new Map([
    [adminUid,{uid:adminUid,emailVerified:true,disabled:false,providerData:[{providerId:'password'}]}],
    [editorUid,{uid:editorUid,emailVerified:true,disabled:false,providerData:[{providerId:'password'}]}],
    [viewerUid,{uid:viewerUid,emailVerified:true,disabled:false,providerData:[{providerId:'password'}]}],
    ['unverified',{uid:'unverified',emailVerified:false,disabled:false,providerData:[{providerId:'password'}]}],
    ['disabled',{uid:'disabled',emailVerified:true,disabled:true,providerData:[{providerId:'password'}]}],
    ['oauth',{uid:'oauth',emailVerified:true,disabled:false,providerData:[{providerId:'google.com'}]}],
    ['email-only',{uid:'email-only',emailVerified:true,disabled:false,providerData:[]}]
  ]),emails=new Map(),writes=[],reads=[],race=null;
  const admin=createBoardAccessAdmin({
    async lookupUserByEmail(email){reads.push(['email',email]);return emails.get(email)??null;},
    async createUser(input){writes.push(['create-user',input]);const user={uid:'created-user',...input};emails.set(input.email,user);users.set(user.uid,user);return user;},
    async lookupUser(uid){reads.push(['user',uid]);return users.get(uid)??null;},
    async readRoom(){reads.push(['room']);return structuredClone(room);},
    async transactRoom(_scope,decide){
      if(race){room=race(room);race=null;}
      const decision=decide(structuredClone(room));
      if(decision.changed===true){room=structuredClone(decision.value);writes.push(['room',room]);}
      return {decision,committed:decision.status==='ok'&&decision.changed===true};
    }
  });
  return {admin,reads,writes,users,emails,get room(){return room;},race:fn=>{race=fn;}};
}
const grant=(uid,displayName,role='editor')=>({action:'grant-access',roomId,uid,displayName,role});

test('account creation is dry-run by default and creates an unverified passwordless account only on apply',async()=>{
  const f=fixture();
  assert.deepEqual(await f.admin.run({action:'create-account',email:'New.User@example.invalid'}),{
    status:'ok',changed:true,applied:false,emailVerified:false
  });
  assert.deepEqual(f.writes,[]);
  const result=await f.admin.run({action:'create-account',email:'New.User@example.invalid'},{apply:true});
  assert.deepEqual(result,{status:'ok',changed:true,applied:true,uid:'created-user',emailVerified:false,passwordSetupRequired:true});
  assert.deepEqual(f.writes,[['create-user',{email:'new.user@example.invalid',emailVerified:false,disabled:false}]]);
  assert.equal((await f.admin.run({action:'create-account',email:'new.user@example.invalid'},{apply:true})).status,'already-exists');
});
test('grant requires an existing verified enabled Auth user and a unique canonical display name',async()=>{
  const f=fixture();
  for(const uid of ['unverified','disabled','missing'])assert.equal((await f.admin.run(grant(uid,'Alice'),{apply:true})).status,'forbidden');
  assert.equal((await f.admin.run(grant(editorUid,'Alice'))).changed,true);
  assert.deepEqual(f.room,null);
  assert.equal((await f.admin.run(grant(editorUid,'Alice'),{apply:true})).applied,true);
  assert.deepEqual(f.room,{[editorUid]:{approved:true,role:'editor',displayName:'Alice'}});
  assert.equal((await f.admin.run(grant(viewerUid,'Alice'),{apply:true})).status,'conflict');
  assert.equal((await f.admin.run(grant(editorUid,'Alice','admin'),{apply:true})).status,'conflict');
  assert.equal((await f.admin.run(grant(editorUid,'Alice'),{apply:true})).changed,false);
});
test('provisioning does not infer email/password sign-in from linked providerData',async()=>{
  const f=fixture();
  // Firebase Admin UserRecord.providerData lists linked identity providers.
  // An empty list is valid for an email/password account; an OAuth-linked
  // account is also not proof of the method used by the current session.
  // The session observer and RTDB Rules enforce signInProvider === 'password'.
  assert.equal((await f.admin.run(grant('email-only','EmailOnly'),{apply:true})).applied,true);
  assert.equal((await f.admin.run(grant('oauth','OAuth'),{apply:true})).applied,true);
  const seeded=fixture({oauth:{approved:false,role:'editor',displayName:'OAuth'}});
  assert.equal((await seeded.admin.run({action:'reactivate-access',roomId,uid:'oauth'},{apply:true})).applied,true);
  assert.equal(seeded.room.oauth.approved,true);
});
test('role change preserves identity and prevents removing the final approved administrator',async()=>{
  const f=fixture({[adminUid]:adminProfile,[editorUid]:editorProfile});
  assert.equal((await f.admin.run({action:'change-role',roomId,uid:adminUid,role:'editor'},{apply:true})).status,'last-admin');
  assert.equal((await f.admin.run({action:'change-role',roomId,uid:editorUid,role:'viewer'},{apply:true})).applied,true);
  assert.deepEqual(f.room[editorUid],{approved:true,role:'viewer',displayName:'Alice'});
  await f.admin.run({action:'grant-access',roomId,uid:viewerUid,displayName:'Bob',role:'admin'},{apply:true});
  assert.equal((await f.admin.run({action:'change-role',roomId,uid:adminUid,role:'viewer'},{apply:true})).applied,true);
  assert.equal(f.room[adminUid].displayName,'Chief');
  assert.equal(f.room[viewerUid].role,'admin');
});
test('revocation retains the membership record and reactivation preserves the original identity and role',async()=>{
  const f=fixture({[adminUid]:adminProfile,[editorUid]:editorProfile});
  assert.equal((await f.admin.run({action:'revoke-access',roomId,uid:editorUid},{apply:true})).applied,true);
  assert.deepEqual(f.room[editorUid],{approved:false,role:'editor',displayName:'Alice'});
  assert.equal((await f.admin.run({action:'reactivate-access',roomId,uid:editorUid},{apply:true})).applied,true);
  assert.deepEqual(f.room[editorUid],editorProfile);
  assert.equal((await f.admin.run({action:'revoke-access',roomId,uid:adminUid},{apply:true})).status,'last-admin');
});
test('inspect and list are read-only and return a stable UID-sorted projection',async()=>{
  const f=fixture({[editorUid]:editorProfile,[adminUid]:adminProfile});
  assert.deepEqual(await f.admin.run({action:'inspect-access',roomId,uid:editorUid}),{
    status:'ok',roomId,uid:editorUid,membership:editorProfile
  });
  assert.deepEqual(await f.admin.run({action:'list-access',roomId}),{
    status:'ok',roomId,members:[
      {uid:'alice',...editorProfile},{uid:'chief',...adminProfile}
    ]
  });
  assert.equal((await f.admin.run({action:'inspect-access',roomId,uid:'missing'})).status,'not-found');
  assert.equal((await f.admin.run({action:'list-access',roomId},{apply:true})).status,'invalid');
  assert.deepEqual(f.writes,[]);
});
test('apply rechecks current room state inside the transaction and never overwrites a concurrent identity',async()=>{
  const f=fixture({[adminUid]:adminProfile});
  f.race(()=>({[editorUid]:{approved:true,role:'viewer',displayName:'Alice'}}));
  assert.equal((await f.admin.run(grant(editorUid,'Alice','editor'),{apply:true})).status,'conflict');
  assert.deepEqual(f.room,{[editorUid]:{approved:true,role:'viewer',displayName:'Alice'}});
});
test('malformed paths, profiles, roles and extra command fields fail closed',async()=>{
  const f=fixture();
  for(const command of [
    grant('bad/uid','Alice'),grant(editorUid,' Alice'),grant(editorUid,'Ａlice'),grant(editorUid,'Alice\tSmith'),grant(editorUid,'Alice\nSmith'),grant(editorUid,'Alice　Smith'),grant(editorUid,'Alice\u00a0Smith'),
    {...grant(editorUid,'Alice'),role:'owner'}, {...grant(editorUid,'Alice'),unexpected:true},
    {action:'revoke-access',roomId:'__proto__',uid:editorUid},
    {action:'list-access',roomId:'room-a',uid:editorUid}
  ])assert.equal((await f.admin.run(command,{apply:true})).status,'invalid');
  const corrupt=fixture({[adminUid]:{approved:true,role:'admin',displayName:'Chief',extra:true}});
  assert.equal((await corrupt.admin.run(grant(editorUid,'Alice'),{apply:true})).status,'unavailable');
  assert.deepEqual(f.reads,[]);
  assert.deepEqual(f.writes,[]);
});
