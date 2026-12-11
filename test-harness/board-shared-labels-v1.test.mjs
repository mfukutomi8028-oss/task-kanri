import test from 'node:test';
import assert from 'node:assert/strict';
import * as codec from '../board-shared-labels-v1.mjs';

test('category key escaping preserves original labels, order and literal percent sequences',()=>{
  const values=['Web/HP','Web%2FHP','PC.1','A#B','A$B','[PC]','\u96fb\u5b50\u30ab\u30eb\u30c6'];
  const encoded=codec.encodeSharedLabels(values,'categories');
  assert.equal(encoded['n_web%2Fhp'].name,'Web/HP');
  assert.equal(encoded['n_web%252fhp'].name,'Web%2FHP');
  assert.equal(Object.keys(encoded).length,7);
  assert.deepEqual(codec.decodeSharedLabels(encoded,'categories'),values);
});
test('numeric and Japanese user labels retain exact approved names',()=>{
  const users=['10','Alice','\u5c71\u7530'];
  const encoded=codec.encodeSharedLabels(users,'users');
  assert.deepEqual(Object.keys(encoded),['n_10','n_alice','n_\u5c71\u7530']);
  assert.deepEqual(codec.decodeSharedLabels(encoded,'users'),users);
});
test('duplicate normalized names and malformed input are rejected before writing',()=>{
  for(const values of [[],['A','a'],['A B','AB'],['a',,'b'],[' bad'],['\uff21'],['x\ny'],['x'.repeat(21)],['constructor']])assert.throws(()=>codec.encodeSharedLabels(values,'categories'),/invalid-shared-labels/);
  assert.throws(()=>codec.encodeSharedLabels(['A B'],'users'),/invalid-shared-labels/);
});
test('map key substitution, invalid position and unknown fields are rejected',()=>{
  for(const bad of [null,[],{},['A'],{n_b:{name:'A',position:0}},{n_a:{name:'A',position:-1}},{n_a:{name:'A',position:1.5}},{n_a:{name:'A',position:0,secret:'x'}}])assert.throws(()=>codec.decodeSharedLabels(bad,'users'),/invalid-shared-labels/);
});
test('equal positions and unordered keys have deterministic presentation order',()=>{
  assert.deepEqual(codec.decodeSharedLabels({n_b:{name:'B',position:5},n_a:{name:'A',position:5},n_c:{name:'C',position:1}},'users'),['C','A','B']);
});
test('color keys retain numeric labels, orphan defaults and exact valid color strings',()=>{
  const colors={'10':'#123456',Alice:'rgba(1, 2, 3, 0.5)',Other:'#abc'};
  const encoded=codec.encodeSharedColors(colors);
  assert.deepEqual(encoded.n_10,{name:'10',color:'#123456'});
  assert.deepEqual(codec.decodeSharedColors(encoded),colors);
  assert.deepEqual(codec.decodeSharedColors(codec.encodeSharedColors({})),{});
  assert.throws(()=>codec.decodeSharedColors({n_alice:{name:'Alice',color:'url(x)'}}),/invalid-shared-labels/);
  assert.throws(()=>codec.decodeSharedColors({n_bob:{name:'Alice',color:'#abc'}}),/invalid-shared-labels/);
});
test('ordinary record patches keep every prior name and emit only leaf paths',()=>{
  const patch=codec.planSharedLabelPatch('categories',['Web/HP','PC','New'],['PC','Web/HP']);
  assert.deepEqual(patch,{'categories/n_web%2Fhp':{name:'Web/HP',position:0},'categories/n_pc':{name:'PC',position:1},'categories/n_new':{name:'New',position:2}});
  for(const values of [['PC'],['pc','Web/HP']])assert.throws(()=>codec.planSharedLabelPatch('categories',values,['PC','Web/HP']),/invalid-shared-labels/);
});
