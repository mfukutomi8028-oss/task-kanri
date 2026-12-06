import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('../security/task-collection-fields-v1.mjs').catch(error=>{if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;return {};});
const {projectTaskCollectionsV1,validTaskCollectionsV1,snapshotTaskCollectionDraftV1,resolveTaskCollectionDraftV1,taskCollectionChangeAllowedV1}=mod;
const before={tags:['Network'],checklist:[{id:'item-a',text:'Inspect',done:true},{id:'item-b',text:'Report',done:false}]};
const draft={tags:['IT','Network'],checklist:[{id:'item-b',text:'Report updated',done:true},{id:'',text:'New',done:false}]};
test('projects missing RTDB lists as empty and preserves reviewed stored data',()=>{
  assert.deepEqual(projectTaskCollectionsV1({title:'Task'}),{tags:[],checklist:[]});
  assert.deepEqual(projectTaskCollectionsV1({...before,history:[{text:'old'}]}),before);
  assert.equal(projectTaskCollectionsV1({tags:null}),null);
  assert.equal(projectTaskCollectionsV1({checklist:[{text:'Legacy',done:false}]}),null);
  assert.equal(projectTaskCollectionsV1({checklist:[{...before.checklist[0],extra:true}]}),null);
});
test('rejects malformed, sparse, oversized and duplicate stored IDs',()=>{
  for(const value of [{...before,tags:new Array(1)},{...before,tags:Array(21).fill('x')},{...before,tags:['\n']},{...before,checklist:[{id:'item-a',text:'One',done:1}]},{...before,checklist:[before.checklist[0],before.checklist[0]]},{...before,checklist:[{id:'',text:'New',done:false}]},{...before,checklist:[{id:'item-a',text:'a\nb',done:true}]}])assert.equal(validTaskCollectionsV1(value),false);
  assert.equal(validTaskCollectionsV1(draft,{draft:true}),true);
});
test('only existing same-task IDs can be retained; new IDs are server supplied',()=>{
  assert.equal(taskCollectionChangeAllowedV1(draft,before),true);
  assert.equal(taskCollectionChangeAllowedV1({...draft,checklist:[{id:'foreign',text:'x',done:false}]},before),false);
  const next=resolveTaskCollectionDraftV1(draft,index=>'new-'+index);
  assert.deepEqual(next,{tags:['IT','Network'],checklist:[{id:'item-b',text:'Report updated',done:true},{id:'new-1',text:'New',done:false}]});
  assert.equal(resolveTaskCollectionDraftV1(draft,()=> 'item-b'),null);
  assert.equal(resolveTaskCollectionDraftV1(draft,()=> ''),null);
});
test('empty lists are a deliberate clear; preserved IDs and order are not normalized',()=>{
  assert.equal(taskCollectionChangeAllowedV1({tags:[],checklist:[]},before),true);
  assert.deepEqual(resolveTaskCollectionDraftV1(before,()=>{throw Error('must not allocate');}),before);
  assert.deepEqual(resolveTaskCollectionDraftV1({tags:[' A '],checklist:[]},()=>''),{tags:[' A '],checklist:[]});
});
test('snapshot isolates and freezes each submitted checklist item',()=>{
  const mutable=structuredClone(draft),saved=snapshotTaskCollectionDraftV1(mutable);
  assert.deepEqual(saved,draft);mutable.tags.push('late');mutable.checklist[0].done=false;
  assert.deepEqual(saved,draft);assert.ok(Object.isFrozen(saved)&&Object.isFrozen(saved.tags)&&Object.isFrozen(saved.checklist)&&Object.isFrozen(saved.checklist[0]));
  assert.equal(snapshotTaskCollectionDraftV1({tags:[],checklist:[{id:'bad',text:'',done:false}]}),null);
});
