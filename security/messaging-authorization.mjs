// A Firebase token and an active binding are required before either store is queried.
import {isConversationId,isPersonId,isSubRoomId} from '../workspace-messaging-core.js';
import {isBoardMember,isCompanyWritable,loginOf,mayUseCompany} from './board-access.mjs';
const validUid=value=>typeof value==='string'&&value.length>0&&value.length<=128&&!/[.#$/\[\]\u0000-\u001f\u007f]/.test(value);
export async function readApprovedMessagingActor({token,roomId,verifyToken,readBinding}){
  let identity;
  try{identity=await verifyToken(token);}catch(_){return null;}
  const uid=identity?.uid;
  if(!validUid(uid))return null;
  const login=loginOf(identity),binding=await readBinding({roomId,uid,login});
  if(!binding||typeof binding!=='object'||Array.isArray(binding)||binding.uid!==uid||binding.roomId!==roomId
    ||binding.approved!==true||binding.active!==true||!isPersonId(binding.personId))return null;
  return {uid,personId:binding.personId,login};
}

/** 本人の対応。企業のメンバーでなくなった人と、利用を停止した企業には、対応が残っていても無いものとして返す。 */
export function createCompanyBindingReader(database){
  const read=async path=>(await database.ref(path).get()).val();
  return async({roomId,uid,login})=>{
    const [binding,member,allowed]=await Promise.all([read(`messagingAccessV1/${roomId}/${uid}`),read(`roomsV2/${roomId}/access/members/${uid}`),mayUseCompany(read,roomId,uid,login)]);
    return isBoardMember(member)&&allowed?binding:null;
  };
}
/** 送る・直す・会話を作るなどの変更は、お試し期間が過ぎた企業では断る。読むことは続けられる。 */
export function createWriteGate(database){
  const read=async path=>(await database.ref(path).get()).val(),writes=new Set(['message','conversation','attachmentUpload','recordReserve']);
  return async({roomId,action})=>!writes.has(action)||isCompanyWritable(read,roomId);
}
/** 部署の会話は、いまその部署に入っている人だけが使える。それ以外の会話は、会話の参加者の表で決まる。 */
export function createChannelGate(database){
  const read=async path=>(await database.ref(path).get()).val();
  return async({roomId,uid,conversationId})=>{
    if(!isConversationId(conversationId)||!conversationId.startsWith('group_'))return true;
    const channel=await read(`messagingV1/${roomId}/control/${conversationId}/channel`);
    return channel===null||channel===roomId||isSubRoomId(channel)&&isBoardMember(await read(`roomsV2/${channel}/access/members/${uid}`));
  };
}
