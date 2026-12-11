import {scheduleDisplayPeriodV1,shiftScheduleDisplayV1,groupScheduleDisplayV1,buildScheduleTimeGridV1,scheduleDisplayKeyV1,readScheduleDisplayV1,setScheduleDisplayV1} from '../../security/formal-schedule-display-v1.mjs';

// Reparent the existing authorized cards; do not maintain a second board cache.
export function createFormalScheduleDisplayV1({document,window,ui,on,getContext,getStorage}){
  const list=ui.formalSchedules,controls=ui.formalScheduleDisplayControls,range=ui.formalScheduleDisplayRange,mode=ui.formalScheduleDisplayMode,anchor=ui.formalScheduleDisplayAnchor,previous=ui.formalScheduleDisplayPrevious,next=ui.formalScheduleDisplayNext,todayButton=ui.formalScheduleDisplayToday,status=ui.formalScheduleDisplayStatus,summary=ui.formalScheduleDisplayPeriod;
  const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  const controlsList=[range,mode,anchor,previous,next,todayButton];
  let observed=null;
  function clear(){
    observed=null;controls.hidden=true;for(const control of controlsList)control.disabled=true;
    range.value='today';mode.value='list';anchor.value='';summary.textContent='';status.textContent='';delete list.dataset.formalScheduleMode;
  }
  function current(){const c=getContext();return c&&observed&&c.scope===observed.scope&&c.board===observed.board?c:null;}
  function syncControls(){
    const c=current(),enabled=Boolean(c&&!c.blocked&&observed.saved.status==='ok');
    for(const control of controlsList)control.disabled=!enabled;
    if(enabled&&observed.preference.range==='today'){anchor.disabled=true;previous.disabled=true;next.disabled=true;}
  }
  function render(message=''){
    const c=getContext();if(!c){clear();return;}
    const date=today(),saved=readScheduleDisplayV1(getStorage(),c.scope,date),preference=saved.preference??{range:'today',mode:'list',anchor:null};
    const period=scheduleDisplayPeriodV1(preference,date),groups=preference.mode==='timegrid'?buildScheduleTimeGridV1(c.board.data.schedules,preference,date):groupScheduleDisplayV1(c.board.data.schedules,preference,date);
    const cards=Array.from(list.querySelectorAll('[data-formal-schedule-id]')),byId=new Map(cards.map(card=>[card.dataset.formalScheduleId,card]));
    const valid=Boolean(period&&groups&&cards.length===c.board.data.schedules.length&&byId.size===cards.length&&[...groups.days.flatMap(day=>day.ids),...groups.outside,...groups.unknown].every(id=>byId.has(id)));
    const open=new Set(Array.from(list.querySelectorAll('details[data-formal-schedule-extra][open]')).map(node=>node.dataset.formalScheduleExtra));
    const oldFrame=list.querySelector('.formal-schedule-time-frame'),oldPeriod=observed&&scheduleDisplayPeriodV1(observed.preference,observed.date);
    const scroll=oldFrame&&observed?.scope===c.scope&&oldPeriod?.start===period?.start&&oldPeriod?.range===period?.range?{top:oldFrame.scrollTop,left:oldFrame.scrollLeft}:null;
    for(const card of cards)if(card.dataset.formalTimeCell==='true'){
      delete card.dataset.formalTimeCell;delete card.dataset.formalTimeContinues;card.style.removeProperty('grid-row');card.style.removeProperty('grid-column');card.removeAttribute('title');card.tabIndex=-1;
    }
    observed={scope:c.scope,board:c.board,saved,preference,date};controls.hidden=false;
    range.value=preference.range;mode.value=preference.mode;anchor.value=period?.start??'';
    if(!valid){
      delete list.dataset.formalScheduleMode;
      if(cards.length)list.replaceChildren(...cards);
      summary.textContent='全件表示';status.textContent='日付別表示を確認できません。元の一覧を表示します。';syncControls();return;
    }
    list.dataset.formalScheduleMode=preference.mode;
    const fragment=document.createDocumentFragment();
    const heading=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
    const appendCards=(parent,ids)=>{const items=document.createElement('ul');items.className='formal-schedule-items';for(const id of ids)items.append(byId.get(id));parent.append(items);};
    const weekdays=['日','月','火','水','木','金','土'];
    let timeFrame=null;
    if(preference.mode==='timegrid'){
      timeFrame=document.createElement('li');timeFrame.className='formal-schedule-time-frame';timeFrame.tabIndex=0;timeFrame.setAttribute('role','region');timeFrame.setAttribute('aria-label','24時間の予定表');
      const grid=document.createElement('div');grid.className='formal-schedule-time-grid';timeFrame.append(grid);
      const axis=document.createElement('div');axis.className='formal-schedule-time-axis';axis.setAttribute('aria-hidden','true');axis.append(heading('h5','時刻'));
      const hours=document.createElement('div');hours.className='formal-schedule-time-hours';
      for(let hour=0;hour<24;hour++)hours.append(heading('span',String(hour).padStart(2,'0')+':00'));
      axis.append(hours);grid.append(axis);
      for(const day of groups.days){
        const column=document.createElement('div');column.className='formal-schedule-time-day';column.style.setProperty('--formal-time-lanes',String(day.dense?1:day.lanes));
        if(day.date===date)column.dataset.formalScheduleToday='true';
        const weekday=new Date(day.date+'T00:00:00Z').getUTCDay();column.append(heading('h5',day.date.slice(5).replace('-','/')+'（'+weekdays[weekday]+'）'+(day.date===date?' 今日':'')));
        if(day.dense){const note=heading('p','重複が多いため時刻順一覧');note.className='formal-schedule-dense-note';column.append(note);appendCards(column,day.ids);}
        else{
          const cells=document.createElement('ul');cells.className='formal-schedule-time-cells';
          for(const entry of day.items){const card=byId.get(entry.id);card.dataset.formalTimeCell='true';if(entry.continues)card.dataset.formalTimeContinues='true';card.style.gridRow=(entry.startSlot+1)+' / '+(entry.endSlot+1);card.style.gridColumn=String(entry.lane+1);card.tabIndex=0;card.title=card.textContent;cells.append(card);}
          column.append(cells);
        }
        grid.append(column);
      }
      fragment.append(timeFrame);
    }else for(const [i,day] of groups.days.entries()){
      const cell=document.createElement('li');cell.className='formal-schedule-day';
      const weekday=new Date(day.date+'T00:00:00Z').getUTCDay();
      if(i===0&&preference.mode==='calendar')cell.style.setProperty('--formal-schedule-first',String(weekday+1));
      if(day.date===date)cell.dataset.formalScheduleToday='true';
      const label=heading('h5',day.date.slice(5).replace('-','/')+'（'+weekdays[weekday]+'）'+(day.date===date?' 今日':''));label.className='formal-schedule-day-label';cell.append(label);
      if(day.ids.length)appendCards(cell,day.ids);else cell.append(heading('span','予定なし'));
      fragment.append(cell);
    }
    if(!groups.days.length){const empty=heading('li','表示期間内の予定はありません。');empty.className='formal-schedule-extra';fragment.append(empty);}
    for(const [key,label,ids] of [['outside','期間外の予定',groups.outside],['unknown','日時未確認の予定',groups.unknown]]){
      if(!ids.length)continue;
      const cell=document.createElement('li'),details=document.createElement('details');cell.className='formal-schedule-extra';details.dataset.formalScheduleExtra=key;details.open=open.has(key)||key==='unknown';
      details.append(heading('summary',label+'（'+ids.length+'件）'));appendCards(details,ids);cell.append(details);fragment.append(cell);
    }
    list.replaceChildren(fragment);
    if(timeFrame){
      const firstSlot=Math.min(16,...groups.days.flatMap(day=>day.items.map(item=>item.startSlot)));
      timeFrame.scrollTop=scroll?.top??Math.max(0,firstSlot*32);timeFrame.scrollLeft=scroll?.left??0;
    }
    const last=new Date(Date.parse(period.end+'T00:00:00Z')-86400000).toISOString().slice(0,10);
    summary.textContent=period.start+(last===period.start?'':' ～ '+last)+' / '+groups.days.reduce((n,day)=>n+day.ids.length,0)+'件（日本時間）';
    const notice=preference.mode==='timegrid'?'開始日で配置・30分枠。正確な日時は予定本文で確認してください。翌日に続く予定は開始日のカードに表示し、空き時間の判定には使用できません。':'';
    status.textContent=[message||(saved.status==='ok'?'':'表示設定を確認できません。今日の一覧を表示しています。'),notice].filter(Boolean).join(' ');syncControls();
  }
  function save(preference){
    const c=current();if(!c||c.blocked||observed.saved.status!=='ok')return;
    const result=setScheduleDisplayV1(getStorage(),c.scope,today(),observed.saved.stored,preference);
    render(result.status==='ok'?'':result.status==='conflict'?'別の画面で表示設定が変更されました。':'表示設定の保存を確認できません。');
  }
  function choose(nextRange,nextMode,nextAnchor){
    if(nextMode==='calendar'&&nextRange!=='month'||nextMode==='timegrid'&&nextRange==='month')nextMode='list';
    save({range:nextRange,mode:nextMode,anchor:nextRange==='today'?null:nextRange==='month'?nextAnchor.slice(0,7)+'-01':nextAnchor});
  }
  on(range,'change',()=>{if(current())choose(range.value,observed.preference.mode,observed.preference.anchor??today());});
  on(mode,'change',()=>{if(current())choose(mode.value==='calendar'?'month':mode.value==='timegrid'&&observed.preference.range==='month'?'week':observed.preference.range,mode.value,observed.preference.anchor??today());});
  on(anchor,'change',()=>{if(current())choose(observed.preference.range,observed.preference.mode,anchor.value);});
  on(todayButton,'click',()=>{if(current())choose(observed.preference.range,observed.preference.mode,today());});
  for(const [button,direction] of [[previous,-1],[next,1]])on(button,'click',()=>{if(current()){const value=shiftScheduleDisplayV1(observed.preference,today(),direction);if(value)save(value);}});
  function refresh(){const c=current();if(c&&!c.blocked&&!list.contains(document.activeElement))render();}
  on(window,'storage',event=>{const c=current();if(c&&(event.key===null||event.key===scheduleDisplayKeyV1(c.scope)))refresh();});
  on(window,'focus',refresh);on(document,'visibilitychange',()=>{if(!document.hidden)refresh();});
  clear();return Object.freeze({clear,render,syncControls});
}
