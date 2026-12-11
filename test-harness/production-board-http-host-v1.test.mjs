import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import * as hostModule from '../security/production-board-http-host-v1.mjs';

const project='example-board',databaseURL='https://example-board.firebaseio.com',origin='https://board.example.invalid',roomId='room-a';
const core={enableBoardReads:true,enableBoardWrites:true,enableBoardReviews:true,enableBoardTaskDetails:true};
const mount=config=>{
  assert.equal(typeof hostModule.createProductionBoardHttpHostV1,'function');
  return hostModule.createProductionBoardHttpHostV1(config);
};
function fixture(){
  let room={access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},meta:{users:['Alice','Bob'],categories:['IT']}},shared:{},personal:{alice:{todos:{ownA:{id:'ownA',ownerUid:'alice',text:'Alice only',memo:'',completed:false,revision:1,order:1}}},bob:{todos:{ownB:{id:'ownB',ownerUid:'bob',text:'Bob only',memo:'',completed:false,revision:1,order:1}}}}};
  const app={options:{projectId:project,databaseURL}},paths=[],verified=[];
  let transactions=0;
  const copy=value=>structuredClone(value);
  const auth={app,async verifyIdToken(token,checkRevoked){
    verified.push({token,checkRevoked});assert.equal(checkRevoked,true);
    const uid=['alice','bob'].find(id=>token==='synthetic-token-'+id+'-123456789');
    if(!uid)throw Error('Synthetic token denied');
    return {uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}};
  }};
  const database={app,ref(path){
    assert.ok(path==='roomsV2/'+roomId||path.startsWith('roomsV2/'+roomId+'/'),path);paths.push(path);
    const parts=path.split('/').slice(2);
    const snapshot=()=>({val:()=>copy(parts.reduce((value,key)=>value?.[key],room)??null)});
    return {async get(){return snapshot();},orderByKey(){return this;},limitToFirst(){return this;},
      on(event,listener){assert.equal(event,'value');queueMicrotask(()=>listener(snapshot()));},
      off(event,listener){assert.equal(event,'value');assert.equal(typeof listener,'function');},
      async transaction(update){assert.equal(parts.length,0);transactions++;const next=update(copy(room));if(next!==undefined)room=copy(next);return {committed:next!==undefined,snapshot:snapshot()};}};
  }};
  const config={app,auth,database,expectedProjectId:project,databaseURL,allowedOrigins:[origin],features:{...core}};
  return {config,paths,verified,state:()=>copy(room),transactions:()=>transactions,suspend(uid){room.internal.identities[uid].approved=false;}};
}
async function send(handler,uid,path,intent,requestOrigin=origin){
  const body=JSON.stringify({roomId,...(intent===undefined?{}:{intent})});
  const request=Readable.from([Buffer.from(body)]);
  Object.assign(request,{method:'POST',url:'/api/v1/board/'+path,headers:{origin:requestOrigin,authorization:'Bearer synthetic-token-'+uid+'-123456789','content-type':'application/json'}});
  const response={code:0,body:null,writeHead(code){this.code=code;},end(body){this.body=body?JSON.parse(body):null;}};
  assert.equal(await handler(request,response),true);
  return {code:response.code,body:response.body};
}

test('server entry rejects incomplete, unknown or non-boolean feature configuration before either trusted boundary is invoked',()=>{
  const {config,paths,verified}=fixture();
  for(const bad of [null,{},[],{...core,enableBoardWrites:false},{...core,enableBoardReads:'true'},{...core,enableBoardReviews:1},{...core,unknown:true},{...core,enableBoardKnowledge:undefined}]){
    assert.throws(()=>mount({...config,features:bad}),/Explicit board host configuration required/);
  }
  for(const extra of [{service:{}},{environment:{}},{reviewHandler:()=>{}},{writeHandler:()=>{}}])assert.throws(()=>mount({...config,...extra}),/Explicit board host configuration required/);
  assert.throws(()=>mount({...config,allowedOrigins:undefined}),/Explicit board host configuration required/);
  assert.deepEqual(paths,[]);assert.deepEqual(verified,[]);
});

test('server entry composes actual Admin adapter and HTTP routes for approved identity, private reads, writes and revocation',async()=>{
  const f=fixture(),handler=mount(f.config);
  assert.equal(typeof handler,'function');assert.deepEqual(f.paths,[]);
  assert.equal((await send(handler,'alice','access',undefined,'https://unapproved.example.invalid')).code,403);
  assert.deepEqual(f.verified,[]);assert.deepEqual(f.paths,[]);
  const access=await send(handler,'alice','access');assert.equal(access.code,200);assert.equal(access.body.session.uid,'alice');assert.equal(access.body.session.role,'editor');
  const create={kind:'create',requestId:'host-create',title:'Synthetic task',description:'Only synthetic data'};
  assert.equal((await send(handler,'bob','task-lifecycle',create)).code,403);assert.equal(f.transactions(),0);
  const made=await send(handler,'alice','task-lifecycle',create);assert.equal(made.code,200);assert.match(made.body.taskKey,/^formalTask_[a-f0-9]{64}$/);
  assert.equal(f.state().shared.tasks[made.body.taskKey].title,'Synthetic task');
  const saved=f.state();assert.equal((await send(handler,'alice','task-lifecycle',create)).body.status,'already-applied');assert.deepEqual(f.state(),saved);
  const read=await send(handler,'bob','read');assert.equal(read.code,200);assert.deepEqual(read.body.board.todos.map(row=>row.text),['Bob only']);assert.equal(read.body.board.tasks.find(row=>row.id===made.body.taskKey)?.title,'Synthetic task');
  assert.equal(f.paths.every(path=>path.startsWith('roomsV2/room-a')),true);
  assert.equal(f.verified.every(entry=>entry.checkRevoked===true),true);
  f.suspend('alice');assert.equal((await send(handler,'alice','access')).code,403);
  assert.equal((await send(handler,'alice','task-lifecycle',{...create,requestId:'host-suspended'})).code,403);
  assert.equal(Object.keys(f.state().shared.tasks).length,1);
});

test('server entry keeps optional routes closed unless explicitly enabled',async()=>{
  const f=fixture(),off=mount(f.config);
  assert.throws(()=>mount({...f.config,features:{...core,enableBoardTaskMerge:true}}),/Task merge requires/);
  assert.throws(()=>mount({...f.config,features:{...core,enableBoardTaskMerge:true,enableBoardTaskLinks:true}}),/Task merge requires/);
  const query={taskKey:'a',targetKey:'b',expectedRevision:1,expectedTargetRevision:1};
  assert.equal((await send(off,'alice','task-merge-review',query)).code,404);
  const on=mount({...f.config,features:{...core,enableBoardTaskArchive:true,enableBoardTaskLinks:true,enableBoardTaskMerge:true}});
  assert.equal((await send(on,'bob','task-merge-review',query)).code,403);
  assert.equal(f.transactions(),0);
});
