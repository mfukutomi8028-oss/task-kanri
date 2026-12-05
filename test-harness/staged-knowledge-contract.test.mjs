import test from 'node:test';
import assert from 'node:assert/strict';
import {validStagedKnowledgeValues,validStagedKnowledgeRecord,validStagedKnowledgeIntent,inspectStagedKnowledgeLink} from '../security/staged-knowledge-contract.mjs';

const values=()=>({title:'Guide',summary:'  Summary\n',symptom:'Issue',action:'Step\t1\r\nStep 2',checkpoint:''});
const row=()=>({...values(),id:'knowledgeA',taskId:'taskA',author:'Editor',revision:1,createdAt:1700000000000});
const create=()=>({kind:'create',requestId:'requestA',taskKey:'taskA',expectedTaskRevision:1,values:values()});
const edit=()=>({...create(),kind:'edit',knowledgeId:'knowledgeA',expectedKnowledgeRevision:1});
const unlink=()=>{const {values:ignored,...intent}=edit();return {...intent,kind:'unlink'};};
const room=()=>({shared:{tasks:{taskA:{id:'taskA',knowledgeId:'knowledgeA'},taskB:{id:'taskB',knowledgeId:''}},knowledge:{knowledgeA:row()}},personal:{uid:{reminders:{}}}});
const deny={status:'unreviewed'};

test('accepts exact content without silently normalizing whitespace',()=>{
  const input=values(),before=structuredClone(input);
  assert.equal(validStagedKnowledgeValues(input),true);
  assert.deepEqual(input,before);
  assert.equal(validStagedKnowledgeValues({...input,title:'x'.repeat(120),summary:'x'.repeat(2000),checkpoint:'x'.repeat(8192)}),true);
  assert.equal(validStagedKnowledgeValues({...input,title:'\u77e5\u8b58 \ud83d\udcd8'}),true);
});
test('rejects unknown, missing, coerced, oversized or unsafe content',()=>{
  const {action,...missing}=values();
  for(const input of [missing,{...values(),extra:true},{...values(),title:' '},{...values(),title:' padded '},{...values(),title:'line\n2'},{...values(),title:'x'.repeat(121)},{...values(),summary:1},{...values(),symptom:'x'.repeat(2001)},{...values(),action:'x'.repeat(2001)},{...values(),checkpoint:'x'.repeat(8193)},{...values(),action:'bad\u0000'},{...values(),action:'bad\u007f'},{...values(),action:'\ud800'},null,[]]){
    assert.equal(validStagedKnowledgeValues(input),false);
  }
});
test('accepts only the three exact command shapes and incrementable revisions',()=>{
  for(const intent of [create(),edit(),unlink()])assert.equal(validStagedKnowledgeIntent(intent),true);
  for(const intent of [{...create(),uid:'editor'},{...edit(),roomId:'other'},{...unlink(),path:'shared/knowledge'},{...unlink(),values:values()},{...create(),knowledgeId:'knowledgeA'},{...create(),expectedTaskRevision:0},{...create(),expectedTaskRevision:Number.MAX_SAFE_INTEGER},{...edit(),expectedKnowledgeRevision:1.5},{...edit(),expectedKnowledgeRevision:0},{...create(),requestId:'bad/id'},{...create(),taskKey:'__proto__'},{...edit(),knowledgeId:'a/b'},{...edit(),knowledgeId:'x'.repeat(769)},{...create(),kind:'delete'}])assert.equal(validStagedKnowledgeIntent(intent),false);
});
test('validates canonical record keys, author, timestamp and revision without migration coercion',()=>{
  assert.equal(validStagedKnowledgeRecord(row(),'knowledgeA','taskA'),true);
  for(const input of [{...row(),id:'other'},{...row(),taskId:'taskB'},{...row(),author:' '},{...row(),author:'Editor\n'},{...row(),author:'x'.repeat(65)},{...row(),revision:0},{...row(),revision:'1'},{...row(),revision:Number.MAX_SAFE_INTEGER},{...row(),createdAt:0},{...row(),createdAt:Infinity},{...row(),unreviewedField:true}])assert.equal(validStagedKnowledgeRecord(input,'knowledgeA','taskA'),false);
});
test('returns minimal structural bilateral link and leaves the snapshot unchanged',()=>{
  const input=room(),before=structuredClone(input);
  assert.deepEqual(inspectStagedKnowledgeLink(input,'taskA'),{status:'linked',knowledgeId:'knowledgeA'});
  assert.deepEqual(input,before);
});
test('accepts an unlinked staged task with absent or empty link only',()=>{
  for(const target of [{id:'taskA'},{id:'taskA',knowledgeId:''}]){
    assert.deepEqual(inspectStagedKnowledgeLink({shared:{tasks:{taskA:target}}},'taskA'),{status:'unlinked'});
  }
});
test('rejects dangling, reverse-only, mismatched and duplicate links',()=>{
  for(const change of [r=>delete r.shared.knowledge.knowledgeA,r=>delete r.shared.tasks.taskA.knowledgeId,r=>r.shared.knowledge.knowledgeA.taskId='taskB',r=>r.shared.knowledge.knowledgeB={...row(),id:'knowledgeB'},r=>r.shared.tasks.taskB.knowledgeId='knowledgeA',r=>r.shared.knowledge.knowledgeA.extra='legacy',r=>r.shared.tasks.taskA.id='taskB']){
    const input=room();change(input);const before=structuredClone(input);
    assert.deepEqual(inspectStagedKnowledgeLink(input,'taskA'),deny);
    assert.deepEqual(input,before);
  }
});
test('fails closed on malformed maps, invalid link types and unsafe keys',()=>{
  for(const change of [r=>r.shared.knowledge=null,r=>r.shared.tasks=[],r=>r.shared.tasks.taskB.knowledgeId=0,r=>r.shared.knowledge.knowledgeB={taskId:[]},r=>r.shared.knowledge['bad/key']={taskId:''},r=>r.shared.tasks.taskB=null]){
    const input=room();change(input);assert.deepEqual(inspectStagedKnowledgeLink(input,'taskA'),deny);
  }
  assert.deepEqual(inspectStagedKnowledgeLink(room(),'missing'),deny);
  assert.deepEqual(inspectStagedKnowledgeLink(room(),'constructor'),deny);
});
test('denies oversized maps but allows the exact 500-row bound',()=>{
  for(const collection of ['tasks','knowledge']){
    const input=room(),rows=input.shared[collection];
    while(Object.keys(rows).length<500)rows['other'+Object.keys(rows).length]={};
    assert.deepEqual(inspectStagedKnowledgeLink(input,'taskA'),{status:'linked',knowledgeId:'knowledgeA'});
    rows.overflow={};
    assert.deepEqual(inspectStagedKnowledgeLink(input,'taskA'),deny);
  }
});
