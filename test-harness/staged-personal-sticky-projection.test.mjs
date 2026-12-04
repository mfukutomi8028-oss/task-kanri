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
async function read(item,after=scope,notes=null){
 const paths=[],checks=[];
 const inspect=async header=>{checks.push(header);return checks.length===1?{status:'bound',session:scope}:after?{status:'bound',session:after}:{status:'forbidden'};};
 const readCollection=async path=>{paths.push(path);assert.ok(path.startsWith('roomsV2/room-a/shared/')||path.startsWith('roomsV2/room-a/personal/alice/'));return path.endsWith('/stickyNotes')?(notes??{'note-a':item}):null;};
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

test('mobile hints reflect the canonical same-page planner without exposing extra metadata',async()=>{
 const a=note(),b=note({id:'note-b',mobile:{revision:1,order:2048,updatedAt:2000}}),other=note({id:'note-c',layout:{...a.layout,page:4},mobile:{revision:1,order:512,updatedAt:2000}});
 const result=await read(a,scope,{'note-c':other,'note-b':b,'note-a':a});assert.equal(result.code,200);
 const rows=result.body.board.stickyNotes;assert.deepEqual(rows.map(r=>r.id),['note-a','note-b','note-c']);assert.deepEqual(rows.find(r=>r.id==='note-a').mobileMoves,['down']);assert.deepEqual(rows.find(r=>r.id==='note-b').mobileMoves,['up']);assert.equal(rows.find(r=>r.id==='note-c').mobileMoves,undefined);
 const invalid=note({id:'note-b',mobile:null});const unavailable=await read(a,scope,{'note-a':a,'note-b':invalid});assert.equal(unavailable.code,200);assert.ok(unavailable.body.board.stickyNotes.every(r=>!r.mobileMoves));
 const tied=note({id:'note-b',mobile:{revision:1,order:0,updatedAt:2000}}),zero=note({mobile:{revision:5,order:1,updatedAt:2000}});
 const noGap=await read(zero,scope,{'note-a':zero,'note-b':tied});assert.equal(noGap.code,200);assert.equal(noGap.body.board.stickyNotes.find(r=>r.id==='note-a').mobileMoves,undefined);
});

test('canvas gets the authoritative creation tie-break order without timestamps or unsupported records',async()=>{
 const a=note({createdAt:1500}),b=note({id:'note-b',createdAt:1000,layout:{...a.layout,page:4}}),c=note({id:'note-c',createdAt:1000,layout:{...a.layout,page:2}});
 const result=await read(a,scope,{'note-a':a,'note-c':c,'note-b':b});
 assert.equal(result.code,200);assert.deepEqual(result.body.board.stickyCanvasOrder,['note-b','note-c','note-a']);
 assert.deepEqual(result.body.board.stickyNotes.map(row=>row.id),['note-c','note-a','note-b']);
 assert.ok(result.body.board.stickyNotes.every(row=>!Object.hasOwn(row,'createdAt')&&!Object.hasOwn(row,'updatedAt')&&!Object.hasOwn(row,'ownerUid')));
 const invalid=note({id:'note-b',content:{...a.content,format:{revision:1,runs:[]}}});
 const fallback=await read(a,scope,{'note-a':a,'note-b':invalid});assert.equal(fallback.code,200);assert.equal(fallback.body.board.stickyCanvasOrder,undefined);assert.equal(fallback.body.board.stickyNotes.length,2);
 const empty=await read(a,scope,{});assert.deepEqual(empty.body.board.stickyCanvasOrder,[]);
});
