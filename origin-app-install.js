// アプリとして追加する案内と、新しい版の知らせ。
// 古い画面が残り続けないよう、画面の部品を端末へ控える仕組みは持たない。通信できないときは、今までどおり開かない。
(function installOriginAppInstall(root) {
  'use strict';
  if (root.WorkBoardOriginAppInstall) return;

  const css = `
.app-notice{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:8px 18px;border-bottom:1px solid var(--accent);background:var(--accent-bg);font-size:14px;line-height:1.6}
.app-notice[hidden]{display:none}
.app-notice p{flex:1 1 260px;margin:0}
.app-notice button{min-height:44px;padding:8px 14px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit;cursor:pointer}
.app-notice .is-main{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}`;
  const HINT_KEY = 'work-board-app-hint', HINT_DAYS = 3, CHECK_MS = 30 * 60 * 1000;

  // 使った日を数え、3日目に一度だけ案内する。
  function countDay(saved, today) {
    const before = saved && typeof saved === 'object' ? saved : {};
    const days = before.last === today ? Number(before.days) || 1 : (Number(before.days) || 0) + 1;
    return { days, last: today, shown: before.shown === true };
  }
  const versionOf = source => source.match(/\bversion:\s*"(\d+)"/)?.[1] || '';

  function create({ mount, notify }) {
    const nav = root.navigator, version = String(root.WORK_BOARD_RELEASE?.version || '');
    const isApp = () => root.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
    const isApple = () => /iPhone|iPad|iPod/.test(nav.userAgent) || nav.platform === 'MacIntel' && nav.maxTouchPoints > 1;
    const canAsk = () => Boolean(root.workBoardInstallPrompt);
    const steps = '画面の共有ボタン（四角から上向きの矢印）を押し、「ホーム画面に追加」を選びます。追加した後の最初の1回は、ログインが必要です。';
    const bar = document.createElement('section');
    bar.className = 'app-notice'; bar.id = 'originAppNotice'; bar.hidden = true; bar.setAttribute('role', 'status');
    // 左メニューと作業の場所の並びを崩さないよう、見出しの帯のすぐ下に置く。
    mount.querySelector('.app-body').before(bar);

    function showBar(message, label, action, main = true) {
      const text = document.createElement('p'); text.textContent = message;
      const button = (name, run, className) => { const node = document.createElement('button'); node.type = 'button'; node.textContent = name; node.className = className; node.addEventListener('click', run); return node; };
      bar.replaceChildren(text, ...(label ? [button(label, action, main ? 'is-main' : '')] : []), button('閉じる', () => { bar.hidden = true; }, ''));
      bar.hidden = false;
    }

    // ---- アプリとして追加 ----
    async function ask() {
      const prompt = root.workBoardInstallPrompt;
      if (!prompt) return;
      root.workBoardInstallPrompt = null; // 同じ確認は一度しか出せない。
      bar.hidden = true;
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') notify('アプリとして追加しました。');
      sync();
    }
    function sync() {
      const status = mount.querySelector('#originAppStatus'), button = mount.querySelector('#originAppButton');
      if (!status) return;
      button.hidden = isApp() || !canAsk();
      status.textContent = isApp() ? `アプリとして開いています。${/Android/.test(nav.userAgent) ? 'ほかのアプリの「共有」でMatoriaを選ぶと、内容の入ったタスクの登録画面が開きます。' : isApple() ? 'iPhoneの「共有」には出ません。登録したいリンクや文は、タスクの説明へ貼り付けてください。' : ''}` : canAsk() ? '追加すると、専用の窓で開けます。'
        : isApple() ? steps : 'ChromeやEdgeでは、アドレス欄の右の「インストール」か、ブラウザのメニューから追加できます。';
    }
    function hint() {
      let saved = null;
      try { saved = JSON.parse(root.localStorage.getItem(HINT_KEY) || 'null'); } catch { /* 壊れた控えは数え直す。 */ }
      const next = countDay(saved, new Date().toLocaleDateString('sv-SE'));
      const show = next.days >= HINT_DAYS && !next.shown && !isApp() && bar.hidden && (canAsk() || isApple());
      try { root.localStorage.setItem(HINT_KEY, JSON.stringify({ ...next, shown: next.shown || show })); } catch { return; }
      if (!show) return;
      if (canAsk()) showBar('このボードは、アプリのように専用の窓で開けます。', '追加する', () => void ask());
      else showBar(`このボードは、ホーム画面から開けます。${steps}`);
    }
    root.addEventListener('workboard:install-ready', () => { sync(); hint(); });
    root.addEventListener('appinstalled', () => { root.workBoardInstallPrompt = null; bar.hidden = true; sync(); });

    // ---- 新しい版 ----
    // 開いたままの窓は古い画面のまま残る。戻ってきたときに確かめ、読み込み直すかは本人が決める。
    let checkedAt = Date.now(), told = '';
    async function checkVersion() {
      if (document.hidden || Date.now() - checkedAt < CHECK_MS) return;
      checkedAt = Date.now();
      try {
        const response = await root.fetch(`release-manifest.js?check=${checkedAt}`, { cache: 'no-store' });
        const latest = response.ok ? versionOf(await response.text()) : '';
        if (!latest || Number(latest) <= Number(version) || latest === told) return;
        told = latest;
        showBar('新しい版が公開されています。書きかけの内容を保存してから、読み込み直してください。', '読み込み直す', () => root.location.reload());
      } catch { /* 通信できないときは、次に戻ってきたときに確かめる。 */ }
    }
    document.addEventListener('visibilitychange', () => void checkVersion());
    root.addEventListener('focus', () => void checkVersion());

    hint();
    return Object.freeze({ sync, ask });
  }

  root.WorkBoardOriginAppInstall = Object.freeze({ css, create, countDay, versionOf });
})(window);
