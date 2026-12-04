import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345';
const request={method:'POST',pathname:'/formal/board',origin,originHeader:origin,authorizationHeader:'Bearer synthetic'};
const row={id:'schedule-a',title:'Meeting',startAt:'2026-12-04T00:30:12.345Z',endAt:'2026-12-04T01:30:12.345Z',revision:4,assignee:'Alice',category:'Meeting',location:'Room A',memo:'Agenda',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',createdBy:'Bob',updatedAt:123,extension:{keep:true}};
const basic={id:row.id,title:row.title,startAt:row.startAt,endAt:row.endAt};
const editor={revision:4,assignee:'Alice',category:'Meeting',location:'Room A',memo:'Agenda'};
async function read(schedules,role='editor',afterRole=role){
 const paths=[],binding=r=>({status:'bound',session:{uid:'alice',roomId:'room-a',displayName:'Alice',role:r,canWriteShared:r!=='viewer'}});
 let checks=0;
 const response=await dispatchFormalPreviewRequest(request,{inspect:async()=>binding(checks++===0?role:afterRole),readCollection:async path=>{paths.push(path);return path==='roomsV2/room-a/shared/schedules'?structuredClone(schedules):null;},now:()=>1796342400000});
 return {code:response.code,body:JSON.parse(response.body),paths,checks};
}
test('canonical standalone schedule projects only reviewed editor fields for authorized editors',async()=>{
 for(const role of ['editor','admin']){const result=await read({'schedule-a':row},role);assert.equal(result.code,200);assert.deepEqual(result.body.board.schedules,[{...basic,editor}]);assert.equal(result.checks,2);assert.equal(result.paths.length,9);assert.ok(result.paths.every(path=>!path.includes('/operations')&&!path.includes('/internal')));}
});
test('legacy, linked, copied and malformed editor metadata stay visible without edit capability',async()=>{
 for(const patch of [{relatedTaskId:'task-a'},{recurrenceSeriesId:'series-a'},{recurrenceDate:'2026-12-04'},{revision:undefined},{revision:Number.MAX_SAFE_INTEGER},{assignee:undefined},{category:' '},{memo:'x'.repeat(1001)},{startAt:'2026-12-04T09:30',endAt:'2026-12-04T10:30'},{endAt:row.startAt}]){
  const candidate={...row,...patch},result=await read({'schedule-a':candidate});assert.equal(result.code,200);assert.deepEqual(result.body.board.schedules,[{...basic,startAt:candidate.startAt,endAt:candidate.endAt}]);
 }
});
test('viewer receives existing schedule projection and role loss during read discards the result',async()=>{
 const view=await read({'schedule-a':row},'viewer');assert.equal(view.code,200);assert.deepEqual(view.body.board.schedules,[basic]);
 const revoked=await read({'schedule-a':row},'editor','viewer');assert.equal(revoked.code,403);assert.deepEqual(revoked.body,{status:'forbidden'});
});
