import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { createAccount, database, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf, PASSWORD } from './helpers/board-login.mjs';
import { openRoute } from './helpers/origin-nav.mjs';

// お試し期間、上限を増やす申し込み、問い合わせ、共用パソコンの自動ログアウトを、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-company-v802', NOW = Date.UTC(2027, 0, 5), DAY = 86400000;
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

async function visit(page, url = `/?room=${ROOM}`) {
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  page.on('dialog', dialog => void dialog.accept());
  page.on('console', message => { if (process.env.LOG && /warn|error/.test(message.type())) console.log(message.text().slice(0, 400)); });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true' && ['ready', 'error'].includes(window.WorkBoardCompany?.state()), null, { timeout: 30_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const open = async (browser, name, url, size) => { const page = await (await browser.newContext(size ? { viewport: size } : {})).newPage(); await visit(page, url); if (name) await login(page, name); return page; };
const task = (title, extra = {}) => ({ title, status: '未着手', assignee: '社員', category: 'PC', priority: '中', description: '', createdBy: '社長', createdAt: NOW, updatedAt: NOW, updatedBy: '社長', revision: 1, ...extra });

test.beforeEach(async () => {
  for (const name of ['運営', '社長', '社員', '課員']) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  for (const id of Object.keys(await readDb('companies') || {})) await deleteDb(`companies/${id}`);
  await deleteDb('siteNotice'); await deleteDb('siteInquiries');
  await resetBoard(ROOM, { 社長: 'admin', 社員: 'editor', 課員: 'viewer' });
  await database(PROJECT, 'siteAdmins', 'PUT', { [uidOf('運営')]: true });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成株式会社', users: ['社長', '社員', '課員'], categories: ['PC', '人事'] },
    projects: { 'project-move': { name: '総務の計画', color: 'teal', createdAt: NOW, revision: 1 } }, tasks: { t1: task('移す作業', { projectId: 'project-move', category: '人事' }), t2: task('全社の作業', { dueDate: '2026-12-01' }) }, numbering: { next: 3, ids: { t1: 1, t2: 2 } } });
});
// すでに登録済みの企業として用意する。
async function company(change = {}) {
  const names = ['社長', '社員', '課員'];
  await putDb(`companies/${ROOM}`, { createdAt: NOW, plan: { name: '合成株式会社', seats: 4, departments: 2, ...change } });
  await putDb(`roomsV2/${ROOM}/access/seats`, Object.fromEntries(names.map((name, at) => [`s${at + 1}`, uidOf(name)])));
  for (const [at, name] of names.entries()) await putDb(`roomsV2/${ROOM}/access/members/${uidOf(name)}/seat`, at + 1);
}


test('お試し期間が終わると読むことだけでき、正式な契約に変えると続きから使える', async ({ page, browser }) => {
  await company();
  await visit(page, '/admin.html'); await login(page, '運営');
  await page.getByRole('button', { name: '合成株式会社' }).click();
  const form = page.locator('[data-form="plan"]');
  await form.getByRole('checkbox', { name: /お試しとして/ }).check();
  await form.getByRole('button', { name: '保存' }).click();
  await expect(form.locator('.error')).toContainText('終了日を入力');
  await form.getByLabel('契約の終了日').fill(new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10));
  await form.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.tag').first()).toContainText('お試し中');
  await shot(page, 'v802-admin-trial');

  const boss = await open(browser, '社長'); await ready(boss);
  await expect(boss.locator('.company-notice')).toContainText('お試し期間は、あと');
  const staff = await open(browser, '社員', undefined, { width: 390, height: 844 }); await ready(staff);
  await expect(staff.locator('.company-notice')).toHaveCount(0);
  // 終わりの時刻を過ぎると、開いている画面も読むだけに変わる。
  await putDb(`companies/${ROOM}/trialEnd`, Date.now() - 1000);
  await expect(staff.locator('.company-notice.is-closed')).toContainText('読むことだけできます', { timeout: 20_000 });
  await ready(staff);
  expect(await staff.evaluate(() => { const { canEdit, canAdd, readOnly } = window.WorkBoardSession.current(); return { canEdit, canAdd, readOnly }; })).toEqual({ canEdit: false, canAdd: false, readOnly: true });
  await expect(staff.locator('#workspace')).toContainText('全社の作業');
  await expect(staff.locator('#modernOriginRoot')).toHaveAttribute('data-rights', 'view');
  await shot(staff, 'v802-readonly-390');
  await page.reload();
  await expect(page.locator('table.list')).toContainText('お試し終了（読むだけ）', { timeout: 20_000 });
  await page.getByRole('button', { name: '合成株式会社' }).click();
  await form.getByRole('checkbox', { name: /お試しとして/ }).uncheck();
  await form.getByRole('button', { name: '保存' }).click();
  await expect(staff.locator('.company-notice.is-closed')).toHaveCount(0, { timeout: 20_000 });
  await ready(staff);
  expect(await staff.evaluate(() => window.WorkBoardSession.current().canEdit)).toBe(true);
  for (const other of [boss, staff]) await other.context().close();
});

