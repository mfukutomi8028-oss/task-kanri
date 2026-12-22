// Candidate-only symmetric relation authority proof. Never deploy or use a
// live project. Keep production/candidate Rules unchanged until this passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,setWithPriority,update,onValue,runTransaction} from 'firebase/database';
import {createScopedWorkflowReader} from '../board-workflow-scope-v1.mjs';

const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const baseline=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');

// The full candidate was at the 256 KiB Rules budget. In this in-memory
// proof only, use equivalent joined child paths for this exact access lookup.
// This is not an adopted refactor of the checked-in candidate Rules.
const joined=baseline.replace(/root\.child\('boardAccessV1\/'\+\$roomId\)\.child\(auth\.uid\)\.child\('([A-Za-z]+)'\)/g,(_,field)=>
 "root.child('boardAccessV1/'+$roomId+'/'+auth.uid+'/"+field+"')");
const derived=JSON.parse(joined),room=derived.rules.rooms.$roomId,workflow=room.workflowSharedV1;
const viewer="root.child('boardAccessV1/'+$roomId+'/'+auth.uid+'/role').val()==='viewer'||";
assert.ok(workflow['.read'].includes(viewer));
assert.equal(workflow['.write'],false);
assert.equal(workflow.relations,undefined);
const editor=workflow['.read'].replace(viewer,'');
const safeId=key=>"("+key+".matches(/^[A-Za-z0-9_-]+$/)&&"+key+".length<=128&&"+key+"!=='__proto__'&&"+key+"!=='constructor'&&"+key+"!=='prototype')";
const oldRoom="root.child('rooms/'+$roomId)",finalRoom='newData.parent().parent().parent().parent()';
const live=(snapshot,key)=>snapshot+".child('tasks/'+ "+key+"+'/id').val()==="+key;
const reciprocal=snapshot=>snapshot+".parent().parent().child($to+'/'+$from).val()";
// Grant only the exact boolean relation edge. Both endpoint tasks must exist
// before and after the atomic write. Each reciprocal leaf independently
// requires the other to have the identical old AND final value. Parent,
// dependency, archive, duplicate and task deletion grants remain unchanged.
workflow.relations={$from:{$to:{'.write':[
 '('+editor+')',safeId('$from'),safeId('$to'),'$from!==$to',
 live(oldRoom,'$from'),live(oldRoom,'$to'),live(finalRoom,'$from'),live(finalRoom,'$to'),
 reciprocal('data')+'===data.val()',reciprocal('newData')+'===newData.val()',
 '((newData.val()===true&&newData.getPriority()===null)||(!newData.exists()&&data.val()===true))'
].join('&&')}}};
const rules=JSON.stringify(derived);
assert.ok(Buffer.byteLength(rules,'utf8')<=262144,'Derived proof exceeds Rules budget');

// A separate, relation-only revision preserves the existing graph CAS
// semantics. Its last changed pair is a witness, not a live task reference.
// Keeping it outside workflowSharedV1 lets the last edge disappear completely.
// A second exact test-only compaction joins a literal child and a Rules
// wildcard (one path segment) without altering the underlying lookup.
const revisionJoined=rules
 .replace(/\.child\('([A-Za-z0-9_/-]+)'\)\.child\((\$[A-Za-z]+)\)/g,(_,path,key)=>".child('"+path+"/'+"+key+")")
 .replace(/\.child\((\$[A-Za-z]+)\)\.child\('([A-Za-z0-9_/-]+)'\)/g,(_,key,path)=>".child("+key+"+'/"+path+"')")
 .replace(/\.child\('rooms\/'\+\$roomId\+'\/([A-Za-z0-9_/-]+)'\)\.child\((\$[A-Za-z]+)\)/g,(_,path,key)=>".child('rooms/'+$roomId+'/"+path+"/'+"+key+")");
