import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createFormalBoardTransport} from './staged-auth-ui-v580/formal-board-transport.mjs';
const scope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const taskKey='formalTask_'+'a'.repeat(64),scheduleId='formalSchedule_'+'b'.repeat(64);
const requestId='createA';
const knowledgeId='formalKnowledge_'+createHash('sha256').update(JSON.stringify(['knowledge-create-key-v1','room-a','alice',requestId])).digest('hex');
const plain={kind:'delete',requestId:'deleteA',taskKey,expectedRevision:3};
const values={title:'Guide',summary:'Summary',symptom:'Issue',action:'Fix',checkpoint:''};
const create={kind:'create',requestId,taskKey,expectedTaskRevision:1,values};
const edit={kind:'edit',requestId:'editA',taskKey,expectedTaskRevision:2,knowledgeId,expectedKnowledgeRevision:1,values};
const unlink={kind:'unlink',requestId:'unlinkA',taskKey,expectedTaskRevision:3,knowledgeId,expectedKnowledgeRevision:2};
const eligible=(live=true)=>({status:'ok',scope:{...scope},review:{status:'eligible',task:{id:taskKey,title:'Target task',revision:3},schedules:[{id:scheduleId,title:'Retained schedule',startAt:'2026-12-05T01:00:00.000Z',endAt:'2026-12-05T02:00:00.000Z',revision:1}],knowledge:live?[{id:knowledgeId,title:'Guide',revision:2}]:[],confirmation:'c'.repeat(64)}});
const unavailable={status:'unavailable'},uncertain={status:'indeterminate',retrySameRequestId:true};
const ack=(i=create,status='applied')=>({status,taskKey,taskRevision:i.expectedTaskRevision+1,knowledgeId,knowledgeRevision:i.kind==='create'?1:i.expectedKnowledgeRevision+1});
function fixture(){
 const user={uid:'alice',isAnonymous:false},auth={currentUser:user};let pending=false,current=true,tokenHook=null,respond=async()=>({status:200,body:eligible()}),tokens=0;
 const calls=[];
 const sdk={async getIdTokenResult(u,force){tokens++;assert.equal(u,user);assert.equal(force,false);if(tokenHook)await tokenHook();return {signInProvider:'password',claims:{sub:'alice',email_verified:true},token:'synthetic-token'};}};
 const transport=createFormalBoardTransport({auth,sdk,guard:{isPending:()=>pending},roomId:'room-a',fetcher:async(path,opts)=>{assert.equal(opts.credentials,'omit');assert.equal(opts.cache,'no-store');assert.equal(opts.headers.authorization,'Bearer synthetic-token');assert.equal(opts.method,'POST');assert.equal(opts.headers['content-type'],'application/json');calls.push({path,intent:JSON.parse(opts.body)});const r=await respond(path,opts);return {status:r.status,json:async()=>structuredClone(r.body)};}});
 return {transport,auth,user,calls,tokenCount:()=>tokens,isCurrent:()=>current,setCurrent:v=>current=v,setPending:v=>pending=v,tokenHook:fn=>tokenHook=fn,respond:fn=>respond=fn};
}
async function review(f,command=plain,s=scope){assert.equal(typeof f.transport.reviewTaskDeletionV2,'function','missing mixed browser review');return f.transport.reviewTaskDeletionV2(s,command,f.isCurrent);}
async function remove(f,r,s=scope){assert.equal(typeof f.transport.writeReviewedTaskDeletionV2,'function','missing reviewed mixed browser write');return f.transport.writeReviewedTaskDeletionV2(s,r,f.isCurrent);}
async function write(f,i,s=scope){assert.equal(typeof f.transport.writeKnowledge,'function','missing knowledge browser write');return f.transport.writeKnowledge(s,i,f.isCurrent);}
function reply(f,body,status=200){f.respond(async()=>({status,body}));}

