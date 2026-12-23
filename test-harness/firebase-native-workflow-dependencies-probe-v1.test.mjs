// Isolated authority experiment. Do not deploy: the derived in-memory Rules
// exceed the project's current candidate size budget. No live grant is made.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update,setWithPriority} from 'firebase/database';
import {buildWorkflowDependencyOrder as certificate} from '../board-workflow-scope-v1.mjs';

const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const candidate=JSON.parse(readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8'));
const original=candidate.rules.rooms.$roomId;
assert.equal(original.workflowSharedV1['.write'],false);
assert.equal(original.workflowSharedV1.dependencies,undefined);
const role=original.workflowRelationRevisionV1['.write'].split('&&newData.exists()')[0];
assert.ok(role.includes("role').val()==='editor'")&&role.includes("role').val()==='admin'"));
const marker='workflowDependencyRevisionV1',order='workflowDependencyOrderV1',mirror='dependencyRevision';
const deps='workflowSharedV1/dependencies';
const old="root.child('rooms/'+$roomId)";
const room=depth=>'newData'+'.parent()'.repeat(depth);
const path=(r,p)=>r+".child("+p+")";
const lit=x=>"'"+x+"'";
const v=(r,p)=>path(r,p)+'.val()';
const exists=(r,p)=>path(r,p)+'.exists()';
const m=(r,k)=>v(r,lit(marker+'/'+k));
const active=r=>m(r,'slot');
const fresh=r=>m(r,'revision')+'!=='+m(old,'revision');
const activeProof=(r,p)=>path(r,lit(order+'/')+'+'+active(r)+'+'+p);
const key=k=>k+".matches(/^[A-Za-z0-9_-]{1,128}$/)&&"+k+"!=='__proto__'&&"+k+"!=='constructor'&&"+k+"!=='prototype'";
const live=(r,id)=>v(r,"'tasks/'+"+id+"+'/id'")+'==='+id;
const pairLive=(r,from,to)=>[live(old,from),live(old,to),live(r,from),live(r,to)].join('&&');
const and=(...parts)=>parts.map(p=>'('+p+')').join('&&');
const or=(...parts)=>parts.map(p=>'('+p+')').join('||');
const slotOther=s=>s==="a"?"b":"a";
const forward=(r,from,to)=>path(r,lit(deps+'/')+'+'+from+"+'/'+ "+to);
const reverse=(r,from,to)=>activeProof(r,"'/incoming/'+"+to+"+'/'+ "+from);
const slotGuard=and("$slot==='a'||$slot==='b'",key('$id'));
const slotTransition=(r,adding)=>and(fresh(r), "$slot==="+active(adding?r:old),adding?"$slot!=="+active(old):"$slot!=="+active(r));

function buildRules(){
 const rules=structuredClone(candidate.rules),r=rules.rooms.$roomId;
 // Preserve every existing permission and validation expression. Only the
 // new narrowly scoped dependency paths below are added in this experiment.
 const mr=room(1),revision="newData.child('revision').val()",slot="newData.child('slot').val()";
 const from="newData.child('taskId').val()",to="newData.child('peerId').val()";
 const priorRevision="data.child('revision').val()",priorSlot="data.child('slot').val()";
 const otherAbsent=or(and(slot+"==='a'","!"+exists(mr,lit(order+'/b'))),and(slot+"==='b'","!"+exists(mr,lit(order+'/a'))));
 const nextProof=path(mr,lit(order+'/')+'+'+slot),nextGraph=path(mr,lit(deps)),nextMirror=path(mr,lit('workflowSharedV1/'+mirror));
 const change=or(and("newData.child('linked').val()===true","!"+forward(old,from,to)+'.exists()',forward(mr,from,to)+'.val()===true'),
   and("newData.child('linked').val()===false",forward(old,from,to)+'.val()===true',"!"+forward(mr,from,to)+'.exists()'));
 r[marker]={
  '.read':role,
  '.write':and(role,'newData.exists()','newData.getPriority()===null',
   "newData.child('revision').isNumber()",revision+'<=9007199254740991',
   or(and('!data.exists()',revision+'===1',slot+"==='a'","!"+exists(old,lit(deps)),"!"+exists(old,lit(order))),
      and("data.child('revision').isNumber()",priorRevision+'>=0',priorRevision+'%1===0',revision+'==='+priorRevision+'+1',or(and(priorSlot+"==='a'",slot+"==='b'"),and(priorSlot+"==='b'",slot+"==='a'")))),
   '!'+exists(old,lit(order+'/')+'+'+slot),otherAbsent,
   "newData.child('taskId').isString()","newData.child('peerId').isString()",key(from),key(to),from+'!=='+to,change,
   or(and(nextGraph+'.exists()',nextProof+".child('incoming').exists()",nextProof+".child('ranks').exists()",nextMirror+'.val()==='+revision,nextMirror+'.getPriority()===null'),
      and('!'+nextGraph+'.exists()','!'+nextProof+'.exists()','!'+nextMirror+'.exists()'))),
  '.validate':"newData.hasChildren(['revision','slot','taskId','peerId','linked'])",
  revision:{'.validate':'newData.isNumber()&&newData.getPriority()===null'},slot:{'.validate':'newData.isString()&&newData.getPriority()===null'},
  taskId:{'.validate':'newData.isString()&&newData.getPriority()===null'},peerId:{'.validate':'newData.isString()&&newData.getPriority()===null'},
  linked:{'.validate':'newData.isBoolean()&&newData.getPriority()===null'},'$other':{'.validate':false}
 };
 const er=room(4);
 r.workflowSharedV1.dependencies={'.write':false,'$from':{'$to':{'.write':and(role,key('$from'),key('$to'),'$from!==$to',pairLive(er,'$from','$to'),fresh(er),
   '$from==='+m(er,'taskId'),
   or(and('!data.exists()','newData.val()===true','newData.getPriority()===null',reverse(er,'$from','$to')+'.val()===true'),
      and('data.val()===true','!newData.exists()',reverse(old,'$from','$to')+'.val()===true','!'+reverse(er,'$from','$to')+'.exists()')))}}};
 const rr=room(2);
 r.workflowSharedV1[mirror]={'.write':and(role,fresh(rr),or(and(path(rr,lit(deps))+'.exists()','newData.val()==='+m(rr,'revision'),'newData.getPriority()===null'),and('!'+path(rr,lit(deps))+'.exists()','!newData.exists()')))};
 const ir=room(5),rankRoot=room(3)+".child('ranks')"; // incoming/to/from -> slot
 const rankFrom=rankRoot+'.child($from)',rankTo=rankRoot+'.child($to)';
 const incomingRule=and(role,"$slot==='a'||$slot==='b'",key('$from'),key('$to'),'$from!==$to',
  or(and(slotTransition(ir,true),'!data.exists()','newData.val()===true','newData.getPriority()===null',
    pairLive(ir,'$from','$to'),forward(ir,'$from','$to')+'.val()===true',rankFrom+'.isNumber()',rankTo+'.isNumber()',rankFrom+'.val()<'+rankTo+'.val()'),
   and(slotTransition(ir,false),'data.val()===true','!newData.exists()',forward(old,'$from','$to')+'.val()===true',
     or('!'+forward(ir,'$from','$to')+'.exists()',reverse(ir,'$from','$to')+'.val()===true'))));
 const kr=room(4);
 const rankRule=and(role,slotGuard,
  or(and(slotTransition(kr,true),'!data.exists()','newData.isNumber()','newData.val()>=0','newData.val()<=9007199254740991','newData.val()%1===0','newData.getPriority()===null',live(old,'$id'),live(kr,'$id'),
     or(exists(kr,lit(deps+'/')+'+$id'),"newData.parent().parent().child('incoming/'+$id).exists()")),
    and(slotTransition(kr,false),'data.isNumber()','!newData.exists()')));
 r[order]={'.write':false,'$slot':{incoming:{'$to':{'$from':{'.write':incomingRule}}},ranks:{'$id':{'.write':rankRule}}}};
 return JSON.stringify({rules});
}

const rules=buildRules();
assert.ok(Buffer.byteLength(JSON.stringify(candidate))<=262144,'Checked-in candidate exceeds project budget');
console.log('Derived dependency Rules bytes:',Buffer.byteLength(rules),'(experiment only; candidate unchanged)');
const roomPath='rooms/room-a/';
const claims={email_verified:true,firebase:{sign_in_provider:'password'}};
const task=id=>({id,revision:2,title:'Synthetic '+id,recurrence:'none',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:''});
const member=(role,approved=true)=>({role,approved,displayName:'Alice'});
const fixture=()=>({
 boardAccessV1:{'room-a':{alice:member('editor'),admin:member('admin'),viewer:member('viewer'),revoked:member('editor',false)},'room-b':{other:member('editor')}},
 rooms:{'room-a':{tasks:Object.fromEntries(['a','b','c','d'].map(id=>[id,task(id)])),taskRefsV1Meta:{version:1,complete:true,initialTaskCount:4,initialScheduleCount:0,initialLinkedSchedules:0,initialLinkedTaskReferences:0}},
 'room-b':{tasks:{a:task('a'),b:task('b')}}},boardPrivateV1:{'room-a':{other:{marker:'unchanged'}}}
});

const edgePath=(from,to)=>roomPath+deps+'/'+from+'/'+to;
const rankPath=(slot,id)=>roomPath+order+'/'+slot+'/ranks/'+id;
const incomingPath=(slot,from,to)=>roomPath+order+'/'+slot+'/incoming/'+to+'/'+from;
const markerPath=roomPath+marker,mirrorPath=roomPath+'workflowSharedV1/'+mirror;
const pairs=graph=>Object.entries(graph).flatMap(([from,row])=>Object.keys(row).map(to=>[from,to]));
const graphAfter=(old,from,desired)=>{
 const result=structuredClone(old);
 if(desired.length)result[from]=Object.fromEntries(desired.map(to=>[to,true]));else delete result[from];
 return result;
};
function command(old,revision,from,desired,{forgedRanks}={}){
 const graph=graphAfter(old,from,desired),before=certificate(old),after=forgedRanks?{ranks:forgedRanks}:certificate(graph),
  previous=Object.keys(old[from]??{}),changed=[...new Set([...previous,...desired])].filter(to=>previous.includes(to)!==desired.includes(to));
 if(!changed.length)throw Error('unchanged');
 const slot=revision%2?'a':'b',prior=slotOther(slot),patch={};
 for(const [a,b] of pairs(old))patch[incomingPath(prior,a,b)]=null;
 for(const id of Object.keys(before.ranks))patch[rankPath(prior,id)]=null;
 for(const [a,b] of pairs(graph))patch[incomingPath(slot,a,b)]=true;
 for(const [id,rank] of Object.entries(after.ranks))patch[rankPath(slot,id)]=rank;
 for(const to of changed)patch[edgePath(from,to)]=desired.includes(to)?true:null;
 patch[markerPath]={revision,slot,taskId:from,peerId:changed[0],linked:desired.includes(changed[0])};
 patch[mirrorPath]=pairs(graph).length?revision:null;
 return {graph,patch};
}
function expectedRoom(seed,graph,patch){
 const expected=structuredClone(seed),room=expected.rooms['room-a'];
 const w=room.workflowSharedV1??={};
 if(pairs(graph).length){w.dependencies=graph;w[mirror]=patch[mirrorPath];room[order]={[patch[markerPath].slot]:certificate(graph)};}
 else{delete w.dependencies;delete w[mirror];delete room[order];if(!Object.keys(w).length)delete room.workflowSharedV1;}
 room[marker]=patch[markerPath];
 return expected;
}
async function withRules(fn){
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=callback=>env.withSecurityRulesDisabled(ctx=>callback(ctx.database()));
  const who=(uid,extra={})=>env.authenticatedContext(uid,{...claims,...extra}).database(),alice=who('alice');
  const reset=(seed=fixture())=>admin(db=>set(ref(db),seed));
  const snapshot=async()=>{let value;await admin(async db=>{value=(await get(ref(db))).val();});return value;};
  const write=(db,patch)=>update(ref(db),patch);
  const deny=async(db,patch,label)=>{
   const before=await snapshot();
   try{await assertFails(write(db,patch));}catch(error){throw Error('Expected rejection: '+label,{cause:error});}
   assert.deepEqual(await snapshot(),before,'Rejected update changed root: '+label);
  };
  await fn({alice,who,reset,snapshot,write,deny});
 }finally{await env.cleanup();}
}
test('dependency order authority preserves every old edge during arbitrary valid reorder and rejects forged certificates',async()=>withRules(async({alice,who,reset,snapshot,write,deny})=>{
 const seed=fixture();await reset(seed);
 const first=command({},1,'a',['b']);
 for(const actor of [who('viewer'),who('revoked'),who('other'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}})])await deny(actor,first.patch,'unauthorized actor');
 await deny(alice,{[edgePath('a','b')]:true},'direct edge');
 await deny(alice,{[markerPath]:first.patch[markerPath]},'standalone witness');
 await deny(alice,{...first.patch,[rankPath('a','b')]:0},'equal rank');
 await deny(alice,{...first.patch,[rankPath('a','a')]:2,[rankPath('a','b')]:1},'reversed rank');
 await deny(alice,{...first.patch,[incomingPath('a','a','b')]:null},'missing reverse');
 await deny(alice,{...first.patch,[incomingPath('a','b','a')]:true},'extra reverse');
 await deny(alice,{...first.patch,[rankPath('a','c')]:2},'extra rank');
 await deny(alice,{...first.patch,[mirrorPath]:2},'wrong mirror');
 await deny(alice,{...first.patch,[edgePath('c','d')]:true,[rankPath('a','c')]:2,[rankPath('a','d')]:3,[incomingPath('a','c','d')]:true},'second source');
 await assertSucceeds(write(alice,first.patch));assert.deepEqual(await snapshot(),expectedRoom(seed,first.graph,first.patch));
 const second=command(first.graph,2,'c',['d']);await assertSucceeds(write(alice,second.patch));
 const third=command(second.graph,3,'d',['a']);
 assert.notEqual(certificate(second.graph).ranks.a,certificate(third.graph).ranks.a,'fixture must require reorder');
 const missing={...third.patch};delete missing[incomingPath('a','a','b')];
 await deny(alice,missing,'omitted unchanged reverse edge');
 const lingering={...third.patch};delete lingering[incomingPath('b','a','b')];
 await deny(alice,lingering,'old edge not retired');
 await deny(alice,{...third.patch,[edgePath('a','b')]:null},'unrelated canonical edge removal');
 await deny(alice,{[rankPath('b','a')]:999},'rank change without new epoch');
 await deny(alice,{[roomPath+order+'/b']:null},'parent removal');
 await assertSucceeds(write(alice,third.patch));assert.deepEqual(await snapshot(),expectedRoom(seed,third.graph,third.patch));
 assert.throws(()=>command(third.graph,4,'b',['c']),/dependency-cycle/);
 const cycle=command(third.graph,4,'b',['c'],{forgedRanks:{a:0,b:1,c:2,d:3}});
 await deny(alice,cycle.patch,'cycle with fabricated ranking');
 await deny(alice,third.patch,'stale replay');
 await assertFails(setWithPriority(ref(alice,rankPath('a','a')),certificate(third.graph).ranks.a,5));
 assert.deepEqual(await snapshot(),expectedRoom(seed,third.graph,third.patch));
}));
test('dependency order authority rejects competing cycle edits and keeps actual deletion fence',async()=>withRules(async({alice,who,reset,snapshot,write,deny})=>{
 const seed=fixture();await reset(seed);
 const first=command({},1,'a',['b']),second=command({},1,'b',['a']);
 const outcomes=await Promise.allSettled([write(alice,first.patch),write(who('admin'),second.patch)]);
 assert.equal(outcomes.filter(result=>result.status==='fulfilled').length,1);
 const winner=outcomes[0].status==='fulfilled'?first:second,loser=winner===first?second:first;
 assert.deepEqual(await snapshot(),expectedRoom(seed,winner.graph,winner.patch));
 await deny(alice,loser.patch,'competing stale write');
 const source=winner.patch[markerPath].taskId,target=winner.patch[markerPath].peerId;
 const cycle=command(winner.graph,2,target,[source],{forgedRanks:{[source]:0,[target]:1}});
 await deny(alice,cycle.patch,'fresh opposite edge has no valid rank');
 const deletion={
  [roomPath+'tasks/'+target]:null,
  [roomPath+'taskDeletionV1/'+target]:{actorUid:'alice',deletedBy:'Alice',deletedAt:500,taskRevision:2,startRevision:0,knowledgeId:'',knowledgeRevision:0}
 };
 await deny(alice,deletion,'linked task deletion');
 const remove=command(winner.graph,2,source,[]);
 await deny(alice,{...remove.patch,...deletion},'combined unlink and deletion');
 await assertSucceeds(write(alice,remove.patch));
 const empty=expectedRoom(seed,{},remove.patch);assert.deepEqual(await snapshot(),empty);
 await assertSucceeds(write(alice,deletion));delete empty.rooms['room-a'].tasks[target];empty.rooms['room-a'].taskDeletionV1={[target]:deletion[roomPath+'taskDeletionV1/'+target]};
 assert.deepEqual(await snapshot(),empty);
 const invalid=command({},3,source,[target]);await deny(alice,invalid.patch,'deleted endpoint');
}));
test('dependency order authority requires a certified migrated baseline and allows a staged initial graph',async()=>withRules(async({alice,reset,snapshot,write,deny})=>{
 const originalGraph={a:{b:true},c:{d:true}},seed=fixture();
 seed.rooms['room-a'].workflowSharedV1={dependencies:originalGraph};
 await reset(seed);
 const change=command(originalGraph,1,'d',['a']);
 await deny(alice,change.patch,'legacy graph without certified baseline');
 // Trusted OFFLINE staging is an assumption of this proof; no live migration.
 const staged=structuredClone(seed);
 staged.rooms['room-a'][marker]={revision:0,slot:'b',taskId:'',peerId:'',linked:false};
 staged.rooms['room-a'][order]={b:certificate(originalGraph)};
 staged.rooms['room-a'].workflowSharedV1[mirror]=0;
 await reset(staged);
 await assertSucceeds(write(alice,change.patch));assert.deepEqual(await snapshot(),expectedRoom(staged,change.graph,change.patch));
}));