test('企業の管理者が上限を増やす申し込みを送り、運営が承認すると上限が変わる', async ({ page, browser }) => {
  await company({ seats: 3 });
  const boss = await open(browser, '社長'); await ready(boss);
  await boss.evaluate(() => window.WorkBoardAccount.openPeople());
  const dialog = boss.locator('#peopleDialog');
  await dialog.getByText('上限を増やす申し込み', { exact: true }).click();
  await dialog.getByRole('button', { name: '申し込む' }).click();
  await expect(dialog.locator('.account-status')).toContainText('いまの上限と同じです');
  await dialog.getByLabel('人数の上限（いま3人）').fill('8');
  await dialog.getByLabel('理由（任意）').fill('4月に5人入るため');
  await shot(boss, 'v802-request');
  await dialog.getByRole('button', { name: '申し込む' }).click();
  await expect(dialog).toContainText('返事を待っています（8人・2部署）');

  await visit(page, '/admin.html'); await login(page, '運営');
  await expect(page.locator('table.list')).toContainText('増枠の申し込み');
  await page.getByRole('button', { name: '合成株式会社' }).click();
  await expect(page.locator('.page')).toContainText('4月に5人入るため');
  await shot(page, 'v802-admin-request');
  await page.getByRole('button', { name: '承認して上限を変える' }).click();
  await expect(page.locator('.facts').last()).toContainText('上限8人');
  expect((await readDb(`companies/${ROOM}`)).request).toBeUndefined();
  await boss.reload(); await ready(boss);
  await boss.evaluate(() => window.WorkBoardAccount.openPeople());
  await expect(dialog).toContainText('8人のうち3人');
  await expect(dialog).toContainText('前回の申し込み：承認されました');
  await boss.context().close();
});

test('使う人が問い合わせを送り、運営の返信を本人だけが読める', async ({ page, browser }) => {
  await company();
  const clerk = await open(browser, '課員', undefined, { width: 390, height: 844 }); await ready(clerk);
  await clerk.evaluate(() => window.WorkBoardAccount.open());
  await clerk.locator('#accountDialog').getByRole('button', { name: '問い合わせ' }).click();
  const dialog = clerk.locator('#inquiryDialog');
  await expect(dialog).toContainText('画面の名前「今日」');
  await dialog.getByRole('button', { name: '送る' }).click();
  await expect(dialog.getByRole('status')).toHaveText('内容を入力してください。');
  await dialog.getByLabel('内容').fill('印刷すると右端が切れます。');
  await shot(clerk, 'v802-inquiry-390');
  await dialog.getByRole('button', { name: '送る' }).click();
  await expect(dialog).toContainText('（確認中）');

  await visit(page, '/admin.html'); await login(page, '運営');
  await page.getByRole('button', { name: '問い合わせ 1' }).click();
  await expect(page.locator('.page')).toContainText('困っている：合成株式会社 課員さん');
  await page.getByLabel('返信').fill('用紙の向きを横にしてお試しください。');
  await shot(page, 'v802-admin-inquiry');
  await page.getByRole('button', { name: '返信して対応済みにする' }).click();
  await expect(page.locator('.page')).toContainText('未対応の問い合わせはありません');
  await page.getByRole('button', { name: '対応済み 1' }).click();
  await expect(page.locator('.page')).toContainText('印刷すると右端が切れます。');

  await clerk.reload(); await ready(clerk);
  await expect(clerk.locator('.company-notice')).toContainText('返信が届いています');
  await clerk.evaluate(() => window.WorkBoardInquiry.open());
  await expect(dialog).toContainText('用紙の向きを横にしてお試しください。');
  await shot(clerk, 'v802-inquiry-reply-390');
  const staff = await open(browser, '社員'); await ready(staff);
  await staff.evaluate(() => window.WorkBoardInquiry.open());
  await expect(staff.locator('#inquiryDialog')).toBeVisible();
  await expect(staff.getByRole('heading', { name: 'これまでの問い合わせ' })).toBeHidden();
  for (const other of [clerk, staff]) await other.context().close();
});

