// 接続設定が無い「この端末だけで使う」状態で開く。ログインを必要としない画面の検査に使う。
export async function useLocalMode(page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
  });
}

// 同じ端末に別の利用者が入り直した状態にする。後から足した初期化ほど後に動くので、最初に決めた名前を上書きできる。
export async function reopenAs(page, user) {
  await page.addInitScript(name => localStorage.setItem('systemTaskUser', name), user);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30_000 });
}
