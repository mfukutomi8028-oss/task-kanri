// アプリとして追加した端末の入口。「共有」から届いた内容、アイコンの長押しで選んだ操作、アイコンの未読数を受け持つ。
// 共有された内容はサーバーへ送らず、push-worker.js が端末の中（Cache の matomia-share）へ置いたものを一度だけ読む。
(function installOriginAppEntry(root) {
  'use strict';
  if (root.WorkBoardOriginAppEntry) return;
  // 端末に残る以前の push-worker.js とも受け渡せるよう、名前は製品名に合わせて変えない。
  const SHARE_CACHE = 'matomia-share', KEEP_MS = 24 * 60 * 60 * 1000, STARTS = ['task', 'today', 'search'];
  const isApp = () => root.matchMedia('(display-mode: standalone)').matches;
  const clean = (value, max) => String(value || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);

  // 題名がない共有は、本文の最初の行を題名にする。URLだけのときは、サイトの名前を使う。
  function taskOf(shared) {
    const text = clean(shared.text, 4000), url = clean(shared.url, 2000), body = [text, url && !text.includes(url) ? url : ''].filter(Boolean).join('\n');
    const line = clean(shared.title, 80) || clean(body.split('\n').find(item => item.trim() && !/^https?:\/\/\S+$/.test(item.trim())), 80);
    const address = /https?:\/\/[^\s/]+/.exec(body)?.[0];
    return { title: line || (address ? `${new URL(address).host} の確認` : ''), desc: body };
  }
  async function takeShared() {
    if (!root.caches || !await root.caches.has(SHARE_CACHE)) return null;
    const saved = await (await root.caches.open(SHARE_CACHE)).match('shared');
    const shared = await saved?.json().catch(() => null);
    return shared && Date.now() - shared.at < KEEP_MS ? shared : null;
  }
  const forgetShared = () => root.caches?.delete(SHARE_CACHE).catch(() => {});

  function create({ notify, getSnapshot, newTask, openToday, openSearch }) {
    const nav = root.navigator;
    // 共有を受け取るのは、アプリとして追加した端末だけ。
    if (isApp()) void nav.serviceWorker?.register('push-worker.js', { scope: './', updateViaCache: 'none' }).catch(error => console.warn('「共有」の受け取りを始められませんでした', error));

    const whenReady = () => new Promise(resolve => {
      const timer = setInterval(() => {
        const mode = getSnapshot()?.connectionMode;
        if (document.documentElement.dataset.modernOriginReady !== 'true' || mode !== 'remote-online' && mode !== 'local-only') return;
        clearInterval(timer); resolve();
      }, 200);
    });
    async function start() {
      const url = new URL(root.location.href), asked = url.searchParams.get('start');
      if (asked !== null) { url.searchParams.delete('start'); root.history.replaceState(root.history.state, '', url); }
      const shared = await takeShared().catch(() => null);
      if (!shared && !STARTS.includes(asked)) return;
      await whenReady();
      const canAdd = getSnapshot().canAdd;
      if (shared) await forgetShared();
      if ((shared || asked === 'task') && !canAdd) return notify('このボードは見るだけの設定のため、タスクを登録できません。');
      if (shared) newTask(taskOf(shared));
      else if (asked === 'task') newTask({});
      else if (asked === 'search') openSearch();
      else openToday();
    }

    let shown = -1;
    function setBadge(count) {
      if (count === shown || !nav.setAppBadge) return;
      shown = count;
      void (count ? nav.setAppBadge(count) : nav.clearAppBadge()).catch(() => { /* 対応していない端末では出さない。 */ });
    }
    void start();
    return Object.freeze({ setBadge });
  }

  root.WorkBoardOriginAppEntry = Object.freeze({ create, taskOf });
})(window);
