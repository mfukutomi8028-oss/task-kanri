// タスク詳細のコメント。投稿、返信、編集、削除と、状態・担当・期限の同時変更を受け持つ。
// 保存は app.js（task.comment、comment.edit、comment.delete）が1回の書き込みで行い、ここでは画面だけを扱う。
(function installOriginComments(root) {
  'use strict';
  const rich = root.WorkBoardRichText;
  if (!rich || root.WorkBoardOriginComments) return;

  const TYPES = ['作業メモ', '業者回答', '確認依頼', '申し送り'], RECENT = 5, DRAFT_DELAY = 400;
  const FIELDS = Object.freeze({ status: '状態', assignee: '担当', dueDate: '期限', dueTime: '時刻' });

  const css = `
.origin-comment-list li.is-found{outline:2px solid var(--accent);outline-offset:4px;border-radius:8px}
.origin-comments .comment-form{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
.origin-comments .comment-form .form-field{margin:0}
.comment-body .origin-note-editable{min-height:116px;font-size:15px;line-height:1.8}
.comment-body .origin-note-format-tools{padding-top:0}
.comment-changes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:10px;border:0;margin:0;padding:0;min-width:0}
.comment-changes legend{padding:0 0 8px;font-size:12px;font-weight:700;color:var(--ink-soft)}
.comment-changes legend small{font-weight:500;color:var(--muted)}
.comment-summary{margin:0;padding:10px 12px;border-radius:9px;background:var(--accent-bg);color:var(--accent-dark);font-size:13px;font-weight:650;line-height:1.7}
.comment-summary[hidden]{display:none}
.comment-changed{display:flex;flex-wrap:wrap;gap:4px 14px;margin:0 0 9px;padding:0;list-style:none;font-size:13px;color:var(--ink-soft)}
.origin-comment-list .comment-changed li{padding:0;border:0;border-radius:0;background:none}
.comment-changed b{color:var(--ink);font-weight:700}
.comment-edited{font-size:11px;color:var(--muted)}
.comment-deleted{margin:0;color:var(--muted);font-size:13px}
.origin-comment-list .rich-text blockquote{font-size:inherit;line-height:inherit}
.comment-edit{display:grid;gap:10px}
.comment-edit-actions,.comment-send{display:flex;flex-wrap:wrap;align-items:center;gap:9px}
.comment-send .primary-button{min-width:150px}
.comment-notified{margin:9px 0 0;font-size:12px;color:var(--muted)}`;

  function create({ mount, esc, icon, notify, getSnapshot, findTask, send, isBusy, confirm, people, drafts, dateControl, attachDates }) {
    const $ = selector => mount.querySelector(selector);
    const bridge = () => root.WorkBoardOriginCommentBridge;
    const editors = new WeakMap(), openThreads = new Set();
    let draftTimer = 0, editing = null, pending = null;

    const form = () => $('#originCommentForm');
    const dirtyText = target => Boolean(editors.get(target)?.getText().trim());
    const isMine = comment => comment.author === getSnapshot().currentUser;
    function read(taskId) { return (bridge()?.readComments(taskId) || []).slice().reverse(); }
    const count = taskId => read(taskId).filter(comment => !comment.deletedAt).length;
    // 新しい順の一覧に出す本文。書式は本文と一致するときだけ使われる。
    const body = comment => rich.markup(comment.text || '', comment.format);
    const baseOf = task => {
      const source = getSnapshot().tasks.find(item => item.id === task.id) || {};
      return { status: source.status || '', assignee: source.assignee || '', dueDate: source.dueDate || '', dueTime: source.dueTime || '' };
    };

    // ---- 投稿欄 ------------------------------------------------------------
    function attach(target, value = '', format = null, onChange = () => {}) {
      const textarea = target.elements.text;
      textarea.value = value;
      editors.set(target, root.WorkBoardOriginNoteEditorV671.attach(textarea, { format, onChange, showInstruction: false, choicesBar: false, lineTools: true }));
    }
    const phrases = root.WorkBoardOriginCommentPhrases.create({ mount, esc, icon, notify, getSnapshot, insert: (target, text) => editors.get(target)?.insert(text) });
    const options = (values, current) => [...new Set([current, ...values])].filter(Boolean)
      .map(value => `<option value="${esc(value)}" ${value === current ? 'selected' : ''}>${esc(value)}</option>`).join('');
    function formMarkup(task) {
      const snapshot = getSnapshot(), base = baseOf(task);
      if (!snapshot.canEdit && !snapshot.canAdd) return '';
      return `<form id="originCommentForm" class="comment-form" data-id="${esc(task.id)}" data-owner-room="${esc(snapshot.roomId)}" data-owner-user="${esc(snapshot.currentUser)}" data-base="${esc(JSON.stringify(base))}">
<input type="hidden" name="replyTo"/><p id="originReplyContext" class="quiet-small" hidden></p>
<div class="form-field comment-body"><label for="originCommentText">コメント</label><textarea id="originCommentText" name="text" maxlength="6000" placeholder="対応状況や申し送りを入力"></textarea></div>
<fieldset class="comment-changes"><legend>${snapshot.canEdit ? 'コメントと一緒に変える <small>変えない項目は、そのままで構いません</small>' : 'コメントの種類'}</legend>
<label class="form-field">種類<select name="commentType">${TYPES.map(type => `<option>${type}</option>`).join('')}</select></label>
${snapshot.canEdit ? `<label class="form-field">状態<select name="status">${options(root.WorkBoardProjectCore.taskStatuses(snapshot, task.projectId), base.status)}</select></label>
<label class="form-field">担当<select name="assignee">${options(snapshot.assignees, base.assignee)}</select></label>
<label class="form-field">期限日${dateControl('dueDate', base.dueDate)}</label>
<label class="form-field">期限時刻<input type="time" name="dueTime" value="${esc(base.dueTime)}"/></label>` : ''}</fieldset>
${people.markup()}
<p class="comment-summary" role="status" hidden></p><p class="origin-schedule-error" role="alert" hidden></p>
${phrases.markup()}<div class="comment-send"><button class="primary-button" type="submit">コメントを送信</button></div></form>`;
    }
    const values = target => Object.fromEntries(Object.keys(FIELDS).map(name => [name, target.elements[name]?.value ?? JSON.parse(target.dataset.base)[name]]));
    const labelOf = (name, value) => value || (name === 'dueDate' ? '期限なし' : 'なし');
    function changes(target) {
      const base = JSON.parse(target.dataset.base), now = values(target);
      if (!now.dueDate) now.dueTime = '';
      return Object.fromEntries(Object.entries(now).filter(([name, value]) => value !== base[name]));
    }
    function describe(target) {
      const base = JSON.parse(target.dataset.base);
      return Object.entries(changes(target)).map(([name, value]) => `${FIELDS[name]}：${labelOf(name, base[name])} → ${labelOf(name, value)}`);
    }
    function syncSummary(target) {
      const lines = describe(target), box = target.querySelector('.comment-summary');
      box.hidden = !lines.length;
      box.textContent = lines.join('　');
      target.querySelector('[type="submit"]').textContent = lines.length ? 'コメントと変更を保存' : 'コメントを送信';
    }
    function setField(target, name, value) {
      const control = target.elements[name];
      if ((name === 'dueDate' || name === 'dueTime') && root.WorkBoardDateSegments) root.WorkBoardDateSegments.setValue(control, value);
      else control.value = value;
    }
    // 画面を開いている間に別の人が変えた項目は、触っていなければ新しい値へそろえる。
    // 自分も選んでいた項目は選んだ値を残し、変わったことを知らせる。
    function syncBase(target, task) {
      const before = JSON.parse(target.dataset.base), latest = baseOf(task), chosen = values(target), moved = [];
      for (const name of Object.keys(FIELDS)) {
        if (latest[name] === before[name]) continue;
        const control = target.elements[name];
        if (control.tagName === 'SELECT' && ![...control.options].some(option => option.value === latest[name])) control.add(new Option(latest[name], latest[name]));
        if (chosen[name] === before[name]) setField(target, name, latest[name]);
        else if (chosen[name] !== latest[name]) moved.push(`${FIELDS[name]}が「${labelOf(name, latest[name])}」に`);
      }
      target.dataset.base = JSON.stringify(latest);
      syncSummary(target);
      if (moved.length) showError(target, `ほかの人が先に変更しました（${moved.join('、')}変わっています）。このまま送信すると、選んだ内容に変わります。`);
    }
    function showError(target, message) { const box = target.querySelector('[role="alert"]'); box.textContent = message; box.hidden = !message; }

    // ---- 一覧 --------------------------------------------------------------
    const time = value => value ? new Date(value).toLocaleString('ja-JP') : '';
    function item(comment, all) {
      const snapshot = getSnapshot(), online = snapshot.connectionMode === 'remote-online', id = esc(comment.id);
      const head = `<div class="record-meta"><span class="origin-comment-avatar" aria-hidden="true">${esc(Array.from(comment.author || '?')[0])}</span><strong>${esc(comment.author)}</strong><span class="tag">${esc(comment.type || TYPES[0])}</span><time>${esc(time(comment.createdAt))}</time>${comment.editedAt && !comment.deletedAt ? `<span class="comment-edited" title="${esc(time(comment.editedAt))}">編集済み</span>` : ''}</div>`;
      const parent = comment.replyTo ? all.find(other => other.id === comment.replyTo) : null;
      const quote = comment.replyTo ? `<blockquote>${esc(parent?.author || '以前のコメント')}への返信：${parent?.deletedAt ? '（削除されました）' : esc(rich.plain(parent?.text).slice(0, 80))}</blockquote>` : '';
      const changed = Array.isArray(comment.changes) && comment.changes.length
        ? `<ul class="comment-changed">${comment.changes.map(change => `<li>${esc(change.label)}：${esc(change.from)} → <b>${esc(change.to)}</b></li>`).join('')}</ul>` : '';
      if (comment.deletedAt) return `<li data-comment-id="${id}">${head}${changed}<p class="comment-deleted">このコメントは削除されました（${esc(comment.deletedBy || comment.author)}）</p></li>`;
      const reactions = (bridge()?.reactions || []).map(({ emoji, label }) => {
        const users = Object.values(comment.reactions?.[emoji] || {});
        return `<button type="button" class="secondary-button" data-action="comment-reaction" data-value="${id}" data-emoji="${emoji}" aria-label="${esc(label)}" aria-pressed="${users.includes(snapshot.currentUser)}" ${online ? '' : 'disabled title="共同編集接続時に利用できます"'}>${emoji}${users.length ? `<small>${users.length}</small>` : ''}</button>`;
      }).join('');
      const own = snapshot.canEdit && isMine(comment), notified = Object.values(comment.notify || {});
      return `<li data-comment-id="${id}">${head}${quote}${changed}<div class="record-description rich-text">${body(comment)}</div>
${notified.length ? `<p class="comment-notified">お知らせした人：${esc(notified.join('、'))}</p>` : ''}
<div class="origin-comment-actions">${snapshot.canEdit || snapshot.canAdd ? `<button type="button" class="secondary-button" data-action="comment-reply" data-value="${id}">返信</button>` : ''}${reactions}${own ? `<button type="button" class="secondary-button" data-action="comment-edit" data-value="${id}">編集</button>` : ''}${own || snapshot.canAdmin ? `<button type="button" class="secondary-button" data-action="comment-delete" data-value="${id}">削除</button>` : ''}</div></li>`;
    }
    function historyMarkup(taskId) {
      const all = read(taskId), rows = list => list.map(comment => item(comment, all)).join('');
      if (!all.length) return '<h4>投稿履歴 <small>0件</small></h4><p class="origin-detail-empty">コメントはまだありません。</p>';
      return `<h4>投稿履歴 <small>${all.filter(comment => !comment.deletedAt).length}件</small></h4><ol class="origin-comment-list">${rows(all.slice(0, RECENT))}</ol>
${all.length > RECENT ? `<details class="origin-comment-more" ${openThreads.has(taskId) ? 'open' : ''}><summary>以前のコメント ${all.length - RECENT}件</summary><ol class="origin-comment-list">${rows(all.slice(RECENT))}</ol></details>` : ''}`;
    }
    const connectText = () => getSnapshot().connectionMode === 'local-only'
      ? 'リアクションは共同編集をONにすると使えます。' : '接続を確認しています。リアクションは接続が戻ると使えます。';
    function markup(task) {
      return `<section class="origin-task-section origin-comments" id="originTaskComments"><h3>対応履歴・コメント <small>${count(task.id)}件</small></h3>
<p class="origin-comment-connect" role="status" ${getSnapshot().connectionMode === 'remote-online' ? 'hidden' : ''}>${connectText()}</p>
${formMarkup(task)}<div class="origin-comment-history" data-signature="${esc(signature(task.id))}">${historyMarkup(task.id)}</div></section>`;
    }
    const signature = taskId => JSON.stringify([read(taskId), getSnapshot().connectionMode === 'remote-online', getSnapshot().canAdmin]);

    // 詳細を描いた直後に呼ぶ。入力欄の書式と、前回の書きかけの案内を付ける。
    function mounted() {
      const target = form();
      editing = null;
      if (!target) return;
      attach(target, '', null, () => written(target));
      pending = drafts.read('comment', target.dataset.id);
      if (pending) target.insertAdjacentHTML('afterbegin', drafts.banner(pending, 'comment'));
    }
    // 一覧だけを描き直す。書いている途中の欄は、投稿も編集もそのまま残す。
    function refresh(taskId) {
      const section = $('#originTaskComments'), history = section?.querySelector('.origin-comment-history');
      const task = findTask(taskId);
      if (!history || !task) return;
      if (form()) syncBase(form(), task);
      const next = signature(taskId);
      if (history.dataset.signature === next) return;
      const active = mount.activeElement, inside = active && history.contains(active) ? active : null;
      const top = inside?.getBoundingClientRect().top;
      const kept = editing && history.querySelector('.comment-edit');
      const selection = kept?.contains(active) ? editors.get(kept).getSelection() : null;
      history.dataset.signature = next;
      history.innerHTML = historyMarkup(taskId);
      if (kept) placeEditor(kept);
      const total = count(taskId);
      section.querySelector('h3 small').textContent = `${total}件`;
      const tab = $('.origin-reader-nav [data-value="originTaskComments"] small');
      if (tab) tab.textContent = String(total);
      if (!inside) return;
      const place = selection ? editors.get(kept).surface
        : [...history.querySelectorAll('button')].find(button => ['action', 'value', 'emoji'].every(name => button.dataset[name] === inside.dataset[name]));
      if (selection) editors.get(kept).focusSelection(selection); else place?.focus({ preventScroll: true });
      const scroller = $('#sheet .sheet-body');
      if (place && scroller) scroller.scrollTop += place.getBoundingClientRect().top - top;
    }
    // 画面の更新のたびに呼ばれる。変わった所だけを直す。
    function sync(taskId) {
      const status = $('#originTaskComments .origin-comment-connect');
      if (!status) return;
      status.hidden = getSnapshot().connectionMode === 'remote-online';
      status.textContent = connectText();
      refresh(taskId);
    }

    // ---- 書きかけ ----------------------------------------------------------
    function saveDraft(target) {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => writeDraft(target), DRAFT_DELAY);
    }
    const dirty = target => dirtyText(target) || Object.keys(changes(target)).length > 0;
    function writeDraft(target) {
      if (!target.isConnected) return;
      const taskId = target.dataset.id;
      const chosen = changes(target), text = editors.get(target).getText(), notifyTo = people.read(target);
      // 前回の書きかけをまだ選んでいないときは、何も書かないうちは消さない。
      if (!text.trim() && !Object.keys(chosen).length) { if (!pending) drafts.clear('comment', taskId); return; }
      drafts.write('comment', taskId, { text, format: editors.get(target).getFormat(), commentType: target.elements.commentType.value, replyTo: target.elements.replyTo.value, changes: chosen, notify: notifyTo });
    }
    function written(target) { showError(target, ''); people.mention(target, editors.get(target)?.getText()); saveDraft(target); }
    // 詳細を描き直す前に呼ぶ。書いている途中なら控え、描き直した後に restoreDraft で戻す。
    function keep() {
      const target = form();
      if (!target || !dirty(target)) return false;
      clearTimeout(draftTimer);
      writeDraft(target);
      return true;
    }
    function forgetDraft() {
      clearTimeout(draftTimer);
      const target = form();
      if (target) drafts.clear('comment', target.dataset.id);
    }
    function restoreDraft() {
      const target = form(), draft = pending;
      target?.querySelector('.draft-banner')?.remove();
      pending = null;
      if (!target || !draft) return;
      editors.get(target).destroy();
      attach(target, String(draft.text || ''), draft.format, () => written(target));
      if (TYPES.includes(draft.commentType)) target.elements.commentType.value = draft.commentType;
      for (const [name, value] of Object.entries(draft.changes || {})) if (FIELDS[name]) {
        const control = target.elements[name];
        if (control.tagName !== 'SELECT' || [...control.options].some(option => option.value === value)) setField(target, name, value);
      }
      people.write(target, draft.notify);
      setReply(draft.replyTo);
      syncSummary(target);
      editors.get(target).focusSelection({ start: Infinity, end: Infinity });
    }
    function discardDraft() { pending = null; forgetDraft(); const target = form(); target?.querySelector('.draft-banner')?.remove(); editors.get(target)?.surface.focus({ preventScroll: true }); }

    // ---- 操作 --------------------------------------------------------------
    function setReply(commentId) {
      const target = form(), hint = target?.querySelector('#originReplyContext');
      if (!target) return;
      const parent = commentId ? read(target.dataset.id).find(comment => comment.id === commentId && !comment.deletedAt) : null;
      target.elements.replyTo.value = parent?.id || '';
      hint.hidden = !parent;
      hint.innerHTML = parent ? `<span>${esc(parent.author)}に返信</span><button type="button" class="text-button" data-action="comment-reply-cancel">返信をやめる</button>` : '';
    }
    const owner = target => ({ ownerRoom: target.dataset.ownerRoom, ownerUser: target.dataset.ownerUser });
    async function submit(target) {
      if (isBusy()) return;
      if (target.classList.contains('comment-edit')) return saveEdit(target);
      const editor = editors.get(target), text = editor.getText().trim(), taskId = target.dataset.id;
      if (!text) { showError(target, Object.keys(changes(target)).length ? '変更の内容が伝わるよう、コメントも入力してください。' : 'コメントを入力してください。'); return editor.surface.focus({ preventScroll: true }); }
      const invalid = root.WorkBoardDateSegments?.findInvalid(target);
      if (invalid) return showError(target, '期限日を正しく入力してください。');
      const task = findTask(taskId), chosen = changes(target), notifyTo = people.read(target);
      if (task.startDate && chosen.dueDate && chosen.dueDate < task.startDate) return showError(target, `期限日は、開始日（${task.startDate}）以降にしてください。`);
      showError(target, '');
      target.inert = true;
      const ok = await send({ type: 'task.comment', id: taskId, ...owner(target), revision: Number(getSnapshot().tasks.find(item => item.id === taskId)?.revision),
        replyTo: target.elements.replyTo.value, text, format: editor.getFormat(), commentType: target.elements.commentType.value,
        notify: notifyTo, ...(Object.keys(chosen).length ? { changes: chosen } : {}) },
      Object.keys(chosen).length ? 'コメントと変更を保存しました' : 'コメントを追加しました');
      if (!target.isConnected) { if (ok) drafts.clear('comment', taskId); return ok; }
      target.inert = false;
      if (ok) {
        people.remember(notifyTo);
        clearTimeout(draftTimer);
        drafts.clear('comment', taskId);
        reset(taskId);
        return Object.keys(chosen).length ? 'changed' : true;
      }
      // 書いた内容と選んだ項目は残っている。新しい状態を取り込んでから、もう一度送れるようにする。
      if (findTask(taskId)) syncBase(target, findTask(taskId));
      showError(target, 'まだ保存できていません。コメントも変更も入力したまま残しています。接続と最新の内容を確認して、もう一度送信してください。');
    }
    function reset(taskId) {
      const target = form(), scroller = $('#sheet .sheet-body'), top = scroller?.scrollTop || 0;
      editors.get(target).destroy();
      const box = document.createElement('div');
      box.innerHTML = formMarkup(findTask(taskId));
      target.replaceWith(box.firstElementChild);
      attachDates(form());
      mounted();
      refresh(taskId);
      // スマートフォンでは一覧が入力欄のずっと下にある。送れたことが分かるよう、いま書いたコメントまで動かす。
      const latest = root.innerWidth <= 770 && $('#originTaskComments .origin-comment-list li');
      if (latest) { latest.tabIndex = -1; latest.focus({ preventScroll: true }); latest.scrollIntoView({ block: 'center', behavior: 'instant' }); return; }
      editors.get(form()).surface.focus({ preventScroll: true });
      if (scroller) scroller.scrollTop = top;
    }
    const itemOf = commentId => $(`#originTaskComments [data-comment-id="${CSS.escape(commentId)}"]`);
    function placeEditor(target) {
      const row = itemOf(target.dataset.commentId);
      if (!row || row.querySelector('.comment-deleted')) { editing = null; notify('編集中のコメントは削除されました。'); return; }
      row.querySelector('.rich-text').replaceWith(target);
      row.querySelector('.origin-comment-actions').hidden = true;
    }
    function openEdit(commentId) {
      const taskId = form()?.dataset.id, comment = read(taskId).find(entry => entry.id === commentId);
      if (!comment || !isMine(comment) || !closeEdit()) return;
      const snapshot = getSnapshot(), target = document.createElement('form');
      target.className = 'comment-edit comment-form';
      Object.assign(target.dataset, { id: taskId, commentId, editedAt: comment.editedAt || 0, ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser });
      target.innerHTML = `<div class="form-field comment-body"><textarea name="text" maxlength="6000" aria-label="コメントを編集"></textarea></div><p class="origin-schedule-error" role="alert" hidden></p>
<div class="comment-edit-actions"><button type="submit" class="primary-button">保存する</button><button type="button" class="secondary-button" data-action="comment-edit-cancel">やめる</button></div>`;
      editing = { commentId, text: comment.text, format: JSON.stringify(comment.format || null) };
      placeEditor(target);
      attach(target, comment.text, comment.format);
      editors.get(target).focusSelection({ start: Infinity, end: Infinity });
    }
    const editDirty = () => {
      const target = $('#originTaskComments .comment-edit');
      return Boolean(editing && target && editors.get(target).getText() !== editing.text);
    };
    function closeEdit(force = false) {
      if (!editing) return true;
      if (!force && editDirty() && !confirm('編集中のコメントを元に戻しますか？')) return false;
      const target = $('#originTaskComments .comment-edit'), commentId = editing.commentId, history = $('.origin-comment-history');
      editing = null;
      if (target) { editors.get(target)?.destroy(); target.remove(); }
      if (history) { history.dataset.signature = ''; refresh(form()?.dataset.id); }
      itemOf(commentId)?.querySelector('[data-action="comment-edit"]')?.focus({ preventScroll: true });
      return true;
    }
    async function saveEdit(target) {
      const text = editors.get(target).getText().trim();
      if (!text) return showError(target, 'コメントを入力してください。消す場合は「削除」を使ってください。');
      target.inert = true;
      const ok = await send({ type: 'comment.edit', id: target.dataset.id, commentId: target.dataset.commentId, ...owner(target), editedAt: Number(target.dataset.editedAt), text, format: editors.get(target).getFormat() }, 'コメントを直しました');
      if (!target.isConnected) return;
      target.inert = false;
      if (ok) closeEdit(true);
      else showError(target, '保存できませんでした。入力は残しています。別の端末で直された可能性があるため、内容を確認してください。');
    }
    async function remove(commentId) {
      const target = form(), comment = read(target.dataset.id).find(entry => entry.id === commentId);
      if (!comment || !confirm(`${isMine(comment) ? 'この' : `${comment.author}さんの`}コメントを削除しますか？本文は元に戻せません。返信と、一緒に変えた状態などは残ります。`)) return;
      if (await send({ type: 'comment.delete', id: target.dataset.id, commentId, ...owner(target) }, 'コメントを削除しました')) refresh(target.dataset.id);
    }
    async function react(button) {
      const target = form();
      await send({ type: 'comment.reaction', id: target.dataset.id, commentId: button.dataset.value, emoji: button.dataset.emoji, expectedPressed: button.getAttribute('aria-pressed') === 'true', ...owner(target) }, 'リアクションを更新しました');
      refresh(target.dataset.id);
    }
    function action(button) {
      const name = button.dataset.action;
      if (isBusy() || !form()) return;
      if (name === 'comment-reply' || name === 'comment-reply-cancel') {
        setReply(name === 'comment-reply' ? button.dataset.value : '');
        const surface = editors.get(form()).surface;
        surface.focus({ preventScroll: true });
        return surface.scrollIntoView({ block: 'nearest' });
      }
      if (name === 'comment-reaction') return react(button);
      if (name === 'comment-edit') return openEdit(button.dataset.value);
      if (name === 'comment-edit-cancel') return closeEdit();
      if (name === 'comment-delete') return remove(button.dataset.value);
    }
    // 入力欄の変更。自分の画面のものだけを扱い、扱ったら true を返す。
    function change(control) {
      const target = control.closest?.('#originCommentForm');
      if (!target) return false;
      showError(target, '');
      syncSummary(target);
      saveDraft(target);
      return true;
    }
    mount.addEventListener('toggle', event => {
      if (!event.target.matches?.('.origin-comment-more')) return;
      const taskId = form()?.dataset.id;
      if (event.target.open) openThreads.add(taskId); else openThreads.delete(taskId);
    }, true);
    // 検索から開いたコメントへ移る。古いコメントは、たたんだ一覧を開いてから示す。
    function reveal(commentId) {
      const row = itemOf(commentId);
      if (!row) return;
      const more = row.closest('.origin-comment-more');
      if (more) more.open = true;
      row.tabIndex = -1;
      row.classList.add('is-found');
      row.scrollIntoView({ block: 'center', behavior: 'instant' });
      row.focus({ preventScroll: true });
    }
    return Object.freeze({
      reveal, markup, mounted, sync, submit, action, change, count, restoreDraft, discardDraft, forgetDraft,
      keep, hasDraft: () => Boolean(form() && dirty(form())) || editDirty(),
      focus() { editors.get(form())?.surface.focus({ preventScroll: true }); return form(); }
    });
  }
  root.WorkBoardOriginComments = Object.freeze({ css, create });
})(window);
