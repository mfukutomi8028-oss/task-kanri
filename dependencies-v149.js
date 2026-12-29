// Ver.149 prerequisite-task semantics and completion guard.
(function installDependenciesV149(){
  const W=window.WorkBoardWorkflowV149||window.WorkBoardWorkflowV148;if(!W)return;
  function blockers(id,map=W.taskMap()){return W.activeBlockers(String(id||''),map)}
  function dependencyReady(){return typeof W.dependencyStateReady==='function'?W.dependencyStateReady():true}
  function dependencyState(){return typeof W.dependencyState==='function'?W.dependencyState():'ready'}
  function blockerNames(id,map=W.taskMap()){return blockers(id,map).map(t=>String(t?.title||'名称未設定'))}
  function blockerMessage(id,map=W.taskMap()){const names=blockerNames(id,map),shown=names.slice(0,2).map(x=>`「${x}」`).join('、'),more=names.length>2?`ほか${names.length-2}件`:'';return `完了できません。前提タスク${shown?` ${shown}${more}`:''}が未完了です。先に完了するか、前提タスク設定を解除してください。`}
  function guardCompletion(id,{silent=false}={}){if(!id)return false;if(!dependencyReady()){if(!silent)W.notify(dependencyState()==='error'?'前提タスク情報を確認できないため完了できません。通信状態を確認して再試行してください。':'前提タスク情報を確認中です。少し待ってから再試行してください。',true);return true}const active=blockers(id);if(!active.length)return false;if(!silent)W.notify(blockerMessage(id),true);return true}
  function reaches(start,target,seen=new Set()){const s=String(start||''),t=String(target||'');if(!s||!t)return false;if(s===t)return true;if(seen.has(s))return false;seen.add(s);return W.depIds(s).some(next=>reaches(next,t,seen))}
  function wouldCycle(taskId,candidateId){return reaches(candidateId,taskId,new Set())}
  window.WorkBoardCompletionGuardV149={guardCompletion,blockers,wouldCycle};
})();
