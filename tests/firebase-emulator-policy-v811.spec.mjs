import { openRoute } from './helpers/origin-nav.mjs';
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { createAccount, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';
import { createSiteServer } from './helpers/board-site-server.mjs';

// ログインの日数、書き出せる人、番号の確認、本人のデータ、完了したタスクの保存期間を、本番と同じ保存規則・サーバーの処理と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-policy-v811', NOW = Date.now(), DAY = 86400000, NAMES = ['社長', '社員', '退職者'];
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

const task = (title, change = {}) => ({ title, status: '未着手', assignee: '社員', category: 'PC', priority: '中', description: '', createdBy: '社員', createdAt: NOW - 9 * DAY, updatedAt: NOW - 9 * DAY, revision: 1, ...change });
const done = (title, years) => task(title, { status: '完了', completed: true, completedAt: NOW - years * 366 * DAY });
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true' && window.WorkBoardCompany?.state() === 'ready', null, { timeout: 60_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
/** 確認の文を順に控え、answer が false の間はやめる。 */
async function open(browser, name, { width = 1366, server } = {}) {
  const page = await (await browser.newContext({ viewport: { width, height: 860 } })).newPage(), asked = [], control = { answer: true };
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  if (server) await server.connect(page);
  page.on('dialog', dialog => { asked.push(dialog.message()); void (control.answer ? dialog.accept() : dialog.dismiss()); });
  page.on('console', message => { if (process.env.LOG && /warn|error/.test(message.type())) console.log(message.text().slice(0, 400)); });
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await login(page, name); await ready(page);
  return { page, asked, control };
}
const account = async (page, title) => { await page.evaluate(() => window.WorkBoardAccount.openPeople('rules')); await page.getByText(title, { exact: true }).click(); return page.locator('details').filter({ has: page.getByText(title, { exact: true }) }); };
const manage = async page => { await openRoute(page,null,'tools'); await page.locator('[data-action="tool-tab"][data-value="settings"]').click(); };
const actions = async () => Object.values(await readDb(`roomsV2/${ROOM}/audit`) || {}).map(item => item.action);

test.beforeEach(async () => {
  for (const name of NAMES) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  for (const id of Object.keys(await readDb('companies') || {})) await deleteDb(`companies/${id}`);
  await resetBoard(ROOM, { 社長: 'admin', 社員: 'editor' });
  await putDb(`companies/${ROOM}`, { createdAt: NOW, plan: { name: '合成株式会社', seats: 5, departments: 2 } });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成株式会社', users: ['社長', '社員'], categories: ['PC'] }, tasks: { old: done('4年前の仕事', 4), older: done('6年前の仕事', 6), recent: done('先月の仕事', 0), open: task('いまの仕事') } });
});

for (const width of [1366, 390]) test(`${width}px：書き出せる人と番号の確認を決めると、ほかの人の書き出しと保存に効く`, async ({ browser }) => {
  test.setTimeout(75_000);
  const { page: boss } = await open(browser, '社長', { width });
  const box = await account(boss, '書き出しと入力のきまり');
  await boss.getByLabel('CSV・印刷・控えを書き出せる人').selectOption('admin');
  await expect.poll(() => readDb(`roomsV2/${ROOM}/access/exportFrom`)).toBe('admin');
  await boss.getByLabel('保存の前に確かめる、患者番号などの桁数').selectOption('7');
  await expect.poll(() => readDb(`roomsV2/${ROOM}/access/guard`)).toEqual({ digits: 7 });
  await box.getByLabel('電話番号も確かめる').check();
  await expect.poll(() => readDb(`roomsV2/${ROOM}/access/guard`)).toEqual({ digits: 7, phone: true });
  await box.scrollIntoViewIfNeeded(); await shot(boss, `v811-policy-${width}`);
  expect(await boss.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  const { page: staff, asked, control } = await open(browser, '社員', { width });
  await expect(staff.locator('html')).toHaveAttribute('data-no-print', '');
  expect(await staff.evaluate(() => window.WorkBoardPolicy.refuseExport())).toBe(true);
  expect(asked.at(-1)).toContain('「管理者だけ」');
  // 番号らしいものがあると確かめ、やめれば保存しない。続ければ保存し、同じ番号は二度聞かない。
  control.answer = false;
  await staff.locator('[data-route="tasks"]:visible').first().click();
  await staff.locator('#workspace .item-name[data-id="open"]').first().click();
  const form = staff.locator('#originCommentForm'), field = form.locator('#originCommentText');
  await field.fill('番号1234567の件、03-1234-5678へ連絡');
  await form.getByRole('button', { name: 'コメントを送信' }).click();
  await expect.poll(() => asked.at(-1)).toContain('1234567');
  expect(asked.at(-1)).toContain('03-1234-5678');
  await staff.waitForTimeout(400);
  expect((await readDb(`${sharedPath(ROOM)}/tasks/open`)).comments).toBeUndefined();
  control.answer = true; const before = asked.length;
  await form.getByRole('button', { name: 'コメントを送信' }).click();
  await expect.poll(async () => JSON.stringify((await readDb(`${sharedPath(ROOM)}/tasks/open`)).comments || '')).toContain('1234567');
  await field.fill('もう一度1234567'); await form.getByRole('button', { name: 'コメントを送信' }).click();
  await expect.poll(async () => JSON.stringify((await readDb(`${sharedPath(ROOM)}/tasks/open`)).comments || '')).toContain('もう一度1234567');
  expect(asked.length).toBe(before + 1);
});

test('ログインの日数を決めると、過ぎた端末はログイン画面へ戻る', async ({ browser }) => {
  const { page: boss, asked } = await open(browser, '社長');
  await account(boss, 'ログインのきまり');
  await boss.getByLabel('もう一度ログインするまでの日数').selectOption('30');
  await expect.poll(() => readDb(`roomsV2/${ROOM}/access/loginDays`)).toBe(30);
  expect(asked.at(-1)).toContain('30日で、もう一度ログイン');
  await shot(boss, 'v811-login-days');
  await expect(boss.locator('#modernOriginRoot')).toBeVisible();
  // 決めた日数を過ぎたのと同じ状態を、短い日数で作る。
  await putDb(`roomsV2/${ROOM}/access/loginDays`, 0.00001);
  await expect(boss.locator('.board-session-form')).toBeVisible({ timeout: 20_000 });
  await shot(boss, 'v811-login-again');
});

test('本人のデータを集めて保存し、利用を停止した人だけの記録を消す', async ({ browser }) => {
  const gone = uidOf('退職者'), server = createSiteServer();
  await putDb(`${sharedPath(ROOM)}/tasks/left`, task('退職者の仕事', { assignee: '退職者', createdBy: '退職者' }));
  await putDb(`roomsV2/${ROOM}/personal/${gone}/todos/x`, { title: '本人だけのToDo' });
  await putDb(`roomsV2/${ROOM}/access/logins/${gone}/s1700000000`, { seen: NOW - DAY, device: 'Windows・Edge' });
  await putDb(`roomsV2/${ROOM}/audit/log-gone`, { at: NOW - DAY, uid: gone, name: '退職者', action: 'delete.comment', target: '=式に見える名前' });
  const { page: boss, asked } = await open(browser, '社長', { server });
  const box = await account(boss, '本人のデータの開示と削除'), pick = boss.getByLabel('求めた人');
  await pick.selectOption({ label: '社員' });
  await expect(box.getByRole('button', { name: 'この人だけの記録を消す' })).toBeHidden();
  await pick.selectOption({ label: '退職者' });
  const [file] = await Promise.all([boss.waitForEvent('download'), box.getByRole('button', { name: '記録を集めて保存' }).click()]);
  const csv = readFileSync(await file.path(), 'utf8');
  expect(file.suggestedFilename()).toMatch(/^Matoria_本人のデータ_退職者_/);
  expect(csv).toContain('退職者の仕事'); expect(csv).not.toContain('本人だけのToDo'); expect(csv).not.toMatch(/(^|[,"])=式/m);
  await expect(box).toContainText('件を保存しました。'); await shot(boss, 'v811-person');
  await box.getByRole('button', { name: 'この人だけの記録を消す' }).click();
  await expect(box).toContainText('退職者だけの記録を消しました。アカウントも消しました。');
  expect(asked.at(-1)).toContain('戻せません');
  expect(await readDb(`roomsV2/${ROOM}/personal/${gone}`)).toBeNull();
  expect(await readDb(`roomsV2/${ROOM}/access/logins/${gone}`)).toBeNull();
  expect((await readDb(`${sharedPath(ROOM)}/tasks/left`)).title).toBe('退職者の仕事');
  expect(server.accounts).toEqual([gone]);
  expect(await actions()).toEqual(expect.arrayContaining(['member.gather', 'member.forget']));
});

for (const width of [1366, 390]) test(`${width}px：完了したタスクの保存期間を決め、選んだものだけをごみ箱へ移す`, async ({ browser }) => {
  const { page: boss } = await open(browser, '社長', { width });
  await manage(boss);
  const section = boss.locator('.origin-management[data-group="task-keep"]');
  await section.getByLabel('完了してから残す年数（企業で1つ）').selectOption('3');
  await expect(section).toContainText('2件が、完了してから3年を過ぎています。');
  await expect(section.locator('.keep-list li')).toHaveText([/6年前の仕事/, /4年前の仕事/]);
  await section.getByLabel(/4年前の仕事/).uncheck();
  await expect(section.getByRole('button', { name: '1件をごみ箱へ移す' })).toBeVisible();
  await section.scrollIntoViewIfNeeded(); await shot(boss, `v811-keep-${width}`);
  await section.getByRole('button', { name: '1件をごみ箱へ移す' }).click();
  await expect(section).toContainText('1件が、完了してから3年を過ぎています。');
  const tasks = await readDb(`${sharedPath(ROOM)}/tasks`);
  expect(Object.keys(tasks).sort()).toEqual(['old', 'open', 'recent']);
  expect(JSON.stringify(await readDb(`roomsV2/${ROOM}/trash`))).toContain('6年前の仕事');
  expect(await boss.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
