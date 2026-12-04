// Ver.582 synthetic, invented records only. No real patient, staff or task data.
// Every UID has todos/inbox/reminders so that RTDB can persist all draft maps.
// Fields deliberately include recurrence, history, attachments metadata, colors,
// scheduled task relations, archive/tombstone and unknown extension properties.
export const syntheticRoomV582 = () => ({
  tasks:{
    taskA:{id:'taskA',title:'架空の月次点検',description:'テストのみ',
      revision:0,status:'進行中',assignee:'職員A',dueDate:'2026-11-25',
      checklist:[{title:'架空の確認',done:false}],
      comments:[{author:'職員B',content:'ダミーコメント'}],
      history:[{operation:'created',at:1750000000}],
      tags:['確認','テスト'],recurrenceRule:{type:'monthly',day:25,interval:1},
      nextRecurringTaskId:'taskB',knowledgeId:'knowledgeA',
      attachments:[{id:'fakeImage',mime:'image/png',name:'sample.png'}],
      futureField:{nested:{preserve:'そのまま'}}},
    taskB:{id:'taskB',title:'翌月の架空点検',revision:1,
      recurringParentId:'taskA',completed:false}
  },
  todos:{
    todoA:{id:'todoA',owner:'職員A',text:'架空のToDo A',memo:'未完了メモ',
      revision:0,completed:false,order:2,createdAt:1710000000},
    todoB:{id:'todoB',owner:'職員B',text:'架空のToDo B',memo:'ダミーメモ',
      revision:1,completed:true,order:0,createdAt:1710000010}
  },
  schedules:{
    scheduleA:{id:'scheduleA',revision:0,relatedTaskId:'taskA',
      date:'2026-11-25',time:'14:00',memo:'架空の予定',
      recurrence:{type:'monthly',interval:1,until:'2027-01-25'},
      unknownScheduleExtension:{flag:true}}
  },
  knowledge:{
    knowledgeA:{id:'knowledgeA',taskId:'taskA',body:'架空の情報'}
  },
  businessMemos:{
    memoA:{id:'memoA',createdBy:'職員A',body:'架空の業務メモ',
      paperColor:'#f7c9d7',pinned:true,sortOrder:5,updatedAt:1760000000,
      arbitraryExtra:{category:'分類A'}},
    memoB:{id:'memoB',createdBy:'職員B',body:'別の架空メモ',
      paperColor:'#cce7ff',sortOrder:3,updatedAt:1760000010}
  },
  taskStarts:{taskA:{startAt:1760000000},taskB:{startAt:1760000500}},
  workflowV148:{
    reminders:{
      '職員A':{taskA:{notifyAt:1761000000}},
      '職員B':{taskB:{notifyAt:1761000300}}
    },
    otherSettings:{custom:'残す設定'}
  },
  workflowV152:{
    inbox:{
      '職員A':{eventA:{taskId:'taskA',body:'架空の通知'}},
      '職員B':{eventB:{taskId:'taskB',body:'ダミー通知'}}
    },
    archives:{historical:{archivedAt:1760000000}},
    duplicates:{recordA:{targetId:'taskB'}},
    futureExtension:{retain:'unknown-field'}
  },
  meta:{
    migrationFixture:'v582-synthetic',
    users:['職員A','職員B'],
    settings:{colors:['青','紫'],options:{compact:true}}
  }
});
export const syntheticUidMapV582 = () => ({'職員A':'uidA','職員B':'uidB'});
export const syntheticEmulatorOptionsV582 = () => ({
  projectId:'demo-task-kanri-v568',
  targetRoomId:'demo-v582-target'
});

// Later Classic/Origin sticky storage uses encoded display-name partitions,
// not Auth UIDs. A third user has only sticky notes, and duplicate note IDs
// in different owner partitions must remain independent.
const stickySourceRoom='demo-v582-legacy';
const stickyNoteV582=(ownerUid,text,color)=>({
  schemaVersion:1,id:'noteShared',ownerUid,roomId:stickySourceRoom,
  createdAt:1795230000000,updatedAt:1795230000010,
  content:{text,revision:4,updatedAt:1795230000010,format:{revision:4,runs:[{start:0,end:2,flags:1}]}},
  appearance:{color,revision:2,updatedAt:1795230000002},
  layout:{x:52,y:84,width:360,height:240,zIndex:3,page:2,revision:7,updatedAt:1795230000007},
  mobile:{order:1024,revision:3,updatedAt:1795230000003},futureExtension:{preserve:'synthetic-extra'}
});
export function syntheticStickyRoomV582(){
  const source=syntheticRoomV582();source.meta.users.push('\u8077\u54e1C');
  source.personalStickyNotes={
    u_e881b7e593a141:{noteShared:stickyNoteV582('u_e881b7e593a141','\u91cd\u8981\u4e8b\u9805','mint')},
    u_e881b7e593a142:{noteShared:stickyNoteV582('u_e881b7e593a142','\u78ba\u8a8d\u4e8b\u9805','sky')},
    u_e881b7e593a143:{noteShared:stickyNoteV582('u_e881b7e593a143','\u500b\u4eba\u4ed8\u7b8b','peach')}
  };
  delete source.personalStickyNotes.u_e881b7e593a142.noteShared.layout.page;
  return source;
}
export const syntheticStickyUidMapV582=()=>({...syntheticUidMapV582(),'\u8077\u54e1C':'uidC'});

