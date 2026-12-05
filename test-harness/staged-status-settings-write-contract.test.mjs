import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../security/staged-status-settings-contract.mjs';
const done='\u5b8c\u4e86',baseline=['Waiting A',done];
const add={kind:'add',requestId:'opA',baseline,status:'New label'};
const reorder={kind:'reorder',requestId:'opB',baseline,statuses:[done,'Waiting A']};
const valid=value=>{assert.equal(typeof api.validPersonalStatusSettingsIntent,'function','missing shared command validator');return api.validPersonalStatusSettingsIntent(value);};
const ack=(intent,result)=>{assert.equal(typeof api.projectPersonalStatusSettingsWriteAck,'function','missing acknowledgement validator');return api.projectPersonalStatusSettingsWriteAck(intent,result);};
test('shared contract accepts exact append and permutation command shapes',()=>{
 for(const command of [add,reorder]){const before=structuredClone(command);assert.equal(valid(command),true);assert.deepEqual(command,before);}
 for(const command of [{...add,uid:'bob'},{...add,roomId:'room-b'},{...add,ownerUid:'bob'},{...add,kind:'delete'},{...add,kind:'rename'},{...add,requestId:'../bob'},{...add,requestId:'constructor'},{...reorder,statuses:[done]},{...reorder,statuses:[done,'Other']},{...reorder,statuses:[done,'Waiting A','Other']},null,[]])assert.equal(valid(command),false);
});
test('new label must be canonical custom state and never duplicates or aliases an existing state',()=>{
 for(const status of ['Waiting A','waiting a','Waiting  A',done,'\u5b8c \u4e86','\u5bfe\u5fdc\u4e2d',' x','\uff21','A\u202eB','x'.repeat(21),null])assert.equal(valid({...add,status}),false);
});
test('largest representable list permutation stays within the isolated 128 KiB service cap',()=>{
 const entries=Array.from({length:499},(_,i)=>'\u696d'.repeat(16)+String(i).padStart(3,'0'));
 const command={...reorder,baseline:[...entries,done],statuses:[done,...entries]};
 assert.equal(valid(command),true);assert.ok(Buffer.byteLength(JSON.stringify(command))>16384);assert.ok(Buffer.byteLength(JSON.stringify(command))<131072);
 assert.equal(valid({...add,baseline:command.baseline}),false);
});
test('success ACK is exactly the matching operation identifier and status',()=>{
 for(const status of ['applied','already-applied']){const response={status,requestId:'opA'};assert.deepEqual(ack(add,response),response);}
 for(const response of [{status:'updated',requestId:'opA'},{status:'applied',requestId:'wrong'},{status:'applied'},{status:'applied',requestId:'opA',statuses:baseline},{status:'applied',requestId:'opA',uid:'bob'},null])assert.equal(ack(add,response),null);
 assert.equal(ack({...add,uid:'bob'},{status:'applied',requestId:'opA'}),null);
});

test('canonical custom rename and delete derive exact private list and ACK',()=>{
 const rename={kind:'rename',requestId:'renameA',baseline,status:'Waiting A',nextStatus:'Review A'};
 const remove={kind:'delete',requestId:'deleteA',baseline,status:'Waiting A'};
 for(const [command,desired] of [[rename,['Review A',done]],[remove,[done]]]){
  const before=structuredClone(command);assert.equal(valid(command),true);
  assert.equal(typeof api.derivePersonalStatusSettingsList,'function');
  assert.deepEqual(api.derivePersonalStatusSettingsList(command),desired);assert.deepEqual(command,before);
  for(const status of ['applied','already-applied'])assert.deepEqual(ack(command,{status,requestId:command.requestId}),{status,requestId:command.requestId});
 }
});
test('retirement requires an existing canonical custom source, distinct canonical destination and exact fields',()=>{
 const rename={kind:'rename',requestId:'renameA',baseline,status:'Waiting A',nextStatus:'Review A'};
 const remove={kind:'delete',requestId:'deleteA',baseline,status:'Waiting A'};
 for(const command of [{...rename,status:done},{...remove,status:'Missing'},{...remove,status:done},{...remove,nextStatus:'Review A'},{...rename,nextStatus:done},{...rename,nextStatus:'waiting a'},{...rename,nextStatus:'\u5b8c \u4e86'},{...rename,nextStatus:'\u672a\u7740\u624b'},{...rename,nextStatus:' x'},{...rename,force:true},{...remove,uid:'bob'},{...remove,fallback:done},{...rename,baseline:['Waiting A']},{...remove,requestId:'../x'}]){
  assert.equal(valid(command),false);assert.equal(ack(command,{status:'applied',requestId:command.requestId}),null);
 }
});
