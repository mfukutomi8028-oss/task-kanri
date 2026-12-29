import { test, expect } from '@playwright/test';
import { createAccount, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 受付フォーム、新しいボードの作成、タスク番号の採番を、本番と同じ保存規則で確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-intake-main';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
// 通常の利用と同じ画面（Origin）で確認する。
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  for (const name of ['管理', '編集', '閲覧', '別人']) await deleteDb(`userBoards/${uidOf(name)}`);
  for (const path of ['intakeForms', 'intakeStatus', `roomsV2/${ROOM}/intake`]) await deleteDb(path);
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  await createAccount(PROJECT, '別人');
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集', '閲覧'] },
    tasks: { t1: { id: 't1', title: '以前からの合成タスク', status: '未着手', assignee: '管理', priority: '中', category: 'PC', revision: 1, createdAt: 1, updatedAt: 1 } } });
});

async function prepare(page) {
  const production = [];
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => { production.push(route.request().url()); return route.abort(); });
  return production;
}
async function openBoard(page, name, room = ROOM) {
  const production = await prepare(page);
  await page.goto(`/?room=${room}`, { waitUntil: 'domcontentloaded' });
  await login(page, name);
  await ready(page);
  return production;
}
async function ready(page) {
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online'
    && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
}
const origin = page => page.locator('#modernOriginRoot');

