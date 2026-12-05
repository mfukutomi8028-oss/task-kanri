// Read-only inventory of known Classic/Origin localStorage KEY families.
// Accepts an explicit list, never a Storage object or stored values. No room
// or user inference, data export, credential access, persistence, or writer.
// A matching key can be a remote cache OR the only local copy of work data.
const families=Object.freeze({
  recordSources:{
    tasks:'system-task-tasks:',schedules:'system-task-schedules:',
    knowledge:'system-task-knowledge:',todos:'system-task-todos:',
    businessMemos:'system-business-memos:',taskStarts:'system-task-start-dates:',
    workflowV148:'work-board-workflow-v148:',workflowV152:'work-board-workflow-v152:',
    personalStickyNotes:'system-task-sticky-v659:'
  },
  settings:{
    roomName:'system-task-room-name:',users:'system-task-users:',
    userColors:'system-task-user-colors:',statuses:'system-task-statuses:',
    statusesByUser:'system-task-statuses-by-user:',categories:'system-task-categories:',
    taskTemplates:'system-task-templates:',legacySavedFilters:'system-task-saved-filters:'
  },
  preferences:{
    taskLayout:'system-task-layout:',scheduleRange:'system-task-schedule-range:',
    scheduleDisplayMode:'system-task-schedule-display-mode:',scheduleAnchor:'system-task-schedule-anchor:',
    activityReadAt:'system-task-activity-read-at:',scheduleReminderSeen:'system-task-schedule-reminders:',
    favorites:'system-task-favorites:',timelineStart:'system-task-timeline-start:',
    timelineRange:'system-task-timeline-range:',stickyMemoChoice:'system-task-origin-memo-v660:',
    stickyFold:'system-task-origin-fold-v663:',stickyPage:'originStickyPageV660:',
    memoOrder:'workBoardMemoOrderV531:',todayPanelOrder:'workBoardTodayPanelOrderV531:',
    baseSort:'work-board-base-sort:'
  },
  selection:{selectedDisplayName:'systemTaskUser',selectedRoom:'systemTaskRoomId'},
  retiredIntents:{pendingMessagingLinks:'wb-messaging-pending-links-v1|'}
});
const unavailable=()=>({result:'NO_GO',scope:'device-key-inventory',keysVerified:false,reason:'invalid-key-list'});
export function auditLegacyBrowserStorageKeys(keys){
  try{
    if(!Array.isArray(keys)||keys.length>10000||Reflect.ownKeys(keys).length!==keys.length+1)return unavailable();
    const totals={recordSources:0,settings:0,preferences:0,selection:0,retiredIntents:0,unclassified:0};
    const counts=Object.fromEntries(Object.values(families).flatMap(group=>Object.keys(group).map(key=>[key,0])));
    const seen=new Set();let bytes=0;
    for(let i=0;i<keys.length;i++){
      const p=Object.getOwnPropertyDescriptor(keys,String(i));
      if(!p||!Object.hasOwn(p,'value')||typeof p.value!=='string'||!p.value.length||p.value.length>4096||seen.has(p.value))return unavailable();
      const key=p.value;bytes+=Buffer.byteLength(key,'utf8');if(bytes>1048576)return unavailable();seen.add(key);
      let found=false;
      for(const [group,patterns] of Object.entries(families)){
        for(const [name,pattern] of Object.entries(patterns)){
          if(group==='selection'?key===pattern:key.startsWith(pattern)&&key.length>pattern.length){
            counts[name]++;totals[group]++;found=true;break;
          }
        }
        if(found)break;
      }
      if(!found)totals.unclassified++;
    }
    // Even a known empty list is only a key-list observation. It does not
    // prove that every browser/profile/origin or offline client was inventoried.
    return {result:'NO_GO',scope:'device-key-inventory',keysVerified:true,totalKeys:keys.length,
      totals,families:counts,valuesInspected:false,ownershipVerified:false,requiresDeviceReconciliation:true};
  }catch{return unavailable();}
}
