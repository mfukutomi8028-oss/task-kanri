import {emptyScheduleFilterV1,buildScheduleFilterV1,filterScheduleIdsV1} from '../../security/formal-schedule-filter-v1.mjs';
import {scheduleDisplayPeriodV1,shiftScheduleDisplayV1,groupScheduleDisplayV1,buildScheduleTimeGridV1,resolveScheduleDisplayActionV1,scheduleDisplayKeyV1,readScheduleDisplayV1,setScheduleDisplayV1} from '../../security/formal-schedule-display-v1.mjs';

// Reparent the existing authorized cards; do not maintain a second board cache.
export function createFormalScheduleDisplayV1({document,window,ui,on,getContext,getStorage,canEditRow,openAction}){
  const list=ui.formalSchedules,controls=ui.formalScheduleDisplayControls,range=ui.formalScheduleDisplayRange,mode=ui.formalScheduleDisplayMode,anchor=ui.formalScheduleDisplayAnchor,previous=ui.formalScheduleDisplayPrevious,next=ui.formalScheduleDisplayNext,todayButton=ui.formalScheduleDisplayToday,status=ui.formalScheduleDisplayStatus,summary=ui.formalScheduleDisplayPeriod;
  const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  const controlsList=[range,mode,anchor,previous,next,todayButton];
  const search=ui.formalScheduleSearch,assignee=ui.formalScheduleFilterAssignee,category=ui.formalScheduleFilterCategory,reset=ui.formalScheduleFilterReset,filterStatus=ui.formalScheduleFilterStatus;
  const filterControls=[search,assignee,category,reset];
  let observed=null,filter=emptyScheduleFilterV1(),filterScope=null;
  function clear(resetFilter=true){
    if(resetFilter){filter=emptyScheduleFilterV1();filterScope=null;}
    search.value='';assignee.replaceChildren();category.replaceChildren();filterStatus.textContent='';
    for(const control of filterControls)control.disabled=true;
    observed=null;controls.hidden=true;for(const control of controlsList)control.disabled=true;
    for(const button of list.querySelectorAll('[data-formal-schedule-edit],[data-formal-schedule-day-add]'))button.disabled=true;
    delete list.dataset.formalScheduleCanCreate;
    range.value='today';mode.value='list';anchor.value='';summary.textContent='';status.textContent='';delete list.dataset.formalScheduleMode;
  }
  function current(){const c=getContext();return c&&observed&&c.scope===observed.scope&&c.board===observed.board?c:null;}
  const writer=c=>Boolean(c&&c.scope?.status==='bound'&&['editor','admin'].includes(c.scope.role)&&c.scope.canWriteShared===true&&c.canWrite===true&&typeof openAction==='function');
  function syncControls(){
    const c=current(),enabled=Boolean(c&&!c.blocked&&observed.saved.status==='ok');
    for(const control of controlsList)control.disabled=!enabled;
    if(enabled&&observed.preference.range==='today'){anchor.disabled=true;previous.disabled=true;next.disabled=true;}
    const filterReady=Boolean(c&&!c.blocked&&observed.filterValid);
    search.disabled=!filterReady;assignee.disabled=!filterReady||!observed?.hasAssignees;
    category.disabled=!filterReady||!observed?.hasCategories;
    reset.disabled=!filterReady||!Object.values(filter).some(Boolean);
    const edit=Boolean(writer(c)&&!c.blocked&&observed?.valid),create=edit&&c.board.data.schedules.length<500;
    for(const button of list.querySelectorAll('[data-formal-schedule-edit]'))button.disabled=!edit;
    for(const button of list.querySelectorAll('[data-formal-schedule-day-add]'))button.disabled=!create;
    if(create&&observed.preference.mode==='timegrid')list.dataset.formalScheduleCanCreate='true';else delete list.dataset.formalScheduleCanCreate;
  }
  function syncFilterSelect(select,choices,value){
    const values=['',...choices];
    if(select.options.length!==values.length||values.some((v,i)=>select.options[i].value!==v)){
      select.replaceChildren();
      for(const v of values){const option=document.createElement('option');option.value=v;option.textContent=v||'すべて';select.append(option);}
    }
    select.value=value;
  }
  function render(message=''){
    const c=getContext();if(!c){clear();return;}
    const date=today(),saved=readScheduleDisplayV1(getStorage(),c.scope,date),preference=saved.preference??{range:'today',mode:'list',anchor:null};
    const rows=c.board.data.schedules;
    if(filterScope!==c.scope){filter=emptyScheduleFilterV1();filterScope=c.scope;}
    const index=buildScheduleFilterV1(c.board.data,c.scope);
    let dropped=false;
    if(!index)filter=emptyScheduleFilterV1();
    else for(const [key,choices] of [['assignee',index.assignees],['category',index.categories]]){
      if(filter[key]&&!choices.includes(filter[key])){filter={...filter,[key]:''};dropped=true;}
    }
    const matches=filterScheduleIdsV1(index,filter),matched=new Set(matches??rows.map(row=>row.id));
    const visibleRows=rows.filter(row=>matched.has(row.id));
    const period=scheduleDisplayPeriodV1(preference,date),groups=preference.mode==='timegrid'?buildScheduleTimeGridV1(visibleRows,preference,date):groupScheduleDisplayV1(visibleRows,preference,date);
    if(search.value!==filter.query)search.value=filter.query;
    syncFilterSelect(assignee,index?.assignees??[],filter.assignee);
    syncFilterSelect(category,index?.categories??[],filter.category);
    filterStatus.textContent=matches===null?'検索条件を確認できません。絞り込みを適用していません。':
      (dropped?'最新の一覧にない担当者・分類の条件を解除しました。 ':'')+
      '全'+rows.length+'件中 '+matches.length+'件が条件に一致。'+
      (index.assignees.length?'件名・取得済みの担当者・分類・場所・メモ・関連タスク名を検索します。':'取得済みの件名を検索します。担当者・分類情報は利用できません。');
    const cards=Array.from(list.querySelectorAll('[data-formal-schedule-id]')),byId=new Map(cards.map(card=>[card.dataset.formalScheduleId,card]));
    const displayedIds=groups?[...groups.days.flatMap(day=>day.ids),...groups.outside,...groups.unknown]:[];
    const valid=Boolean(period&&groups&&cards.length===rows.length&&byId.size===cards.length&&rows.every(row=>byId.has(row.id))&&displayedIds.length===visibleRows.length&&new Set(displayedIds).size===displayedIds.length&&displayedIds.every(id=>matched.has(id)&&byId.has(id)));
    const open=new Set(Array.from(list.querySelectorAll('details[data-formal-schedule-extra][open]')).map(node=>node.dataset.formalScheduleExtra));
    const oldFrame=list.querySelector('.formal-schedule-time-frame'),oldPeriod=observed&&scheduleDisplayPeriodV1(observed.preference,observed.date);
    const scroll=oldFrame&&observed?.scope===c.scope&&oldPeriod?.start===period?.start&&oldPeriod?.range===period?.range?{top:oldFrame.scrollTop,left:oldFrame.scrollLeft}:null;
    for(const card of cards)if(card.dataset.formalTimeCell==='true'||card.dataset.formalTimeCarryIn==='true'||card.dataset.formalTimeContinues==='true'){
      delete card.dataset.formalTimeCell;delete card.dataset.formalTimeContinues;delete card.dataset.formalTimeCarryIn;card.style.removeProperty('grid-row');card.style.removeProperty('grid-column');card.removeAttribute('title');card.tabIndex=-1;
    }
    for(const card of cards){const button=card.querySelector(':scope > button[data-formal-schedule-edit]');if(button)card.textContent=button.textContent;}
    observed={scope:c.scope,board:c.board,saved,preference,date,valid,matched,filterValid:valid&&matches!==null,hasAssignees:Boolean(index?.assignees.length),hasCategories:Boolean(index?.categories.length)};controls.hidden=false;
    range.value=preference.range;mode.value=preference.mode;anchor.value=period?.start??'';
    if(!valid){
      delete list.dataset.formalScheduleMode;
      if(cards.length)list.replaceChildren(...cards);
      summary.textContent='全件表示';status.textContent='日付別表示を確認できません。元の一覧を表示します。';filterStatus.textContent='絞り込みを適用していません。';syncControls();return;
    }
    list.dataset.formalScheduleMode=preference.mode;
    const fragment=document.createDocumentFragment();
    const heading=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
    const appendCards=(parent,ids)=>{const items=document.createElement('ul');items.className='formal-schedule-items';for(const id of ids)items.append(byId.get(id));parent.append(items);};
    const weekdays=['日','月','火','水','木','金','土'];
    const addDayButton=(parent,day)=>{
      if(!writer(c)||c.board.data.schedules.length>=500)return;
      const button=heading('button','＋');button.type='button';button.className='formal-schedule-day-add';button.dataset.formalScheduleDayAdd=day;button.setAttribute('aria-label',day+' の予定を作成（9時開始）');parent.append(button);
    };
    if(writer(c)&&typeof canEditRow==='function'){
      for(const row of c.board.data.schedules){
        if(!canEditRow(row))continue;
        const card=byId.get(row.id),button=heading('button',card.textContent);button.type='button';button.className='formal-schedule-card-action';button.dataset.formalScheduleEdit='true';button.setAttribute('aria-label',card.textContent+' を編集');card.replaceChildren(button);
      }
    }
    let timeFrame=null;
    if(preference.mode==='timegrid'){
      timeFrame=document.createElement('li');timeFrame.className='formal-schedule-time-frame';timeFrame.tabIndex=0;timeFrame.setAttribute('role','region');timeFrame.setAttribute('aria-label','24時間の予定表');
      const grid=document.createElement('div');grid.className='formal-schedule-time-grid';timeFrame.append(grid);
      const axis=document.createElement('div');axis.className='formal-schedule-time-axis';axis.setAttribute('aria-hidden','true');axis.append(heading('h5','時刻'));
      const hours=document.createElement('div');hours.className='formal-schedule-time-hours';
      for(let hour=0;hour<24;hour++)hours.append(heading('span',String(hour).padStart(2,'0')+':00'));
      axis.append(hours);grid.append(axis);
      // Only the first visible segment owns the original DOM card. Later
      // segments reference the same authorized record and edit route.
      const segmentNode=(entry,gridLayout)=>{
        const canonical=byId.get(entry.id),card=entry.primary?canonical:document.createElement('li');
        if(!entry.primary){
          card.dataset.formalScheduleContinuationId=entry.id;
          const text=canonical.textContent;
          if(canonical.querySelector(':scope > button[data-formal-schedule-edit]')){
            const button=heading('button',text);button.type='button';button.className='formal-schedule-card-action';button.dataset.formalScheduleEdit='true';button.setAttribute('aria-label','継続予定：'+text+' を編集');card.append(button);
          }else card.textContent=text;
        }
        if(entry.carryIn)card.dataset.formalTimeCarryIn='true';if(entry.continues)card.dataset.formalTimeContinues='true';
        if(gridLayout){
          card.dataset.formalTimeCell='true';card.style.gridRow=(entry.startSlot+1)+' / '+(entry.endSlot+1);card.style.gridColumn=String(entry.lane+1);
          card.tabIndex=card.querySelector('[data-formal-schedule-edit]')?-1:0;
        }
        if(gridLayout||entry.carryIn||entry.continues)card.title=(entry.carryIn?'前日から継続：':'')+canonical.textContent;
        return card;
      };
      for(const day of groups.days){
        const column=document.createElement('div');column.className='formal-schedule-time-day';column.style.setProperty('--formal-time-lanes',String(day.dense?1:day.lanes));
        if(day.date===date)column.dataset.formalScheduleToday='true';
        const weekday=new Date(day.date+'T00:00:00Z').getUTCDay(),label=heading('h5',day.date.slice(5).replace('-','/')+'（'+weekdays[weekday]+'）'+(day.date===date?' 今日':''));addDayButton(label,day.date);column.append(label);
        if(day.dense){const note=heading('p','重複が多いため時刻順一覧');note.className='formal-schedule-dense-note';const items=document.createElement('ul');items.className='formal-schedule-items';for(const entry of day.items)items.append(segmentNode(entry,false));column.append(note,items);}
        else{
          const cells=document.createElement('ul');cells.className='formal-schedule-time-cells';cells.dataset.formalScheduleSlotDay=day.date;
          for(const entry of day.items)cells.append(segmentNode(entry,true));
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
      const label=heading('h5',day.date.slice(5).replace('-','/')+'（'+weekdays[weekday]+'）'+(day.date===date?' 今日':''));label.className='formal-schedule-day-label';addDayButton(label,day.date);cell.append(label);
      if(day.ids.length)appendCards(cell,day.ids);else cell.append(heading('span','予定なし'));
      fragment.append(cell);
    }
    if(!groups.days.length){const empty=heading('li',Object.values(filter).some(Boolean)?'表示期間内に条件に一致する予定はありません。':'表示期間内の予定はありません。');empty.className='formal-schedule-extra';addDayButton(empty,period.start);fragment.append(empty);}
    for(const [key,label,ids] of [['outside','期間外の予定',groups.outside],['unknown','日時未確認の予定',groups.unknown]]){
      if(!ids.length)continue;
      const cell=document.createElement('li'),details=document.createElement('details');cell.className='formal-schedule-extra';details.dataset.formalScheduleExtra=key;details.open=open.has(key)||key==='unknown';
      details.append(heading('summary',label+'（'+ids.length+'件）'));appendCards(details,ids);cell.append(details);fragment.append(cell);
    }
    // Keep one existing card per authorized record, even when excluded by
    // the presentation filter. The same-scope message link can reveal it.
    const excluded=rows.filter(row=>!matched.has(row.id)).map(row=>row.id);
    if(excluded.length){const holder=document.createElement('li');holder.hidden=true;holder.className='formal-schedule-filtered';appendCards(holder,excluded);fragment.append(holder);}
    list.replaceChildren(fragment);
    if(timeFrame){
      const firstSlot=Math.min(16,...groups.days.flatMap(day=>day.items.map(item=>item.startSlot)));
      timeFrame.scrollTop=scroll?.top??Math.max(0,firstSlot*32);timeFrame.scrollLeft=scroll?.left??0;
    }
    const last=new Date(Date.parse(period.end+'T00:00:00Z')-86400000).toISOString().slice(0,10);
    summary.textContent=period.start+(last===period.start?'':' ～ '+last)+' / '+groups.days.reduce((n,day)=>n+day.ids.length,0)+'件（日本時間）';
    const filterHint=Object.values(filter).some(Boolean)?'絞り込み中の表示です。非表示の予定を含む空き時間・重複の判断には使用できません。':'';
    const notice=preference.mode==='timegrid'?'日付をまたぐ予定は各日に継続表示します。30分枠は表示用で、正確な日時は予定本文で確認してください。件数は元の予定単位です。空き時間は保証しません。':'';
    const actionHint=writer(c)?'日付の＋から予定を作成、編集可能な予定を選択すると編集画面が開きます。'+(preference.mode==='timegrid'?'時間割の背景を選択するとその時刻で作成できます。':''):'';
    status.textContent=[message||(saved.status==='ok'?'':'表示設定を確認できません。今日の一覧を表示しています。'),notice,filterHint,actionHint].filter(Boolean).join(' ');syncControls();
  }
  // Only dispatch a draft-opening action, never a write. Recheck scope,
  // board generation, visible period and the canonical edit eligibility.
  function dispatch(action){
    const c=current();if(!c||!observed.valid||!writer(c)||observed.date!==today())return;
    const resolved=resolveScheduleDisplayActionV1(c,observed.preference,today(),action);if(!resolved)return;
    if(resolved.kind==='edit'&&(!observed.matched.has(resolved.id)||typeof canEditRow!=='function'||!canEditRow(c.board.data.schedules.find(row=>row.id===resolved.id))))return;
    openAction(resolved);
  }
  on(list,'click',event=>{
    const target=event.target;
    if(!target||typeof target.closest!=='function'||!list.contains(target))return;
    const edit=target.closest('button[data-formal-schedule-edit]'),add=target.closest('button[data-formal-schedule-day-add]');
    if(edit&&list.contains(edit)&&!edit.disabled){const card=edit.closest('[data-formal-schedule-id],[data-formal-schedule-continuation-id]');if(card&&list.contains(card))dispatch({kind:'edit',id:card.dataset.formalScheduleId??card.dataset.formalScheduleContinuationId});return;}
    if(add&&list.contains(add)&&!add.disabled){dispatch({kind:'create',date:add.dataset.formalScheduleDayAdd,slot:18});return;}
    if(target.matches('ul[data-formal-schedule-slot-day]')&&list.dataset.formalScheduleCanCreate==='true'){
      const rect=target.getBoundingClientRect(),y=event.clientY-rect.top;
      if(Number.isFinite(y)&&rect.height>0&&y>=0&&y<rect.height)dispatch({kind:'create',date:target.dataset.formalScheduleSlotDay,slot:Math.floor(y/rect.height*48)});
    }
  });
  function changeFilter(key,value){
    const c=current();if(!c||c.blocked||!observed.filterValid)return;
    filter={...filter,[key]:value};render();
  }
  on(search,'input',event=>{if(!event.isComposing)changeFilter('query',search.value);});
  on(search,'compositionend',()=>changeFilter('query',search.value));
  on(assignee,'change',()=>changeFilter('assignee',assignee.value));
  on(category,'change',()=>changeFilter('category',category.value));
  on(reset,'click',()=>{const c=current();if(c&&!c.blocked&&observed.filterValid){filter=emptyScheduleFilterV1();render();}});
  function revealRecord(id){
    const c=current();if(!c||!observed.valid)return true;
    if(observed.matched.has(id))return true;
    if(c.blocked||!c.board.data.schedules.some(row=>row.id===id))return false;
    filter=emptyScheduleFilterV1();render('関連予定を表示するため絞り込みを解除しました。');
    return Boolean(current()&&observed.matched.has(id));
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
  clear();return Object.freeze({clear,render,syncControls,revealRecord});
}
