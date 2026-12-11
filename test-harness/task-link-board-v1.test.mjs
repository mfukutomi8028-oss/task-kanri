import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../security/task-link-board-v1.mjs';
const done='\u5b8c\u4e86',pending='\u672a\u7740\u624b';
const room=()=>({shared:{tasks:{a:{id:'a',revision:2,status:pending},b:{id:'b',revision:3,status:pending},c:{id:'c',revision:4,status:done},d:{id:'d',revision:1,status:pending}}},internal:{workflowV148Rest:{savedViews:{keep:{secret:'not disclosed'}},dependencies:{a:{b:true,c:true,gone:true},gone:{a:true},d:{a:true}},relations:{b:{a:true},gone:{a:true}}},workflowV152Rest:{duplicates:{d:{targetId:'a'}}}},personal:{alice:{secret:'not disclosed'}}});
const board=(r=room())=>({tasks:Object.values(r.shared.tasks).map(({id,revision})=>({id,revision})),taskLinks:model.projectTaskLinkBoardV1(r)});
const index=r=>model.taskLinkBoardIndexV1(board(r));
test('projection exposes only shared reviewed rows, completion and reverse edges, not workflow or private data',()=>{
  const b=board();assert.deepEqual(b.taskLinks.find(x=>x.taskKey==='a'),{taskKey:'a',completed:false,canBePrerequisite:true,canBeRelated:true,prerequisites:[{taskKey:'b',reverse:false},{taskKey:'c',reverse:false},{taskKey:'gone',reverse:true}],related:[{taskKey:'b',forward:false,reverse:true},{taskKey:'gone',forward:false,reverse:true}]});
  assert.equal(JSON.stringify(b.taskLinks).includes('not disclosed'),false);assert.equal(b.taskLinks.length,4);assert.equal(b.taskLinks.find(x=>x.taskKey==='d').canBeRelated,false);assert.equal(model.validTaskLinkBoardV1(b),true);
});
test('completion explanation ignores removed peers, but not live pending tasks',()=>{
  assert.deepEqual(model.taskLinkCompletionV1(index(),'a'),{blockers:['b'],missing:['gone']});
  assert.deepEqual(model.taskLinkCompletionV1(index(),'b'),{blockers:[],missing:[]});
  assert.equal(model.taskLinkCompletionV1(null,'a'),null);
});
test('invalid or incomplete capability is never editable',()=>{
  const b=board();assert.equal(model.validTaskLinkBoardV1({tasks:b.tasks}),true);assert.equal(model.validTaskLinkBoardV1({...b,taskLinks:null}),true);
  assert.equal(model.taskLinkBoardIndexV1({...b,taskLinks:null}),null);
  for(const broken of [b.taskLinks.slice(1),[...b.taskLinks,b.taskLinks[0]],[{...b.taskLinks[0],secret:true},...b.taskLinks.slice(1)],[{...b.taskLinks[0],prerequisites:[{taskKey:'b',reverse:true}]},...b.taskLinks.slice(1)]])assert.equal(model.validTaskLinkBoardV1({...b,taskLinks:broken}),false);
  const r=room();r.internal.workflowV148Rest.dependencies.a.b=false;assert.equal(model.projectTaskLinkBoardV1(r),null);
});
test('prerequisite candidates exclude completed, existing, self and transitive cycle peers',()=>{
  const r=room();r.shared.tasks.e={id:'e',revision:1,status:pending};r.shared.tasks.f={id:'f',revision:1,status:pending};r.internal.workflowV148Rest.dependencies.f={d:true};
  assert.deepEqual(model.taskLinkCandidatesV1(index(r),'a','prerequisite'),['e']);
  assert.equal(model.taskLinkTargetV1(index(r),'a','f','prerequisite',true),null);
  assert.deepEqual(model.taskLinkTargetV1(index(r),'a','e','prerequisite',true),{expectedRevision:2,expected:{forward:false,reverse:false}});
});
test('existing dangling and incoming-only relations retain exact observed pairs for explicit repair or removal',()=>{
  const i=index();assert.deepEqual(model.taskLinkTargetV1(i,'a','gone','prerequisite',false),{expectedRevision:2,expected:{forward:true,reverse:true}});
  assert.deepEqual(model.taskLinkTargetV1(i,'a','gone','related',false),{expectedRevision:2,expected:{forward:false,reverse:true}});
  assert.deepEqual(model.taskLinkTargetV1(i,'a','b','related',true),{expectedRevision:2,expected:{forward:false,reverse:true}});
  assert.equal(model.taskLinkTargetV1(i,'a','gone','related',true),null);
  assert.equal(model.taskLinkTargetV1(i,'a','d','related',true),null);
  assert.deepEqual(model.taskLinkCandidatesV1(i,'a','related'),['b','c']);
});
test('legacy self edges may be explicitly removed, but invalid pairs cannot be forged',()=>{
  const r=room();r.internal.workflowV148Rest.dependencies.a.a=true;r.internal.workflowV148Rest.relations.a={a:true};
  const i=index(r);assert.deepEqual(model.taskLinkTargetV1(i,'a','a','prerequisite',false),{expectedRevision:2,expected:{forward:true,reverse:true}});
  assert.deepEqual(model.taskLinkTargetV1(i,'a','a','related',false),{expectedRevision:2,expected:{forward:true,reverse:true}});
  assert.equal(model.taskLinkTargetV1(i,'a','a','related',true),null);
});
