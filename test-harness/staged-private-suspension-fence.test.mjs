import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePersonalWriteScope} from '../security/staged-personal-write-scope.mjs';
const room=()=>({access:{members:{alice:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'}}}});
const plan=r=>resolvePersonalWriteScope(r,'alice','todos','personalTodoWrites','personalTodoTombstones');
test('persisted suspension markers deny current private scope even with stale approved true',()=>{
 for(const marker of [{suspendedAt:1234},{suspendedByUid:'admin'},{suspendedAt:0}]){const state=room();Object.assign(state.internal.identities.alice,marker);assert.deepEqual(plan(state),{action:'deny',reason:'not-authorized'});}
});
test('unmarked approved viewer still has own collection access',()=>{
 const result=plan(room());assert.notEqual(result.action,'deny');assert.deepEqual(result.records,{});
});
