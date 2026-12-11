// Offline inventory comparison only. No credentials, network, database writes,
// account creation, permission decisions or automatic identity assignments.
// A reviewable result is not an approval; an operator must independently verify
// the identity mapping and the later authorization/cutover prerequisites.
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const own=(o,k)=>Object.hasOwn(o,k);
const exact=(o,keys)=>record(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));
const reserved=new Set(['__proto__','constructor','prototype']);
const pathKey=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v)&&!reserved.has(v);
const legacyUid=v=>pathKey(v,128);
const formalUid=v=>legacyUid(v)&&/^[A-Za-z0-9_-]+$/.test(v);
const personId=v=>typeof v==='string'&&/^p_[0-9a-f]{32}$/.test(v);
const label=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
const boardLabel=v=>label(v)&&v.length<=12&&v===v.normalize('NFKC')&&!/\s/.test(v);
const roles=['viewer','editor','admin'];
const active=b=>b?.approved===true&&b.active===true;
const accountShape=(id,a)=>legacyUid(id)&&exact(a,['uid','disabled','emailVerified','providerIds'])&&a.uid===id&&typeof a.disabled==='boolean'&&typeof a.emailVerified==='boolean'&&Array.isArray(a.providerIds)&&a.providerIds.length<=16&&a.providerIds.every(v=>typeof v==='string'&&v.length>0&&v.length<=64)&&new Set(a.providerIds).size===a.providerIds.length;
const eligible=a=>a?.disabled===false&&a.emailVerified===true&&a.providerIds.includes('password');
const memberShape=(id,m)=>formalUid(id)&&exact(m,['approved','role','displayName'])&&typeof m.approved==='boolean'&&roles.includes(m.role)&&label(m.displayName);
const bindingShape=(id,b,roomId,people)=>legacyUid(id)&&exact(b,['uid','roomId','personId','displayName','approved','active'])&&b.uid===id&&b.roomId===roomId&&personId(b.personId)&&own(people,b.personId)&&label(b.displayName)&&people[b.personId].displayName===b.displayName&&typeof b.approved==='boolean'&&typeof b.active==='boolean';
const MAX_PEOPLE=1000,MAX_ACCOUNTS=20000;
function invalid(){return {status:'invalid-inventory',productionReady:false,counts:{total:0,reviewable:0,alreadyLinked:0,blocked:0,unmapped:0},rows:[]};}
const bounded=(o,n)=>record(o)&&Object.keys(o).length<=n;
const increment=(m,k)=>m.set(k,(m.get(k)||0)+1);
const mappingShape=m=>exact(m,['legacyUid','formalUid','personId'])&&legacyUid(m.legacyUid)&&formalUid(m.formalUid)&&personId(m.personId);

export function inspectMessagingFormalLinks(input){
  if(!exact(input,['roomId','roster','memberships','bindings','accounts','mappings']))return invalid();
  const {roomId,roster,memberships,bindings,accounts,mappings}=input;
  if(!pathKey(roomId,60)||roomId.trim()!==roomId||!exact(roster,['revision','people'])||!Number.isSafeInteger(roster.revision)||roster.revision<1||!bounded(roster.people,MAX_PEOPLE)||!bounded(memberships,MAX_ACCOUNTS)||!bounded(bindings,MAX_ACCOUNTS)||!bounded(accounts,MAX_ACCOUNTS)||!Array.isArray(mappings)||mappings.length>MAX_PEOPLE)return invalid();
  const people=roster.people,labels=new Set();
  for(const [id,p] of Object.entries(people)){
    if(!personId(id)||!exact(p,['displayName'])||!label(p.displayName)||labels.has(p.displayName))return invalid();
    labels.add(p.displayName);
  }
  if(!Object.entries(accounts).every(([id,a])=>accountShape(id,a))||!Object.entries(memberships).every(([id,m])=>memberShape(id,m)&&own(accounts,id))||!Object.entries(bindings).every(([id,b])=>bindingShape(id,b,roomId,people)&&own(accounts,id)))return invalid();
  // Build indices from the entire supplied room inventory. Do not resolve by
  // label; it is only a consistency check against explicitly selected IDs.
  const boardLabels=new Map(),otherFormalByPerson=new Map(),targetCounts=new Map(),personCounts=new Map(),mappedPeople=new Set();
  for(const m of Object.values(memberships))if(m.approved)increment(boardLabels,m.displayName);
  for(const [id,b] of Object.entries(bindings))if(active(b)&&accounts[id].providerIds.length){
    if(!otherFormalByPerson.has(b.personId))otherFormalByPerson.set(b.personId,new Set());
    otherFormalByPerson.get(b.personId).add(id);
  }
  for(const m of mappings)if(mappingShape(m)){
    increment(targetCounts,m.formalUid);increment(personCounts,m.personId);
    if(own(people,m.personId))mappedPeople.add(m.personId);
  }
  const counts={total:mappings.length,reviewable:0,alreadyLinked:0,blocked:0,unmapped:Object.keys(people).length-mappedPeople.size};
  const rows=mappings.map((m,index)=>{
    const reasons=[];let status='blocked';
    if(!mappingShape(m))reasons.push('invalid-mapping');
    else{
      const {legacyUid:oldId,formalUid:newId,personId:id}=m;
      const p=own(people,id)?people[id]:null,old=own(bindings,oldId)?bindings[oldId]:null,target=own(bindings,newId)?bindings[newId]:null,member=own(memberships,newId)?memberships[newId]:null,account=own(accounts,newId)?accounts[newId]:null;
      if(targetCounts.get(newId)>1)reasons.push('duplicate-formal-uid');
      if(personCounts.get(id)>1)reasons.push('duplicate-person');
      if(!p)reasons.push('unknown-person');
      if(!old||old.personId!==id)reasons.push('legacy-binding-mismatch');
      else if(!active(old)||accounts[oldId].disabled)reasons.push('legacy-binding-inactive');
      if(!eligible(account))reasons.push('formal-account-ineligible');
      if(!member||!member.approved)reasons.push('formal-membership-ineligible');
      else{
        if(!p||member.displayName!==p.displayName)reasons.push('membership-label-mismatch');
        if(!boardLabel(member.displayName))reasons.push('formal-label-ineligible');
        if(boardLabels.get(member.displayName)>1)reasons.push('ambiguous-board-label');
      }
      if(target){
        if(target.personId!==id||!p||target.displayName!==p.displayName)reasons.push('target-binding-conflict');
        else if(!active(target))reasons.push('target-binding-inactive');
      }
      const existing=otherFormalByPerson.get(id);
      if(existing&&[...existing].some(uid=>uid!==newId))reasons.push('other-formal-account');
      if(!reasons.length)status=target?'already-linked':'reviewable';
    }
    counts[status==='already-linked'?'alreadyLinked':status]++;
    return {row:index+1,status,reasons};
  });
  return {status:counts.blocked||counts.unmapped?'blocked':'reviewable',productionReady:false,counts,rows};
}
