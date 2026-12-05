import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
import * as serviceApi from '../security/room-promotion-request-v572.mjs';

const origin='http://127.0.0.1:12345',pathname='/formal/status-settings-write',project='demo-task-kanri-v572';
const done='\u5b8c\u4e86',base=['Waiting A',done],peer=['Waiting B',done];
const add={kind:'add',requestId:'addStatusA',baseline:base,status:'Extra A'};
const header=uid=>'Bearer synthetic-token-'+uid;
const scope=uid=>({uid,roomId:'room-a',displayName:uid==='alice'?'Alice':'Bob',role:uid==='alice'?'editor':'viewer',canWriteShared:uid==='alice'});
const unknown={status:'indeterminate',retrySameRequestId:true};
const initial=()=>({access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},meta:{statuses:['Old fallback',done]}},shared:{tasks:{sample:{status:'Waiting A',revision:1}}},personal:{alice:{statusSettings:{ownerUid:'alice',statuses:[...base]},todos:{t:{text:'Keep'}}},bob:{statusSettings:{ownerUid:'bob',statuses:[...peer]}}},operations:{unrelated:{keep:true}}});
const stream=value=>(async function*(){yield Buffer.from(JSON.stringify(value));})();
function fixture(){
 let room=initial(),checks=0,writes=0,transactions=0,writerCalls=0,claimValid=true,overrideInspection=null,afterWrite=null,retry=null,overrideResult=null,omitReceipt=false;
 const service={expectedProjectId:project,now:()=>1796428800000,
  async verifyIdToken(token,revoked){assert.equal(revoked,true);if(!claimValid)throw Error('revoked');const uid=token==='synthetic-token-alice'?'alice':token==='synthetic-token-bob'?'bob':null;return {uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}};},
  async transactRoom(roomId,apply){assert.equal(roomId,'room-a');transactions++;let next=apply(structuredClone(room));if(retry){retry(room);retry=null;next=apply(structuredClone(room));}
   if(next===undefined)return {committed:false,snapshot:{val:()=>structuredClone(room)}};
   if(omitReceipt)delete next.operations.personalStatusSettingsWrites;
   room=structuredClone(next);writes++;return {committed:true,snapshot:{val:()=>structuredClone(room)}};
  }
 };
 async function write(request){assert.equal(typeof serviceApi.handlePersonalStatusSettingsWrite,'function','status settings service missing');return serviceApi.handlePersonalStatusSettingsWrite(request,service);}
 async function run(intent=add,uid='alice',patch={}){
  const r=await dispatchFormalPreviewRequest({method:'POST',pathname,origin,originHeader:origin,authorizationHeader:header(uid),hasBody:true,contentType:'application/json',bodyStream:stream(intent),...patch},{
   inspect:async auth=>{checks++;if(overrideInspection)return structuredClone(overrideInspection);const user=auth===header('alice')?'alice':'bob';return {status:'bound',session:scope(user)};},
   writeStatusSettings:async request=>{writerCalls++;assert.equal(request.roomId,'room-a');assert.equal(request.authorizationHeader,header(uid));assert.deepEqual(request.intent,intent);
    const result=overrideResult??await write(request);if(afterWrite)await afterWrite();return result;}
  });
  assert.ok(r,'status settings write route missing');assert.equal(r.headers['cache-control'],'no-store');assert.equal(r.headers['set-cookie'],undefined);
  return {code:r.code,body:JSON.parse(r.body)};
 }
 return {run,write,room:()=>structuredClone(room),mutate:f=>f(room),counts:()=>({checks,writes,transactions,writerCalls}),revokeToken:()=>{claimValid=false;},inspectAs:value=>{overrideInspection=value;},after:f=>{afterWrite=f;},retry:f=>{retry=f;},result:value=>{overrideResult=value;},omitReceipt:()=>{omitReceipt=true;}};
}
const response=(code,body)=>({code,body});
const applied=requestId=>response(200,{status:'applied',requestId});
const replayed=requestId=>response(200,{status:'already-applied',requestId});
const rejected=(code,status)=>response(code,{status});
test('editor and viewer can change only own existing settings and receive exact private-content-free ACK',async()=>{
 const f=fixture(),before=f.room();
 assert.deepEqual(await f.run(),applied(add.requestId));
 const after=f.room();assert.deepEqual(after.personal.alice.statusSettings.statuses,[...base,'Extra A']);
 assert.deepEqual(after.personal.bob,before.personal.bob);assert.deepEqual(after.personal.alice.todos,before.personal.alice.todos);
 assert.deepEqual(after.shared,before.shared);assert.deepEqual(after.internal,before.internal);
 const b={...add,baseline:peer,status:'Extra B'};
 assert.deepEqual(await f.run(b,'bob'),applied(add.requestId));
 assert.deepEqual(f.room().personal.bob.statusSettings.statuses,[...peer,'Extra B']);
 assert.deepEqual(f.room().personal.alice,after.personal.alice);
 assert.deepEqual(f.room().shared,before.shared);assert.deepEqual(f.room().operations.unrelated,before.operations.unrelated);
});
test('stale baseline, reused ID and historical replay cannot overwrite newer settings',async()=>{
 const f=fixture();assert.deepEqual(await f.run(),applied(add.requestId));
 const reorder={kind:'reorder',requestId:'reorderA',baseline:[...base,'Extra A'],statuses:['Extra A',done,'Waiting A']};
 assert.deepEqual(await f.run(reorder),applied(reorder.requestId));const saved=f.room();
 assert.deepEqual(await f.run(),replayed(add.requestId));
 assert.deepEqual(await f.run({...add,status:'Other A'}),rejected(409,'conflict'));
 assert.deepEqual(await f.run({...add,requestId:'fresh'}),rejected(409,'conflict'));
 assert.deepEqual(await f.run(add,'bob'),rejected(409,'conflict'));
 assert.deepEqual(f.room(),saved);assert.equal(f.counts().writes,2);
});
test('unregistered or corrupt own setting has no fallback or silent initialization',async()=>{
 for(const value of [undefined,{ownerUid:'bob',statuses:base},{ownerUid:'alice',statuses:['Invalid']}]){const f=fixture();f.mutate(r=>{if(value===undefined)delete r.personal.alice.statusSettings;else r.personal.alice.statusSettings=value;});const before=f.room();assert.deepEqual(await f.run(),rejected(409,'conflict'));assert.deepEqual(f.room(),before);}
});
test('forged fields, wrong origin, missing token, bad content type and malformed body fail before invocation',async()=>{
 for(const [intent,patch,code,status] of [
  [{...add,ownerUid:'bob'},{},400,'invalid-request'],[{...add,uid:'bob'},{},400,'invalid-request'],[{...add,roomId:'other'},{},400,'invalid-request'],
  [{...add,kind:'rename'},{},400,'invalid-request'],[{...add,kind:'delete'},{},400,'invalid-request'],
  [add,{originHeader:'https://foreign.invalid'},403,'forbidden'],[add,{authorizationHeader:undefined},401,'unauthenticated'],
  [add,{hasBody:false},400,'invalid-request'],[add,{contentType:'text/plain'},400,'invalid-request'],
  [add,{bodyStream:(async function*(){yield Buffer.from([0xff]);})()},400,'invalid-request'],
  [add,{bodyStream:(async function*(){yield Buffer.alloc(131073,32);})()},400,'invalid-request']]){
  const f=fixture();assert.deepEqual(await f.run(intent,'alice',patch),rejected(code,status));assert.deepEqual(f.counts(),{checks:0,writes:0,transactions:0,writerCalls:0});assert.deepEqual(f.room(),initial());
 }
});
test('maximum 500-label Unicode reorder is accepted without enlarging other route limits',async()=>{
 const f=fixture(),labels=Array.from({length:499},(_,i)=>'\u696d'.repeat(16)+String(i).padStart(3,'0')),baseline=[...labels,done],statuses=[done,...labels];
 f.mutate(r=>{r.personal.alice.statusSettings.statuses=baseline;});
 const command={kind:'reorder',requestId:'largeOrder',baseline,statuses};
 assert.ok(Buffer.byteLength(JSON.stringify(command))>16384);
 assert.deepEqual(await f.run(command),applied(command.requestId));assert.deepEqual(f.room().personal.alice.statusSettings.statuses,statuses);
});
test('fresh transaction authority independently denies suspension, token revocation and lost membership',async()=>{
 const f=fixture();f.revokeToken();assert.deepEqual(await f.run(),rejected(401,'unauthenticated'));assert.equal(f.counts().transactions,0);
 for(const mutate of [r=>{r.internal.identities.alice.approved=false;},r=>{r.internal.identities.alice.suspendedAt=1;},r=>{delete r.access.members.alice;}]){
  const x=fixture();x.retry(mutate);assert.deepEqual(await x.run(),rejected(403,'forbidden'));assert.equal(x.counts().writes,0);assert.deepEqual(x.room().personal,initial().personal);
 }
 const x=fixture();x.inspectAs({status:'forbidden'});assert.deepEqual(await x.run(),rejected(403,'forbidden'));assert.equal(x.counts().writerCalls,0);
});
test('scope loss after durable commit returns uncertain and exact later retry is historical only',async()=>{
 const f=fixture();f.after(()=>f.inspectAs({status:'forbidden'}));
 assert.deepEqual(await f.run(),response(503,unknown));const saved=f.room();assert.deepEqual(saved.personal.alice.statusSettings.statuses,[...base,'Extra A']);
 f.after(null);f.inspectAs(null);assert.deepEqual(await f.run(),replayed(add.requestId));assert.equal(f.counts().writes,1);assert.deepEqual(f.room(),saved);
});
test('malformed or mismatched ACKs and missing durable receipts never imply success',async()=>{
 for(const value of [{status:'applied'},{status:'applied',requestId:'wrong'},{status:'updated',requestId:add.requestId},{status:'applied',requestId:add.requestId,settings:base}]){
  const f=fixture();f.result(value);assert.deepEqual(await f.run(),response(503,unknown));assert.equal(f.counts().writes,0);
 }
 const f=fixture();f.omitReceipt();assert.deepEqual(await f.run(),response(503,unknown));assert.equal(f.counts().writes,1);
});

