// Trusted, read-only gateway. Contracts are fixed by the host, never clients.
import {boardReviewOperations,boardReviewScopeKeys,validBoardReviewProjection} from './board-review-contract-v1.mjs';
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const key=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const reply=(code,status)=>({code,body:{status}});
function scopeFrom(result,roomId){
  const s=result?.session;
  if(result?.status!=='bound'||!record(s)||!key(s.uid)||s.roomId!==roomId||typeof s.displayName!=='string'||!s.displayName||s.displayName.length>64||s.displayName!==s.displayName.trim()||/[\u0000-\u001f\u007f]/.test(s.displayName)||!['viewer','editor','admin'].includes(s.role)||s.canWriteShared!==(s.role!=='viewer'))return null;
  return Object.freeze(Object.fromEntries(boardReviewScopeKeys.map(k=>[k,s[k]])));
}
function denial(result){return result?.status==='unauthenticated'?reply(401,'unauthenticated'):result?.status==='unavailable'?reply(503,'unavailable'):reply(403,'forbidden');}
export function createProductionBoardReviewGatewayV1({inspect,contracts}={}){
  if(typeof inspect!=='function'||!record(contracts))throw new TypeError('Trusted board review dependencies required');
  const enabled=new Map();
  for(const [operation,contract] of Object.entries(contracts)){
    if(!boardReviewOperations.includes(operation)||typeof contract?.validate!=='function'||typeof contract?.review!=='function')throw new TypeError('Unknown board review contract');
    enabled.set(operation,Object.freeze({validate:contract.validate,review:contract.review}));
  }
  return async function reviewBoard(operation,request){
    const contract=enabled.get(operation);if(!contract)return reply(404,'not-found');
    const options=operation==='schedule-options';
    if(!exact(request,options?['authorizationHeader','roomId']:['authorizationHeader','roomId','intent'])||!key(request.roomId))return reply(400,'invalid-request');
    const {roomId,authorizationHeader}=request;
    if(typeof authorizationHeader!=='string'||!/^Bearer [A-Za-z0-9._~-]{16,8192}$/.test(authorizationHeader))return reply(401,'unauthenticated');
    let intent;
    try{
      if(!options){if(!record(request.intent))return reply(400,'invalid-request');const encoded=JSON.stringify(request.intent);if(Buffer.byteLength(encoded,'utf8')>16384)return reply(400,'invalid-request');intent=JSON.parse(encoded);}
      if(!contract.validate(intent))return reply(400,'invalid-request');
    }catch{return reply(400,'invalid-request');}
    try{
      const first=await inspect({authorizationHeader,roomId}),scope=scopeFrom(first,roomId);
      if(!scope)return denial(first);
      // The thread route is read-only shared content. All other review
      // operations keep the existing editor/admin prerequisite.
      if(!scope.canWriteShared&&operation!=='task-comment-thread')return reply(403,'forbidden');
      const result=await contract.review(intent,scope);
      const last=await inspect({authorizationHeader,roomId}),current=scopeFrom(last,roomId);
      if(!current)return denial(last);
      if(boardReviewScopeKeys.some(k=>scope[k]!==current[k]))return reply(403,'forbidden');
      if(exact(result,['status'])){
        if(result.status==='forbidden')return reply(403,'forbidden');
        if(['conflict','unreviewed'].includes(result.status))return reply(409,result.status);
      }
      if(!validBoardReviewProjection(operation,result,intent,scope))return reply(503,'unavailable');
      return {code:200,body:{status:'ok',scope,[options?'options':(operation==='knowledge-detail'||operation==='task-comment-thread')?'detail':'review']:result}};
    }catch{return reply(503,'unavailable');}
  };
}
