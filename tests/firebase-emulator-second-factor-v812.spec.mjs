import { test, expect } from '@playwright/test';
import { createAccount, database, deleteDb, emailOf, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';
import { CODE, serveSecondFactor } from './helpers/second-factor.mjs';

// 2段階認証の設定、ログイン、全員に求めるきまり、外す操作を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-second-v812', OWNER = { Authorization: 'Bearer owner', 'content-type': 'application/json' }, AUTH = 'http://127.0.0.1:9099';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });
let enrolled, asked;

async function visit(browser, name, url = `/?room=${ROOM}`, viewport) {
  const page = await (await browser.newContext(viewport ? { viewport } : {})).newPage();
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
    Object.defineProperty(window, 'WORK_BOARD_SITE', { configurable: true, get: () => ({ enabled: true, endpoint: 'https://site.example.test/' }), set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  await page.route('https://site.example.test/**', route => {
    const { action, payload } = route.request().postDataJSON(); asked.push([action, payload]);
    if (action === 'releaseMember') enrolled.delete(payload.uid);
    return route.fulfill({ json: action === 'usage' ? { status: 'ok', days: [], months: [] } : { status: 'ok' }, headers: { 'access-control-allow-origin': '*' } });
  });
  await serveSecondFactor(page, enrolled);
  page.on('dialog', dialog => void dialog.accept());
  page.on('console', message => { if (process.env.LOG && /warn|error/.test(message.type())) console.log(message.text().slice(0, 400)); });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await login(page, name);
  return page;
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true', null, { timeout: 60_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const enter = async (page, code, label) => { await page.locator('#secondFactorCode').fill(code); await page.getByRole('button', { name: label, exact: true }).click(); };
const setVerified = (name, emailVerified) => fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:update`, { method: 'POST', headers: OWNER, body: JSON.stringify({ localId: uidOf(name), emailVerified }) });

test.beforeEach(async () => {
  enrolled = new Set(); asked = [];
  for (const name of ['社長', '社員', '運営']) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); await setVerified(name, true); }
  await database(PROJECT, 'siteAdmins', 'PUT', { [uidOf('運営')]: true });
  await resetBoard(ROOM, { 社長: 'admin', 社員: 'editor' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成株式会社', users: ['社長', '社員'], categories: ['PC'] } });
});

test('メールの確認から設定し、次のログインからコードも求められ、やめられる', async ({ browser }) => {
  await setVerified('社員', false);
  const page = await visit(browser, '社員'); await ready(page);
  await page.evaluate(() => window.WorkBoardAccount.open());
  const section = page.locator('#accountSecond');
  await section.getByText('2段階認証（未設定）').click();
  await section.getByRole('button', { name: '設定を始める' }).click();
  await section.getByRole('button', { name: '確認が済んだ' }).click();
  await expect(section).toContainText('まだ確認できていません');
  await section.getByRole('button', { name: '確認のメールを送る' }).click();
  await expect(section).toContainText('メールを送りました');
  const { oobCodes } = await (await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`, { headers: OWNER })).json();
  await fetch(oobCodes.filter(item => item.email === emailOf('社員') && item.requestType === 'VERIFY_EMAIL').at(-1).oobLink);
  await section.getByRole('button', { name: '確認が済んだ' }).click();
  await section.getByRole('button', { name: 'アプリを入れたので次へ' }).click();
  await expect(section.getByRole('img', { name: '認証アプリで読み取るQRコード' })).toBeVisible();
  await expect(section.locator('code')).toHaveText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/);
  await shot(page, 'v812-second-setup');
  await enter(page, '12', '設定する'); await expect(section).toContainText('6桁の数字を入力してください');
  await enter(page, '000000', '設定する'); await expect(section).toContainText('コードが違います');
  await enter(page, '２４６ ８１０', '設定する');
  await expect(section).toContainText('2段階認証（使用中）'); await expect(section).toContainText('設定しました');

  await page.locator('#accountDialog').getByRole('button', { name: 'ログアウト', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible({ timeout: 20_000 });
  await login(page, '社員');
  await expect(page.getByRole('heading', { name: '確認コードを入力' })).toBeVisible();
  await expect(page.locator('#secondFactorCode')).toBeFocused();
  await enter(page, '000000', 'ログイン'); await expect(page.locator('#boardSession')).toContainText('コードが違います');
  await shot(page, 'v812-second-login');
  await enter(page, CODE, 'ログイン'); await ready(page);
  await expect.poll(async () => Object.values(await readDb(`roomsV2/${ROOM}/access/logins/${uidOf('社員')}`)).some(item => item.strong)).toBe(true);
  await page.evaluate(() => window.WorkBoardAccount.open());
  await section.locator('summary').click(); await section.getByRole('button', { name: '2段階認証をやめる' }).click();
  await expect(section).toContainText('2段階認証（未設定）');
  await page.context().close();
});

test('管理者が全員に求めると、使っていない人は設定するまで使えない。なくした人の分は管理者が外せる', async ({ browser }) => {
  let boss = await visit(browser, '社長'); await ready(boss);
  const rule = page => page.locator('#peopleTabRules').getByText('ログインのきまり', { exact: true }), check = page => page.getByRole('checkbox', { name: '全員に2段階認証を求める' });
  await boss.evaluate(() => window.WorkBoardAccount.openPeople('rules')); await rule(boss).click();
  await expect(boss.locator('#peopleTabRules')).toContainText('先に、「アカウント」の「2段階認証」で自分の設定を済ませ'); await expect(check(boss)).toBeDisabled();
  await boss.context().close();

  enrolled.add(uidOf('社長'));
  const staff = await visit(browser, '社員', undefined, { width: 390, height: 844 }); await ready(staff);
  boss = await visit(browser, '社長'); await enter(boss, CODE, 'ログイン'); await ready(boss);
  await boss.evaluate(() => window.WorkBoardAccount.openPeople('rules')); await rule(boss).click();
  await check(boss).check();
  await expect(boss.locator('#peopleDialog')).toContainText('全員に2段階認証を求めるようにしました');
  expect(await readDb(`roomsV2/${ROOM}/access/secondFactor`)).toBe(true);
  await shot(boss, 'v812-second-rule');

  // 開いていた人の画面も、設定の案内へ変わる。
  await expect(staff.getByRole('heading', { name: '2段階認証を設定してください' })).toBeVisible({ timeout: 20_000 });
  await shot(staff, 'v812-second-needed-390');
  await staff.getByRole('button', { name: 'アプリを入れたので次へ' }).click();
  await enter(staff, CODE, '設定する'); await ready(staff);
  await staff.evaluate(() => window.WorkBoardAccount.open());
  await staff.locator('#accountSecond summary').click();
  await expect(staff.getByRole('button', { name: '2段階認証をやめる' })).toBeDisabled();

  await boss.evaluate(() => window.WorkBoardAccount.openPeople());
  await boss.getByRole('button', { name: '社員の端末を見る' }).click();
  const dialog = boss.locator('#loginsDialog');
  await expect(dialog).toContainText('（2段階認証）');
  await dialog.getByText('スマートフォンをなくしたとき').click();
  await dialog.getByRole('button', { name: '2段階認証を外す' }).click();
  await expect(dialog).toContainText('外しました。本人に');
  expect(asked).toEqual([['releaseMember', { company: ROOM, uid: uidOf('社員') }]]);
  expect(Object.values(await readDb(`roomsV2/${ROOM}/audit`)).map(item => item.action).sort()).toEqual(['member.release', 'member.second']);
  for (const page of [boss, staff]) await page.context().close();
});

test('全体の管理者は、管理者ボードからメールアドレスを指定して外せる', async ({ browser }) => {
  enrolled.add(uidOf('運営'));
  const page = await visit(browser, '運営', '/admin.html'); await enter(page, CODE, 'ログイン');
  await page.getByRole('button', { name: /^問い合わせ/ }).click();
  const form = page.locator('form[data-form="release"]');
  await form.getByRole('button').click(); await expect(form.locator('.error')).toHaveText('メールアドレスを入力してください。');
  await form.getByLabel('その人のメールアドレス').fill('boss@example.com'); await form.getByRole('button').click();
  await expect(page.locator('#siteStatus')).toContainText('2段階認証を外しました');
  expect(asked.filter(([action]) => action !== 'usage')).toEqual([['release', { email: 'boss@example.com' }]]);
  await page.context().close();
});
