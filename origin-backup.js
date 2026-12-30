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
.backup-places{display:grid;margin:0;padding:0;list-style:none;border-top:1px solid var(--line)}
.status-ask .backup-places label{display:flex;flex-direction:row;align-items:center;gap:10px;min-height:44px;margin:0;border-bottom:1px solid var(--line);font-size:14px;font-weight:600;cursor:pointer}
.backup-places input{flex:none;width:19px;height:19px;min-height:0;margin:0;accent-color:var(--accent)}
.backup-places small{margin-left:auto;color:var(--muted);font-weight:400;white-space:nowrap}
.backup-notice{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 14px;padding:9px 14px;border:1px solid var(--line);border-radius:11px;background:var(--paper);font-size:13px}
.backup-notice p{flex:1 1 260px;margin:0;line-height:1.6}`;
  const ERRORS = {
    'not-json': 'ファイルを読み取れませんでした。「控えを保存」で作ったファイルを選んでください。', 'not-backup': 'このシステムの控えではありません。「控えを保存」で作ったファイルを選んでください。',
    newer: '新しい形式の控えです。画面を読み込み直してから、もう一度お試しください。', broken: 'ファイルの中身が、保存したときと変わっています。手を加えていない控えを選んでください。', 'too-large': 'ファイルが大きすぎます。', unreachable: '自動の控えを受け取れませんでした。通信を確認して、もう一度お試しください。',
    mismatch: '書き戻した内容が控えと一致しなかったため、取りやめました。いまのボードは変わっていません。', 'permission-denied': '新しい部署を作れませんでした。企業の管理者としてログインし直してください。', unregistered: '戻すには、Matoriaの運営者による企業の登録が必要です。', network: '通信が途切れたため、取りやめました。いまのボードは変わっていません。'
  };
  const WEEK = '日月火水木金土', dayName = day => { const d = new Date(`${day}T00:00`); return `${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）`; };
  const NAME_MAX = 30, RESTORED = '（復元）', restoredName = name => `${name.slice(0, NAME_MAX - RESTORED.length)}${RESTORED}`;
  const date = at => { const d = new Date(at); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; };

  function create({ mount, esc, notify, getSnapshot, download, render }) {
    let saving = '';
    // 部署に分けている企業では、1か所だけの控えを会社全体の控えと取り違えないよう、会社全体を既定にする。
    const wide = () => store.canSaveCompany() && root.WorkBoardCompany.departments().length > 0;
    const countsMarkup = counts => `<dl class="backup-counts">${core.describe(counts).map(([label, count]) => `<div><dt>${label}</dt><dd>${count}件</dd></div>`).join('')}</dl>`;
    function section() {
      if (!store.available()) return '';
      const last = store.last(), days = store.automatic();
      void store.loadAutomatic();
      return `<section class="origin-management" data-group="backup"><h2>控えと復元</h2><p class="quiet-small">${wide() ? '全社とすべての部署の共有データを、' : 'いま開いている場所の共有データを、'}1つのファイルにして、このPCへ保存します。${store.canRestore() ? '戻すときは、新しい部署を作ってそこへ戻します。' : '戻す操作は、企業の管理者が行えます。'}使っているボードを上書きすることはありません。</p>
<p><strong>前回の控え：</strong>${last?.at ? `${date(last.at)}（${esc(last.by || '')}さん・タスク${Number(last.tasks) || 0}件）` : store.loaded() ? 'まだありません' : '確かめています…'}</p>
${days ? `<p><strong>自動の控え：</strong>${days.length ? `最新は${dayName(days[0].day)}（${days.length}日分）` : '最初の控えは、今夜0時から6時の間に取ります'}</p><p class="quiet-small">毎日、夜の間に自動で取ります。直近の7日と、日曜の分を5週間残します。「控えから新しい部署を作る」で日付を選べます。</p>` : ''}
<p class="quiet-small">含むもの：タスク、予定、業務メモ、ナレッジ、プロジェクト、文書、作業時間、会議、週報、台帳${wide() ? '。しまった部署と、自分が見られる限定プロジェクトの分も入ります' : ''}。</p>
<p class="quiet-small">含まないもの：個人の付箋・ToDo、会話、添付ファイルの中身、掲示板、点検表、申請、当番、予約、受付に届いた内容、${wide() ? '自分が入っていない限定プロジェクト' : '限定プロジェクト、ほかの部署'}、メンバーと権限、見守りの登録、操作の記録、ごみ箱。業務の内容が入ったファイルなので、決められた場所に保管してください。</p>
<div class="backup-actions"><button type="button" class="primary-button" data-action="backup-save"${saving ? ' disabled' : ''}>${saving || (wide() ? '会社全体の控えを保存' : '控えを保存')}</button>${wide() ? `<button type="button" class="secondary-button" data-action="backup-save-here"${saving ? ' disabled' : ''}>「全社」の場所だけ保存</button>` : ''}${store.canRestore() ? '<button type="button" class="secondary-button" data-action="backup-restore">控えから新しい部署を作る</button>' : ''}</div></section>`;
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
    // 途中で権限が足りない場所があれば、欠けた控えを渡さず、全体を取りやめる。
    async function saveCompany() {
      const { places, files, text } = await store.makeCompany(root.WorkBoardCompany.company().name || 'Matoria', (at, all) => { saving = `集めています… ${at}／${all}`; render(); });
      if (!await download('会社全体の控え', text, 'json')) return;
      const tasks = files.reduce((sum, file) => sum + file.counts.tasks, 0);
      const marked = await Promise.allSettled(places.map((place, at) => store.markSaved(files[at], place.id)));
      for (const item of marked) if (item.status === 'rejected') console.warn('控えを保存した日を残せない場所がありました', item.reason);
      notify(`会社全体の控えを保存しました（${places.length}か所、タスク${tasks}件ほか）。`);
    }
    async function save(whole) {
      if (saving) return;
      saving = '保存しています…'; render();
      try {
        if (whole) return await saveCompany();
        const { file, text } = await store.make(getSnapshot().roomName || 'Matoria');
        if (await download('控え', text, 'json')) { await store.markSaved(file); notify(`控えを保存しました（タスク${file.counts.tasks}件、文書${file.counts.documents}件ほか）。`); }
      } catch (error) { console.warn('控えを保存できませんでした', error); notify('控えを保存できませんでした。通信を確認して、もう一度お試しください。'); }
      finally { saving = ''; render(); }
    }
    function open() {
      const dialog = document.createElement('dialog'), autos = (store.automatic() || []).filter(item => item.places.length);
      dialog.className = 'status-ask'; dialog.id = 'originBackupDialog'; dialog.setAttribute('aria-labelledby', 'originBackupTitle');
      dialog.innerHTML = `<form method="dialog" novalidate><h2 id="originBackupTitle">控えから新しい部署を作る</h2><p>いまのボードは変わりません。新しい部署には、最初は企業の管理者だけが入ります。</p>
${autos.length ? `<label>控え<select class="backup-name" name="day"><option value="">このPCに保存したファイル</option>${autos.map(({ day }) => `<option value="${esc(day)}">自動の控え ${dayName(day)}</option>`).join('')}</select></label>` : ''}<label class="backup-file">控えのファイル<input type="file" name="file" accept=".json,application/json"/></label><div class="backup-preview" hidden></div>
<label class="backup-named">新しい部署の名前<input class="backup-name" name="name" maxlength="${NAME_MAX}" autocomplete="off"/></label><p class="project-error" role="alert" hidden></p><p class="backup-progress" role="status" hidden></p>
<footer><button type="button" class="secondary-button" data-backup="cancel">閉じる</button><button type="submit" class="primary-button" disabled>新しい部署へ戻す</button></footer></form>`;
      mount.appendChild(dialog);
      const form = dialog.querySelector('form'), error = dialog.querySelector('[role=alert]'), preview = dialog.querySelector('.backup-preview'), progress = dialog.querySelector('.backup-progress'), submit = dialog.querySelector('[type=submit]');
      let boards = null, listed = false, busy = false, turn = 0; // listed は、戻す場所を一覧から選ぶとき
      const picked = () => boards && (!listed ? boards : [...preview.querySelectorAll('input:checked')].map(input => boards[input.value]));
      // 戻す場所の一覧。
      const show = (head, note, checked) => {
        preview.innerHTML = `${head}<p>戻す場所を選んでください。それぞれ「名前${RESTORED}」という新しい部署になります。</p><ul class="backup-places">${boards.map((board, at) => `<li><label><input type="checkbox" name="place" value="${at}"${checked ? ' checked' : ''}>${esc(board.name)}<small>${note(board)}</small></label></li>`).join('')}</ul>`;
        preview.hidden = false; submit.disabled = !picked().length;
      };
      const fail = text => { error.textContent = text; error.hidden = !text; };
      const lock = value => { busy = value; submit.disabled = value || !picked()?.length; for (const input of preview.querySelectorAll('input')) input.disabled = value; form.elements.file.disabled = value; if (form.elements.day) form.elements.day.disabled = value; form.elements.name.disabled = value; dialog.querySelector('[data-backup="cancel"]').disabled = value; };
      for (const type of ['input', 'click', 'keydown']) dialog.addEventListener(type, event => event.stopPropagation());
      dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
      dialog.addEventListener('close', () => { dialog.remove(); mount.querySelector('[data-action="backup-restore"]')?.focus({ preventScroll: true }); });
      dialog.addEventListener('click', event => { if (event.target.closest('[data-backup="cancel"]') && !busy) dialog.close(); });
      dialog.addEventListener('change', async event => {
        event.stopPropagation();
        if (event.target.name === 'place') { submit.disabled = !picked().length; return; }
        if (!['file', 'day'].includes(event.target.name)) return;
        const day = form.elements.day?.value || '', mine = ++turn, file = form.elements.file.files[0];
        boards = null; submit.disabled = true; preview.hidden = true; fail('');
        dialog.querySelector('.backup-file').hidden = Boolean(day); dialog.querySelector('.backup-named').hidden = Boolean(day);
        if (day) {
          // 自動の控えの中身は、戻すと決めた場所の分だけを受け取る。
          boards = autos.find(item => item.day === day).places.map(place => ({ name: place.name, savedAt: place.at, open: () => store.openAutomatic(day, place.id) })); listed = true;
          return show(`<p><strong>${dayName(day)}の自動の控え</strong></p>`, board => `${new Date(board.savedAt).getHours()}時ごろ`, false);
        }
        if (!file) return;
        const result = file.size > core.MAX_BYTES ? { error: 'too-large' } : await core.read(await file.text());
        if (mine !== turn) return;
        if (result.error) return fail(ERRORS[result.error]);
        boards = result.boards; submit.disabled = false;
        listed = boards.length > 1;
        const [first] = boards, saved = `（${date(first.savedAt)}に${esc(first.by)}さんが保存）`;
        if (listed) show(`<p><strong>${esc(result.company)}の会社全体の控え</strong>${saved}</p>`, board => `タスク${board.counts.tasks}件・文書${board.counts.documents}件`, true);
        else preview.innerHTML = `<p><strong>${esc(first.name)}</strong>${saved}</p>${countsMarkup(first.counts)}`;
        preview.hidden = false;
        dialog.querySelector('.backup-named').hidden = listed;
        if (!form.elements.name.value) form.elements.name.value = restoredName(first.name);
      });
      dialog.addEventListener('submit', async event => {
        event.preventDefault(); event.stopPropagation();
        const targets = picked(), many = listed;
        if (busy || !targets?.length) return;
        const name = form.elements.name.value.trim();
        if (!many && !name) { fail('新しい部署の名前を入力してください。'); return form.elements.name.focus(); }
        fail(''); lock(true); progress.hidden = false; progress.textContent = '新しい部署を作っています…';
        const made = [];
        let result = null;
        for (const board of targets) {
          const title = many ? restoredName(board.name) : name;
          let source = board;
          if (board.open) {
            progress.textContent = `「${board.name}」の控えを受け取っています…`;
            const opened = await board.open();
            if (opened.error) { result = { ok: false, error: opened.error }; break; }
            [source] = opened.boards;
          }
          result = await store.restore(source, title, (at, all) => { progress.textContent = `${many ? `「${board.name}」（${made.length + 1}／${targets.length}か所目）を` : ''}書き戻しています… ${at + 1}／${all}`; });
          if (!result.ok) break;
          made.push({ ...result, title });
        }
        lock(false);
        if (!result.ok) { progress.hidden = true; return fail((made.length ? `「${made.map(item => item.title).join('」「')}」は戻し終えました。残りは次の理由で止まりました。戻し終えた場所の印を外して、もう一度お試しください。\n` : '') + (result.error === 'department-limit' ? `部署数の上限（${result.limit}）に達しています。使わない部署をしまうか、「利用者の管理」の「上限を増やす申し込み」から申し込んでください。` : ERRORS[result.error] || ERRORS.network)); }
        progress.hidden = true;
        form.innerHTML = `<h2 id="originBackupTitle">${many ? `${made.length}つの部署を作りました` : `「${esc(name)}」を作りました`}</h2><p>書き戻した件数と中身が、控えと一致しました。</p>${many ? `<ul class="backup-places">${made.map(item => `<li><a href="${esc(store.link(item.id))}">${esc(item.title)}</a>（タスク${item.counts.tasks}件）</li>`).join('')}</ul>` : countsMarkup(result.counts)}<p>一緒に使う人は、左メニューの「部署と権限」で選んでください。</p><footer><button type="button" class="secondary-button" data-backup="cancel">閉じる</button>${many ? '' : `<a class="primary-button" href="${esc(store.link(result.id))}">新しい部署を開く</a>`}</footer>`;
        form.querySelector('a').focus();
      });
      dialog.showModal();
      (form.elements.day || form.elements.file).focus();
    }
    function action(name) {
      if (name === 'backup-save') return void save(wide());
      if (name === 'backup-save-here') return void save(false);
      if (name === 'backup-restore') return open();
      try { root.localStorage.setItem(laterKey(), String(Date.now() + LATER_DAYS * DAY)); } catch { /* 覚えられない端末では、次に開いたときも出る */ }
      render();
    }
    store.subscribe(() => render());
    return Object.freeze({ section, banner, action });
  }
  root.WorkBoardOriginBackup = Object.freeze({ css, create });
})(window);
