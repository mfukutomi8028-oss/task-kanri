// Firebase設定
window.firebaseConfig = {
  apiKey: atob("QUl6YVN5QXN3WHg1ako1YjF2MUJkSWpyaTFFTHZqMHEzWUJNdkxN"),
  authDomain: "task-kanri-2ad16.firebaseapp.com",
  databaseURL: "https://task-kanri-2ad16-default-rtdb.firebaseio.com",
  projectId: "task-kanri-2ad16",
  storageBucket: "task-kanri-2ad16.firebasestorage.app",
  messagingSenderId: "872313738387",
  appId: "1:872313738387:web:5adcc567025b4945cd2966",
  measurementId: "G-R0GQ65214Z"
};

// Public configuration only. Do not include service-role keys or Firebase credentials.
// Initial Origin release candidate: merge only after exact-head release and live authorization checks.
// recordLinksEnabled: links from tasks/schedules to their source message are
// deferred to the formal-login release (docs/messaging-record-origin-design.md).
// Keep false; enable only together with WORKBOARD_MESSAGING_RECORD_LINKS_ENABLED
// on the Edge function, after review findings I1-I3 are resolved.
window.WORK_BOARD_MESSAGING = Object.freeze({ enabled: true, endpoint: 'https://aocorhluftiqcygqxdeu.supabase.co/functions/v1/workboard-messaging', attachmentsEnabled: true, recordLinksEnabled: false, region: 'us-east-1' });
// 会社のMicrosoftアカウントでのログイン（board-company-login.js）。Firebase の Authentication で「Microsoft」を有効にしてから true にする。
window.WORK_BOARD_SIGN_IN = Object.freeze({ microsoft: false });
// タスクと文書への添付。メッセージと同じ保管場所と上限を使い、入口だけを分けている。
window.WORK_BOARD_FILES = Object.freeze({ enabled: true, endpoint: 'https://aocorhluftiqcygqxdeu.supabase.co/functions/v1/workboard-files', region: 'us-east-1' });
// 閉じていても届くお知らせ。鍵はサーバーが作って持ち、公開の側だけを画面へ渡す。
window.WORK_BOARD_PUSH = Object.freeze({ enabled: true, endpoint: 'https://aocorhluftiqcygqxdeu.supabase.co/functions/v1/workboard-push', region: 'us-east-1' });
// 管理者ボード（admin.html）だけが使う。無料枠の残り、月末の人数、解約した企業の削除。
window.WORK_BOARD_SITE = Object.freeze({ enabled: true, endpoint: 'https://aocorhluftiqcygqxdeu.supabase.co/functions/v1/workboard-site', region: 'us-east-1' });

