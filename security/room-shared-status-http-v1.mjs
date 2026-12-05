// Runtime-neutral HTTPS boundary for production shared-status and opt-in board reads/writes.
// The hosting runtime supplies a Node IncomingMessage/ServerResponse pair.
// No Functions import, credential initialization, deployment or live access.
import {
  handleProductionRoomSharedStatusReviewV1,
  handleProductionRoomSharedStatusRetirementV1,
  handleRoomTaskEditV578,handleRoomTaskLifecycle,handleRoomScheduleWrite,
  handlePersonalTodoWrite,handlePersonalStickyWrite,handlePersonalStatusSettingsWrite
} from './room-promotion-request-v572.mjs';

import {handleProductionBoardReadV1,supportsProductionBoardReadsV1} from './production-board-read-v1.mjs';
import {createProductionBoardWriteGatewayV1} from './production-board-write-gateway-v1.mjs';
import {inspectApprovedAccount} from './staged-identity-session-v579.mjs';
import {validTaskEditCommandV578} from './staged-task-edit-contract-v577.mjs';
import {validStagedTaskLifecycleIntent} from './staged-task-lifecycle.mjs';
import {validStagedScheduleIntent} from './staged-schedule-write.mjs';
import {validPersonalTodoIntent} from './staged-personal-todo-write.mjs';
import {validPersonalStickyIntent} from './staged-personal-sticky-write.mjs';
import {validPersonalStatusSettingsIntent} from './staged-status-settings-contract.mjs';

const boardWritePaths=new Map([
  ['/api/v1/board/task-edit','task-edit'],
  ['/api/v1/board/task-lifecycle','task-lifecycle'],
  ['/api/v1/board/schedule-write','schedule-write'],
  ['/api/v1/board/todo-write','todo-write'],
  ['/api/v1/board/sticky-write','sticky-write'],
  ['/api/v1/board/status-settings-write','status-settings-write']
]);
// Bind the already reviewed validators and transaction handlers at the trusted
// host boundary. No generic planner, UID, role or database path is selectable
// from a browser request.
function createBoardWriter(service){
  const bind=(validate,writer)=>({validate,write:request=>writer(request,service)});
  return createProductionBoardWriteGatewayV1({
    inspect:request=>inspectApprovedAccount(request,service),
    contracts:{
      'task-edit':bind(validTaskEditCommandV578,handleRoomTaskEditV578),
      'task-lifecycle':bind(validStagedTaskLifecycleIntent,handleRoomTaskLifecycle),
      'schedule-write':bind(validStagedScheduleIntent,handleRoomScheduleWrite),
      'todo-write':bind(validPersonalTodoIntent,handlePersonalTodoWrite),
      'sticky-write':bind(validPersonalStickyIntent,handlePersonalStickyWrite),
      'status-settings-write':bind(validPersonalStatusSettingsIntent,handlePersonalStatusSettingsWrite)
    }
  });
}

const boardReadPaths=new Map([
  ['/api/v1/board/access','access'],
  ['/api/v1/board/read','board'],
  ['/api/v1/board/status-settings','status-settings']
]);
const reviewPath='/api/v1/shared-status/review';
const writePath='/api/v1/shared-status/retire';
const bodyLimit=131072;
const roomKey=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&
  !['constructor','prototype','__proto__'].includes(value);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const jsonContentType=value=>typeof value==='string'&&/^application\/json(?:;\s*charset=utf-8)?$/i.test(value);
