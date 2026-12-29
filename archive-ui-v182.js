// 完了から90日たったタスクを、自動でアーカイブへ移す。画面はOriginが受け持つ。
(function installAutoArchive(){
  const W=window.WorkBoardWorkflowV152;if(!W)return;
  const AUTO_ARCHIVE_DAYS=90,DAY=86400000;
  async function autoArchive(){
    if(window.WorkBoardSession.current().canEdit===false)return;
    const cutoff=Date.now()-AUTO_ARCHIVE_DAYS*DAY;
    const targets=[...W.taskMap().values()].filter(t=>t&&W.isCompleted(t)&&Number(t.completedAt||0)>0&&Number(t.completedAt)<cutoff&&!W.isArchived?.(t.id)&&!W.duplicateOf?.(t.id)).slice(0,20);
    for(const task of targets)await W.archiveTask(task.id,'auto');
  }
  setTimeout(autoArchive,2500);setInterval(autoArchive,6*60*60*1000);
})();
