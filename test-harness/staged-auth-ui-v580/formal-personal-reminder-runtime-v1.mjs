// One in-memory wakeup owner. The verified board remains the only data owner.
import {validPersonalReminderBoardV1,validPersonalReminderIntentV1,personalReminderAckV1} from '../../security/personal-reminder-wire-v1.mjs';
const day=86400000,japan=32400000;
const reminderKey=row=>JSON.stringify([row.id,row.at,row.updatedAt??null]);
const cleanupKey=item=>JSON.stringify([item.taskKey,item.expectedTaskRevision,item.expected.at,item.expected.note,item.expected.updatedAt]);
export function projectFormalReminderDayV1(board,now){
  if(!validPersonalReminderBoardV1(board)||!Array.isArray(board.personalReminderTaskIds)||!Number.isSafeInteger(now))return null;
  const activeIds=new Set(board.personalReminderTaskIds),completedIds=new Set(board.personalReminderCompletedTaskIds??[]),tasks=new Map(board.tasks.map(row=>[row.id,row]));
  const midnight=(Math.floor((now+japan)/day)+1)*day-japan;
  const active=board.reminders.filter(row=>activeIds.has(row.id)).map(row=>({...row,title:tasks.get(row.id)?.title??'',due:row.at<=now})).sort((a,b)=>a.at-b.at);
  const today=active.filter(row=>row.at<midnight),due=active.filter(row=>row.due);
  const cleanup=board.reminders.filter(row=>completedIds.has(row.id)&&Object.hasOwn(row,'updatedAt')).map(row=>({taskKey:row.id,expected:{at:row.at,note:row.note,updatedAt:row.updatedAt},expectedTaskRevision:tasks.get(row.id).revision}));
  const nextAt=active.length?Math.min(midnight,...active.filter(row=>!row.due).map(row=>row.at)):null;
  return {active,today,due,cleanup,nextAt};
}
const identity=scope=>JSON.stringify([scope.uid,scope.roomId,scope.role,scope.displayName,scope.canWriteShared]);
const sameContext=(a,b)=>Boolean(a&&b&&a.scope===b.scope&&a.board===b.board);
export function createFormalPersonalReminderRuntimeV1({now,setTimer,clearTimer,getContext,onView,onDue,onWake,onCleanup}){
  let timer=null,lease=0,scopeKey=null,seen=new WeakSet(),requested=new WeakSet(),announced=new Set(),attempted=new Set(),pendingWake=false,running=null;
  function cancel(){lease++;if(timer!==null){clearTimer(timer);timer=null;}}
  function suspend(){cancel();onView(null);}
  function reset(){suspend();scopeKey=null;seen=new WeakSet();requested=new WeakSet();announced.clear();attempted.clear();pendingWake=false;running=null;}
  function sync(){
    cancel();const ctx=getContext(),clock=now();
    if(!ctx||ctx.scope?.status!=='bound'||ctx.board?.uid!==ctx.scope.uid||ctx.board?.roomId!==ctx.scope.roomId){suspend();return;}
    const plan=projectFormalReminderDayV1(ctx.board,clock);if(!plan){suspend();return;}
    const key=identity(ctx.scope);if(scopeKey!==key){reset();scopeKey=key;}
    const fresh=!seen.has(ctx.board);seen.add(ctx.board);
    if(fresh){
      pendingWake=false;
      const keep=new Set(plan.active.map(reminderKey)),clean=new Set(plan.cleanup.map(cleanupKey));
      for(const id of announced)if(!keep.has(id))announced.delete(id);
      for(const id of attempted)if(!clean.has(id))attempted.delete(id);
    }
    onView(plan,ctx.canWork);
    const newlyDue=plan.due.filter(row=>!announced.has(reminderKey(row)));
    if(fresh&&newlyDue.length){for(const row of newlyDue)announced.add(reminderKey(row));onDue(newlyDue);}
    if(!fresh&&newlyDue.length)pendingWake=true;
    if(pendingWake&&ctx.canWork&&!running&&!requested.has(ctx.board)){
      pendingWake=false;requested.add(ctx.board);onWake();return;
    }
    if(plan.nextAt!==null){
      const ticket=lease;timer=setTimer(()=>{if(ticket!==lease)return;timer=null;pendingWake=true;sync();},Math.min(2147483647,Math.max(1,plan.nextAt-clock)));
    }
    const candidates=plan.cleanup.filter(item=>!attempted.has(cleanupKey(item)));
    if(!ctx.canWork||running||!candidates.length)return;
    const ticket={};running=ticket;
    const claim=item=>{
      const current=getContext(),id=cleanupKey(item);
      if(running!==ticket||!sameContext(ctx,current)||!current.canWork||!candidates.includes(item)||attempted.has(id))return false;
      attempted.add(id);return true;
    };
    let operation;try{operation=onCleanup(candidates,ctx,claim);}catch{operation=null;}
    Promise.resolve(operation).catch(()=>{}).finally(()=>{
      if(running!==ticket)return;running=null;
      const current=getContext();if(current&&(!sameContext(ctx,current)||pendingWake))sync();
    });
  }
  return Object.freeze({sync,suspend,reset});
}

// Use the same verified board transport as the manual editor. The runtime
// grants one claim per reviewed baseline; the host supplies a live scope fence.
export async function executeFormalReminderCleanupV1({items,ctx,claim,isCurrent,makeRequestId,writeBoard,onReconcile,onAuthorityLoss}){
  let dispatched=false;
  for(const item of items){
    if(!isCurrent())return;
    let requestId;try{requestId=makeRequestId();}catch{return;}
    const command={kind:'reminder-completed-clear',requestId,taskKey:item.taskKey,expected:item.expected,expectedTaskRevision:item.expectedTaskRevision};
    if(!validPersonalReminderIntentV1(command)||!isCurrent()||!claim(item))continue;
    dispatched=true;
    let result;try{result=await writeBoard(ctx.scope,'reminder-write',Object.freeze(command),isCurrent);}catch{result=null;}
    if(!isCurrent())return;
    if(['forbidden','unauthenticated'].includes(result?.status)){await onAuthorityLoss();return;}
    if(!personalReminderAckV1(command,result))break;
  }
  if(dispatched&&isCurrent())await onReconcile();
}