const revisionDerived=JSON.parse(revisionJoined),revisionRoom=revisionDerived.rules.rooms.$roomId;
const marker='workflowRelationRevisionV1',markerBefore=oldRoom+".child('"+marker+"/revision')",markerAfter=finalRoom+".child('"+marker+"/revision')";
const advances=(before,after)=>"((!"+before+".exists()&&"+after+".val()===1)||("+before+".isNumber()&&"+before+".val()>=1&&"+before+".val()%1===0&&"+after+".val()==="+before+".val()+1))";
const focus=finalRoom+".child('"+marker+"/taskId').val()";
// Any changed revision must independently pass the marker rule. The edge
// and mirror cannot advance it on their own.
revisionRoom.workflowSharedV1.relations.$from.$to['.write']+='&&'+markerAfter+'.exists()&&'+markerAfter+'.val()!=='+markerBefore+'.val()&&($from==='+focus+'||$to==='+focus+')';
const witnessTask="newData.child('taskId').val()",witnessPeer="newData.child('peerId').val()";
const witnessPath="'workflowSharedV1/relations/'+"+witnessTask+"+'/'+"+witnessPeer;
const witnessBefore=oldRoom+'.child('+witnessPath+')',witnessAfter='newData.parent().child('+witnessPath+')';
const markerRevision="newData.child('revision')",oldRevision="data.child('revision')";
const mirror='relationRevision',mirrorFinal="newData.parent().child('workflowSharedV1/"+mirror+"')",graphFinal="newData.parent().child('workflowSharedV1/relations')";
// The shared subscription now carries the revision of its exact graph.
// Only a nonempty graph has a mirror; the durable marker records emptiness.
// This avoids combining a cached graph with a newly fetched marker version.
revisionRoom.workflowSharedV1[mirror]={'.write':"newData.parent().parent().child('"+marker+"/revision').val()!=="+markerBefore+'.val()'};
revisionRoom[marker]={
 '.read':editor,
 '.write':[
  '('+editor+')','newData.exists()','newData.getPriority()===null',
  markerRevision+'.isNumber()',markerRevision+'.val()<=9007199254740991',advances(oldRevision,markerRevision),
  // The witness path must be two safe segments; the edge rule separately
  // rejects reserved IDs and verifies both live tasks.
  "newData.child('taskId').isString()",witnessTask+'.matches(/^[A-Za-z0-9_-]{1,128}$/)',"newData.child('peerId').isString()",witnessPeer+'.matches(/^[A-Za-z0-9_-]{1,128}$/)',witnessTask+'!=='+witnessPeer,
  "newData.child('empty').val()===!"+graphFinal+'.exists()',
  '(('+graphFinal+'.exists()&&'+mirrorFinal+'.val()==='+markerRevision+'.val()&&'+mirrorFinal+'.getPriority()===null)||(!'+graphFinal+'.exists()&&!'+mirrorFinal+'.exists()))',
  // Changing the witness leaf invokes the reciprocal leaf rule above. A
  // standalone revision or a witness for an unchanged edge cannot pass.
  "((newData.child('linked').val()===true&&!"+witnessBefore+'.exists()&&'+witnessAfter+".val()===true)||(newData.child('linked').val()===false&&"+witnessBefore+'.val()===true&&!'+witnessAfter+'.exists()))'
 ].join('&&'),
 '.validate':"newData.hasChildren(['revision','taskId','peerId','linked','empty'])",
 ...Object.fromEntries(['revision','taskId','peerId','linked','empty'].map(key=>[key,{'.validate':'newData.getPriority()===null'}])),
 '$other':{'.validate':false}
};
const revisionRules=JSON.stringify(revisionDerived);
assert.ok(Buffer.byteLength(revisionRules,'utf8')<=262144,'Revision proof exceeds Rules budget');

