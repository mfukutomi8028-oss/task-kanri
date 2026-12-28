// 「受付」の画面。外から届いた依頼を読み、タスクにするか、見送るかを決める。
(function installOriginIntake(root) {
  'use strict';
  if (root.WorkBoardOriginIntake) return;
  const STEP = 30;
  const TABS = Object.freeze([['new', '未対応'], ['task', '対応中'], ['closed', '終わったもの']]);
  const LABELS = Object.freeze({ new: '未対応', task: '対応中', done: '完了', declined: '見送り' });
  const ERRORS = Object.freeze({
    busy: '保存処理中です。完了してから操作してください。',
    'permission-denied': '権限がないか、受付の準備が終わっていないため、保存できませんでした。',
    'write-not-available': '共同データに接続していないため、保存できませんでした。',
    'invalid-input': '見出しは1〜60文字、説明は500文字以内で入力してください。'
  });

  const css = `
.intake-layout{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(280px,1fr);gap:18px;align-items:start}
.intake-layout p,.intake-layout h2,.intake-layout h3{margin:0}
.intake-list{display:grid;gap:12px}
.intake-item{padding:18px 20px;border:1px solid var(--line);border-radius:12px;background:var(--paper);display:grid;gap:11px;min-width:0}
.intake-item h3{font-size:16px;line-height:1.5;overflow-wrap:anywhere}
.intake-meta{display:flex;flex-wrap:wrap;gap:3px 15px;font-size:13px;color:var(--muted);overflow-wrap:anywhere}
.intake-body{font-size:14px;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink-soft)}
.intake-item summary{min-height:44px;display:flex;align-items:center;color:var(--accent-dark);font-size:13px;cursor:pointer}
.intake-link{display:flex;gap:8px;margin:12px 0}
.intake-link input{flex:1;min-width:0;min-height:44px;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font-size:13px}
.intake-side .project-form{margin-top:14px}
@media(max-width:1050px){.intake-layout{grid-template-columns:minmax(0,1fr)}}
`;

  function create({ mount, esc, icon, notify, getSnapshot, getData, dispatch, openView, refresh, isActive }) {
    let tab = 'new', limit = STEP, draft = null, error = '', known = null;
    const intake = () => getSnapshot().intake || { state: 'local', items: [], form: null };
    const inTab = item => tab === 'closed' ? ['done', 'declined'].includes(item.status) : item.status === tab;
    const link = token => new URL(`request.html?f=${token}`, root.location.href.split(/[?#]/)[0]).href;
    const when = time => new Date(time).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

    async function write(command, label) {
      const { roomId, currentUser } = getSnapshot(), result = await dispatch({ ...command, ownerRoom: roomId, ownerUser: currentUser });
      if (result?.ok) { if (label) notify(label); } else notify(ERRORS[result?.error] || '保存できませんでした。時間をおいて、もう一度操作してください。');
      refresh();
      return Boolean(result?.ok);
    }
    // 新しく届いたことに気づけるよう、開いている間に増えた分だけを知らせる。
    function watch() {
      const { state, items } = intake();
      if (state !== 'ready') return;
      const fresh = known ? items.filter(item => item.status === 'new' && !known.has(item.id)) : [];
      known = new Set(items.map(item => item.id));
      if (fresh.length) notify(fresh.length === 1 ? `受付に「${fresh[0].title}」が届きました` : `受付に${fresh.length}件届きました`);
    }
    function sideLink(activeView) {
      const { state, items, form } = intake();
      if (state === 'local' || (!form && !items.length && !intake().isAdmin)) return '';
      const count = items.filter(item => item.status === 'new').length;
      return `<button type="button" class="side-link" data-action="intake-open" ${activeView === 'intake' ? 'aria-current="page"' : ''}>${icon('tray', 19)}<span>受付</span>${count ? `<small class="is-new" aria-label="未対応${count}件">${count}</small>` : ''}</button>`;
    }

    function itemMarkup(item, canEdit) {
      const task = getData().tasks.find(entry => entry.id === item.taskId);
      const actions = !canEdit ? '' : `<div class="project-actions">${item.status === 'new' ? `<button type="button" class="primary-button" data-action="intake-task" data-id="${esc(item.id)}">${icon('plus', 16)} タスクにする</button><button type="button" class="secondary-button" data-action="intake-status" data-id="${esc(item.id)}" data-value="done">対応済みにする</button><button type="button" class="secondary-button" data-action="intake-status" data-id="${esc(item.id)}" data-value="declined">見送る</button>` : ''}
${task ? `<button type="button" class="secondary-button" data-action="open" data-kind="tasks" data-id="${esc(task.id)}">${icon('tasks', 16)} タスクを開く</button>` : ''}${item.status !== 'new' ? `<button type="button" class="text-button" data-action="intake-status" data-id="${esc(item.id)}" data-value="new">未対応に戻す</button>` : ''}${['done', 'declined'].includes(item.status) ? `<button type="button" class="text-button project-danger" data-action="intake-delete" data-id="${esc(item.id)}">削除</button>` : ''}</div>`;
      const body = `<p class="intake-body">${esc(item.body)}</p>`;
      return `<article class="intake-item"><h3>${esc(item.title)}${tab === 'closed' ? ` <span class="tag ${item.status === 'done' ? 'done' : ''}">${LABELS[item.status]}</span>` : ''}</h3><div class="intake-meta"><span>${esc(item.name)}</span>${item.contact ? `<span>連絡先：${esc(item.contact)}</span>` : ''}<span>${when(item.createdAt)}</span>${item.handledBy ? `<span>対応：${esc(item.handledBy)}</span>` : ''}</div>${item.status === 'new' ? body : `<details><summary>内容を見る</summary>${body}</details>`}${actions}</article>`;
    }
    function formMarkup(form) {
      const value = key => esc(draft?.[key] ?? form?.[key] ?? (key === 'title' ? 'お問い合わせ・ご依頼' : ''));
      return `<form class="project-form" data-intake-form><label>フォームの見出し<input id="intakeTitle" name="title" required maxlength="60" value="${value('title')}"></label><label>送る人への説明（任意）<textarea id="intakeDescription" name="description" maxlength="500" placeholder="受け付ける内容、返事の目安など">${value('description')}</textarea></label>${error ? `<p class="project-error" role="alert">${esc(error)}</p>` : ''}<div class="project-actions"><button class="${form ? 'secondary-button' : 'primary-button'}">${form ? '見出しと説明を保存' : '受付フォームを作る'}</button></div></form>`;
    }
    function sideMarkup({ form, isAdmin }) {
      if (!form) return isAdmin ? `<section class="project-panel intake-side"><h2>受付フォームを作る</h2><p class="project-note" style="margin-top:6px">リンクを知っている人が、ログインせずに依頼や問い合わせを送れるようになります。届いた内容はこのボードのメンバーだけが読めます。</p>${formMarkup(null)}</section>`
        : '<section class="project-panel"><p class="project-note">受付フォームは、管理者が作成できます。</p></section>';
      return `<section class="project-panel intake-side"><div class="project-panel-head" style="margin:0"><h2>受付フォーム</h2><span class="tag ${form.enabled ? 'done' : ''}">${form.enabled ? '受付中' : '停止中'}</span></div><div class="intake-link"><input id="intakeLink" readonly value="${esc(link(form.token))}" aria-label="受付フォームのリンク"><button type="button" class="secondary-button" data-action="intake-copy">コピー</button></div><p class="project-note">このリンクを、案内ページやメールなどで知らせます。1日100件まで受け付けます（直近24時間：${form.today}件）。</p>
${isAdmin ? `<div class="project-actions" style="margin-top:12px"><button type="button" class="secondary-button" data-action="intake-toggle">${form.enabled ? '受付を止める' : '受付を再開する'}</button><button type="button" class="text-button" data-action="intake-renew">リンクを作り直す</button></div>${formMarkup(form)}` : ''}</section>`;
    }
    function render() {
      const data = intake();
      const head = `<div class="page-heading"><div><h1>受付</h1><p class="page-desc">外から届いた依頼や問い合わせを確認し、タスクにします。</p></div></div>`;
      if (data.state === 'loading') return `${head}<section class="project-panel"><p class="project-note" role="status">読み込んでいます…</p></section>`;
      if (data.state !== 'ready') return `${head}<section class="project-panel"><p class="project-note">${data.state === 'local' ? '受付は、共同データに接続しているときに使えます。' : '受付を開けませんでした。通信を確認して、画面を読み込み直してください。続くときは、保存先の許可がまだ反映されていない可能性があります。'}</p></section>`;
      const list = data.items.filter(inTab), counts = Object.fromEntries(TABS.map(([id]) => [id, data.items.filter(item => id === 'closed' ? ['done', 'declined'].includes(item.status) : item.status === id).length]));
      const empty = { new: '未対応の受付はありません。', task: '対応中の受付はありません。', closed: '終わった受付はありません。' };
      return `${head}<div class="intake-layout"><div class="project-stack"><nav class="project-tabs" aria-label="受付の状況">${TABS.map(([id, label]) => `<button type="button" data-action="intake-tab" data-value="${id}" ${tab === id ? 'aria-current="page"' : ''}>${label} ${counts[id]}</button>`).join('')}</nav>
<div class="intake-list">${list.slice(0, limit).map(item => itemMarkup(item, data.canEdit)).join('') || `<section class="project-panel"><p class="project-note">${empty[tab]}</p></section>`}</div>${list.length > limit ? `<button type="button" class="secondary-button" data-action="intake-more">さらに表示（残り${list.length - limit}件）</button>` : ''}${data.full ? `<p class="project-note">新しい${data.items.length}件を表示しています。古い受付は、終わったものを削除すると出てきます。</p>` : ''}</div>${sideMarkup(data)}</div>`;
    }

    // タスクの編集画面へ、届いた内容を写す。保存できると、app.js が受付とタスクを結び付ける。
    function seed(id) {
      const item = intake().items.find(entry => entry.id === id);
      return item ? { intakeId: item.id, title: item.title, requester: item.name, desc: `${item.body}\n\n受付：${when(item.createdAt)}　${item.name}${item.contact ? `（${item.contact}）` : ''}` } : null;
    }

    async function action(element) {
      const { action: name, id, value } = element.dataset, form = intake().form;
      if (name === 'intake-open') { limit = STEP; return openView('intake'); }
      if (name === 'intake-tab') { tab = value; limit = STEP; return refresh(); }
      if (name === 'intake-more') { limit += STEP; return refresh(); }
      if (name === 'intake-status') return write({ type: 'intake.status', id, status: value }, `「${LABELS[value]}」にしました`);
      if (name === 'intake-delete') { if (root.confirm('この受付を削除しますか？元に戻せません。')) await write({ type: 'intake.delete', id }, '受付を削除しました'); return; }
      if (name === 'intake-toggle') return write({ type: 'intake.form.save', enabled: !form.enabled }, form.enabled ? '受付を止めました' : '受付を再開しました');
      if (name === 'intake-renew') { if (root.confirm('リンクを作り直しますか？いま案内しているリンクは使えなくなります。')) await write({ type: 'intake.form.renew' }, '新しいリンクを作りました'); return; }
      if (name === 'intake-copy') {
        const input = mount.querySelector('#intakeLink');
        try { await navigator.clipboard.writeText(input.value); notify('リンクをコピーしました'); }
        catch { input.select(); notify('リンクを選択しました。Ctrl＋Cでコピーしてください。'); }
      }
    }
    mount.addEventListener('submit', async event => {
      const form = event.target.closest?.('[data-intake-form]');
      if (!form) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const values = Object.fromEntries(new FormData(form)), exists = Boolean(intake().form);
      error = values.title.trim() ? '' : '見出しを入力してください。';
      if (error) return refresh();
      if (await write({ type: 'intake.form.save', title: values.title, description: values.description }, exists ? '保存しました' : '受付フォームを作りました')) { draft = null; refresh(); }
    }, true);
    mount.addEventListener('input', event => { const form = isActive() && event.target.closest?.('[data-intake-form]'); if (form) draft = Object.fromEntries(new FormData(form)); });

    return Object.freeze({ render, action, sideLink, seed, watch });
  }
  root.WorkBoardOriginIntake = Object.freeze({ css, create });
})(globalThis);
