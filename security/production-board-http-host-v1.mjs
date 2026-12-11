// Trusted Node host composition. Importing this module does not initialize
// Firebase, open a listener, access data, enable billing or deploy anything.
import {createFirebaseAdminRoomServiceV1} from './firebase-admin-room-service-v1.mjs';
import {createProductionSharedStatusHttpHandlerV1} from './room-shared-status-http-v1.mjs';

const required=['app','auth','database','expectedProjectId','databaseURL','allowedOrigins','features'];
const core=['enableBoardReads','enableBoardWrites','enableBoardReviews','enableBoardTaskDetails'];
const flags=new Set([...core,'enableBoardKnowledge','enableBoardRecurrence','enableBoardTaskArchive','enableBoardPersonalReminders','enableBoardTaskLinks','enableBoardTaskMerge','enableBoardTaskSort']);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);

// All input is trusted startup configuration, never a browser request. Require
// the coherent ordinary-board path; advanced capabilities remain default-off.
// The existing adapter and HTTP factory own credentials, path fences, CORS,
// capability dependencies, authorization, request validation and transactions.
export function createProductionBoardHttpHostV1(config){
  if(!record(config)||Reflect.ownKeys(config).length!==required.length||
    !required.every(key=>Object.hasOwn(config,key))||!Array.isArray(config.allowedOrigins)||
    !record(config.features)||Reflect.ownKeys(config.features).some(key=>!flags.has(key)||typeof config.features[key]!=='boolean')||
    !core.every(key=>Object.hasOwn(config.features,key)&&config.features[key]===true)){
    throw new TypeError('Explicit board host configuration required');
  }
  const {app,auth,database,expectedProjectId,databaseURL,allowedOrigins,features}=config;
  const service=createFirebaseAdminRoomServiceV1({app,auth,database,expectedProjectId,databaseURL});
  const enabled=Object.fromEntries([...flags].map(key=>[key,Object.hasOwn(features,key)&&features[key]===true]));
  return createProductionSharedStatusHttpHandlerV1({service,allowedOrigins:[...allowedOrigins],...enabled});
}
