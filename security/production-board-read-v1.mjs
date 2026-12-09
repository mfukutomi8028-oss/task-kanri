// Runtime-neutral authenticated read gateway. Trusted service injection only.
import {inspectApprovedAccount} from './staged-identity-session-v579.mjs';
import {boardScope,deniedAuthority,plain,scopeKey,readFormalBoard,readFormalStatusSettings,readFormalInboxFeed} from './formal-board-read-v1.mjs';
import {validProductionBoardReadPath} from './production-board-read-path-v1.mjs';

const reply=(code,status)=>({code,body:{status}});
export function supportsProductionBoardReadsV1(service){
  return typeof service?.expectedProjectId==='string'&&/^[a-z0-9][a-z0-9-]{3,99}$/.test(service.expectedProjectId)&&
    !service.expectedProjectId.startsWith('demo-')&&
    ['verifyIdToken','readIdentityBinding','readBoardCollection','now'].every(name=>typeof service[name]==='function');
}
export async function handleProductionBoardReadV1(operation,request,service,{knowledgeAvailable=false,taskDetailsAvailable=false,recurrenceAvailable=false,archiveAvailable=false,reminderAvailable=false,taskLinksAvailable=false,taskSortAvailable=false}={}){
  if(!['access','board','status-settings','inbox-feed'].includes(operation)||
    !plain(request)||Reflect.ownKeys(request).length!==2||!Object.hasOwn(request,'authorizationHeader')||
    !Object.hasOwn(request,'roomId')||!scopeKey(request.roomId))return reply(400,'invalid-request');
  if(operation==='inbox-feed'&&taskDetailsAvailable!==true)return reply(404,'not-found');
  if(!supportsProductionBoardReadsV1(service))return reply(503,'unavailable');
  const {roomId,authorizationHeader}=request;
  const inspect=header=>inspectApprovedAccount({authorizationHeader:header,roomId},service);
  const readCollection=(path,scope)=>{
    if(scope?.roomId!==roomId||!validProductionBoardReadPath(path,scope))throw new TypeError('Board read path outside verified scope');
    return service.readBoardCollection(path,scope);
  };
  const readOwnInboxSnapshot=typeof service.readOwnInboxSnapshot==='function'?scope=>service.readOwnInboxSnapshot(scope):undefined;
  const readBoardConfig=taskDetailsAvailable===true&&typeof service.readBoardConfig==='function'?scope=>service.readBoardConfig(scope):undefined;
  const readTaskTemplates=taskDetailsAvailable===true&&typeof service.readTaskTemplates==='function'?scope=>service.readTaskTemplates(scope):undefined;
  const readRecurrenceSnapshot=recurrenceAvailable===true&&taskDetailsAvailable===true&&typeof service.readRoom==='function'?scope=>service.readRoom(scope.roomId):undefined;
  const readArchiveSnapshot=archiveAvailable===true&&taskDetailsAvailable===true&&typeof service.readRoom==='function'?scope=>service.readRoom(scope.roomId):undefined;
  const readTaskLinkSnapshot=taskLinksAvailable===true&&taskDetailsAvailable===true?scope=>typeof service.readRoom==='function'?service.readRoom(scope.roomId):null:undefined;
  try{
    if(archiveAvailable===true&&operation==='board'&&!readArchiveSnapshot)return reply(503,'unavailable');
    if(operation==='inbox-feed')return await readFormalInboxFeed(authorizationHeader,inspect,readOwnInboxSnapshot);
    if(operation==='access'){
      const result=await inspect(authorizationHeader),scope=boardScope(result);
      return scope?{code:200,body:{status:'bound',session:{...scope,approved:true}}}:deniedAuthority(result);
    }
    return operation==='board'
      ?await readFormalBoard(authorizationHeader,inspect,readCollection,()=>service.now(),knowledgeAvailable===true,taskDetailsAvailable===true,readOwnInboxSnapshot,readBoardConfig,readTaskTemplates,readRecurrenceSnapshot,readArchiveSnapshot,reminderAvailable===true,readTaskLinkSnapshot,taskSortAvailable===true)
      :await readFormalStatusSettings(authorizationHeader,inspect,readCollection);
  }catch{return reply(503,'unavailable');}
}
