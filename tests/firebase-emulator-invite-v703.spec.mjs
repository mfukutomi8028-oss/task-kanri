import { test, expect } from '@playwright/test';
import { createAccount, database, deleteDb, emailOf, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf, PASSWORD } from './helpers/board-login.mjs';

// 招待リンクでの利用開始を、本番と同じ保存規則と合成アカウントで、管理者と相手の両方から確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-invite-v703';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await deleteDb(`userBoards/${uidOf('既存')}`);
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor' });
  await createAccount(PROJECT, '既存');
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集', '山田'], categories: ['PC'] } });
});
async function visit(page, url = `/?room=${ROOM}`) {
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  await page.goto(url, { waitUntil: 'domcontentloaded' });
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
const heading = (page, name) => expect(page.getByRole('heading', { name, exact: true })).toBeVisible({ timeout: 20_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const invites = async () => Object.entries(await readDb(`roomsV2/${ROOM}/access/invites`) || {});
async function seed(change = {}) {
  const token = Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
  await database(PROJECT, `roomsV2/${ROOM}/access/invites/${token}`, 'PUT', { board: '合成の部署', role: 'viewer', name: '山田', by: '管理', createdAt: Date.now(), expiresAt: Date.now() + 86400000, ...change });
  return { token, link: `/?room=${ROOM}#invite=${token}` };
}

test('管理者が作ったリンクから、相手が自分で登録して使い始め、同じリンクは2回使えない', async ({ page, browser }) => {
  page.on('dialog', dialog => void dialog.accept());
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await visit(page); await login(page, '管理'); await ready(page);
  await page.evaluate(() => window.WorkBoardAccount.openPeople());
  const dialog = page.locator('#peopleDialog');
  await expect(dialog).toContainText('7日以内に1人だけが登録に使えます。登録した後は、期限なくボードを使えます。');
  await dialog.getByLabel('招待する人の名前').fill('編集');
  await dialog.getByRole('button', { name: '招待リンクを作る' }).click();
  await expect(dialog.getByRole('status')).toContainText('すでにメンバーか招待中');
  await dialog.getByLabel('招待する人の名前').fill('新しい人');
  await dialog.getByRole('button', { name: '招待リンクを作る' }).click();
  await expect(dialog.locator('.account-invites')).toContainText('新しい人');
  await expect(dialog.getByRole('status')).toHaveText('リンクをコピーしました。');
  await shot(page, 'invite-admin');
  const link = await page.evaluate(() => navigator.clipboard.readText()), [[token, saved]] = await invites();
  expect(link).toContain(`?room=${ROOM}#invite=${token}`);
  expect(saved).toMatchObject({ role: 'editor', name: '新しい人', board: '合成の部署' });
  expect(await readDb(sharedPath(ROOM) + '/meta/users')).toContain('新しい人');

  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), address = `guest-${Date.now()}@example.com`;
  await visit(guest, link);
  await heading(guest, 'ボードに招待されています');
  await expect(guest.locator('#boardSession')).toContainText('新しい人');
  await shot(guest, 'invite-guest');
  await guest.locator('#boardSessionEmail').fill(address);
  await guest.locator('#boardSessionPassword').fill('short');
  await guest.getByRole('button', { name: '登録して参加する' }).click();
  await expect(guest.getByRole('alert')).toContainText('8文字以上');
  await guest.locator('#boardSessionPassword').fill(PASSWORD);
  await guest.getByRole('button', { name: '登録して参加する' }).click();
  await ready(guest);
  expect(await guest.evaluate(() => [window.WorkBoardSession.current().user, window.WorkBoardSession.current().role, location.hash])).toEqual(['新しい人', 'editor', '']);
  await expect(dialog.locator('.account-invites')).not.toContainText('新しい人');
  await expect(dialog.locator('.account-members').filter({ hasText: '編集' })).toContainText('新しい人');

  const late = await (await browser.newContext()).newPage();
  await visit(late, link);
  await heading(late, 'ログイン');
  await expect(late.getByRole('alert')).toContainText('期限が切れたか、使用済みです');
  await guest.context().close(); await late.context().close();
});

test('登録済みの人は、ログインして確かめてから参加する。登録済みのアドレスでは作り直さない', async ({ page }) => {
  const { token, link } = await seed();
  await visit(page, link);
  await heading(page, 'ボードに招待されています');
  await page.locator('#boardSessionEmail').fill(emailOf('既存'));
  await page.locator('#boardSessionPassword').fill('another-pass-1');
  await page.getByRole('button', { name: '登録して参加する' }).click();
  await expect(page.getByRole('alert')).toContainText('登録済みです');
  await page.getByRole('button', { name: 'すでに登録がある方' }).click();
  await login(page, '既存');
  await heading(page, 'ボードに招待されています');
  await page.getByRole('button', { name: '参加する', exact: true }).click();
  await ready(page);
  expect(await readDb(`roomsV2/${ROOM}/access/members/${uidOf('既存')}`)).toEqual({ role: 'viewer', name: '山田', invite: token });
  expect((await invites())[0][1].usedBy).toBe(uidOf('既存'));
});

test('期限切れと取り消しのリンクは使えず、理由を示す。メンバーがリンクを開くとそのままボードが開く', async ({ page, browser }) => {
  const old = await seed({ expiresAt: Date.now() - 1000 });
  await visit(page, old.link);
  await expect(page.getByRole('alert')).toContainText('期限が切れたか、使用済みです');
  await login(page, '既存');
  await heading(page, 'このボードの利用を申請する');
  const now = await seed(), member = await (await browser.newContext()).newPage();
  await visit(member, now.link);
  await member.getByRole('button', { name: 'すでに登録がある方' }).click();
  await login(member, '編集');
  await ready(member);
  expect((await invites()).find(([token]) => token === now.token)[1].usedBy).toBeUndefined();
  await member.context().close();
});

test('アカウントの画面は、ボードの明るい・暗い表示にそろう', async ({ page }) => {
  await visit(page); await login(page, '管理'); await ready(page);
  const dialog = page.locator('#peopleDialog');
  for (const [theme, paper, ink] of [['dark', 'rgb(29, 34, 43)', 'rgb(235, 237, 244)'], ['light', 'rgb(255, 255, 255)', 'rgb(37, 43, 55)']]) {
    if (await page.locator('#modernOriginRoot').getAttribute('data-theme') !== theme) await page.locator('#modernOriginRoot #themeBtn').evaluate(button => button.click());
    await page.evaluate(() => window.WorkBoardAccount.openPeople());
    await expect(dialog).toHaveCSS('background-color', paper);
    await expect(dialog).toHaveCSS('background-image', 'none');
    for (const part of ['h2', '#accountInviteName', 'select', '.ghost-button']) await expect(dialog.locator(part).first()).toHaveCSS('color', ink);
    await shot(page, `account-${theme}`);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});
