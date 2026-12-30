// 会社のMicrosoftアカウント（仕事用・学校用）でのログイン。
// Microsoft の画面で本人を確かめ、この画面は結果だけを受け取る。Microsoft のパスワードは、ここには届かない。
// 使えるようにするのは config.js の WORK_BOARD_SIGN_IN。同じメールアドレスの登録がすでにあるときは、
// 別人の乗っ取りを防ぐため自動では結び付けず、パスワードでログインした本人に「アカウント」の画面から結び付けてもらう。
(function installCompanyLogin(root) {
  'use strict';
  if (root.WorkBoardCompanyLogin) return;
  const PROVIDER = 'microsoft.com';

  function messageOf(error) {
    const code = String(error?.code || '');
    if (/popup-closed|cancelled-popup|user-cancelled/.test(code)) return 'Microsoftの画面が閉じられました。続けるときは、もう一度押してください。';
    if (/popup-blocked/.test(code)) return 'Microsoftの画面を開けませんでした。このサイトのポップアップを許可してから、もう一度押してください。';
    if (/account-exists-with-different-credential|email-already-in-use/.test(code)) return 'このメールアドレスは、パスワードでの登録があります。パスワードでログインした後、「アカウント」の「会社のMicrosoftアカウント」から設定してください。';
    if (/credential-already-in-use|provider-already-linked/.test(code)) return 'このMicrosoftアカウントは、別の登録で使われています。';
    if (/requires-recent-login|user-token-expired/.test(code)) return 'ログインしてから時間がたっています。一度ログアウトし、ログインし直してから、もう一度進めてください。';
    if (/user-disabled/.test(code)) return 'このアカウントは停止されています。管理者へご連絡ください。';
    if (/operation-not-allowed|unauthorized-domain/.test(code)) return 'いまはMicrosoftアカウントを使えません。メールアドレスとパスワードでログインしてください。';
    if (/network|timeout/.test(`${code} ${error?.message || ''}`)) return '通信できませんでした。接続を確認して、もう一度お試しください。';
    return 'Microsoftアカウントで進めませんでした。会社の設定で止められていることもあります。もう一度試しても進めないときは、管理者へご連絡ください。';
  }

  function create({ auth, sdk }) {
    // organizations は、個人用のMicrosoftアカウントを含めない指定。
    const provider = () => {
      const microsoft = new sdk.OAuthProvider(PROVIDER);
      microsoft.setCustomParameters({ tenant: 'organizations', prompt: 'select_account' });
      return microsoft;
    };
    const find = id => auth.currentUser?.providerData.find(item => item.providerId === id) || null;
    return Object.freeze({
      enabled: root.WORK_BOARD_SIGN_IN?.microsoft === true, messageOf,
      linked: () => find(PROVIDER), hasPassword: () => Boolean(find('password')),
      signIn: () => sdk.signInWithPopup(auth, provider()),
      link: () => sdk.linkWithPopup(auth.currentUser, provider()),
      unlink: () => sdk.unlink(auth.currentUser, PROVIDER)
    });
  }
  root.WorkBoardCompanyLogin = Object.freeze({ create });
})(window);
