import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createProductionSharedStatusHttpHandlerV1,productionSharedStatusRoutesV1} from '../security/room-shared-status-http-v1.mjs';

const origin='https://board.example';
const token='synthetic.jwt-token-123456789';
const service={expectedProjectId:'task-kanri-2ad16',verifyIdToken(){},readRoom(){},transactRoom(){},now(){}};
const intent={kind:'rename-shared',requestId:'request-1',baseline:['未着手','Waiting','完了'],status:'Waiting',nextStatus:'Review'};
const reviewResult={status:'ready',count:2,targetStatus:'Review',confirmation:'a'.repeat(64),
  affected:[{taskKey:'private-task-a',expectedRevision:1},{taskKey:'private-task-b',expectedRevision:4}]};
function request(method,path,headers={},body=''){
  const stream=Readable.from(body?[Buffer.from(body,'utf8')]:[]);
  stream.method=method;stream.url=path;stream.headers=headers;
  return stream;
}
function response(){
  return {statusCode:0,headers:{},body:'',writeHead(code,headers){this.statusCode=code;this.headers=headers;},
    end(body=''){this.body=String(body??'');}};
}
function body(value){return JSON.stringify(value);}
function handler(overrides={}){
  const calls={review:[],write:[]};
  const serviceAdapter={...service};
  const instance=createProductionSharedStatusHttpHandlerV1({
    service:serviceAdapter,allowedOrigins:[origin],
    reviewHandler:async(...args)=>{calls.review.push(args);return overrides.review??reviewResult;},
    writeHandler:async(...args)=>{calls.write.push(args);return overrides.write??{status:'applied',requestId:intent.requestId,count:2};}
  });
  return {instance,calls};
}
function post(path,intentValue=intent,extraHeaders={}){
  const serialized=body({roomId:'room-a',intent:intentValue});
  return request('POST',path,{
    origin,authorization:'Bearer '+token,'content-type':'application/json',
    'content-length':String(Buffer.byteLength(serialized)),...extraHeaders
  },serialized);
}

test('review route returns only aggregate confirmation and applies strict no-store CORS headers',async()=>{
  const f=handler(),res=response();
  await f.instance(post(productionSharedStatusRoutesV1.review),res);
  assert.equal(res.statusCode,200);
  assert.deepEqual(JSON.parse(res.body),{status:'ready',count:2,targetStatus:'Review',confirmation:'a'.repeat(64)});
  assert.doesNotMatch(res.body,/private-task-a|private-task-b|expectedRevision|roomsV2/);
  assert.equal(res.headers['cache-control'],'no-store');
  assert.equal(res.headers['x-content-type-options'],'nosniff');
  assert.equal(res.headers['access-control-allow-origin'],origin);
  assert.equal(res.headers['access-control-allow-credentials'],undefined);
  assert.equal(f.calls.review.length,1);
  assert.deepEqual(f.calls.review[0][0],{authorizationHeader:'Bearer '+token,roomId:'room-a',intent});
});

test('retirement route accepts only exact historical ACK shape',async()=>{
  const f=handler(),res=response();
  await f.instance(post(productionSharedStatusRoutesV1.retire),res);
  assert.equal(res.statusCode,200);
  assert.deepEqual(JSON.parse(res.body),{status:'applied',requestId:intent.requestId,count:2});
  assert.equal(f.calls.write.length,1);
});

test('lost or malformed write acknowledgement is indeterminate and keeps same request ID retryable',async()=>{
  const f=handler({write:{status:'indeterminate',retrySameRequestId:true}}),res=response();
  await f.instance(post(productionSharedStatusRoutesV1.retire),res);
  assert.equal(res.statusCode,503);
  assert.deepEqual(JSON.parse(res.body),{status:'indeterminate',retrySameRequestId:true});
  const wrong=handler({write:{status:'applied',requestId:'different-id',count:2}}),wrongRes=response();
  await wrong.instance(post(productionSharedStatusRoutesV1.retire),wrongRes);
  assert.equal(wrongRes.statusCode,503);
  assert.deepEqual(JSON.parse(wrongRes.body),{status:'unavailable'});
});

test('review failure is mapped without exposing internal details',async()=>{
  const f=handler({review:{status:'unreviewed'}}),res=response();
  await f.instance(post(productionSharedStatusRoutesV1.review),res);
  assert.equal(res.statusCode,409);
  assert.deepEqual(JSON.parse(res.body),{status:'unreviewed'});
});

