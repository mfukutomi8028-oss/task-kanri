// 「受け取るお知らせ」の画面。保存と判断は notice-settings.js が受け持つ。
(function installOriginNoticeSettings(root) {
  'use strict';
  const store = root.WorkBoardNoticeSettings;
  if (!store || root.WorkBoardOriginNoticeSettings) return;

  const css = `
.notice-dialog{width:min(600px,calc(100% - 28px))}
.notice-dialog form{display:grid;grid-template-columns:minmax(0,1fr);gap:20px}
.notice-table{width:100%;border-collapse:collapse;font-size:14px}
.notice-table th{font-weight:650;text-align:left}
.notice-table thead th{padding:0 0 8px;color:var(--muted);font-size:12px}
.notice-table thead th+th,.notice-table td{width:84px;text-align:center}
.notice-table tbody tr{border-top:1px solid var(--line)}
.notice-table tbody th{padding:9px 8px 9px 0}
.notice-table tbody small{display:block;color:var(--muted);font-size:12px;font-weight:400;line-height:1.5}
.notice-table td label{display:grid;place-items:center;min-height:44px;cursor:pointer}
.notice-dialog input[type=checkbox]{flex:none;width:19px;height:19px;margin:0;accent-color:var(--accent)}
.notice-dialog input:disabled{cursor:not-allowed;opacity:.5}
.notice-quiet{display:grid;min-width:0;gap:2px;margin:0;padding:0;border:0}
.notice-quiet legend{padding:0;margin-bottom:2px;font-size:14px;font-weight:650}
.notice-quiet>label{display:flex;align-items:center;gap:10px;min-height:44px;font-size:14px;cursor:pointer}
.notice-times span{flex:none;white-space:nowrap}
@media(max-width:480px){.notice-table thead th+th,.notice-table td{width:62px}}
.notice-times{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding-left:29px}
.notice-times.is-due{padding-left:0}
.notice-times label{display:flex;align-items:center;gap:8px;font-size:14px}
.notice-times input{width:auto;min-height:44px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);font:inherit}
.notice-dialog p{margin:0;color:var(--muted);font-size:12px;line-height:1.7}
.notice-dialog .notice-error,.notice-dialog .notice-push-error{color:var(--red);font-size:13px;font-weight:650}
.notice-dialog .notice-error:empty{display:none}
.notice-dialog .origin-bulk-review-footer .is-main{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.notice-push{display:grid;gap:8px;padding:12px 14px;border:1px solid var(--line);border-radius:10px}
.notice-push[hidden]{display:none}
.notice-push h3{margin:0;font-size:14px;font-weight:650}
.notice-push .notice-push-state{color:var(--ink);font-size:14px}
.notice-push div{display:flex;flex-wrap:wrap;gap:8px}
.notice-push button{min-height:44px;padding:8px 14px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit;font-size:14px;cursor:pointer}
.notice-push button:disabled{opacity:.55;cursor:default}
.origin-inbox-muted{margin:14px 0 4px;text-align:center;color:var(--muted);font-size:12px}
.origin-inbox-later{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.origin-inbox-later button,.origin-inbox-later-list button{min-height:36px;padding:6px 12px;border:1px solid var(--accent);border-radius:8px;background:var(--paper);color:var(--accent-dark);font:inherit;font-size:12px;font-weight:650;cursor:pointer}
@media(max-width:770px){.origin-inbox-later button,.origin-inbox-later-list button{min-height:44px}}
.origin-inbox-members{display:grid;gap:8px;margin:0 0 10px;padding:0 0 0 12px;border-left:2px solid var(--line);list-style:none;color:var(--ink);font-size:13px;line-height:1.6;overflow-wrap:anywhere}
.origin-inbox-members small{display:block;color:var(--muted);font-size:11px}
.origin-inbox-later-list{margin:4px 0 0;padding:0;list-style:none;text-align:left}
.origin-inbox-later-list li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 2px;border-top:1px solid var(--line)}
.origin-inbox-later-list span{min-width:0;overflow-wrap:anywhere;color:var(--ink)}
.origin-inbox-later-list small{display:block;color:var(--muted)}
.origin-inbox-later-list button{flex:none;white-space:nowrap}
.origin-inbox-muted>button{min-height:44px;padding:0 6px;border:0;background:none;color:var(--accent-dark);font:inherit;text-decoration:underline;cursor:pointer}`;

  const ERRORS = { 'not-ready': '設定を読み込めていません。通信を確認して、もう一度お試しください。', storage: 'この端末に保存できませんでした。', network: '保存できませんでした。通信を確認して、もう一度お試しください。' };
  const PERMISSION = {
    default: 'PCの通知を出すには、ブラウザの許可が要ります。保存すると確認が出ます。',
    denied: 'PCの通知は、ブラウザの設定で止められています。アドレス欄の左のマークから「通知」を許可すると届きます。',
    unsupported: 'このブラウザは、PCの通知に対応していません。'
  };

  // 閉じていても受け取れるか。端末ごとの話なので、保存ボタンとは分けて、その場で入れる・止める。
  const PUSH = {
    'needs-home': 'iPhoneやiPadでは、先にホーム画面へ追加し、そこから開くと使えます。',
    'needs-keep': 'この端末は、ブラウザを閉じるとログアウトします。ログインし直すときに「ログインしたままにする」を選ぶと使えます。',
    unsupported: 'このブラウザは、閉じている間のお知らせに対応していません。',
    denied: '通知がブラウザの設定で止められています。アドレス欄の左のマークから「通知」を許可すると使えます。',
    off: 'この端末では、ボードを開いている間だけ届きます。',
    on: 'この端末では、ボードを閉じていても届きます。'
  };
  const PUSH_ERRORS = { denied: '通知が許可されなかったため、変えていません。', limit: '登録できる端末の上限（1人10台）か、短い時間の回数の上限に達しました。', forbidden: 'ログインを確かめられませんでした。読み込み直してください。',
    missing: 'この端末の登録が見つかりません。いったん止めてから、もう一度受け取るようにしてください。', browser: 'ブラウザが受け取る準備をできませんでした。時間をおいてお試しください。',
    service: 'ブラウザ会社の配信サービスにつながりませんでした。時間をおいても変わらないときは、ネットワークかブラウザの設定で止められています。',
    brave: 'Braveの設定で止められています。アドレス欄に brave://settings/privacy と入れて開き、「プッシュメッセージングにGoogleサービスを使用」をオンにしてから、Braveのウィンドウをすべて閉じて開き直してください。' };

  function create({ mount, esc, notify, returnFocus }) {
    const dialog = document.createElement('dialog');
    dialog.id = 'noticeSettingsDialog';
    dialog.className = 'origin-bulk-review-dialog notice-dialog';
    dialog.setAttribute('aria-labelledby', 'noticeSettingsTitle');
    mount.appendChild(dialog);
    let saving = false;
    const permission = () => root.WorkBoardReminderCenter?.permission() || 'unsupported';

    function draw() {
      const { kinds, quiet, due } = store.current(), check = (name, label, checked, disabled) =>
        `<label><input type="checkbox" name="${name}" aria-label="${esc(label)}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}/></label>`;
      dialog.innerHTML = `<header class="origin-bulk-review-head"><h2 id="noticeSettingsTitle">受け取るお知らせ</h2></header>
<div class="origin-bulk-review-body"><form>
<table class="notice-table"><thead><tr><th scope="col">種類</th><th scope="col">受け取る</th><th scope="col">PCの通知</th></tr></thead><tbody>
${store.KINDS.map(kind => `<tr><th scope="row">${kind.label}${kind.note ? `<small>${kind.note}</small>` : ''}</th>
<td>${check(`on-${kind.id}`, `${kind.label}を受け取る`, kinds[kind.id].on, kind.fixed)}</td><td>${check(`pc-${kind.id}`, `${kind.label}をPCの通知でも知らせる`, kinds[kind.id].pc, !kinds[kind.id].on)}</td></tr>`).join('')}
</tbody></table>
<p>PCの通知は、ボードを開いている間、ほかの作業をしていても届きます。${esc(PERMISSION[permission()] || '')}</p>
<section class="notice-push" aria-labelledby="noticePushTitle" hidden></section>
<fieldset class="notice-quiet"><legend>タスクの期限を知らせる時刻</legend>
<div class="notice-times is-due"><label>前の日の<input type="time" name="evening" value="${due.evening}" required/></label><label>当日の<input type="time" name="morning" value="${due.morning}" required/></label></div>
<p>閉じているときは、「ボードを閉じていても受け取る」を入れた端末に届きます。</p></fieldset>
<fieldset class="notice-quiet"><legend>音と通知を止める時間</legend>
<label><input type="checkbox" name="quiet" ${quiet.on ? 'checked' : ''}/>毎日、決めた時間は止める</label>
<div class="notice-times"><input type="time" name="from" aria-label="止め始める時刻" value="${quiet.from}" required/><span>から</span><input type="time" name="to" aria-label="終わる時刻" value="${quiet.to}" required/><span>まで</span></div>
<label><input type="checkbox" name="holidays" ${quiet.holidays ? 'checked' : ''}/>土日と祝日は1日中止める</label>
<p>止めている間に届いたお知らせも、受信箱と画面には残ります。</p></fieldset>
<p class="notice-error" role="alert"></p></form></div>
<footer class="origin-bulk-review-footer"><button type="button" data-notice="close">閉じる</button><button type="button" data-notice="save" class="is-main">保存</button></footer>`;
      pushError = ''; syncFields(); drawPush();
    }
    let pushing = false, pushError = '';
    function drawPush() {
      const box = dialog.querySelector('.notice-push'), push = root.WorkBoardPush, state = push?.state() || 'off-server';
      if (!box) return;
      box.hidden = state === 'off-server';
      const focused = box.contains(mount.getRootNode().activeElement);
      box.innerHTML = `<h3 id="noticePushTitle">ボードを閉じていても受け取る</h3><p class="notice-push-state" role="status">${PUSH[state] || ''}</p>${pushError ? `<p class="notice-push-error" role="alert">${esc(pushError)}</p>` : ''}
${state === 'on' || state === 'off' ? `<div>${state === 'on' ? '<button type="button" data-notice="push-test">試しに送る</button><button type="button" data-notice="push-off">この端末では止める</button>' : '<button type="button" data-notice="push-on">この端末で受け取る</button>'}</div>
<p>届くのは、予定の15分前、確認リマインダー、担当になったとき、メンション・返信、担当タスクの期限です。メッセージや受付など、そのほかのお知らせは、開いている間だけ届きます。受け取らない種類と、止める時間は、ここでも効きます。ブラウザ会社の配信を通るため、件名や名前は送らず「担当になりました」のように出ます。PCでは、ブラウザを完全に終わらせている間は届きません。</p>` : ''}`;
      if (pushing) for (const button of box.querySelectorAll('button')) button.disabled = true;
      else if (focused) box.querySelector('button')?.focus();
    }
    root.WorkBoardPush?.subscribe(drawPush);
    async function runPush(command) {
      if (pushing) return;
      const push = root.WorkBoardPush;
      pushing = true; pushError = ''; drawPush();
      const { status } = await (command === 'push-on' ? push.enable() : command === 'push-off' ? push.disable() : push.test());
      pushing = false; if (status !== 'ok') pushError = PUSH_ERRORS[status] || 'サーバーに届きませんでした。通信を確認して、もう一度お試しください。';
      drawPush();
      dialog.querySelector('.notice-push button')?.focus();
      if (status !== 'ok') return;
      notify(command === 'push-on' ? 'この端末で、閉じていても受け取ります。' : command === 'push-off' ? 'この端末では、開いている間だけ受け取ります。' : 'お知らせを送りました。数秒で届きます。');
    }
    const field = name => dialog.querySelector(`[name="${name}"]`);
    function syncFields() {
      for (const kind of store.KINDS) field(`pc-${kind.id}`).disabled = !field(`on-${kind.id}`).checked;
      for (const name of ['evening', 'morning']) field(name).disabled = !field('on-due').checked;
      for (const name of ['from', 'to']) field(name).disabled = !field('quiet').checked;
    }
    const fail = message => { dialog.querySelector('.notice-error').textContent = message; };

    async function save() {
      if (saving) return;
      const before = store.current(), quiet = { on: field('quiet').checked, from: field('from').value || before.quiet.from, to: field('to').value || before.quiet.to, holidays: field('holidays').checked };
      if (quiet.on && quiet.from === quiet.to) { fail('始まりと終わりは、違う時刻にしてください。'); return field('to').focus(); }
      const kinds = Object.fromEntries(store.KINDS.map(kind => [kind.id, { on: field(`on-${kind.id}`).checked, pc: field(`pc-${kind.id}`).checked }]));
      // 許可の確認はボタンを押した操作の中でしか出せないため、保存より先に頼む。
      const asks = permission() === 'default' && store.KINDS.some(kind => kinds[kind.id].on && kinds[kind.id].pc && !before.kinds[kind.id].pc);
      const asked = asks ? root.WorkBoardReminderCenter.requestPermission() : null;
      saving = true;
      for (const button of dialog.querySelectorAll('footer button')) button.disabled = true;
      const result = await store.save({ kinds, quiet, due: { evening: field('evening').value || before.due.evening, morning: field('morning').value || before.due.morning } });
      await asked;
      saving = false;
      for (const button of dialog.querySelectorAll('footer button')) button.disabled = false;
      if (!result.ok) return fail(ERRORS[result.error] || ERRORS.network);
      close();
      notify('お知らせの設定を保存しました。');
    }
    function open() { draw(); if (!dialog.open) dialog.showModal(); field(`on-${store.KINDS[1].id}`).focus({ preventScroll: true }); }
    function close() { if (dialog.open) dialog.close(); returnFocus(); }

    dialog.addEventListener('cancel', event => { event.preventDefault(); if (!saving) close(); });
    dialog.addEventListener('submit', event => { event.preventDefault(); event.stopPropagation(); void save(); });
    dialog.addEventListener('click', event => {
      event.stopPropagation();
      const command = event.target === dialog ? 'close' : event.target.closest('[data-notice]')?.dataset.notice;
      if (command === 'save') void save();
      else if (command?.startsWith('push-')) void runPush(command);
      else if (command === 'close' && !saving) close();
    });
    for (const type of ['input', 'change']) dialog.addEventListener(type, event => { event.stopPropagation(); fail(''); syncFields(); });

    // 受信箱の下に、隠している未読があることを示す。気づかないまま溜まるのを防ぐ。
    const mutedMarkup = () => {
      const count = root.WorkBoardWorkflowV152?.mutedCount?.() || 0;
      return count ? `<p class="origin-inbox-muted">受け取らない設定の未読が${count}件あります。<button type="button" data-action="notice-settings">設定を見る</button></p>` : '';
    };
    return Object.freeze({ open, mutedMarkup });
  }

  root.WorkBoardOriginNoticeSettings = Object.freeze({ css, create });
})(window);
