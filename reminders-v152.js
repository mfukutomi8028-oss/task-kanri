// Ver.152 personal reminders: due notices and reliable acknowledgement.
(function installRemindersV152(){
  const W=window.WorkBoardWorkflowV152||window.WorkBoardWorkflowV150;if(!W)return;
  let scheduled=false,clearing=new Set();
  async function clearOne(id,expectedReminder,{quiet=false}={}){if(clearing.has(id))return false;clearing.add(id);const expected=expectedReminder===undefined?(W.reminderFor?.(id)||null):expectedReminder;try{const r=await W.writeReminder(id,null,undefined,expected);if(r?.ok){if(!quiet)W.notify('リマインダーを確認済みにしました。');schedule()}return Boolean(r?.ok)}finally{clearing.delete(id)}}
  async function clearCompleted(){const map=W.taskMap(),items=W.remindersFor?.()||{};for(const [id,item] of Object.entries(items)){const task=map.get(id);if(task&&W.isCompleted(task)&&!clearing.has(id))await clearOne(id,item,{quiet:true})}}
  // 時刻になった確認リマインダーは、本人が確認するまで共通のお知らせに残す。
  function notifyDue(){
    const center=window.WorkBoardReminderCenter;if(!center)return;
    const now=Date.now(),map=W.taskMap();
    const items=Object.entries(W.remindersFor?.()||{}).flatMap(([id,item])=>{
      const task=map.get(id);
      if(!task||W.isCompleted(task)||Number(item.at)>now)return[];
      return[{key:`task:${id}:${item.at}`,kind:'task',id,title:task.title||'名称未設定',note:item.note||'',at:Number(item.at),
        confirm:()=>clearOne(id,item)}];
    });
    center.sync('task',items);
    items.forEach(center.alertOnce);
  }
  // 次に時刻が来るリマインダーまで、待つ仕掛けは1つだけ持つ。
  let reminderTimeoutV363=0;
  function nextPersonalReminderBoundaryV363(now){
    const map=W.taskMap();
    return Object.entries(W.remindersFor?.()||{}).reduce((next,[id,item])=>{
      const task=map.get(id),at=Number(item?.at);
      return task&&!W.isCompleted(task)&&at>now&&at<next?at:next;
    },Infinity);
  }
  function armPersonalReminderV363(){
    if(reminderTimeoutV363){clearTimeout(reminderTimeoutV363);reminderTimeoutV363=0}
    const now=Date.now(),next=nextPersonalReminderBoundaryV363(now);
    if(!Number.isFinite(next))return;
    const delay=Math.min(next-now,2147483647);
    reminderTimeoutV363=setTimeout(()=>{reminderTimeoutV363=0;patch()},delay);
  }
  function patch(){clearCompleted();notifyDue();armPersonalReminderV363()}
  function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;patch()})}
  ['workflow-v152-update','workflow-v150-update'].forEach(name=>window.addEventListener(name,()=>{if(document.hidden)patch();else schedule()}));
  window.addEventListener('focus',schedule);
  window.addEventListener('pageshow',schedule);
  // 期限や完了の変更はタスク側から届く。
  const watchTasks=()=>window.WorkBoardPaletteBridge?.subscribe(()=>{if(document.hidden)patch();else schedule()});
  if(window.WorkBoardPaletteBridge)watchTasks();else window.addEventListener('workboard:canonical-bridge-ready',watchTasks,{once:true});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});
  patch();
})();
