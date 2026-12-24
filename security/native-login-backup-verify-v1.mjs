// Offline, selected private-data readiness and exact room-backup comparison.
// No database access, writes, credential export, encryption or restore command.
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const MAX_BYTES=10000000, MAX_REV=Number.MAX_SAFE_INTEGER;
const own=(o,k)=>Object.hasOwn(o,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const shape=(v,required,optional=[])=>record(v)&&required.every(k=>own(v,k))&&Object.keys(v).every(k=>required.includes(k)||optional.includes(k));
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const text=(v,min,max)=>typeof v==='string'&&v.length>=min&&v.length<=max;
const integer=(v,min=0,max=MAX_REV)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const date=v=>v===''||(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString().slice(0,10)===v);
const color=v=>['ivory','lemon','peach','mint','sky','lavender'].includes(v);
const report=(scope,status,counts={},issues={})=>({scope,status,counts,issues,productionReady:false});
const auditScope='selected-private-data-readiness',restoreScope='offline-room-backup-comparison';
function safeJson(value){
 const seen=new WeakSet();let nodes=0,bytes=0;
 function visit(v,depth){
  if(++nodes>200000||depth>40)return false;
  if(v===null||typeof v==='boolean')return true;
  if(typeof v==='number')return Number.isFinite(v)&&!Object.is(v,-0);
  if(typeof v==='string'){bytes+=Buffer.byteLength(v,'utf8');return bytes<=MAX_BYTES;}
  if((!record(v)&&!Array.isArray(v))||seen.has(v))return false;seen.add(v);
  const keys=Object.keys(v);if(keys.length>20000||Array.isArray(v)&&(keys.length!==v.length||keys.some((k,i)=>k!==String(i))))return false;
  for(const k of keys){bytes+=Buffer.byteLength(k,'utf8');if(bytes>MAX_BYTES||!visit(v[k],depth+1))return false;}return true;
 }
 try{return visit(value,0)&&Buffer.byteLength(JSON.stringify(value),'utf8')<=MAX_BYTES;}catch{return false;}
}
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
// The board's room IDs allow Japanese and spaces; only path characters are out.
const roomKey=v=>typeof v==='string'&&v.length>0&&v.length<=60&&v.trim()===v&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v);
const childKey=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const roomNames=room=>Array.isArray(room.meta.users)?room.meta.users:record(room.meta.sharedV1?.users)?Object.values(room.meta.sharedV1.users).map(v=>v?.name):null;
// All database branches of one room. A branch that does not exist is an explicit
// null, so that a forgotten branch cannot pass as an empty one.
export const snapshotBranches={room:'rooms',privateData:'boardPrivateV1',access:'boardAccessV1',messagingAccess:'messagingAccessV1',messagingRoster:'messagingRosterV1',messagingContent:'messagingV1'};
const messagingBranches=['messagingAccess','messagingRoster','messagingContent'];
function snapshotValid(v){
 return shape(v,['roomId',...Object.keys(snapshotBranches)])&&safeJson(v)&&roomKey(v.roomId)&&messagingBranches.every(k=>v[k]===null||record(v[k]))&&record(v.room)&&record(v.room.meta)&&Array.isArray(roomNames(v.room))&&(v.privateData===null||record(v.privateData))&&(v.access===null||record(v.access));
}
function validTodo(k,r){
 return id(k)&&shape(r,['id','owner','text','memo','completed','completedAt','order','revision','createdAt','updatedAt'],['ownerUid'])&&r.id===k&&text(r.owner,1,64)&&text(r.text,1,100)&&text(r.memo,0,1000)&&typeof r.completed==='boolean'&&integer(r.completedAt)&&(!r.completed?r.completedAt===0:true)&&Number.isFinite(r.order)&&integer(r.revision,0,MAX_REV-1)&&integer(r.createdAt)&&integer(r.updatedAt);
}
function validFormat(f,content){
 if(!shape(f,['revision','runs'])||f.revision!==content.revision||!integer(f.revision,1)||!(record(f.runs)||Array.isArray(f.runs)))return false;
 const runs=Object.entries(f.runs);if(!runs.length||runs.length>512)return false;let end=0;
 for(const [k,r] of runs){
  if(!/^(0|[1-9]\d{0,2})$/.test(k)||Number(k)>511||!shape(r,['start','end'],['flags','color','size'])||!integer(r.start,end,1999)||!integer(r.end,r.start+1,content.text.length)||!['flags','color','size'].some(n=>own(r,n))||(own(r,'flags')&&!integer(r.flags,1,15))||(own(r,'color')&&!['red','blue','green','purple','amber'].includes(r.color))||(own(r,'size')&&!['small','large','xlarge','xxlarge','huge','display'].includes(r.size)))return false;
  end=r.end;
 }return true;
}
function validSticky(k,r){
 if(!id(k)||!shape(r,['schemaVersion','id','ownerUid','roomId','createdAt','updatedAt','content','appearance','layout','mobile'])||r.id!==k||r.schemaVersion!==1||!integer(r.createdAt,1)||!integer(r.updatedAt,r.createdAt))return false;
 const {content:c,appearance:a,layout:l,mobile:m}=r;
 const group=(v,fields,optional=[])=>shape(v,['revision','updatedAt',...fields],optional)&&integer(v.revision,0,MAX_REV-1)&&integer(v.updatedAt,0,r.updatedAt);
 return group(c,['text'],['format'])&&text(c.text,0,2000)&&(!own(c,'format')||validFormat(c.format,c))&&group(a,['color'])&&color(a.color)&&group(l,['x','y','width','height','zIndex'],['page'])&&integer(l.x,0,1400)&&integer(l.y,0,900)&&integer(l.width,220,760)&&integer(l.height,160,720)&&integer(l.zIndex,-1000000000,1000000000)&&(!own(l,'page')||integer(l.page,1,5))&&group(m,['order'])&&integer(m.order,0,1000000000);
}
function validStatus(r){
 return shape(r,['statuses','revision','updatedAt'])&&integer(r.revision,1,MAX_REV-1)&&integer(r.updatedAt)&&Array.isArray(r.statuses)&&r.statuses.length>0&&r.statuses.length<=256&&new Set(r.statuses).size===r.statuses.length&&r.statuses.includes('\u5b8c\u4e86')&&r.statuses.every(v=>text(v,1,20)&&v===v.normalize('NFKC').trim()&&!/[\x00-\x1f\x7f-\x9f]/.test(v));
}
function validView(r){
 if(!shape(r,['taskLayout','taskGrouping','columnSort','updatedAt'])||!['list','board','timeline'].includes(r.taskLayout)||!['deadline','status','assignee'].includes(r.taskGrouping)||!integer(r.updatedAt))return false;
 const s=r.columnSort,keys=['due','priority','updated','assignee','title'],direction=v=>['asc','desc'].includes(v);
 return shape(s,['key','direction','secondaryKey','secondaryDirection'])&&keys.includes(s.key)&&['none',...keys].includes(s.secondaryKey)&&s.key!==s.secondaryKey&&direction(s.direction)&&direction(s.secondaryDirection);
}
function validReceipt(k,r){
 return shape(r,['taskId','sourceRevision','completedRevision','committedAt'],['startDate'])&&id(r.taskId)&&integer(r.sourceRevision,1,MAX_REV-1)&&String(r.sourceRevision)===k&&r.completedRevision===r.sourceRevision+1&&integer(r.committedAt,1)&&(!own(r,'startDate')||date(r.startDate));
}
export function auditNativeLoginPrivateReadiness({snapshot,mappings}={}){
 try{
  if(!snapshotValid(snapshot)||!Array.isArray(mappings)||!safeJson(mappings))return report(auditScope,'INVALID_INPUT');
  const {roomId,room,privateData,access}=snapshot,names=roomNames(room),byUid=new Map(),byName=new Set();
  const issues={},counts={mappedUsers:0,withoutAccount:0,privateUsers:0,todos:0,stickyNotes:0,statusSettings:0,promotionReceipts:0,savedViews:0,reminders:0,inbox:0};
  const add=k=>{issues[k]=(issues[k]??0)+1;};
  if(!names.every(n=>text(n,1,64))||new Set(names).size!==names.length||names.some(n=>!mappings.some(m=>m?.displayName===n)))add('invalidMapping');
  if(Array.isArray(room.meta.users)&&record(room.meta.sharedV1?.users)){
   const shared=Object.values(room.meta.sharedV1.users).map(v=>v?.name);
   if(shared.length!==names.length||new Set(shared).size!==shared.length||shared.some(n=>!names.includes(n)))add('invalidMapping');
  }
  for(const m of mappings){
   // uid:null records the decision that this person gets no account.
   if(shape(m,['displayName','uid'])&&m.uid===null&&text(m.displayName,1,64)&&!byName.has(m.displayName)){byName.add(m.displayName);counts.withoutAccount++;continue;}
   if(!shape(m,['displayName','uid'])||!id(m.uid)||!text(m.displayName,1,64)||!names.includes(m.displayName)||byUid.has(m.uid)||byName.has(m.displayName)){add('invalidMapping');continue;}
   byUid.set(m.uid,m.displayName);byName.add(m.displayName);counts.mappedUsers++;
   const member=access&&own(access,m.uid)?access[m.uid]:null;
   if(!record(member)||member.approved!==true||member.displayName!==m.displayName||!['viewer','editor','admin'].includes(member.role))add('membershipMismatch');
  }
  for(const [uid,member] of Object.entries(access??{}))if(record(member)&&member.approved===true&&!byUid.has(uid))add('unmappedApprovedMember');
  // Revoked/unmapped private data must be retained for review, not discarded.
  const rows=(v,count,fn)=>{if(!record(v)){add('invalidPrivateCollection');return;}for(const [k,r] of Object.entries(v)){if(count)counts[count]++;fn(k,r);}};
  for(const [uid,p] of Object.entries(privateData??{})){
   counts.privateUsers++;const name=byUid.get(uid);if(!name)add('unmappedPrivateUser');
   if(!record(p)){add('invalidPrivateCollection');continue;}
   if(Object.keys(p).some(k=>!['todos','stickyNotes','statusSettings','todoPromotions','workflowV1'].includes(k)))add('unknownPrivateField');
   if(own(p,'todos'))rows(p.todos,'todos',(k,r)=>{if(!validTodo(k,r))add('invalidTodo');if(record(r)&&(r.owner!==name||(own(r,'ownerUid')&&r.ownerUid!==uid)))add('todoOwnerMismatch');});
   if(own(p,'stickyNotes'))rows(p.stickyNotes,'stickyNotes',(k,r)=>{if(!validSticky(k,r))add('invalidSticky');if(record(r)&&(r.ownerUid!==uid||r.roomId!==roomId))add('stickyOwnerMismatch');});
   if(own(p,'statusSettings')){counts.statusSettings++;if(!validStatus(p.statusSettings))add('invalidStatusSettings');}
   if(own(p,'todoPromotions'))rows(p.todoPromotions,null,(todoId,revisions)=>{if(!id(todoId))add('invalidReceipt');rows(revisions,'promotionReceipts',(k,r)=>{if(!validReceipt(k,r))add('invalidReceipt');});});
   if(own(p,'workflowV1')){
    const w=p.workflowV1;if(!record(w)){add('invalidPrivateCollection');continue;}
    if(Object.keys(w).some(k=>!['savedView','reminders','inbox'].includes(k)))add('unknownPrivateField');
    if(own(w,'savedView')){counts.savedViews++;if(!validView(w.savedView))add('invalidSavedView');}
    if(own(w,'reminders'))rows(w.reminders,'reminders',(k,r)=>{if(!id(k)||!shape(r,['at','note','updatedAt'])||!integer(r.at,1)||!text(r.note,0,240)||!integer(r.updatedAt))add('invalidReminder');});
    if(own(w,'inbox'))rows(w.inbox,'inbox',(k,r)=>{if(!childKey(k)||!record(r)||!id(r.taskId)||!integer(r.readAt))add('invalidInbox');});
   }
  }
  return report(auditScope,Object.keys(issues).length?'REVIEW':'CLEAR',counts,issues);
 }catch{return report(auditScope,'INVALID_INPUT');}
}
// The person IDs of the messaging function outlive the login change. Existing
// rows, the roster and all messages must stay exactly as they were; the operator
// CLI may only add one binding per mapped account, to the person whose roster
// label is that account's name. A roster member with an account but without a
// binding could not open messages, so this is a finding and not a silent gap.
export function auditMessagingIdentity({before,staged,mappings}={}){
 const scope='messaging-identity-preservation';
 try{
  if(!snapshotValid(before)||!snapshotValid(staged)||!Array.isArray(mappings))return report(scope,'INVALID_INPUT');
  const issues={},counts={people:0,linked:0,withoutMessagingIdentity:0},add=k=>{issues[k]=(issues[k]??0)+1;};
  if(!same(before.messagingRoster,staged.messagingRoster))add('rosterChanged');
  if(!same(before.messagingContent,staged.messagingContent))add('contentChanged');
  const people=record(staged.messagingRoster?.people)?staged.messagingRoster.people:{},previous=before.messagingAccess??{},next=staged.messagingAccess??{};
  counts.people=Object.keys(people).length;
  for(const uid of Object.keys(previous))if(!own(next,uid)||!same(previous[uid],next[uid]))add('existingBindingChanged');
  const byUid=new Map(mappings.filter(m=>typeof m?.uid==='string').map(m=>[m.uid,m.displayName])),taken=new Set();
  for(const uid of Object.keys(next))if(!own(previous,uid)&&!byUid.has(uid))add('unmappedBinding');
  for(const [uid,name] of byUid){
   const binding=own(next,uid)?next[uid]:null;
   const registered=Object.values(people).filter(p=>p?.displayName===name).length;
   if(binding===null){if(registered)add('unlinkedPerson');else counts.withoutMessagingIdentity++;continue;}
   if(!shape(binding,['uid','roomId','personId','displayName','approved','active'])||binding.uid!==uid||binding.roomId!==staged.roomId||binding.approved!==true||binding.active!==true
     ||binding.displayName!==name||!own(people,binding.personId)||people[binding.personId]?.displayName!==name||taken.has(binding.personId)){add('invalidBinding');continue;}
   taken.add(binding.personId);counts.linked++;
  }
  return report(scope,Object.keys(issues).length?'REVIEW':'CLEAR',counts,issues);
 }catch{return report(scope,'INVALID_INPUT');}
}
export function verifyNativeLoginBackupRestore({backup,restored}={}){
 try{
  if(!snapshotValid(backup)||!snapshotValid(restored))return report(restoreScope,'INVALID_INPUT');
  const issues={},add=k=>{issues[k]=(issues[k]??0)+1;};
  if(backup.roomId!==restored.roomId)add('roomIdentityMismatch');
  if(!same(backup.room,restored.room))add('roomMismatch');
  if(!same(backup.privateData,restored.privateData))add('privateMismatch');
  if(!same(backup.access,restored.access))add('accessMismatch');
  for(const k of messagingBranches)if(!same(backup[k],restored[k]))add(k+'Mismatch');
  for(const k of ['knowledgeDeletionV1','scheduleDeletionV1','memoDeletionV1','taskDeletionV1'])if(!same(backup.room[k],restored.room[k]))add('deletionFenceMismatch');
  if(!same(backup.room.taskRefsV1,restored.room.taskRefsV1))add('taskRefsMismatch');
  if(!same(backup.room.taskRefsV1Meta,restored.room.taskRefsV1Meta))add('taskRefsMetaMismatch');
  if(!same(backup.room.taskRecurrenceHistoryV1,restored.room.taskRecurrenceHistoryV1))add('taskRecurrenceHistoryMismatch');
  if(!same(backup.room.workflowRelationGuardV1,restored.room.workflowRelationGuardV1))add('workflowRelationGuardMismatch');
  if(!same(backup.room.workflowRelationRevisionV1,restored.room.workflowRelationRevisionV1))add('workflowRelationRevisionMismatch');
  if(!same(backup.room.workflowSharedV1?.relationRevision,restored.room.workflowSharedV1?.relationRevision))add('workflowRelationMirrorMismatch');
  if(!same(backup.room.workflowDependencyRevisionV1,restored.room.workflowDependencyRevisionV1))add('workflowDependencyMarkerMismatch');
  if(!same(backup.room.workflowDependencyOrderV1,restored.room.workflowDependencyOrderV1))add('workflowDependencyOrderMismatch');
  if(!same(backup.room.workflowSharedV1?.dependencyRevision,restored.room.workflowSharedV1?.dependencyRevision))add('workflowDependencyMirrorMismatch');
  const users=new Set([...Object.keys(backup.privateData??{}),...Object.keys(restored.privateData??{})]);
  for(const uid of users){
   const receipts=s=>s.privateData&&own(s.privateData,uid)?s.privateData[uid]?.todoPromotions:undefined;
   if(!same(receipts(backup),receipts(restored)))add('promotionReceiptMismatch');
  }
  return report(restoreScope,Object.keys(issues).length?'DIFFERENT':'MATCH',{},issues);
 }catch{return report(restoreScope,'INVALID_INPUT');}
}
function readLocalJson(path){
 const info=statSync(path);if(!info.isFile()||info.size>MAX_BYTES)throw Error('invalid-input');
 const bytes=readFileSync(path);if(bytes.length>MAX_BYTES)throw Error('invalid-input');
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
// Only local snapshots; fixed aggregate output and exit codes, no input values.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [flag,a,b,...extra]=process.argv.slice(2),scope=flag==='--audit-private'?auditScope:restoreScope;
 let result=report(scope,'INVALID_INPUT');
 try{if(a&&b&&!extra.length){
  if(flag==='--audit-private')result=auditNativeLoginPrivateReadiness({snapshot:readLocalJson(a),mappings:readLocalJson(b)});
  else if(flag==='--compare-backup')result=verifyNativeLoginBackupRestore({backup:readLocalJson(a),restored:readLocalJson(b)});
 }}catch{/* Never disclose local input or parse error. */}
 process.stdout.write(JSON.stringify(result,null,2)+'\n');process.exitCode=['CLEAR','MATCH'].includes(result.status)?0:2;
}
