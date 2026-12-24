// Synthetic copy of the shapes that the board before formal login writes and
// leaves behind (checked against its source, Ver.683). No real room content.
export const legacyFixtureNames={member:'検証太郎',colleague:'確認花子',former:'退職次郎'};
export const legacyFixturePeople={member:'p_'+'1'.repeat(32),colleague:'p_'+'2'.repeat(32)};
const done='完了',stickyOwner=name=>'u_'+Buffer.from(name,'utf8').toString('hex');

export function legacyRoomSnapshot({roomId,today='2026-12-24'}){
 const {member,colleague,former}=legacyFixtureNames,{member:p1,colleague:p2}=legacyFixturePeople;
 const at=offset=>new Date(Date.parse(today+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
 const task=(id,extra={})=>({id,title:'合成 '+id,description:'',requester:'',assignee:member,status:'未着手',priority:'中',category:'IT',tags:['合成'],dueDate:'',dueTime:'',pinned:false,
  revision:2,createdAt:10,updatedAt:20,createdBy:member,updatedBy:member,completedAt:0,completedMemo:'',recurrence:'none',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:'',duplicateOf:'',...extra});
 // A daily series of three. The middle occurrence was deleted alone, which
 // left its neighbours' links and its start, relation and archive rows.
 const first='series-first',gone='rec-'+first+'-'+at(-1),last='rec-'+first+'-'+at(0);
 const weekday=new Date(at(-2)+'T00:00:00Z').getUTCDay();
 const rule={interval:1,weekdays:[weekday],nth:'1',weekday,monthDay:Number(at(-2).slice(-2)),anchorDate:at(-2),occurrenceDate:at(-2),seriesId:first,endMode:'count',count:3,endDate:'',generatedCount:1};
 const tasks={
  [first]:task(first,{status:done,completedAt:20,recurrence:'daily',dueDate:at(-2),recurrenceRule:rule,nextRecurringTaskId:gone}),
  [last]:task(last,{recurrence:'daily',dueDate:at(0),recurrenceRule:{...rule,occurrenceDate:at(0),generatedCount:3},recurringParentId:gone,operationId:last}),
  open:task('open',{dueDate:at(1),knowledgeId:'guide'}),peer:task('peer',{assignee:colleague}),
  archived:task('archived',{status:done,completedAt:20}),
  copy:task('copy',{status:done,completedAt:20,duplicateOf:'open'})
 };
 const schedule=(id,extra)=>({id,title:'合成予定 '+id,startAt:at(1)+'T01:00:00.000Z',endAt:at(1)+'T02:00:00.000Z',assignee:member,category:'IT',location:'',memo:'',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:'',revision:1,createdAt:10,updatedAt:20,createdBy:member,updatedBy:member,...extra});
 const todo=(id,owner,extra={})=>({id,owner,text:'合成ToDo '+id,memo:'',completed:false,completedAt:0,order:1,revision:1,createdAt:10,updatedAt:20,...extra});
 const part={revision:1,updatedAt:20};
 const sticky=(id,owner)=>({schemaVersion:1,id,ownerUid:stickyOwner(owner),roomId,createdAt:10,updatedAt:20,content:{...part,text:'合成付箋 '+id},appearance:{...part,color:'mint'},layout:{...part,x:20,y:20,width:260,height:200,zIndex:1},mobile:{...part,order:0}});
 const early=todo('early',member,{order:2});delete early.memo;delete early.revision;
 const room={
  meta:{users:[member,colleague],categories:['IT','総務'],userColors:{[member]:'#123456'},roomName:'合成ルーム',usersUpdatedAt:20,categoriesUpdatedAt:20,
   statusesByUser:{[member]:['未着手','返信待ち',done],[former]:['未着手',done]},statuses:['未着手',done],statusesUpdatedAt:20,_revisions:{users:3,categories:2,statusesByUser:4,statuses:4,statusesUpdatedAt:4}},
  tasks,
  taskStarts:{[last]:{date:at(-1),revision:1,updatedAt:20,updatedBy:member},[gone]:{date:at(-1),revision:2,updatedAt:20,updatedBy:member}},
  schedules:{single:schedule('single',{relatedTaskId:'open'}),s1:schedule('s1',{recurrenceSeriesId:'weekly-old',recurrenceDate:at(1)}),s2:schedule('s2',{startAt:at(8)+'T01:00:00.000Z',endAt:at(8)+'T02:00:00.000Z',recurrenceSeriesId:'weekly-old',recurrenceDate:at(8)})},
  knowledge:{guide:{id:'guide',taskId:'open',title:'合成手順',summary:'',symptom:'',action:'確認',checkpoint:'',author:member,createdAt:10,revision:1}},
  businessMemos:{memo:{id:'memo',title:'合成メモ',body:'本文',category:'その他',pinned:false,paperColor:'ivory',revision:1,createdAt:10,updatedAt:20,createdBy:member,updatedBy:member}},
  todos:{mine:todo('mine',member),early,theirs:todo('theirs',colleague),left:todo('left',former)},
  personalStickyNotes:{[stickyOwner(member)]:{note:sticky('note',member)},[stickyOwner(former)]:{old:sticky('old',former)}},
  workflowV148:{dependencies:{open:{peer:true},[gone]:{peer:true}},relations:{open:{peer:true,[gone]:true},peer:{open:true},[gone]:{open:true}},
   reminders:{[member]:{open:{at:Date.parse(at(1)+'T00:00:00Z'),note:'合成リマインダー',updatedAt:20}},[former]:{open:{at:1000,note:'',updatedAt:20}}},
   savedViews:{'origin-検証太郎':{taskLayout:'list',columnSort:{key:'priority',direction:'desc'},updatedAt:20},shared:{taskLayout:'board',updatedAt:20}}},
  workflowV152:{archives:{archived:{archivedAt:20,archivedBy:member,reason:'manual'},copy:{archivedAt:20,archivedBy:member,reason:'duplicate'},[gone]:{archivedAt:20,archivedBy:member,reason:'manual'}},
   duplicates:{copy:{targetId:'open',mergedAt:20,mergedBy:member}},
   inbox:{[member]:{['mention_open_c1_'+member]:{taskId:'open',type:'mention',title:'合成 open',body:'確認をお願いします',actor:colleague,createdAt:20,readAt:0}}}}
 };
 const binding=(uid,personId,displayName)=>({uid,roomId,personId,displayName,approved:true,active:true});
 // Through JSON, like every real export: no object may occur twice.
 return JSON.parse(JSON.stringify({snapshot:{roomId,room,privateData:null,access:null,
   messagingAccess:{'anonymous-device':binding('anonymous-device',p1,member)},
   messagingRoster:{revision:2,people:{[p1]:{displayName:member},[p2]:{displayName:colleague}}},
   messagingContent:{syntheticHistory:{['self_'+p1]:{m1:{body:'合成メッセージ',senderPersonId:p1,createdAt:20}}}}},
  ids:{first,gone,last}}));
}
