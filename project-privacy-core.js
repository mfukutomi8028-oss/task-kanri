// 限定プロジェクト（選んだ人だけが見られるプロジェクト）へ移す・元へ戻すときに、何をどこへ書くかを決める計算。
// 限定プロジェクトは、ボードと同じ形の別の場所（roomsV2/p-…）にまるごと置く。いまの場所は全員が読める決まりで、一部だけは隠せないため。
// 通信はしない。読み取った内容（bundle）を受け取り、書き込む場所と値の組を返す。
(function installProjectPrivacyCore(root) {
  'use strict';
  if (root.WorkBoardProjectPrivacyCore) return;

  const clean = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const entries = value => Object.entries(clean(value)).filter(([, item]) => item && typeof item === 'object');
  const isPrivateBoard = id => /^p-[a-z0-9]{20,40}$/.test(String(id || ''));
  const list = value => Array.isArray(value) ? value.filter(Boolean) : Object.values(clean(value)).filter(Boolean);

  // このプロジェクトに属するもの。
  function belongings(bundle, projectId) {
    const shared = clean(bundle.shared);
    const tasks = new Set(entries(shared.tasks).filter(([, task]) => task.projectId === projectId).map(([id]) => id));
    return {
      tasks,
      schedules: entries(shared.schedules).filter(([, item]) => tasks.has(item.relatedTaskId)).map(([id]) => id),
      knowledge: entries(shared.knowledge).filter(([, item]) => tasks.has(item.taskId)).map(([id]) => id),
      logs: entries(bundle.worklogs).filter(([, item]) => tasks.has(item.task)).map(([id]) => id),
      documents: entries(bundle.documents?.index).filter(([, item]) => item.project === projectId).map(([id]) => id),
      files: Object.keys(clean(bundle.files))
    };
  }
  // 移せない理由。添付はサーバーが場所ごとに預かっているため、ここからは移せない。
  function blockOf(bundle, projectId) {
    const own = belongings(bundle, projectId), thrown = new Set(Object.values(clean(bundle.trash?.index)).map(item => item.ref));
    const files = own.files.filter(key => own.tasks.has(key.slice(2)) || own.documents.includes(key.slice(2)) || thrown.has(key.slice(2)));
    if (!bundle.shared?.projects?.[projectId]) return { error: 'not-found' };
    if (files.length) return { error: 'has-files', count: files.length };
    if (list(bundle.forms).some(form => form.project === projectId)) return { error: 'has-form' };
    return null;
  }

  // from から to へ移す変更。from と to は、それぞれのボードの場所（roomsV2/…）。
  // target は移す先の、いまの内容（新しい場所なら空）。members は移す先を見られる人の、番号と名前の組。
  function planMove({ from, to, projectId, bundle, target = {}, members = {} }) {
    const own = belongings(bundle, projectId), shared = clean(bundle.shared), there = clean(target.shared), changes = {}, guard = {};
    const move = (path, value) => {
      if (value === undefined || value === null) return;
      changes[`${to}/${path}`] = value; changes[`${from}/${path}`] = null;
    };
    const taken = [...own.tasks].some(id => there.tasks?.[id]) || Boolean(there.projects?.[projectId]) || own.documents.some(id => target.documents?.index?.[id]);
    if (taken) return { error: 'already-moved' };

    move(`shared/projects/${projectId}`, shared.projects?.[projectId]);
    // 番号は、移した先で空いていればそのまま使う。文書や会話に書いた「#12」が、別のタスクを指さないようにするため。
    const used = new Set(Object.values(clean(there.numbering?.ids)).map(Number)), numbers = clean(shared.numbering?.ids);
    let next = Math.max(1, Number(there.numbering?.next) || 1, own.tasks.size ? Number(shared.numbering?.next) || 1 : 1), renumbered = 0;
    const ordered = [...own.tasks].sort((a, b) => (Number(numbers[a]) || Infinity) - (Number(numbers[b]) || Infinity) || a.localeCompare(b));
    for (const id of ordered) {
      const task = shared.tasks[id], parent = task.parentId && !own.tasks.has(task.parentId) ? { parentId: '' } : {};
      move(`shared/tasks/${id}`, { ...task, ...parent });
      guard[id] = Number(task.revision) || 0;
      move(`shared/taskStarts/${id}`, shared.taskStarts?.[id]);
      move(`shared/workflowV152/archives/${id}`, shared.workflowV152?.archives?.[id]);
      move(`shared/workflowV152/duplicates/${id}`, shared.workflowV152?.duplicates?.[id]);
      move(`workTotals/${id}`, bundle.workTotals?.[id]);
      const free = Number(numbers[id]) && !used.has(Number(numbers[id])) ? Number(numbers[id]) : 0;
      if (Number(numbers[id]) && !free) renumbered += 1;
      const number = free || next++;
      used.add(number);
      changes[`${to}/shared/numbering/ids/${id}`] = number;
      changes[`${from}/shared/numbering/ids/${id}`] = null;
      // 前提と関連は、一緒に移るタスクどうしの分だけを引き継ぐ。
      for (const kind of ['dependencies', 'relations']) {
        const links = clean(shared.workflowV148?.[kind]?.[id]), kept = Object.keys(links).filter(other => links[other] && own.tasks.has(other));
        if (Object.keys(links).length) changes[`${from}/shared/workflowV148/${kind}/${id}`] = null;
        if (kept.length) changes[`${to}/shared/workflowV148/${kind}/${id}`] = Object.fromEntries(kept.map(other => [other, true]));
      }
      const watchers = clean(bundle.watchers?.[id]);
      for (const uid of Object.keys(watchers)) {
        changes[`${from}/watchers/${id}/${uid}`] = null;
        if (members[uid]) changes[`${to}/watchers/${id}/${uid}`] = members[uid];
      }
    }
    if (own.tasks.size) changes[`${to}/shared/numbering/next`] = Math.max(next, ...[...used].map(value => value + 1));
    // 残るタスクから、移ったタスクへの前提と関連を外す。
    for (const kind of ['dependencies', 'relations']) for (const [id, links] of entries(shared.workflowV148?.[kind])) {
      if (!own.tasks.has(id)) for (const other of Object.keys(links)) if (own.tasks.has(other)) changes[`${from}/shared/workflowV148/${kind}/${id}/${other}`] = null;
    }
    for (const id of own.schedules) move(`shared/schedules/${id}`, shared.schedules[id]);
    for (const id of own.knowledge) move(`shared/knowledge/${id}`, shared.knowledge[id]);
    for (const id of own.logs) move(`worklogs/${id}`, bundle.worklogs[id]);
    for (const id of own.documents) {
      for (const part of ['index', 'body']) move(`documents/${part}/${id}`, bundle.documents[part]?.[id]);
      // 残した版は、版ごとに書く決まり（まとめての上書きは Rules が断る）。
      for (const part of ['history', 'text']) for (const [revision, value] of Object.entries(bundle.documents[part]?.[id] || {})) if (value) move(`documents/${part}/${id}/${revision}`, value);
      if (bundle.documents.editing?.[id]) changes[`${from}/documents/editing/${id}`] = null;
    }
    for (const part of ['index', 'body']) for (const [key, value] of Object.entries(clean(bundle.trash?.[part]))) move(`trash/${part}/${key}`, value);
    return { changes, guard, renumbered, count: { tasks: own.tasks.size, documents: own.documents.length, schedules: own.schedules.length } };
  }

  // 新しい限定プロジェクトの、ボードとしての設定。分類や状態は元のボードと同じものから始める。
  function firstMeta(meta, { name, users, statuses = [] }) {
    const base = clean(meta), names = new Set(users);
    const pick = (value, keep) => { const next = Object.fromEntries(Object.entries(clean(value)).filter(keep)); return Object.keys(next).length ? next : null; };
    return Object.fromEntries(Object.entries({
      roomName: name, users, userColors: pick(base.userColors, ([user]) => names.has(user)), categories: list(base.categories),
      categoryStyles: list(base.categoryStyles), statuses: [...new Set([...statuses, ...list(base.statuses)])], taskTemplates: list(base.taskTemplates)
    }).filter(([, value]) => value && (!Array.isArray(value) || value.length)));
  }

  // 元のボードで人の権限が変わったとき、限定プロジェクトの側へ同じ更新で反映する分。
  // boards は、限定プロジェクトの番号と、そこを見られる人の一覧。管理者は、すべての限定プロジェクトを見られる。
  function followMembers(boards, uid, member) {
    const changes = {};
    for (const [id, members] of Object.entries(boards)) {
      const included = Boolean(members?.[uid]);
      if (!member && !included) continue;
      if (member && !included && member.role !== 'admin') continue;
      changes[`roomsV2/${id}/access/members/${uid}`] = member ? { role: member.role, name: member.name } : null;
      changes[`userBoards/${uid}/${id}`] = member ? true : null;
    }
    return changes;
  }

  root.WorkBoardProjectPrivacyCore = Object.freeze({ isPrivateBoard, belongings, blockOf, planMove, firstMeta, followMembers });
})(globalThis);
