// Pure, identity-scoped selection and sorting for the authorized business picker.
import {validateRoomMessageInput} from './workspace-messaging-core.js';

const DAY=86400000, JST=9*3600000;
const refKey=ref=>JSON.stringify([ref.roomId,ref.type,ref.recordId]);
const text=value=>typeof value==='string'?value.trim():'';
const fold=value=>text(value).normalize('NFKC').toLocaleLowerCase('ja');
const stamp=value=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=8640000000000000-JST?value:null;
const instant=value=>typeof value==='string'&&/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)?stamp(Date.parse(value)):null;
function dayStart(day){
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
  const value=Date.parse(day+'T00:00:00+09:00');
  return Number.isFinite(value)&&new Date(value+JST).toISOString().slice(0,10)===day?value:null;
}
const dayOf=ms=>new Date(ms+JST).toISOString().slice(0,10);
function normalized(ref){
  try{return validateRoomMessageInput({body:'',refs:[ref]},ref?.roomId).refs[0];}catch(_){return null;}
}

export function projectPickerRow(item,ref,resolved){
  const valid=normalized(ref),actual=normalized(resolved?.ref);
  if(!valid||!actual||resolved?.status!=='available'||refKey(valid)!==refKey(actual)||item?.id!==valid.recordId||!text(resolved.title))return null;
  // All visible metadata comes from the matching already-authorized record.
  const updatedAt=stamp(item.updatedAt),createdAt=stamp(item.createdAt),task=valid.type==='task',schedule=valid.type==='schedule';
  const start=schedule?instant(item.startAt):null,end=schedule?instant(item.endAt):null;
  const due=task?dayStart(item.dueDate):null;
  const date=task?due:schedule?start:updatedAt;
  return Object.freeze({ref:valid,title:text(resolved.title),assignee:valid.type==='memo'?text(item.updatedBy):text(item.assignee),
    status:task?text(item.status):'',completed:task&&item.completed===true,priority:task?text(item.priority):'',
    updatedAt,createdAt,date,rangeEnd:schedule&&end!==null&&start!==null&&end>start?end:null,
    day:date===null?'':dayOf(date)});
}

// Ended events count as finished. Memos have no such state and stay with unfinished work.
export function pickerRowFinished(row,now=Date.now()){
  return row.ref.type==='task'?row.completed:row.ref.type==='schedule'?(row.rangeEnd??row.date??Infinity)<now:false;
}

const collator=new Intl.Collator('ja',{numeric:true,sensitivity:'base'});
const ranks=new Map([['緊急',0],['高',1],['中',2],['低',3]]);
const sortBy=(a,b,descending=false)=>a==null?b==null?0:1:b==null?-1:descending?b-a:a-b;
export function filterSortPickerRows(rows,{type='all',query='',assignee='',assigneeScope='all',currentUser='',status='all',completion='all',period=null,sort='updated-desc'}={},now=Date.now()){
  let from=null,to=null;
  if(period!==null){
    from=dayStart(period?.from);to=dayStart(period?.to);
    if(from===null||to===null||from>to)return [];
    to+=DAY;
  }
  const needles=fold(query).split(/\s+/).filter(Boolean);
  return rows.filter(row=>{
    if(!row||type!=='all'&&row.ref.type!==type)return false;
    if(needles.length){
      const haystack=fold([row.title,row.assignee,row.keywords].filter(Boolean).join(' '));
      if(!needles.every(needle=>haystack.includes(needle)))return false;
    }
    if(completion!=='all'&&pickerRowFinished(row,now)!==(completion==='finished'))return false;
    if(assignee&&row.assignee!==assignee)return false;
    // A missing owner is not evidence that someone else owns the record.
    // If the current identity is unknown, self/others fail closed.
    if(assigneeScope==='self'&&(!currentUser||row.assignee!==currentUser))return false;
    if(assigneeScope==='others'&&(!currentUser||!row.assignee||row.assignee===currentUser))return false;
    if(assigneeScope==='unassigned'&&row.assignee)return false;
    if(status!=='all'&&(row.ref.type!=='task'||row.status!==status))return false;
    if(period!==null){
      if(row.date===null||row.date>=to)return false;
      if(row.rangeEnd!==null?row.rangeEnd<=from:row.date<from)return false;
    }
    return true;
  }).sort((a,b)=>{
    let result=0;
    switch(sort){
      case 'updated-asc':result=sortBy(a.updatedAt,b.updatedAt);break;
      case 'created-desc':result=sortBy(a.createdAt,b.createdAt,true);break;
      case 'created-asc':result=sortBy(a.createdAt,b.createdAt);break;
      case 'date-asc':result=sortBy(a.date,b.date);break;
      case 'date-desc':result=sortBy(a.date,b.date,true);break;
      case 'title':result=collator.compare(a.title,b.title);break;
      case 'priority':result=sortBy(ranks.get(a.priority),ranks.get(b.priority));break;
      default:result=sortBy(a.updatedAt,b.updatedAt,true);
    }
    return result||collator.compare(a.title,b.title)||refKey(a.ref).localeCompare(refKey(b.ref));
  });
}

// Return an inclusive JST date range, without guessing missing record dates.
export function pickerPeriod(preset,now=Date.now()){
  if(!Number.isFinite(now))return null;
  const today=dayStart(dayOf(now));
  if(preset==='today')return {from:dayOf(today),to:dayOf(today)};
  if(preset==='week'){
    const weekday=new Date(today+JST).getUTCDay();
    const start=today-((weekday+6)%7)*DAY;
    return {from:dayOf(start),to:dayOf(start+6*DAY)};
  }
  if(preset==='month'){
    const date=new Date(today+JST),year=date.getUTCFullYear(),month=date.getUTCMonth();
    return {from:new Date(Date.UTC(year,month,1)).toISOString().slice(0,10),to:new Date(Date.UTC(year,month+1,0)).toISOString().slice(0,10)};
  }
  return null;
}

export function createPickerSelection(initial=[]){
  const items=[];
  function index(ref){return ref&&typeof ref==='object'?items.findIndex(item=>refKey(item)===refKey(ref)):-1;}
  const api={
    values:()=>[...items],
    has:ref=>index(ref)>=0,
    add(ref){
      const value=normalized(ref);
      if(!value||items.length&&items[0].roomId!==value.roomId)return false;
      if(index(value)>=0)return true;
      if(items.length>=20)return false;
      items.push(value);return true;
    },
    remove(ref){const i=index(ref);if(i<0)return false;items.splice(i,1);return true;},
    move(ref,direction){
      const i=index(ref),target=i+direction;
      if(![-1,1].includes(direction)||i<0||target<0||target>=items.length)return false;
      [items[i],items[target]]=[items[target],items[i]];return true;
    },
    clear(){items.length=0;}
  };
  for(const ref of initial)api.add(ref);
  return Object.freeze(api);
}