const rootPath='rooms/room-a/';
const member=(role,approved=true)=>({role,approved,displayName:'Alice'});
const task=id=>({id,revision:2,title:'Synthetic task '+id,recurrence:'none',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:''});
const fixture=()=>({
 boardAccessV1:{'room-a':{alice:member('editor'),admin:member('admin'),viewer:member('viewer'),revoked:member('editor',false)},'room-b':{other:member('editor')}},
 rooms:{'room-a':{tasks:{a:task('a'),b:task('b'),c:task('c')},taskRefsV1Meta:{version:1,complete:true,initialTaskCount:3,initialScheduleCount:0,initialLinkedSchedules:0,initialLinkedTaskReferences:0}},
 'room-b':{tasks:{a:task('a'),b:task('b')}}},
 boardPrivateV1:{'room-a':{other:{marker:'unchanged'}}}
});
const edge=(from,to,roomId='room-a')=>'rooms/'+roomId+'/workflowSharedV1/relations/'+from+'/'+to;
const pair=(from,to,value,roomId='room-a')=>({[edge(from,to,roomId)]:value,[edge(to,from,roomId)]:value});
const deleteB={
 [rootPath+'tasks/b']:null,
 [rootPath+'taskDeletionV1/b']:{actorUid:'alice',deletedBy:'Alice',deletedAt:500,taskRevision:2,startRevision:0,knowledgeId:'',knowledgeRevision:0}
};
const claims={email_verified:true,firebase:{sign_in_provider:'password'}};
async function withRules(fn,activeRules=rules){
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules:activeRules}});
 try{
  const admin=callback=>env.withSecurityRulesDisabled(context=>callback(context.database()));
  const who=(uid,extra={})=>env.authenticatedContext(uid,{...claims,...extra}).database();
  const alice=who('alice');
  const reset=(seed=fixture())=>admin(db=>set(ref(db),seed));
  const snapshot=async()=>{let value;await admin(async db=>{value=(await get(ref(db))).val();});return value;};
  const write=(db,patch)=>update(ref(db),patch);
  const deny=async(db,patch,label)=>{
   const before=await snapshot();
   try{await assertFails(write(db,patch));}
   catch(error){throw Error('Expected rejection: '+label,{cause:error});}
   assert.deepEqual(await snapshot(),before,'Rejected update changed root: '+label);
  };
  await fn({alice,who,reset,snapshot,write,deny});
 }finally{await env.cleanup();}
}

test('relation authority permits only symmetric atomic live-task edges',async()=>withRules(async({alice,who,reset,snapshot,write,deny})=>{
 await reset();
 for(const actor of [who('viewer'),who('revoked'),who('other'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}})]){
  await deny(actor,pair('a','b',true),'unauthorized actor');
 }
 for(const [patch,label] of [
  [{[edge('a','b')]:true},'single insertion'],
  [{[edge('a','b')]:true,[edge('b','a')]:false},'different reciprocal values'],
  [pair('a','missing',true),'missing endpoint'],
  [pair('a','a',true),'self edge'],
  [pair('a','b','true'),'nonboolean'],
  [pair('a','b',true,'room-b'),'foreign room'],
  [{[rootPath+'workflowSharedV1/relations']:{a:{b:true},b:{a:true}}},'parent replacement'],
  [{...pair('a','b',true),[rootPath+'workflowSharedV1/dependencies/a/b']:true},'mixed dependency grant'],
  [{...pair('a','b',true),[rootPath+'workflowSharedV1/archives/a']:{archivedAt:1}},'mixed archive grant'],
  [{...pair('a','b',true),[rootPath+'workflowSharedV1/duplicates/a']:{targetId:'b'}},'mixed duplicate grant']
 ])await deny(alice,patch,label);
 await assertSucceeds(write(alice,pair('a','b',true)));
 await assertSucceeds(write(who('admin'),pair('a','c',true)));
 const expected=fixture();expected.rooms['room-a'].workflowSharedV1={relations:{a:{b:true,c:true},b:{a:true},c:{a:true}}};
 assert.deepEqual(await snapshot(),expected);
 const before=await snapshot();
 await assertFails(setWithPriority(ref(alice,edge('a','b')),true,1));
 assert.deepEqual(await snapshot(),before);
 await deny(alice,{[edge('a','b')]:null},'single removal');
 await deny(alice,{[rootPath+'workflowSharedV1/relations']:null},'parent removal');
 await assertSucceeds(write(alice,pair('a','b',null)));
 expected.rooms['room-a'].workflowSharedV1={relations:{a:{c:true},c:{a:true}}};
 assert.deepEqual(await snapshot(),expected);
 await assertSucceeds(write(alice,pair('a','c',null)));
 assert.deepEqual(await snapshot(),fixture());
}));

