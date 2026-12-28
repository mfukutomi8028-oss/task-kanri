// 通常の画面（Origin）と、Originを読み込めないときの予備の画面（Classic）を切り替える唯一の入口。
// 予備の画面は、保存と通知を受け持つ従来の画面そのもの。Originが使えない間だけ利用者に見せる。
// 選択はこの端末だけに残り、業務データには触れない。
(function installModernDisplayV356() {
  'use strict';
  if (document.getElementById('wbDisplayChoiceV356')) return;

  const root = document.documentElement;
  const startup = window.WorkBoardStartup;
  const cards = document.querySelector('.sidebar .user-card');
  if (!cards || !startup) return;

  const field = document.createElement('div');
  field.id = 'wbDisplayChoiceV356';
  field.className = 'wb-display-choice-v356';
  const help = document.createElement('small');
  help.setAttribute('role', 'status');
  const openOrigin = document.createElement('button');
  openOrigin.type = 'button';
  openOrigin.className = 'ghost-button';
  openOrigin.dataset.wbDisplayChoice = 'modern';
  openOrigin.textContent = '通常の画面へ戻る';
  openOrigin.addEventListener('click', () => selectMode('modern'));
  field.append(help, openOrigin);
  cards.appendChild(field);

  // 読み込みが終わるまで画面を覆い、再試行と予備の画面への退避を案内する。
  const switchPanel = document.createElement('section');
  switchPanel.id = 'wbDisplaySwitchV459';
  switchPanel.hidden = true;
  switchPanel.setAttribute('role', 'dialog');
  switchPanel.setAttribute('aria-modal', 'true');
  switchPanel.setAttribute('aria-labelledby', 'wbDisplaySwitchTitleV459');

  const switchCard = document.createElement('div');
  switchCard.className = 'wb-display-switch-card-v459';
  const switchSpinner = document.createElement('span');
  switchSpinner.className = 'wb-display-switch-spinner-v459';
  switchSpinner.setAttribute('aria-hidden', 'true');
  const switchTitle = document.createElement('strong');
  switchTitle.id = 'wbDisplaySwitchTitleV459';
  switchTitle.textContent = '画面を準備しています';
  const switchMessage = document.createElement('p');
  switchMessage.id = 'wbDisplaySwitchMessageV459';
  switchMessage.setAttribute('role', 'status');
  switchMessage.setAttribute('aria-live', 'polite');
  const switchActions = document.createElement('div');
  switchActions.className = 'wb-display-switch-actions-v459';
  const switchRetry = document.createElement('button');
  switchRetry.type = 'button';
  switchRetry.setAttribute('data-wb-display-retry', '');
  switchRetry.hidden = true;
  switchRetry.textContent = '再試行';
  const switchClassic = document.createElement('button');
  switchClassic.type = 'button';
  switchClassic.setAttribute('data-wb-display-classic', '');
  switchClassic.textContent = '予備の画面で開く';
  switchActions.append(switchRetry, switchClassic);
  switchCard.append(switchSpinner, switchTitle, switchMessage, switchActions);
  switchPanel.appendChild(switchCard);
  document.body.appendChild(switchPanel);
  let switchMode = '';
  let switchTimer = 0;
  let switchAttempt = 0;
  let switchAssetsOk = null;
  let switchPreviousFocus = null;

  const displayReady = mode => mode === 'classic'
    || (root.dataset.modernOriginReady === 'true' && Boolean(document.getElementById('modernOriginRoot')));

  function closeSwitch() {
    if (!switchMode && switchPanel.hidden) return;
    window.clearTimeout(switchTimer);
    switchAttempt += 1;
    switchMode = '';
    switchAssetsOk = null;
    switchPanel.hidden = true;
    switchRetry.hidden = true;
    const formerFocus = switchPreviousFocus;
    switchPreviousFocus = null;
    if (formerFocus?.isConnected && formerFocus.getClientRects().length) {
      formerFocus.focus({ preventScroll: true });
    }
  }

  function switchFailure(message, reload = false) {
    if (!switchMode || root.dataset.wbDisplay !== switchMode || displayReady(switchMode)) return;
    window.clearTimeout(switchTimer);
    switchPanel.dataset.phase = 'error';
    switchMessage.textContent = message;
    switchRetry.textContent = reload ? 'ページを再読み込み' : '再試行';
    switchRetry.dataset.reload = String(reload);
    switchRetry.hidden = false;
  }

  function armSwitchTimeout(mode) {
    window.clearTimeout(switchTimer);
    switchTimer = window.setTimeout(() => {
      if (switchMode !== mode || displayReady(mode)) return;
      switchFailure(
        switchAssetsOk === true
          ? '画面の初期化が完了しませんでした。ページを再読み込みしてください。'
          : '画面の読み込みに時間がかかっています。通信状態を確認して再試行してください。',
        switchAssetsOk === true
      );
    }, 30000);
  }

  function watchSwitchAssets(mode) {
    const loader = window.WorkBoardDisplayAssets;
    if (!loader?.ensure) {
      switchFailure('画面の読み込み機能が利用できません。予備の画面で開いてください。', true);
      return;
    }
    const attempt = ++switchAttempt;
    Promise.resolve(loader.ensure(mode)).then(ok => {
      if (attempt !== switchAttempt || switchMode !== mode || root.dataset.wbDisplay !== mode) return;
      switchAssetsOk = ok;
      if (displayReady(mode)) { closeSwitch(); return; }
      if (!ok) switchFailure('必要な画面ファイルを読み込めませんでした。通信状態を確認して再試行してください。');
    }, () => {
      if (attempt === switchAttempt) switchFailure('読み込みに失敗しました。もう一度お試しください。');
    });
  }

  function beginSwitch(mode) {
    // Initial cold boot already owns its own blocking progress/retry screen.
    if (!window.WORK_BOARD_ASSETS_READY || displayReady(mode)) { closeSwitch(); return; }
    if (switchMode === mode && !switchPanel.hidden) return;
    window.clearTimeout(switchTimer);
    if (!switchMode) switchPreviousFocus = document.activeElement;
    switchMode = mode;
    switchAssetsOk = null;
    switchPanel.dataset.phase = 'loading';
    switchMessage.textContent = '必要な画面ファイルを読み込んでいます。';
    switchRetry.hidden = true;
    switchPanel.hidden = false;
    switchClassic.focus({ preventScroll: true });
    armSwitchTimeout(mode);
  }

  switchClassic.addEventListener('click', () => selectMode('classic'));
  switchRetry.addEventListener('click', () => {
    if (!switchMode) return;
    if (switchRetry.dataset.reload === 'true') { location.reload(); return; }
    const mode = switchMode;
    switchAssetsOk = null;
    switchPanel.dataset.phase = 'loading';
    switchMessage.textContent = '画面ファイルを再取得しています。';
    switchRetry.hidden = true;
    armSwitchTimeout(mode);
    watchSwitchAssets(mode);
  });
  window.addEventListener('workboard:display-ready', () => {
    if (switchMode && root.dataset.wbDisplay === switchMode && displayReady(switchMode)) closeSwitch();
  });

  function apply() {
    const mode = startup.readMode();
    beginSwitch(mode);
    root.dataset.wbDisplay = mode;
    help.textContent = '予備の画面を表示しています。';
    if (switchMode === mode) watchSwitchAssets(mode);
  }

  function selectMode(mode) {
    if (document.querySelector('dialog[open]') || document.body.classList.contains('task-dragging')) {
      help.textContent = '編集中の画面を閉じてから切り替えてください。';
      return;
    }
    startup.saveMode(mode);
    apply();
  }

  window.WorkBoardDisplayController = Object.freeze({ getMode: () => root.dataset.wbDisplay, selectMode });
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === startup.FALLBACK_KEY) apply();
  });
  window.addEventListener('pageshow', apply);
  apply();
})();