const bearer=value=>typeof value==='string'&&/^Bearer [A-Za-z0-9._~-]{16,8192}$/.test(value);
const writeCodes={ 'invalid-request':400, unauthenticated:401, forbidden:403, conflict:409, unavailable:503, indeterminate:503 };
const reviewCodes={ 'invalid-request':400, unauthenticated:401, forbidden:403, conflict:409, unreviewed:409, 'over-limit':409, unavailable:503 };
const noStore={'cache-control':'no-store','content-type':'application/json; charset=utf-8','x-content-type-options':'nosniff','vary':'Origin'};
const isAllowedOrigin=value=>{
  if(typeof value!=='string')return false;
  try{
    const url=new URL(value),hostname=url.hostname.toLowerCase().replace(/^\[|\]$/g,'');
    const ipAddress=/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(hostname)||hostname.includes(':');
    const localHost=hostname==='localhost'||hostname.endsWith('.localhost')||hostname.endsWith('.local')||
      hostname.startsWith('127.')||hostname==='0.0.0.0';
    return url.protocol==='https:'&&url.origin===value&&hostname.includes('.')&&!ipAddress&&!localHost&&
      !url.username&&!url.password&&url.pathname==='/';
  }catch{return false;}
};
class BodyTooLarge extends Error{}
class InvalidBody extends Error{}
function readBoundedBody(request){
  return new Promise((resolve,reject)=>{
    let size=0,settled=false;
    const chunks=[];
    request.on('data',chunk=>{
      if(settled)return;
      const buffer=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
      size+=buffer.length;
      if(size>bodyLimit){
        settled=true;chunks.length=0;request.pause();reject(new BodyTooLarge());
        // Drain the remainder without buffering so a rejected request does
        // not leave an unread body on a keep-alive connection.
        request.resume();return;
      }
      chunks.push(buffer);
    });
    request.once('end',()=>{
      if(settled)return;
      settled=true;resolve(Buffer.concat(chunks));
    });
    request.once('error',error=>{if(!settled){settled=true;reject(error);}});
  });
}
function send(response,status,payload,origin,extra={}){
  const headers={...noStore,...extra};
  if(origin)headers['access-control-allow-origin']=origin;
  response.writeHead(status,headers);
  response.end(payload===null?'':JSON.stringify(payload));
}
function statusResponse(result,codes){
  if(!record(result)||typeof result.status!=='string')return {code:503,body:{status:'unavailable'}};
  if(Object.hasOwn(codes,result.status)&&exact(result,['status']))return {code:codes[result.status],body:{status:result.status}};
  if(result.status==='indeterminate'&&exact(result,['status','retrySameRequestId'])&&result.retrySameRequestId===true)
    return {code:503,body:{status:'indeterminate',retrySameRequestId:true}};
  return {code:503,body:{status:'unavailable'}};
}
function projectReview(result){
  if(exact(result,['status'])&&result.status==='not-in-use')return {code:200,body:{status:'not-in-use'}};
  if(exact(result,['status','count','targetStatus','affected','confirmation'])&&
    result.status==='ready'&&Number.isSafeInteger(result.count)&&result.count>=1&&result.count<=50&&
    typeof result.targetStatus==='string'&&result.targetStatus.length>0&&result.targetStatus.length<=20&&
    typeof result.confirmation==='string'&&/^[0-9a-f]{64}$/.test(result.confirmation)&&
    Array.isArray(result.affected)&&Reflect.ownKeys(result.affected).length===result.affected.length+1&&
    result.affected.length===result.count&&result.affected.every(row=>exact(row,['taskKey','expectedRevision'])&&
      roomKey(row.taskKey)&&Number.isSafeInteger(row.expectedRevision)&&row.expectedRevision>=0)){
    // Deliberately omit task IDs and revisions from the browser projection.
    return {code:200,body:{status:'ready',count:result.count,targetStatus:result.targetStatus,confirmation:result.confirmation}};
  }
  return statusResponse(result,reviewCodes);
}
function projectWrite(result,requestId){
  if(exact(result,['status','requestId','count'])&&
    ['applied','already-applied'].includes(result.status)&&result.requestId===requestId&&
    Number.isSafeInteger(result.count)&&result.count>=1&&result.count<=50)
    return {code:200,body:{status:result.status,requestId:result.requestId,count:result.count}};
  return statusResponse(result,writeCodes);
}
function parseRequestUrl(value){
  if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//'))return null;
  try{return new URL(value,'https://request.invalid');}catch{return null;}
}
function validPreflightHeaders(value){
  if(value===undefined||value==='')return true;
  if(typeof value!=='string')return false;
  const headers=value.toLowerCase().split(',').map(item=>item.trim()).filter(Boolean);
  return headers.length>0&&headers.every(item=>item==='authorization'||item==='content-type');
}
function validProductionService(service){
  return record(service)&&typeof service.expectedProjectId==='string'&&
    /^[a-z0-9][a-z0-9-]{3,99}$/.test(service.expectedProjectId)&&
    !service.expectedProjectId.startsWith('demo-')&&typeof service.verifyIdToken==='function'&&
    typeof service.readRoom==='function'&&typeof service.transactRoom==='function'&&typeof service.now==='function';
}

/**
 * Create a Node-compatible handler for shared-status routes and opt-in board reads/writes.
 * allowedOrigins must be an explicit HTTPS origin allowlist (no wildcards).
 */
