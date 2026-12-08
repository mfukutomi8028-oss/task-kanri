// Reuse one typed recurrence form for detailed creation and reviewed rule edits.
import {buildRecurringEditorRepeatV1} from '../../security/task-recurring-editor-model-v1.mjs';
import {taskRecurrenceJapanDayV1} from '../../security/task-recurrence-rule-v1.mjs';
const methods=[['daily','毎日'],['weekdays','平日'],['weekly','毎週'],['monthlyDay','毎月（日付）'],['monthlyNth','毎月（第何曜日）'],['monthEnd','月末'],['lastWeekday','月末の平日'],['yearly','毎年'],['dates','指定日']];
const days=['日','月','火','水','木','金','土'];
const defaultRepeat=()=>{const anchorDate=taskRecurrenceJapanDayV1(Date.now()),weekday=new Date(anchorDate+'T00:00:00Z').getUTCDay();return {method:'weekly',rule:{anchorDate,interval:1,weekdays:[weekday],nth:'1',weekday,monthDay:Number(anchorDate.slice(-2)),endMode:'unlimited',count:12,endDate:'',selectedDates:[]}};};
export function createTaskRecurrenceFieldsV1(group,document){
  const controls={},wrappers={};let baseline=null,creation=false,cadence=true;
  const legend=document.createElement('legend');legend.textContent='繰り返し設定';group.append(legend);
  function add(name,label,control){const wrapper=document.createElement('label');wrapper.append(document.createTextNode(label+' '),control);group.append(wrapper);controls[name]=control;wrappers[name]=wrapper;return control;}
  function select(name,label,options){const el=document.createElement('select');for(const [value,text] of options){const option=document.createElement('option');option.value=value;option.textContent=text;el.append(option);}return add(name,label,el);}
  function input(name,label,type='text',min,max){const el=document.createElement('input');el.type=type;if(min!==undefined){el.min=String(min);el.max=String(max);el.step='1';}return add(name,label,el);}
  const toggle=input('enabled','繰り返しを設定する','checkbox');
  select('method','周期',methods);input('anchorDate','基準日','date');input('interval','間隔','number',1,36);
  const weekly=document.createElement('div');weekly.setAttribute('role','group');weekly.setAttribute('aria-label','繰り返す曜日');const weekdays=days.map((day,index)=>{const label=document.createElement('label'),checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.value=String(index);label.append(checkbox,document.createTextNode(day));weekly.append(label);return checkbox;});group.append(weekly);
  select('nth','第何週',[['1','第1'],['2','第2'],['3','第3'],['4','第4'],['5','第5'],['last','最終']]);select('weekday','曜日',days.map((day,i)=>[String(i),day]));input('monthDay','日付','number',1,31);
  const dates=document.createElement('textarea');dates.rows=4;dates.maxLength=2400;dates.placeholder='YYYY-MM-DD';add('selectedDates','指定日（1行に1日、最大200日）',dates);
  select('endMode','終了条件',[['unlimited','期限なし'],['count','追加生成回数'],['date','終了日']]);input('count','追加生成回数（初回タスクを除く）','number',1,200);input('endDate','終了日','date');
  const notice=document.createElement('p');notice.className='hint';group.append(notice);
  function fill(repeat=null){baseline=repeat?structuredClone(repeat):null;const v=baseline??defaultRepeat();toggle.checked=!!baseline;controls.method.value=v.method;for(const key of ['anchorDate','interval','nth','weekday','monthDay','count','endDate'])controls[key].value=String(v.rule[key]);controls.endMode.value=v.rule.endMode==='dates'?'unlimited':v.rule.endMode;controls.selectedDates.value=v.rule.selectedDates.join('\n');for(const checkbox of weekdays)checkbox.checked=v.rule.weekdays.includes(Number(checkbox.value));}
  function render({visible=false,mutable=false,create=false,canEditCadence=true}={}){
    creation=create;cadence=canEditCadence;group.hidden=!visible;group.disabled=!visible||!mutable;
    const active=visible&&(!create||toggle.checked),method=controls.method.value,end=controls.endMode.value;
    const show=(key,shown,editable=true)=>{wrappers[key].hidden=!shown;controls[key].disabled=!shown||!mutable||!editable;};
    show('enabled',visible&&create);show('method',active,cadence);show('anchorDate',active,cadence);show('interval',active&&!['dates','weekdays'].includes(method),cadence);
    weekly.hidden=!(active&&method==='weekly');for(const checkbox of weekdays)checkbox.disabled=weekly.hidden||!mutable||!cadence;
    show('nth',active&&method==='monthlyNth',cadence);show('weekday',active&&method==='monthlyNth',cadence);show('monthDay',active&&method==='monthlyDay',cadence);show('selectedDates',active&&method==='dates',cadence);
    show('endMode',active&&method!=='dates');show('count',active&&method!=='dates'&&end==='count');show('endDate',active&&method!=='dates'&&end==='date');
    notice.hidden=!active;notice.textContent=active?(cadence?'完了時に次回タスクを生成します。未来の開始日は予約一覧に表示されます。':'生成済みの系列では終了条件のみ変更できます。'):'';
  }
  function read(){const draft=Object.fromEntries(Object.keys(controls).filter(k=>k!=='enabled').map(k=>[k,controls[k].value]));draft.weekdays=weekdays.filter(el=>el.checked).map(el=>el.value);return buildRecurringEditorRepeatV1(draft,baseline,cadence);}
  function clear(){baseline=null;toggle.checked=false;for(const key of Object.keys(controls))if(key!=='enabled')controls[key].value='';for(const checkbox of weekdays)checkbox.checked=false;render();}
  clear();return Object.freeze({fill,clear,render,read,enabled:()=>toggle.checked});
}
