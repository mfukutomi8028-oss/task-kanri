import test from 'node:test';
import assert from 'node:assert/strict';
import * as review from '../security/staged-shared-status-review.mjs';
import {planStagedSharedStatusRetirement} from '../security/staged-shared-status-write.mjs';
const done='\u5b8c\u4e86',old='Waiting A',next='Review A';
const actor={uid:'alice',roomId:'room-a',now:1796428800000};
const command={kind:'rename-shared',requestId:'opA',baseline:[old,done],status:old,nextStatus:next};
const row=()=>({title:'Synthetic task',description:'Keep',status:old,recurrence:'none',revision:1,completedAt:0,completedMemo:'',history:[{text:'Old history'}]});
const initial=()=>({access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},shared:{tasks:{a:row(),z:row()}},personal:{alice:{statusSettings:{ownerUid:'alice',statuses:[old,done]}},bob:{statusSettings:{ownerUid:'bob',statuses:[old,done]}}}});
function proposal(){const room=initial(),r=review.reviewStagedSharedStatusRetirement(room,command,actor);assert.equal(r.status,'ready');const result=planStagedSharedStatusRetirement(room,{...command,confirmation:r.confirmation},actor);assert.equal(result.action,'commit');return result;}
function evidence(){assert.equal(typeof review.createStagedSharedStatusCommitEvidence,'function','missing exact commit evidence');return review.createStagedSharedStatusCommitEvidence();}
const reverse=value=>Array.isArray(value)?value.map(reverse):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).reverse().map(([key,child])=>[key,reverse(child)])):value;
test('exact candidate evidence verifies JSON snapshots regardless of key insertion order',()=>{
 const proof=evidence(),candidate=proposal();assert.equal(proof.capture(candidate),true);assert.equal(proof.matches(candidate.room),true);assert.equal(proof.matches(reverse(candidate.room)),true);
});
test('partial commit with intact parent and child receipts but old own settings cannot prove exact persistence',()=>{
 const proof=evidence(),candidate=proposal();assert.equal(proof.capture(candidate),true);
 const partial=structuredClone(candidate.room);partial.personal.alice.statusSettings.statuses=[old,done];assert.equal(proof.matches(partial),false);
});
test('changed task, missing history or receipt, peer settings and unrelated records fail exact readback',()=>{
 const proof=evidence(),candidate=proposal();assert.equal(proof.capture(candidate),true);
 for(const mutate of [r=>{r.shared.tasks.z.status=old;},r=>{r.shared.tasks.z.history.pop();},r=>{delete r.operations.personalStatusSettingsWrites.alice.opA;},r=>{r.personal.bob.statusSettings.statuses.reverse();},r=>{r.internal.extra='Unexpected';}]){const copy=structuredClone(candidate.room);mutate(copy);assert.equal(proof.matches(copy),false);}
});
test('transaction callback retries replace or clear previous candidate proof and never retain a stale commit',()=>{
 const proof=evidence(),candidate=proposal();assert.equal(proof.matches(candidate.room),false);assert.equal(proof.capture(candidate),true);
 assert.equal(proof.capture({action:'deny',reason:'stale-status-review'}),false);assert.equal(proof.matches(candidate.room),false);
 const newer=structuredClone(candidate);newer.room.internal.extension='New callback';assert.equal(proof.capture(newer),true);assert.equal(proof.matches(candidate.room),false);assert.equal(proof.matches(newer.room),true);
 assert.equal(proof.capture({action:'replayed',count:2}),false);assert.equal(proof.matches(newer.room),false);
});
test('candidate capture is immutable, rejects unbounded or non-JSON snapshots and clears on invalid capture',()=>{
 const proof=evidence(),candidate=proposal(),original=structuredClone(candidate.room);assert.equal(proof.capture(candidate),true);
 candidate.room.shared.tasks.z.title='Mutated after callback';assert.equal(proof.matches(original),true);assert.equal(proof.matches(candidate.room),false);
 for(const room of [null,[],{extension:'x'.repeat(2097152)},{value:undefined},{nested:new Date(0)}]){assert.equal(proof.matches(room),false);assert.equal(proof.capture({action:'commit',room}),false);assert.equal(proof.matches(original),false);assert.equal(proof.capture({action:'commit',room:original}),true);}
});
