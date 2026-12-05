import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const m=await import('../security/staged-room-capacity.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.message.includes('staged-room-capacity.mjs'))return {};throw e;});
function report(value){assert.equal(typeof m.assessStagedRoomCapacity,'function','missing shared capacity assessment');return m.assessStagedRoomCapacity(value);}
function scan(value,reference){assert.equal(typeof m.scanStagedRoom,'function','missing shared room scan');return m.scanStagedRoom(value,reference);}
const limits={bytes:2097152,nodes:100000,depth:64};
function padded(bytes){return {pad:'x'.repeat(bytes-10)};}
function depth(n){let value=null;for(let i=0;i<n;i++)value={a:value};return value;}
function checkMetrics(result,bytes,nodes,d){assert.deepEqual(result.metrics,{bytes:{used:bytes,limit:limits.bytes},nodes:{used:nodes,limit:limits.nodes},depth:{used:d,limit:limits.depth}});}
test('room budget counts compact UTF-8 JSON including escapes, keys, multibyte text and arrays without leaking content',()=>{
 const room={private:{name:'\u65e5\u672c\u8a9e',lines:['\n','"','\\','\u{1f600}']},empty:{},n:42,b:true};
 const original=structuredClone(room),r=report(room);assert.equal(r.status,'normal');
 checkMetrics(r,Buffer.byteLength(JSON.stringify(room)),11,3);assert.deepEqual(r.warnings,[]);assert.deepEqual(room,original);
 assert.equal(JSON.stringify(r).includes(room.private.name),false);assert.equal(JSON.stringify(r).includes('private'),false);
});
test('byte warning is advisory at 80 percent; exact hard limit accepted and next byte refused',()=>{
 const warnAt=1677722;
 assert.equal(report(padded(warnAt-1)).status,'normal');
 const w=report(padded(warnAt));assert.equal(w.status,'warning');assert.deepEqual(w.warnings,['bytes']);checkMetrics(w,warnAt,2,1);
 const full=report(padded(limits.bytes));assert.equal(full.status,'limit-reached');checkMetrics(full,limits.bytes,2,1);
 assert.deepEqual(report(padded(limits.bytes+1)),{status:'over-limit',dimension:'bytes'});
});
test('node and depth pressure cannot hide behind a small serialized byte count',()=>{
 const nodeRoom=n=>({items:Array(n).fill(0)});
 assert.equal(report(nodeRoom(79997)).status,'normal');
 assert.deepEqual(report(nodeRoom(79998)).warnings,['nodes']);
 assert.equal(report(nodeRoom(99998)).status,'limit-reached');
 assert.deepEqual(report(nodeRoom(99999)),{status:'over-limit',dimension:'nodes'});
 assert.equal(report(depth(51)).status,'normal');assert.deepEqual(report(depth(52)).warnings,['depth']);
 assert.equal(report(depth(64)).status,'limit-reached');assert.deepEqual(report(depth(65)),{status:'over-limit',dimension:'depth'});
});
test('malformed snapshot is refused without evaluating accessors or returning a private path',()=>{
 let calls=0;const accessor={};Object.defineProperty(accessor,'private',{enumerable:true,get(){calls++;return 'secret';}});
 const hidden={};Object.defineProperty(hidden,'private',{value:1});const extra=[0];extra.secret=1;
 for(const r of [null,[],{v:undefined},{v:NaN},{v:new Date()},{v:Array(1)},accessor,hidden,{v:extra},{v:Symbol('private')},{v:1n}])assert.deepEqual(report(r),{status:'invalid'});
 assert.equal(calls,0);
});
test('reference callback receives exact paths for keys and values, and a found reference never skips the remaining budget check',()=>{
 const room={operations:{target:'target'},personal:{other:'prefix target suffix'}};
 const allowed=(v,path)=>typeof v==='string'&&v.includes('target')&&JSON.stringify(path)!==JSON.stringify(['operations','target']);
 assert.equal(scan(room,allowed).found,true);
 assert.equal(scan({operations:room.operations},allowed).found,false);
 assert.equal(scan({private:{target:1}},allowed).found,true);
 assert.deepEqual(scan({private:{target:1},pad:'x'.repeat(limits.bytes)},allowed),{status:'over-limit',dimension:'bytes'});
});
const cli=fileURLToPath(new URL('../security/audit-staged-room-capacity.mjs',import.meta.url));
function runCli(value,raw=false){const dir=mkdtempSync(join(tmpdir(),'room-budget-'));try{const path=join(dir,'snapshot.json'),data=raw?value:JSON.stringify(value);writeFileSync(path,data);const r=spawnSync(process.execPath,[cli,path],{encoding:'utf8',timeout:10000});assert.equal(readFileSync(path,'utf8'),Buffer.isBuffer(data)?data.toString('utf8'):data);assert.equal(r.stderr,'');return {code:r.status,report:JSON.parse(r.stdout)};}finally{rmSync(dir,{recursive:true,force:true});}}
test('offline operator command emits only aggregate metrics and leaves the snapshot unchanged',()=>{
 const normal=runCli({private:{title:'secret fixture'}});assert.equal(normal.code,0);assert.equal(normal.report.status,'normal');assert.equal(JSON.stringify(normal).includes('secret fixture'),false);
 const warning=runCli(padded(1800000));assert.equal(warning.code,1);assert.equal(warning.report.status,'warning');
 const over=runCli(padded(2097153));assert.deepEqual(over,{code:2,report:{status:'over-limit',dimension:'bytes'}});
});
test('offline operator command refuses malformed and oversized input without printing content or path',()=>{
 assert.deepEqual(runCli('{"secret":"bad"',true),{code:2,report:{status:'invalid-input'}});
 assert.deepEqual(runCli('x'.repeat(8388609),true),{code:2,report:{status:'input-too-large'}});
 assert.deepEqual(runCli(Buffer.from([0xff,0xfe,0x7b]),true),{code:2,report:{status:'invalid-input'}});
});

test('ordinary writes protect provisional headroom independently for bytes, nodes and depth',()=>{
 assert.equal(typeof m.admitStagedRoomWrite,'function','missing staged capacity admission');
 const admit=m.admitStagedRoomWrite;
 for(const [before,after] of [[padded(1677721),padded(1677722)],[{items:Array(79998).fill(0)},{items:Array(79999).fill(0)}],[depth(51),depth(52)]]){
  assert.equal(admit(before,after,false),false);
  assert.equal(admit(before,after,true),true);
  assert.equal(admit(after,before,false),true);
  assert.equal(admit(after,structuredClone(after),false),true);
 }
 assert.equal(admit(padded(100),padded(1677721),false),true);
 assert.equal(admit(padded(1800000),padded(1800001),false),false);
 assert.equal(admit(padded(1800000),padded(1799999),false),true);
 assert.equal(admit({pad:'x'.repeat(1800000),a:1},{pad:'x'.repeat(1799999),a:depth(52)},false),false);
});
test('terminal allowance does not weaken the original or final hard bounds or JSON validation',()=>{
 assert.equal(typeof m.admitStagedRoomWrite,'function','missing staged capacity admission');
 const admit=m.admitStagedRoomWrite;
 for(const [before,after] of [[padded(2097153),{}],[{},padded(2097153)],[{},depth(65)],[{}, {items:Array(99999).fill(0)}],[{}, {bad:undefined}],[null,{}]])for(const terminal of [true,false])assert.equal(admit(before,after,terminal),false);
 assert.equal(admit(padded(1800000),padded(2097152),true),true);
 assert.equal(admit(padded(1800000),padded(2097152),'true'),false);
});
