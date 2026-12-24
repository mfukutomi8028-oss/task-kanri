import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorkflowDependencyOrder} from '../board-workflow-scope-v1.mjs';
import {planInitialWorkflowDependencyOrder} from '../security/native-login-room-readiness-v1.mjs';

test('new dependency certificate is deterministic, complete, and iterative',()=>{
 const graph={c:{d:true},d:{a:true},a:{b:true}};
 const before=JSON.stringify(graph),cert=buildWorkflowDependencyOrder(graph);
 assert.equal(JSON.stringify(graph),before);
 assert.deepEqual(cert,buildWorkflowDependencyOrder({a:{b:true},d:{a:true},c:{d:true}}));
 assert.deepEqual(cert.incoming,{b:{a:true},a:{d:true},d:{c:true}});
 for(const [from,peers] of Object.entries(graph))for(const to of Object.keys(peers))assert.ok(cert.ranks[from]<cert.ranks[to]);
 assert.deepEqual(buildWorkflowDependencyOrder({}),{incoming:{},ranks:{}});
 assert.deepEqual(buildWorkflowDependencyOrder(null),{incoming:{},ranks:{}});
 const inheritedNames=buildWorkflowDependencyOrder({toString:{valueOf:true},valueOf:{hasOwnProperty:true}});
 assert.deepEqual(inheritedNames.incoming,{valueOf:{toString:true},hasOwnProperty:{valueOf:true}});
 assert.equal(Object.hasOwn(Object.prototype.valueOf,'toString'),false);
 const chain=Object.fromEntries(Array.from({length:12000},(_,i)=>['a'+i,{['a'+(i+1)]:true}]));
 const long=buildWorkflowDependencyOrder(chain);
 assert.equal(Object.keys(long.ranks).length,12001);assert.equal(long.ranks.a12000,12000);
});
test('new dependency certificate fails closed for malformed, unknown and cyclic inputs',()=>{
 for(const graph of [[],new Date(),{a:{}},{a:{a:true}},{a:{b:false}},JSON.parse('{"__proto__":{"a":true}}'),{a:{constructor:true}}])
  assert.throws(()=>buildWorkflowDependencyOrder(graph),/invalid-workflow-graph/);
 assert.throws(()=>buildWorkflowDependencyOrder({a:{b:true}},id=>id==='a'),/invalid-workflow-graph/);
 assert.throws(()=>buildWorkflowDependencyOrder({a:{b:true},b:{c:true},c:{a:true}}),/dependency-cycle/);
});
test('new shared certificate reports a cycle in the frozen legacy inventory without data changes',()=>{
 const room={meta:{users:['Alice']},tasks:{a:{id:'a'},b:{id:'b'},c:{id:'c'}},workflowV148:{dependencies:{a:{b:true},b:{a:true,c:true}}}};
 const before=JSON.stringify(room),p=planInitialWorkflowDependencyOrder(room);
 assert.equal(p.status,'REVIEW');assert.equal(p.issues.workflowDependencyCycle,1);
 assert.equal(Object.hasOwn(p,'workflowDependencyOrderV1'),false);assert.equal(JSON.stringify(room),before);
 room.workflowV148.dependencies={a:{b:true},b:{c:true}};
 const clear=planInitialWorkflowDependencyOrder(room);
 assert.equal(clear.status,'CLEAR');assert.deepEqual(clear.workflowDependencyOrderV1,{b:{incoming:{b:{a:true},c:{b:true}},ranks:{a:0,b:1,c:2}}});
});
