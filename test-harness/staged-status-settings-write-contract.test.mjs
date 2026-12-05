import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../security/staged-status-settings-contract.mjs';
const done='\u5b8c\u4e86',baseline=['Waiting A',done];
const add={kind:'add',requestId:'opA',baseline,status:'New label'};
const reorder={kind:'reorder',requestId:'opB',baseline,statuses:[done,'Waiting A']};
const valid=value=>{assert.equal(typeof api.validPersonalStatusSettingsIntent,'function','missing shared command validator');return api.validPersonalStatusSettingsIntent(value);};
const ack=(intent,result)=>{assert.equal(typeof api.projectPersonalStatusSettingsWriteAck,'function','missing acknowledgement validator');return api.projectPersonalStatusSettingsWriteAck(intent,result);};
test('shared contract accepts only the exact append and permutation command shapes',()=>{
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
