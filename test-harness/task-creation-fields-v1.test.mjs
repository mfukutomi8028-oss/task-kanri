import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('../security/task-creation-fields-v1.mjs').catch(error=>{if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;return {};});
const {validDetailedTaskCreationV1,prepareDetailedTaskCreationV1,normalizedTaskCreationValuesV1}=mod;
const values={title:'  Inspection  ',description:'  Body  ',assignee:'Alice',category:'IT',status:'\u672a\u7740\u624b',priority:'\u4e2d',dueDate:'2028-02-29',dueTime:'09:30',requester:' Bob ',tags:[' network '],checklist:[{text:' Check ',done:false}],pinned:true,recurrence:'none'};
const command={kind:'create',requestId:'create-a',values};
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',canWriteShared:true};
const options={assignees:['Alice','Carol'],categories:['IT']};
test('exact detailed command accepts all supported fields including explicit empty lists',()=>{
  assert.equal(validDetailedTaskCreationV1(command),true);
  assert.equal(validDetailedTaskCreationV1({...command,values:{...values,tags:[],checklist:[],dueDate:'',dueTime:''}}),true);
});
test('rejects unknown fields, client authority, recurrence, completed status and impossible dates',()=>{
  for(const invalid of [{...command,uid:'alice'},{...command,title:'duplicate'},{...command,requestId:'__proto__'},...[
    {createdBy:'forged'},{recurrence:'weekly'},{status:'\u5b8c\u4e86'},{dueDate:'2027-02-29'},{dueDate:''},{dueTime:'24:00'},{tags:new Array(1)},{checklist:[{text:'x',done:1}]},{checklist:[{text:'x',done:false,id:'forged'}]},{pinned:1}
  ].map(change=>({...command,values:{...values,...change}}))])assert.equal(validDetailedTaskCreationV1(invalid),false);
});
test('normalization trims user text, preserves explicit booleans and never mutates source',()=>{
  const original=structuredClone(values);const result=normalizedTaskCreationValuesV1(values);
  assert.deepEqual(result,{...values,title:'Inspection',description:'Body',requester:'Bob',tags:['network'],checklist:[{text:'Check',done:false}]});assert.deepEqual(values,original);
});
test('prepare requires bound shared editor and reviewed assignment options',()=>{
  const base={scope,options,values,requestId:'create-a'};
  assert.equal(prepareDetailedTaskCreationV1(base).status,'ready');
  for(const denied of [{...base,scope:{...scope,role:'viewer',canWriteShared:false}},{...base,scope:{...scope,status:'checking'}},{...base,options:null},{...base,options:{...options,assignees:['Other']}},{...base,options:{...options,categories:['IT','IT']}}])assert.notEqual(prepareDetailedTaskCreationV1(denied).status,'ready');
});
test('prepared command freezes nested input and keeps original operation for a retry',()=>{
  const draft=structuredClone(values),result=prepareDetailedTaskCreationV1({scope,options,values:draft,requestId:'create-a'});assert.equal(result.status,'ready');
  assert.deepEqual(result.intent,command);draft.checklist[0].done=true;draft.tags.push('other');assert.deepEqual(result.intent,command);
  assert.ok(Object.isFrozen(result.intent)&&Object.isFrozen(result.intent.values)&&Object.isFrozen(result.intent.values.tags)&&Object.isFrozen(result.intent.values.checklist[0]));
});
