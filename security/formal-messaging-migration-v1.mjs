// Offline, trusted-operator candidate planner only. The caller must provide a
// complete, consistent room/roster/bindings snapshot and a trusted Auth user.
// Never match identities by display name or apply the returned scope to live data.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const reserved=new Set(['constructor','prototype','__proto__']);
const uidKey=v=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[.#$/\[\]\u0000-\u001f\u007f]/.test(v)&&!reserved.has(v);
const formalKey=v=>uidKey(v)&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v);
const personKey=v=>typeof v==='string'&&/^p_[0-9a-f]{32}$/.test(v);
const name=v=>typeof v==='string'&&v.length>=1&&v.length<=64&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const roles=new Set(['viewer','editor','admin']);
const decision=status=>({status,productionReady:false});
function validBinding(row,key,roomId){
  return record(row)&&row.uid===key&&row.roomId===roomId&&personKey(row.personId)&&name(row.displayName)&&typeof row.approved==='boolean'&&typeof row.active==='boolean';
}
function verifiedUser(user,uid){
  return record(user)&&user.uid===uid&&user.disabled===false&&user.emailVerified===true&&typeof user.email==='string'&&!!user.email.trim()&&Array.isArray(user.providerData)&&user.providerData.some(p=>p?.providerId==='password');
}
export function planFormalMessagingMigrationV1(scope,intent,account){
  try{
    if(!exact(intent,['roomId','uid','legacyUid','personId'])||!formalKey(intent.roomId)||intent.roomId.length>60||!formalKey(intent.uid)||!uidKey(intent.legacyUid)||intent.uid===intent.legacyUid||!personKey(intent.personId))return decision('invalid');
    const {roomId,uid,legacyUid,personId}=intent;
    if(!verifiedUser(account,uid))return decision('forbidden');
    if(!record(scope)||scope.roomId!==roomId||!record(scope.room)||!record(scope.bindings)||!record(scope.roster)||!record(scope.roster.people))return decision('unavailable');
    const {room,bindings,roster}=scope,identities=room.internal?.identities,members=room.access?.members;
    if(!record(identities)||!record(members)||Object.keys(identities).length>1000||Object.keys(bindings).length>10000||Object.keys(roster.people).length>1000||!Number.isSafeInteger(roster.revision)||roster.revision<1)return decision('unavailable');
    const people=roster.people,names=new Set();
    for(const [id,row] of Object.entries(people)){
      if(!personKey(id)||!record(row)||!name(row.displayName)||names.has(row.displayName))return decision('unavailable');
      names.add(row.displayName);
    }
    for(const [key,row] of Object.entries(bindings))if(!uidKey(key)||!validBinding(row,key,roomId)||!own(people,row.personId)||people[row.personId].displayName!==row.displayName)return decision('unavailable');
    const profile=own(identities,uid)?identities[uid]:null;
    if(!record(profile)||profile.approved!==true||own(profile,'suspendedAt')||own(profile,'suspendedByUid')||!own(members,uid)||!roles.has(members[uid])||!name(profile.displayName))return decision('forbidden');
    // Both IDs come from explicit operator approval. Names only detect a
    // conflicting record; they never locate or select a person.
    if(!own(people,personId)||people[personId].displayName!==profile.displayName||own(identities,legacyUid))return decision('conflict');
    const old=own(bindings,legacyUid)?bindings[legacyUid]:null;
    if(!old||old.personId!==personId||old.displayName!==profile.displayName||old.approved!==true||old.active!==true)return decision('conflict');
    if(own(profile,'personId')&&profile.personId!==personId)return decision('conflict');
    if(Object.entries(identities).some(([id,row])=>id!==uid&&row?.personId===personId))return decision('conflict');
    const reverse=own(room.internal,'messagingAccountUids')?room.internal.messagingAccountUids:{};
    if(!record(reverse)||Object.keys(reverse).length>1000)return decision('unavailable');
    for(const [id,mapped] of Object.entries(reverse)){
      if(!personKey(id)||!formalKey(mapped))return decision('unavailable');
      if(id===personId&&mapped!==uid||id!==personId&&mapped===uid)return decision('conflict');
      if(id!==personId&&(!own(identities,mapped)||identities[mapped]?.personId!==id))return decision('conflict');
    }
    const existing=own(bindings,uid)?bindings[uid]:null;
    if(existing&&(existing.personId!==personId||existing.displayName!==profile.displayName||existing.approved!==true||existing.active!==true))return decision('conflict');
    if(existing&&profile.personId===personId&&reverse[personId]===uid)return decision('already-prepared');
    const target=existing??{uid,roomId,personId,displayName:profile.displayName,approved:true,active:true};
    const next={...scope,room:{...room,internal:{...room.internal,identities:{...identities,[uid]:{...profile,personId}},messagingAccountUids:{...reverse,[personId]:uid}}},bindings:{...bindings,[uid]:target}};
    // Old device bindings and every existing message/history/attachment ID
    // remain untouched. Revocation is a separate coordinated cutover gate.
    return {...decision('planned'),scope:next};
  }catch{return decision('unavailable');}
}
