// Fixed routes for the explicitly enabled loopback emulator preview only.
import {createHash} from 'node:crypto';
import {projectTaskStatusFields} from './formal-task-status-label.mjs';
import {projectOwnStatusSettings} from '../../security/legacy-status-settings.mjs';
import {validPersonalStatusSettingsIntent,projectPersonalStatusSettingsWriteAck,statusSettingsWriteBodyLimit} from '../../security/staged-status-settings-contract.mjs';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {isStickyNote,stickyPage,planMobileMove} from '../../personal-sticky-core-v659.js';
import {projectStagedTaskLifecycleStatus,stagedTaskCreateKey,validStagedTaskLifecycleIntent,reviewStagedTaskDeletion,validStagedTaskDeletionV2Intent,reviewStagedTaskDeletionV2} from '../../security/staged-task-lifecycle.mjs';
import {stagedScheduleCreateKey,validStagedScheduleIntent,projectStagedScheduleEditor,projectStagedScheduleOptions,validStagedScheduleReviewIntent,reviewStagedScheduleIntent,reviewStagedScheduleDeletion} from '../../security/staged-schedule-write.mjs';
import {orderedActivePersonalTodos,orderedPersonalTodoSegment,personalTodoJapanDay} from '../../security/staged-personal-todo-write.mjs';
import {validStagedKnowledgeIntent} from '../../security/staged-knowledge-contract.mjs';
import {validStagedKnowledgeDetailIntent,projectStagedKnowledgeEditor} from '../../security/staged-knowledge-lifecycle.mjs';
import {validFormalMixedReviewIntent,projectFormalKnowledgeAck,projectFormalMixedDeleteAck} from './formal-knowledge-http-contract.mjs';
import {parseStagedSharedStatusRetirement} from '../../security/staged-shared-status-review.mjs';
import {validStagedSharedStatusWriteIntent} from '../../security/staged-shared-status-write.mjs';
const writeBodyLimit=16384;
// Knowledge text may exceed 16 KiB in UTF-8; retain the trusted service cap.
const knowledgeWriteBodyLimit=131072;
// Sticky content supports 512 formatting runs plus up to 2000 UTF-16 units.
// Keep the ordinary cap for all other commands; match the trusted sticky
// service's existing bounded parsed-command contract for this route only.
const stickyWriteBodyLimit=131072;
// Full bounded task form fields may exceed the ordinary 16 KiB UTF-8 cap.
// Use the existing trusted service cap only for the composite command.
const compositeWriteBodyLimit=131072;
const version='13.1.0';
const importMap=JSON.stringify({imports:{
  ['https://www.gstatic.com/firebasejs/'+version+'/firebase-app.js']:'/formal/vendor/firebase-app.js',
  '@firebase/app':'/formal/vendor/firebase-app.js'
}});
// Pin the exact stylesheet emitted by the reviewed Origin note editor.
// A changed stylesheet requires an explicit new digest, not unsafe-inline.
const noteEditorStyleHash='/k8e7r0BKy+EdT8g4zFuTrZRQolJ0fEfshAnZKVX2MU=';
const stickyCanvasStyleHash='GVopbDW/16yC5pm46djtIO2dcpcdtzztuCLBGflWJx4=';
const csp="default-src 'none'; script-src 'self' 'sha256-"+createHash('sha256').update(importMap).digest('base64')+"'; style-src 'self' 'sha256-"+noteEditorStyleHash+"' 'sha256-"+stickyCanvasStyleHash+"'; connect-src 'self' http://127.0.0.1:9099; form-action 'self'; frame-ancestors 'none'";
const baseHeaders={'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','content-security-policy':csp};
const assets=new Map([
  ['/formal/','index.html'],['/formal/style.css','style.css'],['/formal/formal-entry.mjs','formal-entry.mjs'],['/formal/formal-ui.mjs','formal-ui.mjs'],
  ['/formal/formal-task-status-label.mjs','formal-task-status-label.mjs'],
  ['/formal/formal-status-settings-reader.mjs','formal-status-settings-reader.mjs'],
  ['/formal/formal-status-settings-editor.mjs','formal-status-settings-editor.mjs'],
  ['/formal/formal-shared-status-retirement.mjs','formal-shared-status-retirement.mjs'],
  ['/formal/formal-board-transport.mjs','formal-board-transport.mjs'],
  ['/formal/formal-knowledge-editor.mjs','formal-knowledge-editor.mjs'],
  ['/formal/formal-schedule-time.mjs','formal-schedule-time.mjs'],
  ['/formal/formal-schedule-editor.mjs','formal-schedule-editor.mjs'],
  ['/note-text-format-v671.js','../../note-text-format-v671.js'],
  ['/origin-note-editor-v671.js','../../origin-note-editor-v671.js'],
  ['/origin-personal-sticky-v659.js','../../origin-personal-sticky-v659.js'],
  ['/formal/formal-sticky-canvas-adapter.mjs','formal-sticky-canvas-adapter.mjs'],
  ['/formal/vendor/firebase-app.js','../../node_modules/firebase/firebase-app.js'],['/formal/vendor/firebase-auth.js','../../node_modules/firebase/firebase-auth.js'],
  ['/security/staged-browser-account-session.mjs','../../security/staged-browser-account-session.mjs'],['/security/staged-status-settings-contract.mjs','../../security/staged-status-settings-contract.mjs']
]);
const response=(code,body,type='application/json; charset=utf-8')=>({code,body,headers:{...baseHeaders,'content-type':type}});
const json=(code,body)=>response(code,JSON.stringify(body));
const textAsset=name=>readFileSync(new URL(name,import.meta.url),'utf8');
// Reviewed shared and private collections, explicitly
// scoped to a freshly verified server-owned identity. Never read /rooms or
// a parent /personal node; never project unmigrated private ownership.
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const scopeKey=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const recordKey=value=>typeof value==='string'&&value.length>0&&Buffer.byteLength(value,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const validText=(value,limit)=>typeof value==='string'&&value.trim().length>0&&value.length<=limit;
function boardScope(result){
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
const deniedAuthority=result=>result?.status==='unauthenticated'?json(401,{status:'unauthenticated'}):result?.status==='unavailable'?json(503,{status:'unavailable'}):json(403,{status:'forbidden'});
// Read exactly one private leaf, from the verified session only. This is
// not a shared board read, migration fallback, or write permission.
async function readFormalStatusSettings(authorizationHeader,inspect,readCollection){
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(typeof readCollection!=='function')return json(503,{status:'unavailable'});
  const raw=await readCollection('roomsV2/'+scope.roomId+'/personal/'+scope.uid+'/statusSettings');
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  const settings=projectOwnStatusSettings(raw,scope.uid);
  if(settings===undefined)return json(503,{status:'unavailable'});
  return json(200,{status:'ok',scope,settings});
}
async function readFormalBoard(authorizationHeader,inspect,readCollection,now,knowledgeAvailable=false){
  if(typeof readCollection!=='function')return json(503,{status:'unavailable'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  const base='roomsV2/'+scope.roomId;
  const personal=base+'/personal/'+scope.uid;
  const [rawTasks,rawTodos,rawSchedules,rawKnowledge,rawMemos,rawStarts,rawSticky,rawInbox,rawReminders]=await Promise.all([
    readCollection(base+'/shared/tasks'),readCollection(personal+'/todos'),
    readCollection(base+'/shared/schedules'),readCollection(base+'/shared/knowledge'),
    readCollection(base+'/shared/businessMemos'),readCollection(base+'/shared/taskStarts'),
    readCollection(personal+'/stickyNotes'),readCollection(personal+'/inbox'),readCollection(personal+'/reminders')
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
  const tasks=projectRows(rawTasks,(id,item)=>{
    const row={...titled(id,item),description:optionalText(item,'description',2000),revision:editableRevision(item)};
    const lifecycleStatus=projectStagedTaskLifecycleStatus(item,id,rawTasks,{includeCustom:true});
    return {...row,...projectTaskStatusFields(item.status,lifecycleStatus)};
  });
  const knowledge=projectRows(rawKnowledge,titled);
  const businessMemos=projectRows(rawMemos,titled);
  const validDateTime=value=>validText(value,64)&&Number.isFinite(Date.parse(value));
  const schedules=projectRows(rawSchedules,(id,item)=>{
    if(!validDateTime(item.startAt)||!validDateTime(item.endAt))throw Error('Invalid schedule time');
    const row={...titled(id,item),startAt:item.startAt,endAt:item.endAt};
    const editor=scope.canWriteShared?projectStagedScheduleEditor(item,id,rawTasks):null;
    return editor?{...row,editor}:row;
  });
  const taskStarts=projectRows(rawStarts,(id,item)=>{
    const date=item.date;
    // A stored empty string explicitly overrides a recurrence-derived date.
    // Keep that value, and reject impossible dates rather than normalizing them.
    if(typeof date!=='string'||(date!==''&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)))throw Error('Invalid task start date');
    return {id,date};
  });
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
    return {id,taskId:item.taskId,title:item.title,read:item.readAt>0};
  });
  const reminders=projectRows(rawReminders,(id,item)=>{
    checkPrivate(item);
    if(!Number.isSafeInteger(item.at)||item.at<=0||!Number.isFinite(new Date(item.at).getTime())||
      typeof item.note!=='string'||item.note.length>240)throw Error('Invalid reminder');
    return {id,at:item.at,note:item.note};
  });
  // Re-read authorization after protected reads. This is a disclosure fence,
  // not a transactional lock or an alternative to server-side Rules.
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  return json(200,{status:'ok',board:{...scope,tasks,todos,schedules,knowledge,businessMemos,taskStarts,stickyNotes,inbox,reminders,...(knowledgeAvailable&&scope.canWriteShared?{knowledgePreviewAvailable:true}:{}),...(stickyCanvasOrder?{stickyCanvasOrder}:{}),...(todoReorderAvailable?{todoReorderAvailable:true}:{}),...(todoDropAvailable?{todoDropAvailable:true}:{}),...(completedHints.move?{todoCompletedReorderDay:day}:{}),...(completedHints.drop?{todoCompletedDropAvailable:true}:{})}});
}
// Only reviewed mutation contracts are reachable from the formal demo host.
// Their trusted handlers validate command fields, derive UID from the token,
// and recheck current authorization/revision in the room transaction itself.
const writePaths=new Set(['/formal/task-edit','/formal/todo-write','/formal/task-lifecycle','/formal/sticky-write','/formal/schedule-write','/formal/status-settings-write']);
const knowledgeWritePaths=new Set(['/formal/knowledge-write','/formal/task-delete-v2']);
const sharedStatusWritePath='/formal/shared-status-retirement';
const sharedStatusReviewPath='/formal/shared-status-review';
const uncertain=()=>json(503,{status:'indeterminate',retrySameRequestId:true});
const writeErrors=new Map([['invalid-request',400],['unauthenticated',401],['forbidden',403],['conflict',409],['unavailable',503]]);
async function readWriteIntent(contentType,bodyStream,limit=writeBodyLimit,expandedCommand){
  if(typeof contentType!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType)
    ||typeof bodyStream?.[Symbol.asyncIterator]!=='function')return null;
  try{
    const chunks=[];let size=0;
    // A Node IncomingMessage iterator can stop without destroying the socket
    // before the host has had a chance to send a rejection response.
    const input=typeof bodyStream.iterator==='function'?bodyStream.iterator({destroyOnReturn:false}):bodyStream;
    for await(const chunk of input){
      if(!(chunk instanceof Uint8Array))return null;
      size+=chunk.byteLength;if(size>limit)return null;
      chunks.push(Buffer.from(chunk));
    }
    const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
    return plain(value)&&(!expandedCommand||size<=writeBodyLimit||expandedCommand(value))?value:null;
  }catch{return null;}
}
// These read-only routes disclose only the reviewed option/conflict projection,
// never the full legacy metadata, identity map, private data or receipts.
// Bound the server-only candidate after retrieval. Never truncate a room:
// omitting a dependency could produce a false eligibility result.
function boundedDeletionRoom(room){
  if(!plain(room))return false;
  const limit=100000,byteLimit=2097152,stack=[room];let visited=0,bytes=0;
  while(stack.length){
    const value=stack.pop();if(++visited>limit)return false;
    if(typeof value==='string'){if(value.length>byteLimit)return false;bytes+=Buffer.byteLength(value,'utf8');}
    else if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))bytes+=8;
    else if(plain(value)||Array.isArray(value)){
      if(Array.isArray(value)&&value.length>limit)return false;
      for(const key in value){
        if(!Object.hasOwn(value,key))continue;
        if(visited+stack.length>=limit||key.length>byteLimit)return false;
        bytes+=Buffer.byteLength(key,'utf8')+8;if(bytes>byteLimit)return false;
        stack.push(value[key]);
      }
    }else return false;
    if(bytes>byteLimit)return false;
  }
  return true;
}
async function readFormalSchedule({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,readCollection,readScheduleSettings,readScheduleDeletionRoom}){
  const reviewing=pathname==='/formal/schedule-review';
  const deleting=pathname==='/formal/schedule-delete-review';
  const intent=(reviewing||deleting)&&hasBody?await readWriteIntent(contentType,bodyStream):null;
  if(reviewing&&!validStagedScheduleReviewIntent(intent)||deleting&&(!validStagedScheduleIntent(intent)||intent.kind!=='delete'))return json(400,{status:'invalid-request'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(!scope.canWriteShared)return json(403,{status:'forbidden'});
  let result;
  if(deleting){
    if(typeof readScheduleDeletionRoom!=='function')return json(503,{status:'unavailable'});
    const room=await readScheduleDeletionRoom(scope.roomId);
    if(!boundedDeletionRoom(room))return json(503,{status:'unavailable'});
    result=reviewStagedScheduleDeletion(room,intent,scope);
  }else{
    if(typeof readScheduleSettings!=='function'||(reviewing&&typeof readCollection!=='function'))return json(503,{status:'unavailable'});
    const meta=await readScheduleSettings(scope.roomId);
    const raw=reviewing?await readCollection('roomsV2/'+scope.roomId+'/shared/schedules'):null;
    // Only association-dependent reviews need an additional shared task read.
    // The path is derived from the verified scope, never the command's target.
    const needsTasks=reviewing&&(Object.hasOwn(intent,'relation')||
      intent.kind==='update'&&plain(raw)&&Object.hasOwn(raw,intent.scheduleId)&&
      typeof raw[intent.scheduleId]?.relatedTaskId==='string'&&raw[intent.scheduleId].relatedTaskId!=='');
    const tasks=needsTasks?await readCollection('roomsV2/'+scope.roomId+'/shared/tasks'):undefined;
    result=reviewing?reviewStagedScheduleIntent(raw===null?{}:raw,meta,intent,scope,tasks):projectStagedScheduleOptions(meta);
  }
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  if(deleting){
    if(result.status==='forbidden')return json(403,{status:'forbidden'});
    if(result.status==='conflict')return json(409,{status:'conflict'});
    if(result.status!=='eligible')return json(503,{status:'unavailable'});
    return json(200,{status:'ok',scope,review:{status:'eligible'}});
  }
  if(reviewing&&['unreviewed','conflict'].includes(result.status))return json(409,{status:result.status});
  return json(200,{status:'ok',scope,...(reviewing?{review:result}:{options:result})});
}
// A deletion review uses the existing fixed-room server adapter. The full
// snapshot remains server-side; only the bounded impact projection is returned.
async function readFormalTaskDeletion({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,readScheduleDeletionRoom,now}){
  const mixed=pathname==='/formal/task-delete-review-v2';
  const intent=hasBody?await readWriteIntent(contentType,bodyStream):null;
  if(mixed?!validFormalMixedReviewIntent(intent):(!validStagedTaskLifecycleIntent(intent)||intent.kind!=='delete'||Object.hasOwn(intent,'scheduleUnlinkApproval')))return json(400,{status:'invalid-request'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(!scope.canWriteShared)return json(403,{status:'forbidden'});
  if(typeof readScheduleDeletionRoom!=='function')return json(503,{status:'unavailable'});
  const room=await readScheduleDeletionRoom(scope.roomId);
  const result=mixed?reviewStagedTaskDeletionV2(room,intent,scope,now()):reviewStagedTaskDeletion(room,intent,scope);
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  if(result.status==='forbidden')return json(403,{status:'forbidden'});
  if(['conflict','unreviewed'].includes(result.status))return json(409,{status:result.status});
  if(result.status!=='eligible')return json(503,{status:'unavailable'});
  return json(200,{status:'ok',scope,review:result});
}
// The selected-task detail deliberately uses the fixed-room review reader,
// not the ordinary board's collection reads or any client-selected path.
async function readFormalKnowledgeDetail({authorizationHeader,hasBody,contentType,bodyStream},{inspect,readScheduleDeletionRoom}){
  const intent=hasBody?await readWriteIntent(contentType,bodyStream):null;
  if(!validStagedKnowledgeDetailIntent(intent))return json(400,{status:'invalid-request'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(!scope.canWriteShared)return json(403,{status:'forbidden'});
  if(typeof readScheduleDeletionRoom!=='function')return json(503,{status:'unavailable'});
  const room=await readScheduleDeletionRoom(scope.roomId),result=projectStagedKnowledgeEditor(room,intent,scope);
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  if(result.status==='forbidden')return json(403,{status:'forbidden'});
  if(['conflict','unreviewed'].includes(result.status))return json(409,{status:result.status});
  if(result.status!=='ok')return json(503,{status:'unavailable'});
  return json(200,{status:'ok',scope,detail:result.detail});
}
async function writeFormalBoard({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,writeTask,writeTodo,writeLifecycle,writeSticky,writeSchedule,writeKnowledge,writeMixedDeletion,writeStatusSettings,writeSharedStatus}){
  const edit=pathname==='/formal/task-edit',lifecycle=pathname==='/formal/task-lifecycle',task=edit||lifecycle;
  const sticky=pathname==='/formal/sticky-write',schedule=pathname==='/formal/schedule-write',settingsWrite=pathname==='/formal/status-settings-write';
  const knowledge=pathname==='/formal/knowledge-write',mixed=pathname==='/formal/task-delete-v2',sharedStatusWrite=pathname===sharedStatusWritePath;
  const writer=sharedStatusWrite?writeSharedStatus:settingsWrite?writeStatusSettings:knowledge?writeKnowledge:mixed?writeMixedDeletion:edit?writeTask:lifecycle?writeLifecycle:sticky?writeSticky:schedule?writeSchedule:writeTodo;
  if(typeof writer!=='function')return json(503,{status:'unavailable'});
  const intent=hasBody?await readWriteIntent(contentType,bodyStream,sharedStatusWrite?131072:settingsWrite?statusSettingsWriteBodyLimit:knowledge?knowledgeWriteBodyLimit:sticky?stickyWriteBodyLimit:lifecycle?compositeWriteBodyLimit:writeBodyLimit,
    lifecycle?value=>value.kind==='create-from-schedule':undefined):null;
  if(!intent||(settingsWrite&&!validPersonalStatusSettingsIntent(intent))||(sharedStatusWrite&&!validStagedSharedStatusWriteIntent(intent))||(lifecycle&&!validStagedTaskLifecycleIntent(intent))||(schedule&&!validStagedScheduleIntent(intent))||(knowledge&&!validStagedKnowledgeIntent(intent))||(mixed&&!validStagedTaskDeletionV2Intent(intent)))return json(400,{status:'invalid-request'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if((task||schedule||knowledge||mixed||sharedStatusWrite)&&!scope.canWriteShared)return json(403,{status:'forbidden'});
  // From invocation onward a thrown error can mean a lost post-commit ACK.
  // Never return a different request ID or imply that the mutation rolled back.
  try{
    const result=await writer({authorizationHeader,roomId:scope.roomId,intent});
    if(!plain(result))return uncertain();
    if(writeErrors.has(result.status))return json(writeErrors.get(result.status),{status:result.status});
    if(![edit?'updated':'applied','already-applied'].includes(result.status))return uncertain();
    if(knowledge||mixed||settingsWrite||sharedStatusWrite){
      const sharedAck=plain(result)&&Reflect.ownKeys(result).length===3&&
        ['status','requestId','count'].every(key=>Object.hasOwn(result,key))&&
        ['applied','already-applied'].includes(result.status)&&result.requestId===intent.requestId&&
        Number.isSafeInteger(result.count)&&result.count>=1&&result.count<=50
        ?{status:result.status,requestId:result.requestId,count:result.count}:null;
      const ack=sharedStatusWrite?sharedAck:settingsWrite?projectPersonalStatusSettingsWriteAck(intent,result):knowledge?projectFormalKnowledgeAck(intent,result,scope):projectFormalMixedDeleteAck(intent,result);
      if(!ack)return uncertain();
      const current=boardScope(await inspect(authorizationHeader));
      if(!current||Object.keys(scope).some(key=>scope[key]!==current[key]))return uncertain();
      return json(200,ack);
    }
    const key=sticky?'noteId':task?'taskKey':schedule?'scheduleId':'todoId',id=result[key];
    const composite=lifecycle&&intent.kind==='create-from-schedule';
    const creating=!edit&&intent.kind==='create';
    if(composite){
      const keys=['status','taskKey','revision','scheduleId','scheduleRevision'];
      if(Reflect.ownKeys(result).length!==keys.length||!keys.every(key=>Object.hasOwn(result,key))||
        id!==stagedTaskCreateKey(scope.uid,intent.requestId)||result.revision!==1||
        result.scheduleId!==intent.scheduleId||result.scheduleRevision!==intent.expectedScheduleRevision+1)return uncertain();
    }else if(lifecycle&&intent.kind==='delete'&&Object.hasOwn(intent,'scheduleUnlinkApproval')){
      const keys=['status','taskKey','revision'];
      if(Reflect.ownKeys(result).length!==keys.length||!keys.every(key=>Object.hasOwn(result,key))||id!==intent.taskKey||result.revision!==intent.expectedRevision+1)return uncertain();
    }else if(sticky){
      // The existing sticky planner owns validation and per-field revisions.
      // A sticky ACK has no aggregate revision; verify the exact note identity
      // (including the planner's deterministic create ID) and disclose no body.
      if(!scopeKey(intent.requestId)||!['create','update','move','delete'].includes(intent.kind)
        ||!recordKey(id)||!/^[A-Za-z0-9_-]{1,128}$/.test(id)
        ||id!==(creating?'formalNote_'+createHash('sha256').update(intent.requestId).digest('hex'):intent.noteId))return uncertain();
    }else{
      const expected=creating?1:intent.expectedRevision+1;
      if(!recordKey(id)||!Number.isSafeInteger(result.revision)||result.revision!==expected
        ||(!creating&&id!==intent[key])||(lifecycle&&creating&&id!==stagedTaskCreateKey(scope.uid,intent.requestId))
        ||(schedule&&creating&&id!==stagedScheduleCreateKey(scope.uid,intent.requestId)))return uncertain();
    }
    const current=boardScope(await inspect(authorizationHeader));
    if(!current||Object.keys(scope).some(key=>scope[key]!==current[key]))return uncertain();
    return json(200,{status:result.status,[key]:id,...(sticky?{}:{revision:result.revision}),
      ...(composite?{scheduleId:result.scheduleId,scheduleRevision:result.scheduleRevision}:{})});
  }catch{return uncertain();}
}
// Shared-status review is an internal server operation. The browser receives
// only the count, target label and opaque confirmation; task IDs and the room
// snapshot never cross this boundary.
async function readFormalSharedStatusReview({authorizationHeader,hasBody,contentType,bodyStream},{inspect,reviewSharedStatus}){
  const intent=hasBody?await readWriteIntent(contentType,bodyStream,131072):null;
  const parsed=parseStagedSharedStatusRetirement(intent);
  if(!parsed)return json(400,{status:'invalid-request'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  if(!scope.canWriteShared)return json(403,{status:'forbidden'});
  if(typeof reviewSharedStatus!=='function')return json(503,{status:'unavailable'});
  const result=await reviewSharedStatus({authorizationHeader,roomId:scope.roomId,intent});
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  if(plain(result)&&Reflect.ownKeys(result).length===1&&result.status==='not-in-use')return json(200,{status:'not-in-use'});
  if(plain(result)&&Reflect.ownKeys(result).length===5&&
    ['status','count','targetStatus','affected','confirmation'].every(key=>Object.hasOwn(result,key))&&
    result.status==='ready'&&Number.isSafeInteger(result.count)&&result.count>=1&&result.count<=50&&
    result.targetStatus===parsed.targetStatus&&typeof result.confirmation==='string'&&/^[0-9a-f]{64}$/.test(result.confirmation)&&
    Array.isArray(result.affected)&&Reflect.ownKeys(result.affected).length===result.affected.length+1&&
    result.affected.length===result.count&&result.affected.every(row=>plain(row)&&Reflect.ownKeys(row).length===2&&
      Object.hasOwn(row,'taskKey')&&Object.hasOwn(row,'expectedRevision')&&recordKey(row.taskKey)&&
      Number.isSafeInteger(row.expectedRevision)&&row.expectedRevision>=0))
    return json(200,{status:'ready',count:result.count,targetStatus:result.targetStatus,confirmation:result.confirmation});
  if(plain(result)&&Reflect.ownKeys(result).length===1&&writeErrors.has(result.status))return json(writeErrors.get(result.status),{status:result.status});
  if(plain(result)&&Reflect.ownKeys(result).length===1&&['unreviewed','over-limit'].includes(result.status))return json(409,{status:result.status});
  return json(503,{status:'unavailable'});
}
export async function dispatchFormalPreviewRequest({method,pathname,origin,originHeader,authorizationHeader,hasBody=false,contentType,bodyStream},{inspect,readAsset=textAsset,readCollection,writeTask,writeTodo,writeLifecycle,writeSticky,writeSchedule,readScheduleSettings,readScheduleDeletionRoom,now=Date.now,knowledgePreview=false,sharedStatusPreview=false,writeKnowledge,writeMixedDeletion,writeStatusSettings,reviewSharedStatus,writeSharedStatus}){
  if(!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(origin))throw Error('Local preview origin required');
  if(method==='GET'&&assets.has(pathname)){
    const name=assets.get(pathname);let body=readAsset(name);
    if(name==='index.html'){
      const original='<script type="module" src="./client.js"></script>';
      if(body.split(original).length!==2)throw Error('Shared preview template changed');
      body=body.replace(original,'<script type="importmap">'+importMap+'</script>\n  <script type="module" src="./formal-entry.mjs"></script>');
    }
    return response(200,body,name==='index.html'?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  }
  const newWrite=knowledgePreview===true&&knowledgeWritePaths.has(pathname)||sharedStatusPreview===true&&pathname===sharedStatusWritePath;
  const newReview=knowledgePreview===true&&pathname==='/formal/task-delete-review-v2',newDetail=knowledgePreview===true&&pathname==='/formal/knowledge-detail';
  const newSharedStatusReview=sharedStatusPreview===true&&pathname===sharedStatusReviewPath;
  if(method!=='POST'||(!newWrite&&!newReview&&!newDetail&&!newSharedStatusReview&&!['/formal/access','/formal/board','/formal/status-settings','/formal/schedule-options','/formal/schedule-review','/formal/schedule-delete-review','/formal/task-delete-review',...writePaths].includes(pathname)))return null;
  if(originHeader!==origin)return json(403,{status:'forbidden'});
  if(hasBody&&!newWrite&&!newReview&&!newDetail&&!newSharedStatusReview&&!writePaths.has(pathname)&&pathname!=='/formal/schedule-review'&&pathname!=='/formal/schedule-delete-review'&&pathname!=='/formal/task-delete-review')return json(400,{status:'invalid-request'});
  if(typeof authorizationHeader!=='string'||!/^Bearer \S{1,16384}$/.test(authorizationHeader))return json(401,{status:'unauthenticated'});
  try{
    if(newWrite||writePaths.has(pathname))return await writeFormalBoard({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,writeTask,writeTodo,writeLifecycle,writeSticky,writeSchedule,writeKnowledge,writeMixedDeletion,writeStatusSettings,writeSharedStatus});
    if(newSharedStatusReview)return await readFormalSharedStatusReview({authorizationHeader,hasBody,contentType,bodyStream},{inspect,reviewSharedStatus});
    if(newDetail)return await readFormalKnowledgeDetail({authorizationHeader,hasBody,contentType,bodyStream},{inspect,readScheduleDeletionRoom});
    if(newReview||pathname==='/formal/task-delete-review')return await readFormalTaskDeletion({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,readScheduleDeletionRoom,now});
    if(pathname==='/formal/schedule-options'||pathname==='/formal/schedule-review'||pathname==='/formal/schedule-delete-review')return await readFormalSchedule({pathname,authorizationHeader,hasBody,contentType,bodyStream},{inspect,readCollection,readScheduleSettings,readScheduleDeletionRoom});
    if(pathname==='/formal/status-settings')return await readFormalStatusSettings(authorizationHeader,inspect,readCollection);
    if(pathname==='/formal/board')return await readFormalBoard(authorizationHeader,inspect,readCollection,now,knowledgePreview===true&&typeof readScheduleDeletionRoom==='function'&&typeof writeKnowledge==='function'&&typeof writeMixedDeletion==='function');
    const result=await inspect(authorizationHeader);
    if(result?.status==='bound'){
      const {uid,roomId,displayName,role,canWriteShared}=result.session;
      return json(200,{status:'bound',session:{uid,roomId,displayName,role,canWriteShared,approved:true}});
    }
    if(result?.status==='forbidden')return json(403,{status:'forbidden'});
    if(result?.status==='unauthenticated')return json(401,{status:'unauthenticated'});
    return json(503,{status:'unavailable'});
  }catch{return json(503,{status:'unavailable'});}
}
