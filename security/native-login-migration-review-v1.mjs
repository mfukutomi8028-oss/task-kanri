// Orchestrate existing offline checks. Never create a backup, migrate data,
// connect to Firebase, restore anything or authorize a production cutover.
import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {relative,isAbsolute,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {auditNativeLoginRoomReadiness,auditInitialWorkflowRelationRevision,planInitialWorkflowRelationGuard,verifyInitialWorkflowRelationGuardStage,planInitialWorkflowDependencyOrder,verifyInitialWorkflowDependencyOrderStage} from './native-login-room-readiness-v1.mjs';
import {auditMessagingIdentity,auditNativeLoginPrivateReadiness,snapshotBranches,verifyNativeLoginBackupRestore} from './native-login-backup-verify-v1.mjs';
import {legacyPrivateOwners,migrationReason,planNativeLoginStage,verifyNativeLoginRoomExports} from './native-login-migration-reconcile-v1.mjs';
import {auditInitialScheduleBatchNamespace} from '../board-schedule-batch-v1.mjs';
import {planLegacyScheduleSeries,verifyLegacyScheduleSeriesStage} from './native-login-legacy-schedule-series-v1.mjs';
import {planInitialScheduleTaskRefs,verifyScheduleTaskRefsStage} from './native-login-schedule-task-refs-v1.mjs';
import {planInitialTaskRecurrenceHistory,verifyTaskRecurrenceHistoryStage} from './native-login-task-recurrence-history-v1.mjs';

const MAX_BYTES=10000000;
const own=(o,k)=>Object.hasOwn(o,k);
const preflightScope='offline-initial-migration-preflight';
const reviewScope='offline-initial-migration-review';
const ownerScope='offline-owner-mapping-template';
const report=(scope,status,checks={})=>({scope,status,checks,productionReady:false});
const check=(status,issues={})=>({status,issues});
const nativePaths=['workflowSharedV1','knowledgeDeletionV1','scheduleDeletionV1','memoDeletionV1','taskRecurrenceHistoryV1','workflowRelationRevisionV1','workflowRelationGuardV1','workflowDependencyRevisionV1','workflowDependencyOrderV1'];
const historySummary=plan=>({status:plan.status,counts:plan.counts,issues:plan.issues,activationReady:plan.activationReady});

// Dry run of the whole projection, so that a private record that cannot move is
// found before the cutover day. Without a mapping, placeholder accounts stand in
// for the roster; they never leave this function.
function preflightProjection(snapshot,mappings){
 const roster=new Set(snapshot.room.meta.users);let serial=0;
 const rows=mappings??legacyPrivateOwners(snapshot.room).map(displayName=>({displayName,uid:roster.has(displayName)?'preflight-'+(++serial):null}));
 try{
  const stage=planNativeLoginStage({room:snapshot.room,mappings:rows});
  const access=Object.fromEntries(rows.filter(m=>m.uid!==null).map(m=>[m.uid,{approved:true,role:'editor',displayName:m.displayName}]));
  const personal=auditNativeLoginPrivateReadiness({snapshot:{...snapshot,room:stage.room,privateData:stage.privateData,access},mappings:rows});
  return {status:personal.status,counts:stage.counts,issues:personal.issues};
 }catch(error){return check('REVIEW',{[migrationReason(error)]:1});}
}

export function reviewNativeLoginPreflight(snapshot,mappings){
 try{
  // Reuse the canonical envelope validation, not a new snapshot parser.
  // A self-comparison is structural validation only, NOT restoration proof.
  if(verifyNativeLoginBackupRestore({backup:snapshot,restored:snapshot}).status!=='MATCH')return report(preflightScope,'INVALID_INPUT');
  const shared=auditNativeLoginRoomReadiness(snapshot.room),issues={};
  const scheduleBatchNamespace=auditInitialScheduleBatchNamespace(snapshot.room);
  const legacy=planLegacyScheduleSeries(snapshot.room);
  const legacySeries={status:legacy.status,counts:legacy.counts,issues:legacy.issues};
  const refs=planInitialScheduleTaskRefs(snapshot.room);
  const scheduleTaskRefs={status:refs.status,counts:refs.counts,issues:refs.issues};
  const recurrenceHistory=historySummary(planInitialTaskRecurrenceHistory(snapshot.room));
  const relationRevision=auditInitialWorkflowRelationRevision(snapshot.room);
  const guardPlan=planInitialWorkflowRelationGuard(snapshot.room);
  const relationGuard=check(guardPlan.status,guardPlan.issues);
  const dependencyPlan=planInitialWorkflowDependencyOrder(snapshot.room),dependencyOrder=check(dependencyPlan.status,dependencyPlan.issues);
  if(!Array.isArray(snapshot.room.meta.users)||!snapshot.room.meta.users.length)issues.missingLegacyUsers=1;
  if(snapshot.privateData!==null&&Object.keys(snapshot.privateData).length)issues.populatedPrivateDestination=1;
  const initialized=Number(own(snapshot.room.meta,'sharedV1'))+nativePaths.filter(k=>own(snapshot.room,k)).length;
  if(initialized)issues.initializedNativePaths=initialized;
  const destination=check(Object.keys(issues).length?'REVIEW':'CLEAR',issues);
  // An initialized destination is reported above; there is nothing to project.
  const projection=initialized||issues.missingLegacyUsers?check('REVIEW',{notProjected:1}):preflightProjection(snapshot,mappings);
  const status=[shared,scheduleBatchNamespace,legacySeries,scheduleTaskRefs,recurrenceHistory,relationRevision,relationGuard,dependencyOrder].some(c=>c.status==='INVALID_INPUT')?'INVALID_INPUT':
    [shared,destination,scheduleBatchNamespace,legacySeries,scheduleTaskRefs,recurrenceHistory,relationRevision,relationGuard,dependencyOrder,projection].every(c=>c.status==='CLEAR')?'CLEAR':'REVIEW';
  return report(preflightScope,status,{shared,destination,scheduleBatchNamespace,legacySeries,scheduleTaskRefs,recurrenceHistory,relationRevision,relationGuard,dependencyOrder,projection});
 }catch{return report(preflightScope,'INVALID_INPUT');}
}

function checkAccessPreservation(before,staged,mappings){
 const previous=before.access??{},next=staged.access??{},issues={};
 const changedExisting=Object.keys(previous).filter(uid=>!own(next,uid)||!isDeepStrictEqual(previous[uid],next[uid])).length;
 const mapped=new Set(mappings.map(row=>row?.uid).filter(uid=>typeof uid==='string'));
 const unmappedAdded=Object.keys(next).filter(uid=>!own(previous,uid)&&!mapped.has(uid)).length;
 if(changedExisting)issues.changedExisting=changedExisting;
 if(unmappedAdded)issues.unmappedAdded=unmappedAdded;
 return check(Object.keys(issues).length?'DIFFERENT':'MATCH',issues);
}

export function reviewNativeLoginMigration({before,staged,restored,mappings}={}){
 try{
  const preflight=reviewNativeLoginPreflight(before,Array.isArray(mappings)?mappings:[]);
  const restore=verifyNativeLoginBackupRestore({backup:staged,restored});
  if(preflight.status==='INVALID_INPUT'||restore.status==='INVALID_INPUT'||!Array.isArray(mappings))return report(reviewScope,'INVALID_INPUT');
  const stagedPrivate=auditNativeLoginPrivateReadiness({snapshot:staged,mappings});
  if(stagedPrivate.status==='INVALID_INPUT')return report(reviewScope,'INVALID_INPUT');
  const roomIdentity=check(before.roomId===staged.roomId&&staged.roomId===restored.roomId?'MATCH':'DIFFERENT');
  const accessPreservation=checkAccessPreservation(before,staged,mappings);
  const migration=verifyNativeLoginRoomExports({before:before.room,after:staged.room,privateAfter:staged.privateData,mappings});
  const messagingIdentity=auditMessagingIdentity({before,staged,mappings});
  const stagedShared=auditNativeLoginRoomReadiness(staged.room);
  // Both snapshots describe the initial cutover, before any formal batch writes.
  const stagedScheduleBatchNamespace=auditInitialScheduleBatchNamespace(staged.room);
  const legacySeriesStage=verifyLegacyScheduleSeriesStage(before.room,staged.room);
  const scheduleTaskRefsStage=verifyScheduleTaskRefsStage(before.room,staged.room);
  const recurrenceHistoryStage=verifyTaskRecurrenceHistoryStage(before.room,staged.room);
  const relationRevisionStage=auditInitialWorkflowRelationRevision(staged.room);
  const relationGuardStage=verifyInitialWorkflowRelationGuardStage(before.room,staged.room);
  const dependencyOrderStage=verifyInitialWorkflowDependencyOrderStage(before.room,staged.room);
  const checks={preflight,roomIdentity,accessPreservation,migration,stagedShared,stagedPrivate,messagingIdentity,stagedScheduleBatchNamespace,legacySeriesStage,scheduleTaskRefsStage,recurrenceHistoryStage,relationRevisionStage,relationGuardStage,dependencyOrderStage,restore};
  const clear=preflight.status==='CLEAR'&&roomIdentity.status==='MATCH'&&accessPreservation.status==='MATCH'&&migration.contentMatched===true&&stagedShared.status==='CLEAR'&&stagedPrivate.status==='CLEAR'&&messagingIdentity.status==='CLEAR'&&stagedScheduleBatchNamespace.status==='CLEAR'&&legacySeriesStage.status==='MATCH'&&scheduleTaskRefsStage.status==='MATCH'&&recurrenceHistoryStage.status==='MATCH'&&relationRevisionStage.status==='CLEAR'&&relationGuardStage.status==='MATCH'&&dependencyOrderStage.status==='MATCH'&&restore.status==='MATCH';
  return report(reviewScope,clear?'CLEAR':'REVIEW',checks);
 }catch{return report(reviewScope,'INVALID_INPUT');}
}

// Room exports and owner lists are restricted data. Never create one inside the
// public checkout, where it could be committed by mistake.
export function writeRestrictedFile(file,text){
 const inside=relative(resolve(fileURLToPath(new URL('..',import.meta.url))),resolve(file));
 if(!inside||!(inside==='..'||inside.startsWith('..'+sep)||isAbsolute(inside)))throw Error('inside-checkout');
 writeFileSync(file,text,{encoding:'utf8',flag:'wx',mode:0o600});
}
function readLocalJson(file){
 const info=statSync(file);if(!info.isFile()||info.size>MAX_BYTES)throw Error('invalid-input');
 const bytes=readFileSync(file);if(bytes.length>MAX_BYTES)throw Error('invalid-input');
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [flag,...files]=process.argv.slice(2);
 let result=report(['--preflight','--preflight-export'].includes(flag)?preflightScope:flag==='--owner-template'?ownerScope:reviewScope,'INVALID_INPUT');
 try{
  if(flag==='--preflight'&&(files.length===1||files.length===2))result=reviewNativeLoginPreflight(...files.map(readLocalJson));
  else if(flag==='--preflight-export'&&files.length===2){
   // The JSON that the Firebase console exports for rooms/<room>. It proves
   // nothing about the other branches, so it is a first look, not a backup.
   const [roomId,exported]=files;
   result=reviewNativeLoginPreflight({roomId,...Object.fromEntries(Object.keys(snapshotBranches).map(key=>[key,null])),room:readLocalJson(exported)});
  }else if(flag==='--owner-template'&&files.length===2){
   const snapshot=readLocalJson(files[0]);
   if(verifyNativeLoginBackupRestore({backup:snapshot,restored:snapshot}).status!=='MATCH')throw Error('invalid-input');
   // Every row needs a decision: the empty uid is refused until the operator
   // enters the verified UID, or null for a person without an account.
   const rows=legacyPrivateOwners(snapshot.room).map(displayName=>({displayName,uid:''}));
   writeRestrictedFile(files[1],JSON.stringify(rows,null,1)+'\n');
   result=report(ownerScope,'CLEAR',{owners:{total:rows.length,roster:new Set(snapshot.room.meta.users).size}});
  }else if(flag==='--verify'&&files.length===4){
   const [before,staged,restored,mappings]=files.map(readLocalJson);
   result=reviewNativeLoginMigration({before,staged,restored,mappings});
  }
 }catch{/* Fixed aggregate output only; do not print input paths or values. */}
 process.stdout.write(JSON.stringify(result,null,2)+'\n');process.exitCode=result.status==='CLEAR'?0:2;
}
