import { test, expect } from '@playwright/test';
import { crc32, deflateSync } from 'node:zlib';
import { deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath } from './helpers/board-login.mjs';
import { createFilesServer } from './helpers/board-files-server.mjs';

// 添付を、本番と同じ保存規則とサーバーの処理で、複数の人から確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-files-v698';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app|supabase\.co)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

let server;
test.beforeEach(async () => {
  server = createFilesServer();
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  const task = (id, values) => ({ id, status: '未対応', assignee: '管理', priority: '中', category: 'PC', projectId: 'p1', revision: 1, createdAt: 1, updatedAt: 1, ...values });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集'], categories: ['PC'], taskSeq: 3 },
    projects: { p1: { name: '合成の計画', color: 'teal', revision: 1, createdAt: 1 } },
    tasks: { t1: task('t1', { title: '台数を確認する', number: 1 }), t2: task('t2', { title: '発注する', number: 2 }), t3: task('t3', { title: '別の仕事', number: 3, projectId: null }) } });
});

// 横に色が変わるだけの合成画像。
function png(width = 320, height = 180) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([size, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 3); for (let x = 0; x < width; x += 1) row.set([40, 90 + Math.round(x / width * 120), 160], 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const photo = { name: '配線の写真.png', mimeType: 'image/png', buffer: png() };

async function openBoard(page, name) {
  page.on('dialog', dialog => void dialog.accept());
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  await server.connect(page);
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await login(page, name);
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online'
    && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
  return page.locator('#modernOriginRoot');
}
const newPage = async (browser, options = {}) => (await browser.newContext({ viewport: { width: 1366, height: 900 }, ...options })).newPage();
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const stored = () => readDb(`roomsV2/${ROOM}/files`);
async function openTask(root, title) {
  await root.locator('#desktopNav [data-route="tasks"]').click();
  await root.locator('#workspace [data-action="open"][data-kind="tasks"]').filter({ hasText: title }).first().click();
  return root.locator('.sheet .file-box');
}
async function openPapers(root) {
  await root.locator('.side-list [data-action="project-open"]').filter({ hasText: '合成の計画' }).click();
  await root.locator('[data-action="project-tab"][data-value="links"]').click();
}
// 画面の写しを貼り付けたときと同じ出来事を起こす。
const paste = (target, buffer, text = '') => target.evaluate((node, { data, text }) => {
  const transfer = new DataTransfer(), bytes = Uint8Array.from(atob(data), value => value.charCodeAt(0));
  transfer.items.add(new File([bytes], 'image.png', { type: 'image/png' })); if (text) transfer.setData('text/plain', text);
  node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true, composed: true }));
}, { data: buffer.toString('base64'), text });

test('タスクに付けたファイルは、すぐ相手に届き、その場で見られる。閲覧だけの人は消せない', async ({ page, browser }) => {
  const editor = await openBoard(page, '編集'), box = await openTask(editor, '台数を確認する');
  await expect(box).toContainText('ここへドラッグするか');
  await box.locator('input[type=file]').setInputFiles([photo, { name: '見積書.pdf', mimeType: 'application/pdf', buffer: pdf }]);
  await expect(box.locator('.file-open')).toHaveCount(2);
  await expect(box).toContainText('編集・今日');
  await shot(page, 'file-task');
  expect(Object.keys((await stored()).t_t1)).toHaveLength(2);

  const viewerPage = await newPage(browser), viewer = await openBoard(viewerPage, '閲覧'), seen = await openTask(viewer, '台数を確認する');
  await expect(seen.locator('.file-open')).toHaveCount(2);
  await expect(seen.locator('[data-action="file-remove"], input[type=file]')).toHaveCount(0);
  await seen.locator('.file-open').filter({ hasText: '配線の写真.png' }).click();
  await expect(viewer.locator('.file-view img')).toBeVisible();
  expect(await viewer.locator('.file-view img').evaluate(image => image.decode().then(() => image.naturalWidth))).toBe(320);
  await shot(viewerPage, 'file-view');
  // Escは、下のタスク詳細を残したまま、ファイルだけを閉じる
  await viewerPage.keyboard.press('Escape');
  await expect(viewer.locator('.file-view')).toHaveCount(0);
  await expect(seen.locator('.file-open').first()).toBeFocused();
  const saved = viewerPage.waitForEvent('download');
  await seen.locator('.file-open').filter({ hasText: '見積書.pdf' }).click();
  await viewer.locator('[data-file-view="save"]').click();
  expect((await saved).suggestedFilename()).toBe('見積書.pdf');
  await viewer.locator('[data-file-view="close"]').click();
  // 閲覧だけの人のタスクにファイルが無ければ、欄も出さない
  await viewer.locator('.sheet-close').click();
  await expect(await openTask(viewer, '発注する')).toBeHidden();

  await box.locator('[data-action="file-remove"]').first().click();
  await expect(box.locator('.file-open')).toHaveCount(1);
  expect(Object.keys((await stored()).t_t1)).toHaveLength(1);
  expect(server.objects.size).toBe(1);
  // 2回目に開くときは通信しない
  expect(server.calls.filter(name => name === 'download')).toHaveLength(2);
});

