// Ver.544: canonical duplicate merge of two tasks + workflow metadata in ONE room transaction.
// Presentation, confirmation, subscriptions, local cache, and post-commit relation/reminder cleanup remain in Classic.
// Preserve the preexisting read revisions and the cold Firebase null probe. No second task owner.
(function installDuplicateAtomicV544(root) {
  'use strict';
  if (root.WorkBoardDuplicateAtomicV544) return;
  function mergeComments(target,source){const out=[...(Array.isArray(target)?target:[])],seen=new Set(out.map(c=>String(c?.id||'')));for(const c of (Array.isArray(source)?source:[])){const id=String(c?.id||'');if(id&&seen.has(id))continue;out.push(c);if(id)seen.add(id)}return out.slice(-300)}
  function mergeChecklist(target,source){const out=[...(Array.isArray(target)?target:[])],seen=new Set(out.map(x=>String(x?.text||'').normalize('NFKC').trim()));for(const item of (Array.isArray(source)?source:[])){const key=String(item?.text||'').normalize('NFKC').trim();if(!key||seen.has(key))continue;out.push(item);seen.add(key)}return out.slice(0,120)}
  function buildMergedRecords(rawS,rawT,source,target,now,me){
    const sourceDesc=String(rawS.description||'').trim(),targetDesc=String(rawT.description||'').trim();let description=targetDesc;
    if(sourceDesc&&sourceDesc!==targetDesc&&!targetDesc.includes(sourceDesc))description=`${targetDesc}${targetDesc?'\n\n':''}---\n【重複タスク「${rawS.title||''}」から統合】\n${sourceDesc}`;
    const tags=[...new Set([...(Array.isArray(rawT.tags)?rawT.tags:[]),...(Array.isArray(rawS.tags)?rawS.tags:[])])],history=[...(Array.isArray(rawT.history)?rawT.history:[]),{id:`merge-${now}-${source}`,author:me,text:`「${rawS.title||''}」を重複タスクとして統合しました。`,createdAt:now}].slice(-80);
    const targetNext={...rawT,description,tags,comments:mergeComments(rawT.comments,rawS.comments),checklist:mergeChecklist(rawT.checklist,rawS.checklist),history,updatedAt:now,updatedBy:me,revision:Number(rawT.revision||0)+1};
    const sourceNext={...rawS,status:'完了',pinned:false,completedAt:Number(rawS.completedAt||0)||now,completedMemo:rawS.completedMemo||`重複として「${rawT.title||''}」へ統合`,duplicateOf:target,history:[...(Array.isArray(rawS.history)?rawS.history:[]),{id:`duplicate-${now}`,author:me,text:`「${rawT.title||''}」へ重複として統合しました。`,createdAt:now}].slice(-80),updatedAt:now,updatedBy:me,revision:Number(rawS.revision||0)+1};
    return{sourceNext,targetNext};
  }

  // Preparation only. Recompute against a complete authoritative snapshot in
  // a trusted atomic operation; never submit these updates piecemeal or treat
  // a browser-supplied scope or plan as authorization.
  function prepareScoped({scope,roomId,tasks,workflow,source,target,expectedSourceRevision,expectedTargetRevision,now}={}) {
    const fail=reason=>({ok:false,reason});
    const map=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
    const key=v=>typeof v==='string'&&v.length>0&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v)&&!['__proto__','constructor','prototype'].includes(v)&&new TextEncoder().encode(v).length<=768;
    const integer=v=>Number.isSafeInteger(v)&&v>=0;
    const has=(o,k)=>Object.hasOwn(o,k);
    if(scope?.status!=='bound'||!['editor','admin'].includes(scope.role)||!key(roomId)||scope.roomId!==roomId||!key(scope.uid)||!/^[A-Za-z0-9_-]{1,128}$/.test(scope.uid)||typeof scope.displayName!=='string'||!scope.displayName.length||scope.displayName.length>64)return fail('scope');
    if(!key(source)||!key(target)||source===target||!integer(now)||now===0||!integer(expectedSourceRevision)||!integer(expectedTargetRevision)||expectedSourceRevision===Number.MAX_SAFE_INTEGER||expectedTargetRevision===Number.MAX_SAFE_INTEGER)return fail('invalid-request');
    if(!map(tasks)||!has(tasks,source)||!has(tasks,target))return fail('missing-task');
    const rawS=tasks[source],rawT=tasks[target],me=scope.displayName;
    if(!map(rawS)||!map(rawT)||rawS.id!==source||rawT.id!==target)return fail('invalid-task');
    if(rawS.revision!==expectedSourceRevision||rawT.revision!==expectedTargetRevision)return fail('revision');
    if(workflow!==null&&(!map(workflow)||Object.keys(workflow).some(k=>!['dependencies','relations','archives','duplicates'].includes(k))||Object.values(workflow).some(v=>!map(v))))return fail('workflow');
    const {dependencies={},relations={},archives={},duplicates={}}=workflow||{};
    if(rawS.duplicateOf||rawT.duplicateOf||[source,target].some(id=>has(archives,id)||has(duplicates,id)))return fail('workflow');
    // Do not create a chain of hidden canonical targets or reinterpret corrupt metadata.
    if(Object.entries(duplicates).some(([id,value])=>!key(id)||!map(value)||!key(value.targetId)||id===value.targetId||value.targetId===source)||Object.values(tasks).some(value=>map(value)&&value.duplicateOf===source))return fail('duplicate-chain');
    const graphValid=graph=>Object.entries(graph).every(([id,row])=>key(id)&&map(row)&&Object.keys(row).length>0&&Object.entries(row).every(([peer,flag])=>key(peer)&&peer!==id&&flag===true));
    if(!graphValid(dependencies)||!graphValid(relations))return fail('invalid-graph');
    const row=(graph,id)=>has(graph,id)?graph[id]:{};
    if(Object.keys(row(dependencies,source)).length||Object.values(dependencies).some(value=>has(value,source)))return fail('source-dependency');
    const peers=new Set([...Object.keys(row(relations,source)),...Object.keys(row(relations,target)),...Object.entries(relations).filter(([,value])=>has(value,source)||has(value,target)).map(([id])=>id)]);
    peers.delete(source);peers.delete(target);
    if([...peers].some(id=>!has(tasks,id)||!map(tasks[id])))return fail('unknown-relation-task');
    // The existing merge builder has retention limits and de-duplicates
    // comments/checklist entries. Refuse potentially truncating or unsupported
    // shapes instead of discarding records from the canonical target.
    const list=(record,field)=>record[field]??[];
    if([rawS,rawT].some(record=>['tags','comments','checklist','history'].some(field=>!Array.isArray(list(record,field)))))return fail('unsupported-task-collection');
    if([rawS,rawT].some(record=>list(record,'history').length>=80)||list(rawS,'comments').length+list(rawT,'comments').length>300||list(rawS,'checklist').length+list(rawT,'checklist').length>120)return fail('merge-over-capacity');
    const {sourceNext,targetNext}=buildMergedRecords(rawS,rawT,source,target,now,me);
    const updates={['tasks/'+source]:sourceNext,['tasks/'+target]:targetNext,['workflowSharedV1/duplicates/'+source]:{targetId:target,mergedAt:now,mergedBy:me},['workflowSharedV1/archives/'+source]:{archivedAt:now,archivedBy:me,reason:'duplicate'}};
    // Move all incoming and outgoing source links to the canonical target in
    // the same plan, retaining unrelated graph rows. Do not move private data.
    if(Object.keys(row(relations,source)).length||Object.values(relations).some(value=>has(value,source))){
      const next=Object.fromEntries(Object.entries(relations).map(([id,value])=>[id,{...value}]));
      delete next[source];
      for(const [id,value] of Object.entries(next)){delete value[source];if(!Object.keys(value).length)delete next[id];}
      if(peers.size)next[target]=Object.fromEntries([...peers].map(id=>[id,true]));else delete next[target];
      for(const id of peers){if(!has(next,id))next[id]={};next[id][target]=true;}
      updates['workflowSharedV1/relations']=Object.keys(next).length?next:null;
    }
    return {ok:true,requiresTrustedCommit:true,updates};
  }

  function create({ roomId }) {
    if (typeof roomId !== 'string' || !roomId) throw new TypeError('A canonical room id is required');
    async function commit({ remote, source, target, expectedSourceRevision, expectedTargetRevision, now, me }) {
      if (!remote || typeof remote.ref !== 'function' || typeof remote.runTransaction !== 'function') {
        throw new TypeError('An active canonical remote connection is required');
      }
      const r=remote,roomRef=r.ref(r.db,'rooms/'+roomId);
      let conflictReason='';
      const tx=await r.runTransaction(roomRef,current=>{
        if(current===null){conflictReason='cold';return null}
        conflictReason='';
        const room=current&&typeof current==='object'?current:{},rawTasks=room.tasks&&typeof room.tasks==='object'?room.tasks:{},rawS=rawTasks[source],rawT=rawTasks[target];
        if(!rawS||!rawT){conflictReason='missing';return}
        if(Number(rawS.revision||0)!==expectedSourceRevision||Number(rawT.revision||0)!==expectedTargetRevision){conflictReason='revision';return}
        const rawWorkflow=room.workflowV152&&typeof room.workflowV152==='object'?room.workflowV152:{},rawDuplicates=rawWorkflow.duplicates&&typeof rawWorkflow.duplicates==='object'?rawWorkflow.duplicates:{},rawArchives=rawWorkflow.archives&&typeof rawWorkflow.archives==='object'?rawWorkflow.archives:{};
        if(rawDuplicates[source]||rawArchives[source]||rawDuplicates[target]||rawArchives[target]){conflictReason='workflow';return}
        const {sourceNext,targetNext}=buildMergedRecords(rawS,rawT,source,target,now,me),tasks={...rawTasks,[target]:targetNext,[source]:sourceNext},duplicates={...rawDuplicates,[source]:{targetId:target,mergedAt:now,mergedBy:me}},archives={...rawArchives,[source]:{archivedAt:now,archivedBy:me,reason:'duplicate'}};
        return{...room,tasks,workflowV152:{...rawWorkflow,duplicates,archives}};
      },{applyLocally:false});
      const committedValue=tx.snapshot?.val?.();
      if(tx.committed&&committedValue===null)return{ok:false,conflict:true,reason:'missing'};
      if(!tx.committed)return{ok:false,conflict:true,reason:conflictReason||'aborted'};
      const committed=committedValue||{},sourceNext=committed.tasks?.[source],targetNext=committed.tasks?.[target],duplicate=committed.workflowV152?.duplicates?.[source],archive=committed.workflowV152?.archives?.[source];
      if(Number(sourceNext?.revision||0)!==expectedSourceRevision+1||Number(targetNext?.revision||0)!==expectedTargetRevision+1||duplicate?.targetId!==target||archive?.reason!=='duplicate')throw new Error('統合結果を共同データで確認できませんでした。画面を更新して状態を確認してください。');
      return{ok:true};
    }
    return Object.freeze({ commit });
  }
  root.WorkBoardDuplicateAtomicV544 = Object.freeze({ create, buildMergedRecords, prepareScoped });
})(window);
