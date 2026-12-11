// Trusted-command preparation only. Neither a browser authority object nor a
// proposed patch is authorization. Recompute from authenticated membership and
// canonical source data inside the proven atomic commit boundary.
const map=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const own=(v,k)=>Object.hasOwn(v,k);
const reserved=new Set(['__proto__','constructor','prototype']);
const uid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!reserved.has(v);
const op=v=>uid(v)&&v.length<=96;
const room=v=>typeof v==='string'&&v.length>0&&v.length<=60&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v)&&!reserved.has(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const label=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
const shape=(v,keys)=>map(v)&&Object.keys(v).length===keys.length&&keys.every(k=>own(v,k));
const roles=['viewer','editor','admin'];
const types=['assign','status','comment','mention','reply','reaction'];
const eventFields=['taskId','type','title','body','createdAt'];
const fullFields=[...eventFields,'actor','readAt'];
const maxEvents=200;
const fail=reason=>({ok:false,reason});
function member(authority,id){
  if(!uid(id)||!map(authority?.members)||!own(authority.members,id))return null;
  const p=authority.members[id];
  return map(p)&&p.approved===true&&roles.includes(p.role)&&label(p.displayName)?p:null;
}
function sender(authority){
  if(!room(authority?.roomId))return null;
  const p=member(authority,authority.uid);
  return p&&p.role!=='viewer'?p:null;
}
function validEvent(e){
  return shape(e,eventFields)&&uid(e.taskId)&&types.includes(e.type)&&typeof e.title==='string'&&e.title.length>0&&e.title.length<=120&&typeof e.body==='string'&&e.body.length<=300&&integer(e.createdAt)&&e.createdAt>0;
}
function validFull(e){
  if(!shape(e,fullFields)||!label(e.actor)||!integer(e.readAt))return false;
  return validEvent(Object.fromEntries(eventFields.map(k=>[k,e[k]])));
}
const idFor=(senderUid,operationId,index)=>`${senderUid}~${operationId}~${index}`;
const outboxPath=(roomId,senderUid,operationId)=>`boardNotificationOutboxV1/${roomId}/${senderUid}/${operationId}`;
// The caller derives the events from a confirmed source operation, with exact
// recipient UIDs. Legacy labels require an audited identity mapping upstream.
// Inserting this entire immutable batch must be atomic with the source change.
export function prepareNotificationBatch({authority,operationId,events,existingBatch}={}){
  const actor=sender(authority);
  if(!actor||!op(operationId)||!Array.isArray(events)||events.length===0||events.length>maxEvents)return fail('invalid-notification-batch');
  const batch={roomId:authority.roomId,senderUid:authority.uid,operationId,events:{}};
  for(const [index,entry] of events.entries()){
    if(!shape(entry,['recipientUid','event'])||entry.recipientUid===authority.uid||!member(authority,entry.recipientUid)||!validEvent(entry.event))return fail('invalid-notification-recipient-or-event');
    batch.events[idFor(authority.uid,operationId,index)]={recipientUid:entry.recipientUid,event:{...entry.event,actor:actor.displayName,readAt:0},deliveredAt:0};
  }
  if(existingBatch!==null){
    if(!shape(existingBatch,['roomId','senderUid','operationId','events'])||existingBatch.roomId!==batch.roomId||existingBatch.senderUid!==batch.senderUid||existingBatch.operationId!==batch.operationId||!shape(existingBatch.events,Object.keys(batch.events)))return fail('outbox-batch-conflict');
    for(const [id,next] of Object.entries(batch.events)){
      const old=existingBatch.events[id];
      if(!shape(old,['recipientUid','event','deliveredAt'])||old.recipientUid!==next.recipientUid||!integer(old.deliveredAt)||!validFull(old.event)||!fullFields.every(k=>old.event[k]===next.event[k]))return fail('outbox-batch-conflict');
    }
    return {ok:true,alreadyQueued:true};
  }
  return {ok:true,path:outboxPath(batch.roomId,batch.senderUid,operationId),batch};
}
// Consume only an authoritative outbox row and recipient inbox leaf. The
// adapter must fence both snapshots and recipient membership at commit time.
// A retry may acknowledge the same event with a changed readAt; it must not
// overwrite it or infer success merely from a missing inbox leaf.
export function prepareNotificationDelivery({authority,batch,eventId,existingEvent,now}={}){
  if(!sender(authority)||!shape(batch,['roomId','senderUid','operationId','events'])||batch.roomId!==authority.roomId||batch.senderUid!==authority.uid||!op(batch.operationId)||!map(batch.events)||!integer(now)||now===0)return fail('invalid-delivery-context');
  const ids=Object.keys(batch.events);
  if(!ids.length||ids.length>maxEvents||!ids.every((_,i)=>own(batch.events,idFor(batch.senderUid,batch.operationId,i)))||typeof eventId!=='string'||!own(batch.events,eventId))return fail('invalid-delivery-id');
  const entry=batch.events[eventId];
  if(!shape(entry,['recipientUid','event','deliveredAt'])||entry.recipientUid===batch.senderUid||!member(authority,entry.recipientUid)||!validFull(entry.event)||entry.event.readAt!==0||!integer(entry.deliveredAt))return fail('invalid-delivery-entry');
  if(entry.deliveredAt>0)return {ok:true,alreadyDelivered:true,updates:{}};
  if(existingEvent!==null&&(!validFull(existingEvent)||!fullFields.filter(k=>k!=='readAt').every(k=>existingEvent[k]===entry.event[k])))return fail('inbox-event-conflict');
  const ack=outboxPath(batch.roomId,batch.senderUid,batch.operationId)+`/events/${eventId}/deliveredAt`;
  const inbox=`boardPrivateV1/${batch.roomId}/${entry.recipientUid}/workflowV1/inbox/${eventId}`;
  return {ok:true,updates:{...(existingEvent===null?{[inbox]:{...entry.event}}:{}),[ack]:now}};
}