test('共用のパソコンでは、操作がないと知らせてからログアウトし、書きかけは本人にだけ戻る', async ({ page }) => {
  await visit(page, `/?room=${ROOM}`); await login(page, '社員'); await ready(page);
  await page.evaluate(() => window.WorkBoardAccount.open());
  await page.getByText('共用のパソコンの設定').click();
  await page.getByLabel('自動ログアウトまでの時間').selectOption('5');
  await expect(page.locator('#accountDialog')).toContainText('5分操作がないと');
  await shot(page, 'v802-idle-setting');
  await page.getByLabel('アカウントを閉じる').click();
  await page.evaluate(() => {
    const now = window.WorkBoardPaletteBridge.readSnapshot();
    localStorage.setItem(`work-board-draft:${encodeURIComponent(now.roomId)}:${encodeURIComponent(now.currentUser)}:tasks:new`, JSON.stringify({ at: Date.now(), title: '書きかけ' }));
  });
  const idle = ms => page.evaluate(value => localStorage.setItem('work-board-last-active', String(Date.now() - value)), ms);
  await idle(4.5 * 60000);
  await expect(page.locator('#idleDialog')).toContainText('まもなくログアウトします');
  await shot(page, 'v802-idle-warning');
  await page.getByRole('button', { name: '続けて使う' }).click();
  await expect(page.locator('#idleDialog')).toHaveCount(0);
  await idle(6 * 60000);
  await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible({ timeout: 20_000 });
  const drafts = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('work-board-draft:')).length);
  expect(await drafts()).toBe(1);
  // 別の人が使っても、前の人の書きかけは出ないが、消えもしない。
  await login(page, '課員'); await ready(page);
  expect(await drafts()).toBe(1);
  // 画面を閉じている間に時間が過ぎていれば、開いたときにログアウトする。
  await page.goto('about:blank'); await page.goto('/request.html'); await idle(6 * 60000);
  await page.goto(`/?room=${ROOM}`);
  await expect(page.locator('#boardSession')).toContainText('しばらく操作がなかったため', { timeout: 20_000 });
});

// 部署を2つ持つ企業。社長はすべての部署、社員は両方、課員は経理だけに入っている。
const SALES = `d-${'a'.repeat(24)}`, BOOKS = `d-${'b'.repeat(24)}`;
async function departments() {
  await company({ seats: 6, departments: 3 });
  await putDb(`roomsV2/${ROOM}/access/departments`, { [SALES]: { name: '営業', slot: 1, createdAt: NOW }, [BOOKS]: { name: '経理', slot: 2, createdAt: NOW } });
  await putDb(`roomsV2/${ROOM}/access/departmentSlots`, { s1: SALES, s2: BOOKS });
  for (const [id, name, people] of [[SALES, '営業', { 社長: 'admin', 社員: 'editor' }], [BOOKS, '経理', { 社長: 'admin', 社員: 'editor', 課員: 'editor' }]]) {
    await putDb(`roomsV2/${id}`, { access: { origin: { from: ROOM, by: uidOf('社長'), company: ROOM }, members: Object.fromEntries(Object.entries(people).map(([person, role]) => [uidOf(person), { role, name: person }])) },
      shared: { meta: { roomName: name, users: Object.keys(people), categories: ['PC'] },
        tasks: id === SALES ? { s1: task('見積もりを送る', { dueDate: '2026-12-01' }), s2: task('終わった訪問', { status: '完了', completedAt: Date.now() - DAY }), s3: task('社長の作業', { assignee: '社長' }) } : { b1: task('請求書の確認', { dueDate: '2099-01-10' }), b2: task('課員の作業', { assignee: '課員' }) },
        schedules: id === BOOKS ? { m1: { title: '月次の締め', startAt: '2099-01-20T10:00', endAt: '2099-01-20T11:00', assignee: '社員', revision: 1 } } : null } });
    for (const person of Object.keys(people)) await putDb(`userBoards/${uidOf(person)}/${id}`, true);
  }
}

test('ほかの部署の自分の担当を、今日の画面でまとめて見て開ける', async ({ page }) => {
  await departments(); await visit(page); await login(page, '社員'); await ready(page);
  const mine = page.locator('.dept-mine');
  await expect(mine.locator('.count')).toHaveText('2');
  await expect(mine.locator('.dept-task').first()).toContainText('見積もりを送る');
  await expect(mine.locator('.dept-task').first()).toContainText('期限超過');
  await expect(mine).not.toContainText('社長の作業'); await expect(mine).not.toContainText('終わった訪問');
  await shot(page, 'v802-mine');
  await mine.getByText('請求書の確認').click();
  await ready(page);
  await expect(page.locator('#detailSheet, .detail-sheet, #panel, [role="dialog"]').filter({ hasText: '請求書の確認' }).first()).toBeVisible();
  expect(new URL(page.url()).searchParams.get('room')).toBe(BOOKS);
});

