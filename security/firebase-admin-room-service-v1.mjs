// Production-capable Firebase Admin room adapter.
// Runtime-agnostic: no Functions/Hosting dependency, deployment or credentials.
// The caller must initialize Admin SDK with Application Default Credentials and
// pass the exact production project/database URL. Emulator targets are rejected.
import {randomUUID} from 'node:crypto';
import {validProductionBoardReadPath} from './production-board-read-path-v1.mjs';
import {projectBoardConfigV1} from './board-config-wire-v1.mjs';
import {projectTaskTemplatesV1} from './task-template-wire-v1.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';

const projectPattern=/^[a-z0-9][a-z0-9-]{3,99}$/;
const keyPattern=/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const reserved=new Set(['constructor','prototype','__proto__']);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const validKey=value=>typeof value==='string'&&keyPattern.test(value)&&!reserved.has(value);

function validDatabaseUrl(value){
  if(typeof value!=='string')return false;
  try{
    const url=new URL(value);
    const hostname=url.hostname.toLowerCase().replace(/^\[|\]$/g,'');
    const ipAddress=/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(hostname)||hostname.includes(':');
    const localHost=hostname==='localhost'||hostname.endsWith('.localhost')||hostname.endsWith('.local')||
      hostname.startsWith('127.')||hostname==='0.0.0.0';
    return url.protocol==='https:'&&hostname.includes('.')&&!ipAddress&&!localHost&&
      !url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash;
  }catch{return false;}
}
function configuredEmulator(environment){
  return ['FIREBASE_AUTH_EMULATOR_HOST','FIREBASE_DATABASE_EMULATOR_HOST']
    .some(key=>typeof environment?.[key]==='string'&&environment[key].length>0);
}
function roomReference(database,roomId){
  if(!validKey(roomId))throw new TypeError('Invalid room ID');
  return database.ref('roomsV2/'+roomId);
}

/**
 * Build the trusted Admin SDK service consumed by the existing Auth/session
 * and room-transaction handlers. No client-controlled project, UID, role or
 * database path is accepted. This factory does not initialize Admin SDK.
 */
