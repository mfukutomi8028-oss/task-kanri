import test from 'node:test';
import assert from 'node:assert/strict';
import * as handlers from '../security/room-promotion-request-v572.mjs';
import {dispatchFormalPreviewRequest as dispatch} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345',project='demo-task-kanri-v568',token='Bearer synthetic-token-alice';
const create={kind:'create',requestId:'create1',title:'New meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',location:'Room B',memo:'Agenda'};
const scheduleId='formalSchedule_c64e6389c53df4344f2f0f58dc6c65f7437696555417834390013559c9fc95a0';
const update={...create,kind:'update',requestId:'edit1',scheduleId,expectedRevision:1,title:'Changed meeting'};
const remove={kind:'delete',requestId:'delete1',scheduleId,expectedRevision:2};
const unknown={status:'indeterminate',retrySameRequestId:true};
const old={id:'old',title:'Old meeting',startAt:'2026-12-04T00:00:00.000Z',endAt:'2026-12-04T01:00:00.000Z',assignee:'Alice',category:'Meeting',location:'Room A',memo:'Old memo',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',revision:4,createdAt:100,createdBy:'Bob',updatedAt:1000,updatedBy:'Bob',extension:{keep:true}};
const bytes=value=>Buffer.from(JSON.stringify(value));
async function* stream(buffer){yield buffer;}
function fixture(){
 let room={access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},shared:{schedules:{old:structuredClone(old)},tasks:{t:{title:'Keep'}}},personal:{alice:{todos:{a:{text:'Private'}}}}};
 let loseAck=false,reply=null,after=()=>{},before=()=>{},claims={};const writes=[],transactions=[],checks=[];
 const inspect=async header=>{checks.push(header);const uid=header===token?'alice':header==='Bearer synthetic-token-bob'?'bob':null;if(!uid)return {status:'unauthenticated'};const role=room.access.members[uid],identity=room.internal.identities[uid];if(!role||!identity.approved||Object.hasOwn(identity,'suspendedAt'))return {status:'forbidden'};return {status:'bound',session:{uid,roomId:'room-a',displayName:identity.displayName,role,canWriteShared:role!=='viewer'}};};
 const service={expectedProjectId:project,now:()=>2000,verifyIdToken:async(value,revoked)=>{assert.equal(revoked,true);const uid=value==='synthetic-token-alice'?'alice':value==='synthetic-token-bob'?'bob':null;if(!uid)throw Error('bad token');return {uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'},...claims};},transactRoom:async(id,mutate)=>{assert.equal(id,'room-a');transactions.push(id);before();const next=mutate(structuredClone(room));if(next!==undefined)room=next;after();if(loseAck)throw Error('Lost ACK');return {committed:next!==undefined,snapshot:{val:()=>structuredClone(room)}};}};
 const direct=(intent,patch={})=>{assert.equal(typeof handlers.handleRoomScheduleWrite,'function','trusted schedule handler missing');return handlers.handleRoomScheduleWrite({authorizationHeader:token,roomId:'room-a',intent,...patch},service);};
 const run=(intent,patch={},deps={})=>dispatch({method:'POST',pathname:'/formal/schedule-write',origin,originHeader:origin,authorizationHeader:token,hasBody:true,contentType:'application/json',bodyStream:stream(bytes(intent)),...patch},{inspect,writeSchedule:async request=>{writes.push(structuredClone(request));return reply??await direct(request.intent,{authorizationHeader:request.authorizationHeader,roomId:request.roomId});},writeTask:()=>{throw Error('wrong route');},writeTodo:()=>{throw Error('wrong route');},writeSticky:()=>{throw Error('wrong route');},writeLifecycle:()=>{throw Error('wrong route');},...deps});
 return {run,direct,writes,transactions,checks,room:()=>room,loseAck:v=>{loseAck=v;},reply:v=>{reply=v;},before:f=>{before=f;},after:f=>{after=f;},claims:v=>{claims=v;}};
}
function expect(response,code,body){assert.ok(response,'schedule route missing');assert.equal(response.code,code);assert.deepEqual(JSON.parse(response.body),body);assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);}
test('actual trusted planner through HTTP creates, edits, deletes and replays with historical ACK',async()=>{
 const f=fixture(),before=structuredClone(f.room());
 expect(await f.run(create),200,{status:'applied',scheduleId,revision:1});assert.equal(f.room().shared.schedules[scheduleId].assignee,'Alice');
 assert.deepEqual(f.writes[0],{authorizationHeader:token,roomId:'room-a',intent:create});
 expect(await f.run(update),200,{status:'applied',scheduleId,revision:2});assert.equal(f.room().shared.schedules[scheduleId].title,update.title);
 expect(await f.run(remove),200,{status:'applied',scheduleId,revision:3});
 for(const [command,revision] of [[create,1],[update,2],[remove,3]])expect(await f.run(command),200,{status:'already-applied',scheduleId,revision});
 assert.deepEqual(f.room().shared,before.shared);assert.deepEqual(f.room().personal,before.personal);assert.equal(f.room().operations.scheduleTombstones[scheduleId],3);
});
test('viewer and invalid origin or missing bearer cannot reach shared schedule writer',async()=>{
 const f=fixture();expect(await f.run(create,{authorizationHeader:'Bearer synthetic-token-bob'}),403,{status:'forbidden'});expect(await f.run(create,{originHeader:'https://other.invalid'}),403,{status:'forbidden'});expect(await f.run(create,{authorizationHeader:undefined}),401,{status:'unauthenticated'});assert.deepEqual(f.writes,[]);assert.deepEqual(f.transactions,[]);
});
test('malformed dates, extra ownership fields and invalid or oversized bodies fail before transaction',async()=>{
 const f=fixture();for(const command of [{...create,uid:'bob'},{...create,startAt:'2026-02-30T01:00:00.000Z'},{...create,assignee:'Bob'},{...update,expectedRevision:-1}])expect(await f.run(command),400,{status:'invalid-request'});
 for(const patch of [{hasBody:false},{contentType:'text/plain'},{bodyStream:stream(Buffer.from('{'))},{bodyStream:stream(Buffer.from('[]'))},{bodyStream:stream(Buffer.from([123,34,255,34,58,49,125]))},{bodyStream:stream(bytes({memo:'x'.repeat(16384)}))}])expect(await f.run(create,patch),400,{status:'invalid-request'});
 assert.deepEqual(f.writes,[]);assert.deepEqual(f.transactions,[]);
});
test('verified-token and current authorization checks cannot be bypassed through direct trusted handler',async()=>{
 const f=fixture();for(const claims of [{email_verified:false},{firebase:{sign_in_provider:'anonymous'}},{aud:'different-project'},{iss:'https://securetoken.google.com/different-project'}]){f.claims(claims);assert.deepEqual(await f.direct(create),{status:'unauthenticated'});}
 f.claims({});assert.deepEqual(await f.direct(create,{authorizationHeader:'Bearer synthetic-token-bob'}),{status:'forbidden'});assert.deepEqual(await f.direct(create,{uid:'alice'}),{status:'invalid-request'});
 f.before(()=>{f.room().internal.identities.alice.suspendedAt=123;});expect(await f.run(create),403,{status:'forbidden'});assert.equal(f.room().shared.schedules[scheduleId],undefined);
});
test('overlap, stale revisions, forged request reuse and old schedule deletion preserve records',async()=>{
 const f=fixture(),before=structuredClone(f.room());expect(await f.run({...create,startAt:'2026-12-04T00:30:00.000Z'}),409,{status:'conflict'});expect(await f.run({kind:'delete',requestId:'deleteOld',scheduleId:'old',expectedRevision:4}),409,{status:'conflict'});assert.deepEqual(f.room(),before);
 expect(await f.run(create),200,{status:'applied',scheduleId,revision:1});const after=structuredClone(f.room());expect(await f.run({...update,expectedRevision:0}),409,{status:'conflict'});expect(await f.run({...create,title:'Different'}),409,{status:'conflict'});assert.deepEqual(f.room(),after);
});
test('lost committed response retries same ID and post-commit suspension hides ACK',async()=>{
 const f=fixture();f.loseAck(true);expect(await f.run(create),503,unknown);assert.equal(f.room().shared.schedules[scheduleId].revision,1);f.loseAck(false);expect(await f.run(create),200,{status:'already-applied',scheduleId,revision:1});
 f.after(()=>{f.room().internal.identities.alice.suspendedAt=123;});expect(await f.run(update),503,unknown);assert.equal(f.room().shared.schedules[scheduleId].revision,2);assert.deepEqual(await f.direct(update),{status:'forbidden'});
});
test('HTTP verifies deterministic creation ID, exact revision and current scope and strips extra fields',async()=>{
 const f=fixture();for(const reply of [{status:'applied',scheduleId:'wrong',revision:1},{status:'applied',scheduleId,revision:2},{status:'updated',scheduleId,revision:1},{status:'applied',scheduleId:'constructor',revision:1},{status:'applied'}]){f.reply(reply);expect(await f.run(create),503,unknown);}
 f.reply({status:'applied',scheduleId:'different',revision:2});expect(await f.run(update),503,unknown);f.reply({status:'applied',scheduleId,revision:1,record:{memo:'must not be returned'}});expect(await f.run(create),200,{status:'applied',scheduleId,revision:1});
 f.reply(null);f.after(()=>{f.room().access.members.alice='admin';});expect(await f.run(create),503,unknown);assert.equal(f.room().shared.schedules[scheduleId].revision,1);
});
test('schedule assignment selection is validated inside the authenticated room transaction',async()=>{
 const f=fixture();f.room().internal.meta={users:['Alice','Bob'],categories:['Meeting','Other'],roomName:'System Team'};
 const command={...create,assignment:{assignee:'Bob',category:'Meeting'}};
 expect(await f.run(command,{authorizationHeader:'Bearer synthetic-token-bob'}),403,{status:'forbidden'});
 expect(await f.run({...command,assignment:{assignee:'Bob',category:'Meeting',uid:'bob'}}),400,{status:'invalid-request'});
 f.before(()=>{f.room().internal.meta.users=['Alice'];});expect(await f.run(command),409,{status:'conflict'});assert.equal(f.room().shared.schedules[scheduleId],undefined);
 f.before(()=>{});f.room().internal.meta.users=['Alice','Bob'];
 expect(await f.run(command),200,{status:'applied',scheduleId,revision:1});assert.equal(f.room().shared.schedules[scheduleId].assignee,'Bob');assert.equal(f.room().shared.schedules[scheduleId].createdBy,'Alice');
 f.room().internal.meta.users=['Alice'];expect(await f.run(command),200,{status:'already-applied',scheduleId,revision:1});
 expect(await f.run({...command,assignment:{assignee:'Alice',category:'Meeting'}}),409,{status:'conflict'});
});
test('HTTP overlap approval is bound to the candidate and latest overlapping records',async()=>{
 const f=fixture();const command={...create,startAt:'2026-12-04T00:30:00.000Z',overlapApproval:'ccd31f690f2074cc76c973942a10c5e8551576309adf2dec6d59abffed428ca5'};
 expect(await f.run({...command,overlapApproval:true}),400,{status:'invalid-request'});
 expect(await f.run({...command,overlapApproval:'0'.repeat(64)}),409,{status:'conflict'});
 f.before(()=>{f.room().shared.schedules.old.revision=5;});expect(await f.run(command),409,{status:'conflict'});assert.equal(f.room().shared.schedules[scheduleId],undefined);
 f.before(()=>{});f.room().shared.schedules.old.revision=4;
 expect(await f.run(command,{authorizationHeader:'Bearer synthetic-token-bob'}),403,{status:'forbidden'});
 f.loseAck(true);expect(await f.run(command),503,unknown);assert.equal(f.room().shared.schedules[scheduleId].revision,1);
 f.loseAck(false);f.room().shared.schedules.old.revision=5;expect(await f.run(command),200,{status:'already-applied',scheduleId,revision:1});
 expect(await f.run({...command,overlapApproval:'0'.repeat(64)}),409,{status:'conflict'});
});
test('previous v1 receipt remains replayable after the assignment and confirmation extension',async()=>{
 const f=fixture();f.room().shared.schedules[scheduleId]={...old,id:scheduleId,revision:1,title:create.title,startAt:create.startAt,endAt:create.endAt};
 f.room().operations={scheduleWrites:{alice:{create1:{kind:'create',scheduleId,revision:1,digest:'acfe80a8075f5f6ed1bef995fb14c45e36d568cfc64f2fbeee4fc4d59b54e06d',authorUid:'alice',committedAt:1000}}}};
 const before=structuredClone(f.room());expect(await f.run(create),200,{status:'already-applied',scheduleId,revision:1});assert.deepEqual(f.room(),before);
});
