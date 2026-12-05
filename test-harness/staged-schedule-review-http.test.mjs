import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest as dispatch} from './staged-auth-ui-v580/formal-preview-http.mjs';
import {planStagedScheduleWrite} from '../security/staged-schedule-write.mjs';
const origin='http://127.0.0.1:12345';
const scope={uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const meta={users:['Alice','Bob'],categories:['Meeting','Other'],roomName:'System Team',privateSettings:{secret:'do not return'}};
const old={id:'old',title:'Existing meeting',startAt:'2026-12-04T00:00:00.000Z',endAt:'2026-12-04T01:00:00.000Z',assignee:'Alice',category:'Meeting',location:'Room A',memo:'Private details',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',revision:4,createdAt:1000,createdBy:'Alice',updatedAt:1000,updatedBy:'Alice'};
const create={kind:'create',requestId:'create1',title:' New meeting ',startAt:'2026-12-04T00:30:00.000Z',endAt:'2026-12-04T01:30:00.000Z',location:' Room B ',memo:' Agenda '};
const update={kind:'update',requestId:'edit1',scheduleId:'old',expectedRevision:4,title:old.title,startAt:old.startAt,endAt:old.endAt,location:old.location,memo:'New memo'};
const summary={id:'old',revision:4,title:old.title,startAt:old.startAt,endAt:old.endAt,assignee:'Alice'};
const stream=async function*(bytes){yield bytes;};
function fixture(){
 let current={...scope},settings=structuredClone(meta),rows={old:structuredClone(old)},checks=0,after=()=>{};
 const calls=[];
 const deps={inspect:async()=>{checks++;return {status:'bound',session:{...current}};},readScheduleSettings:async room=>{calls.push(['settings',room]);return structuredClone(settings);},readCollection:async path=>{calls.push(['collection',path]);after();return structuredClone(rows);},writeSchedule:()=>{throw Error('Read endpoint must not write');}};
 const run=(route,intent,patch={},overrides={})=>dispatch({method:'POST',pathname:'/formal/'+route,origin,originHeader:origin,authorizationHeader:'Bearer synthetic',hasBody:intent!==undefined,contentType:'application/json',bodyStream:stream(Buffer.from(JSON.stringify(intent??null))),...patch},{...deps,...overrides});
 return {run,calls,checks:()=>checks,role:role=>{current={...current,role,canWriteShared:role!=='viewer'};},settings:v=>{settings=v;},rows:v=>{rows=v;},after:f=>{after=f;},room:()=>({access:{members:{alice:current.role}},internal:{meta:settings,identities:{alice:{approved:true,displayName:'Alice'}}},shared:{schedules:rows}})};
}
function check(response,code){assert.ok(response,'schedule read route missing');assert.equal(response.code,code);assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);return JSON.parse(response.body);}
test('settings route returns only reviewed configured choices and current scope',async()=>{
 const f=fixture();assert.deepEqual(check(await f.run('schedule-options'),200),{status:'ok',scope,options:{assignees:['SystemTeam','Alice','Bob'],categories:['Meeting','Other']}});assert.deepEqual(f.calls,[['settings','room-a']]);assert.equal(f.checks(),2);
 f.settings({users:['Alice','alice'],categories:['Meeting']});assert.deepEqual(check(await f.run('schedule-options'),200),{status:'ok',scope,options:null});
});
test('viewer, missing bearer, invalid origin and unexpected body cannot disclose options or conflict data',async()=>{
 const f=fixture();f.role('viewer');for(const [route,intent] of [['schedule-options',undefined],['schedule-review',create]])assert.deepEqual(check(await f.run(route,intent),403),{status:'forbidden'});
 f.role('editor');assert.deepEqual(check(await f.run('schedule-review',create,{authorizationHeader:undefined}),401),{status:'unauthenticated'});assert.deepEqual(check(await f.run('schedule-review',create,{originHeader:'https://other.invalid'}),403),{status:'forbidden'});assert.deepEqual(check(await f.run('schedule-options',{}),400),{status:'invalid-request'});assert.deepEqual(f.calls,[]);
});
test('review reports exact minimal conflicting records, normalized command and approval accepted by real planner',async()=>{
 const f=fixture(),before=structuredClone(f.room());const body=check(await f.run('schedule-review',create),200);assert.deepEqual(body.scope,scope);assert.equal(body.status,'ok');assert.deepEqual(body.review.conflicts,[summary]);assert.equal(body.review.status,'overlap');assert.match(body.review.confirmation,/^[0-9a-f]{64}$/);assert.deepEqual(Object.keys(body.review).sort(),['confirmation','conflicts','status']);
 assert.deepEqual(f.room(),before);assert.deepEqual(f.calls,[['settings','room-a'],['collection','roomsV2/room-a/shared/schedules']]);
 assert.equal(planStagedScheduleWrite(f.room(),create,{uid:'alice',now:2000}).reason,'overlap-unreviewed');
 const result=planStagedScheduleWrite(f.room(),{...create,overlapApproval:body.review.confirmation},{uid:'alice',now:2000});assert.equal(result.action,'commit');assert.equal(result.room.shared.schedules[result.scheduleId].title,'New meeting');
});
test('review uses current assignment choices and ignores the selected schedule itself',async()=>{
 const f=fixture();assert.deepEqual(check(await f.run('schedule-review',{...create,assignment:{assignee:'Bob',category:'Meeting'}}),200),{status:'ok',scope,review:{status:'clear',conflicts:[]}});
 assert.deepEqual(check(await f.run('schedule-review',update),200),{status:'ok',scope,review:{status:'clear',conflicts:[]}});
 for(const command of [{...update,expectedRevision:3},{...create,assignment:{assignee:'Unknown',category:'Meeting'}},{...update,memo:old.memo}])assert.deepEqual(check(await f.run('schedule-review',command),409),{status:'conflict'});
});
test('new overlapping row or changed revision invalidates preflight approval at transaction time',async()=>{
 const f=fixture();const {review}=check(await f.run('schedule-review',create),200);const changed=f.room();changed.shared.schedules.old.revision++;
 assert.equal(planStagedScheduleWrite(changed,{...create,overlapApproval:review.confirmation},{uid:'alice',now:2000}).reason,'overlap-unreviewed');
 const added=f.room();added.shared.schedules.peer={...old,id:'peer'};assert.equal(planStagedScheduleWrite(added,{...create,overlapApproval:review.confirmation},{uid:'alice',now:2000}).reason,'overlap-unreviewed');
});
test('unreviewable schedules and oversized collection cannot produce a partial conflict confirmation',async()=>{
 const f=fixture();f.rows({old:{...old,revision:undefined}});assert.deepEqual(check(await f.run('schedule-review',create),409),{status:'unreviewed'});
 f.rows(Object.fromEntries(Array.from({length:501},(_,i)=>['s'+i,{...old,id:'s'+i}])));assert.deepEqual(check(await f.run('schedule-review',create),409),{status:'unreviewed'});
 f.rows(null);assert.deepEqual(check(await f.run('schedule-review',create),200),{status:'ok',scope,review:{status:'clear',conflicts:[]}});
});
test('invalid review commands and supplied approval never trigger protected reads',async()=>{
 const f=fixture();for(const command of [{...create,overlapApproval:'0'.repeat(64)},{...create,roomId:'other'},{...create,startAt:'bad'},{kind:'delete',requestId:'del1',scheduleId:'old',expectedRevision:4}])assert.deepEqual(check(await f.run('schedule-review',command),400),{status:'invalid-request'});
 assert.deepEqual(check(await f.run('schedule-review'),400),{status:'invalid-request'});assert.deepEqual(f.calls,[]);
});
test('authorization change after reads and unavailable adapters never return conflict details',async()=>{
 const f=fixture();f.after(()=>f.role('viewer'));assert.deepEqual(check(await f.run('schedule-review',create),403),{status:'forbidden'});
 f.role('editor');assert.deepEqual(check(await f.run('schedule-options',undefined,{}, {readScheduleSettings:undefined}),503),{status:'unavailable'});
 f.role('editor');assert.deepEqual(check(await f.run('schedule-review',create,{}, {readCollection:async()=>{throw Error('private exception');}}),503),{status:'unavailable'});
});