test('mixed review uses its fixed route, captures exact command and returns immutable effects',async()=>{
 const f=fixture(),i=structuredClone(plain);f.tokenHook(()=>{i.requestId='changed';i.expectedRevision=9;});const r=await review(f,i);
 assert.equal(r.status,'ok');assert.deepEqual(r.review,eligible().review);assert.deepEqual(f.calls,[{path:'/formal/task-delete-review-v2',intent:plain}]);
 assert.throws(()=>{r.review.knowledge[0].title='Different';},TypeError);assert.throws(()=>{r.review.schedules.push({});},TypeError);assert.throws(()=>{r.review.confirmation='0'.repeat(64);},TypeError);
});
test('mixed review denies malformed projections, wrong scope and extra protected fields',async()=>{
 for(const mutate of [r=>r.scope.uid='bob',r=>r.review.task.revision=4,r=>r.review.knowledge.push({...r.review.knowledge[0]}),r=>r.review.knowledge[0].summary='private',r=>r.review.knowledge[0].revision=0,r=>r.review.knowledge[0].id='legacy',r=>r.review.schedules[0].endAt=r.review.schedules[0].startAt,r=>r.review.confirmation='bad',r=>r.review.private='secret']){const f=fixture(),r=eligible();mutate(r);reply(f,r);assert.deepEqual(await review(f),unavailable);}
});
test('only a captured review can produce an exact mixed delete command, with live or historical revision',async()=>{
 for(const live of [true,false]){const f=fixture();reply(f,eligible(live));const r=await review(f);assert.equal(r.status,'ok');
  assert.deepEqual(await remove(f,structuredClone(r.review)),unavailable);assert.equal(f.calls.length,1);
  const result={status:'applied',taskKey,revision:live?5:4};reply(f,result);assert.deepEqual(await remove(f,r.review),result);assert.deepEqual(f.calls[1],{path:'/formal/task-delete-v2',intent:{...plain,effectsApproval:'c'.repeat(64)}});
 }
});
test('wrong effect revision or response shape cannot be reported as successful',async()=>{
 for(const [live,revision] of [[true,4],[false,5]]){const f=fixture();reply(f,eligible(live));const r=await review(f);reply(f,{status:'applied',taskKey,revision});assert.deepEqual(await remove(f,r.review),uncertain);}
 const f=fixture(),r=await review(f);for(const result of [{status:'applied',taskKey,revision:5,private:'secret'},{status:'applied',taskKey:'other',revision:5},{status:'conflict',private:'secret'},{status:'updated',taskKey,revision:5}]){reply(f,result,result.status==='conflict'?409:200);assert.deepEqual(await remove(f,r.review),uncertain);}
});
test('same captured mixed review retries the identical command after lost response',async()=>{
 const f=fixture(),r=await review(f);f.respond(async()=>{throw Error('Lost response');});assert.deepEqual(await remove(f,r.review),uncertain);
 const expected={status:'already-applied',taskKey,revision:5};reply(f,expected);assert.deepEqual(await remove(f,r.review),expected);assert.deepEqual(f.calls[1],f.calls[2]);
});
test('mixed review and mutation stop on revoked view, changed scope or changed user',async()=>{
 const f=fixture(),r=await review(f);assert.deepEqual(await remove(f,r.review,{...scope,role:'admin'}),unavailable);f.auth.currentUser={...f.user};assert.deepEqual(await remove(f,r.review),unavailable);f.auth.currentUser=f.user;
 f.setCurrent(false);assert.deepEqual(await remove(f,r.review),unavailable);assert.equal(f.calls.length,1);
 const g=fixture();g.tokenHook(()=>g.setPending(true));assert.deepEqual(await review(g),unavailable);assert.equal(g.calls.length,0);
 const h=fixture(),a=await review(h);h.respond(async()=>{h.setCurrent(false);return {status:200,body:{status:'applied',taskKey,revision:5}};});assert.deepEqual(await remove(h,a.review),uncertain);
});
test('mixed review cannot dispatch a second concurrent write for the same confirmation',async()=>{
 const f=fixture(),r=await review(f);let release;const wait=new Promise(resolve=>release=resolve);f.respond(async()=>{await wait;return {status:200,body:{status:'applied',taskKey,revision:5}};});
 const first=remove(f,r.review);assert.deepEqual(await remove(f,r.review),unavailable);release();assert.deepEqual(await first,{status:'applied',taskKey,revision:5});assert.equal(f.calls.length,2);
});
test('knowledge write snapshots create edit unlink and checks deterministic key and revisions',async()=>{
 for(const command of [create,edit,unlink]){const f=fixture(),input=structuredClone(command);f.tokenHook(()=>{input.requestId='changed';if(input.values)input.values.action='Changed';});const expected=ack(command);reply(f,expected);assert.deepEqual(await write(f,input),expected);assert.deepEqual(f.calls,[{path:'/formal/knowledge-write',intent:command}]);}
});
test('knowledge write refuses malformed or forged input before credentials and invalid ACK after dispatch',async()=>{
 const f=fixture();for(const i of [{...create,uid:'alice'},{...edit,expectedKnowledgeRevision:0},{...create,values:{...values,checkpoint:'x'.repeat(8193)}},{...create,values:{...values,title:'\n'}},{...create,taskKey:'legacy'},{...unlink,values},{...create,values:{...values,action:'\ud800'}}])assert.deepEqual(await write(f,i),unavailable);
 assert.deepEqual(await write(f,create,{...scope,role:'viewer',canWriteShared:false}),unavailable);assert.equal(f.tokenCount(),0);assert.equal(f.calls.length,0);
 for(const result of [{...ack(),knowledgeId:'formalKnowledge_'+'d'.repeat(64)},{...ack(),taskRevision:3},{...ack(),knowledgeRevision:2},{...ack(),body:'private'},{status:'indeterminate',retrySameRequestId:false}]){reply(f,result,result.status==='indeterminate'?503:200);assert.deepEqual(await write(f,create),uncertain);}
});
test('old schedule-only deletion protocol remains unchanged and cannot send new routes through generic writeBoard',async()=>{
 const f=fixture(),old=eligible();delete old.review.knowledge;reply(f,old);assert.deepEqual(await f.transport.reviewTaskDeletion(scope,plain,f.isCurrent),{status:'ok',review:old.review});
 const cmd={...plain,scheduleUnlinkApproval:old.review.confirmation};reply(f,{status:'applied',taskKey,revision:4});assert.deepEqual(await f.transport.writeBoard(scope,'task-lifecycle',cmd,f.isCurrent),{status:'applied',taskKey,revision:4});assert.equal(f.calls[1].path,'/formal/task-lifecycle');assert.deepEqual(await f.transport.writeBoard(scope,'task-delete-v2',{...plain,effectsApproval:old.review.confirmation},f.isCurrent),unavailable);assert.equal(f.calls.length,2);
});