test('外から届いた依頼をタスクにし、完了すると送った人の画面にも出る', async ({ page, browser }) => {
  page.on('dialog', dialog => dialog.accept());
  const production = await openBoard(page, '管理');
  const host = origin(page);
  await host.locator('#sideProjects [data-action="intake-open"]').click();
  await host.locator('#intakeTitle').fill('合成の受付窓口');
  await host.locator('#intakeDescription').fill('端末の困りごとを受け付けます。');
  await host.locator('#intakeKinds').fill('PC\nその他の相談');
  await expect(host.getByLabel('所属・部署を尋ねる')).toBeChecked();
  await host.getByRole('button', { name: '受付フォームを作る' }).click();
  const link = await host.locator('#intakeLink').inputValue();
  expect(link).toMatch(/\/request\.html\?f=[A-Za-z0-9]{32}$/);

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } }), sender = await context.newPage();
  const errors = [];
  sender.on('pageerror', error => errors.push(error.message));
  production.push(...await prepare(sender));
  await sender.goto(link);
  await expect(sender.getByRole('heading', { name: '合成の受付窓口' })).toBeVisible();
  await expect(sender.locator('.notice')).toContainText('患者さん');
  await sender.getByRole('button', { name: '送信する' }).click();
  await expect(sender.getByRole('alert')).toHaveText('種類を選んでください。');
  const send = async title => {
    await sender.getByLabel('種類').selectOption('PC');
    await sender.getByLabel(/件名/).fill(title);
    await sender.getByLabel('所属・部署').fill('合成の病棟');
    await sender.getByLabel(/希望日/).fill('2099-01-15');
    await sender.getByLabel(/^内容/).fill('電源が入りません。\n<b>合成の本文</b>');
    await sender.getByLabel(/お名前/).fill('合成 三階');
    await sender.getByLabel(/連絡先/).fill('内線000');
    await sender.getByRole('button', { name: '送信する' }).click();
  };
  await send('端末が起動しない');
  await expect(sender.locator('.status strong')).toHaveText('受け付けました');
  const receipt = sender.url();
  expect(receipt).toContain('#r=');
  expect(await sender.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // 続けて送っても、間隔をあけて届く。
  await sender.getByRole('button', { name: '別の内容を送る' }).click();
  await send('二件目の依頼');
  await expect(sender.locator('.status strong')).toHaveText('受け付けました', { timeout: 20_000 });

  await expect(host.locator('.intake-item')).toHaveCount(2);
  await expect(host.locator('#sideProjects .is-new')).toHaveText('2');
  const item = host.locator('.intake-item').filter({ hasText: '端末が起動しない' });
  await expect(item).toContainText('<b>合成の本文</b>');
  await expect(item.locator('.intake-meta')).toContainText('種類：PC');
  // 知らせは確認するまで残る。「確認した」を押した分だけ消える。
  const notices = page.locator('#workBoardReminderCenter article');
  await expect(notices).toHaveCount(0); // 一覧を見ている間は重ねない。
  await host.locator('#desktopNav').getByRole('button', { name: '今日' }).click();
  await expect(notices).toHaveCount(2);
  await notices.filter({ hasText: '二件目の依頼' }).getByRole('button', { name: /確認した/ }).click();
  await expect(notices).toHaveCount(1);
  await notices.filter({ hasText: '端末が起動しない' }).getByRole('button', { name: /開く/ }).click();
  await item.getByRole('button', { name: '返信を書く' }).click();
  await host.locator('#intakeReply').fill('午後にうかがいます。\n<i>合成</i>');
  await item.getByRole('button', { name: '返信を保存' }).click();
  await expect(item.locator('.intake-reply')).toContainText('午後にうかがいます。');
  await item.getByRole('button', { name: 'タスクにする' }).click();
  await expect(host.locator('#editForm [name=title]')).toHaveValue('端末が起動しない');
  await expect(host.locator('#originTaskDescription')).toHaveText(/電源が入りません[\s\S]*内線000/);
  await expect(host.locator('#editForm [name=category]')).toHaveValue('PC');
  await expect(host.locator('#editForm [name=requester]')).toHaveValue('合成の病棟');
  await expect(host.locator('#editForm [name=due]')).toHaveValue('2099-01-15');
  await host.locator('#editForm').evaluate(form => form.requestSubmit());
  await expect(host.locator('.intake-item')).toHaveCount(1);
  await host.locator('[data-action="intake-tab"][data-value="task"]').click();
  await expect(host.locator('.intake-item')).toContainText('端末が起動しない');
  await sender.goto('about:blank'); await sender.goto(receipt);
  await expect(sender.locator('.status strong')).toHaveText('対応中です');
  await expect(sender.locator('.reply')).toContainText('<i>合成</i>');
  await expect(notices).toHaveCount(0);

  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, task = bridge.readSnapshot().tasks.find(item => item.title === '端末が起動しない');
    await bridge.dispatch({ type: 'task.complete', id: task.id });
  });
  await host.locator('[data-action="intake-tab"][data-value="closed"]').click();
  await expect(host.locator('.intake-item')).toContainText('完了', { timeout: 15_000 });
  await sender.reload();
  await expect(sender.locator('.status strong')).toHaveText('対応が終わりました');
  await expect(sender.locator('.reply')).toContainText('午後にうかがいます。');
  const poster = await page.evaluate(() => {
    let sheet; const print = HTMLIFrameElement.prototype;
    const original = Object.getOwnPropertyDescriptor(print, 'contentWindow');
    Object.defineProperty(print, 'contentWindow', { configurable: true, get() { const target = original.get.call(this); target.print = () => { sheet = target.document.body.innerHTML; }; return target; } });
    document.querySelector('#modernOriginRoot').shadowRoot.querySelector('[data-action="intake-poster"]').click();
    Object.defineProperty(print, 'contentWindow', original);
    return sheet;
  });
  expect(poster).toContain('合成の受付窓口'); expect(poster).toContain('<svg'); expect(poster).toContain(link);

  await host.getByRole('button', { name: '受付を止める' }).click();
  await expect(host.getByRole('button', { name: '受付を再開する' })).toBeVisible();
  await sender.goto('about:blank'); await sender.goto(link);
  await expect(sender.getByRole('heading', { name: '現在は受け付けていません' })).toBeVisible();
  await host.getByRole('button', { name: 'リンクを作り直す' }).click();
  await expect(host.locator('#intakeLink')).not.toHaveValue(link);
  await sender.reload();
  await expect(sender.getByRole('heading', { name: 'このリンクは使えません' })).toBeVisible();
  expect(errors).toEqual([]);
  expect(production).toEqual([]);
  await context.close();
});

