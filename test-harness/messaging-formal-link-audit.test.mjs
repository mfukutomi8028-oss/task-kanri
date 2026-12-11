import test from 'node:test';
import assert from 'node:assert/strict';
import * as audit from '../security/messaging-formal-link-audit.mjs';

const p='p_'+'1'.repeat(32), q='p_'+'2'.repeat(32);
const roomId='test-room';
const binding=(uid,personId,displayName,active=true)=>({uid,roomId,personId,displayName,approved:active,active});
const account=(uid,provider='password')=>({uid,disabled:false,emailVerified:provider==='password',providerIds:provider==='anonymous'?[]:[provider]});
function fixture(){return {roomId,
  roster:{revision:7,people:{[p]:{displayName:'Alice'},[q]:{displayName:'Bob'}}},
  memberships:{formalA:{approved:true,role:'editor',displayName:'Alice'},formalB:{approved:true,role:'viewer',displayName:'Bob'}},
  bindings:{oldA:binding('oldA',p,'Alice'),oldA2:binding('oldA2',p,'Alice'),oldB:binding('oldB',q,'Bob')},
  accounts:{formalA:account('formalA'),formalB:account('formalB'),oldA:account('oldA','anonymous'),oldA2:account('oldA2','anonymous'),oldB:account('oldB','anonymous')},
  mappings:[{legacyUid:'oldA',formalUid:'formalA',personId:p},{legacyUid:'oldB',formalUid:'formalB',personId:q}]};}
const inspect=input=>{assert.equal(typeof audit.inspectMessagingFormalLinks,'function','missing read-only audit');return audit.inspectMessagingFormalLinks(input);};
const resultFor=(result,row)=>result.rows.find(x=>x.row===row);
const reasons=(result,row)=>resultFor(result,row).reasons;

test('explicit reviewed inventory yields review candidates, not permissions or writes',()=>{
  const input=fixture(), before=structuredClone(input),result=inspect(input);
  assert.deepEqual(result,{status:'reviewable',productionReady:false,counts:{total:2,reviewable:2,alreadyLinked:0,blocked:0,unmapped:0},rows:[{row:1,status:'reviewable',reasons:[]},{row:2,status:'reviewable',reasons:[]}]});
  assert.deepEqual(input,before);
});
test('missing mapping is not inferred from matching display names',()=>{
  const input=fixture();input.mappings.pop();const result=inspect(input);
  assert.equal(result.status,'blocked');assert.equal(result.counts.unmapped,1);assert.equal(result.counts.total,1);
});
test('same-name approved accounts require explicit resolution',()=>{
  const input=fixture();input.memberships.formalC={approved:true,role:'editor',displayName:'Alice'};input.accounts.formalC=account('formalC');
  assert.ok(reasons(inspect(input),1).includes('ambiguous-board-label'));
});
test('repeated target UID or person is blocked on every affected row',()=>{
  const input=fixture();input.mappings.push({...input.mappings[0],legacyUid:'oldA2'});const r=inspect(input);
  for(const i of [1,3]){assert.ok(reasons(r,i).includes('duplicate-formal-uid'));assert.ok(reasons(r,i).includes('duplicate-person'));}
  assert.equal(r.counts.blocked,2);
});
test('mismatched explicit person or old inactive binding is never guessed or reactivated',()=>{
  const a=fixture();a.mappings[0].personId=q;assert.ok(reasons(inspect(a),1).includes('legacy-binding-mismatch'));
  const b=fixture();b.bindings.oldA=binding('oldA',p,'Alice',false);assert.ok(reasons(inspect(b),1).includes('legacy-binding-inactive'));
});
test('formal account must be enabled, verified and have password provider',()=>{
  for(const patch of [{disabled:true},{emailVerified:false},{providerIds:[]},{providerIds:['google.com']}]){
    const input=fixture();Object.assign(input.accounts.formalA,patch);assert.ok(reasons(inspect(input),1).includes('formal-account-ineligible'));
  }
});
test('missing or unapproved room membership and label mismatch block review',()=>{
  for(const patch of [{approved:false},{displayName:'Other'}]){
    const input=fixture();Object.assign(input.memberships.formalA,patch);assert.equal(resultFor(inspect(input),1).status,'blocked');
  }
  const invalid=fixture();invalid.memberships.formalA.role='unknown';assert.equal(inspect(invalid).status,'invalid-inventory');
  const input=fixture();delete input.memberships.formalA;assert.ok(reasons(inspect(input),1).includes('formal-membership-ineligible'));
});
test('existing exact active binding is reported as already linked; conflicting or revoked target is blocked',()=>{
  const input=fixture();input.bindings.formalA=binding('formalA',p,'Alice');assert.equal(resultFor(inspect(input),1).status,'already-linked');
  input.bindings.formalA=binding('formalA',q,'Bob');assert.ok(reasons(inspect(input),1).includes('target-binding-conflict'));
  input.bindings.formalA=binding('formalA',p,'Alice',false);assert.ok(reasons(inspect(input),1).includes('target-binding-inactive'));
});
test('an already active formal account for the same person is not silently duplicated',()=>{
  const input=fixture();input.accounts.otherFormal=account('otherFormal');input.bindings.otherFormal=binding('otherFormal',p,'Alice');
  assert.ok(reasons(inspect(input),1).includes('other-formal-account'));
});
test('incomplete account inventory, wrong room or corrupt roster fail closed',()=>{
  for(const mutate of [v=>{delete v.accounts.oldA2;},v=>{v.bindings.oldA.roomId='other';},v=>{v.roster.people[q].displayName='Alice';},v=>{v.bindings.oldA=null;},v=>{v.accounts.oldA.uid='different';},v=>{delete v.roster.revision;},v=>{v.accounts.formalA.providerIds=null;}]){
    const input=fixture();mutate(input);const result=inspect(input);assert.equal(result.status,'invalid-inventory');assert.equal(result.productionReady,false);assert.deepEqual(result.rows,[]);
  }
});
test('existing UID retained by an independently verified formal account is recognized without a second person',()=>{
  const input=fixture();delete input.memberships.formalA;input.memberships.oldA={approved:true,role:'editor',displayName:'Alice'};input.accounts.oldA=account('oldA');input.mappings[0].formalUid='oldA';
  assert.equal(resultFor(inspect(input),1).status,'already-linked');
});
test('results contain row numbers and counts only, not identities, tokens or record bodies',()=>{
  const input=fixture();const result=inspect(input),text=JSON.stringify(result);for(const value of [roomId,p,q,'Alice','Bob','oldA','formalA'])assert.equal(text.includes(value),false);
  input.accounts.formalA.email='private@example.invalid';assert.equal(inspect(input).status,'invalid-inventory');
});

test('formal board storage label policy rejects otherwise matching incompatible legacy names',()=>{
  for(const name of ['Alice A','abcdefghijklmn','\uff21lice']){
    const input=fixture();input.roster.people[p].displayName=name;input.memberships.formalA.displayName=name;input.bindings.oldA.displayName=name;input.bindings.oldA2.displayName=name;
    assert.ok(reasons(inspect(input),1).includes('formal-label-ineligible'));
  }
});