const detailQuery={taskKey,expectedTaskRevision:3};
const detailReply=()=>({status:'ok',scope:{...scope},detail:{taskKey,taskRevision:3,knowledge:{id:knowledgeId,revision:2,values:{...values}},actions:['edit','unlink']}});
async function readDetail(f,q=detailQuery,s=scope){assert.equal(typeof f.transport.readKnowledgeDetail,'function','selected knowledge reader missing');return f.transport.readKnowledgeDetail(s,q,f.isCurrent);}
test('detail request captures selected task and returns immutable minimal editor data',async()=>{
 const f=fixture(),q={...detailQuery};f.tokenHook(()=>{q.taskKey='changed';q.expectedTaskRevision=9;});reply(f,detailReply());const r=await readDetail(f,q);
 assert.deepEqual(r,{status:'ok',detail:detailReply().detail});assert.deepEqual(f.calls,[{path:'/formal/knowledge-detail',intent:detailQuery}]);
 assert.throws(()=>{r.detail.knowledge.values.action='Changed';},TypeError);assert.throws(()=>r.detail.actions.push('create'),TypeError);
});
test('detail validates scope, exact target revision, body fields and action combinations',async()=>{
 for(const mutate of [r=>r.scope.uid='bob',r=>r.detail.taskRevision=4,r=>r.detail.knowledge.revision=0,r=>r.detail.knowledge.id='legacy',r=>r.detail.knowledge.values.summary='x'.repeat(2001),r=>r.detail.knowledge.values.author='Private',r=>r.detail.knowledge.private='secret',r=>r.detail.actions=['create'],r=>r.detail.actions=['unlink','unlink'],r=>r.detail.private='secret',r=>r.detail.knowledge=null]){const f=fixture(),r=detailReply();mutate(r);reply(f,r);assert.deepEqual(await readDetail(f),unavailable);}
 for(const actions of [[],['create']]){const f=fixture(),r=detailReply();r.detail.knowledge=null;r.detail.actions=actions;reply(f,r);assert.deepEqual(await readDetail(f),{status:'ok',detail:r.detail});}
 const f=fixture(),r=detailReply();r.detail.knowledge.revision=500;r.detail.actions=['unlink'];reply(f,r);assert.deepEqual(await readDetail(f),{status:'ok',detail:r.detail});
});
test('detail refuses malformed input before credentials and drops response after user or view changes',async()=>{
 const f=fixture();for(const q of [{...detailQuery,roomId:'other'},{...detailQuery,taskKey:'legacy'},{...detailQuery,expectedTaskRevision:0},{...detailQuery,expectedTaskRevision:Number.MAX_SAFE_INTEGER}])assert.deepEqual(await readDetail(f,q),unavailable);
 assert.deepEqual(await readDetail(f,detailQuery,{...scope,role:'viewer',canWriteShared:false}),unavailable);assert.equal(f.tokenCount(),0);assert.equal(f.calls.length,0);
 const g=fixture();g.respond(async()=>{g.auth.currentUser={...g.user};return {status:200,body:detailReply()};});assert.deepEqual(await readDetail(g),unavailable);
 const h=fixture();reply(h,{status:'conflict'},409);assert.deepEqual(await readDetail(h),{status:'conflict'});reply(h,{status:'conflict',private:'secret'},409);assert.deepEqual(await readDetail(h),unavailable);
});
