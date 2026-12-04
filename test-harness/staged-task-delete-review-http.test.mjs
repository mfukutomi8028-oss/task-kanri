import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {handleRoomTaskLifecycle as handle} from '../security/room-promotion-request-v572.mjs';
import {planStagedTaskLifecycle as task} from '../security/staged-task-lifecycle.mjs';
import {planStagedScheduleWrite as schedule} from '../security/staged-schedule-write.mjs';
import {dispatchFormalPreviewRequest as dispatch} from './staged-auth-ui-v580/formal-preview-http.mjs';
import {createFormalBoardTransport} from './staged-auth-ui-v580/formal-board-transport.mjs';
const origin='http://127.0.0.1:12345',token='synthetic-token-alice',authorizationHeader='Bearer '+token,project='demo-dependent-delete',now=1796263200000;
const scope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true},actor={uid:'alice',roomId:'room-a',now};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const taskKey='formalTask_'+hash(['alice','createA']),scheduleId='formalSchedule_'+hash(['alice','sourceA']);
const command={kind:'delete',requestId:'deleteA',taskKey,expectedRevision:1};
const ack={status:'applied',taskKey,revision:2},unknown={status:'indeterminate',retrySameRequestId:true},unavailable={status:'unavailable'};
const row={id:scheduleId,title:'Meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',revision:1};
function fixture(){
 const initial={access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},meta:{users:['Alice','Bob'],categories:['Meeting']}},shared:{tasks:{peer:{id:'peer',title:'Peer',revision:2}},schedules:{},knowledge:{k:{title:'Keep'}}},personal:{bob:{todos:{p:{text:'Private'}}}},operations:{other:{keep:true}}};
 const made=task(initial,{kind:'create',requestId:'createA',title:'Target',description:'Private body'},actor);assert.equal(made.action,'commit');
 const linked=schedule(made.room,{kind:'create',requestId:'sourceA',title:row.title,startAt:row.startAt,endAt:row.endAt,location:'Room',memo:'Private memo',assignment:{assignee:'Bob',category:'Meeting'},relation:{taskId:taskKey,expectedTaskRevision:1}},actor);assert.equal(linked.action,'commit');
 let room=linked.room,checks=0,transactions=0,commits=0,credentials=0,lose=false,reply=null,wireReply=null,afterRead=()=>{},before=()=>{},after=()=>{},afterToken=()=>{},afterFetch=()=>{},currentScope={...scope};
 const reads=[],requests=[],auth={currentUser:{uid:'alice',isAnonymous:false}};
 const service={expectedProjectId:project,now:()=>now,async verifyIdToken(t,revoked){assert.equal(revoked,true);if(t!==token)throw Error('Invalid token');return {uid:'alice',aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}};},async transactRoom(id,mutate){assert.equal(id,'room-a');transactions++;await before();const old=structuredClone(room),next=mutate(room);assert.deepEqual(room,old);if(next!==undefined){room=next;commits++;}await after();if(lose)throw Error('Lost ACK');return {committed:next!==undefined,snapshot:{val:()=>structuredClone(room)}};}};
 const inspect=async authHeader=>{checks++;return authHeader===authorizationHeader?{status:'bound',session:{...currentScope}}:{status:'unauthenticated'};};
 const http=(intent=command,patch={})=>dispatch({method:'POST',pathname:'/formal/task-delete-review',origin,originHeader:origin,authorizationHeader,hasBody:true,contentType:'application/json',bodyStream:(async function*(){yield Buffer.from(JSON.stringify(intent));})(),...patch},{inspect,readScheduleDeletionRoom:async id=>{reads.push(id);const copy=structuredClone(room);await afterRead();return copy;},writeLifecycle:request=>reply??handle(request,service)});
 const transport=createFormalBoardTransport({auth,sdk:{async getIdTokenResult(user){credentials++;await afterToken();return {token,signInProvider:'password',claims:{sub:user.uid,email_verified:true}};}},guard:{isPending:()=>false},roomId:'room-a',fetcher:async(path,opts)=>{requests.push({path,body:opts.body,method:opts.method,credentials:opts.credentials,cache:opts.cache,headers:opts.headers});if(wireReply)return new Response(JSON.stringify(wireReply.body),{status:wireReply.code});const result=await http(JSON.parse(opts.body),{pathname:path});await afterFetch();return new Response(result.body,{status:result.code});}});
 return {state:()=>room,counts:()=>({checks,transactions,commits,credentials}),reads,requests,auth,http,review:(intent=command,s=scope,current=()=>true)=>{assert.equal(typeof transport.reviewTaskDeletion,'function','task deletion review transport missing');return transport.reviewTaskDeletion(s,intent,current);},write:(intent,s=scope,current=()=>true)=>transport.writeBoard(s,'task-lifecycle',intent,current),afterRead:fn=>{afterRead=fn;},before:fn=>{before=fn;},after:fn=>{after=fn;},afterToken:fn=>{afterToken=fn;},afterFetch:fn=>{afterFetch=fn;},scope:s=>{currentScope=s;},lose:v=>{lose=v;},reply:v=>{reply=v;},wire:(body,code=200)=>{wireReply={body,code};}};
}
function expect(response,code,value){assert.ok(response,'review route missing');assert.equal(response.code,code);const body=JSON.parse(response.body);if(value)assert.deepEqual(body,value);assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);return body;}
async function approval(f){const result=expect(await f.http(),200);assert.match(result.review.confirmation,/^[0-9a-f]{64}$/);return {...command,scheduleUnlinkApproval:result.review.confirmation};}
const reviewBody=confirmation=>({status:'ok',scope,review:{status:'eligible',task:{id:taskKey,title:'Target',revision:1},schedules:[row],confirmation}});
test('read-only endpoint returns minimal impact from the fixed verified room',async()=>{
 const f=fixture(),before=structuredClone(f.state()),body=expect(await f.http(),200);assert.match(body.review.confirmation,/^[0-9a-f]{64}$/);assert.deepEqual(body,reviewBody(body.review.confirmation));assert.deepEqual(f.reads,['room-a']);assert.deepEqual(f.counts(),{checks:2,transactions:0,commits:0,credentials:0});assert.deepEqual(f.state(),before);
});
test('malformed, oversized and unapproved review commands cannot read the room',async()=>{
 const f=fixture();for(const bad of [{...command,roomId:'other'},{...command,requestId:'__proto__'},{...command,scheduleUnlinkApproval:'0'.repeat(64)},{...command,kind:'create'},{...command,expectedRevision:-1}])expect(await f.http(bad),400,{status:'invalid-request'});
 expect(await f.http(command,{hasBody:false}),400,{status:'invalid-request'});expect(await f.http(command,{contentType:'text/plain'}),400,{status:'invalid-request'});const raw=Buffer.from(JSON.stringify(command));expect(await f.http(command,{bodyStream:(async function*(){yield raw;yield Buffer.alloc(16385-raw.length,32);})()}),400,{status:'invalid-request'});
 expect(await f.http(command,{originHeader:'https://other.invalid'}),403,{status:'forbidden'});expect(await f.http(command,{authorizationHeader:undefined}),401,{status:'unauthenticated'});expect(await f.http(command,{authorizationHeader:'Bearer wrong'}),401,{status:'unauthenticated'});f.scope({...scope,role:'viewer',canWriteShared:false});expect(await f.http(),403,{status:'forbidden'});assert.deepEqual(f.reads,[]);assert.equal(f.counts().transactions,0);
});
test('late scope change discards the protected review before disclosure',async()=>{
 for(const s of [{...scope,roomId:'other'},{...scope,uid:'bob'},{...scope,role:'viewer',canWriteShared:false}]){const f=fixture();f.afterRead(()=>f.scope(s));expect(await f.http(),403,{status:'forbidden'});assert.deepEqual(f.reads,['room-a']);assert.equal(f.counts().checks,2);assert.equal(f.counts().transactions,0);}
});
test('private and unsupported dependencies are generic conflicts; bounded room rejects oversized state',async()=>{
 const f=fixture();f.state().personal.bob.reminders={[taskKey]:true};expect(await f.http(),409,{status:'conflict'});delete f.state().personal.bob.reminders;f.state().shared.schedules[scheduleId].recurrenceSeriesId='series';expect(await f.http(),409,{status:'conflict'});f.state().personal.bob.large='x'.repeat(2097153);expect(await f.http(),409,{status:'unreviewed'});assert.equal(f.counts().transactions,0);
});
test('actual planners through HTTP and browser transport delete and unlink in one transaction',async()=>{
 const f=fixture(),before=structuredClone(f.state()),review=await f.review();assert.equal(review.status,'ok');assert.deepEqual(review.review,reviewBody(review.review.confirmation).review);assert.deepEqual(f.state(),before);assert.equal(f.counts().transactions,0);
 const intent={...command,scheduleUnlinkApproval:review.review.confirmation};assert.deepEqual(await f.write(intent),ack);assert.equal(f.counts().commits,1);assert.equal(f.counts().transactions,1);assert.equal(Object.hasOwn(f.state().shared.tasks,taskKey),false);assert.equal(f.state().shared.schedules[scheduleId].relatedTaskId,'');assert.equal(f.state().shared.schedules[scheduleId].revision,2);assert.deepEqual(f.state().personal,before.personal);assert.deepEqual(f.requests.map(r=>[r.path,JSON.parse(r.body),r.credentials,r.cache]),[['/formal/task-delete-review',command,'omit','no-store'],['/formal/task-lifecycle',intent,'omit','no-store']]);
});
test('competing schedule edit after review aborts deletion inside the trusted transaction',async()=>{
 const f=fixture(),intent=await approval(f);f.before(()=>{f.state().shared.schedules[scheduleId].memo='Competing edit';});expect(await f.http(intent,{pathname:'/formal/task-lifecycle'}),409,{status:'conflict'});assert.equal(f.counts().transactions,1);assert.equal(f.counts().commits,0);assert.equal(f.state().shared.schedules[scheduleId].relatedTaskId,taskKey);assert.equal(f.state().shared.tasks[taskKey].revision,1);
});
test('committed ACK loss is uncertain and exact retry does not update schedules twice',async()=>{
 const f=fixture(),intent=await approval(f);f.lose(true);assert.deepEqual(await f.write(intent),unknown);assert.equal(f.counts().commits,1);const snapshot=structuredClone(f.state());f.lose(false);assert.deepEqual(await f.write(intent),{...ack,status:'already-applied'});assert.deepEqual(f.state(),snapshot);assert.equal(f.counts().commits,1);assert.equal(f.state().shared.schedules[scheduleId].revision,2);
});
test('review transport captures exact command before credentials and rejects stale scope or malformed input',async()=>{
 const f=fixture(),draft={...command};f.afterToken(()=>{draft.taskKey='other';});assert.equal((await f.review(draft)).status,'ok');assert.equal(f.requests[0].body,JSON.stringify(command));
 const g=fixture();for(const bad of [{...command,extra:undefined},{...command,scheduleUnlinkApproval:'0'.repeat(64)},{...command,taskKey:'../bad'},{...command,expectedRevision:-1}])assert.deepEqual(await g.review(bad),unavailable);assert.deepEqual(await g.review(command,{...scope,role:'viewer',canWriteShared:false}),unavailable);assert.equal(g.counts().credentials,0);let current=true;g.afterToken(()=>{current=false;});assert.deepEqual(await g.review(command,scope,()=>current),unavailable);assert.equal(g.requests.length,0);
 const h=fixture();h.afterFetch(()=>{h.auth.currentUser={uid:'bob',isAnonymous:false};});assert.deepEqual(await h.review(),unavailable);
});
test('browser independently refuses wrong review scope, target, rows or extra information',async()=>{
 const f=fixture(),good=reviewBody('a'.repeat(64));for(const bad of [{...good,scope:{...scope,roomId:'other'}},{...good,private:'secret'},{...good,review:{...good.review,confirmation:'wrong'}},{...good,review:{...good.review,task:{...good.review.task,id:'other'}}},{...good,review:{...good.review,task:{...good.review.task,revision:2}}},{...good,review:{...good.review,schedules:[{...row,memo:'secret'}]}},{...good,review:{...good.review,schedules:[row,row]}},{...good,review:{...good.review,schedules:[{...row,endAt:row.startAt}]}},{...good,review:{...good.review,schedules:Array(51).fill(row)}}]){f.wire(bad);assert.deepEqual(await f.review(),unavailable);}
 f.wire(good);assert.deepEqual(await f.review(),{status:'ok',review:good.review});f.wire({status:'conflict',private:'secret'},409);assert.deepEqual(await f.review(),unavailable);
});
test('approved write captures command before token and rejects malformed approval before network',async()=>{
 const f=fixture(),intent=await approval(f),draft={...intent};f.afterToken(()=>{draft.scheduleUnlinkApproval='0'.repeat(64);draft.taskKey='other';});assert.deepEqual(await f.write(draft),ack);assert.equal(f.requests[0].body,JSON.stringify(intent));
 const g=fixture();for(const bad of [{...command,scheduleUnlinkApproval:undefined},{...command,scheduleUnlinkApproval:'invalid'},{...intent,extra:undefined},{...intent,kind:'status'},{...intent,taskKey:'../bad'}])assert.deepEqual(await g.write(bad),unavailable);assert.equal(g.counts().credentials,0);assert.equal(g.requests.length,0);
});
test('HTTP and browser refuse incorrect approved deletion acknowledgments',async()=>{
 const f=fixture(),intent=await approval(f);for(const bad of [{...ack,revision:3},{...ack,taskKey:'other'},{...ack,private:'secret'},{status:'applied',taskKey}]){f.reply(bad);expect(await f.http(intent,{pathname:'/formal/task-lifecycle'}),503,unknown);f.wire(bad);assert.deepEqual(await f.write(intent),unknown);}
 f.wire({status:'conflict',private:'secret'},409);assert.deepEqual(await f.write(intent),unknown);assert.equal(f.counts().transactions,0);
});
