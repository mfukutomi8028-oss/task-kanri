// ログイン済みの接続だけを差し替える検査用の部品。
// window.__WB_SESSION_STUB__ に { ref, runTransaction } を入れると、以後の保存はそこへ流れる。
export async function installSessionStub(page) {
  await page.addInitScript(() => {
    let original;
    Object.defineProperty(window, 'WorkBoardSession', {
      configurable: true,
      get() {
        const database = window.__WB_SESSION_STUB__;
        if (!original || !database) return original;
        const session = { account: true, db: {}, sdk: { database } };
        return { ...original, ready: Promise.resolve(session), current: () => session };
      },
      set(value) { original = value; }
    });
  });
}
