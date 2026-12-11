// Server-side candidate: narrow authoritative reads and a one-use precommit
// recheck. This is NOT a commit-time database authorization grant. Existing
// formal Rules continue to deny server mutations until the boundary is proven.
import {isPersonId,isMessagingRoomId,isConversationId,isMessageId,isMessagingTimestamp} from '../workspace-messaging-core.js';
import {readFormalMessagingActor} from './messaging-authorization.mjs';
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const exact=(v,keys)=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const reserved=new Set(['__proto__','constructor','prototype']);
const roomKey=v=>isMessagingRoomId(v)&&!reserved.has(v);
const uidKey=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!reserved.has(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const projection=(v,fields)=>record(v)&&fields.every(k=>Object.hasOwn(v,k))?Object.fromEntries(fields.map(k=>[k,v[k]])):null;

// Use raw trusted Admin Auth and RTDB adapters, not cached client snapshots.
// Never enumerate the root, other rooms, or the full roster for identity checks.
export function createFirebaseFormalMessagingReadAdapters({auth,database}={}){
 if(typeof auth?.verifyIdToken!=='function'||typeof database?.ref!=='function')throw new TypeError('Trusted Firebase read adapters required');
 const read=async path=>(await database.ref(path).get()).val();
 return Object.freeze({
  verifyToken:token=>auth.verifyIdToken(token,true),
  async readAuthority(scope){
   if(!exact(scope,['roomId','uid'])||!roomKey(scope.roomId)||!uidKey(scope.uid))return null;
   const {roomId,uid}=scope;
   const [m,b]=await Promise.all([read('boardAccessV1/'+roomId+'/'+uid),read('messagingAccessV1/'+roomId+'/'+uid)]);
   const membership=projection(m,['approved','role','displayName']),binding=projection(b,['uid','roomId','personId','displayName','approved','active']);
   if(!membership||membership.approved!==true||!binding||binding.uid!==uid||binding.roomId!==roomId||binding.approved!==true||binding.active!==true||!isPersonId(binding.personId))return null;
   const person=projection(await read('messagingRosterV1/'+roomId+'/people/'+binding.personId),['displayName']);
   return {membership,binding,person:person&&{personId:binding.personId,...person}};
  },
  readEnabled:()=>read('messagingControlV1/enabled'),
  readControl:scope=>exact(scope,['roomId','conversationId'])&&roomKey(scope.roomId)&&isConversationId(scope.conversationId)?read('messagingV1/'+scope.roomId+'/control/'+scope.conversationId):null,
  readRosterRevision:scope=>exact(scope,['roomId'])&&roomKey(scope.roomId)?read('messagingRosterV1/'+scope.roomId+'/revision'):null
 });
}

const common=['token','roomId','expectedPersonId','conversationId','kind'];
function validRequest(r){
 if(!record(r)||!['message','control'].includes(r.kind)||!exact(r,r.kind==='message'?[...common,'messageId']:common)||!roomKey(r.roomId)||!isConversationId(r.conversationId)||!isPersonId(r.expectedPersonId))return false;
 return r.kind==='control'||isMessageId(r.messageId)&&r.messageId.startsWith('msg_'+r.expectedPersonId+'_');
}
const validControl=(v,r)=>record(v)&&v.id===r.conversationId&&v.roomId===r.roomId&&['active','archived'].includes(v.status)&&revision(v.revision)&&record(v.members);
const same=(a,b)=>record(a)&&record(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&a[k]===b[k]);
// The handle stays within one server request; there is no public endpoint,
// client token minting, scope override, database write, or persistent cache.
export function createFormalMessagingMutationFence({verifyToken,readAuthority,readEnabled,readControl,readRosterRevision}={}){
 if([verifyToken,readAuthority,readEnabled,readControl,readRosterRevision].some(fn=>typeof fn!=='function'))throw new TypeError('Trusted mutation fence adapters required');
 const pending=new WeakMap();
 async function inspect(r){
  try{
   if(!validRequest(r))return null;
   const {token,roomId,expectedPersonId,conversationId,kind}=r;
   const actor=await readFormalMessagingActor({token,roomId,expectedPersonId,verifyToken,readAuthority});
   if(!actor)return null;
   const [enabled,control,rosterRevision]=await Promise.all([readEnabled(),readControl({roomId,conversationId}),kind==='control'?readRosterRevision({roomId}):null]);
   if(enabled!==true||(control!==null&&!validControl(control,r)))return null;
   const scope={...actor,conversationId,kind};
   if(kind==='control'){
    if(!revision(rosterRevision))return null;
    // Creation/invite/lifecycle authorization stays with canonical conversation
    // commands. This only captures the expected control/roster revision.
    return Object.freeze({...scope,controlRevision:control===null?null:control.revision,rosterRevision});
   }
   if(!control||control.status!=='active'||!Object.hasOwn(control.members,actor.personId))return null;
   const member=control.members[actor.personId];
   if(!record(member)||member.active!==true||!isMessagingTimestamp(member.joinedAt)||!['owner','admin','member'].includes(member.role))return null;
   return Object.freeze({...scope,messageId:r.messageId,joinedAt:member.joinedAt,controlRevision:control.revision});
  }catch(_){return null;}
 }
 return Object.freeze({
  async capture(request){
   if(!validRequest(request))return null;
   const original=Object.freeze({...request}),handle=await inspect(original);
   if(handle)pending.set(handle,original);
   return handle;
  },
  async recheck(handle){
   const request=pending.get(handle);
   if(!request)return null;
   // Consume before awaiting, so concurrent attempts cannot reuse a handle.
   pending.delete(handle);
   const latest=await inspect(request);
   return same(handle,latest)?latest:null;
  }
 });
}
