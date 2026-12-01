// Daily reports use canonical task completion dates, not update dates or
// scheduled times. No external AI and no write or automatic send side effects.
import {isMessagingRoomId,isPersonId,isConversationId,projectMessagingMessage,validateRoomMessageInput} from './workspace-messaging-core.js';
import {serializeInlineDraft,inlineBodyPreview} from './workspace-messaging-inline-refs.js';
const DAY=86400000;
const localDay=stamp=>new Date(stamp+9*3600000).toISOString().slice(0,10);
const validDate=day=>typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day+'T00:00:00+09:00'))&&localDay(Date.parse(day+'T00:00:00+09:00'))===day;
const stamp=value=>typeof value==='number'&&Number.isFinite(value)&&value>0?value:null;
const time=value=>typeof value==='string'&&/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value))?Date.parse(value):null;
const titleOf=item=>typeof item?.title==='string'&&item.title.trim()?item.title.trim().replace(/[\r\n]+/g,' '):null;
const itemOf=item=>({id:item.id,title:titleOf(item)});
export function buildDailyReport({dayISO,personId,roomId,tasks,schedules,resolvePerson,selectedRefs=null,supplement=''}={}){
  if(!validDate(dayISO)||!isPersonId(personId)||!isMessagingRoomId(roomId)||!Array.isArray(tasks)||!Array.isArray(schedules)||typeof resolvePerson!=='function'||typeof supplement!=='string'||selectedRefs!==null&&!Array.isArray(selectedRefs))throw new TypeError('Invalid report request');
  const user=resolvePerson(personId);if(typeof user!=='string'||!user.trim())throw new TypeError('Unbound report identity');
  const start=Date.parse(dayISO+'T00:00:00+09:00'),end=start+DAY;
  const completedTasks=[],plannedSchedules=[],inProgress=[],unknownCompletion=[];
  const key=(type,id)=>JSON.stringify([type,id]);
  const selected=selectedRefs===null?null:new Set(selectedRefs.map(ref=>{
    const value=validateRoomMessageInput({body:'reference',refs:[ref]},roomId).refs[0];
    if(!['task','schedule'].includes(value.type))throw new TypeError('Invalid report reference');
    return key(value.type,value.recordId);
  }));
  const chosen=(type,item)=>selected===null||selected.has(key(type,item.id));
  for(const t of tasks){
    if(t?.assignee!==user||!titleOf(t)||typeof t.id!=='string'||!chosen('task',t))continue;
    if(t.completed===true){const completedAt=stamp(t.completedAt);if(completedAt===null)unknownCompletion.push(itemOf(t));else if(completedAt>=start&&completedAt<end)completedTasks.push({...itemOf(t),completedAt});}
    else if(t.status==='進行中')inProgress.push(itemOf(t));
  }
  for(const s of schedules){
    if(s?.assignee!==user||!titleOf(s)||typeof s.id!=='string'||!chosen('schedule',s))continue;
    const a=time(s.startAt),b=time(s.endAt);if(a===null||b===null||b<=a||a>=end||b<=start)continue;
    plannedSchedules.push({...itemOf(s),startAt:s.startAt,endAt:s.endAt});
  }
  completedTasks.sort((a,b)=>a.completedAt-b.completedAt||a.id.localeCompare(b.id));
  plannedSchedules.sort((a,b)=>Date.parse(a.startAt)-Date.parse(b.startAt)||a.id.localeCompare(b.id));
  const sections=[['完了タスク','task',completedTasks],['本日の予定（実施未確認）','schedule',plannedSchedules],['進行中','task',inProgress]];
  const text=value=>({type:'text',text:value}),parts=[text('日次業務報告 '+dayISO)];
  const refs=[];
  for(const [heading,type,items] of sections){
    parts.push(text('\n\n'+heading));
    if(!items.length){parts.push(text('\nなし'));continue;}
    for(const item of items){
      const ref={roomId,type,recordId:item.id};
      refs.push(ref);parts.push(text('\n・'),{type:'reference',ref});
    }
  }
  if(unknownCompletion.length)parts.push(text('\n\n完了日時不明のため集計対象外：'+unknownCompletion.length+'件'));
  if(supplement.trim())parts.push(text('\n\n補足\n'+supplement.trim()));
  // Use the same draft codec and limits as manual insertion. Record names
  // are resolved only for display, never copied into generated message text.
  // Keep the full candidate lists even when selection exceeds the limits.
  let body='',withinMessageLimits=false,normalizedRefs=refs;
  try{
    const serialized=serializeInlineDraft({parts,legacyRefs:[]},roomId);
    validateRoomMessageInput(serialized,roomId);
    body=serialized.body;normalizedRefs=serialized.refs;withinMessageLimits=true;
  }catch(_){/* Ask the user to reduce the selection; do not truncate. */}
  return {completedTasks,plannedSchedules,inProgress,unknownCompletion,body,refs:normalizedRefs,withinMessageLimits};
}
export function prepareBusinessDraftFromMessage(message,{kind,context,canRead}={}){
  if(!['task','schedule'].includes(kind)||canRead!==true||!context||!isConversationId(context.conversationId)||!isPersonId(context.personId))return null;
  try{
    const item=projectMessagingMessage(message,context);if(item.deletedAt!=null)return null;
    const preview=inlineBodyPreview(item.body,item.refs);
    if(!preview.trim())return null;
    const title=Array.from(preview.split(/\r?\n/).find(s=>s.trim()).trim()).slice(0,80).join('');
    const source={roomId:context.roomId,conversationId:context.conversationId,messageId:item.id};
    const excerpt=Array.from(preview).slice(0,500).join('');
    return kind==='task'?{kind,title,description:excerpt,source}:{kind,title,memo:excerpt,source};
  }catch(_){return null;}
}
