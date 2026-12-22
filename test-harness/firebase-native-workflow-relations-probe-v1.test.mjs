// Candidate-only symmetric relation authority proof. Never deploy or use a
// live project. Keep production/candidate Rules unchanged until this passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,setWithPriority,update} from 'firebase/database';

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
async function withRules(fn){
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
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