test('文書に画面の写しを貼り付けると、本文に出て、一覧からも探せる', async ({ page }) => {
  const root = await openBoard(page, '編集');
  await openPapers(root);
  await root.locator('.doc-side [data-action="doc-new"]').click();
  await root.locator('#documentName').fill('配線の手順');
  await root.locator('#documentText').fill('手順1');
  await paste(root.locator('#documentText'), png());
  await expect(root.locator('#notice, .toast, [role=status]').filter({ hasText: '一度保存すると' }).first()).toBeVisible();
  await root.locator('[data-action="doc-save"]').click();
  await expect(root.locator('.doc-main .file-box')).toBeVisible();
  await root.locator('[data-action="doc-edit"]').click();
  await root.locator('#documentText').press('ControlOrMeta+End');
  await paste(root.locator('#documentText'), png());
  await expect(root.locator('#documentText')).toHaveValue(/手順1\n!\[貼り付けた画像 [\d -]+\]\(file:[0-9a-f-]{36}\)\n$/);
  await expect(root.locator('#documentPreview .doc-figure img')).toBeVisible();
  await shot(page, 'file-doc-edit');
  // 文字も入っているとき（Excelの表など）は、文字の貼り付けを優先する
  await paste(root.locator('#documentText'), png(), '表の文字');
  expect(server.calls.filter(name => name === 'upload')).toHaveLength(1);
  await root.locator('[data-action="doc-save"]').click();
  await expect(root.locator('#documentBody .doc-figure img')).toBeVisible();
  await shot(page, 'file-doc');
  const box = await openTask(root, '別の仕事');
  await box.locator('input[type=file]').setInputFiles({ name: 'a10.txt', mimeType: 'text/plain', buffer: Buffer.from('長い覚え書き'.repeat(50)) });
  await expect(box.locator('.file-open')).toHaveCount(1);
  await root.locator('.sheet-close').click();

  await openPapers(root);
  await root.locator('[data-action="doc-files"]').click();
  const rows = root.locator('#fileRows .file-row');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('配線の手順');
  await expect(root.locator('#fileUsage')).toContainText('800.0MB');
  await root.locator('[data-file-set="wide"]').selectOption('1');
  await expect(rows).toHaveCount(2);
  await root.locator('[data-file-set="sort"]').selectOption('name');
  await expect(rows.first()).toContainText('a10.txt');
  await shot(page, 'file-page');
  await root.locator('#fileQuery').fill('別の仕事');
  await expect(rows).toHaveCount(1);
  await expect(root.locator('#fileQuery')).toBeFocused();
  // 付いていたタスクが消えても、ファイルは一覧に残り、見つけて消せる
  await deleteDb(`${sharedPath(ROOM)}/tasks/t3`);
  await root.locator('#fileQuery').fill('');
  await expect(rows.filter({ hasText: '付いていたものは見つかりません' })).toHaveCount(1);
  await rows.filter({ hasText: 'a10.txt' }).locator('[data-action="file-remove"]').click();
  await expect(rows).toHaveCount(1);
  await rows.locator('.file-from').click();
  await expect(root.locator('#documentTitle')).toHaveText('配線の手順');
});

test('付けられないときは理由を示し、送り直せる。残りが少ないことは先に知らせる', async ({ page, browser }) => {
  server.state.used = 790000000;
  const root = await openBoard(page, '編集'), box = await openTask(root, '台数を確認する');
  await expect(box.locator('.is-warn')).toContainText('残りが10.0MB');
  await box.locator('input[type=file]').setInputFiles([{ name: '古い台帳.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x') }, { name: '大きい.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(5000001) }]);
  await expect(box.locator('.file-job')).toHaveCount(2);
  await expect(box).toContainText('古い形式（.docや.xls）は');
  await expect(box).toContainText('1つ5MBまでです');
  expect(server.calls).not.toContain('upload');
  for (let left = 2; left; left -= 1) { await box.locator('[data-action="file-dismiss"]').first().click(); await expect(box.locator('.file-job')).toHaveCount(left - 1); }
  server.state.refuse = 'daily-limit';
  await box.locator('input[type=file]').setInputFiles([photo, { ...photo, name: '2枚目.png' }]);
  await expect(box.locator('.file-job [role=alert]')).toHaveCount(2);
  await expect(box).toContainText('1日に付けられる量');
  expect(server.calls.filter(name => name === 'upload'), '上限に達したら残りは送らない').toHaveLength(1);
  await shot(page, 'file-error');
  server.state.refuse = '';
  await box.locator('[data-action="file-retry"]').first().click();
  await expect(box.locator('.file-open')).toHaveCount(1);
  await expect(box.locator('.file-job')).toHaveCount(1);

  // スマートフォンの幅でも、はみ出さずに使える
  const phone = await newPage(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), small = await openBoard(phone, '管理');
  await small.locator('#mobileNav [data-route="tasks"]').click();
  await small.locator('#workspace [data-action="open"][data-kind="tasks"]').filter({ hasText: '台数を確認する' }).first().click();
  const narrow = small.locator('.sheet .file-box');
  await narrow.scrollIntoViewIfNeeded();
  await expect(narrow.locator('.file-open')).toHaveCount(1);
  expect(await narrow.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await shot(phone, 'file-phone');
});
