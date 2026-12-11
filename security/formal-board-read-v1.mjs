import {projectTaskSortHintsV1} from './formal-task-sort-v1.mjs';
import {projectTaskLinkBoardV1} from './task-link-board-v1.mjs';
import {projectPersonalReminderRowV1,canSetPersonalReminderForTaskV1,isCompletedPersonalReminderTaskV1} from './personal-reminder-wire-v1.mjs';
import {projectTaskArchivesV1} from './task-archive-wire-v1.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
// Shared authenticated board-read projection. No HTTP runtime or Firebase initialization.
import {isDeepStrictEqual} from 'node:util';
import {projectTaskDetailFieldsV1} from './task-detail-fields-v1.mjs';
import {projectTaskCollectionsV1} from './task-collection-fields-v1.mjs';
import {projectTaskCommentPreviewV1} from './task-activity-v1.mjs';
import {projectInboxStateV1,projectInboxFeedV1} from './inbox-state-v1.mjs';
import {projectTaskStatusFields} from './staged-status-settings-contract.mjs';
import {appendRecurringTaskStartsV1} from './task-recurring-start-projection-v1.mjs';
import {projectOwnStatusSettings} from './legacy-status-settings.mjs';
import {isStickyNote,stickyPage,planMobileMove} from '../personal-sticky-core-v659.js';
import {projectStagedTaskLifecycleStatus,projectRoomRecurringEditorHintsV1} from './staged-task-lifecycle.mjs';
import {projectStagedScheduleEditor} from './staged-schedule-write.mjs';
import {projectBusinessMemoV1} from './business-memo-wire-v1.mjs';
import {validBoardConfigV1} from './board-config-wire-v1.mjs';
import {validTaskTemplatesV1} from './task-template-wire-v1.mjs';
import {orderedActivePersonalTodos,orderedPersonalTodoSegment,personalTodoJapanDay} from './staged-personal-todo-write.mjs';
const writeBodyLimit=16384;
const json=(code,body)=>({code,body});