test('担当中の仕事を、入っている部署を確かめながら後任へまとめて渡す', async ({ page }) => {
  await departments(); await visit(page); await login(page, '社長'); await ready(page);
  await page.evaluate(() => window.WorkBoardAccount.openPeople());
  await page.getByRole('button', { name: '社員の担当を引き継ぐ' }).click();
  const dialog = page.locator('#handoverDialog');
  await expect(dialog.locator('fieldset')).toHaveCount(3);
  await expect(dialog.locator('fieldset', { hasText: '営業' })).toContainText('1件');
  await expect(dialog).not.toContainText('終わった訪問');
  // 課員は全社では閲覧者なので、選べない。
  await expect(dialog.getByLabel('後任').locator('option')).toHaveText(['選んでください', '社長']);
  await dialog.getByLabel('後任').selectOption({ label: '社長' });
  await dialog.getByLabel(/全社の作業/).uncheck();
  await shot(page, 'v802-handover');
  await dialog.getByRole('button', { name: /件を引き継ぐ/ }).click();
  await expect(dialog.locator('.account-status')).toContainText('社長に引き継ぎました');
  const moved = await readDb(`roomsV2/${SALES}/shared/tasks/s1`);
  expect([moved.assignee, moved.revision, moved.updatedBy]).toEqual(['社長', 2, '社長']);
  expect((await readDb(`roomsV2/${SALES}/shared/tasks/s2`)).assignee).toBe('社員');
  expect((await readDb(`roomsV2/${BOOKS}/shared/schedules/m1`)).assignee).toBe('社長');
  expect((await readDb(`${sharedPath(ROOM)}/tasks/t2`)).assignee).toBe('社員');
  expect(Object.values(await readDb(`roomsV2/${ROOM}/audit`)).map(item => item.action)).toContain('member.handover');
});

