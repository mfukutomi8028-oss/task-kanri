import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345',token='Bearer synthetic';
const scope={uid:'alice',roomId:'room-a',displayName:'Same label',role:'viewer',canWriteShared:false};
const note=(patch={})=>({schemaVersion:1,id:'note-a',ownerUid:'alice',roomId:'room-a',createdAt:1000,updatedAt:2000,
  content:{revision:2,text:'Hello!',updatedAt:2000,format:{revision:2,runs:[{start:0,end:5,flags:3,color:'blue',size:'large'}]}},
  appearance:{revision:3,color:'mint',updatedAt:2000},layout:{revision:4,x:320,y:64,width:300,height:240,zIndex:5,page:3,updatedAt:2000},
  mobile:{revision:5,order:1024,updatedAt:2000},unknown:{keep:'Never project'},...patch});
const editor={revisions:{content:2,appearance:3,layout:4,mobile:5},formatRuns:[{start:0,end:5,flags:3,color:'blue',size:'large'}],color:'mint',layout:{x:320,y:64,width:300,height:240,zIndex:5,page:3},mobileOrder:1024};
async function read(item,after=scope){
 const paths=[],checks=[];
 const inspect=async header=>{checks.push(header);return checks.length===1?{status:'bound',session:scope}:after?{status:'bound',session:after}:{status:'forbidden'};};
 const readCollection=async path=>{paths.push(path);assert.ok(path.startsWith('roomsV2/room-a/shared/')||path.startsWith('roomsV2/room-a/personal/alice/'));return path.endsWith('/stickyNotes')?{'note-a':item}:null;};
 const response=await dispatchFormalPreviewRequest({method:'POST',pathname:'/formal/board',origin,originHeader:origin,authorizationHeader:token},{inspect,readCollection});
 assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['set-cookie'],undefined);
 assert.equal(paths.length,9);assert.equal(paths.filter(path=>path.endsWith('/stickyNotes')).length,1);
 return {code:response.code,body:JSON.parse(response.body)};
}
test('canonical own note projects exactly four field revisions, formatting and geometry without internal metadata',async()=>{
 const result=await read(note());assert.equal(result.code,200);assert.deepEqual(result.body.board.stickyNotes,[{id:'note-a',text:'Hello!',editor}]);
 assert.equal(result.body.board.canWriteShared,false);
});
test('legacy page defaults to one and an empty body stays editable without formatting',async()=>{
 const item=note();delete item.layout.page;item.content={revision:1,text:'',updatedAt:1000};
 const result=await read(item);assert.equal(result.code,200);assert.deepEqual(result.body.board.stickyNotes,[{id:'note-a',text:'',editor:{...editor,revisions:{...editor.revisions,content:1},formatRuns:[],layout:{...editor.layout,page:1}}}]);
});
test('invalid or stale formatting, exhausted revisions and unsupported geometry keep existing text-only access',async()=>{
 const variants=[n=>n.content.format.revision=1,n=>n.content.format.runs[0].end=99,n=>n.content.format.runs[0].hidden='private',n=>n.content.format.runs=[{start:0,end:3,flags:1},{start:3,end:5,flags:1}],n=>n.layout.width=12,n=>delete n.mobile,n=>n.appearance.revision=Number.MAX_SAFE_INTEGER-1,n=>n.content.format.runs=Array.from({length:513},()=>({start:0,end:1,flags:1}))];
 for(const change of variants){const item=note();change(item);const result=await read(item);assert.equal(result.code,200);assert.deepEqual(result.body.board.stickyNotes,[{id:'note-a',text:'Hello!'}]);}
});
test('foreign note is never projected even if editable shape is valid',async()=>{
 for(const patch of [{ownerUid:'bob'},{roomId:'other-room'},{ownerUid:undefined}])assert.deepEqual(await read(note(patch)),{code:503,body:{status:'unavailable'}});
});
test('authorization loss after protected read returns no note or editor metadata',async()=>{
 for(const next of [null,{...scope,uid:'bob'},{...scope,role:'editor',canWriteShared:true}])assert.deepEqual(await read(note(),next),{code:403,body:{status:'forbidden'}});
});
