// Ver.182 duplicate merge extracted from archive-duplicate-v153.js without changing merge behavior.
(function installDuplicateMergeV182(){
  const W=window.WorkBoardWorkflowV152;if(!W)return;
  const duplicateAtomic=window.WorkBoardDuplicateAtomicV544.create({roomId:W.ROOM_ID});
  const duplicatePostCommit=window.WorkBoardDuplicateCleanupV546.create({
    getRelations:id=>W.relationIds?.(id)||[],
    writeRelations:(id,ids)=>W.writeRelations?.(id,ids),
    writeReminder:(id,item)=>W.writeReminder?.(id,item),
    log:(...args)=>console.warn(...args)
  });
      function dependencyUse(id){const map=W.taskMap(),own=(W.depIds?.(id)||[]).length,others=[...map.keys()].filter(other=>other!==id&&(W.depIds?.(other)||[]).includes(id));return{own,others}}
  function syncDuplicateCache(source,target,now,me){
    try{
      const side=W.v152;if(!side)return;
      side.duplicates||={};side.archives||={};
      side.duplicates[source]={targetId:target,mergedAt:now,mergedBy:me};
      side.archives[source]={archivedAt:now,archivedBy:me,reason:'duplicate'};
      localStorage.setItem(`work-board-workflow-v152:${W.ROOM_ID}`,JSON.stringify(side));
      window.dispatchEvent(new CustomEvent('workflow-v152-update'));
    }catch(_){ }
  }
  async function mergeDuplicate(sourceId,targetId){
    const source=String(sourceId),target=String(targetId);if(!source||!target||source===target)return{ok:false};
    const map=W.taskMap(),s=map.get(source),t=map.get(target);if(!s||!t){W.notify('統合対象のタスクを確認できませんでした。',true);return{ok:false}}
    const deps=dependencyUse(source);if(deps.own||deps.others.length){W.notify('このタスクは前提タスク関係に使われています。誤って作業順序を変えないよう、前提タスク設定を整理してから重複統合してください。',true);return{ok:false}}
    if(!confirm(`「${s.title}」を「${t.title}」へ重複として統合しますか？\n\n元タスクは完了・アーカイブされ、説明・コメント・タグ・チェックリストを統合先へ引き継ぎます。`))return{ok:false,cancelled:true};
    const r=await W.ensureRemote?.(),now=Date.now(),me=W.currentUser?.()||'';if(!r){W.notify('重複統合は共同編集ONで利用できます。',true);return{ok:false}}
    try{
      const expectedSourceRevision=Number(s.revision||0),expectedTargetRevision=Number(t.revision||0);
      const result=await duplicateAtomic.commit({remote:r,source,target,expectedSourceRevision,expectedTargetRevision,now,me});
      if(!result.ok){
        if(result.reason==='missing')W.notify('統合対象のタスクが共同データ上に見つかりません。画面を更新して再試行してください。',true);
        else W.notify('他の利用者による更新を検出しました。最新内容を確認してから再試行してください。',true);
        return result;
      }
      syncDuplicateCache(source,target,now,me);
      // The atomic task merge is committed; subsequent relation/reminder writes
      // cannot roll it back. Never return ok:false and imply a safe re-merge.
      const cleanup=await duplicatePostCommit.run(source,target);
      if(!cleanup.ok){
        W.notify('重複タスクの統合本体は保存されましたが、関連タスク設定またはリマインダーの整理が未完了です。設定を確認してください。統合操作を再実行しないでください。',true);
        return{ok:true,cleanupPending:true,pending:[...cleanup.pending]};
      }
      W.notify('重複タスクを統合しました。');return{ok:true};
    }catch(e){console.warn('Ver.182 duplicate merge failed',e);W.notify(String(e?.message||'重複統合に失敗しました。'),true);return{ok:false,error:String(e?.message||e)}}
  }
  window.WorkBoardDuplicateV182=Object.freeze({mergeDuplicate});
})();
