import { test, expect } from '@playwright/test';
import { createAccount, database, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 限定プロジェクトを、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-private-v705', P = 'project-secret', NOW = Date.UTC(2027, 0, 5);
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

const NAMES = ['管理', '副管理', '編集', '部外'];
const task = (title, extra = {}) => ({ title, status: '未着手', assignee: '編集', category: 'PC', priority: '中', description: '', createdBy: '管理', createdAt: NOW, updatedAt: NOW, updatedBy: '管理', revision: 2, ...extra });
test.beforeEach(async () => {
  for (const name of NAMES) await deleteDb(`userBoards/${uidOf(name)}`);
  for (const child of ['worklogs', 'workTotals', 'watchers', 'documents', 'files', 'access/moving']) await deleteDb(`roomsV2/${ROOM}/${child}`);
  await resetBoard(ROOM, { 管理: 'admin', 副管理: 'admin', 編集: 'editor', 部外: 'editor' });
  await putDb(sharedPath(ROOM), {
    meta: { roomName: '合成の部署', users: NAMES, categories: ['PC', '人事'], statuses: ['未着手', '確認中', '完了'] },
    projects: { [P]: { name: '極秘の計画', color: 'teal', createdAt: NOW, createdBy: '管理', updatedAt: NOW, revision: 1, milestones: { m1: { name: '初回', dueDate: '2027-02-01' } } }, 'project-open': { name: '公開の計画', color: 'indigo', createdAt: NOW, revision: 1 } },
    tasks: { s1: task('極秘の親', { projectId: P, milestoneId: 'm1', dueDate: '2026-12-20' }), s2: task('極秘の子', { projectId: P, parentId: 's1' }), o1: task('公開の作業', { projectId: 'project-open' }) },
    schedules: { sc1: { title: '極秘の会議', startAt: '2027-01-10T10:00', endAt: '2027-01-10T11:00', assignee: '編集', relatedTaskId: 's1', revision: 1 } },
    numbering: { next: 4, ids: { s1: 1, o1: 2, s2: 3 } }, taskStarts: { s1: { date: '2026-12-20', revision: 1 } },
    workflowV148: { dependencies: { s2: { s1: true }, o1: { s1: true } } }
  });
  const base = `roomsV2/${ROOM}`, editor = uidOf('編集');
  await database(PROJECT, `${base}/worklogs`, 'PUT', { 'log-aaaa1': { task: 's1', uid: editor, by: '編集', date: '2027-01-04', minutes: 30, createdAt: NOW, updatedAt: NOW }, 'log-aaaa2': { task: 's1', uid: uidOf('部外'), by: '部外', date: '2027-01-05', minutes: 45, createdAt: NOW, updatedAt: NOW } });
  await database(PROJECT, `${base}/workTotals`, 'PUT', { s1: 75 });
  await database(PROJECT, `${base}/watchers`, 'PUT', { s1: { [editor]: '編集', [uidOf('部外')]: '部外' } });
  await database(PROJECT, `${base}/documents`, 'PUT', {
    index: { 'doc-secret-1': { project: P, title: '極秘の文書', order: 1, revision: 2, size: 4, by: '編集', createdAt: NOW, updatedAt: NOW } },
    body: { 'doc-secret-1': { text: '極秘の本文', revision: 2, by: '編集', uid: editor, at: NOW, since: NOW } },
    history: { 'doc-secret-1': { 1: { by: '編集', uid: editor, at: NOW, size: 2 }, 2: { by: '編集', uid: editor, at: NOW, size: 4 } } },
    text: { 'doc-secret-1': { 1: '前の版', 2: '極秘の本文' } }
  });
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
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true' && ['ready', 'error'].includes(window.WorkBoardProjectPrivacy?.state()), null, { timeout: 30_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const privateOf = async name => Object.keys(await readDb(`userBoards/${uidOf(name)}`) || {}).find(id => id.startsWith('p-')) || '';
async function openSettings(page, id = P) {
  await page.locator(`#sideProjects .side-list [data-id="${id}"]`).click();
  await page.locator('[data-action="project-tab"][data-value="settings"]').click();
}
async function restrict(page) {
  await openSettings(page);
  await page.locator('[data-action="privacy-scope"][data-value="some"]').click();
  await expect(page.getByRole('checkbox', { name: /副管理/ })).toBeDisabled();
  await page.getByRole('checkbox', { name: '編集', exact: true }).check();
}

test('いまあるプロジェクトを限定へ移し、選ばれていない人には何も見えず、元へも戻せる', async ({ page, browser }) => {
  page.on('dialog', dialog => void dialog.accept());
  await visit(page); await login(page, '管理'); await ready(page);
  await restrict(page);
  await shot(page, 'private-settings');
  await page.locator('[data-action="privacy-restrict"]').click();
  await page.waitForURL(/room=p-/); await ready(page);
  await expect(page.locator('.side-private')).toContainText('選んだ人だけが見られます');
  await expect(page.getByRole('heading', { name: '極秘の計画' })).toBeVisible(); // 開いたら、そのプロジェクトから始まる
  await shot(page, 'private-inside');
  const id = await privateOf('編集'), base = `roomsV2/${id}`;
  expect(id).toBeTruthy();
  expect(await privateOf('副管理')).toBe(id);
  expect(await privateOf('部外')).toBe('');
  // 元の場所には、件名も文書も残らない。
  expect(JSON.stringify({ ...(await readDb(`roomsV2/${ROOM}`)), personal: null })).not.toContain('極秘');
  const left = await readDb(`roomsV2/${ROOM}`);
  expect(left.shared.tasks.o1.title).toBe('公開の作業');
  expect(left.shared.workflowV148?.dependencies).toBeUndefined();
  expect([left.worklogs, left.workTotals, left.watchers, left.documents, left.access.moving]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  const moved = await readDb(base);
  expect(moved.shared.numbering).toMatchObject({ next: 4, ids: { s1: 1, s2: 3 } });
  expect(moved.shared.workflowV148.dependencies).toEqual({ s2: { s1: true } });
  expect(Object.values(moved.worklogs).map(log => [log.by, log.minutes, log.createdAt]).sort()).toEqual([['編集', 30, NOW], ['部外', 45, NOW]].sort());
  expect(moved.workTotals).toEqual({ s1: 75 });
  expect(moved.watchers.s1).toEqual({ [uidOf('編集')]: '編集' });
  expect(moved.documents.text['doc-secret-1'][1]).toBe('前の版');
  expect(moved.shared.schedules.sc1.title).toBe('極秘の会議');
  expect(moved.access.moving).toBeUndefined();

  // 選ばれた人には鍵付きで並び、開いて仕事ができる。
  const member = await (await browser.newContext()).newPage();
  await visit(member); await login(member, '編集'); await ready(member);
  await expect(member.locator('[data-action="privacy-open"]')).toContainText('極秘の計画');
  await shot(member, 'private-side');
  await expect(member.locator('[data-action="privacy-open"] small')).toHaveText('1');
  await member.locator('[data-action="privacy-open"]').click();
  await member.waitForURL(/room=p-/); await ready(member);
  expect(await member.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.map(item => item.title).sort())).toEqual(['極秘の子', '極秘の親'].sort());
  await member.locator('[data-action="privacy-parent"]').click();
  await member.waitForURL(new RegExp(`room=${ROOM}`)); await ready(member);

  // 選ばれていない人には、名前も見えず、番号を知っていても開けない。
  const outsider = await (await browser.newContext()).newPage();
  await visit(outsider); await login(outsider, '部外'); await ready(outsider);
  await expect(outsider.locator('#sideProjects')).not.toContainText('極秘');
  await outsider.goto(`/?room=${id}`);
  await expect(outsider.getByRole('heading', { name: 'このプロジェクトは開けません' })).toBeVisible({ timeout: 20_000 });

  // 元のボードで利用を止めると、限定の側も同時に外れる。
  const second = await (await browser.newContext()).newPage();
  second.on('dialog', dialog => void dialog.accept());
  await visit(second); await login(second, '副管理'); await ready(second);
  await second.evaluate(() => window.WorkBoardAccount.openPeople());
  await second.locator('.account-members li').filter({ has: second.locator('strong', { hasText: '編集' }) }).getByRole('button', { name: '利用を停止' }).click();
  await expect.poll(async () => Object.keys(await readDb(`${base}/access/members`)).sort()).toEqual([uidOf('管理'), uidOf('副管理')].sort());
  expect(await privateOf('編集')).toBe('');

  // 全員に見えるように戻す。
  await openSettings(page);
  await page.locator('[data-action="privacy-release"]').click();
  await page.waitForURL(new RegExp(`room=${ROOM}`)); await ready(page);
  const back = await readDb(`roomsV2/${ROOM}`);
  expect(back.shared.projects[P].name).toBe('極秘の計画');
  expect(back.shared.numbering.ids).toEqual({ s1: 1, o1: 2, s2: 3 });
  expect(back.workTotals).toEqual({ s1: 75 });
  expect(back.documents.body['doc-secret-1']).toMatchObject({ text: '極秘の本文', by: '編集', at: NOW });
  expect(await privateOf('管理')).toBe('');
  await expect(page.locator('[data-action="privacy-open"]')).toHaveCount(0);
});

test('最初から限定で作り、見られる人をあとから変える', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await visit(page); await login(page, '管理'); await ready(page);
  await page.locator('#sideToggle').click();
  await page.locator('[data-action="project-new"]').click();
  await page.locator('#projectName').fill('人事の計画');
  await page.getByRole('radio', { name: /選んだ人だけ/ }).check();
  await expect(page.locator('#projectName')).toHaveValue('人事の計画');
  await page.getByRole('checkbox', { name: '部外' }).check();
  await shot(page, 'private-new-390');
  await page.locator('[data-project-form="new"] .primary-button').click();
  await page.waitForURL(/room=p-/); await ready(page);
  const id = await privateOf('部外');
  expect((await readDb(sharedPath(id))).meta).toMatchObject({ roomName: '人事の計画', categories: ['PC', '人事'] });
  expect(JSON.stringify(await readDb(sharedPath(ROOM)))).not.toContain('人事の計画');
  await expect(page.getByRole('heading', { name: '人事の計画' })).toBeVisible();
  const project = Object.keys((await readDb(sharedPath(id))).projects)[0];
  await page.locator('#sideToggle').click();
  await openSettings(page, project);
  await page.getByRole('checkbox', { name: '部外' }).uncheck();
  await page.getByRole('checkbox', { name: '編集', exact: true }).check();
  await page.locator('[data-action="privacy-save"]').click();
  await expect.poll(() => privateOf('編集')).toBe(id);
  expect(await privateOf('部外')).toBe('');
  await expect(page.locator('#sideProjects')).toBeAttached();
});

test('移す途中で断られたら何も変わらず、添付があるときは始めない', async ({ page }) => {
  page.on('dialog', dialog => void dialog.accept());
  await visit(page); await login(page, '管理'); await ready(page);
  await database(PROJECT, `roomsV2/${ROOM}/files`, 'PUT', { t_s1: { f1: { name: 'x.pdf', mime: 'application/pdf', bytes: 10, at: NOW } } });
  await restrict(page);
  await page.locator('[data-action="privacy-restrict"]').click();
  await expect(page.locator('#modernOriginRoot')).toContainText('添付ファイルがあるため');
  await deleteDb(`roomsV2/${ROOM}/files`);
  // 読み取りの後、書き込みの前に、別の端末がタスクを直した場合。
  const result = await page.evaluate(async room => {
    const { database } = window.WorkBoardSession.current().sdk, core = window.WorkBoardProjectPrivacyCore;
    const session = window.WorkBoardSession.current(), root = `roomsV2/${room}`;
    const shared = (await database.get(database.ref(session.db, `${root}/shared`))).val();
    const plan = core.planMove({ from: root, to: 'roomsV2/p-aaaaaaaaaaaaaaaaaaaaaaaa', projectId: 'project-secret', bundle: { shared } });
    return plan.guard;
  }, ROOM);
  expect(result).toEqual({ s1: 2, s2: 2 });
  await page.evaluate(() => {
    const session = window.WorkBoardSession.current();
    session.sdk.database.onValue(session.sdk.database.ref(session.db, `userBoards/${session.uid}`), value => {
      if (Object.keys(value.val() || {}).some(id => id.startsWith('p-'))) void session.sdk.database.set(session.sdk.database.ref(session.db, `roomsV2/${session.roomId}/shared/tasks/s1/revision`), 9);
    }, () => {});
  });
  const before = await readDb(`roomsV2/${ROOM}/documents`);
  await page.locator('[data-action="privacy-restrict"]').click();
  await expect(page.locator('#modernOriginRoot')).toContainText('何も変えませんでした', { timeout: 20_000 });
  const after = await readDb(`roomsV2/${ROOM}`);
  expect(after.shared.projects[P].name).toBe('極秘の計画');
  expect(after.documents).toEqual(before);
  expect(Object.keys(after.shared.tasks).sort()).toEqual(['o1', 's1', 's2']);
  await expect.poll(() => privateOf('編集')).toBe('');
});
