// A Firebase token and an active binding are required before either store is queried.
import {isPersonId,isMessagingRoomId} from '../workspace-messaging-core.js';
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

// Formal-login preflight, intentionally not connected to the legacy runtime.
// Only trusted server adapters may supply verified claims and fresh authority.
// This decision does not replace commit-time Rules or conversation membership.
const formalRecord=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const formalShape=(v,keys)=>formalRecord(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const formalReserved=new Set(['__proto__','constructor','prototype']);
const formalUid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!formalReserved.has(v);
const formalLabel=v=>typeof v==='string'&&v.length>0&&v.length<=12&&v===v.normalize('NFKC')&&!/[\s\x00-\x1f\x7f]/.test(v);
const formalRoles=new Set(['viewer','editor','admin']);
export async function readFormalMessagingActor(args){
  if(!formalShape(args,['token','roomId','expectedPersonId','verifyToken','readAuthority']))return null;
  const {token,roomId,expectedPersonId,verifyToken,readAuthority}=args;
  if(typeof token!=='string'||!token||token.length>16384||/[\s,]/.test(token)||!isMessagingRoomId(roomId)||formalReserved.has(roomId)||!isPersonId(expectedPersonId)||typeof verifyToken!=='function'||typeof readAuthority!=='function')return null;
  try{
    const identity=await verifyToken(token,true),uid=identity?.uid;
    if(!formalUid(uid)||identity.sub!==uid||identity.email_verified!==true||identity.firebase?.sign_in_provider!=='password')return null;
    // The adapter must project the exact room/UID membership, device binding,
    // and binding's roster person from authoritative storage. No client fields.
    const snapshot=await readAuthority(Object.freeze({roomId,uid}));
    if(!formalShape(snapshot,['membership','binding','person']))return null;
    const {membership,binding,person}=snapshot;
    if(!formalShape(membership,['approved','role','displayName'])||membership.approved!==true||!formalRoles.has(membership.role)||!formalLabel(membership.displayName))return null;
    if(!formalShape(binding,['uid','roomId','personId','displayName','approved','active'])||binding.uid!==uid||binding.roomId!==roomId||binding.personId!==expectedPersonId||binding.approved!==true||binding.active!==true||binding.displayName!==membership.displayName)return null;
    if(!formalShape(person,['personId','displayName'])||person.personId!==binding.personId||person.displayName!==membership.displayName)return null;
    return Object.freeze({uid,roomId,personId:binding.personId,role:membership.role});
  }catch(_){return null;}
}