// Reviewed shared and private collections, explicitly
// scoped to a freshly verified server-owned identity. Never read /rooms or
// a parent /personal node; never project unmigrated private ownership.
export const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
export const scopeKey=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
export const recordKey=value=>typeof value==='string'&&value.length>0&&Buffer.byteLength(value,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const validText=(value,limit)=>typeof value==='string'&&value.trim().length>0&&value.length<=limit;
export function boardScope(result){
  const s=result?.session;
  if(result?.status!=='bound'||!plain(s)||!scopeKey(s.uid)||!scopeKey(s.roomId)||!validText(s.displayName,64)||!['viewer','editor','admin'].includes(s.role)||s.canWriteShared!==(s.role!=='viewer'))return null;
  return {uid:s.uid,roomId:s.roomId,displayName:s.displayName,role:s.role,canWriteShared:s.canWriteShared};
}
function projectRows(value,project,limit=500){
  if(value===null)return [];
  if(!plain(value))throw Error('Invalid collection');
  const entries=Object.entries(value);
  if(entries.length>limit)throw Error('Preview limit exceeded');
  return entries.map(([id,item])=>{
    if(!recordKey(id)||!plain(item)||(item.id!==undefined&&item.id!==id))throw Error('Invalid record');
    return project(id,item);
  });
}
// Only canonical, representable notes advertise editing data. Keep the
// existing text-only view for legacy or unsupported metadata rather than
// normalizing it destructively. This projection is not write authority.
function projectStickyEditor(item){
  const groups=['content','appearance','layout','mobile'];
  if(!isStickyNote(item)||!groups.every(key=>plain(item[key])&&item[key].revision<Number.MAX_SAFE_INTEGER-1))return null;
  const {content,appearance,layout,mobile}=item;
  let formatRuns=[];
  if(Object.hasOwn(content,'format')&&content.format!==null){
    const format=content.format;
    if(!plain(format)||Object.keys(format).length!==2||format.revision!==content.revision||!Array.isArray(format.runs))return null;
    formatRuns=globalThis.WorkBoardNoteTextFormatV671.read(content.text,{text:content.text,runs:format.runs});
    if(!isDeepStrictEqual(formatRuns,format.runs))return null;
  }
  const {x,y,width,height,zIndex}=layout;
  return {revisions:Object.fromEntries(groups.map(key=>[key,item[key].revision])),formatRuns,color:appearance.color,
    layout:{x,y,width,height,zIndex,page:stickyPage(item)},mobileOrder:mobile.order};
}
export const deniedAuthority=result=>result?.status==='unauthenticated'?json(401,{status:'unauthenticated'}):result?.status==='unavailable'?json(503,{status:'unavailable'}):json(403,{status:'forbidden'});
// Read exactly one private leaf, from the verified session only. This is
// not a shared board read, migration fallback, or write permission.
export async function readFormalStatusSettings(authorizationHeader,inspect,readCollection){
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(typeof readCollection!=='function')return json(503,{status:'unavailable'});
  const raw=await readCollection('roomsV2/'+scope.roomId+'/personal/'+scope.uid+'/statusSettings',scope);
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  const settings=projectOwnStatusSettings(raw,scope.uid);
  if(settings===undefined)return json(503,{status:'unavailable'});
  return json(200,{status:'ok',scope,settings});
}
export async function readFormalInboxFeed(authorizationHeader,inspect,readOwnInboxSnapshot){
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(typeof readOwnInboxSnapshot!=='function')return json(503,{status:'unavailable'});
  const feed=projectInboxFeedV1(await readOwnInboxSnapshot(scope),scope);
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  return feed?json(200,{status:'ok',scope,feed}):json(503,{status:'unavailable'});
}
export async function readFormalBoard(authorizationHeader,inspect,readCollection,now,knowledgeAvailable=false,taskDetailsAvailable=false,readOwnInboxSnapshot,readBoardConfig,readTaskTemplates,readRecurrenceSnapshot,readArchiveSnapshot,reminderAvailable=false,readTaskLinkSnapshot,taskSortAvailable=false){
  if(typeof readCollection!=='function')return json(503,{status:'unavailable'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  const base='roomsV2/'+scope.roomId;
  const personal=base+'/personal/'+scope.uid;
  const ownInbox=taskDetailsAvailable===true&&typeof readOwnInboxSnapshot==='function'?Promise.resolve().then(()=>readOwnInboxSnapshot(scope)):null;
  const [rawTasks,rawTodos,rawSchedules,rawKnowledge,rawMemos,rawStarts,rawSticky,rawInbox,rawReminders,rawInboxArchive,config,taskTemplates]=await Promise.all([
    readCollection(base+'/shared/tasks',scope),readCollection(personal+'/todos',scope),
    readCollection(base+'/shared/schedules',scope),readCollection(base+'/shared/knowledge',scope),
    readCollection(base+'/shared/businessMemos',scope),readCollection(base+'/shared/taskStarts',scope),
    readCollection(personal+'/stickyNotes',scope),ownInbox?ownInbox.then(person=>person?.inbox??null):readCollection(personal+'/inbox',scope),readCollection(personal+'/reminders',scope),
    taskDetailsAvailable===true?(ownInbox?ownInbox.then(person=>person?.inboxArchive??null):readCollection(personal+'/inboxArchive',scope)):null,
    taskDetailsAvailable===true&&scope.role==='admin'&&scope.canWriteShared&&typeof readBoardConfig==='function'?Promise.resolve().then(()=>readBoardConfig(scope)).catch(()=>null):null,
    taskDetailsAvailable===true&&scope.canWriteShared&&typeof readTaskTemplates==='function'?Promise.resolve().then(()=>readTaskTemplates(scope)).catch(()=>null):null
  ]);
  const titled=(id,item)=>{
    if(!validText(item.title,512))throw Error('Invalid shared title');
    return {id,title:item.title};
  };
  const editableRevision=item=>{
    if(!Number.isSafeInteger(item.revision)||item.revision<0||item.revision>=Number.MAX_SAFE_INTEGER)throw Error('Invalid record revision');
    return item.revision;
  };
  const optionalText=(item,key,limit)=>{
    if(!Object.hasOwn(item,key))return '';
    if(typeof item[key]!=='string'||item[key].length>limit)throw Error('Invalid editable text');
    return item[key];
  };
  // Only an explicitly enabled writer may read the additional bounded
  // server-side proof snapshot. Stale/missing evidence hides controls, not
  // the ordinary board. The final authorization disclosure fence remains.
  let recurrenceHints=null,taskArchives=null,archiveSnapshot=null;
  // When archive support is explicitly enabled, read a bounded authoritative
  // room snapshot once, compare the scoped tasks, and disclose only the
  // reviewed shared sidecar rows. Never silently show archives as active.
  if(typeof readArchiveSnapshot==='function'){
    archiveSnapshot=await readArchiveSnapshot(scope);
    if(!plain(archiveSnapshot)||scanStagedRoom(archiveSnapshot).status!=='ok'||!isDeepStrictEqual(archiveSnapshot.shared?.tasks??{},rawTasks??{}))return json(503,{status:'unavailable'});
    taskArchives=projectTaskArchivesV1(rawTasks??{},archiveSnapshot.internal?.workflowV152Rest);
    if(!taskArchives)return json(503,{status:'unavailable'});
  }
  // Only the reviewed shared graph is projected, never raw room or sidecar data.
  // Unavailable relationship evidence disables the candidate controls, but
  // must not hide unrelated work or be misrepresented as an empty graph.
  let taskLinks,linkSnapshot=null;
  if(typeof readTaskLinkSnapshot==='function'){
    taskLinks=null;
    try{
      const candidate=archiveSnapshot??await readTaskLinkSnapshot(scope);
      if(plain(candidate)&&scanStagedRoom(candidate).status==='ok'&&isDeepStrictEqual(candidate.shared?.tasks??{},rawTasks??{})){
        linkSnapshot=candidate;taskLinks=projectTaskLinkBoardV1(candidate);
      }
    }catch{/* Keep the rest of the scoped board available. */}
  }
  if(taskDetailsAvailable===true&&scope.canWriteShared&&typeof readRecurrenceSnapshot==='function'){
    try{recurrenceHints=projectRoomRecurringEditorHintsV1(archiveSnapshot??linkSnapshot??await readRecurrenceSnapshot(scope),scope,rawTasks);}catch{/* No editor capability without evidence. */}
  }
  const tasks=projectRows(rawTasks,(id,item)=>{
    const row={...titled(id,item),description:optionalText(item,'description',2000),revision:editableRevision(item)};
    const lifecycleStatus=projectStagedTaskLifecycleStatus(item,id,rawTasks,{includeCustom:true});
    const details=taskDetailsAvailable===true&&scope.canWriteShared&&lifecycleStatus!==null?projectTaskDetailFieldsV1(item):null;
    const collections=details?projectTaskCollectionsV1(item):null;
    const commentPreview=taskDetailsAvailable===true&&lifecycleStatus!==null?projectTaskCommentPreviewV1(item,scope.canWriteShared):null;
    return {...row,...projectTaskStatusFields(item.status,lifecycleStatus),...(details?{details}:{}),...(collections?{collections}:{}),...(commentPreview?{commentPreview}:{}),...(recurrenceHints?.has(id)?{recurrenceEditor:recurrenceHints.get(id)}:{})};
  });
  const taskSortHints=taskSortAvailable===true?projectTaskSortHintsV1(rawTasks??{}):undefined;
  const knowledge=projectRows(rawKnowledge,titled);
  const businessMemos=projectRows(rawMemos,(id,item)=>taskDetailsAvailable===true?projectBusinessMemoV1(item,id)??titled(id,item):titled(id,item));
  const validDateTime=value=>validText(value,64)&&Number.isFinite(Date.parse(value));
  const schedules=projectRows(rawSchedules,(id,item)=>{
    if(!validDateTime(item.startAt)||!validDateTime(item.endAt))throw Error('Invalid schedule time');
    const row={...titled(id,item),startAt:item.startAt,endAt:item.endAt};
    const editor=scope.canWriteShared?projectStagedScheduleEditor(item,id,rawTasks):null;
    return editor?{...row,editor}:row;
  });
  const explicitTaskStarts=projectRows(rawStarts,(id,item)=>{
    const date=item.date;
    // A stored empty string explicitly overrides a recurrence-derived date.
    // Keep that value, and reject impossible dates rather than normalizing them.
    if(typeof date!=='string'||(date!==''&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)))throw Error('Invalid task start date');
    return {id,date};
  });
  const taskStarts=taskDetailsAvailable===true?appendRecurringTaskStartsV1(explicitTaskStarts,Object.values(rawTasks??{})):explicitTaskStarts;
  if(!taskStarts)throw Error('Task start projection exceeds capacity');
  let todos=projectRows(rawTodos,(id,item)=>{
    if(item.id!==id||item.ownerUid!==scope.uid||!validText(item.text,100)||typeof item.completed!=='boolean')throw Error('Invalid private record');
    return {id,text:item.text,completed:item.completed,memo:optionalText(item,'memo',1000),revision:editableRevision(item)};
  });
  // Do not disclose raw ranks, timestamps, or ownership. Incomplete records
  // are ordered exactly as the trusted writer sees them; unsupported legacy
  // ordering stays visible but cannot advertise the staged reorder action.
  const active=orderedActivePersonalTodos(rawTodos??{},scope.uid);
  const time=now(),day=personalTodoJapanDay(time);
  const today=orderedPersonalTodoSegment(rawTodos??{},scope.uid,'completed-today',time);
  // Bound the largest possible command for each independently movable segment.
  // Do not disclose ranks, ownership, or raw completion timestamps.
  function reorderHints(rows,extra={}){
    if(!rows||rows.length<2||!rows.every(row=>row.revision<Number.MAX_SAFE_INTEGER-1))return {move:false,drop:false};
    const baseline=rows.map(row=>[row.id,row.revision]);
    const largestId=rows.reduce((largest,row)=>Buffer.byteLength(JSON.stringify(row.id))>Buffer.byteLength(JSON.stringify(largest))?row.id:largest,'');
    const largestCommand={kind:'reorder',requestId:'x'.repeat(80),todoId:largestId,expectedRevision:Number.MAX_SAFE_INTEGER-1,direction:'down',baseline,...extra};
    const move=Buffer.byteLength(JSON.stringify(largestCommand),'utf8')<=writeBodyLimit;
    const {direction,...placement}=largestCommand;
    const drop=move&&Buffer.byteLength(JSON.stringify({...placement,targetId:largestId,after:false}),'utf8')<=writeBodyLimit;
    return {move,drop};
  }
  const activeHints=reorderHints(active),completedHints=reorderHints(today,{segment:'completed-today',day});
  if(active||today){
    const projected=new Map(todos.map(row=>[row.id,row]));
    const activeRows=active?active.map(row=>projected.get(row.id)):todos.filter(row=>!row.completed);
    const todayIds=new Set(today?.map(row=>row.id)??[]);
    const todayRows=(today??[]).map(row=>completedHints.move?{...projected.get(row.id),completedToday:true}:projected.get(row.id));
    todos=[...activeRows,...todayRows,...todos.filter(row=>row.completed&&!todayIds.has(row.id))];
  }
  const todoReorderAvailable=activeHints.move,todoDropAvailable=activeHints.drop;
  // Sticky records explicitly identify their owner and room. The older inbox
  // and reminder schemas derive ownership from the server-migrated UID leaf;
  // reject conflicting ownership metadata when present, never infer from names.
  const checkPrivate=item=>{
    if((Object.hasOwn(item,'ownerUid')&&item.ownerUid!==scope.uid)||
       (Object.hasOwn(item,'roomId')&&item.roomId!==scope.roomId))throw Error('Invalid private owner');
  };
  const stickyNotes=projectRows(rawSticky,(id,item)=>{
    if(item.schemaVersion!==1||item.id!==id||item.ownerUid!==scope.uid||item.roomId!==scope.roomId||
      !plain(item.content)||typeof item.content.text!=='string'||item.content.text.length>2000)throw Error('Invalid sticky projection');
    const editor=projectStickyEditor(item);
    return {id,text:item.content.text,...(editor?{editor}:{})};
  },200);
  // Derive movement hints and display order from the canonical mobile planner.
  // Unknown/unmigrated records must not enable a potentially ambiguous move.
  const stickyEntries=Object.entries(rawSticky??{});
  let stickyCanvasOrder;
  if(stickyEntries.every(([id,note])=>isStickyNote(note)&&note.id===id&&note.ownerUid===scope.uid&&note.roomId===scope.roomId)){
    const records=stickyEntries.map(([,note])=>note);
    const byId=new Map(records.map(note=>[note.id,note]));
    // Give the existing canvas the exact creation-order tie break, not raw
    // timestamps. Never advertise a partially representable editable canvas.
    if(stickyNotes.every(row=>row.editor))stickyCanvasOrder=records.slice()
      .sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id)).map(note=>note.id);
    stickyNotes.sort((a,b)=>{
      const left=byId.get(a.id),right=byId.get(b.id);
      return stickyPage(left)-stickyPage(right)||left.mobile.order-right.mobile.order||left.createdAt-right.createdAt||left.id.localeCompare(right.id);
    });
    for(const row of stickyNotes){
      if(!row.editor)continue;
      const moves=['up','down'].filter(direction=>planMobileMove(records,row.id,direction));
      if(moves.length)row.mobileMoves=moves;
    }
  }
  const inbox=projectRows(rawInbox,(id,item)=>{
    checkPrivate(item);
    if(!recordKey(item.taskId)||!validText(item.title,120)||!Number.isSafeInteger(item.readAt)||item.readAt<0)throw Error('Invalid notification');
    const basic={id,taskId:item.taskId,title:item.title,read:item.readAt>0};
    return taskDetailsAvailable===true?projectInboxStateV1(id,item,scope,false)??basic:basic;
  });
  const inboxArchive=taskDetailsAvailable===true?projectRows(rawInboxArchive,(id,item)=>{
    const row=projectInboxStateV1(id,item,scope,true);if(!row)throw Error('Invalid archived notification');return row;
  }):null;
  if(inboxArchive&&inboxArchive.some(row=>inbox.some(active=>active.id===row.id)))throw Error('Inconsistent notification locations');
  const reminders=projectRows(rawReminders,(id,item)=>{
    checkPrivate(item);
    if(!Number.isSafeInteger(item.at)||item.at<=0||!Number.isFinite(new Date(item.at).getTime())||
      typeof item.note!=='string'||item.note.length>240)throw Error('Invalid reminder');
    if(reminderAvailable!==true)return {id,at:item.at,note:item.note};
    const row=projectPersonalReminderRowV1(item,id,scope,true);
    if(!row)throw Error('Invalid reminder projection');
    return row;
  });
  const personalReminderTaskIds=reminderAvailable===true?Object.entries(rawTasks??{}).filter(([id,item])=>canSetPersonalReminderForTaskV1(item,id)).map(([id])=>id):null;
  const personalReminderCompletedTaskIds=reminderAvailable===true?Object.entries(rawTasks??{}).filter(([id,item])=>isCompletedPersonalReminderTaskV1(item,id)).map(([id])=>id):null;
  // Re-read authorization after protected reads. This is a disclosure fence,
  // not a transactional lock or an alternative to server-side Rules.
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  return json(200,{status:'ok',board:{...scope,tasks,todos,schedules,knowledge,businessMemos,taskStarts,stickyNotes,inbox,reminders,...(personalReminderTaskIds?{personalReminderTaskIds,personalReminderCompletedTaskIds}:{}),...(inboxArchive?{inboxArchive}:{}),...(knowledgeAvailable&&scope.canWriteShared?{knowledgePreviewAvailable:true}:{}),...(taskDetailsAvailable===true&&scope.canWriteShared?{taskCreationDetailsAvailable:true,businessMemoWriteAvailable:true}:{}),...(recurrenceHints?{taskRecurrenceAvailable:true}:{}),...(taskArchives?{taskArchives}:{}),...(taskLinks!==undefined?{taskLinks}:{}),...(taskSortHints!==undefined?{taskSortHints}:{}),...(scope.role==='admin'&&scope.canWriteShared&&validBoardConfigV1(config)?{boardConfig:config}:{}),...(scope.canWriteShared&&validTaskTemplatesV1(taskTemplates)?{taskTemplates}:{}),...(stickyCanvasOrder?{stickyCanvasOrder}:{}),...(todoReorderAvailable?{todoReorderAvailable:true}:{}),...(todoDropAvailable?{todoDropAvailable:true}:{}),...(completedHints.move?{todoCompletedReorderDay:day}:{}),...(completedHints.drop?{todoCompletedDropAvailable:true}:{})}});
}