test('relation authority preserves current deletion fence under competing writes',async()=>withRules(async({alice,who,reset,snapshot,write,deny})=>{
 await reset();
 await assertSucceeds(write(alice,pair('a','b',true)));
 await deny(alice,deleteB,'relation exists before deletion');
 await deny(alice,{...pair('a','b',null),...deleteB},'combined removal and deletion remains protected');
 await assertSucceeds(write(alice,pair('a','b',null)));
 await assertSucceeds(write(alice,deleteB));
 await deny(alice,pair('a','b',true),'deleted target');
 const removed=fixture();delete removed.rooms['room-a'].tasks.b;removed.rooms['room-a'].taskDeletionV1={b:deleteB[rootPath+'taskDeletionV1/b']};
 assert.deepEqual(await snapshot(),removed);
 await reset();
 await deny(alice,{...pair('a','b',true),...deleteB},'combined insertion and deletion');
 const results=await Promise.allSettled([write(alice,pair('a','b',true)),write(who('alice'),deleteB)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const final=await snapshot();
 if(results[0].status==='fulfilled'){
  const expected=fixture();expected.rooms['room-a'].workflowSharedV1={relations:{a:{b:true},b:{a:true}}};
  assert.deepEqual(final,expected);
 }else assert.deepEqual(final,removed);
}));

const markerPath=rootPath+marker;
const mirrorPath=rootPath+'workflowSharedV1/'+mirror;
const witness=(revision,taskId,peerId,linked,empty=false)=>({revision,taskId,peerId,linked,empty});
const revisionPatch=(revision,from,to,linked,empty=false)=>({...pair(from,to,linked?true:null),[markerPath]:witness(revision,from,to,linked,empty),[mirrorPath]:empty?null:revision});

test('relation revision authority binds a changed reciprocal pair to one monotonic witness',async()=>withRules(async({alice,who,reset,snapshot,write,deny})=>{
 await reset();
 for(const actor of [who('viewer'),who('revoked'),who('other')])await deny(actor,revisionPatch(1,'a','b',true),'unauthorized revision actor');
 await assertSucceeds(get(ref(alice,markerPath)));
 await assertFails(get(ref(who('viewer'),markerPath)));
 const valid=revisionPatch(1,'a','b',true);
 for(const [patch,label] of [
  [pair('a','b',true),'missing witness'],
  [{[markerPath]:valid[markerPath]},'standalone witness'],
  [{[mirrorPath]:1},'standalone mirror'],
  [{...valid,[mirrorPath]:null},'missing coherent graph revision'],
  [{...valid,[mirrorPath]:2},'wrong coherent graph revision'],
  [{...valid,[markerPath]:witness(1,'a','b',true,true)},'false empty claim'],
  [revisionPatch(2,'a','b',true),'jumped initial revision'],
  [revisionPatch(1.5,'a','b',true),'fractional revision'],
  [{...valid,[markerPath]:witness(1,'a','c',true)},'unrelated witness'],
  [{...valid,[markerPath]:witness(1,'a','b',false)},'wrong witness direction'],
  [{...valid,[markerPath]:{...valid[markerPath],extra:true}},'additional metadata'],
  [{...valid,[edge('b','a')]:null},'missing reciprocal'],
  [{...valid,...pair('b','c',true)},'change outside selected task']
 ])await deny(alice,patch,label);
 const multi={...valid,...pair('a','c',true)};
 await assertSucceeds(write(alice,multi));
 const expected=fixture();expected.rooms['room-a'].workflowSharedV1={relationRevision:1,relations:{a:{b:true,c:true},b:{a:true},c:{a:true}}};
 expected.rooms['room-a'][marker]=valid[markerPath];
 assert.deepEqual(await snapshot(),expected);
 await deny(alice,{[markerPath]:witness(2,'a','b',true)},'unchanged edge cannot advance revision');
 await deny(alice,{[markerPath]:null},'revision deletion');
 await deny(alice,revisionPatch(1,'a','b',false),'stale removal');
 const removal=revisionPatch(2,'a','b',false);
 await assertSucceeds(write(alice,removal));
 expected.rooms['room-a'].workflowSharedV1={relationRevision:2,relations:{a:{c:true},c:{a:true}}};expected.rooms['room-a'][marker]=removal[markerPath];
 assert.deepEqual(await snapshot(),expected);
},revisionRules));

test('relation revision authority rejects concurrent commands based on the same revision',async()=>withRules(async({alice,who,reset,snapshot,write,deny})=>{
 await reset();
 const first=revisionPatch(1,'a','b',true),second=revisionPatch(1,'a','c',true);
 const results=await Promise.allSettled([write(alice,first),write(who('admin'),second)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const winner=results[0].status==='fulfilled'?'b':'c',loser=winner==='b'?'c':'b';
 const expected=fixture();expected.rooms['room-a'].workflowSharedV1={relationRevision:1,relations:{a:{[winner]:true},[winner]:{a:true}}};
 expected.rooms['room-a'][marker]=witness(1,'a',winner,true);
 assert.deepEqual(await snapshot(),expected);
 await deny(alice,revisionPatch(1,'a',loser,true),'stale replay cannot overwrite winner');
 const fresh=revisionPatch(2,'a',loser,true);
 await assertSucceeds(write(alice,fresh));
 expected.rooms['room-a'].workflowSharedV1={relationRevision:2,relations:{a:{b:true,c:true},b:{a:true},c:{a:true}}};
 expected.rooms['room-a'][marker]=fresh[markerPath];
 assert.deepEqual(await snapshot(),expected);
},revisionRules));

test('relation revision authority preserves ordinary task deletion after the last edge is removed',async()=>withRules(async({alice,reset,snapshot,write,deny})=>{
 await reset();
 await assertSucceeds(write(alice,revisionPatch(1,'a','b',true)));
 await deny(alice,deleteB,'linked task remains protected');
 await deny(alice,{...revisionPatch(2,'a','b',false,true),...deleteB},'combined unlink and task deletion remains protected');
 await deny(alice,revisionPatch(2,'a','b',false),'cannot preserve a mirror after the last edge');
 await deny(alice,{...revisionPatch(2,'a','b',false,true),[mirrorPath]:2},'cannot leave a mirror in an empty graph');
 await assertSucceeds(write(alice,revisionPatch(2,'a','b',false,true)));
 const expected=fixture();expected.rooms['room-a'][marker]=witness(2,'a','b',false,true);
 assert.deepEqual(await snapshot(),expected,'last relation must leave no workflowSharedV1');
 await assertSucceeds(write(alice,deleteB));
 delete expected.rooms['room-a'].tasks.b;expected.rooms['room-a'].taskDeletionV1={b:deleteB[rootPath+'taskDeletionV1/b']};
 assert.deepEqual(await snapshot(),expected,'historical witness is not a live reference');
 await deny(alice,revisionPatch(3,'a','b',true),'cannot link deleted task');
 await assertSucceeds(write(alice,revisionPatch(3,'a','c',true)));
 expected.rooms['room-a'].workflowSharedV1={relationRevision:3,relations:{a:{c:true},c:{a:true}}};
 expected.rooms['room-a'][marker]=witness(3,'a','c',true);
 assert.deepEqual(await snapshot(),expected);
},revisionRules));

const waitUntil=async predicate=>{
 for(let n=0;n<250;n++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,20));}
 throw Error('Expected scoped subscription state was not observed');
};
function scopedRelationReader(alice){
 const scope={status:'bound',roomId:'room-a',uid:'alice',role:'editor',displayName:'Alice'};
 let enabled=false,frozen=false,reads=0,writes=0,patches=[];
 const sdk={ref,runTransaction,get:async target=>{reads++;return get(target);},update:async(target,patch)=>{writes++;patches.push(structuredClone(patch));return update(target,patch);},
  onValue:(target,next,error)=>onValue(target,snapshot=>{if(!frozen)next(snapshot);},error)};
 const reader=createScopedWorkflowReader({scope,readScope:()=>scope,db:alice,sdk,onChange:()=>{},canWrite:()=>enabled,readTaskIds:()=>new Set(['a','b','c'])});
 reader.start();
 return {reader,enable:()=>{enabled=true;},freeze:()=>{frozen=true;},counts:()=>({reads,writes}),patches};
}
test('relation writer integration uses one acknowledged scoped update and the subscribed revision',async()=>withRules(async({alice,reset,snapshot})=>{
 // A staged legacy graph has no revision yet. Subsequent nonempty snapshots
 // include the mirror, and the retained empty witness lets the next edit start.
 const seed=fixture();seed.rooms['room-a'].workflowSharedV1={relations:{a:{b:true},b:{a:true}}};
 await reset(seed);
 const {reader,enable,counts,patches}=scopedRelationReader(alice);
 try{
  await waitUntil(()=>reader.read().state==='ready');
  assert.deepEqual(await reader.writeRelations('a',['b','c'],['b']),{ok:false,error:'write-not-available'});
  enable();
  assert.deepEqual(await reader.writeRelations('a',['b','c'],['b']),{ok:true});
  await waitUntil(()=>reader.read().shared.relationRevision===1);
  assert.deepEqual(counts(),{reads:1,writes:1});
  assert.deepEqual(patches[0],revisionPatch(1,'a','c',true));
  const expected=fixture();expected.rooms['room-a'].workflowSharedV1={relations:{a:{b:true,c:true},b:{a:true},c:{a:true}},relationRevision:1};expected.rooms['room-a'][marker]=witness(1,'a','c',true);
  assert.deepEqual(await snapshot(),expected);
  assert.deepEqual(await reader.writeRelations('a',['b'],['b']),{ok:false,error:'revision-or-relation-mismatch',conflict:true});
  assert.deepEqual(counts(),{reads:1,writes:1});
  assert.deepEqual(await reader.writeRelations('a',['c'],['b','c']),{ok:true});
  await waitUntil(()=>reader.read().shared.relationRevision===2);
  assert.deepEqual(counts(),{reads:1,writes:2},'nonempty mirror must avoid extra reads');
  assert.deepEqual(patches[1],revisionPatch(2,'a','b',false));
  assert.deepEqual(await reader.writeRelations('a',[],['c']),{ok:true});
  await waitUntil(()=>Object.keys(reader.read().shared).length===0);
  assert.deepEqual(counts(),{reads:1,writes:3});
  assert.deepEqual(patches[2],revisionPatch(3,'a','c',false,true));
  delete expected.rooms['room-a'].workflowSharedV1;expected.rooms['room-a'][marker]=witness(3,'a','c',false,true);
  assert.deepEqual(await snapshot(),expected);
  assert.deepEqual(await reader.writeRelations('a',['b'],[]),{ok:true});
  await waitUntil(()=>reader.read().shared.relationRevision===4);
  assert.deepEqual(counts(),{reads:2,writes:4},'empty graph reads only its durable marker');
  assert.deepEqual(patches[3],revisionPatch(4,'a','b',true));
  expected.rooms['room-a'].workflowSharedV1={relations:{a:{b:true},b:{a:true}},relationRevision:4};expected.rooms['room-a'][marker]=witness(4,'a','b',true);
  assert.deepEqual(await snapshot(),expected);
 }finally{reader.dispose();}
},revisionRules));

test('relation writer integration rejects a stale cached graph instead of rebasing it',async()=>withRules(async({alice,who,reset,snapshot,write})=>{
 await reset();
 await assertSucceeds(write(alice,revisionPatch(1,'a','b',true)));
 const {reader,enable,freeze,counts}=scopedRelationReader(alice);
 try{
  await waitUntil(()=>reader.read().state==='ready'&&reader.read().shared.relationRevision===1);
  enable();freeze();
  await assertSucceeds(write(who('admin'),revisionPatch(2,'a','c',true)));
  const before=await snapshot();
  assert.equal(reader.read().shared.relationRevision,1);
  assert.deepEqual(await reader.writeRelations('a',[],['b']),{ok:false,error:'revision-or-relation-mismatch',conflict:true});
  assert.deepEqual(counts(),{reads:1,writes:1},'no automatic retry after conflict');
  assert.deepEqual(await snapshot(),before);
 }finally{reader.dispose();}
},revisionRules));
