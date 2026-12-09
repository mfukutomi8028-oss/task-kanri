import test from 'node:test';
import assert from 'node:assert/strict';
import {validTaskLinkIntentV1,readTaskLinkGraphV1,projectTaskLinksV1,reviewTaskCompletionLinksV1,planTaskLinkGraphV1} from '../security/task-link-wire-v1.mjs';
const done='\u5b8c\u4e86',pending='\u672a\u7740\u624b';
const room=()=>({shared:{tasks:{a:{id:'a',revision:2,status:pending},b:{id:'b',revision:3,status:pending},c:{id:'c',revision:4,status:done}}},internal:{workflowV148Rest:{savedViews:{keep:{x:1}},dependencies:{a:{gone:true,c:true}},relations:{b:{a:true}}},workflowV152Rest:{duplicates:{}}}});
const cmd=(more={})=>({kind:'prerequisite',requestId:'link-1',taskKey:'a',peerKey:'b',expectedRevision:2,expected:{forward:false,reverse:false},linked:true,...more});
test('wire rejects forged ownership, malformed IDs, unexpected fields and self additions',()=>{
  assert.equal(validTaskLinkIntentV1(cmd()),true);
  for(const x of [cmd({uid:'bob'}),cmd({peerKey:'__proto__'}),cmd({peerKey:'a'}),cmd({expected:{forward:false,reverse:false,extra:true}}),cmd({expectedRevision:-1}),cmd({linked:'true'})])assert.equal(validTaskLinkIntentV1(x),false);
});
test('projection distinguishes missing prerequisites and incoming-only related edges',()=>{
  const r=room();assert.deepEqual(projectTaskLinksV1(r).find(x=>x.taskKey==='a'),{taskKey:'a',prerequisites:['c','gone'],related:[{taskKey:'b',forward:false,reverse:true}]});
  assert.deepEqual(reviewTaskCompletionLinksV1(r,'a'),{blockers:[],missing:['gone']});
  r.shared.tasks.c.status=pending;assert.deepEqual(reviewTaskCompletionLinksV1(r,'a'),{blockers:['c'],missing:['gone']});
});
test('malformed dependencies are unavailable, not treated as empty; unrelated malformed relations do not waive completion guard',()=>{
  const r=room();r.internal.workflowV148Rest.dependencies.a.c=false;assert.equal(readTaskLinkGraphV1(r),null);assert.equal(reviewTaskCompletionLinksV1(r,'a'),null);assert.equal(planTaskLinkGraphV1(r,cmd()),null);
  const clean=room();clean.internal.workflowV148Rest.relations.b=42;assert.equal(projectTaskLinksV1(clean),null);assert.deepEqual(reviewTaskCompletionLinksV1(clean,'a'),{blockers:[],missing:['gone']});
});
test('new prerequisite preserves every existing edge and unrelated migrated field without mutating input',()=>{
  const r=room(),before=structuredClone(r),next=planTaskLinkGraphV1(r,cmd());assert.deepEqual(next,{...r.internal.workflowV148Rest,dependencies:{a:{gone:true,c:true,b:true}}});assert.deepEqual(r,before);
});
test('rejects transitive cycles, completed and nonexistent prerequisites, and stale baseline or source revision',()=>{
  const r=room();r.internal.workflowV148Rest.dependencies.b={c:true};r.internal.workflowV148Rest.dependencies.c={a:true};
  assert.equal(planTaskLinkGraphV1(r,cmd()),null);
  for(const x of [cmd({peerKey:'c',expected:{forward:true,reverse:false}}),cmd({peerKey:'missing'}),cmd({expectedRevision:1}),cmd({expected:{forward:true,reverse:false}})])assert.equal(planTaskLinkGraphV1(room(),x),null);
});
test('removes legacy missing or self prerequisites explicitly without clearing unrelated data',()=>{
  const r=room();r.internal.workflowV148Rest.dependencies.a.a=true;
  const next=planTaskLinkGraphV1(r,cmd({peerKey:'gone',linked:false,expected:{forward:true,reverse:false}}));assert.deepEqual(next.dependencies,{a:{c:true,a:true}});
  const self=planTaskLinkGraphV1(r,cmd({peerKey:'a',linked:false,expected:{forward:true,reverse:true}}));assert.deepEqual(self.dependencies,{a:{c:true,gone:true}});
});
test('related links repair or remove both directions atomically and preserve other edges',()=>{
  const r=room();r.internal.workflowV148Rest.relations.b.c=true;
  const add=cmd({kind:'related',expected:{forward:false,reverse:true}}),next=planTaskLinkGraphV1(r,add);assert.deepEqual(next.relations,{a:{b:true},b:{a:true,c:true}});
  const clear=cmd({kind:'related',linked:false,expected:{forward:false,reverse:true}});assert.deepEqual(planTaskLinkGraphV1(r,clear).relations,{b:{c:true}});
  assert.equal(planTaskLinkGraphV1(r,cmd({kind:'related'})),null);
});
test('related links do not impose completion restrictions and cannot add duplicate or missing targets',()=>{
  const r=room();r.internal.workflowV148Rest.relations.a={b:true};assert.deepEqual(reviewTaskCompletionLinksV1(r,'a'),{blockers:[],missing:['gone']});
  r.internal.workflowV152Rest.duplicates.c={targetId:'b'};
  assert.equal(planTaskLinkGraphV1(r,cmd({kind:'related',peerKey:'c'})),null);assert.equal(planTaskLinkGraphV1(r,cmd({kind:'related',peerKey:'missing'})),null);
});
