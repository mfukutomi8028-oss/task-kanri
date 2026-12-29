// ごみ箱の計算。消したものを戻すときに、何をどこへ書くか、どのつながりが戻らないかを決める。通信はしない。
(function installTrashCore(root) {
  'use strict';
  if (root.WorkBoardTrashCore) return;
  const DAYS = 30, DAY = 86400000, MAX_DEPTH = 3;
  // 種類ごとの元の場所。ボードの場所（roomsV2/…）から見た位置で書く。
  const KINDS = Object.freeze({
    task: { label: 'タスク', place: 'shared/tasks/' }, schedule: { label: '予定', place: 'shared/schedules/' }, memo: { label: '業務メモ', place: 'shared/businessMemos/' },
    knowledge: { label: 'ナレッジ', place: 'shared/knowledge/' }, document: { label: '文書', place: 'documents/index/' }, project: { label: 'プロジェクト', place: 'shared/projects/' }
  });
  const clean = value => value && typeof value === 'object' ? value : {};
  const revisionOf = value => Number(value?.revision) || 0;
  const keyOf = (kind, id) => `${kind}-${id}`, placeOf = (kind, id) => KINDS[kind].place + id;
  const daysLeft = (item, now) => Math.max(0, Math.ceil((item.at + DAYS * DAY - now) / DAY));

  // current は { shared, documents: 文書の一覧, trash: ごみ箱の一覧 }。by は戻す人の名前。
  // 戻り値は { changes, guard, lost } か { error }。guard は、書くときに版が変わっていないかを確かめる分。
  function planRestore({ kind, id, body, current, by, now, historyId }) {
    const shared = clean(current.shared), tasks = clean(shared.tasks), projects = clean(shared.projects), trash = clean(current.trash);
    const changes = {}, guard = {}, lost = [], waiting = (type, other) => Boolean(trash[keyOf(type, other)]);
    const next = record => ({ ...record, revision: revisionOf(record) + 1 });
    if (kind === 'document' ? clean(current.documents)[id] : clean(shared[{ task: 'tasks', schedule: 'schedules', memo: 'businessMemos', knowledge: 'knowledge', project: 'projects' }[kind]])[id]) return { error: 'exists' };

    if (kind === 'memo' || kind === 'project') changes[placeOf(kind, id)] = next(body.record);
    if (kind === 'schedule') {
      const record = next(body.record);
      if (record.relatedTaskId && !tasks[record.relatedTaskId]) { record.relatedTaskId = ''; lost.push('関連するタスク'); }
      changes[placeOf(kind, id)] = record;
    }
    if (kind === 'knowledge') {
      const record = next(body.record), task = tasks[record.taskId];
      if (task && (!task.knowledgeId || task.knowledgeId === id)) {
        if (!task.knowledgeId) { changes[`shared/tasks/${record.taskId}`] = { ...next(task), knowledgeId: id }; guard[record.taskId] = revisionOf(task); }
      } else if (record.taskId) { record.taskId = ''; lost.push('元のタスク'); }
      changes[placeOf(kind, id)] = record;
    }
    if (kind === 'document') {
      if (!projects[body.index.project]) return { error: waiting('project', body.index.project) ? 'project-first' : 'project-gone' };
      const index = { ...body.index }, documents = clean(current.documents);
      if (index.parent && documents[index.parent]?.project !== index.project) { delete index.parent; lost.push('上の文書'); }
      changes[`documents/index/${id}`] = index; changes[`documents/body/${id}`] = body.body;
      for (const part of ['history', 'text']) for (const [revision, value] of Object.entries(clean(body[part]))) changes[`documents/${part}/${id}/${revision}`] = value;
      // 消したときに1段上へ移った文書を、下へ戻す。その後に別の場所へ動かしたものは、そのままにする。
      const below = (body.children || []).filter(child => documents[child] && (documents[child].parent || '') === (body.index.parent || ''));
      for (const child of below) changes[`documents/index/${child}/parent`] = id;
      if (below.length < (body.children || []).length) lost.push('下の文書の一部');
    }
    if (kind === 'task') {
      const record = next(body.record), project = projects[record.projectId], parent = tasks[record.parentId];
      const before = record.parentId || '';
      if (record.projectId && !project) { Object.assign(record, { projectId: '', milestoneId: '', parentId: '' }); lost.push('プロジェクト'); }
      else {
        if (record.milestoneId && !clean(project?.milestones)[record.milestoneId]) { record.milestoneId = ''; lost.push('マイルストーン'); }
        if (record.parentId && !(parent && (parent.projectId || '') === (record.projectId || ''))) { record.parentId = ''; lost.push('親タスク'); }
      }
      const depth = task => { let count = 0, seen = new Set(); for (let at = task; at?.parentId && tasks[at.parentId] && !seen.has(at.parentId); at = tasks[at.parentId]) { seen.add(at.parentId); count += 1; } return count; };
      const height = (top, left = MAX_DEPTH) => left ? Math.max(0, ...Object.entries(tasks).filter(([, task]) => task?.parentId === top).map(([child]) => 1 + height(child, left - 1))) : 0;
      if (record.parentId && depth(record) + 1 > MAX_DEPTH) { record.parentId = ''; lost.push('親タスク'); }

      // 子タスクは、消したときに1つ上へ移っている。その後に動かしていないものだけを戻す。
      const children = (body.children || []).filter(child => tasks[child] && (tasks[child].projectId || '') === (record.projectId || '')
        && [before, id, ''].includes(tasks[child].parentId || '') && depth(record) + 1 + height(child) < MAX_DEPTH + 1);
      for (const child of children) {
        if (tasks[child].parentId === id) continue;
        changes[`shared/tasks/${child}`] = { ...next(tasks[child]), parentId: id }; guard[child] = revisionOf(tasks[child]);
      }
      if (children.length < (body.children || []).length) lost.push('子タスクの一部');

      const schedules = (body.schedules || []).filter(other => clean(shared.schedules)[other] && !shared.schedules[other].relatedTaskId);
      for (const other of schedules) changes[`shared/schedules/${other}`] = { ...next(shared.schedules[other]), relatedTaskId: id };
      if (schedules.length < (body.schedules || []).length) lost.push('関連する予定の一部');

      for (const [other, value] of Object.entries(clean(body.knowledge))) if (!clean(shared.knowledge)[other]) changes[`shared/knowledge/${other}`] = value;
      if (record.knowledgeId && !clean(shared.knowledge)[record.knowledgeId] && !clean(body.knowledge)[record.knowledgeId]) { record.knowledgeId = ''; lost.push('ナレッジ'); }

      // 前提と関連は、消した後も保存先に残っている。相手がもう戻らないものだけを外す。
      let cut = 0;
      for (const type of ['dependencies', 'relations']) for (const other of Object.keys(clean(shared.workflowV148?.[type]?.[id]))) {
        if (!tasks[other] && !waiting('task', other)) { changes[`shared/workflowV148/${type}/${id}/${other}`] = null; cut += 1; }
      }
      if (cut) lost.push(`前提・関連タスク${cut}件`);

      // 繰り返しの1回だけを消すと、次回分ができている。戻したタスクから次回分をもう1つ作らないように、つなぐ。
      const series = record.recurrenceRule?.seriesId, date = record.recurrenceRule?.occurrenceDate || '';
      if (series && (!record.nextRecurringTaskId || !tasks[record.nextRecurringTaskId])) {
        const later = Object.entries(tasks).filter(([, task]) => task?.recurrenceRule?.seriesId === series && (task.recurrenceRule.occurrenceDate || '') > date)
          .sort(([, a], [, b]) => a.recurrenceRule.occurrenceDate.localeCompare(b.recurrenceRule.occurrenceDate))[0];
        record.nextRecurringTaskId = later?.[0] || '';
      }
      if (body.start && !clean(shared.taskStarts)[id]) changes[`shared/taskStarts/${id}`] = body.start;
      record.history = [...(Array.isArray(record.history) ? record.history : Object.values(clean(record.history))), { id: historyId, author: by, text: `ごみ箱から戻しました。${lost.length ? `（戻らなかったつながり：${lost.join('、')}）` : ''}`, createdAt: now }].slice(-80);
      Object.assign(record, { updatedAt: now, updatedBy: by });
      changes[`shared/tasks/${id}`] = record; guard[id] = -1;
    }
    return { changes, guard, lost };
  }
  root.WorkBoardTrashCore = Object.freeze({ DAYS, DAY, KINDS, keyOf, placeOf, daysLeft, planRestore });
})(globalThis);
