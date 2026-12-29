// 「控えと復元」の画面と、30日を過ぎたときのお知らせ。
(function installOriginBackup(root) {
  'use strict';
  const store = root.WorkBoardBackup, core = root.WorkBoardBackupCore;
  if (!store || !core || root.WorkBoardOriginBackup) return;
  const LATER = 'work-board-backup-later:', LATER_DAYS = 7, DAY = 86400000;
  const css = `
.backup-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}
.backup-counts{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:2px 18px;margin:0}
.backup-counts div{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--line);font-size:13px}
.backup-counts dt{color:var(--muted)}.backup-counts dd{margin:0;font-weight:650;font-variant-numeric:tabular-nums}
.status-ask .backup-name{width:100%;min-height:44px;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit}
.backup-notice{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 14px;padding:9px 14px;border:1px solid var(--line);border-radius:11px;background:var(--paper);font-size:13px}
.backup-notice p{flex:1 1 260px;margin:0;line-height:1.6}`;
  const ERRORS = {
    'not-json': 'ファイルを読み取れませんでした。「控えを保存」で作ったファイルを選んでください。', 'not-backup': 'このシステムの控えではありません。「控えを保存」で作ったファイルを選んでください。',
    newer: '新しい形式の控えです。画面を読み込み直してから、もう一度お試しください。', broken: 'ファイルの中身が、保存したときと変わっています。手を加えていない控えを選んでください。', 'too-large': 'ファイルが大きすぎます。',
    mismatch: '書き戻した内容が控えと一致しなかったため、取りやめました。いまのボードは変わっていません。', 'permission-denied': '新しい部署を作れませんでした。企業の管理者としてログインし直してください。', unregistered: '戻すには、Matomiaの運営者による企業の登録が必要です。', network: '通信が途切れたため、取りやめました。いまのボードは変わっていません。'
  };
  const date = at => { const d = new Date(at); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; };

  function create({ mount, esc, notify, getSnapshot, download, render }) {
    let saving = false;
    const countsMarkup = counts => `<dl class="backup-counts">${core.describe(counts).map(([label, count]) => `<div><dt>${label}</dt><dd>${count}件</dd></div>`).join('')}</dl>`;
    function section() {
      if (!store.available()) return '';
      const last = store.last();
      return `<section class="origin-management" data-group="backup"><h2>控えと復元</h2><p class="quiet-small">ボードの共有データを1つのファイルにして、このPCへ保存します。${store.canRestore() ? '戻すときは、新しい部署を作ってそこへ戻します。' : '戻す操作は、企業の管理者が行えます。'}使っているボードを上書きすることはありません。</p>
<p><strong>前回の控え：</strong>${last?.at ? `${date(last.at)}（${esc(last.by || '')}さん・タスク${Number(last.tasks) || 0}件）` : store.loaded() ? 'まだありません' : '確かめています…'}</p>
<p class="quiet-small">含まないもの：個人の付箋・ToDo、添付ファイルの中身、受付に届いた内容、限定プロジェクト、メンバーと権限、見守りの登録、操作の記録、ごみ箱。業務の内容が入ったファイルなので、決められた場所に保管してください。</p>
<div class="backup-actions"><button type="button" class="primary-button" data-action="backup-save"${saving ? ' disabled' : ''}>${saving ? '保存しています…' : '控えを保存'}</button>${store.canRestore() ? '<button type="button" class="secondary-button" data-action="backup-restore">控えから新しい部署を作る</button>' : ''}</div></section>`;
    }
    const laterKey = () => LATER + getSnapshot().roomId;
    // 「今日」の先頭に出すお知らせ。管理者にだけ出す。
    function banner(now = Date.now()) {
      if (!store.available() || !store.loaded()) return '';
      const since = getSnapshot().tasks.reduce((first, task) => Math.min(first, Number(task.createdAt) || now), now), last = store.last();
      let later = 0;
      try { later = Number(root.localStorage.getItem(laterKey())) || 0; } catch { /* 覚えられない端末では、毎回出す */ }
      if (later > now || !core.due(last, since, now)) return '';
      return `<div class="backup-notice" role="status"><p>${last?.at ? `ボードの控えを、${Math.floor((now - last.at) / DAY)}日間保存していません。` : 'ボードの控えが、まだありません。'}</p><button type="button" class="secondary-button" data-action="backup-save"${saving ? ' disabled' : ''}>控えを保存</button><button type="button" class="text-button" data-action="backup-later">${LATER_DAYS}日後に知らせる</button></div>`;
    }
    async function save() {
      if (saving) return;
      saving = true; render();
      try {
        const { file, text } = await store.make(getSnapshot().roomName || '業務管理ボード');
        if (await download('控え', text, 'json')) { await store.markSaved(file); notify(`控えを保存しました（タスク${file.counts.tasks}件、文書${file.counts.documents}件ほか）。`); }
      } catch (error) { console.warn('控えを保存できませんでした', error); notify('控えを保存できませんでした。通信を確認して、もう一度お試しください。'); }
      finally { saving = false; render(); }
    }
    function open() {
      const dialog = document.createElement('dialog');
      dialog.className = 'status-ask'; dialog.id = 'originBackupDialog'; dialog.setAttribute('aria-labelledby', 'originBackupTitle');
      dialog.innerHTML = `<form method="dialog" novalidate><h2 id="originBackupTitle">控えから新しい部署を作る</h2><p>いまのボードは変わりません。新しい部署には、最初は企業の管理者だけが入ります。</p>
<label>控えのファイル<input type="file" name="file" accept=".json,application/json"/></label><div class="backup-preview" hidden></div>
<label>新しい部署の名前<input class="backup-name" name="name" maxlength="30" autocomplete="off"/></label><p class="project-error" role="alert" hidden></p><p class="backup-progress" role="status" hidden></p>
<footer><button type="button" class="secondary-button" data-backup="cancel">閉じる</button><button type="submit" class="primary-button" disabled>新しい部署へ戻す</button></footer></form>`;
      mount.appendChild(dialog);
      const form = dialog.querySelector('form'), error = dialog.querySelector('[role=alert]'), preview = dialog.querySelector('.backup-preview'), progress = dialog.querySelector('.backup-progress'), submit = dialog.querySelector('[type=submit]');
      let chosen = null, busy = false, turn = 0;
      const fail = text => { error.textContent = text; error.hidden = !text; };
      const lock = value => { busy = value; submit.disabled = value || !chosen; form.elements.file.disabled = value; form.elements.name.disabled = value; dialog.querySelector('[data-backup="cancel"]').disabled = value; };
      for (const type of ['input', 'click', 'keydown']) dialog.addEventListener(type, event => event.stopPropagation());
      dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
      dialog.addEventListener('close', () => { dialog.remove(); mount.querySelector('[data-action="backup-restore"]')?.focus({ preventScroll: true }); });
      dialog.addEventListener('click', event => { if (event.target.closest('[data-backup="cancel"]') && !busy) dialog.close(); });
      dialog.addEventListener('change', async event => {
        event.stopPropagation();
        if (event.target.name !== 'file') return;
        const file = event.target.files[0], mine = ++turn;
        chosen = null; submit.disabled = true; preview.hidden = true; fail('');
        if (!file) return;
        const result = file.size > core.MAX_BYTES ? { error: 'too-large' } : await core.read(await file.text());
        if (mine !== turn) return;
        if (result.error) return fail(ERRORS[result.error]);
        chosen = result.file; submit.disabled = false;
        preview.innerHTML = `<p><strong>${esc(chosen.board)}</strong>（${date(chosen.savedAt)}に${esc(chosen.by)}さんが保存）</p>${countsMarkup(chosen.counts)}`; preview.hidden = false;
        if (!form.elements.name.value) form.elements.name.value = `${chosen.board.slice(0, 26)}（復元）`;
      });
      dialog.addEventListener('submit', async event => {
        event.preventDefault(); event.stopPropagation();
        if (busy || !chosen) return;
        const name = form.elements.name.value.trim();
        if (!name) { fail('新しい部署の名前を入力してください。'); return form.elements.name.focus(); }
        fail(''); lock(true); progress.hidden = false; progress.textContent = '新しい部署を作っています…';
        const result = await store.restore(chosen, name, (at, all) => { progress.textContent = `書き戻しています… ${at + 1}／${all}`; });
        lock(false);
        if (!result.ok) { progress.hidden = true; return fail(result.error === 'department-limit' ? `部署数の上限（${result.limit}）に達しています。使わない部署をしまうか、「アカウント」の「上限を増やす申し込み」から申し込んでください。` : ERRORS[result.error] || ERRORS.network); }
        progress.hidden = true;
        form.innerHTML = `<h2 id="originBackupTitle">「${esc(name)}」を作りました</h2><p>書き戻した件数と中身が、控えと一致しました。</p>${countsMarkup(result.counts)}<p>一緒に使う人は、左メニューの「部署と権限」で選んでください。</p><footer><button type="button" class="secondary-button" data-backup="cancel">閉じる</button><a class="primary-button" href="${esc(store.link(result.id))}">新しい部署を開く</a></footer>`;
        form.querySelector('a').focus();
      });
      dialog.showModal();
      form.elements.file.focus();
    }
    function action(name) {
      if (name === 'backup-save') return void save();
      if (name === 'backup-restore') return open();
      try { root.localStorage.setItem(laterKey(), String(Date.now() + LATER_DAYS * DAY)); } catch { /* 覚えられない端末では、次に開いたときも出る */ }
      render();
    }
    store.subscribe(() => render());
    return Object.freeze({ section, banner, action });
  }
  root.WorkBoardOriginBackup = Object.freeze({ css, create });
})(window);
