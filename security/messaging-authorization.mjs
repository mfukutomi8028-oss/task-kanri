// A Firebase token and an active binding are required before either store is queried.
import {isMessagingRoomId,isPersonId} from '../workspace-messaging-core.js';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
const validUid=value=>typeof value==='string'&&value.length>0&&value.length<=128&&!/[.#$/\[\]\u0000-\u001f\u007f]/.test(value);
export async function readApprovedMessagingActor({token,roomId,verifyToken,readBinding}){
  let identity;
  try{identity=await verifyToken(token);}catch(_){return null;}
  const uid=identity?.uid;
  if(!validUid(uid))return null;
  const binding=await readBinding({roomId,uid});
  if(!binding||typeof binding!=='object'||Array.isArray(binding)||binding.uid!==uid||binding.roomId!==roomId
    ||binding.approved!==true||binding.active!==true||!isPersonId(binding.personId))return null;
  return {uid,personId:binding.personId};
}

// Formal-login candidate adapter. Only selected by isolated callers until the
// matching Rules, all runtime factories and lifecycle/migration gates are ready.
// Existing anonymous messaging authorization is deliberately unchanged.
const formalRoles=new Set(['viewer','editor','admin']);
const formalScope=({roomId,uid}={})=>safeKey(roomId)&&isMessagingRoomId(roomId)&&safeKey(uid);
const validName=value=>typeof value==='string'&&value.length>=1&&value.length<=64
  &&value.trim()===value&&!/[\u0000-\u001f\u007f]/.test(value);
const activeProfile=value=>record(value)&&value.approved===true&&isPersonId(value.personId)
  &&validName(value.displayName)&&!own(value,'suspendedAt')&&!own(value,'suspendedByUid');

export function createFormalMessagingAccess({auth,database,expectedProjectId}={}){
  if(typeof auth?.verifyIdToken!=='function'||typeof database?.ref!=='function'
    ||typeof expectedProjectId!=='string'||!/^[a-z0-9][a-z0-9-]{3,99}$/.test(expectedProjectId))
    throw new TypeError('Trusted formal messaging adapters required');
  const read=async path=>(await database.ref(path).get()).val();
  async function verifyToken(token){
    if(typeof token!=='string'||!token||token.length>16384)throw new Error('Formal token required');
    const decoded=await auth.verifyIdToken(token,true);
    if(!record(decoded)||!safeKey(decoded.uid)||decoded.aud!==expectedProjectId
      ||decoded.iss!=='https://securetoken.google.com/'+expectedProjectId
      ||decoded.email_verified!==true||!record(decoded.firebase)||decoded.firebase.sign_in_provider!=='password'
      ||['workboardFormalAccountV1','workboardConversationMutationV1','workboardMessageMutationV1'].some(key=>decoded[key]===true))
      throw new Error('Formal token required');
    return {uid:decoded.uid};
  }
  async function readApprovedAccount(scope){
    if(!formalScope(scope))return null;
    const {roomId,uid}=scope,base='roomsV2/'+roomId;
    const profilePath=base+'/internal/identities/'+uid;
    const first=await read(profilePath);
    if(!activeProfile(first))return null;
    // The reverse index is server-owned and must be immutable outside a
    // separately verified provisioning/migration transaction. No name matching.
    const [mappedUid,role]=await Promise.all([
      read(base+'/internal/messagingAccountUids/'+first.personId),
      read(base+'/access/members/'+uid)
    ]);
    if(mappedUid!==uid||!formalRoles.has(role))return null;
    // This catches a suspension during lookup, but is not a lock on future
    // changes. Rules and final API rechecks are still required at use time.
    const latest=await read(profilePath);
    if(!activeProfile(latest)||latest.personId!==first.personId||latest.displayName!==first.displayName)return null;
    return {uid,roomId,personId:latest.personId,displayName:latest.displayName,role,approved:true};
  }
  async function readBinding(scope){
    if(!formalScope(scope))return null;
    const {roomId,uid}=scope;
    const binding=await read('messagingAccessV1/'+roomId+'/'+uid);
    if(!record(binding)||binding.uid!==uid||binding.roomId!==roomId||binding.approved!==true
      ||binding.active!==true||!isPersonId(binding.personId))return null;
    const account=await readApprovedAccount(scope);
    if(!account||account.personId!==binding.personId||account.displayName!==binding.displayName)return null;
    return binding;
  }
  return Object.freeze({verifyToken,readBinding,readApprovedAccount});
}

// Trusted service factory selection. An explicitly supplied incomplete adapter
// fails closed; only an omitted adapter selects the existing legacy behavior.
export function resolveFirebaseMessagingAccess({auth,database,messagingAccess}={}){
  if(messagingAccess!==undefined){
    if(typeof messagingAccess?.verifyToken!=='function'||typeof messagingAccess?.readBinding!=='function')throw new TypeError('Trusted messaging access adapter required');
    return Object.freeze({verifyToken:messagingAccess.verifyToken,readBinding:messagingAccess.readBinding});
  }
  return Object.freeze({verifyToken:token=>auth.verifyIdToken(token,true),
    readBinding:async ({roomId,uid})=>(await database.ref('messagingAccessV1/'+roomId+'/'+uid).get()).val()});
}
