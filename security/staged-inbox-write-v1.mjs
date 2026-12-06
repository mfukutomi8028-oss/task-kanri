// Private inbox state and archive transfer share one trusted room transaction.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,resolvePersonalWriteScope} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {validInboxStateIntentV1,projectInboxStateV1} from './inbox-state-v1.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
export function planPersonalInboxWriteV1(room,intent,trusted){
  try{
    if(!validInboxStateIntentV1(intent)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!stamp(trusted.now)||trusted.now===0)return deny('invalid-intent');
    const {uid,roomId,now}=trusted,{inboxId,expectedRevision,requestId,read,archived}=intent;
    if(!record(room)||scanStagedRoom(room).status!=='ok')return deny('room-unavailable');
    const scope=resolvePersonalWriteScope(room,uid,'inbox','inboxWrites','deletedInbox');
    if(scope.action==='deny')return scope;
    const {person,records:active,personal,operations,allWrites,writes}=scope;
    const archive=own(person,'inboxArchive')?person.inboxArchive:{};
    if(!record(archive)||Object.keys(active).length>500||Object.keys(archive).length>500||Object.keys(active).some(id=>own(archive,id)))return deny('room-unavailable');
    const wasArchived=own(archive,inboxId),source=wasArchived?archive:active;
    if(!own(source,inboxId))return deny('stale-or-missing-notice');
    const before=source[inboxId],row=projectInboxStateV1(inboxId,before,trusted,wasArchived);
    if(!row)return deny('unreviewed-notice');
    const revision=expectedRevision+1,digest=hash(['inbox-state-v1',roomId,uid,inboxId,expectedRevision,read,archived]);
    if(own(writes,requestId)){
      const receipt=writes[requestId];
      if(!record(receipt)||Reflect.ownKeys(receipt).length!==6||receipt.digest!==digest||receipt.inboxId!==inboxId||receipt.revision!==revision||receipt.authorUid!==uid||!stamp(receipt.readAt)||!stamp(receipt.archivedAt)||(receipt.readAt>0)!==read||(receipt.archivedAt>0)!==archived||row.revision<revision)return deny('request-id-reused');
      if(row.revision===revision&&(before.readAt!==receipt.readAt||(before.inboxArchivedAt??0)!==receipt.archivedAt||wasArchived!==archived))return deny('request-id-reused');
      return {action:'replayed',inboxId,revision,room};
    }
    if(row.revision!==expectedRevision)return deny('stale-or-missing-notice');
    if(row.read===read&&wasArchived===archived)return deny('no-change');
    if(wasArchived!==archived&&Object.keys(archived?archive:active).length>=500)return deny('inbox-capacity');
    const readAt=read?(before.readAt||now):0,archivedAt=archived?(before.inboxArchivedAt||now):0;
    const after={...before,readAt,inboxStateRevision:revision};
    if(archived)after.inboxArchivedAt=archivedAt;else delete after.inboxArchivedAt;
    const nextActive={...active},nextArchive={...archive};
    delete nextActive[inboxId];delete nextArchive[inboxId];
    (archived?nextArchive:nextActive)[inboxId]=after;
    const nextPerson={...person};
    if(Object.keys(nextActive).length)nextPerson.inbox=nextActive;else delete nextPerson.inbox;
    if(Object.keys(nextArchive).length)nextPerson.inboxArchive=nextArchive;else delete nextPerson.inboxArchive;
    const next={...room,personal:{...personal,[uid]:nextPerson},operations:{...operations,inboxWrites:{...allWrites,[uid]:{...writes,[requestId]:{digest,inboxId,revision,authorUid:uid,readAt,archivedAt}}}}};
    if(scanStagedRoom(next).status!=='ok')return deny('room-capacity');
    return {action:'commit',inboxId,revision,room:next};
  }catch{return deny('invalid-room-or-intent');}
}
