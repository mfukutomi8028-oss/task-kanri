import test from 'node:test';
import assert from 'node:assert/strict';
import * as codec from '../board-shared-templates-v1.mjs';

const row=(id,extra={})=>({id,name:'Name',title:'Title',priority:'\u4e2d',category:'IT',tags:'',description:'First\nSecond',checklist:'A\nB',...extra});
const a=row('zeta'),b=row('10'),c=row('alpha');

test('formal encoding keeps existing IDs and order without numeric RTDB keys',()=>{
  const encoded=codec.encodeSharedTemplates([a,b,c]);
  assert.deepEqual(encoded,{'t_zeta':{...a,position:0},'t_10':{...b,position:1},'t_alpha':{...c,position:2}});
  assert.deepEqual(codec.decodeSharedTemplates(encoded),[a,b,c]);
});
test('remote key iteration and equal positions produce deterministic display order',()=>{
  const records={'t_zeta':{...a,position:5},'t_10':{...b,position:1},'t_alpha':{...c,position:5}};
  assert.deepEqual(codec.decodeSharedTemplates(records),[b,c,a]);
});
test('encoding rejects duplicate IDs rather than silently discarding data',()=>{
  assert.throws(()=>codec.encodeSharedTemplates([a,{...a,title:'Different'}]),/invalid-shared-templates/);
});
test('encoding refuses unsafe IDs and malformed or sparse source arrays',()=>{
  for(const items of [[],[a,,b],[row('a/b')],[row('__proto__')],[row('bad.id')],[row('')],[row('x'.repeat(129))],[row('ok',{description:42})],[row('ok',{secret:'unknown'})],[row('ok',{name:' '})]]){
    assert.throws(()=>codec.encodeSharedTemplates(items),/invalid-shared-templates/);
  }
});
test('decoder rejects flat legacy arrays, invalid map keys and missing or unknown fields',()=>{
  const record={...a,position:0};
  for(const bad of [[],[record],{},null,{'t_bad':record},{zeta:record},{'t_zeta':{...record,position:-1}},{'t_zeta':{...record,position:0.5}},{'t_zeta':{...record,position:Infinity}},{'t_zeta':{...record,privateValue:'x'}},{'t_zeta':{...record,description:undefined}}]){
    assert.throws(()=>codec.decodeSharedTemplates(bad),/invalid-shared-templates/);
  }
});
test('existing Japanese strings, line breaks and empty optional strings survive verbatim',()=>{
  const original=[row('printer',{name:'\u30d7\u30ea\u30f3\u30bf',title:'\u78ba\u8a8d',category:'\u6a5f\u5668',tags:'',description:'\u73fe\u8c61\n\u5bfe\u5fdc',checklist:''})];
  assert.deepEqual(codec.decodeSharedTemplates(codec.encodeSharedTemplates(original)),original);
});
test('encoded and decoded objects are detached from caller mutations',()=>{
  const source=[row('item')],encoded=codec.encodeSharedTemplates(source),decoded=codec.decodeSharedTemplates(encoded);
  source[0].title='Changed';decoded[0].title='Later';assert.equal(encoded.t_item.title,'Title');
});
