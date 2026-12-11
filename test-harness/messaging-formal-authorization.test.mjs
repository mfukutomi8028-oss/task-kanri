import test from 'node:test';
import assert from 'node:assert/strict';
import * as authz from '../security/messaging-authorization.mjs';
const roomId='test-room',uid='formalA',p='p_'+'1'.repeat(32),q='p_'+'2'.repeat(32);
function fixture(){
  const identity={uid,sub:uid,email_verified:true,firebase:{sign_in_provider:'password'}};
  const authority={membership:{approved:true,role:'editor',displayName:'Alice'},binding:{uid,roomId,personId:p,displayName:'Alice',approved:true,active:true},person:{personId:p,displayName:'Alice'}};
  const calls=[];
  return {identity,authority,calls,args:{token:'synthetic-token',roomId,expectedPersonId:p,verifyToken:async(token,revoked)=>{calls.push(['verify',token,revoked]);return identity;},readAuthority:async scope=>{calls.push(['read',scope]);return authority;}}};
}
const check=async f=>{assert.equal(typeof authz.readFormalMessagingActor,'function','formal gate missing');return authz.readFormalMessagingActor(f.args);};
test('verified formal identity requires authoritative room and UID projection',async()=>{
  const f=fixture();const actor=await check(f);
  assert.deepEqual(actor,{uid,roomId,personId:p,role:'editor'});assert.ok(Object.isFrozen(actor));
  assert.deepEqual(f.calls,[['verify','synthetic-token',true],['read',{roomId,uid}]]);
});
test('viewer and admin retain messaging eligibility, not board write authority',async()=>{
  for(const role of ['viewer','admin']){const f=fixture();f.authority.membership.role=role;assert.deepEqual(await check(f),{uid,roomId,personId:p,role});}
});
test('anonymous, unverified, mismatched subject and unexpected providers stop before data reads',async()=>{
  for(const patch of [{firebase:{sign_in_provider:'anonymous'}},{firebase:{sign_in_provider:'google.com'}},{firebase:{}},{email_verified:false},{email_verified:'true'},{sub:'other'},{uid:'__proto__'},{uid:'a/b'}]){
    const f=fixture();Object.assign(f.identity,patch);assert.equal(await check(f),null);assert.equal(f.calls.length,1);
  }
});
test('invalid room, token, person or missing adapters cannot trigger a read or verifier',async()=>{
  for(const patch of [{roomId:'a/b'},{roomId:'constructor'},{roomId:' test-room'},{token:''},{token:'bad token'},{expectedPersonId:'wrong'},{readAuthority:undefined},{verifyToken:undefined}]){
    const f=fixture();Object.assign(f.args,patch);assert.equal(await check(f),null);assert.equal(f.calls.length,0);
  }
});
test('verification failure and read failure are fail-closed',async()=>{
  const f=fixture();f.args.verifyToken=async()=>{throw Error('verification failed');};assert.equal(await check(f),null);assert.deepEqual(f.calls,[]);
  const g=fixture();g.args.readAuthority=async()=>{throw Error('read failed');};assert.equal(await check(g),null);
});
test('membership must be active, known role, and canonical display label',async()=>{
  for(const patch of [{approved:false},{approved:'true'},{role:'owner'},{displayName:' Alice'},{displayName:'Alice A'},{displayName:'abcdefghijklmn'},{displayName:'\uff21lice'}]){
    const f=fixture();Object.assign(f.authority.membership,patch);assert.equal(await check(f),null);
  }
});
test('binding must match exact current UID, room, person and active approval',async()=>{
  for(const patch of [{uid:'other'},{roomId:'other-room'},{personId:q},{displayName:'Other'},{approved:false},{active:false},{active:'true'}]){
    const f=fixture();Object.assign(f.authority.binding,patch);assert.equal(await check(f),null);
  }
});
test('a matching label alone never substitutes for the exact approved roster person',async()=>{
  for(const person of [null,{personId:q,displayName:'Alice'},{personId:p,displayName:'Other'}]){const f=fixture();f.authority.person=person;assert.equal(await check(f),null);}
  const f=fixture();f.args.expectedPersonId=q;assert.equal(await check(f),null);
});
test('missing and malformed authoritative records fail closed',async()=>{
  for(const key of ['membership','binding','person'])for(const invalid of [null,[],false,{}]){
    const f=fixture();f.authority[key]=invalid;assert.equal(await check(f),null);
  }
  const f=fixture();f.args.readAuthority=async()=>null;assert.equal(await check(f),null);
});
test('re-evaluating after membership revocation, binding revocation or identity replacement never reuses authorization',async()=>{
  for(const change of [f=>{f.authority.membership.approved=false;},f=>{f.authority.binding.active=false;},f=>{f.identity.uid='other';f.identity.sub='other';}]){
    const f=fixture();assert.ok(await check(f));change(f);assert.equal(await check(f),null);assert.equal(f.calls.filter(c=>c[0]==='read').length,2);
  }
});
test('only verified-token identity supplies the lookup key; a client UID cannot replace it',async()=>{
  const f=fixture();f.args.uid='other';f.args.displayName='Other';assert.equal(await check(f),null);assert.deepEqual(f.calls,[]);
});
