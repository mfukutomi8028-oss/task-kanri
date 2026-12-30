import { openRoute } from './helpers/origin-nav.mjs';
import { test, expect } from '@playwright/test';
import { createAccount, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// プラン、企業のロゴと色、変わったこと、週報、印刷用の月次報告を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-report-v813', DEPT = `d-report813${'x'.repeat(15)}`, NOW = Date.now(), DAY = 86400000, NAMES = ['運営', '社長', '社員'];
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

const pad = value => String(value).padStart(2, '0'), keyOf = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const monday = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; })();
const dayAfter = count => { const d = new Date(monday); d.setDate(d.getDate() + count); return keyOf(d); };
const task = (title, change = {}) => ({ title, status: '未着手', assignee: '社員', category: 'PC', priority: '中', description: '', createdBy: '社員', createdAt: NOW - 40 * DAY, updatedAt: NOW - 9 * DAY, revision: 1, ...change });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const fits = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
async function open(browser, name, { width = 1366, path = `/?room=${ROOM}`, late = false } = {}) {
  const page = await (await browser.newContext({ viewport: { width, height: 860 } })).newPage();
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  if (late) await page.route(/\/origin-news\.js/, async route => { const response = await route.fetch(); await route.fulfill({ response, body: (await response.text()).replace(/day: '[^']+'/g, "day: '2099-01-01'") }); });
  page.on('dialog', dialog => dialog.accept());
  page.on('console', message => { if (process.env.LOG && /warn|error/.test(message.type())) console.log(message.text().slice(0, 400)); });
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await login(page, name);
  if (!path.startsWith('/admin')) await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true' && window.WorkBoardCompany?.state() === 'ready');
  return page;
}
const tool = async (page, value) => { await openRoute(page,null,'tools'); await page.locator(`[data-action="tool-tab"][data-value="${value}"]`).click(); };

test.beforeEach(async () => {
  for (const name of NAMES) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  for (const id of Object.keys(await readDb('companies') || {})) await deleteDb(`companies/${id}`);
  await deleteDb('sitePlans'); await putDb('siteAdmins', { [uidOf('運営')]: true });
  await resetBoard(ROOM, { 社長: 'admin', 社員: 'editor' });
  await resetBoard(DEPT, { 社長: 'admin', 社員: 'editor' });
  await putDb(`roomsV2/${DEPT}/access/origin`, { from: ROOM, by: uidOf('社長'), company: ROOM });
  await putDb(`roomsV2/${ROOM}/access/departments/${DEPT}`, { name: '第一課', createdAt: NOW, slot: 1 }); await putDb(`roomsV2/${ROOM}/access/departmentSlots`, { s1: DEPT });
  await putDb(`companies/${ROOM}`, { createdAt: NOW, plan: { name: '合成株式会社', seats: 5, departments: 2 } });
  for (const name of ['社長', '社員']) { await putDb(`roomsV2/${ROOM}/access/seats/s${name === '社長' ? 1 : 2}`, uidOf(name)); await putDb(`roomsV2/${ROOM}/personal/${uidOf(name)}/newsSeen`, 99999); }
  const meta = { roomName: '合成株式会社', users: ['社長', '社員'], categories: ['PC'] };
  await putDb(sharedPath(ROOM), { meta, tasks: { done: task('更新作業', { status: '完了', completed: true, completedAt: NOW - 60000 }), late: task('遅れている仕事', { dueDate: '2026-01-05' }), ahead: task('来週の仕事', { dueDate: dayAfter(9) }), old: task('前の月の仕事', { status: '完了', completed: true, completedAt: NOW - 32 * DAY }) } });
  await putDb(sharedPath(DEPT), { meta: { ...meta, roomName: '第一課' } });
});

for (const width of [1366, 390]) test(`${width}px：プランを作って企業へ写すと、使えない機能が全員の画面から消える`, async ({ browser }) => {
  test.setTimeout(90_000);
  const site = await open(browser, '運営', { width, path: '/admin.html' });
  await site.getByRole('button', { name: 'プラン', exact: true }).click();
  await site.getByRole('button', { name: 'プランを作る' }).click();
  await site.getByLabel('プランの名前').fill('標準'); await site.getByLabel('人数', { exact: true }).fill('30'); await site.getByLabel('部署数').fill('10');
  await site.getByLabel('予約').uncheck(); await shot(site, `v813-plan-form-${width}`); await fits(site);
  await site.locator('form').getByRole('button', { name: 'プランを作る' }).click();
  await expect(site.locator('.plans')).toContainText('30人・10部署'); await shot(site, `v813-plan-list-${width}`);
  await site.getByRole('button', { name: '企業', exact: true }).click();
  await site.getByRole('button', { name: '合成株式会社' }).click();
  await site.getByLabel('プランから入れる').selectOption({ label: '標準（30人・10部署）' });
  await expect(site.getByLabel('人数の上限')).toHaveValue('30');
  await shot(site, `v813-plan-company-${width}`); await fits(site);
  await site.locator('form[data-form="plan"]').getByRole('button', { name: '保存' }).click();
  await expect.poll(() => readDb(`companies/${ROOM}/plan`)).toEqual({ name: '合成株式会社', label: '標準', seats: 30, departments: 10, off: { bookings: true } });

  const boss = await open(browser, '社長', { width });
  await tool(boss, 'settings');
  await expect(boss.locator('[data-feature="bookings"]')).toBeDisabled();
  await expect(boss.locator('[data-feature="duty"]')).toBeEnabled();
  await expect(boss.locator('.origin-tool-nav')).not.toContainText('予約'); await expect(boss.locator('.origin-tool-nav')).toContainText('当番表');
  await expect(boss.getByText('いまのプランでは使えません')).toBeVisible();
});

for (const width of [1366, 390]) test(`${width}px：ロゴと色を決めると、ほかの人の画面にも出て、外すと元に戻る`, async ({ browser }) => {
  test.setTimeout(75_000);
  const boss = await open(browser, '社長', { width }), staff = await open(browser, '社員', { width });
  await expect(staff.locator('.company-brand')).toHaveCount(0);
  await tool(boss, 'settings');
  const png = Buffer.from((await boss.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 900; canvas.height = 300; const pen = canvas.getContext('2d'); pen.fillStyle = '#2a6f4e'; pen.fillRect(0, 0, 900, 300); pen.fillStyle = '#fff'; pen.font = 'bold 150px sans-serif'; pen.fillText('GOSEI', 170, 205); return canvas.toDataURL('image/png'); })).split(',')[1], 'base64');
  await boss.locator('#companyLogo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png });
  await expect.poll(async () => (await readDb(`roomsV2/${ROOM}/access/brand`))?.logo?.slice(0, 22)).toBe('data:image/png;base64,');
  await boss.locator('#companyColor').fill('#ffd400');
  await expect.poll(async () => (await readDb(`roomsV2/${ROOM}/access/brand`))?.color).toMatch(/^#[0-9a-f]{6}$/);
  await expect(boss.getByText('少し濃くしました')).toBeVisible();
  await boss.locator('[data-group="brand"]').scrollIntoViewIfNeeded(); await shot(boss, `v813-brand-settings-${width}`); await fits(boss);
  if (width < 771) await staff.locator('#sideToggle').click();
  const mark = staff.locator(width < 771 ? '#sideNav>.company-brand' : '.header .company-brand');
  await expect(mark).toBeVisible(); await expect(mark).toContainText('合成株式会社'); await expect(mark.locator('img')).toBeVisible();
  await shot(staff, `v813-brand-staff-${width}`); await fits(staff);
  await boss.locator('#companyLogo').setInputFiles({ name: 'logo.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(boss.getByText('この画像は使えません')).toBeVisible();
  await boss.getByRole('button', { name: 'ロゴを外す' }).click(); await boss.getByRole('button', { name: '色を外す' }).click();
  await expect.poll(() => readDb(`roomsV2/${ROOM}/access/brand`)).toBeNull();
  await expect(staff.locator('.company-brand')).toHaveCount(0);
  if (width < 771) await staff.keyboard.press('Escape');
  await tool(staff, 'settings'); await expect(staff.locator('#companyLogo')).toHaveCount(0);
});

for (const width of [1366, 390]) test(`${width}px：変わったことは一度だけ知らせ、あとから使い方の画面で読める`, async ({ browser }) => {
  test.setTimeout(75_000);
  for (const name of ['社長', '社員']) await putDb(`roomsV2/${ROOM}/personal/${uidOf(name)}/newsSeen`, 800);
  // 登録した日までの版は知らせないため、今日作った合成アカウントより後の日付にして届ける。
  const staff = await open(browser, '社員', { width, late: true }), banner = staff.locator('.news-banner');
  const newest = await staff.evaluate(() => window.WorkBoardOriginNews.NEWS.find(item => item.all.length).all[0]);
  await expect(banner).toContainText(newest); await expect(banner).not.toContainText('企業の管理者へ'); await shot(staff, `v813-news-banner-${width}`); await fits(staff);
  await banner.getByRole('button', { name: '確認しました' }).click();
  await expect(banner).toHaveCount(0); await expect.poll(() => readDb(`roomsV2/${ROOM}/personal/${uidOf('社員')}/newsSeen`)).toBeGreaterThan(800);
  if (width > 770) await staff.locator('#workspace .page-help').click();
  else { await staff.locator('#sideToggle').click(); await staff.locator('.phone-menu [data-action="guide"]').click(); }
  await staff.getByRole('button', { name: '変わったこと' }).click();
  const dialog = staff.locator('.news-dialog');
  await expect(dialog).toContainText('週報'); await expect(dialog).not.toContainText('企業の管理者へ');
  await shot(staff, `v813-news-${width}`); await fits(staff);
  await dialog.getByRole('button', { name: '閉じる' }).click(); await expect(dialog).toHaveCount(0);
});

for (const width of [1366, 390]) test(`${width}px：週報は管理者が下書きから書き、部署の人と企業の管理者が読める`, async ({ browser }) => {
  test.setTimeout(90_000);
  const boss = await open(browser, '社長', { width });
  await tool(boss, 'report'); await boss.getByRole('button', { name: '週報', exact: true }).click();
  await boss.getByRole('button', { name: '下書きを作る' }).click();
  const field = boss.locator('#weeklyText');
  await expect(field).toHaveValue(/終わったこと（1件）\n・更新作業（社員）[\s\S]*遅れた|終わったこと（1件）\n・更新作業（社員）[\s\S]*遅れている仕事[\s\S]*来週の仕事/);
  await field.fill('■ 今週\n・更新が終わりました'); await shot(boss, `v813-weekly-form-${width}`);
  // 書いている間に、ほかの人の変更が届いても消えない。
  await putDb(`${sharedPath(ROOM)}/tasks/more`, task('届いた仕事')); await boss.waitForTimeout(500);
  await expect(field).toHaveValue('■ 今週\n・更新が終わりました');
  await boss.locator('[data-weekly-form]').getByRole('button', { name: '保存' }).click();
  const at = `roomsV2/${ROOM}/weeklies/${keyOf(monday)}`;
  await expect.poll(async () => (await readDb(at))?.revision).toBe(1);
  await expect(boss.getByText('この週の週報は、まだありません。')).toHaveCount(1); // 第一課の分
  await putDb(`roomsV2/${DEPT}/weeklies/${dayAfter(-7)}`, { text: '第一課の先週', by: '社長', uid: uidOf('社長'), at: NOW, updatedAt: NOW, revision: 1 });
  await boss.getByRole('button', { name: '前の週' }).click();
  await expect(boss.locator('.weekly-places')).toContainText('第一課の先週'); await shot(boss, `v813-weekly-places-${width}`); await fits(boss);

  const staff = await open(browser, '社員', { width });
  await tool(staff, 'report'); await staff.getByRole('button', { name: '週報', exact: true }).click();
  await expect(staff.locator('.weekly-page').first()).toContainText('更新が終わりました');
  await expect(staff.locator('[data-action="weekly-edit"]')).toHaveCount(0); await expect(staff.locator('.weekly-places')).toHaveCount(0);
});

for (const width of [1366, 390]) test(`${width}px：レポートに先月との比較と受付の返事の速さが出て、A4の月次報告を印刷できる`, async ({ browser }) => {
  test.setTimeout(75_000);
  const first = new Date(); first.setDate(1); first.setHours(0, 0, 0, 0);
  const asked = Math.max(first.getTime() + 1000, NOW - 4 * 3600000);
  await putDb(`roomsV2/${ROOM}/intake`, { aaaaaaaaaaaaaaaaaaaaaaaaaaaa: { form: 'internal', title: '相談', body: '本文', name: '社員', status: 'accepted', createdAt: asked, updatedAt: asked, repliedAt: asked + 2 * 3600000 } });
  const boss = await open(browser, '社長', { width });
  await tool(boss, 'report');
  await expect(boss.locator('.work-figures').first()).toContainText('先月の同じ時点');
  await expect(boss.locator('.work-figures').nth(1)).toContainText('2時間'); await shot(boss, `v813-report-${width}`); await fits(boss);
  await boss.evaluate(() => { window.WorkBoardPrintSheet = { print: value => { window.__sheet = value; } }; });
  await boss.getByRole('button', { name: '印刷・PDF' }).click();
  const sheet = await boss.evaluate(() => window.__sheet);
  for (const text of ['月次報告', '合成株式会社', '作成日', '増減', '受付の返事までの時間', '更新作業', '遅れている仕事']) expect(sheet.body).toContain(text);
  if (width === 1366 && process.env.SHOT) {
    const paper = await boss.context().newPage(); await paper.setViewportSize({ width: 794, height: 1123 });
    await paper.setContent(`<html lang="ja"><style>body{margin:56px;font:10.5pt/1.6 "Noto Sans JP",sans-serif;color:#111}${sheet.style}</style>${sheet.body}</html>`); await shot(paper, 'v813-print');
  }
});
