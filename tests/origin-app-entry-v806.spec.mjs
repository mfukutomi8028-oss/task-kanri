import { test, expect } from '@playwright/test';

// 「共有」・長押し・アイコンの未読数を、端末内だけの合成データで確認する。
async function prepare(page, { app = true, width = 390 } = {}) {
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(app => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-entry');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-entry', JSON.stringify(['田中', '佐藤']));
    localStorage.removeItem('workBoardFallbackDisplay');
    window.__badge = [];
    navigator.setAppBadge = async count => { window.__badge.push(count); };
    navigator.clearAppBadge = async () => { window.__badge.push(0); };
    const original = window.matchMedia.bind(window);
    if (app) window.matchMedia = query => query === '(display-mode: standalone)' ? { matches: true, addEventListener() {}, addListener() {} } : original(query);
  }, app);
  return page.locator('#modernOriginRoot');
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
async function open(page, path = '/?room=test-entry') { await page.goto(path); await ready(page); }
const share = (page, fields) => page.evaluate(fields => {
  const form = document.createElement('form'); form.method = 'POST'; form.enctype = 'multipart/form-data'; form.action = './share';
  for (const [name, value] of Object.entries(fields)) { const input = document.createElement('input'); input.name = name; input.value = value; form.append(input); }
  document.body.append(form); form.submit();
}, fields);

test('共有した内容の入った登録画面が開き、読み込み直しても2回は出ない', async ({ page }) => {
  const root = await prepare(page), posted = [];
  await open(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  page.on('request', request => { if (request.method() === 'POST') posted.push(request.url()); });
  await share(page, { title: '点検のお知らせ', text: '日程の確認', url: 'https://example.com/a' });
  const form = root.locator('#editForm');
  await expect(form.locator('[name="title"]')).toHaveValue('点検のお知らせ');
  await expect(form).toContainText('https://example.com/a');
  expect(page.url(), '内容をアドレスに残さない').not.toContain('example.com');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/share.png` });
  expect(await page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.length), '保存は自分で押す').toBe(0);
  await page.reload(); await ready(page);
  await page.waitForTimeout(800);
  await expect(form.locator('[name="title"]')).toHaveCount(0);
  expect(await page.evaluate(() => caches.has('matomia-share'))).toBe(false);
});

test('古い共有は使わず、ふつうのブラウザでは受け取りの仕組みを入れない', async ({ page }) => {
  const root = await prepare(page, { app: false });
  await open(page);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  await page.evaluate(async () => (await caches.open('matomia-share')).put('shared', new Response(JSON.stringify({ title: '古い', at: Date.now() - 25 * 60 * 60 * 1000 }))));
  await page.reload(); await ready(page);
  await page.waitForTimeout(800);
  await expect(root.locator('#editForm [name="title"]')).toHaveCount(0);
});

for (const [start, check] of [['task', root => expect(root.locator('#editForm [name="title"]')).toBeVisible()], ['search', root => expect(root.locator('#originSearchInput')).toBeFocused()], ['today', root => expect(root.locator('.nav-item.active, [aria-current="page"]').first()).toContainText('今日')]])
  test(`長押しの「${start}」から、その画面が開く`, async ({ page }) => {
    const root = await prepare(page);
    await open(page, `/?room=test-entry&start=${start}`);
    await check(root);
    await expect.poll(() => page.url()).not.toContain('start=');
  });

test('アイコンの未読数は、届くと増え、既読にすると消える', async ({ page }) => {
  await prepare(page);
  await open(page);
  await page.evaluate(() => window.WorkBoardWorkflowV152.writeInboxEvent('田中', 'a', { taskId: 't', type: 'assign', title: '担当になりました', body: '確認', actor: '佐藤', createdAt: Date.now() }));
  await expect.poll(() => page.evaluate(() => window.__badge.at(-1))).toBe(1);
  await page.evaluate(() => window.WorkBoardWorkflowV152.markAllInboxRead('田中'));
  await expect.poll(() => page.evaluate(() => window.__badge.at(-1))).toBe(0);
});

test('追加したアプリの設定に、共有先と長押しの項目がある', async ({ request }) => {
  const manifest = await (await request.get('/app.webmanifest')).json();
  expect(manifest.share_target).toMatchObject({ action: './share', method: 'POST', params: { title: 'title', text: 'text', url: 'url' } });
  expect(manifest.shortcuts.map(item => item.name)).toEqual(['タスクを登録', '今日', '検索']);
});