test('閲覧だけの人は受付を読めるが、操作とフォームの作成はできない', async ({ page }) => {
  await putDb(`roomsV2/${ROOM}/intake/${'a'.repeat(28)}`, { form: 'b'.repeat(32), title: '合成の依頼', body: '本文', name: '合成', status: 'new', createdAt: 1 });
  await openBoard(page, '閲覧');
  const host = origin(page);
  await host.locator('#sideProjects [data-action="intake-open"]').click();
  await expect(host.locator('.intake-item')).toContainText('合成の依頼');
  await expect(host.locator('.intake-item button')).toHaveCount(0);
  await expect(host.locator('[data-intake-form]')).toHaveCount(0);
  await expect(host.locator('#sideProjects [data-action="project-new"]')).toHaveCount(0);
});

test('管理者が別の組織のボードを作ると、元のメンバーは入れない', async ({ page, browser }) => {
  page.on('dialog', dialog => dialog.accept());
  await openBoard(page, '管理');
  await page.evaluate(() => window.WorkBoardAccount.open());
  await page.locator('#accountBoardName').fill('合成の別組織');
  await page.getByRole('button', { name: '作成して開く' }).click();
  await page.waitForURL(/room=b-/);
  await ready(page);
  const room = new URL(page.url()).searchParams.get('room');
  const created = await page.evaluate(() => { const { roomName, users, tasks, canAdmin } = window.WorkBoardPaletteBridge.readSnapshot(); return { roomName, users, tasks: tasks.length, canAdmin }; });
  expect(created).toEqual({ roomName: '合成の別組織', users: ['管理'], tasks: 0, canAdmin: true });
  expect(Object.keys(await readDb(`roomsV2/${room}/access/members`))).toEqual([uidOf('管理')]);

  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } }), other = await context.newPage();
  await prepare(other);
  await other.goto(`/?room=${room}`);
  await login(other, '編集');
  await expect(other.locator('#boardSession')).toContainText('指定されたボードを使う権限がありません', { timeout: 20_000 });
  await expect(other.locator('#boardSession')).not.toContainText('合成の別組織');
  await context.close();
});

test('番号は重ならずに付き、テンプレートとガントの変更が共同データへ保存される', async ({ page, browser }) => {
  await openBoard(page, '管理');
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } }), second = await context.newPage();
  await openBoard(second, '編集');
  const start = (target, name) => target.evaluate(async projectName => {
    const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser } = bridge.readSnapshot(), guide = window.WorkBoardOriginStartGuide;
    const next = guide.build(guide.TEMPLATES[0], projectName, '2026-12-28');
    return bridge.dispatch({ type: 'project.start', ownerRoom: roomId, ownerUser: currentUser, ...next });
  }, name);
  expect((await start(page, '合成の導入A')).ok).toBe(true);
  expect((await start(second, '合成の導入B')).ok).toBe(true);
  await expect.poll(async () => Object.keys((await readDb(`${sharedPath(ROOM)}/numbering`))?.ids || {}).length, { timeout: 15_000 }).toBe(19);
  const { ids, next } = await readDb(`${sharedPath(ROOM)}/numbering`);
  expect(ids.t1).toBe(1);
  expect(new Set(Object.values(ids)).size).toBe(19);
  expect(next).toBe(20);
  const moved = await second.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser, tasks } = bridge.readSnapshot(), task = tasks.find(item => item.title === '候補の比較と見積もり');
    return { id: task.id, result: await bridge.dispatch({ type: 'task.plan', ownerRoom: roomId, ownerUser: currentUser, items: [{ id: task.id, revision: task.revision, patch: { startDate: '2027-02-01', dueDate: '2027-02-05' } }] }) };
  });
  expect(moved.result.ok).toBe(true);
  expect((await readDb(`${sharedPath(ROOM)}/tasks/${moved.id}`)).dueDate).toBe('2027-02-05');
  expect((await readDb(`${sharedPath(ROOM)}/taskStarts/${moved.id}`)).date).toBe('2027-02-01');
  await context.close();
});
