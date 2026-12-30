// 権限によって使えない操作を画面に出さないための一覧。実際に書けるかどうかは Rules が決める。
//   add   登録のみ（タスクの登録とコメント、自分のToDo）
//   view  閲覧者（見るだけ。自分のToDoは使える）
(function installOriginRoleView(root) {
  'use strict';
  if (root.WorkBoardOriginRoleView) return;
  const EDITS = ['task-done', 'task-check', 'task-copy', 'task-inline-status', 'task-archive', 'task-knowledge', 'task-reason', 'task-done-memo', 'task-schedule-new', 'related-event-menu', 'related-event-edit',
    'related-event-manage', 'related-event-unlink', 'workflow-add', 'workflow-remove', 'duplicate-merge', 'duplicate-pick', 'duplicate-clear', 'bulk-toggle', 'bulk-edit', 'bulk-done', 'bulk-status-apply',
    'task-select-shown', 'schedule-copy', 'schedule-move-open', 'memo-task', 'archive-restore', 'template-new', 'template-edit', 'category-style-save', 'management-write', 'comment-reaction'];
  const SHARED = ['tasks', 'events', 'memos', 'knowledge'];
  const pick = value => `[data-action="${value}"]`;
  const closed = [...EDITS.map(pick), ...['edit', 'delete', 'list-quick-edit'].flatMap(action => SHARED.map(kind => `${pick(action)}[data-kind="${kind}"]`)),
    ...['events', 'memos', 'knowledge'].map(kind => `${pick('new')}[data-kind="${kind}"]`), `${pick('tool-tab')}[data-value="settings"]`, '.task-select-check'];
  const rule = (rights, selectors) => `${selectors.map(selector => `:host([data-rights="${rights}"]) ${selector}`).join(',')}{display:none!important}`;
  const css = `
${rule('add', closed)}
${rule('view', [...closed, `${pick('new')}[data-kind="tasks"]`])}
.role-note{margin:0 0 14px;padding:11px 13px;border-radius:9px;background:var(--accent-bg);color:var(--ink);font-size:13px;line-height:1.7}`;
  const rightsOf = snapshot => snapshot.canEdit !== false ? '' : snapshot.canAdd ? 'add' : 'view';
  root.WorkBoardOriginRoleView = Object.freeze({
    css,
    apply(host, snapshot) { const rights = rightsOf(snapshot); if ((host.dataset.rights || '') !== rights) { if (rights) host.dataset.rights = rights; else delete host.dataset.rights; } },
    newTaskNote: snapshot => rightsOf(snapshot) === 'add' ? '<p class="role-note">登録したあとの内容は、編集できる人だけが変えられます。直したいことは、コメントで伝えてください。</p>' : ''
  });
})(window);
