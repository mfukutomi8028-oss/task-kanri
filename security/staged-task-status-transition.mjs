// Label policy for an already authorized shared-task mutation. This does not
// authenticate an actor, approve a recurrence operation, or write a record.
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {projectOwnStatusSettings} from './legacy-status-settings.mjs';
import {stagedTaskDefaultStatuses,validStagedTaskTransitionStatus,sameStagedTaskStatus} from './staged-status-settings-contract.mjs';

export function reviewStagedTaskStatusTransition(room,uid,beforeStatus,nextStatus){
  if(!validStagedTaskTransitionStatus(beforeStatus))return 'unreviewed-task';
  if(!validStagedTaskTransitionStatus(nextStatus))return 'invalid-intent';
  // A shared task may have a canonical label that is not in this actor's
  // list. Allow leaving that label, not assigning a peer's private option.
  if(!stagedTaskDefaultStatuses.includes(nextStatus)){
    const personal=room?.personal;
    if(!safeKey(uid)||!record(personal)||!own(personal,uid)||!record(personal[uid])||!own(personal[uid],'statusSettings'))return 'unreviewed-status';
    const ownSettings=projectOwnStatusSettings(personal[uid].statusSettings,uid);
    if(!ownSettings?.statuses.includes(nextStatus))return 'unreviewed-status';
  }
  if(sameStagedTaskStatus(beforeStatus,nextStatus))return 'no-change';
  return null;
}
