import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest as dispatch} from './staged-auth-ui-v580/formal-preview-http.mjs';
import {planStagedScheduleWrite as write} from '../security/staged-schedule-write.mjs';
const origin='http://127.0.0.1:12345',scope={uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const values={title:'Meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',location:'Room',memo:'Memo'};
const create={kind:'create',requestId:'create1',...values},relation={taskId:'task-a',expectedTaskRevision:4};
const old={id:'old',...values,revision:4,assignee:'Alice',category:'Meeting',relatedTaskId:'task-a',recurrenceDate:'',recurrenceSeriesId:''};
const paths={schedules:'roomsV2/room-a/shared/schedules',tasks:'roomsV2/room-a/shared/tasks'};
const clear={status:'ok',scope,review:{status:'clear',conflicts:[]}};
const fixture=()=>({access:{members:{alice:'editor'}},internal:{identities:{alice:{approved:true,displayName:'Alice'}},meta:{users:['Alice'],categories:['Meeting']}},shared:{tasks:{'task-a':{id:'task-a',title:'Task A',revision:4,description:'Synthetic details not returned'}},schedules:{}},personal:{alice:{todos:{p:{text:'Synthetic private'}}}},operations:{}});
async function review(room,intent,{first=scope,last=first,after=()=>{},patch={}}={}){
 const reads=[],before=structuredClone(room);let checks=0;
 const response=await dispatch({method:'POST',pathname:'/formal/schedule-review',origin,originHeader:origin,authorizationHeader:'Bearer synthetic',hasBody:true,contentType:'application/json',bodyStream:(async function*(){yield Buffer.from(JSON.stringify(intent));})(),...patch},{inspect:async()=>({status:'bound',session:checks++===0?first:last}),readScheduleSettings:async id=>{assert.equal(id,'room-a');reads.push('settings');return structuredClone(room.internal.meta);},readCollection:async path=>{reads.push(path);assert.ok(Object.values(paths).includes(path));after(path);return structuredClone(path===paths.tasks?room.shared.tasks:room.shared.schedules);},writeSchedule:()=>{throw Error('review must not write');}});
 assert.deepEqual(room,before);assert.ok(response);assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);return {code:response.code,body:JSON.parse(response.body),reads,checks};
}
test('explicit link review reads only fixed verified task collection and returns no task details',async()=>{
 const r=fixture();assert.deepEqual(await review(r,{...create,relation}),{code:200,body:clear,reads:['settings',paths.schedules,paths.tasks],checks:2});
 assert.deepEqual(await review(r,create),{code:200,body:clear,reads:['settings',paths.schedules],checks:2});
});
test('editing a linked record without a new relation still validates existing target',async()=>{
 const r=fixture();r.shared.schedules.old=old;const intent={...values,kind:'update',requestId:'edit1',scheduleId:'old',expectedRevision:4,memo:'Changed'};
 assert.deepEqual(await review(r,intent),{code:200,body:clear,reads:['settings',paths.schedules,paths.tasks],checks:2});
 r.shared.tasks={};assert.deepEqual(await review(r,intent),{code:409,body:{status:'conflict'},reads:['settings',paths.schedules,paths.tasks],checks:2});
});
test('missing, malformed, stale or oversized task maps cannot authorize a relation',async()=>{
 for(const tasks of [null,{},[],{'task-a':{title:'Task A',revision:5}},{'task-a':{title:'',revision:4}},Object.fromEntries([['task-a',{title:'Task A',revision:4}],...Array.from({length:500},(_,i)=>['t'+i,{title:'Task',revision:1}])])]){
  const r=fixture();r.shared.tasks=tasks;const result=await review(r,{...create,relation});assert.deepEqual(result,{code:409,body:{status:'conflict'},reads:['settings',paths.schedules,paths.tasks],checks:2});
 }
});
test('malformed relation and read-only identity cannot initiate a protected task read',async()=>{
 const r=fixture();for(const command of [{...create,relation:{...relation,roomId:'room-b'}},{...create,relation:{taskId:'../bad',expectedTaskRevision:4}},{...create,roomId:'room-b',relation}])assert.deepEqual(await review(r,command),{code:400,body:{status:'invalid-request'},reads:[],checks:0});
 assert.deepEqual(await review(r,{...create,relation},{first:{...scope,role:'viewer',canWriteShared:false}}),{code:403,body:{status:'forbidden'},reads:[],checks:1});
});
test('late change of room, identity or role discards a successful relation review',async()=>{
 const r=fixture();for(const last of [{...scope,roomId:'room-b'},{...scope,uid:'bob'},{...scope,role:'viewer',canWriteShared:false}])assert.deepEqual(await review(r,{...create,relation},{last}),{code:403,body:{status:'forbidden'},reads:['settings',paths.schedules,paths.tasks],checks:2});
});
test('successful read review does not reserve the task revision or bypass the trusted writer',async()=>{
 const r=fixture(),command={...create,relation};assert.equal((await review(r,command)).code,200);r.shared.tasks['task-a'].revision=5;const before=structuredClone(r);assert.equal(write(r,command,{uid:'alice',now:1000}).action,'deny');assert.deepEqual(r,before);
 const fresh={...command,relation:{taskId:'task-a',expectedTaskRevision:5}};assert.equal((await review(r,fresh)).code,200);const saved=write(r,fresh,{uid:'alice',now:1000});assert.equal(saved.action,'commit');assert.equal(saved.room.shared.schedules[saved.scheduleId].relatedTaskId,'task-a');assert.deepEqual(saved.room.shared.tasks,r.shared.tasks);
});
