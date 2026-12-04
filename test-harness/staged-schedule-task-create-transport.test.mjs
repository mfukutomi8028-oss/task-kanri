import test from 'node:test';
import assert from 'node:assert/strict';
import {handleRoomTaskLifecycle as handle} from '../security/room-promotion-request-v572.mjs';
import {planStagedScheduleWrite as schedule} from '../security/staged-schedule-write.mjs';
import {dispatchFormalPreviewRequest as dispatch} from './staged-auth-ui-v580/formal-preview-http.mjs';
import {createFormalBoardTransport} from './staged-auth-ui-v580/formal-board-transport.mjs';
const origin='http://127.0.0.1:12345',token='synthetic-token-alice',authorizationHeader='Bearer '+token,project='demo-schedule-task',now=1796263200000;
const taskKey='formalTask_019ee9d48e718845dab9b16c0b35bf1d9c1fa8343320a384858db9edfd065321';
const scheduleId='formalSchedule_55ffb3afcaf14392a3baaaf25219cff1565616ee41f76df8e6ac47bb8ba0e62f';
const scope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const values={title:'Prepare meeting',description:'Details',assignee:'Bob',category:'Meeting',status:'未着手',priority:'中',dueDate:'2026-12-04',dueTime:'23:30',requester:'Ward',tags:['予定関連'],checklist:[{text:'Prepare',done:false}],pinned:false,recurrence:'none'};
const command={kind:'create-from-schedule',requestId:'fromSchedule1',scheduleId,expectedScheduleRevision:4,values};
const ack={status:'applied',taskKey,revision:1,scheduleId,scheduleRevision:5};
const unknown={status:'indeterminate',retrySameRequestId:true},unavailable={status:'unavailable'};
function fixture(){
 const initial={access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},meta:{users:['Alice','Bob'],categories:['Meeting','その他']}},shared:{tasks:{peer:{id:'peer',title:'Peer',revision:2}},schedules:{},knowledge:{k:{title:'Keep'}}},personal:{bob:{todos:{p:{text:'Private'}}}},operations:{other:{keep:true}}};
 const made=schedule(initial,{kind:'create',requestId:'source1',title:'Meeting',startAt:'2026-12-04T14:30:12.345Z',endAt:'2026-12-04T16:15:00.000Z',location:'Room',memo:'Keep original memo',assignment:{assignee:'Bob',category:'Meeting'}},{uid:'alice',now});
 assert.equal(made.action,'commit');assert.equal(made.scheduleId,scheduleId);
 let room=made.room;room.shared.schedules[scheduleId].revision=4;
 let transactions=0,checks=0,commits=0,reply=null,loseAck=false,before=()=>{},after=()=>{},afterToken=()=>{},afterFetch=()=>{},currentScope={...scope};
 const requests=[],writes=[],auth={currentUser:{uid:'alice',isAnonymous:false}};
 const service={expectedProjectId:project,now:()=>now,async verifyIdToken(t,revoked){assert.equal(revoked,true);if(t!==token)throw Error('Invalid token');return {uid:'alice',aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}};},
 async transactRoom(id,mutate){assert.equal(id,'room-a');transactions++;await before();const original=structuredClone(room);const next=mutate(room);assert.deepEqual(room,original);if(next!==undefined){room=next;commits++;}await after();if(loseAck)throw Error('Lost ACK');return {committed:next!==undefined,snapshot:{val:()=>structuredClone(room)}};}};
 const inspect=async()=>{checks++;return {status:'bound',session:{...currentScope}};};
 const writeLifecycle=async req=>{writes.push(structuredClone(req));return reply??await handle(req,service);};
 const http=(intent,patch={})=>dispatch({method:'POST',pathname:'/formal/task-lifecycle',origin,originHeader:origin,authorizationHeader,hasBody:true,contentType:'application/json',bodyStream:(async function*(){yield Buffer.from(JSON.stringify(intent));})(),...patch},{inspect,writeLifecycle});
 const transport=createFormalBoardTransport({auth,sdk:{async getIdTokenResult(user){await afterToken();return {token,signInProvider:'password',claims:{sub:user.uid,email_verified:true}};}},guard:{isPending:()=>false},roomId:'room-a',fetcher:async(path,opts)=>{requests.push({path,body:opts.body,method:opts.method,credentials:opts.credentials,cache:opts.cache,headers:opts.headers});const result=await http(JSON.parse(opts.body));await afterFetch();return new Response(result.body,{status:result.code});}});
 return {state:()=>room,counts:()=>({transactions,checks,commits}),writes,requests,auth,http,run:(intent=command,s=scope,current=()=>true)=>transport.writeBoard(s,'task-lifecycle',intent,current),direct:intent=>handle({roomId:'room-a',authorizationHeader,intent},service),reply:v=>{reply=v;},lose:v=>{loseAck=v;},before:fn=>{before=fn;},after:fn=>{after=fn;},afterToken:fn=>{afterToken=fn;},afterFetch:fn=>{afterFetch=fn;},role:v=>{currentScope={...scope,role:v,canWriteShared:v!=='viewer'};room.access.members.alice=v;}};
}
function expect(response,code,value){assert.equal(response.code,code);assert.deepEqual(JSON.parse(response.body),value);assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);}
test('trusted composite handler acknowledges both committed records in one room transaction',async()=>{
 const f=fixture(),before=structuredClone(f.state());assert.deepEqual(await f.direct(command),ack);assert.equal(f.counts().transactions,1);assert.equal(f.counts().commits,1);assert.equal(f.state().shared.schedules[scheduleId].relatedTaskId,taskKey);assert.equal(f.state().shared.schedules[scheduleId].revision,5);assert.equal(f.state().shared.tasks[taskKey].revision,1);assert.deepEqual(f.state().personal,before.personal);assert.deepEqual(await f.direct(command),{...ack,status:'already-applied'});assert.equal(f.counts().commits,1);
});
test('real planner through HTTP and browser transport verifies the complete historical ACK',async()=>{
 const f=fixture();assert.deepEqual(await f.run(),ack);assert.deepEqual(f.requests,[{path:'/formal/task-lifecycle',body:JSON.stringify(command),method:'POST',credentials:'omit',cache:'no-store',headers:{authorization:authorizationHeader,'content-type':'application/json'}}]);assert.equal(f.counts().transactions,1);assert.equal(f.counts().commits,1);assert.deepEqual(await f.run(),{...ack,status:'already-applied'});assert.equal(f.counts().commits,1);
});
test('source revision changes inside transaction reject the operation without an orphan',async()=>{
 const f=fixture();f.before(()=>{f.state().shared.schedules[scheduleId].revision=5;});expect(await f.http(command),409,{status:'conflict'});assert.equal(f.counts().transactions,1);assert.equal(f.counts().commits,0);assert.equal(Object.hasOwn(f.state().shared.tasks,taskKey),false);assert.equal(f.state().shared.schedules[scheduleId].relatedTaskId,'');
});
test('lost committed ACK and retry preserve both records with one commit',async()=>{
 const f=fixture();f.lose(true);expect(await f.http(command),503,unknown);assert.equal(f.state().shared.schedules[scheduleId].relatedTaskId,taskKey);const snapshot=structuredClone(f.state());f.lose(false);expect(await f.http(command),200,{...ack,status:'already-applied'});assert.deepEqual(f.state(),snapshot);assert.equal(f.counts().commits,1);
});
test('final transaction snapshot with missing paired receipt is indeterminate',async()=>{
 const f=fixture();f.after(()=>{delete f.state().operations.scheduleWrites.alice['taskLink_'+taskKey.slice('formalTask_'.length)];});expect(await f.http(command),503,unknown);assert.equal(f.counts().commits,1);
});
test('HTTP rejects wrong origin, viewer, wrong token and extra command before any transaction',async()=>{
 const f=fixture();expect(await f.http(command,{originHeader:'https://other.invalid'}),403,{status:'forbidden'});expect(await f.http(command,{authorizationHeader:undefined}),401,{status:'unauthenticated'});expect(await f.http(command,{authorizationHeader:'Bearer invalid-token-1234567'}),401,{status:'unauthenticated'});expect(await f.http({...command,roomId:'other'}),400,{status:'invalid-request'});f.role('viewer');expect(await f.http(command),403,{status:'forbidden'});assert.equal(f.counts().transactions,0);
});
test('composite HTTP refuses partial wrong or extra success fields and late scope loss',async()=>{
 for(const result of [{status:'applied',taskKey,revision:1},{...ack,taskKey:'other'},{...ack,revision:2},{...ack,scheduleId:'other'},{...ack,scheduleRevision:6},{...ack,extra:'private'},{...ack,status:'updated'}]){const f=fixture();f.reply(result);expect(await f.http(command),503,unknown);}
 const f=fixture();f.after(()=>f.role('viewer'));expect(await f.http(command),503,unknown);assert.equal(f.counts().commits,1);
});
test('large valid Japanese composite is not truncated; raw oversized and padded ordinary commands are rejected',async()=>{
 const f=fixture(),long={...command,values:{...values,description:'日'.repeat(2000),tags:Array.from({length:20},(_,i)=>'語'.repeat(60)+i),checklist:Array.from({length:40},(_,i)=>({text:'確'.repeat(195)+i,done:false}))}};assert.ok(Buffer.byteLength(JSON.stringify(long))>16384);expect(await f.http(long),200,ack);assert.equal(f.state().shared.tasks[taskKey].description,long.values.description);assert.deepEqual(f.state().shared.tasks[taskKey].tags,long.values.tags);assert.deepEqual(f.state().shared.tasks[taskKey].checklist.map(({text,done})=>({text,done})),long.values.checklist);
 const g=fixture();for(const [intent,size] of [[command,131073],[{kind:'create',requestId:'legacy',title:'Task',description:''},16385]]){const raw=Buffer.from(JSON.stringify(intent));expect(await g.http(intent,{bodyStream:(async function*(){yield raw;yield Buffer.alloc(size-raw.length,32);})()}),400,{status:'invalid-request'});}assert.equal(g.counts().transactions,0);
});
test('browser freezes nested command before token and never dispatches malformed values or stale scope',async()=>{
 const f=fixture(),draft=structuredClone(command);f.afterToken(()=>{draft.values.tags[0]='Tampered';draft.values.checklist[0].text='Changed';draft.scheduleId='other';});assert.deepEqual(await f.run(draft),ack);assert.equal(f.requests[0].body,JSON.stringify(command));
 const g=fixture();for(const bad of [{...command,extra:undefined},{...command,scheduleId:'../bad'},{...command,expectedScheduleRevision:-1},{...command,values:{...values,extra:undefined}},{...command,values:{...values,checklist:[{text:'x',done:false,id:undefined}]}},{...command,values:{...values,tags:Array(1)}},{...command,values:{...values,pinned:1}}])assert.deepEqual(await g.run(bad),unavailable);assert.deepEqual(await g.run(command,{...scope,role:'viewer',canWriteShared:false}),unavailable);assert.equal(g.requests.length,0);let current=true;g.afterToken(()=>{current=false;});assert.deepEqual(await g.run(command,scope,()=>current),unavailable);assert.equal(g.requests.length,0);
});
test('browser refuses incorrect deterministic task or partial dual ACK and late identity switch',async()=>{
 const f=fixture();f.reply({...ack,taskKey:'formalTask_'+'0'.repeat(64)});assert.deepEqual(await f.run(),unknown);assert.equal(f.requests.length,1);
 const g=fixture();g.afterFetch(()=>{g.auth.currentUser={uid:'bob',isAnonymous:false};});assert.deepEqual(await g.run(),unknown);assert.equal(g.counts().commits,1);
 const h=fixture();h.reply({status:'conflict'});assert.deepEqual(await h.run(),{status:'conflict'});assert.equal(h.counts().transactions,0);
});
test('browser independently validates dual ACK without trusting the HTTP writer',async()=>{
 let reply=ack,code=200,calls=0;const auth={currentUser:{uid:'alice',isAnonymous:false}};
 const transport=createFormalBoardTransport({auth,sdk:{async getIdTokenResult(){return {token,signInProvider:'password',claims:{sub:'alice',email_verified:true}};}},guard:{isPending:()=>false},roomId:'room-a',fetcher:async()=>{calls++;return new Response(JSON.stringify(reply),{status:code});}});
 for(const bad of [{status:'applied',taskKey,revision:1},{...ack,taskKey:'formalTask_'+'0'.repeat(64)},{...ack,revision:2},{...ack,scheduleId:'other'},{...ack,scheduleRevision:'5'},{...ack,private:'secret'},{...ack,status:'updated'}]){reply=bad;assert.deepEqual(await transport.writeBoard(scope,'task-lifecycle',command,()=>true),unknown);}
 reply=ack;assert.deepEqual(await transport.writeBoard(scope,'task-lifecycle',command,()=>true),ack);assert.equal(calls,8);
 code=409;reply={status:'conflict',private:'secret'};assert.deepEqual(await transport.writeBoard(scope,'task-lifecycle',command,()=>true),unknown);
});