export function createProductionSharedStatusHttpHandlerV1({service,allowedOrigins,enableBoardReads=false,enableBoardWrites=false,
  reviewHandler=handleProductionRoomSharedStatusReviewV1,
  writeHandler=handleProductionRoomSharedStatusRetirementV1}={}){
  if(!validProductionService(service))throw new TypeError('Production trusted service required');
  if(typeof enableBoardReads!=='boolean'||(enableBoardReads&&!supportsProductionBoardReadsV1(service)))
    throw new TypeError('Explicit trusted board-read configuration required');
  if(typeof enableBoardWrites!=='boolean'||(enableBoardWrites&&!enableBoardReads))
    throw new TypeError('Board writes require explicitly enabled board reads');
  const boardWriter=enableBoardWrites?createBoardWriter(service):null;
  if(typeof reviewHandler!=='function'||typeof writeHandler!=='function')throw new TypeError('Trusted status handlers required');
  if(!Array.isArray(allowedOrigins)||allowedOrigins.length<1||allowedOrigins.length>20||
    !allowedOrigins.every(isAllowedOrigin)||new Set(allowedOrigins).size!==allowedOrigins.length)
    throw new TypeError('Exact HTTPS Origin allowlist required');
  const origins=new Set(allowedOrigins);

  return async function handleSharedStatusHttp(request,response){
    const url=parseRequestUrl(request?.url);
    if(!url||url.search||url.hash){send(response,400,{status:'invalid-request'});return true;}
    const path=url.pathname;
    const boardOperation=enableBoardReads?boardReadPaths.get(path):undefined;
    const mutationOperation=boardWriter?boardWritePaths.get(path):undefined;
    if(request.url!==path){send(response,400,{status:'invalid-request'});return true;}
    if(path!==reviewPath&&path!==writePath&&!boardOperation&&!mutationOperation){send(response,404,{status:'not-found'});return true;}
    const origin=request.headers?.origin;
    if(typeof origin!=='string'||!origins.has(origin)){send(response,403,{status:'forbidden'});return true;}

    if(request.method==='OPTIONS'){
      const requestedMethod=request.headers?.['access-control-request-method'];
      const requestedHeaders=request.headers?.['access-control-request-headers'];
      if(requestedMethod!=='POST'||!validPreflightHeaders(requestedHeaders)){
        send(response,403,{status:'forbidden'});return true;
      }
      send(response,204,null,origin,{
        'access-control-allow-methods':'POST, OPTIONS',
        'access-control-allow-headers':'Authorization, Content-Type',
        'access-control-max-age':'600'
      });
      return true;
    }
    if(request.method!=='POST'){
      send(response,405,{status:'method-not-allowed'},origin,{allow:'POST, OPTIONS'});return true;
    }
    if(!jsonContentType(request.headers?.['content-type'])){
      send(response,415,{status:'invalid-content-type'},origin);return true;
    }
    const authorizationHeader=request.headers?.authorization;
    if(!bearer(authorizationHeader)){
      send(response,401,{status:'unauthenticated'},origin);return true;
    }
    const length=request.headers?.['content-length'];
    if(length!==undefined&&(!/^[0-9]+$/.test(String(length))||Number(length)>bodyLimit)){
      request.resume?.();send(response,413,{status:'request-too-large'},origin);return true;
    }

    let body;
    try{
      const bytes=await readBoundedBody(request);
      if(!bytes.length)throw new InvalidBody();
      const text=bytes.toString('utf8');
      if(!Buffer.from(text,'utf8').equals(bytes))throw new InvalidBody();
      body=JSON.parse(text);
      if(!exact(body,boardOperation?['roomId']:['roomId','intent'])||!roomKey(body.roomId)||
        (!boardOperation&&!record(body.intent)))throw new InvalidBody();
    }catch(error){
      send(response,error instanceof BodyTooLarge?413:400,
        {status:error instanceof BodyTooLarge?'request-too-large':'invalid-request'},origin);
      return true;
    }

    if(boardOperation){
      const result=await handleProductionBoardReadV1(boardOperation,{authorizationHeader,roomId:body.roomId},service);
      send(response,result.code,result.body,origin);
      return true;
    }
    if(mutationOperation){
      const result=await boardWriter(mutationOperation,{authorizationHeader,roomId:body.roomId,intent:body.intent});
      send(response,result.code,result.body,origin);
      return true;
    }
    if(path===reviewPath){
      try{
        const result=await reviewHandler({authorizationHeader,roomId:body.roomId,intent:body.intent},service);
        const projected=projectReview(result);
        send(response,projected.code,projected.body,origin);
      }catch{
        send(response,503,{status:'unavailable'},origin);
      }
      return true;
    }

    let result;
    try{
      result=await writeHandler({authorizationHeader,roomId:body.roomId,intent:body.intent},service);
    }catch{
      // A write-side exception can happen after a durable commit. Never tell
      // the browser it failed definitively; it must retry the same request ID.
      result={status:'indeterminate',retrySameRequestId:true};
    }
    const projected=projectWrite(result,body.intent.requestId);
    send(response,projected.code,projected.body,origin);
    return true;
  };
}

export const productionSharedStatusRoutesV1=Object.freeze({review:reviewPath,retire:writePath});
