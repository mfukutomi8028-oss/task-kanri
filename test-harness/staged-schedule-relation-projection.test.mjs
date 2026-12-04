import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest as dispatch} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345';
const row={id:'schedule-a',title:'Meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',revision:4,assignee:'Alice',category:'Meeting',location:'Room',memo:'Memo',relatedTaskId:'task-a',recurrenceSeriesId:'',recurrenceDate:''};
const task={id:'task-a',title:'Task A',revision:4,description:'Keep'};
const basic={id:row.id,title:row.title,startAt:row.startAt,endAt:row.endAt};
const editor={revision:4,assignee:'Alice',category:'Meeting',location:'Room',memo:'Memo',relatedTaskId:'task-a'};
async function read(schedules,tasks,role='editor',afterRole=role){
 let checks=0;const paths=[];
 const result=await dispatch({method:'POST',pathname:'/formal/board',origin,originHeader:origin,authorizationHeader:'Bearer synthetic'}, {inspect:async()=>{const r=checks++===0?role:afterRole;return {status:'bound',session:{uid:'alice',roomId:'room-a',displayName:'Alice',role:r,canWriteShared:r!=='viewer'}};},readCollection:async path=>{paths.push(path);return structuredClone(path==='roomsV2/room-a/shared/tasks'?tasks:path==='roomsV2/room-a/shared/schedules'?schedules:null);},now:()=>1796342400000});
 return {code:result.code,body:JSON.parse(result.body),paths,checks};
}
test('existing task association projects minimal edit metadata using the existing board reads',async()=>{
 for(const role of ['editor','admin']){const result=await read({'schedule-a':row},{'task-a':task},role);assert.equal(result.code,200);assert.deepEqual(result.body.board.schedules,[{...basic,editor}]);assert.equal(result.checks,2);assert.equal(result.paths.length,9);assert.equal(result.paths.filter(p=>p==='roomsV2/room-a/shared/tasks').length,1);assert.ok(result.paths.every(p=>!p.includes('/operations')&&!p.includes('/internal')));}
});
test('missing task, unknown linked fields and recurring records remain text-only',async()=>{
 for(const [candidate,tasks] of [[row,{}],[{...row,extension:true},{'task-a':task}],[{...row,recurrenceSeriesId:'series',recurrenceDate:'2026-12-04'},{'task-a':task}]]){const result=await read({'schedule-a':candidate},tasks);assert.equal(result.code,200);assert.deepEqual(result.body.board.schedules,[basic]);}
});
test('viewer and revoked editor receive no editable linked metadata',async()=>{
 const result=await read({'schedule-a':row},{'task-a':task},'viewer');assert.equal(result.code,200);assert.deepEqual(result.body.board.schedules,[basic]);
 const revoked=await read({'schedule-a':row},{'task-a':task},'editor','viewer');assert.equal(revoked.code,403);assert.deepEqual(revoked.body,{status:'forbidden'});
});
