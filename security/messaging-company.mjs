// メッセージを使える人と部署の会話を、企業のメンバー・部署に合わせる。
// 使えるかどうかは、毎回いまのメンバー表で決める（messaging-authorization.mjs と、許可の設定）。
// sync は、名簿・本人の対応・部署の会話の参加者を、その表にそろえるだけで、許可は与えない。
import {createHash,createHmac} from 'node:crypto';
import {isConversationId,isMessagingRoomId,isMessagingTimestamp,isPersonId,isSubRoomId} from '../workspace-messaging-core.js';
import {isBoardMember,loginOf,mayUseCompany} from './board-access.mjs';
import {isValidConversationControl} from './messaging-conversation-commands.mjs';
import {createFirebaseMessagingDirectoryServices} from './messaging-directory-service.mjs';
const fail=status=>({status});
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const clean=v=>record(v)?v:{};
const validUid=v=>typeof v==='string'&&v.length>0&&v.length<=128&&!/[.#$/\[\]\u0000-\u001f\u007f]/.test(v);
const validName=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const membersOf=room=>`roomsV2/${room}/access/members`;
const MAX_CHANNEL=100,COMPANY_TITLE='全社';

const personOf=uid=>'p_'+createHash('sha256').update(uid).digest('hex').slice(0,32);
/** 名簿をメンバーに合わせる。抜けた人は、前の発言の名前を出すために left を付けて残す。変わらなければ null。 */
export function nextRoster(current,people){
  const before=clean(current?.people),next={};
  for(const [id,person] of Object.entries(before))if(isPersonId(id)&&validName(person?.displayName))next[id]={displayName:person.displayName,left:true};
  for(const [id,displayName] of people)next[id]={displayName};
  const same=Object.keys(before).length===Object.keys(next).length&&Object.entries(next).every(([id,person])=>before[id]?.displayName===person.displayName&&(before[id].left===true)===(person.left===true));
  return same?null:{...clean(current),revision:Number.isSafeInteger(current?.revision)?current.revision+1:1,people:next};
}
/** 部署の会話を、部署のメンバーに合わせる。roles は personId と部署での権限。変わらなければ null。 */
export function nextChannel(current,{roomId,conversationId,channel,title,archived,roles,now}){
  if(current!==null&&(!isValidConversationControl(current,conversationId,roomId)||current.channel!==channel))throw new Error('Unexpected channel record');
  const status=archived?'archived':'active',at=current===null?now:Math.max(now,current.updatedAt+1);
  const active=Object.entries(clean(current?.members)).filter(([,member])=>member.active);
  const admins=[...roles].filter(([,role])=>role==='admin').map(([id])=>id).sort();
  if(!admins.length||roles.size>MAX_CHANNEL)return null;
  const owner=admins.includes(current?.ownerId)?current.ownerId:admins[0];
  const roleOf=id=>id===owner?'owner':roles.get(id)==='admin'?'admin':'member';
  if(current&&current.status===status&&current.title===title&&active.length===roles.size&&active.every(([id,member])=>roles.has(id)&&member.role===roleOf(id)))return null;
  const members=structuredClone(clean(current?.members));
  for(const [id,member] of Object.entries(members))if(member.active&&!roles.has(id))members[id]={...member,active:false,leftAt:at};
  // 入り直した人にも、入り直した後のメッセージだけが見える。
  for(const id of roles.keys())members[id]=members[id]?.active?{...members[id],role:roleOf(id)}:{active:true,joinedAt:at,role:roleOf(id)};
  return {id:conversationId,roomId,kind:'group',channel,title,status,ownerId:owner,members,invites:{},...(current?.adminsOnly===true?{adminsOnly:true}:{}),revision:(current?.revision??0)+1,createdAt:current?.createdAt??at,updatedAt:at};
}

/** Trusted adapters only. transact(path, decide) は、変えないとき undefined を受け取る。 */
export function createMessagingCompanySync({verifyToken,read,update,transact,reconcileIndex,digestKey,clock=Date.now}={}){
  if([verifyToken,read,update,transact,reconcileIndex,clock].some(fn=>typeof fn!=='function')||!(digestKey instanceof Uint8Array)||digestKey.byteLength<32)throw new TypeError('Trusted company adapters required');
  // 部署の会話の番号は、サーバーだけが作れる。同じ番号の会話を、だれかが先に作っておくことはできない。
  const channelId=(roomId,channel)=>'group_g_'+createHmac('sha256',digestKey).update(JSON.stringify(['workboard-channel-v1',roomId,channel])).digest('hex').slice(0,32);
  async function authorize({token,roomId}){
    if(!isMessagingRoomId(roomId)||isSubRoomId(roomId))return null;
    let identity;try{identity=await verifyToken(token);}catch(_){return null;}
    const uid=identity?.uid;
    if(!validUid(uid)||identity.firebase?.sign_in_provider!=='password')return null;
    const [member,allowed,binding]=await Promise.all([read(`${membersOf(roomId)}/${uid}`),mayUseCompany(read,roomId,uid,loginOf(identity)),read(`messagingAccessV1/${roomId}/${uid}`)]);
    return isBoardMember(member)&&allowed?{uid,personId:isPersonId(binding?.personId)?binding.personId:personOf(uid)}:null;
  }
  async function sync({roomId}){
    const [members,bindings,departments]=await Promise.all([read(membersOf(roomId)),read(`messagingAccessV1/${roomId}`),read(`roomsV2/${roomId}/access/departments`)]);
    const known=clean(bindings),people=Object.entries(clean(members)).filter(([uid,member])=>validUid(uid)&&isBoardMember(member)&&validName(member.name))
      .map(([uid,member])=>({uid,name:member.name,role:member.role,personId:isPersonId(known[uid]?.personId)?known[uid].personId:personOf(uid)}));
    const inside=new Map(people.map(person=>[person.uid,person]));
    let changed=await transact(`messagingRosterV1/${roomId}`,current=>nextRoster(current,people.map(({personId,name})=>[personId,name]))??undefined);
    const updates={};
    for(const {uid,name,personId} of people){
      const now=known[uid];
      if(now?.approved!==true||now.active!==true||now.displayName!==name||now.uid!==uid||now.roomId!==roomId)updates[`messagingAccessV1/${roomId}/${uid}`]={uid,roomId,personId,displayName:name,approved:true,active:true};
    }
    for(const [uid,binding] of Object.entries(known))if(!inside.has(uid)&&binding?.active===true)updates[`messagingAccessV1/${roomId}/${uid}`]={...binding,approved:false,active:false};
    if(Object.keys(updates).length){await update(updates);changed=true;}
    const channels=[{channel:roomId,title:COMPANY_TITLE,archived:false,members},...await Promise.all(Object.entries(clean(departments)).filter(([id,item])=>isSubRoomId(id)&&typeof item?.name==='string'&&item.name.trim())
      .map(async([channel,item])=>({channel,title:item.name.trim(),archived:Boolean(item.archivedAt),members:await read(membersOf(channel))})))];
    let failed=0;
    for(const {channel,title,archived,members:list} of channels)try{
      const conversationId=channelId(roomId,channel),roles=new Map(Object.entries(clean(list)).filter(([uid,member])=>inside.has(uid)&&isBoardMember(member)).map(([uid,member])=>[inside.get(uid).personId,member.role]));
      const wrote=await transact(`messagingV1/${roomId}/control/${conversationId}`,current=>current===null&&archived?undefined:nextChannel(current,{roomId,conversationId,channel,title,archived,roles,now:clock()})??undefined);
      if(wrote){changed=true;if((await reconcileIndex({roomId,conversationId}))?.status!=='ok')failed+=1;}
    }catch(_){failed+=1;}
    return {status:failed?'unavailable':'ok',changed};
  }
  return Object.freeze({authorize,sync,channelId});
}

export function createFirebaseMessagingCompanySync({auth,database,digestKey,clock}={}){
  if(typeof auth?.verifyIdToken!=='function'||typeof database?.ref!=='function')throw new TypeError('Firebase Admin adapters required');
  const {index}=createFirebaseMessagingDirectoryServices({auth,database});
  return createMessagingCompanySync({digestKey,clock,verifyToken:token=>auth.verifyIdToken(token,true),read:async path=>(await database.ref(path).get()).val(),
    update:changes=>database.ref().update(changes),reconcileIndex:scope=>index.reconcile(scope),
    async transact(path,decide){
      const ref=database.ref(path),observer=()=>{};
      // 読んだ値から始めるため、取引の間だけ見張りを付ける。
      ref.on('value',observer);
      try{
        await ref.once('value');
        let wanted=false;
        const result=await ref.transaction(current=>{const next=decide(current);wanted=next!==undefined;return next;},undefined,false);
        if(wanted&&!result.committed)throw new Error('Company transaction unavailable');
        return wanted;
      }finally{ref.off('value',observer);}
    }});
}
