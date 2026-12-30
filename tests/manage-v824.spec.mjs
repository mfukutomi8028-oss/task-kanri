// 見本の企業で、管理者の画面を確かめる（Ver.824）。保存の規則を通す検査は firebase-emulator-company-v802。
import { test, expect } from '@playwright/test';
import { openRoute } from './helpers/origin-nav.mjs';

const root = page => page.locator('#modernOriginRoot');
async function demo(page, width = 1366) {
  await page.setViewportSize({ width, height: 860 });
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173' ? route.continue() : route.abort('blockedbyclient'));
  page.on('dialog', dialog => void dialog.accept());
  await page.goto('/?demo=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true' && window.WorkBoardCompany?.state() === 'ready');
}
const tool = async (page, value) => { await openRoute(page, null, 'tools'); await root(page).locator(`[data-action="tool-tab"][data-value="${value}"]`).click(); };

for (const width of [1366, 390]) test(`${width}px：利用者の管理は自分の設定と分かれ、横にはみ出さず、停止した人が残る`, async ({ page }) => {
  await demo(page, width);
  await page.evaluate(() => window.WorkBoardAccount.open());
  const account = page.locator('#accountDialog');
  await expect(account).not.toContainText('利用を停止');
  await account.getByRole('button', { name: '利用者の管理を開く' }).click();
  const people = page.locator('#peopleDialog');
  await expect(account).toBeHidden();
  await expect(people.locator('.account-members').getByText('佐藤', { exact: true })).toBeVisible();
  await expect(people).not.toContainText('ログインのきまり', { useInnerText: true });
  await people.getByRole('button', { name: '佐藤の担当を引き継ぐ' }).locator('xpath=..').getByRole('button', { name: '利用を停止' }).click();
  await expect(people.locator('.account-stopped')).toContainText(/佐藤.*停止・入っていた部署：営業部・担当のまま残っている仕事 5件/);
  expect(await people.evaluate(box => box.scrollWidth - box.clientWidth)).toBeLessThanOrEqual(0);
  await people.getByRole('button', { name: 'きまりと安全' }).click();
  await expect(people.getByText('ログインのきまり', { exact: true })).toBeVisible();
  await expect(people.locator('.account-stopped')).toBeHidden();
});

test('人数が増えると名前で探せる', async ({ page }) => {
  await demo(page);
  await page.evaluate(async () => {
    const { db, sdk: { database: { ref, update } }, roomId } = window.WorkBoardSession.current(), base = `roomsV2/${roomId}/access/members`;
    await update(ref(db), Object.fromEntries(['青木', '石田', '上野', '江口', '小川'].map((name, at) => [`${base}/extra${at}`, { role: 'viewer', name, seat: 20 + at }])));
    window.WorkBoardAccount.openPeople();
  });
  const people = page.locator('#peopleDialog'), rows = people.locator('section', { has: page.getByRole('heading', { name: '利用者', exact: true }) }).locator('.account-members li');
  await expect(rows).toHaveCount(11);
  await people.getByRole('searchbox', { name: '利用者を名前で探す' }).fill('石');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('石田');
  await people.getByRole('searchbox').fill('いない人');
  await expect(rows).toHaveText('この名前の利用者はいません。');
});

test('部署を開いていても、左のメニューから全社の「利用者の管理」へ移れる', async ({ page }) => {
  await demo(page);
  await root(page).locator('.side-places [data-action="dept-open"]').filter({ hasText: '営業部' }).click();
  await expect(root(page).locator('#originPlace')).toHaveText('営業部');
  await root(page).locator('.side-places [data-action="people-manage"]').click();
  await expect(page.locator('#peopleDialog')).toBeVisible();
  await expect(root(page).locator('#originPlace')).toHaveText('全社');
  expect(new URL(page.url()).searchParams.has('manage')).toBe(false);
});

test('レポートの数字に、数えた範囲が出る', async ({ page }) => {
  await demo(page);
  await tool(page, 'report');
  await expect(root(page)).toContainText('「全社」に入っている分だけの数字です。会社全体は「部署ごとの状況」で見られます。');
  await root(page).getByRole('button', { name: '部署ごとの状況' }).click();
  await expect(root(page)).not.toContainText('に入っている分だけの数字です');
  await expect(root(page).locator('.overview-table tfoot')).toContainText('合計');
});

test('Excelのまま選んだときは理由と直し方を、CSVの使わない列は名前を知らせる', async ({ page }) => {
  await demo(page);
  await tool(page, 'transfer');
  const file = root(page).locator('#workImportFile');
  await file.setInputFiles({ name: '台帳.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from([0x50, 0x4b, 3, 4, 20, 0, 6, 0]) });
  await expect(root(page)).toContainText('Excelの形式（xlsx・xls）のままでは取り込めません');
  await file.setInputFiles({ name: '台帳.csv', mimeType: 'text/csv', buffer: Buffer.from('件名,期限日,棚番\r\n棚卸し,2027-01-20,A-3\r\n') });
  await expect(root(page)).toContainText('「棚番」の列は取り込みません');
});