test('CORS preflight allows only exact origin, POST and the two required headers',async()=>{
  const f=handler(),res=response();
  await f.instance(request('OPTIONS',productionSharedStatusRoutesV1.review,{
    origin, 'access-control-request-method':'POST',
    'access-control-request-headers':'authorization, content-type'
  }),res);
  assert.equal(res.statusCode,204);
  assert.equal(res.body,'');
  assert.equal(res.headers['access-control-allow-origin'],origin);
  assert.equal(res.headers['access-control-allow-methods'],'POST, OPTIONS');
  assert.equal(res.headers['access-control-allow-headers'],'Authorization, Content-Type');
  const denied=response();
  await f.instance(request('OPTIONS',productionSharedStatusRoutesV1.review,{
    origin,'access-control-request-method':'DELETE','access-control-request-headers':'authorization'
  }),denied);
  assert.equal(denied.statusCode,403);
});

test('untrusted origin, missing origin and non-POST method fail closed',async()=>{
  const f=handler();
  const denied=response();
  await f.instance(request('POST',productionSharedStatusRoutesV1.review,{
    origin:'https://attacker.example',authorization:'Bearer '+token,'content-type':'application/json'
  },body({roomId:'room-a',intent})),denied);
  assert.equal(denied.statusCode,403);
  const missing=response();
  await f.instance(request('POST',productionSharedStatusRoutesV1.review,{
    authorization:'Bearer '+token,'content-type':'application/json'
  },body({roomId:'room-a',intent})),missing);
  assert.equal(missing.statusCode,403);
  const method=response();
  await f.instance(request('GET',productionSharedStatusRoutesV1.review,{origin}),method);
  assert.equal(method.statusCode,405);
  assert.equal(method.headers.allow,'POST, OPTIONS');
});

test('body content type, exact envelope and JSON parsing are enforced',async()=>{
  const f=handler();
  const badType=response();
  await f.instance(request('POST',productionSharedStatusRoutesV1.review,{
    origin,authorization:'Bearer '+token,'content-type':'text/plain'
  },body({roomId:'room-a',intent})),badType);
  assert.equal(badType.statusCode,415);
  const extra=response();
  await f.instance(request('POST',productionSharedStatusRoutesV1.review,{
    origin,authorization:'Bearer '+token,'content-type':'application/json'
  },body({roomId:'room-a',intent,uid:'alice'})),extra);
  assert.equal(extra.statusCode,400);
  const malformed=response();
  await f.instance(request('POST',productionSharedStatusRoutesV1.review,{
    origin,authorization:'Bearer '+token,'content-type':'application/json'
  },'{bad json'),malformed);
  assert.equal(malformed.statusCode,400);
  const missingBearer=response();
  await f.instance(request('POST',productionSharedStatusRoutesV1.review,{
    origin,'content-type':'application/json'
  },body({roomId:'room-a',intent})),missingBearer);
  assert.equal(missingBearer.statusCode,401);
});

test('oversized content length and streamed body are rejected before service invocation',async()=>{
  const f=handler();
  const headerTooLarge=response();
  await f.instance(request('POST',productionSharedStatusRoutesV1.review,{
    origin,authorization:'Bearer '+token,'content-type':'application/json','content-length':'131073'
  }),headerTooLarge);
  assert.equal(headerTooLarge.statusCode,413);
  const streamTooLarge=response();
  await f.instance(request('POST',productionSharedStatusRoutesV1.review,{
    origin,authorization:'Bearer '+token,'content-type':'application/json'
  },Buffer.alloc(131073).toString('utf8')),streamTooLarge);
  assert.equal(streamTooLarge.statusCode,413);
  assert.equal(f.calls.review.length,0);
  assert.equal(f.calls.write.length,0);
});

test('factory rejects demo Admin services and non-exact or non-HTTPS Origin allowlists',()=>{
  assert.throws(()=>createProductionSharedStatusHttpHandlerV1({
    service:{...service,expectedProjectId:'demo-task-kanri-v568'},allowedOrigins:[origin]
  }),/Production trusted service required/);
  for(const allowedOrigins of [[],['*'],['http://board.example'],['https://board.example/path'],['https://127.0.0.2'],['https://[::1]'],['https://board.local'],[origin,origin]]){
    assert.throws(()=>createProductionSharedStatusHttpHandlerV1({service,allowedOrigins}),/Origin allowlist required/);
  }
});
