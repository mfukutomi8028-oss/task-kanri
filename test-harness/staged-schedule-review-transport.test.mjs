import test from 'node:test';
import assert from 'node:assert/strict';
import {createFormalBoardTransport} from './staged-auth-ui-v580/formal-board-transport.mjs';
const scope={uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const command={kind:'create',requestId:'create1',title:'Meeting',startAt:'2026-12-04T00:30:00.000Z',endAt:'2026-12-04T01:30:00.000Z',location:'Room B',memo:'Agenda'};
const options={assignees:['Team','Alice','Bob'],categories:['Meeting','Other']};
const conflict={id:'old',revision:4,title:'Existing',startAt:'2026-12-04T00:00:00.000Z',endAt:'2026-12-04T01:00:00.000Z',assignee:'Alice'};
const review={status:'overlap',conflicts:[conflict],confirmation:'a'.repeat(64)};
const unavailable={status:'unavailable'};
function fixture(){
 const requests=[],auth={currentUser:{uid:'alice',isAnonymous:false}};let reply,code=200,current=true,verified=true,afterToken=()=>{},afterFetch=()=>{},fail=false;
 const transport=createFormalBoardTransport({auth,sdk:{getIdTokenResult:async user=>{await afterToken();return {token:'synthetic',signInProvider:'password',claims:{sub:user.uid,email_verified:verified}};}},guard:{isPending:()=>false},roomId:'room-a',fetcher:async(path,opts)=>{requests.push({path,method:opts.method,credentials:opts.credentials,cache:opts.cache,headers:opts.headers,body:opts.body});await afterFetch();if(fail)throw Error('offline');return new Response(JSON.stringify(reply),{status:code});}});
 const read=(s=scope)=>{assert.equal(typeof transport.readScheduleOptions,'function','schedule options transport missing');return transport.readScheduleOptions(s,()=>current);};
 const inspect=(intent=command,s=scope)=>{assert.equal(typeof transport.reviewSchedule,'function','schedule review transport missing');return transport.reviewSchedule(s,intent,()=>current);};
 const inspectDeletion=(intent,s=scope)=>{assert.equal(typeof transport.reviewScheduleDeletion,'function','schedule deletion review transport missing');return transport.reviewScheduleDeletion(s,intent,()=>current);};
 return {requests,auth,read,inspect,inspectDeletion,reply:(v,status=200)=>{reply=v;code=status;},revoke:()=>{current=false;},unverify:()=>{verified=false;},afterToken:f=>{afterToken=f;},afterFetch:f=>{afterFetch=f;},fail:()=>{fail=true;}};
}
test('options and review use fixed noncached authenticated read routes with minimal response',async()=>{
 const f=fixture();f.reply({status:'ok',scope,options});assert.deepEqual(await f.read(),{status:'ok',options});
 f.reply({status:'ok',scope,review});assert.deepEqual(await f.inspect(),{status:'ok',review});
 assert.deepEqual(f.requests,[{path:'/formal/schedule-options',method:'POST',credentials:'omit',cache:'no-store',headers:{authorization:'Bearer synthetic'},body:undefined},{path:'/formal/schedule-review',method:'POST',credentials:'omit',cache:'no-store',headers:{authorization:'Bearer synthetic','content-type':'application/json'},body:JSON.stringify(command)}]);
 f.reply({status:'ok',scope,options:null});assert.deepEqual(await f.read(),{status:'ok',options:null});f.reply({status:'ok',scope,review:{status:'clear',conflicts:[]}});assert.deepEqual(await f.inspect(),{status:'ok',review:{status:'clear',conflicts:[]}});
});
test('wrong scope, role, unverified credential or stale scope refuses protected reads',async()=>{
 for(const [s,setup] of [[{...scope,uid:'bob'},()=>{}],[{...scope,roomId:'other'},()=>{}],[{...scope,role:'viewer',canWriteShared:false},()=>{}],[scope,f=>f.unverify()],[scope,f=>f.afterToken(()=>f.revoke())]]){const f=fixture();setup(f);assert.deepEqual(await f.read(s),unavailable);assert.deepEqual(await f.inspect(command,s),unavailable);assert.equal(f.requests.length,0);}
});
test('review command is captured before token and rejects delete or already-approved requests',async()=>{
 const f=fixture(),draft=structuredClone(command);f.reply({status:'ok',scope,review});f.afterToken(()=>{draft.title='Tampered';draft.requestId='other';});assert.deepEqual(await f.inspect(draft),{status:'ok',review});assert.equal(f.requests[0].body,JSON.stringify(command));
 for(const bad of [{...command,overlapApproval:'a'.repeat(64)},{...command,kind:'delete'},{...command,requestId:'../bad'}])assert.deepEqual(await f.inspect(bad),unavailable);assert.equal(f.requests.length,1);
});
test('wrong authority or malformed success response cannot supply options or approval',async()=>{
 const f=fixture();for(const body of [{status:'ok',scope:{...scope,uid:'bob'},options},{status:'ok',scope,options:{...options,secret:true}},{status:'ok',scope,options:{...options,assignees:['Alice','alice']}},{status:'ok',scope,options:{...options,categories:[]}}]){f.reply(body);assert.deepEqual(await f.read(),unavailable);}
 for(const r of [{...review,confirmation:'bad'},{...review,conflicts:[]},{...review,conflicts:[{...conflict,memo:'private'}]},{...review,conflicts:[conflict,conflict]},{...review,conflicts:[{...conflict,startAt:'2026-12-04T02:00:00.000Z',endAt:'2026-12-04T03:00:00.000Z'}]},{...review,conflicts:[{...conflict,assignee:'Bob'}]},{status:'clear',conflicts:[conflict]}]){f.reply({status:'ok',scope,review:r});assert.deepEqual(await f.inspect(),unavailable);}
});
test('read conflicts and network failure are distinct from uncertain writes; late scope response is discarded',async()=>{
 const f=fixture();for(const [status,code] of [['conflict',409],['unreviewed',409],['forbidden',403],['invalid-request',400]]){f.reply({status},code);assert.deepEqual(await f.inspect(),{status});}
 f.reply({status:'conflict'},200);assert.deepEqual(await f.inspect(),unavailable);f.fail();assert.deepEqual(await f.inspect(),unavailable);
 const g=fixture();g.reply({status:'ok',scope,review});g.afterFetch(()=>g.revoke());assert.deepEqual(await g.inspect(),unavailable);assert.equal(g.requests.length,1);
});

const deletion={kind:'delete',requestId:'delete1',scheduleId:'formalSchedule_'+'a'.repeat(64),expectedRevision:2};
const eligible={status:'ok',review:{status:'eligible'}};
test('deletion review uses a fixed read-only route and accepts only minimal scoped eligibility',async()=>{
 const f=fixture();f.reply({...eligible,scope});assert.deepEqual(await f.inspectDeletion(deletion),eligible);
 assert.deepEqual(f.requests,[{path:'/formal/schedule-delete-review',method:'POST',credentials:'omit',cache:'no-store',headers:{authorization:'Bearer synthetic','content-type':'application/json'},body:JSON.stringify(deletion)}]);
 assert.deepEqual(await f.inspect(deletion),unavailable);assert.equal(f.requests.length,1);
});
test('deletion review rejects malformed or extra command fields without dispatch',async()=>{
 const f=fixture();for(const intent of [undefined,null,command,{...deletion,roomId:'room-b'},{...deletion,extra:undefined},{...deletion,scheduleId:'../bad'},{...deletion,requestId:'__proto__'},{...deletion,expectedRevision:-1},{...deletion,expectedRevision:Number.MAX_SAFE_INTEGER}])assert.deepEqual(await f.inspectDeletion(intent),unavailable);
 assert.deepEqual(f.requests,[]);
});
test('deletion review rejects viewer, stale scope, unverified identity and cross-room request',async()=>{
 for(const [s,setup] of [[{...scope,role:'viewer',canWriteShared:false},()=>{}],[{...scope,roomId:'room-b'},()=>{}],[{...scope,uid:'bob'},()=>{}],[scope,f=>f.unverify()],[scope,f=>f.revoke()],[scope,f=>f.afterToken(()=>f.revoke())]]){const f=fixture();setup(f);assert.deepEqual(await f.inspectDeletion(deletion,s),unavailable);assert.deepEqual(f.requests,[]);}
});
test('deletion review captures exact command before token and discards late eligibility',async()=>{
 const f=fixture(),draft=structuredClone(deletion);f.reply({...eligible,scope});f.afterToken(()=>{draft.scheduleId='other';draft.expectedRevision=3;});assert.deepEqual(await f.inspectDeletion(draft),eligible);assert.equal(f.requests[0].body,JSON.stringify(deletion));
 const g=fixture();g.reply({...eligible,scope});g.afterFetch(()=>g.revoke());assert.deepEqual(await g.inspectDeletion(deletion),unavailable);
 const h=fixture();h.reply({...eligible,scope});h.afterFetch(()=>{h.auth.currentUser={uid:'bob',isAnonymous:false};});assert.deepEqual(await h.inspectDeletion(deletion),unavailable);
});
test('deletion review fails closed on malformed response or lost read and preserves generic denial',async()=>{
 const f=fixture();for(const body of [{...eligible,scope:{...scope,uid:'bob'}},{...eligible,scope:{...scope,role:'admin'}},{...eligible,scope:{...scope,roomId:'room-b'}},{...eligible,scope,private:'synthetic'},{...eligible,scope,review:{status:'eligible',dependency:'private'}},{status:'ok',scope,review:{status:'clear',conflicts:[]}},{status:'ok',scope,review}]){f.reply(body);assert.deepEqual(await f.inspectDeletion(deletion),unavailable);}
 for(const [status,code] of [['conflict',409],['forbidden',403],['unauthenticated',401],['invalid-request',400],['unavailable',503]]){f.reply({status},code);assert.deepEqual(await f.inspectDeletion(deletion),{status});}
 f.reply({status:'conflict'},200);assert.deepEqual(await f.inspectDeletion(deletion),unavailable);f.reply({status:'conflict',detail:'private'},409);assert.deepEqual(await f.inspectDeletion(deletion),unavailable);f.fail();assert.deepEqual(await f.inspectDeletion(deletion),unavailable);
});

test('relation review captures exact nested selection and rejects malformed relation before dispatch',async()=>{
 const f=fixture(),relation={taskId:'task-a',expectedTaskRevision:4},draft={...command,relation};f.reply({status:'ok',scope,review:{status:'clear',conflicts:[]}});f.afterToken(()=>{relation.taskId='tampered';});assert.deepEqual(await f.inspect(draft),{status:'ok',review:{status:'clear',conflicts:[]}});assert.equal(f.requests[0].body,JSON.stringify({...command,relation:{taskId:'task-a',expectedTaskRevision:4}}));
 for(const bad of [null,{},[],{taskId:'../bad',expectedTaskRevision:4},{taskId:'task-a',expectedTaskRevision:null},{taskId:'',expectedTaskRevision:4},{taskId:'task-a',expectedTaskRevision:4,extra:undefined},{taskId:'task-a',expectedTaskRevision:-1}])assert.deepEqual(await f.inspect({...command,relation:bad}),unavailable);
 assert.equal(f.requests.length,1);
});
test('relation-bearing write is validated before token or network and supports explicit unlink',async()=>{
 const calls=[],auth={currentUser:{uid:'alice',isAnonymous:false}};
 const transport=createFormalBoardTransport({auth,sdk:{getIdTokenResult:async()=>{calls.push('token');return {token:'synthetic',signInProvider:'password',claims:{sub:'alice',email_verified:true}};}},guard:{isPending:()=>false},roomId:'room-a',fetcher:async(path,opts)=>{calls.push([path,JSON.parse(opts.body)]);return new Response(JSON.stringify({status:'applied',scheduleId:'old',revision:5}),{status:200});}});
 const update={...command,kind:'update',scheduleId:'old',expectedRevision:4};
 for(const bad of [null,{taskId:'other',expectedTaskRevision:null},{taskId:'',expectedTaskRevision:0},{taskId:'task-a',expectedTaskRevision:4,uid:undefined}])assert.deepEqual(await transport.writeBoard(scope,'schedule-write',{...update,relation:bad},()=>true),unavailable);
 assert.deepEqual(await transport.writeBoard(scope,'schedule-write',{kind:'delete',requestId:'d',scheduleId:'old',expectedRevision:4,relation:{taskId:'',expectedTaskRevision:null}},()=>true),unavailable);assert.deepEqual(calls,[]);
 const unlink={...update,relation:{taskId:'',expectedTaskRevision:null}};assert.deepEqual(await transport.writeBoard(scope,'schedule-write',unlink,()=>true),{status:'applied',scheduleId:'old',revision:5});assert.deepEqual(calls,['token',['/formal/schedule-write',unlink]]);
});