test('unused custom rename and delete reuse authenticated own-settings route for both roles',async()=>{
 const f=fixture(),before=f.room();
 const renamed={kind:'rename',requestId:'renameUnusedB',baseline:peer,status:'Waiting B',nextStatus:'Renamed B'};
 assert.deepEqual(await f.run(renamed,'bob'),applied(renamed.requestId));
 assert.deepEqual(f.room().personal.bob.statusSettings,{ownerUid:'bob',statuses:['Renamed B',done]});
 const removed={kind:'delete',requestId:'removeUnusedB',baseline:['Renamed B',done],status:'Renamed B'};
 assert.deepEqual(await f.run(removed,'bob'),applied(removed.requestId));
 assert.deepEqual(f.room().personal.bob.statusSettings,{ownerUid:'bob',statuses:[done]});
 assert.deepEqual(await f.run(renamed,'bob'),replayed(renamed.requestId));
 assert.deepEqual(await f.run(removed,'bob'),replayed(removed.requestId));
 assert.deepEqual(f.room().personal.alice,before.personal.alice);
 assert.deepEqual(f.room().shared,before.shared);
 assert.deepEqual(f.room().internal,before.internal);
 assert.equal(f.counts().writes,2);
 const editor=fixture();assert.deepEqual(await editor.run(),applied(add.requestId));
 const command={kind:'rename',requestId:'renameExtraA',baseline:[...base,'Extra A'],status:'Extra A',nextStatus:'Review A'};
 assert.deepEqual(await editor.run(command),applied(command.requestId));
 const next=editor.room();assert.deepEqual(next.personal.alice.statusSettings.statuses,[...base,'Review A']);
 assert.deepEqual(next.shared,before.shared);assert.deepEqual(next.personal.bob,before.personal.bob);
});
test('used, alias-used, uncertain shared references and newly introduced references deny retirement atomically',async()=>{
 const command={kind:'delete',requestId:'removeUnusedB',baseline:peer,status:'Waiting B'};
 for(const mutate of [
  r=>{r.shared.tasks.next={status:'Waiting B',revision:1,recurrence:'monthly'};},
  r=>{r.shared.tasks.next={status:'waiting  b',revision:1};},
  r=>{r.shared.schedules={s:{statusFilter:'Waiting B'}};},
  r=>{r.shared.tasks.broken={title:'No status'};}
 ]){
  const f=fixture();f.mutate(mutate);const before=f.room();
  assert.deepEqual(await f.run(command,'bob'),rejected(409,'conflict'));assert.deepEqual(f.room(),before);
  assert.equal(f.counts().writes,0);
 }
 const f=fixture();const original=f.room();f.retry(r=>{r.shared.tasks.next={status:'Waiting B',revision:1};});
 assert.deepEqual(await f.run(command,'bob'),rejected(409,'conflict'));assert.equal(f.counts().writes,0);
 assert.deepEqual(f.room().personal,original.personal);assert.deepEqual(f.room().operations,original.operations);
 assert.deepEqual(f.room().shared.tasks.next,{status:'Waiting B',revision:1});
});
test('forged force or shared target fields and default removal cannot dispatch retirement',async()=>{
 const command={kind:'delete',requestId:'removeUnusedB',baseline:peer,status:'Waiting B'};
 for(const intent of [{...command,force:true},{...command,ownerUid:'alice'},{...command,roomId:'room-b'},{...command,fallback:done},{...command,tasks:['sample']},{...command,status:done}]){
  const f=fixture();assert.deepEqual(await f.run(intent,'bob'),rejected(400,'invalid-request'));
  assert.deepEqual(f.counts(),{checks:0,writes:0,transactions:0,writerCalls:0});
 }
});
test('retirement with stale baseline and historical ACK after new references does not change settings',async()=>{
 const f=fixture(),command={kind:'rename',requestId:'renameUnusedB',baseline:peer,status:'Waiting B',nextStatus:'Review B'};
 assert.deepEqual(await f.run(command,'bob'),applied(command.requestId));
 f.mutate(r=>{r.shared.tasks.next={status:'Waiting B',revision:1};r.personal.bob.statusSettings.statuses=[done,'Review B'];});
 const after=f.room();
 assert.deepEqual(await f.run(command,'bob'),replayed(command.requestId));
 assert.deepEqual(await f.run({...command,nextStatus:'Other B'},'bob'),rejected(409,'conflict'));
 assert.deepEqual(await f.run({...command,requestId:'staleB'},'bob'),rejected(409,'conflict'));
 assert.deepEqual(f.room(),after);assert.equal(f.counts().writes,1);
});
