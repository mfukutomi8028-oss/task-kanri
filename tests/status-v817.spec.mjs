import { test, expect } from '@playwright/test';

// 稼働状況のページ。つながるものとつながらないものを分けて伝え、お知らせを文字のまま出す。
const shot = async (page, name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png`, fullPage: true }); };
const incident = { id: 'a', title: '添付が<b>開けません', body: '原因を調べています。\n会話は使えます。', state: 'checking', started_at: '2027-01-08T01:00:00Z', updated_at: '2027-01-08T02:00:00Z' };
async function open(page, { database = 200, incidents = [], width = 1366 } = {}) {
  const state = { database }, headers = { 'access-control-allow-origin': '*' };
  await page.route('https://identitytoolkit.googleapis.com/**', route => route.fulfill({ json: {}, headers }));
  await page.route(/firebasedatabase\.app|firebaseio\.com/, route => route.fulfill({ status: state.database, json: null, headers }));
  await page.route(/supabase\.co/, route => { expect(route.request().method()).toBe('GET'); expect(route.request().headers().authorization).toBeUndefined(); return route.fulfill({ json: { status: 'ok', incidents }, headers }); });
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/status.html');
  return state;
}
const summary = page => page.locator('#statusSummary');

for (const width of [1366, 390]) test(`${width}px：すべて使えるときと、紹介ページからの入口`, async ({ page }) => {
  await open(page, { width });
  await expect(summary(page)).toHaveText('すべて使えます。'); await expect(page.locator('[data-state="ok"]')).toHaveCount(4);
  await expect(page.locator('#statusIncidents')).toContainText('お知らせはありません'); await shot(page, `v817-status-${width}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/about.html'); await shot(page, `v817-about-${width}`);
  await expect(page.getByRole('link', { name: '見本の企業を試す' })).toHaveAttribute('href', './?demo=1');
  await page.getByRole('link', { name: '稼働状況' }).click(); await expect(page).toHaveURL(/status\.html$/);
});

test('つながらない保存先を名前で伝え、直ったら確かめ直せる', async ({ page }) => {
  const state = await open(page, { database: 503 });
  await expect(summary(page)).toHaveText('タスク・予定・文書につながりません。'); await expect(page.locator('[data-state="stop"]')).toHaveCount(1);
  state.database = 200; await page.getByRole('button', { name: 'もう一度確かめる' }).click();
  await expect(summary(page)).toHaveText('すべて使えます。');
});

test('お知らせは状態と更新の時刻を付け、書いた文字のまま出す', async ({ page }) => {
  await open(page, { incidents: [incident] });
  await expect(summary(page)).toHaveText('不具合に対応しています。');
  await expect(page.locator('.incident h3')).toHaveText('確認中：添付が<b>開けません'); await expect(page.locator('.incident')).toContainText('に更新'); await shot(page, 'v817-status-incident');
});
