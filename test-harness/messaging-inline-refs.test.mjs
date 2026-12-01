import {test} from 'node:test';
import assert from 'node:assert/strict';
const codec=await import('../workspace-messaging-inline-refs.js').catch(error=>{
  if(error.code==='ERR_MODULE_NOT_FOUND'&&String(error.message).includes('workspace-messaging-inline-refs.js'))return {};
  throw error;
});
const encode=(...args)=>{assert.equal(typeof codec.encodeInlineBody,'function','inline body encoder must be implemented');return codec.encodeInlineBody(...args);};
const decode=(...args)=>{assert.equal(typeof codec.decodeInlineBody,'function','inline body decoder must be implemented');return codec.decodeInlineBody(...args);};
const preview=(...args)=>{assert.equal(typeof codec.inlineBodyPreview,'function','safe inline preview must be implemented');return codec.inlineBodyPreview(...args);};
const ref=(type,recordId,roomId='test-room')=>({roomId,type,recordId});
const refs=[ref('task','same'),ref('memo','same'),ref('schedule','future')];
const text=value=>({type:'text',text:value});
const link=index=>({type:'reference',index});
const PREFIX='\uff3b\u696d\u52d9\u30ea\u30f3\u30af\u5f62\u5f0f:1\uff3d\n';
const OPEN='\uff3b\u696d\u52d9\u30ea\u30f3\u30af:';
const CLOSE='\uff3d';
const MISSING='\u53c2\u7167\u3067\u304d\u306a\u3044\u696d\u52d9\u30c7\u30fc\u30bf';
const marker=(type,id)=>OPEN+type+':'+id+CLOSE;

test('Japanese multiline text preserves exact link positions and repeated occurrences',()=>{
  const parts=[text('\u672c\u65e5\u306e\u5831\u544a\n1. '),link(1),text('\u3092\u78ba\u8a8d\n2. '),link(0),text(' / '),link(1),text('\n\u4ee5\u4e0a')];
  const body=encode(parts,refs);
  assert.deepEqual(decode(body,refs),parts);
  assert.ok(body.includes(marker('memo','same')));
  assert.ok(!body.includes('https://'));
});

test('reference identity remains correct after reordering and cannot redirect after removal',()=>{
  const body=encode([link(1),text(' + '),link(0)],refs);
  assert.deepEqual(decode(body,[refs[1],refs[0],refs[2]]),[link(0),text(' + '),link(1)]);
  assert.deepEqual(decode(body,[refs[0],refs[2]]),[text(MISSING+' + '),link(0)]);
});

test('legacy text with a marker-looking string is unchanged and never becomes a link',()=>{
  const literal='ordinary '+marker('task','same')+' <b>text</b> \\';
  assert.equal(encode([text(literal)],refs),literal);
  assert.deepEqual(decode(literal,refs),[text(literal)]);
});

test('reserved prefix and escaped marker-looking text round-trip literally',()=>{
  const literal=PREFIX+marker('memo','same')+' \\ '+OPEN;
  assert.deepEqual(decode(encode([text(literal)],refs),refs),[text(literal)]);
  assert.deepEqual(decode(encode([text(literal),link(0)],refs),refs),[text(literal),link(0)]);
});

test('unknown and malformed markers are inert and mixed-room refs fail closed',()=>{
  assert.deepEqual(decode(PREFIX+marker('task','wrong'),refs),[text(MISSING)]);
  assert.deepEqual(decode(PREFIX+marker('url','https://example.invalid'),refs),[text(marker('url','https://example.invalid'))]);
  assert.ok(decode(PREFIX+marker('task','same'),[refs[0],ref('memo','same','foreign')]).every(p=>p.type==='text'));
  assert.throws(()=>encode([link(0)],[refs[0],ref('memo','same','foreign')]),TypeError);
});

test('Unicode and delimiter-like IDs use exact canonical identity and no title metadata',()=>{
  const unicode=[ref('task','\u30bf\u30b9\u30af:%\uff3d\ud83d\ude00')];
  assert.deepEqual(decode(encode([link(0)],unicode),unicode),[link(0)]);
  assert.throws(()=>encode([link(0)],[{...refs[0],title:'private title'}]),TypeError);
});

test('message and reference limits are enforced before generating a body',()=>{
  assert.equal(encode([text('a'.repeat(6000))],[]).length,6000);
  assert.throws(()=>encode([text('a'.repeat(6001))],[]),TypeError);
  assert.throws(()=>encode([text('a'.repeat(6000)),link(0)],refs),TypeError);
  assert.throws(()=>encode([link(3)],refs),TypeError);
  assert.throws(()=>encode([link(-1)],refs),TypeError);
  assert.throws(()=>encode([link(0)],Array.from({length:21},(_,i)=>ref('task','r'+i))),TypeError);
  assert.throws(()=>encode([text('a\u0000b')],[]),TypeError);
});

test('safe preview retains human text without exposing reference identity or markup tokens',()=>{
  const body=encode([text('A '),link(1),text(' B')],refs);
  assert.equal(preview(body,refs),'A \uff3b\u696d\u52d9\u30ea\u30f3\u30af\uff3d B');
  assert.equal(preview('plain body',refs),'plain body');
});
