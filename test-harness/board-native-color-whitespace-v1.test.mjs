import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeSharedColors,decodeSharedColors} from '../board-shared-labels-v1.mjs';

test('formal writer normalizes non-space whitespace without changing color components',()=>{
  const input=Object.freeze({Alice:'\t#123456\n',Bob:'rgba(1,\t2,\n3,\r0.5)',Chief:'#abc',Other:'rgb(1, 2, 3)'});
  assert.deepEqual(encodeSharedColors(input),{n_alice:{name:'Alice',color:' #123456 '},n_bob:{name:'Bob',color:'rgba(1, 2, 3, 0.5)'},n_chief:{name:'Chief',color:'#abc'},n_other:{name:'Other',color:'rgb(1, 2, 3)'}});
  assert.equal(input.Alice,'\t#123456\n');
  assert.equal(decodeSharedColors({n_alice:{name:'Alice',color:input.Alice}}).Alice,input.Alice);
  for(const color of ['#f f f','rgb(1,2,3);url(x)','url(x)','rgba(1,2,3,2)'])assert.throws(()=>encodeSharedColors({Alice:color}),/invalid-shared-labels/);
});
