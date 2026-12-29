import { test, expect } from '@playwright/test';
import { createAccount, deleteDb, emailOf, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 会社のMicrosoftアカウントでのログインを、本番と同じ保存規則と合成アカウントで確認する。
// Microsoft の画面だけは合成の本人確認に置き換え、その後のアカウントの作成、結び付け、権限の判定はエミュレータで行う。
const PROJECT = 'demo-task-kanri', ROOM = 'test-company-login-v816';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
const AUTH = 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js', REAL = AUTH.replace('auth.js', 'auth-real.js');
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

async function prepare(page, { enabled = true } = {}) {
  await page.addInitScript(([project, microsoft]) => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
    if (microsoft) Object.defineProperty(window, 'WORK_BOARD_SIGN_IN', { configurable: true, get: () => Object.freeze({ microsoft: true }), set() {} });
  }, [PROJECT, enabled]);
  await serveFirebaseSdk(page);
  // 本物の部品を別の名前で読み、ポップアップの2つだけを置き換える。
  await page.route(REAL, async route => {
    if (process.env.WORK_BOARD_FIREBASE_SDK_DIR) return route.fulfill({ contentType: 'text/javascript', path: `${process.env.WORK_BOARD_FIREBASE_SDK_DIR}/firebase-auth.js` });
    return route.fulfill({ response: await route.fetch({ url: AUTH }) });
  });
  await page.route(AUTH, route => route.fulfill({ contentType: 'text/javascript', body: `export * from '${REAL}';
    import { OAuthProvider, linkWithCredential, signInWithCredential } from '${REAL}';
    const credential = provider => {
      const person = window.TEST_MICROSOFT;
      if (!person) throw Object.assign(new Error('closed'), { code: 'auth/popup-closed-by-user' });
      window.TEST_MICROSOFT_ASKED = { provider: provider.providerId, ...provider.getCustomParameters() };
      return new OAuthProvider(provider.providerId).credential({ idToken: JSON.stringify(person) });
    };
    export const signInWithPopup = async (auth, provider) => signInWithCredential(auth, credential(provider));
    export const linkWithPopup = async (user, provider) => linkWithCredential(user, credential(provider));` }));
  await page.route(PRODUCTION, route => route.abort());
  page.on('dialog', dialog => void dialog.accept());
  page.on('console', message => { if (process.env.LOG && /warn|error/.test(message.type())) console.log(message.text().slice(0, 400)); });
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true', null, { timeout: 60_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const asMicrosoft = (page, person) => page.evaluate(value => { window.TEST_MICROSOFT = value; }, person);
const person = (name, email) => ({ sub: `ms-${uidOf(name)}-${Date.now()}`, email });
const microsoft = page => page.getByRole('button', { name: '会社のMicrosoftアカウントでログイン' });

test.beforeEach(async () => {
  for (const name of ['社長', '社員']) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  await resetBoard(ROOM, { 社長: 'admin', 社員: 'editor' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成株式会社', users: ['社長', '社員'], categories: ['PC'] } });
});

test('設定するまでは、ボタンも設定の欄も出ない', async ({ page }) => {
  await prepare(page, { enabled: false });
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible();
  await expect(microsoft(page)).toHaveCount(0);
  await login(page, '社員'); await ready(page);
  await page.evaluate(() => window.WorkBoardAccount.open());
  await expect(page.locator('#accountSecond')).toBeVisible();
  await expect(page.locator('#accountCompanyLogin')).toHaveCount(0);
});

test('パスワードの登録がある人は、結び付けてからMicrosoftでログインでき、やめることもできる', async ({ page }) => {
  const me = person('社員', emailOf('社員'));
  await prepare(page);
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  // 画面を閉じたときと、結び付けていないときは、進めずに理由を伝える。
  await microsoft(page).click();
  await expect(page.locator('#boardSession')).toContainText('Microsoftの画面が閉じられました');
  await asMicrosoft(page, me);
  await microsoft(page).click();
  await expect(page.locator('#boardSession')).toContainText('パスワードでの登録があります');
  await shot(page, 'v816-login');
  expect(await page.evaluate(() => window.TEST_MICROSOFT_ASKED)).toEqual({ provider: 'microsoft.com', tenant: 'organizations', prompt: 'select_account' });

  await login(page, '社員'); await ready(page);
  await page.evaluate(() => window.WorkBoardAccount.open());
  const box = page.locator('#accountCompanyLogin');
  await box.locator('summary').click();
  await expect(box.locator('summary')).toHaveText('会社のMicrosoftアカウント（未設定）');
  await asMicrosoft(page, me);
  await box.getByRole('button', { name: 'Microsoftアカウントを使う' }).click();
  await expect(box).toContainText('設定しました');
  await shot(page, 'v816-linked');

  await page.getByRole('button', { name: 'ログアウト', exact: true }).click();
  await expect(microsoft(page)).toBeVisible({ timeout: 20_000 });
  await asMicrosoft(page, me);
  await microsoft(page).click(); await ready(page);
  expect(await page.evaluate(async () => (await window.WorkBoardSession.current().auth.currentUser.getIdTokenResult()).signInProvider)).toBe('microsoft.com');
  expect(await page.evaluate(() => window.WorkBoardSession.current().uid)).toBe(uidOf('社員'));
  // 書き込みも、許可の設定が同じ人として受け付ける。
  await expect.poll(async () => Object.keys(await readDb(`roomsV2/${ROOM}/access/logins/${uidOf('社員')}`) || {}).length).toBeGreaterThan(0);

  await page.evaluate(() => window.WorkBoardAccount.open());
  await box.locator('summary').click();
  await box.getByRole('button', { name: 'Microsoftアカウントでのログインをやめる' }).click();
  await expect(box.locator('summary')).toHaveText('会社のMicrosoftアカウント（未設定）');
});

test('招待された人は、パスワードを作らずに参加できる', async ({ page }) => {
  const token = 'M'.repeat(32), email = `ms${Date.now()}@example.com`;
  await putDb(`roomsV2/${ROOM}/access/invites/${token}`, { role: 'editor', name: '新人', board: '合成株式会社', by: '社長', createdAt: Date.now(), expiresAt: Date.now() + 86400000 });
  await prepare(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?room=${ROOM}#invite=${token}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'ボードに招待されています' })).toBeVisible();
  await shot(page, 'v816-invite-390');
  await asMicrosoft(page, person('新人', email));
  await page.getByRole('button', { name: '会社のMicrosoftアカウントで参加する' }).click(); await ready(page);
  const uid = await page.evaluate(() => window.WorkBoardSession.current().uid);
  expect((await readDb(`roomsV2/${ROOM}/access/members/${uid}`)).name).toBe('新人');
  // この方法だけで登録した人は、パスワードを決めるまでやめられない。
  await page.evaluate(() => window.WorkBoardAccount.open());
  await page.locator('#accountCompanyLogin summary').click();
  await expect(page.getByRole('button', { name: 'Microsoftアカウントでのログインをやめる' })).toBeDisabled();
});

test('企業に入っていないMicrosoftアカウントでは、中身を開けない', async ({ page }) => {
  await prepare(page);
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await asMicrosoft(page, person('他社', `other${Date.now()}@example.com`));
  await microsoft(page).click();
  await expect(page.getByRole('heading', { name: 'このボードの利用を申請する' })).toBeVisible();
  const token = await page.evaluate(() => JSON.parse(Object.values({ ...sessionStorage }).find(value => value.includes('stsTokenManager')) || '{}').stsTokenManager?.accessToken);
  expect(token).toBeTruthy();
  expect((await fetch(`http://127.0.0.1:9000/roomsV2/${ROOM}/shared.json?ns=${PROJECT}&auth=${token}`)).status).toBe(401);
});