// Ver.241: CSSは宣言順を保ったまま並列読込し、JSは依存順を守って逐次読込する。
// version表示はrelease manifestを唯一の値ソースとして、通常起動・復帰時ともこのloaderが同期する。
(function loadStableWorkBoard() {
  // 受付フォーム（request.html）と管理者ボード（admin.html）は接続先の設定だけを使い、ボード本体は読み込まない。
  if (document.documentElement.dataset.page) return;
  const VERSION = window.WORK_BOARD_RELEASE?.version;
  const INVENTORY = window.WORK_BOARD_RELEASE;
  if (!/^(?:0|[1-9]\d*)$/.test(String(VERSION || ''))) {
    console.error('Work board release manifest is unavailable.');
    return;
  }
  const assetUrl = name => `${name}?v=${VERSION}`;
  const STYLES = (INVENTORY.dynamicStyles || []).map(name => [assetUrl(name), name]);
  const SCRIPTS = (INVENTORY.dynamicScripts || []).map(name => [assetUrl(name), name]);
  // 公開のとき、test-harness/pages-bundles.mjs がここへ「まとめたファイル」の一覧を入れる。
  // 手元では null のままで、これまでどおり1つずつ読む。release-manifest.js の bundleAssets を false にすると、公開側も1つずつに戻る。
  const BUNDLES = null;
  const bundled = BUNDLES;
  const bundledDone = new Set();
  if (bundled) window.WORK_BOARD_BUNDLE_DONE = name => bundledDone.add(name);

  function setVersion() {
    const expected = `Ver.${VERSION}`;
    const expectedTitle = `現在のバージョン ${expected}`;
    window.WORK_BOARD_RELEASE_VERSION = VERSION;
    window.WORK_BOARD_VERSION = VERSION;
    document.querySelectorAll(".app-version, .workboard-version-display").forEach(element => {
      if (element.classList.contains("app-version")) element.classList.remove("app-version");
      if (!element.classList.contains("workboard-version-display")) element.classList.add("workboard-version-display");
      if (element.textContent !== expected) element.textContent = expected;
      if (element.title !== expectedTitle) element.title = expectedTitle;
      if (element.dataset.releaseVersion !== VERSION) element.dataset.releaseVersion = VERSION;
    });
  }

  // Prefetch a small window without changing dependency-sensitive script execution order.
  const SCRIPT_PRELOAD_AHEAD = 6;
  const scriptPreloads = new Map();
  function preloadUpcomingScripts(fromIndex) {
    const end = Math.min(SCRIPTS.length, fromIndex + SCRIPT_PRELOAD_AHEAD);
    for (let index = fromIndex; index < end; index += 1) {
      const [src, marker] = SCRIPTS[index];
      if (scriptPreloads.has(marker)) continue;
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'script';
      link.href = src;
      scriptPreloads.set(marker, link);
      document.head.appendChild(link);
    }
  }
  // Keep each CSS file's declared cascade slot even when a retry reloads it later.
  const styleSlots = new Map();
  function preserveStyleOrder() {
    for (const [, marker] of STYLES) {
      const slot = document.createComment('workboard-style:' + marker);
      styleSlots.set(marker, slot);
      document.head.appendChild(slot);
    }
  }
  const ASSET_TIMEOUT_MS = 12000;

  function reportAsset(kind, url, ok, reason = ok ? "loaded" : "error") {
    const result = { kind, url, ok, reason, release: VERSION, at: Date.now() };
    (window.WORK_BOARD_ASSET_RESULTS ||= []).push(result);
    if (!ok) console.warn("Work board asset failed", result);
    window.dispatchEvent(new CustomEvent("workboardasset", { detail: result }));
  }

  function loadStylesheet(href, marker) {
    return new Promise(resolve => {
      let link = document.querySelector(`link[data-workboard-style="${marker}"]`);
      if (link) {
        if (link.dataset.loaded === "true") { resolve(true); return; }
        // A failed response must not permanently poison a retry.
        // Recreate only failed nodes; already loaded or in-flight nodes are reused.
        if (link.dataset.failed) link.remove();
        else { waitForAsset(link, "style", href, resolve); return; }
      }

      link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.dataset.workboardStyle = marker;
      waitForAsset(link, "style", href, resolve);
      document.head.insertBefore(link, styleSlots.get(marker) || null);
    });
  }

  function loadScript(src, marker) {
    return new Promise(resolve => {
      if (bundledDone.has(marker)) { resolve(true); return; }
      const existing = document.querySelector(`script[data-workboard-stable="${marker}"]`);
      if (existing) {
        if (existing.dataset.loaded === "true") { resolve(true); return; }
        if (existing.dataset.failed) existing.remove();
        else { waitForAsset(existing, "script", src, resolve); return; }
      }

      const script = document.createElement("script");
      script.src = src;
      script.defer = true;
      script.dataset.workboardStable = marker;
      waitForAsset(script, "script", src, resolve);
      document.head.appendChild(script);
    });
  }

  function waitForAsset(element, kind, url, resolve) {
    let settled = false;
    const finish = (ok, reason) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (ok) element.dataset.loaded = "true";
      else element.dataset.failed = reason;
      reportAsset(kind, url, ok, reason);
      resolve(ok);
    };
    const timeoutId = setTimeout(() => finish(false, "timeout"), ASSET_TIMEOUT_MS);
    element.addEventListener("load", () => finish(true, "loaded"), { once: true });
    element.addEventListener("error", () => finish(false, "error"), { once: true });
  }

  function preload(kind, href) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = kind;
    link.href = href;
    document.head.appendChild(link);
  }
  async function loadBundledStyles() {
    if (await loadStylesheet(assetUrl(bundled.styles.file), bundled.styles.file)) return STYLES.map(() => true);
    return Promise.all(STYLES.map(([href, marker]) => loadStylesheet(href, marker)));
  }
  // まとめたファイルの途中で1つが失敗しても、別々に読んだときと同じく、残りは続ける。
  async function loadBundledScripts() {
    const results = [];
    for (const { file, names } of bundled.scripts) {
      const arrived = await loadScript(assetUrl(file), file);
      const stopped = names.findIndex(name => !bundledDone.has(name));
      if (stopped < 0) { results.push(...names.map(() => true)); continue; }
      if (arrived) bundledDone.add(names[stopped]);
      for (const name of names) results.push(await loadScript(assetUrl(name), name));
    }
    return results;
  }

  function notifyAssetsReady(styleResults, scriptResults) {
    const detail = {
      release: VERSION,
      styles: { total: STYLES.length, failed: styleResults.filter(ok => !ok).length },
      scripts: { total: SCRIPTS.length, failed: scriptResults.filter(ok => !ok).length }
    };
    window.WORK_BOARD_ASSETS_READY = true;
    window.WORK_BOARD_ASSET_SUMMARY = detail;
    document.documentElement.dataset.workboardAssetsReady = VERSION;
    window.dispatchEvent(new CustomEvent("workboard:assets-ready", { detail }));
  }

  // 前にログインした端末では、確認を待つ間に、まとめたファイルの受け取りだけを始める。動かすのは確認が終わってから。
  const loggedInBefore = () => { try { return Boolean(localStorage.getItem('systemTaskUser')); } catch { return false; } };
  function preloadBundles() {
    if (!bundled || preloadBundles.done) return;
    preloadBundles.done = true;
    preload('style', assetUrl(bundled.styles.file));
    bundled.scripts.forEach(({ file }) => preload('script', assetUrl(file)));
  }

  if (loggedInBefore()) preloadBundles();

  async function start() {
    // ログインと権限の確認が終わるまで、画面の部品も読み込まない。
    await window.WorkBoardSession.ready;
    const styleResults = [];
    const scriptResults = [];
    try {
      setVersion();
      preserveStyleOrder();
      if (bundled) preloadBundles();
      else preloadUpcomingScripts(0);

      // CSS links are appended in cascade order, but CSS download and the
      // dependency-sensitive script chain can overlap. Keep the first-paint
      // guard until BOTH groups settle; do not expose partially styled UI.
      const stylesReady = bundled ? loadBundledStyles() : Promise.all(
        STYLES.map(([href, marker]) => loadStylesheet(href, marker))
      );

      // Network requests overlap, but existing script execution remains strictly serial.
      let scriptIndex = 0;
      if (bundled) scriptResults.push(...await loadBundledScripts());
      else for (const [src, marker] of SCRIPTS) {
        preloadUpcomingScripts(scriptIndex++);
        scriptResults.push(await loadScript(src, marker));
        scriptPreloads.get(marker)?.remove();
        scriptPreloads.delete(marker);
      }

      // Wait for all styles before the ready event, even though JS was
      // allowed to execute while styles were still downloading.
      styleResults.push(...await stylesReady);

    } catch (error) {
      console.error("Work board asset loader failed", error);
    } finally {
      notifyAssetsReady(styleResults, scriptResults);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  window.addEventListener("pageshow", setVersion);
  window.addEventListener("focus", setVersion);
})();