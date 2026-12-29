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

test('department refs are allowed beside company refs, but one marker never points at two places',()=>{
  const place='d-'+'a'.repeat(20),mixed=[refs[0],ref('memo','other',place)];
  assert.deepEqual(decode(encode([link(0),link(1)],mixed),mixed),[link(0),link(1)]);
  assert.throws(()=>encode([link(0)],[refs[0],ref('task','same',place)]),TypeError);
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


// Editor offsets are UTF-16 text units and one unit per atomic reference.
// Expectations are independent of the stored marker format.
const atom=ref=>({type:'reference',ref});
const readDraft=(...args)=>{assert.equal(typeof codec.readInlineDraft,'function','draft projection must be implemented');return codec.readInlineDraft(...args);};
const editDraft=(...args)=>{assert.equal(typeof codec.replaceInlineDraftRange,'function','atomic range editing must be implemented');return codec.replaceInlineDraftRange(...args);};
const serializeDraft=(...args)=>{assert.equal(typeof codec.serializeInlineDraft,'function','draft serialization must be implemented');return codec.serializeInlineDraft(...args);};

test('draft projection separates atomic links from legacy reference cards',()=>{
  const draft=readDraft({body:encode([text('前'),link(1),text('後')],refs),refs});
  assert.deepEqual(draft,{parts:[text('前'),atom(refs[1]),text('後')],legacyRefs:[refs[0],refs[2]]});
});

test('insert multiple links in selection order at an arbitrary caret, retaining unrelated text',()=>{
  const draft={parts:[text('1.  完了\n2. 電話対応')],legacyRefs:[]};
  const result=editDraft(draft,{start:3,end:3,insert:[atom(refs[1]),text(' / '),atom(refs[0])]},'test-room');
  assert.deepEqual(result.draft,{parts:[text('1. '),atom(refs[1]),text(' / '),atom(refs[0]),text(' 完了\n2. 電話対応')],legacyRefs:[]});
  assert.equal(result.caret,8);
  assert.deepEqual(result.payload.refs,[refs[1],refs[0]]);
  assert.deepEqual(decode(result.payload.body,result.payload.refs),[text('1. '),link(0),text(' / '),link(1),text(' 完了\n2. 電話対応')]);
});

test('replacing a selection deletes only covered atomic links and retains unconsumed legacy refs',()=>{
  const draft={parts:[text('A'),atom(refs[0]),text('B'),atom(refs[1]),text('C')],legacyRefs:[refs[2]]};
  const result=editDraft(draft,{start:1,end:3,insert:[text('修正')]},'test-room');
  assert.deepEqual(result.draft,{parts:[text('A修正'),atom(refs[1]),text('C')],legacyRefs:[refs[2]]});
  assert.equal(result.caret,3);
  assert.deepEqual(result.payload.refs,[refs[1],refs[2]]);
});

test('deleting one repeated link retains its reference until the last occurrence is removed',()=>{
  const draft={parts:[atom(refs[0]),text('x'),atom(refs[0])],legacyRefs:[]};
  const first=editDraft(draft,{start:0,end:1,insert:[]},'test-room');
  assert.deepEqual(first.payload.refs,[refs[0]]);
  assert.deepEqual(first.draft.parts,[text('x'),atom(refs[0])]);
  const last=editDraft(first.draft,{start:1,end:2,insert:[]},'test-room');
  assert.deepEqual(last.payload,{body:'x',refs:[]});
});

test('typed marker-like text is escaped, not interpreted as another authorized link',()=>{
  const literal=PREFIX+marker('task','same')+' <b>literal</b>';
  const result=serializeDraft({parts:[text(literal),atom(refs[0])],legacyRefs:[]},'test-room');
  assert.deepEqual(decode(result.body,result.refs),[text(literal),link(0)]);
  assert.deepEqual(readDraft(result).parts,[text(literal),atom(refs[0])]);
});

test('UTF-16 caret offsets preserve complete surrogate pairs and reject split emoji',()=>{
  const draft={parts:[text('A😀B')],legacyRefs:[]};
  assert.throws(()=>editDraft(draft,{start:2,end:2,insert:[atom(refs[0])]},'test-room'),TypeError);
  const result=editDraft(draft,{start:3,end:3,insert:[atom(refs[0])]},'test-room');
  assert.deepEqual(result.draft.parts,[text('A😀'),atom(refs[0]),text('B')]);
  assert.equal(result.caret,4);
});

test('invalid ranges, foreign refs, and encoded length or count overflow are rejected without mutation',()=>{
  const draft={parts:[text('x'.repeat(6000))],legacyRefs:[]};
  const before=JSON.stringify(draft);
  assert.throws(()=>editDraft(draft,{start:6000,end:6000,insert:[atom(refs[0])]},'test-room'),TypeError);
  assert.throws(()=>editDraft(draft,{start:-1,end:1,insert:[]},'test-room'),TypeError);
  assert.throws(()=>editDraft(draft,{start:0,end:6001,insert:[]},'test-room'),TypeError);
  assert.throws(()=>serializeDraft({parts:[atom(ref('task','foreign','other'))],legacyRefs:[]},'test-room'),TypeError);
  const twenty={parts:[],legacyRefs:Array.from({length:20},(_,i)=>ref('task','r'+i))};
  assert.throws(()=>editDraft(twenty,{start:0,end:0,insert:[atom(ref('memo','extra'))]},'test-room'),TypeError);
  assert.equal(JSON.stringify(draft),before);
  assert.equal(twenty.legacyRefs.length,20);
  assert.deepEqual(serializeDraft({parts:[],legacyRefs:[]},'test-room'),{body:'',refs:[]});
});

test('moving a legacy reference into the body does not duplicate it in the payload or cards',()=>{
  const draft={parts:[text('確認: ')],legacyRefs:[refs[0],refs[2]]};
  const result=editDraft(draft,{start:4,end:4,insert:[atom(refs[0])]},'test-room');
  assert.deepEqual(result.payload.refs,[refs[0],refs[2]]);
  assert.deepEqual(readDraft(result.payload),{parts:[text('確認: '),atom(refs[0])],legacyRefs:[refs[2]]});
});


// Formatting is data, not HTML. A reference remains an unstyled atomic item.
const RICH_PREFIX='［業務リンク形式:2］\n';
const styled=(text,marks)=>({type:'text',text,marks});
test('formatting round-trips multiple runs and exact business links without leaking markers into previews',()=>{
  const parts=[styled('重要',{flags:5,color:'red',size:'large',font:'serif'}),text('：'),link(1),styled('確認済み',{flags:2,color:'blue'}),text('\n😀')];
  const body=encode(parts,refs);
  assert.ok(body.startsWith(RICH_PREFIX));
  assert.deepEqual(decode(body,refs),parts);
  assert.equal(preview(body,refs),'重要：［業務リンク］確認済み\n😀');
  assert.deepEqual(decode(body,[refs[1],refs[0],refs[2]])[2],link(0));
});
test('reserved format-two text and marker-like text are literal in newly encoded plain drafts',()=>{
  const literal=RICH_PREFIX+'［書式:1,red,,］'+marker('task','same')+'\\';
  assert.deepEqual(decode(encode([text(literal)],refs),refs),[text(literal)]);
  const parts=[styled(literal,{flags:1}),link(0)];
  assert.deepEqual(decode(encode(parts,refs),refs),parts);
});
test('allowlisted marks reject unknown fields, CSS injection, invalid flags, fonts and sizes',()=>{
  for(const marks of [{flags:16},{flags:-1},{flags:'1'},{color:'url(https://example.invalid)'},{size:'100vw'},{font:'url(x)'},{html:'<img src=x>'}]){
    assert.throws(()=>encode([styled('文字',marks)],refs),TypeError);
  }
});
test('malformed stored style is inert, cannot create a new reference or executable HTML',()=>{
  const raw=RICH_PREFIX+'［書式:16,url(x),,］<img src=x onerror=alert(1)>'+marker('task','missing');
  const parts=decode(raw,refs);
  assert.ok(parts.every(p=>p.type==='text'&&!p.marks));
  assert.ok(preview(raw,refs).includes('<img src=x onerror=alert(1)>'));
  assert.ok(preview(raw,refs).includes(MISSING));
});
test('formatting a selection splits text runs while preserving references and surrounding formatting',()=>{
  const draft={parts:[styled('ABC',{flags:1}),{type:'reference',ref:refs[0]},text('DEF')],legacyRefs:[refs[2]]};
  assert.equal(typeof codec.formatInlineDraftRange,'function');
  const result=codec.formatInlineDraftRange(draft,{start:1,end:6,patch:{flags:4,color:'blue'}},'test-room');
  assert.deepEqual(result.draft,{parts:[styled('A',{flags:1}),styled('BC',{flags:5,color:'blue'}),{type:'reference',ref:refs[0]},styled('DE',{flags:4,color:'blue'}),text('F')],legacyRefs:[refs[2]]});
  assert.deepEqual(codec.readInlineDraft(result.payload),result.draft);
  const cleared=codec.formatInlineDraftRange(result.draft,{start:0,end:7,patch:{clear:true}},'test-room');
  assert.deepEqual(cleared.draft,{parts:[text('ABC'),{type:'reference',ref:refs[0]},text('DEF')],legacyRefs:[refs[2]]});
});
test('range editing retains styled runs after replacement, and size overflow is atomic',()=>{
  const draft={parts:[styled('ABCD',{flags:1})],legacyRefs:[]};
  const next=codec.replaceInlineDraftRange(draft,{start:1,end:3,insert:[styled('😀',{color:'green'})]},'test-room');
  assert.deepEqual(next.draft.parts,[styled('A',{flags:1}),styled('😀',{color:'green'}),styled('D',{flags:1})]);
  assert.deepEqual(codec.readInlineDraft(next.payload),next.draft);
  assert.equal(next.caret,3);
  const long={parts:[text('x'.repeat(6000))],legacyRefs:[]};
  assert.throws(()=>codec.formatInlineDraftRange(long,{start:0,end:1,patch:{flags:1}},'test-room'),TypeError);
  assert.equal(long.parts[0].text.length,6000);
});


const paragraphRoom='test-room',paragraphDraft=(...parts)=>({parts,legacyRefs:[]}),paragraphRef={type:'reference',ref:{roomId:paragraphRoom,type:'task',recordId:'t1'}};
const editLines=(draft,start,end,command)=>codec.editInlineDraftLines(draft,{start,end,command},paragraphRoom);
const enterList=(draft,at,marks)=>codec.continueInlineDraftList(draft,{start:at,end:at},paragraphRoom,marks);
const paragraphText=result=>result.draft.parts.map(part=>part.type==='text'?part.text:'@').join('');
test('number selected lines and retain selection content',()=>{
  const result=editLines(paragraphDraft(text('Alpha\nBeta\nGamma')),0,10,'number');
  assert.equal(paragraphText(result),'1. Alpha\n2. Beta\nGamma');assert.deepEqual(result.range,{start:3,end:16});
});
test('toggle selected numbers off and convert bullets',()=>{
  const draft=paragraphDraft(text('1. A\n2. B'));
  assert.equal(paragraphText(editLines(draft,0,9,'number')),'A\nB');
  assert.equal(paragraphText(editLines(draft,0,9,'bullet')),'\u2022 A\n\u2022 B');
});
test('selection ending at the next line start excludes that line',()=>{
  assert.equal(paragraphText(editLines(paragraphDraft(text('Alpha\nBeta\nGamma')),0,6,'bullet')),'\u2022 Alpha\nBeta\nGamma');
});
test('indent and outdent preserve content and marker',()=>{
  const result=editLines(paragraphDraft(text('1. A')),4,4,'indent');
  assert.equal(paragraphText(result),'  1. A');assert.deepEqual(result.range,{start:6,end:6});
  assert.equal(paragraphText(editLines(result.draft,6,6,'outdent')),'1. A');
});
test('paragraph formatting preserves styled runs and reference atoms',()=>{
  const result=editLines(paragraphDraft(styled('A',{flags:1}),paragraphRef,styled('B\nC',{color:'red'})),0,5,'bullet');
  assert.deepEqual(result.draft.parts,[text('\u2022 '),styled('A',{flags:1}),paragraphRef,styled('B\n',{color:'red'}),text('\u2022 '),styled('C',{color:'red'})]);
  assert.deepEqual(result.payload.refs,[paragraphRef.ref]);assert.deepEqual(codec.readInlineDraft(result.payload),result.draft);
});
test('continue numbered item and renumber following items',()=>{
  const result=enterList(paragraphDraft(text('1. A\n2. B\n3. C')),4);
  assert.equal(paragraphText(result),'1. A\n2. \n3. B\n4. C');assert.deepEqual(result.range,{start:8,end:8});
});
test('continue bullet or manual Japanese bullet and preserve indentation',()=>{
  assert.equal(paragraphText(enterList(paragraphDraft(text('  \u2022 A')),5)),'  \u2022 A\n  \u2022 ');
  assert.equal(paragraphText(enterList(paragraphDraft(text('\u30fbA')),2)),'\u30fbA\n\u30fb');
});
test('empty list item exits without deleting preceding content',()=>{
  const result=enterList(paragraphDraft(text('1. A\n2. ')),8);
  assert.equal(paragraphText(result),'1. A\n');assert.deepEqual(result.range,{start:5,end:5});
});
test('normal paragraph and nonempty selection do not trigger list continuation',()=>{
  assert.equal(enterList(paragraphDraft(text('A')),1),null);
  assert.equal(codec.continueInlineDraftList(paragraphDraft(text('1. A')),{start:0,end:4},paragraphRoom),null);
});
test('list limit failure is atomic',()=>{
  const draft=paragraphDraft(text('A'.repeat(6000)));
  assert.throws(()=>editLines(draft,0,0,'bullet'),TypeError);
  assert.equal(draft.parts[0].text.length,6000);
});
test('unrelated manual leading zero numbers stay intact',()=>{
  assert.equal(paragraphText(editLines(paragraphDraft(text('001. old\n\nA')),11,11,'bullet')),'001. old\n\n\u2022 A');
});
test('number list can continue above four digits',()=>{
  const result=enterList(paragraphDraft(text('9999. A')),7);
  assert.equal(paragraphText(result),'9999. A\n10000. ');
  assert.equal(paragraphText(enterList(result.draft,15)),'9999. A\n');
});
test('list state distinguishes mixed and uniform selections',()=>{
  assert.deepEqual(codec.inlineDraftLineState(paragraphDraft(text('1. A\nB')),{start:0,end:6}),{number:'mixed',bullet:'false',outdent:false});
  assert.deepEqual(codec.inlineDraftLineState(paragraphDraft(text('  \u2022 A')),{start:5,end:5}),{number:'false',bullet:'true',outdent:true});
});