export function createFirebaseAdminRoomServiceV1({
  app,auth,database,expectedProjectId,databaseURL,
  environment=process.env,now=Date.now,makeId=()=>randomUUID()
}={}){
  if(typeof expectedProjectId!=='string'||!projectPattern.test(expectedProjectId)||expectedProjectId.startsWith('demo-')||
    !validDatabaseUrl(databaseURL)||app?.options?.projectId!==expectedProjectId||
    app?.options?.databaseURL!==databaseURL||auth?.app!==app||database?.app!==app||
    typeof auth?.verifyIdToken!=='function'||typeof database?.ref!=='function'||
    typeof now!=='function'||typeof makeId!=='function'||configuredEmulator(environment)){
    throw new TypeError('Production Firebase Admin configuration rejected');
  }

  return Object.freeze({
    expectedProjectId,
    verifyIdToken:(token,checkRevoked)=>auth.verifyIdToken(token,checkRevoked),
    makeTaskId:()=> 'task_'+String(makeId()).replaceAll('-',''),
    now,
    // Identity is server-owned. Duplicate legacy display names, suspended
    // profiles and unapproved users require explicit reconciliation.
    async readIdentityBinding(roomId,uid){
      if(!validKey(roomId)||!validKey(uid))return null;
      const root='roomsV2/'+roomId+'/';
      const [roleSnapshot,identitySnapshot]=await Promise.all([
        database.ref(root+'access/members/'+uid).get(),
        database.ref(root+'internal/identities').get()
      ]);
      const role=roleSnapshot?.val?.();
      const identities=identitySnapshot?.val?.();
      const profile=record(identities)&&Object.hasOwn(identities,uid)?identities[uid]:null;
      if(!record(profile)||profile.approved!==true||
        Object.hasOwn(profile,'suspendedAt')||Object.hasOwn(profile,'suspendedByUid')||
        typeof profile.displayName!=='string'||!profile.displayName.trim())return null;
      if(Object.entries(identities).some(([other,value])=>
        other!==uid&&record(value)&&value.displayName===profile.displayName))return null;
      return {role,displayName:profile.displayName,approved:true};
    },
    // Browser-facing board reads are limited to reviewed leaves of the
    // authenticated session. Room-root reads are reserved for trusted reviews.
    // One private-person snapshot makes an archive transfer visible atomically.
    // The dedicated method never accepts a database path from its caller and
    // only returns the two inbox leaves, not the rest of the private record.
    async readOwnInboxSnapshot(scope){
      if(!validKey(scope?.roomId)||!validKey(scope?.uid)||!['viewer','editor','admin'].includes(scope.role)||scope.canWriteShared!==(scope.role!=='viewer'))
        throw new TypeError('Inbox read outside verified scope');
      const person=(await database.ref('roomsV2/'+scope.roomId+'/personal/'+scope.uid).get()).val();
      if(person===null)return null;
      if(!record(person))throw new TypeError('Invalid personal snapshot');
      return Object.fromEntries(['inbox','inboxArchive'].filter(key=>Object.hasOwn(person,key)).map(key=>[key,person[key]]));
    },
    async readBoardCollection(path,scope){
      if(!validProductionBoardReadPath(path,scope))throw new TypeError('Board read path outside verified scope');
      return (await database.ref(path).get()).val();
    },
    // Schedule choices are read from fixed metadata leaves only. Never return
    // internal/meta, the identity map, or a browser-specified path.
    async readScheduleSettings(scope){
      if(!validKey(scope?.roomId)||!validKey(scope?.uid)||scope.canWriteShared!==true||!['editor','admin'].includes(scope.role))
        throw new TypeError('Schedule review outside verified editor scope');
      const base='roomsV2/'+scope.roomId+'/internal/meta/';
      const [users,categories,roomName]=await Promise.all([
        database.ref(base+'users').orderByKey().limitToFirst(501).get(),
        database.ref(base+'categories').orderByKey().limitToFirst(501).get(),
        database.ref(base+'roomName').get()
      ]);
      const name=roomName.val();
      return {users:users.val(),categories:categories.val(),...(name===null?{}:{roomName:name})};
    },
    // Read one metadata snapshot to keep revision and choices consistent.
    // Return only the reviewed projection, never the internal metadata object.
    async readBoardConfig(scope){
      if(!validKey(scope?.roomId)||!validKey(scope?.uid)||scope.role!=='admin'||scope.canWriteShared!==true)
        throw new TypeError('Configuration read outside verified admin scope');
      const meta=(await database.ref('roomsV2/'+scope.roomId+'/internal/meta').get()).val();
      return scanStagedRoom(meta).status==='ok'?projectBoardConfigV1(meta):null;
    },
    // A scoped metadata projection, not a raw metadata or identity read.
    async readTaskTemplates(scope){
      if(!validKey(scope?.roomId)||!validKey(scope?.uid)||!['admin','editor'].includes(scope.role)||scope.canWriteShared!==true)
        throw new TypeError('Template read outside verified editor scope');
      const meta=(await database.ref('roomsV2/'+scope.roomId+'/internal/meta').get()).val();
      return scanStagedRoom(meta).status==='ok'?projectTaskTemplatesV1(meta):null;
    },
    async readRoom(roomId){
      return (await roomReference(database,roomId).get()).val();
    },
    async transactRoom(roomId,updateRoom){
      if(typeof updateRoom!=='function')throw new TypeError('Room transaction callback required');
      const reference=roomReference(database,roomId);
      let observer;
      try{
        // Keep a warm server read until the Admin SDK transaction completes.
        await new Promise((resolve,reject)=>{
          observer=()=>resolve();
          reference.on('value',observer,reject);
        });
        return await reference.transaction(updateRoom,undefined,false);
      }finally{
        if(observer)reference.off('value',observer);
      }
    }
  });
}
