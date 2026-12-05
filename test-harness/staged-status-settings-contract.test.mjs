import test from 'node:test';
import assert from 'node:assert/strict';
import * as loaded from '../security/legacy-status-settings.mjs';
const project=(value,uid='uidA')=>{assert.equal(typeof loaded.projectOwnStatusSettings,'function','missing own-status projection');return loaded.projectOwnStatusSettings(value,uid);};
const done='\u5b8c\u4e86';
const valid=()=>({ownerUid:'uidA',statuses:['Waiting','Review',done]});
test('ordered own list is returned without ownership metadata or mutation',()=>{
 const value=valid(),before=structuredClone(value),result=project(value);
 assert.deepEqual(result,{statuses:['Waiting','Review',done]});
 result.statuses.reverse();assert.deepEqual(value,before);
});
test('missing record differs from malformed record',()=>{
 assert.equal(project(null),null);
 for(const raw of [undefined,{},[],false,0,'unknown'])assert.equal(project(raw),undefined);
});
test('foreign owner, missing owner and extra fields are refused',()=>{
 for(const raw of [{...valid(),ownerUid:'uidB'},{statuses:valid().statuses},{...valid(),legacy:'secret'},{...valid(),ownerUid:undefined}])assert.equal(project(raw),undefined);
});
test('list must satisfy the same canonical bounds as migration',()=>{
 for(const statuses of [[],['Waiting'],[done,done],[' A',done],['A B','ab',done],['\u5b8c \u4e86',done],['\uff21',done],['A\u202eB',done],['a\n',done],['\ud800',done],['x'.repeat(21),done],Array(2),Array.from({length:501},(_,i)=>i===500?done:String(i))])assert.equal(project({...valid(),statuses}),undefined);
 assert.deepEqual(project({ownerUid:'uidA',statuses:[done]}),{statuses:[done]});
});
test('invalid trusted UID argument cannot produce a projection',()=>{
 for(const uid of ['',null,undefined,'../uidA','constructor']){
  const raw={ownerUid:uid,statuses:[done]};
  assert.equal(loaded.projectOwnStatusSettings(raw,uid),undefined);
 }
});
