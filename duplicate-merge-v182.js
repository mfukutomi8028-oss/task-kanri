// Ver.182 duplicate merge extracted from archive-duplicate-v153.js without changing merge behavior.
(function installDuplicateMergeV182(){
  const boardStorage = () => window.WorkBoardStorageV1 ?? localStorage;
  const W=window.WorkBoardWorkflowV152;if(!W)return;
  const duplicateAtomic=window.WorkBoardDuplicateAtomicV544.create({roomId:W.ROOM_ID});
  const duplicatePostCommit=window.WorkBoardDuplicateCleanupV546.create({
    getRelations:id=>W.relationIds?.(id)||[],
    writeRelations:(id,ids)=>W.writeRelations?.(id,ids),
    writeReminder:(id,item)=>W.writeReminder?.(id,item),
    log:(...args)=>console.warn(...args)
  });
  let scheduled=false;
  const esc=v=>String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  function detailId(detail){const key=detail?.querySelector?.('[data-action="delete"]')?.dataset?.operationKey||'';return key.startsWith('task-delete:')?key.slice(12):''}
  function dependencyUse(id){const map=W.taskMap(),own=(W.depIds?.(id)||[]).length,others=[...map.keys()].filter(other=>other!==id&&(W.depIds?.(other)||[]).includes(id));return{own,others}}
  function syncDuplicateCache(source,target,now,me){
    try{
      const side=W.v152;if(!side)return;
      side.duplicates||={};side.archives||={};
      side.duplicates[source]={targetId:target,mergedAt:now,mergedBy:me};
      side.archives[source]={archivedAt:now,archivedBy:me,reason:'duplicate'};
      boardStorage().setItem(`work-board-workflow-v152:${W.ROOM_ID}`,JSON.stringify(side));
      window.dispatchEvent(new CustomEvent('workflow-v152-update'));
    }catch(_){ }
  }
  const formalMergeErrors=Object.freeze({
    'write-not-available':'ログイン版の重複統合は現在利用できません。接続状態と権限を確認してください。',
    'duplicate-pending-recurrence':'未完了の繰り返しタスクは統合できません。今回分を完了またはスキップしてから統合してください。',
    'duplicate-source-dependency':'このタスクは前提タスク関係に使われています。前提タスク設定を整理してから重複統合してください。',
    'duplicate-chain':'すでに重複統合に使われているタスクのため、統合できません。',
    'duplicate-archived':'アーカイブ済みのタスクは統合できません。復元してから統合してください。',
    'duplicate-over-capacity':'コメント・チェックリスト・履歴の件数が上限を超えるため、記録を失わずに統合できません。',
    'unknown-task-reference':'統合対象のタスクが共同データ上に見つかりません。画面を更新して再試行してください。'
  });
  async function mergeFormal(source,target,sourceRevision,targetRevision){
    const result=await W.writeScopedShared('merge-duplicate',source,target,sourceRevision,targetRevision);
    if(!result.ok){
      W.notify(result.conflict?'他の利用者による更新を検出しました。最新内容を確認してから再試行してください。':formalMergeErrors[result.error]||'重複統合の保存を確認できませんでした。最新の内容を確認してから再試行してください。',true);
      return result;
    }
    // Existing subscriptions deliver the committed records. A personal reminder
    // stays with its owner and is already ignored for a completed task.
    W.notify('重複タスクを統合しました。');document.getElementById('closeDetail')?.click();window.WorkBoardArchiveV182?.renderAll?.();
    return result;
  }
  async function mergeDuplicate(sourceId,targetId){
    const source=String(sourceId),target=String(targetId);if(!source||!target||source===target)return{ok:false};
    const map=W.taskMap(),s=map.get(source),t=map.get(target);if(!s||!t){W.notify('統合対象のタスクを確認できませんでした。',true);return{ok:false}}
    const deps=dependencyUse(source);if(deps.own||deps.others.length){W.notify('このタスクは前提タスク関係に使われています。誤って作業順序を変えないよう、前提タスク設定を整理してから重複統合してください。',true);return{ok:false}}
    const formal=typeof boardStorage().readScope==='function';
    if(formal&&(s.recurrence||'none')!=='none'&&!W.isCompleted(s)){W.notify(formalMergeErrors['duplicate-pending-recurrence'],true);return{ok:false,error:'duplicate-pending-recurrence'}}
    if(!confirm(`「${s.title}」を「${t.title}」へ重複として統合しますか？\n\n元タスクは完了・アーカイブされ、説明・コメント・タグ・チェックリストを統合先へ引き継ぎます。`))return{ok:false,cancelled:true};
    // The legacy room-root merge must never run under formal scoped login. The
    // scoped writer commits every leaf, including moved relations, atomically.
    if(formal)return mergeFormal(source,target,Number(s.revision||0),Number(t.revision||0));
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
        window.WorkBoardArchiveV182?.renderAll?.();
        return{ok:true,cleanupPending:true,pending:[...cleanup.pending]};
      }
      W.notify('重複タスクを統合しました。');document.getElementById('closeDetail')?.click();window.WorkBoardArchiveV182?.renderAll?.();return{ok:true};
    }catch(e){console.warn('Ver.182 duplicate merge failed',e);W.notify(String(e?.message||'重複統合に失敗しました。'),true);return{ok:false,error:String(e?.message||e)}}
  }
  function patchDetail(){
    const detail=document.getElementById('detailBody');if(!detail||detail.classList.contains('empty'))return;
    const id=detailId(detail),task=W.taskMap().get(id);if(!task)return;
    if(W.duplicateOf?.(id)||W.isArchived?.(id)){detail.querySelector('.workflow-duplicate-form-v152')?.remove();return}
    const section=detail.querySelector('.workflow-organize-v153');if(!section){window.WorkBoardArchiveV182?.renderAll?.();return}
    const map=W.taskMap(),latest=Math.max(0,...[...map.values()].map(t=>Number(t.updatedAt||0))),sig=`${id}|${task.status||''}|${task.revision||0}|${latest}|${map.size}`;let form=section.querySelector('.workflow-duplicate-form-v152');if(form?.dataset.signature===sig)return;form?.remove();
    const candidates=[...map.values()].filter(t=>t&&String(t.id)!==id&&!W.isArchived?.(t.id)&&!W.duplicateOf?.(t.id)).sort((a,b)=>Number(b.updatedAt||0)-Number(a.updatedAt||0));
    form=document.createElement('div');form.className='workflow-duplicate-form-v152';form.dataset.signature=sig;
    form.innerHTML=`<label><span>重複として統合</span><select data-duplicate-target-v153><option value="">統合先タスクを選択</option>${candidates.map(t=>`<option value="${esc(t.id)}">${esc(t.title||'名称未設定')}［${esc(t.status||'')}］</option>`).join('')}</select></label><button type="button" class="ghost-button" data-merge-duplicate-v153>重複として統合</button>`;
    const note=section.querySelector('.workflow-organize-note-v152');note?note.insertAdjacentElement('beforebegin',form):section.appendChild(form);
    form.querySelector('[data-merge-duplicate-v153]')?.addEventListener('click',()=>{const target=form.querySelector('[data-duplicate-target-v153]')?.value||'';if(!target)return W.notify('統合先タスクを選択してください。',true);mergeDuplicate(id,target)});
  }
  function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;patchDetail()})}
  window.WorkBoardDuplicateV182=Object.freeze({mergeDuplicate,schedule});
  window.addEventListener('workflow-v152-update',schedule);
  window.addEventListener('workboard:archive-v182-detail-rendered',schedule);
  const detailRoot=document.getElementById('detailBody');if(detailRoot)new MutationObserver(m=>{if(m.some(x=>x.addedNodes.length||x.removedNodes.length||x.type==='attributes'))schedule()}).observe(detailRoot,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden']});
  patchDetail();
})();