// 2段階認証。パスワードに加えて、スマートフォンの認証アプリに出る6桁のコードでログインする。
// ログイン画面（board-session.js）とアカウントの画面（board-account.js）が共用するため、ボードを開く前から読み込む。
(function installSecondFactor(root) {
  'use strict';
  if (root.WorkBoardSecondFactor) return;
  const ISSUER = 'Matomia', codeOf = error => String(error?.code || '');
  function messageOf(error) {
    const code = codeOf(error);
    if (/invalid-verification-code|missing-code|totp-challenge-timeout/.test(code)) return 'コードが違います。いま出ている6桁を入れてください。続けて違うときは、スマートフォンの時刻が合っているか確かめてください。';
    if (/requires-recent-login|user-token-expired/.test(code)) return 'ログインしてから時間がたっています。一度ログアウトし、ログインし直してから、もう一度進めてください。';
    if (/too-many|quota/.test(code)) return '続けて試したため、少しの間できません。しばらく待ってからお試しください。';
    if (/operation-not-allowed|unsupported/.test(code)) return 'いまは2段階認証を設定できません。問い合わせから知らせてください。';
    if (/network|timeout/.test(`${code} ${error?.message || ''}`)) return '通信できませんでした。接続を確認して、もう一度お試しください。';
    return 'うまくいきませんでした。もう一度お試しください。';
  }
  // QRコードは画面の中で作る。中身の文字は、外のサービスへ送らない。
  let drawer = null;
  const loadDrawer = () => drawer ||= root.WorkBoardQrCode ? Promise.resolve() : new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `qr-code.js?v=${root.WORK_BOARD_RELEASE?.version || ''}`; script.onload = () => resolve(); script.onerror = () => { drawer = null; reject(new Error('qr-code-unavailable')); };
    document.head.append(script);
  });

  function create({ auth, sdk, element: el }) {
    const enrolled = () => sdk.multiFactor(auth.currentUser).enrolledFactors;
    // このログインで、コードまで確かめたか。サーバーと許可の設定も、同じ印を見る。
    const used = async (fresh = false) => Boolean((await auth.currentUser.getIdTokenResult(fresh)).claims.firebase?.sign_in_second_factor);
    const line = () => el('p', { class: 'second-factor-status', role: 'status' });
    const tell = (node, text, error = false) => { node.textContent = text; node.classList.toggle('is-error', error); };

    // 6桁のコードの欄。全角の数字や空白が入っても受け取る。
    function codeForm(label, send) {
      const input = el('input', { id: 'secondFactorCode', name: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '12', required: true, 'data-focus': true }), status = line();
      const submit = el('button', { type: 'submit', class: 'board-session-primary' }, label);
      const form = el('form', { class: 'second-factor-form', novalidate: true }, el('label', { for: 'secondFactorCode' }, '認証アプリに出ている6桁のコード'), input, status, submit);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const code = input.value.normalize('NFKC').replace(/\s/g, '');
        if (!/^\d{6}$/.test(code)) { tell(status, '6桁の数字を入力してください。', true); return input.focus(); }
        submit.disabled = true; tell(status, '確認しています…');
        try { await send(code); }
        catch (error) { console.warn('2段階認証のコードを確かめられませんでした', codeOf(error)); tell(status, messageOf(error), true); submit.disabled = false; input.select(); }
      });
      return form;
    }

    const isNeeded = error => codeOf(error) === 'auth/multi-factor-auth-required';
    // ログインの2段階目。
    function challenge(error, done) {
      const resolver = sdk.getMultiFactorResolver(auth, error), hint = resolver.hints.find(item => item.factorId === sdk.TotpMultiFactorGenerator.FACTOR_ID);
      return codeForm('ログイン', async code => { await resolver.resolveSignIn(sdk.TotpMultiFactorGenerator.assertionForSignIn(hint?.uid || '', code)); await done(); });
    }

    // はじめの設定。メールアドレスの確認、アプリへの登録、コードの確認の順に進む。
    function setup(done) {
      const box = el('div', { class: 'second-factor' });
      const press = (text, work, className = 'ghost-button') => {
        const node = el('button', { type: 'button', class: className, onclick: async () => {
          const status = box.querySelector('.second-factor-status');
          node.disabled = true; tell(status, '');
          try { await work(status); } catch (error) { console.warn('2段階認証を設定できませんでした', codeOf(error) || error); tell(status, messageOf(error), true); } finally { node.disabled = false; }
        } }, text);
        return node;
      };
      function askEmail() {
        box.replaceChildren(el('p', {}, `先に、メールアドレス（${auth.currentUser.email}）が自分のものかを確かめます。`), line(), el('div', { class: 'second-factor-actions' },
          press('確認のメールを送る', async status => { await sdk.sendEmailVerification(auth.currentUser); tell(status, 'メールを送りました。中のリンクを開いてから、「確認が済んだ」を押してください。'); }),
          press('確認が済んだ', async status => {
            await auth.currentUser.reload();
            if (!auth.currentUser.emailVerified) return tell(status, 'まだ確認できていません。メールの中のリンクを開いてください。届かないときは、迷惑メールも見てください。', true);
            await auth.currentUser.getIdToken(true); start();
          })));
      }
      function start() {
        box.replaceChildren(el('p', {}, 'スマートフォンに認証アプリを入れてください。Microsoft Authenticator や Google Authenticator が使えます。'), line(),
          el('div', { class: 'second-factor-actions' }, press('アプリを入れたので次へ', register, 'board-session-primary')));
      }
      async function register() {
        const secret = await sdk.TotpMultiFactorGenerator.generateSecret(await sdk.multiFactor(auth.currentUser).getSession());
        await loadDrawer();
        const picture = el('div', { class: 'second-factor-qr' });
        picture.innerHTML = root.WorkBoardQrCode.svg(secret.generateQrCodeUrl(auth.currentUser.email, ISSUER), '認証アプリで読み取るQRコード');
        box.replaceChildren(el('p', {}, '認証アプリで「追加」を選び、このQRコードを読み取ってください。'), picture,
          el('p', {}, '読み取れないときは、アプリで「キーを入力」を選び、次の文字を入れてください。'), el('code', { class: 'second-factor-key' }, secret.secretKey.replace(/(.{4})(?=.)/g, '$1 ')),
          el('p', { class: 'second-factor-note' }, 'この文字は、スマートフォンをなくしたときに別の端末で設定し直すためにも使えます。人に見られないところに控えておいてください。この画面を閉じると、もう見られません。'),
          codeForm('設定する', async code => { await sdk.multiFactor(auth.currentUser).enroll(sdk.TotpMultiFactorGenerator.assertionForEnrollment(secret, code), '認証アプリ'); await done(); }));
        box.querySelector('input').focus();
      }
      if (auth.currentUser.emailVerified) start(); else askEmail();
      return box;
    }
    const stop = async () => { for (const factor of enrolled()) await sdk.multiFactor(auth.currentUser).unenroll(factor); };
    return Object.freeze({ enrolled, used, isNeeded, challenge, setup, stop, messageOf });
  }
  root.WorkBoardSecondFactor = Object.freeze({ create });
})(window);