test('名簿のCSVから、招待できない行を除いてまとめて招待する', async ({ page, browser }) => {
  await departments(); await visit(page); await login(page, '社長'); await ready(page);
  await page.evaluate(() => window.WorkBoardAccount.openPeople());
  await page.getByRole('button', { name: '名簿からまとめて招待' }).click();
  const dialog = page.locator('#rosterDialog');
  await expect(dialog).toContainText('あと3人');
  const csv = ['氏名,権限,部署', '新田,編集者,営業、経理', '社員,編集者,', '小川,,', '森,社長,', '林,閲覧者,倉庫', '原,閲覧者,経理', '谷,編集者,'].join('\r\n');
  await dialog.getByLabel('名簿のCSV').setInputFiles({ name: 'roster.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(dialog.locator('.is-problem')).toHaveCount(4);
  await expect(dialog.locator('tr', { hasText: '谷' })).toContainText('人数の上限を超えます');
  await expect(dialog.locator('tr', { hasText: '林' })).toContainText('部署「倉庫」がありません');
  await shot(page, 'v802-roster');
  await dialog.getByRole('button', { name: '3人の招待リンクを作る' }).click();
  await expect(dialog.locator('.account-status')).toContainText('3人の招待リンクを作りました', { timeout: 20_000 });
  await shot(page, 'v802-roster-done');
  const invites = await readDb(`roomsV2/${ROOM}/access/invites`), made = Object.entries(invites).find(([, item]) => item.name === '新田');
  expect(Object.values(invites).map(item => item.seat).sort()).toEqual([4, 5, 6]);
  expect(Object.keys(made[1].departments).sort()).toEqual([SALES, BOOKS]);
  expect((await readDb(`roomsV2/${SALES}/access/invites/${made[0]}`)).name).toBe('新田');
  expect((await readDb(`${sharedPath(ROOM)}/meta/users`))).toEqual(expect.arrayContaining(['新田', '小川', '原']));
});

test('部署ごとの状況を件数で見て、権限の見直しを記録する', async ({ page }) => {
  await departments(); await putDb(`roomsV2/${ROOM}/access/departments/${SALES}/createdAt`, Date.now() - 100 * DAY);
  await visit(page); await login(page, '社長'); await ready(page);
  await expect(page.locator('.company-notice')).toContainText('人と権限を見直す時期です');
  await page.getByRole('button', { name: '部署と権限' }).first().click();
  await expect(page.locator('.dept-stack')).toContainText('見直しの時期です');
  await page.getByRole('button', { name: '確かめたことを記録する' }).click();
  await expect(page.locator('.dept-stack')).toContainText('次の目安は');
  await shot(page, 'v802-review');
  expect((await readDb(`companies/${ROOM}/review`)).by).toBe('社長');
  await page.evaluate(() => { document.querySelector('#modernOriginRoot').shadowRoot.querySelector('[data-route="tools"]').click(); });
  await page.getByRole('button', { name: /^レポート/ }).first().click();
  await page.getByRole('button', { name: '部署ごとの状況' }).click();
  const table = page.locator('.overview-table');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect(table.locator('tr', { hasText: '営業' })).toContainText('2件');
  await expect(table.locator('tfoot')).toContainText('6件');
  await expect(table).not.toContainText('見積もり');
  await shot(page, 'v802-overview');
});

test('利用を停止した人が一覧に出て、残った仕事が分かり、押すだけで再開できる', async ({ page, browser }) => {
  await departments();
  // 本人が一度ログインし、停止された後に、もう一度使えるようになるまで。
  const staff = await open(browser, '社員'); await ready(staff);
  await visit(page); await login(page, '社長'); await ready(page);
  await page.evaluate(() => window.WorkBoardAccount.openPeople());
  const dialog = page.locator('#peopleDialog'), stopped = dialog.locator('.account-stopped li');
  await expect(stopped).toHaveCount(0);
  await dialog.locator('.account-members li').filter({ has: page.locator('strong', { hasText: '社員' }) }).getByRole('button', { name: '利用を停止' }).click();
  await expect(stopped).toContainText('社員');
  await expect(stopped).toContainText('担当のまま残っている仕事 5件');
  await expect(staff.getByRole('heading', { name: /申請/ })).toBeVisible({ timeout: 20_000 });
  expect((await readDb(`roomsV2/${SALES}/access/members`))[uidOf('社員')]).toBeUndefined();
  await shot(page, 'v824-stopped');
  await stopped.getByRole('button', { name: '社員の利用を再開' }).click();
  await expect(dialog.locator('.account-status')).toHaveText('社員が使えるようになりました。');
  await expect(stopped).toHaveCount(0);
  const member = await readDb(`roomsV2/${ROOM}/access/members/${uidOf('社員')}`);
  expect([member.role, member.name]).toEqual(['editor', '社員']);
  expect((await readDb(`roomsV2/${ROOM}/access/seats`))[`s${member.seat}`]).toBe(uidOf('社員'));
  await staff.reload(); await ready(staff);
  expect(await staff.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().currentUser)).toBe('社員');
  await staff.context().close();
});

test('会社全体の控えを1回で保存し、選んだ部署だけを新しい部署へ戻せる', async ({ page }) => {
  await departments();
  await putDb(`companies/${ROOM}/plan/departments`, 5);
  await visit(page); await login(page, '社長'); await ready(page);
  await openRoute(page, null, 'tools');
  await page.locator('[data-action="tool-tab"][data-value="settings"]').click();
  const section = page.locator('.origin-management[data-group="backup"]');
  await expect(section.getByRole('button', { name: '「全社」の場所だけ保存' })).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), section.getByRole('button', { name: '会社全体の控えを保存' }).click()]);
  const path = await file.path(), saved = JSON.parse(fs.readFileSync(path, 'utf8'));
  expect(saved.boards.map(item => [item.board, item.counts.tasks]).sort()).toEqual([['全社', 2], ['営業', 3], ['経理', 2]].sort());
  await expect(page.locator('#modernOriginRoot')).toContainText('会社全体の控えを保存しました（3か所');
  expect((await readDb(`${sharedPath(SALES)}/backup`)).tasks).toBe(3);
  await shot(page, 'v824-backup');
  await section.getByRole('button', { name: '控えから新しい部署を作る' }).click();
  const dialog = page.locator('#originBackupDialog');
  await dialog.locator('input[type=file]').setInputFiles(path);
  await expect(dialog.locator('.backup-places li')).toHaveCount(3);
  await expect(dialog.getByLabel('新しい部署の名前')).toBeHidden();
  await dialog.getByRole('checkbox', { name: /全社/ }).uncheck();
  await shot(page, 'v824-restore');
  await dialog.locator('[type=submit]').click();
  await expect(dialog).toContainText('2つの部署を作りました', { timeout: 20_000 });
  const names = Object.fromEntries(Object.entries(await readDb(`roomsV2/${ROOM}/access/departments`)).map(([id, item]) => [item.name, id]));
  expect(Object.keys(names).sort()).toEqual(['営業', '営業（復元）', '経理', '経理（復元）'].sort());
  expect((await readDb(`${sharedPath(names['営業（復元）'])}/tasks`))).toEqual(await readDb(`${sharedPath(SALES)}/tasks`));
});
