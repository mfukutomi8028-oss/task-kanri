// Isolated trusted-service contract, not a live route or database adapter.
// The adapter must atomically read and commit BOTH room and messaging bindings,
// with a complete roster/binding snapshot. A sequence of independent writes
// cannot implement this contract. No global Auth disable or token revoke here.
import { verifiedIdentityV578, validKey } from './room-promotion-request-v572.mjs';
import { record, own } from './staged-personal-write-scope.mjs';

const personKey=value=>typeof value==='string'&&/^p_[0-9a-f]{32}$/.test(value);
const bindingUid=value=>typeof value==='string'&&value.length>=1&&value.length<=128
  &&!/[.#$/\[\]\u0000-\u001f\u007f]/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>own(value,key));
const unavailable=()=>({status:'indeterminate',retrySameTarget:true});
const decision=status=>({status});

function planSuspension(scope,{roomId,uid,personId,actorUid,now}) {
  if(!record(scope)||scope.roomId!==roomId||!record(scope.room)||!own(scope,'bindings')
    ||!(scope.bindings===null||record(scope.bindings))||!record(scope.roster?.people))return decision('indeterminate');
  const {room,roster}=scope, bindings=scope.bindings??{};
  const members=room.access?.members,identities=room.internal?.identities;
  if(!record(members)||!record(identities))return decision('indeterminate');
  if(uid===actorUid||!own(members,actorUid)||members[actorUid]!=='admin'||!own(identities,actorUid)
    ||!record(identities[actorUid])||identities[actorUid].approved!==true)return decision('forbidden');
  const target=own(identities,uid)?identities[uid]:null;
  if(!record(target)||typeof target.approved!=='boolean'||target.personId!==personId
    ||!own(roster.people,personId)||!record(roster.people[personId]))return decision('conflict');
  // Reject ambiguity rather than guessing by displayName or disabling a second
  // formal account that happens to have been assigned the same messaging person.
  if(Object.entries(identities).some(([key,identity])=>key!==uid&&identity?.personId===personId))return decision('conflict');
  const aliases=[];
  for(const [key,binding] of Object.entries(bindings)){
    if(!bindingUid(key)||!record(binding)||binding.uid!==key||binding.roomId!==roomId||!personKey(binding.personId)
      ||typeof binding.approved!=='boolean'||typeof binding.active!=='boolean')return decision('indeterminate');
    if(key===uid&&binding.personId!==personId)return decision('conflict');
    if(binding.personId!==personId)continue;
    if(key!==uid&&own(identities,key))return decision('conflict');
    aliases.push([key,binding]);
  }
  if(target.approved===false&&aliases.every(([,binding])=>!binding.approved&&!binding.active))return decision('already-stopped');
  const nextBindings={...bindings};
  for(const [key,binding] of aliases)nextBindings[key]={...binding,approved:false,active:false};
  const stopped={...target,approved:false,suspendedAt:now,suspendedByUid:actorUid};
  return {status:'apply',scope:{...scope,room:{...room,internal:{...room.internal,identities:{...identities,[uid]:stopped}}},
    bindings:scope.bindings===null?null:nextBindings}};
}

export async function handleStagedRoomAccountSuspension(request,service){
  if(!record(service)||typeof service.expectedProjectId!=='string'||!/^[a-z0-9][a-z0-9-]{3,99}$/.test(service.expectedProjectId)
    ||['verifyIdToken','now','transactAccountScope'].some(key=>typeof service[key]!=='function'))throw new TypeError('Trusted suspension adapters required');
  let roomId,uid,personId,authorizationHeader;
  try{
    if(!exact(request,['authorizationHeader','roomId','intent'])||!validKey(request.roomId)||request.roomId.length>60
      ||!exact(request.intent,['uid','personId'])||!validKey(request.intent.uid)||!personKey(request.intent.personId))return decision('invalid-request');
    ({roomId,authorizationHeader}=request);({uid,personId}=request.intent);
  }catch{return decision('invalid-request');}
  const identity=await verifiedIdentityV578(authorizationHeader,service);
  if(identity?.passwordEmailVerified!==true)return decision('unauthenticated');
  if(identity.uid===uid)return decision('forbidden');
  let now;
  try{now=service.now();}catch{return decision('unavailable');}
  if(!Number.isSafeInteger(now)||now<=0)return decision('unavailable');
  const context=Object.freeze({roomId,uid,personId,actorUid:identity.uid,now});
  try{
    const tx=await service.transactAccountScope(roomId,current=>{
      const planned=planSuspension(current,context);
      return planned.status==='apply'?planned.scope:undefined;
    });
    if(typeof tx?.committed!=='boolean'||typeof tx.snapshot?.val!=='function')return unavailable();
    // A callback result from an earlier retry is not authoritative. Confirm
    // both board and every matching device in the final durable snapshot.
    const final=planSuspension(tx.snapshot.val(),context);
    if(final.status==='already-stopped')return decision(tx.committed?'applied':'already-stopped');
    if(tx.committed)return unavailable();
    if(final.status==='forbidden'||final.status==='conflict')return final;
    return unavailable();
  }catch{return unavailable();}
}