// Source-grounded variant: the earlier fixture deliberately contains invented
// incomplete shapes. These six collections use the actual current Classic
// save field names (app.js; work-features-v167; workspace-*-v54x).
// Both fixtures stay synthetic; neither describes a real room inventory.
export function syntheticCurrentSchemaRoomV582(){
  const r=syntheticRoomV582(),at=1795572000000;
  r.schedules.scheduleA={id:'scheduleA',title:'Synthetic current schedule',
    startAt:'2026-11-25T05:00:00.000Z',endAt:'2026-11-25T06:00:00.000Z',
    assignee:'\u8077\u54e1A',location:'Synthetic location',category:'\u305d\u306e\u4ed6',memo:'Synthetic schedule memo',relatedTaskId:'taskA',
    recurrenceSeriesId:'legacySeries',recurrenceDate:'2026-11-25',revision:3,createdAt:at,createdBy:'\u8077\u54e1A',updatedAt:at,updatedBy:'\u8077\u54e1A'};
  r.knowledge.knowledgeA={id:'knowledgeA',taskId:'taskA',title:'Synthetic current knowledge',summary:'Synthetic summary',symptom:'Synthetic symptom',action:'Synthetic action',checkpoint:'Synthetic checkpoint',author:'\u8077\u54e1A',revision:2,createdAt:at};
  for(const [id,title] of [['memoA','Synthetic current memo A'],['memoB','Synthetic current memo B']]){
    r.businessMemos[id]={id,title,body:'Synthetic memo body '+id,category:'\u5b9a\u578b\u60c5\u5831',tags:['synthetic'],pinned:id==='memoA',paperColor:'ivory',revision:2,createdAt:at,createdBy:'\u8077\u54e1A',updatedAt:at,updatedBy:'\u8077\u54e1A'};
  }
  r.taskStarts={taskA:{date:'2026-11-20',updatedAt:at,updatedBy:'\u8077\u54e1A',revision:2},taskB:{date:'',updatedAt:at,updatedBy:'\u8077\u54e1B',revision:1}};
  r.workflowV152.inbox={
    '\u8077\u54e1A':{eventA:{taskId:'taskA',type:'update',title:'Synthetic notice A',body:'Private synthetic body A',actor:'\u8077\u54e1B',createdAt:at,readAt:0}},
    '\u8077\u54e1B':{eventB:{taskId:'taskB',type:'update',title:'Synthetic notice B',body:'Private synthetic body B',actor:'\u8077\u54e1A',createdAt:at,readAt:at}}
  };
  r.workflowV148.reminders={
    '\u8077\u54e1A':{taskA:{at:1795575600000,note:'Synthetic reminder A',updatedAt:at}},
    '\u8077\u54e1B':{taskB:{at:1795579200000,note:'Synthetic reminder B',updatedAt:at}}
  };
  return r;
}

// Actual Classic nonrecurring normalization writes these inactive defaults.
// RTDB omits the empty selectedDates array. The old records have no formal
// creation receipt, and retain their original IDs and links.
export const syntheticOrdinaryRuleV582=()=>({interval:1,weekdays:[3],nth:'4',weekday:3,monthDay:25,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0});
export function syntheticOrdinaryMutationRoomV582(){
 const r=syntheticCurrentSchemaRoomV582();
 r.tasks.ordinaryLegacy={id:'ordinaryLegacy',title:'Synthetic ordinary task',description:'Keep original body',revision:0,status:'\u5bfe\u5fdc\u4e2d',recurrence:'none',recurrenceRule:syntheticOrdinaryRuleV582(),recurringParentId:'',nextRecurringTaskId:'',createdBy:'\u8077\u54e1A',createdAt:1795572000000,updatedBy:'\u8077\u54e1A',updatedAt:1795572000000,completedAt:0,completedMemo:'',knowledgeId:'',history:[{id:'oldActivity',author:'\u8077\u54e1A',text:'Original activity',createdAt:1795572000000}],futureExtension:{preserve:'original'}};
 r.schedules.ordinarySchedule={...r.schedules.scheduleA,id:'ordinarySchedule',title:'Synthetic ordinary schedule',recurrenceSeriesId:'',recurrenceDate:'',relatedTaskId:'ordinaryLegacy',revision:0};
 return r;
}
