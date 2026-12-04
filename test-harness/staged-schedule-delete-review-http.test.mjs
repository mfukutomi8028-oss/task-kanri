import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
import {planStagedScheduleWrite} from '../security/staged-schedule-write.mjs';
const origin='http://127.0.0.1:5800';
const scope={uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true};
const bound=session=>({status:'bound',session});
const create={kind:'create',requestId:'create1',title:'Meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',location:'Room',memo:'Memo'};
function fixture(){
 const created=planStagedScheduleWrite({access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},shared:{},operations:{},personal:{bob:{todos:{private:{text:'Private fixture'}}}}},create,{uid:'alice',now:1000});
 assert.equal(created.action,'commit');return {room:created.room,intent:{kind:'delete',requestId:'delete1',scheduleId:created.scheduleId,expectedRevision:1}};
}
async function request({room,intent,first=bound(scope),last=first,extra={},raw,missingAdapter=false,readError=false}={}){
 const calls=[];const body=raw??JSON.stringify(intent);const before=structuredClone(room);
 const result=await dispatchFormalPreviewRequest({method:'POST',pathname:'/formal/schedule-delete-review',origin,originHeader:origin,authorizationHeader:'Bearer synthetic',hasBody:true,contentType:'application/json',bodyStream:Readable.from([Buffer.from(body??'')]),...extra},{
  inspect:async token=>{assert.equal(token,'Bearer synthetic');calls.push('inspect');return calls.filter(c=>c==='inspect').length===1?first:last;},
  ...(missingAdapter?{}:{readScheduleDeletionRoom:async roomId=>{calls.push('room:'+roomId);assert.equal(roomId,'room-a');if(readError)throw Error('offline');return room;}}),
  readCollection:async()=>{calls.push('collection');throw Error('Unexpected collection read');},readScheduleSettings:async()=>{calls.push('settings');throw Error('Unexpected settings read');},writeSchedule:async()=>{calls.push('write');throw Error('Unexpected write');}
 });
 assert.deepEqual(room,before);assert.ok(result,'missing deletion review route');assert.equal(result.headers['cache-control'],'no-store');assert.equal(result.headers['set-cookie'],undefined);return {code:result.code,body:JSON.parse(result.body),calls};
}
test('eligible deletion review returns only scoped eligibility and never writes',async()=>{
 const r=await request(fixture());assert.deepEqual(r,{code:200,body:{status:'ok',scope,review:{status:'eligible'}},calls:['inspect','room:room-a','inspect']});
});
test('viewer and missing authority cannot read the room',async()=>{
 const viewer=await request({...fixture(),first:bound({...scope,uid:'bob',displayName:'Bob',role:'viewer',canWriteShared:false})});assert.deepEqual(viewer,{code:403,body:{status:'forbidden'},calls:['inspect']});
 const missing=await request({...fixture(),extra:{authorizationHeader:undefined}});assert.deepEqual(missing,{code:401,body:{status:'unauthenticated'},calls:[]});
});
test('forged fields, non-delete, cross-origin and oversized commands cannot read the room',async()=>{
 const f=fixture();
 for(const intent of [create,{...f.intent,roomId:'room-b'},{...f.intent,expectedRevision:-1},null])assert.deepEqual(await request({...f,intent}),{code:400,body:{status:'invalid-request'},calls:[]});
 assert.deepEqual(await request({...f,extra:{originHeader:'http://evil.invalid'}}),{code:403,body:{status:'forbidden'},calls:[]});
 assert.deepEqual(await request({...f,raw:' '.repeat(16385)}),{code:400,body:{status:'invalid-request'},calls:[]});
});
test('permission or scope change during review discards the result',async()=>{
 for(const last of [bound({...scope,roomId:'room-b'}),bound({...scope,role:'admin'}),bound({...scope,uid:'bob'}),{status:'forbidden'}])assert.deepEqual(await request({...fixture(),last}),{code:403,body:{status:'forbidden'},calls:['inspect','room:room-a','inspect']});
});
test('private dependencies and stale revisions return identical generic conflicts',async()=>{
 const f=fixture();f.room.personal.bob.reminders={[f.intent.scheduleId]:{note:'Private fixture'}};
 const r=await request(f);assert.deepEqual(r,{code:409,body:{status:'conflict'},calls:['inspect','room:room-a','inspect']});
 const stale=fixture();stale.intent.expectedRevision=0;assert.deepEqual(await request(stale),r);
});
test('missing, failed, invalid or oversized snapshots fail closed',async()=>{
 for(const config of [{missingAdapter:true},{readError:true},{room:null},{room:{...fixture().room,large:'a'.repeat(2097153)}},{room:{...fixture().room,huge:Array(100001).fill(0)}}]){
  const r=await request({...fixture(),...config});assert.equal(r.code,503);assert.deepEqual(r.body,{status:'unavailable'});assert.ok(!r.calls.includes('write'));
 }
});
