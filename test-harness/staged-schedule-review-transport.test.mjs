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
 return {requests,auth,read,inspect,reply:(v,status=200)=>{reply=v;code=status;},revoke:()=>{current=false;},unverify:()=>{verified=false;},afterToken:f=>{afterToken=f;},afterFetch:f=>{afterFetch=f;},fail:()=>{fail=true;}};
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
