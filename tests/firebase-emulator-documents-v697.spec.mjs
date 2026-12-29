import { test, expect } from '@playwright/test';
import { login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath } from './helpers/board-login.mjs';

// 文書の同時編集と権限を、本番と同じ保存規則で複数の人から確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-documents-v697';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  const task = (id, values) => ({ id, title: `合成${id}`, status: '完了', assignee: '管理', priority: '中', category: 'PC', projectId: 'p1', actual: 3, revision: 1, createdAt: 1, updatedAt: 1, ...values });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集'], categories: ['PC'] },
    projects: { p1: { name: '合成の計画', color: 'teal', revision: 1, createdAt: 1, milestones: { m1: { name: '準備', dueDate: '2027-01-15' } } } },
    tasks: { t1: task('t1', { milestoneId: 'm1', dueDate: '2027-01-12' }), t2: task('t2', { parentId: 't1', dueDate: '2027-01-13' }) },
    workflowV148: { dependencies: { t2: { t1: true } } } });
});

async function openBoard(page, name) {
  page.on('dialog', dialog => void dialog.accept());
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await login(page, name);
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online'
    && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
  return page.locator('#modernOriginRoot');
}
const newPage = async browser => (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const stored = child => readDb(`roomsV2/${ROOM}/documents/${child}`);

async function openPapers(page, name) {
  const root = await openBoard(page, name);
  await root.locator('.side-list [data-action="project-open"]').filter({ hasText: '合成の計画' }).click();
  await root.locator('[data-action="project-tab"][data-value="links"]').click();
  return root;
}
const area = root => root.locator('#documentText'), body = root => root.locator('#documentBody');

test('別の段落は両方残り、同じ段落は選んでから保存する', async ({ page, browser }) => {
  const editor = await openPapers(page, '編集');
  await editor.locator('.doc-side [data-action="doc-new"]').click();
  await editor.locator('#documentName').fill('手順書');
  await area(editor).fill('目的\n\n手順1\n\n連絡先');
  await editor.locator('[data-action="doc-save"]').click();
  await expect(editor.locator('#documentTitle')).toHaveText('手順書');
  const adminPage = await newPage(browser), admin = await openPapers(adminPage, '管理');
  await admin.locator('.doc-tree button').click();
  await expect(body(admin)).toContainText('手順1');
  // 2人が同時に編集を始めると、互いに分かる
  await editor.locator('[data-action="doc-edit"]').click();
  await expect(admin.locator('#documentPeers')).toContainText('編集さんが編集中です');
  await admin.locator('[data-action="doc-edit"]').click();
  await expect(editor.locator('#documentPeers')).toContainText('管理さんが編集中です');
  await area(editor).fill('目的（追記）\n\n手順1\n\n連絡先');
  await area(admin).fill('目的\n\n手順1\n\n連絡先\n内線10');
  await editor.locator('[data-action="doc-save"]').click();
  await expect(body(editor)).toContainText('目的（追記）');
  await expect(area(admin)).toHaveValue('目的\n\n手順1\n\n連絡先\n内線10');
  await admin.locator('[data-action="doc-save"]').click();
  await expect(body(admin)).toContainText('目的（追記）');
  await expect(body(editor)).toContainText('内線10');
  await expect(editor.locator('#documentPeers')).toBeEmpty();
  // 同じ段落を違う内容に直したときは、選ぶまで保存しない
  await editor.locator('[data-action="doc-edit"]').click();
  await admin.locator('[data-action="doc-edit"]').click();
  await area(editor).fill('目的（追記）\n\n手順1を編集\n\n連絡先\n内線10');
  await area(admin).fill('目的（追記）\n\n手順1を管理\n\n連絡先\n内線10');
  await editor.locator('[data-action="doc-save"]').click();
  await expect(body(editor)).toContainText('手順1を編集');
  await admin.locator('[data-action="doc-save"]').click();
  await expect(admin.locator('.doc-clash')).toHaveCount(1);
  await expect(admin.locator('.doc-clash')).toContainText('編集さんの文章');
  if (process.env.SHOT) await adminPage.screenshot({ path: `${process.env.SHOT}/doc-clash.png` });
  await admin.locator('.doc-clash input[value="all"]').check();
  await admin.locator('[data-action="doc-settle"]').click();
  await expect(body(editor)).toContainText('手順1を管理');
  const [saved] = Object.values(await stored('body')), [index] = Object.values(await stored('index')), [history] = Object.values(await stored('history'));
  expect(saved.text).toBe('目的（追記）\n\n手順1を編集\n手順1を管理\n\n連絡先\n内線10');
  expect([saved.revision, index.revision, Object.values(history).filter(Boolean).length]).toEqual([5, 5, 5]);
  expect(await stored('editing')).toBe(null);
  // 画面を閉じると、編集中の印も消える
  await admin.locator('[data-action="doc-edit"]').click();
  await expect(editor.locator('#documentPeers')).toContainText('管理さん');
  await adminPage.close();
  await expect(editor.locator('#documentPeers')).toBeEmpty();
});

test('閲覧者は読めるが、書く操作は出ない。50版を超えた分は消え、本文は変わらない', async ({ page }) => {
  const id = 'doc-00000001', at = Date.now() - 86400000, versions = {}, texts = {};
  for (let revision = 1; revision <= 50; revision += 1) { versions[revision] = { by: '管理', uid: 'x', at: at + revision, size: 3 }; texts[revision] = `版${revision}`; }
  await putDb(`roomsV2/${ROOM}/documents`, { index: { [id]: { project: 'p1', title: '長い履歴', order: 1, revision: 50, size: 3, by: '管理', createdAt: at, updatedAt: at } },
    body: { [id]: { text: '版50', revision: 50, by: '管理', uid: 'x', at, since: at } }, history: { [id]: versions }, text: { [id]: texts } });
  const viewer = await openPapers(page, '閲覧');
  await expect(viewer.locator('[data-action="doc-new"]')).toHaveCount(0);
  await viewer.locator('.doc-tree button').click();
  await expect(body(viewer)).toHaveText('版50');
  await expect(viewer.locator('[data-action="doc-edit"]')).toHaveCount(0);
  const editor = await openPapers(await newPage(page.context().browser()), '編集');
  await editor.locator('.doc-tree button').click();
  await editor.locator('[data-action="doc-edit"]').click();
  await area(editor).fill('版51');
  await editor.locator('[data-action="doc-save"]').click();
  await expect(body(viewer)).toHaveText('版51');
  const [history] = Object.values(await stored('history')), [text] = Object.values(await stored('text')), keys = value => Object.keys(value).filter(key => value[key]).map(Number).sort((a, b) => a - b);
  expect([keys(history).length, keys(history)[0], keys(text)[0], text[51]]).toEqual([50, 2, 2, '版51']);
});
