import { openSettings } from './helpers/origin-nav.mjs';
import { test, expect } from '@playwright/test';
import { login, putDb, resetBoard, serveFirebaseSdk, sharedPath } from './helpers/board-login.mjs';
import { createPushServer } from './helpers/board-push-server.mjs';

// 閉じていても届くお知らせを、本番と同じ保存規則・サーバーの処理・表示の部品で確認する。届け先の発行だけは合成のもの。
const PROJECT = 'demo-task-kanri', ROOM = 'test-push-v701';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app|supabase\.co|googleapis\.com\/fcm)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
// 既定の軽い版のChromiumは、許可しても通知が必ず「拒否」になる。通知を扱える通常版で試す。
test.use({ channel: 'chromium', storageState: { cookies: [], origins: [] } });

let server;
const local = ms => { const date = new Date(ms - new Date().getTimezoneOffset() * 60000); return date.toISOString().slice(0, 16); };
test.beforeEach(async () => {
  server = createPushServer();
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集'], categories: ['PC'], taskSeq: 1 },
    tasks: { t1: { id: 't1', title: '台数を確認する', number: 1, status: '未対応', assignee: '管理', priority: '中', category: 'PC', revision: 1, createdAt: 1, updatedAt: 1 } },
    schedules: { s1: { id: 's1', title: '合成の打ち合わせ', startAt: local(Date.now() + 3 * 3600000), endAt: local(Date.now() + 4 * 3600000), assignee: '', createdAt: 1, updatedAt: 1 } } });
});

async function openBoard(page, name, { keep = true, query = '' } = {}) {
  await page.context().grantPermissions(['notifications']);
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
    // 届け先の発行だけは、配信サービスの代わりに画面の中で行う。
    const KEY = 'synthetic-push', b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    const wrap = value => value && { endpoint: value.endpoint, options: { applicationServerKey: Uint8Array.from(value.key).buffer }, toJSON: () => value, unsubscribe: async () => { localStorage.removeItem(KEY); return true; } };
    PushManager.prototype.getSubscription = async () => wrap(JSON.parse(localStorage.getItem(KEY) || 'null'));
    PushManager.prototype.subscribe = async ({ applicationServerKey }) => {
      const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      const value = { endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`, key: [...applicationServerKey], keys: { p256dh: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), auth: b64(crypto.getRandomValues(new Uint8Array(16))) } };
      localStorage.setItem(KEY, JSON.stringify(value));
      return wrap(value);
    };
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  await server.connect(page);
  await page.goto(`/?room=${ROOM}${query}`, { waitUntil: 'domcontentloaded' });
  if (keep) await page.locator('#boardSessionKeep').check();
  await login(page, name);
  await ready(page);
  return page.locator('#modernOriginRoot');
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online'
  && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
async function settings(root) {
  await openSettings(root);
  await root.locator('#originNoticeSettingsButton').click();
  return root.locator('#noticeSettingsDialog');
}
const actions = () => server.calls.map(call => call.action);
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
// 配信サービスから端末へ届いたときと同じ出来事を起こす。
async function deliver(page, message) {
  const cdp = await page.context().newCDPSession(page), seen = new Promise(resolve => cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => { const found = registrations.find(item => !item.isDeleted); if (found) resolve(found.registrationId); }));
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(page.url()).origin, registrationId: await seen, data: JSON.stringify(message) });
  await cdp.detach();
}
const shown = page => page.evaluate(async () => (await (await navigator.serviceWorker.getRegistration()).getNotifications()).map(({ title, body, tag, data }) => ({ title, body, tag, data })));

test('この端末で受け取るようにすると、相手のしたことと予定が届き、止めると届かない', async ({ page, browser }) => {
  const root = await openBoard(page, '管理'), dialog = await settings(root), box = dialog.locator('.notice-push');
  await expect(box.locator('.notice-push-state')).toContainText('開いている間だけ届きます');
  await box.getByRole('button', { name: 'この端末で受け取る' }).click();
  await expect(box).toContainText('閉じていても届きます');
  await shot(page, 'push-on');
  expect(server.devices).toHaveLength(1);
  await box.getByRole('button', { name: '試しに送る' }).click();
  await expect.poll(() => server.delivered.length).toBe(1);

  const other = await (await browser.newContext()).newPage();
  await openBoard(other, '編集', { keep: false });
  await other.evaluate(() => window.WorkBoardWorkflowV152.writeInboxEvent('管理', 'e1', { taskId: 't1', type: 'mention', title: '合成の件名', body: '本文', actor: '編集', createdAt: Date.now() }));
  await expect.poll(() => server.delivered.length).toBe(2);
  await other.evaluate(() => window.WorkBoardWorkflowV152.writeInboxEvent('管理', 'e2', { taskId: 't1', type: 'status', title: '合成の件名', body: '本文', actor: '編集', createdAt: Date.now() }));
  await expect.poll(() => server.jobs.size, { timeout: 15_000 }).toBe(1);
  expect(JSON.stringify(server.calls.filter(call => ['event', 'schedules'].includes(call.action)))).not.toMatch(/合成|本文|管理|編集/);
  expect(server.calls.filter(call => call.action === 'event')).toHaveLength(1);

  // 開き直しても続き、同じ予定は預け直さない。
  const synced = () => actions().filter(action => action === 'schedules').length;
  await expect.poll(synced, { message: '2台がそれぞれ1回ずつ預ける', timeout: 15_000 }).toBe(2);
  await page.reload(); await ready(page);
  await expect.poll(() => page.evaluate(() => window.WorkBoardPush.state())).toBe('on');
  await page.waitForTimeout(5000);
  expect(synced()).toBe(2);
  await settings(root);
  await box.getByRole('button', { name: 'この端末では止める' }).click();
  await expect(box.locator('.notice-push-state')).toContainText('開いている間だけ届きます');
  expect(server.devices).toHaveLength(0);
  await other.context().close();
});

test('届いたお知らせは件名を出さず、開いている画面が先に出していれば、その内容を残す', async ({ page }) => {
  const root = await openBoard(page, '管理'), dialog = await settings(root);
  await dialog.getByRole('button', { name: 'この端末で受け取る' }).click();
  await expect(dialog.locator('.notice-push')).toContainText('閉じていても届きます');
  // 登録した直後は、ブラウザの受け口がまだ整わず届かないことがある。同じ印なので、送り直しても1つしか出ない。
  await expect.poll(async () => { await deliver(page, { kind: 'assign', board: ROOM, item: 't1', tag: 'inbox:a' }); return shown(page); }).toEqual([{ title: 'Matoria', body: '担当になりました。', tag: 'inbox:a', data: { board: ROOM, kind: 'task', id: 't1', key: 'inbox:a' } }]);
  await page.evaluate(() => window.WorkBoardPush.show('予定：合成の打ち合わせ', { body: 'あと15分で始まります', tag: 's1:x' }, { key: 's1:x', kind: 'schedule', id: 's1' }));
  await expect.poll(async () => (await shown(page)).length).toBe(2);
  await deliver(page, { kind: 'schedule', board: ROOM, item: 's1', tag: 's1:x' });
  await page.waitForTimeout(500);
  const list = await shown(page);
  expect(list).toHaveLength(2);
  expect(list.find(item => item.tag === 's1:x').title).toBe('予定：合成の打ち合わせ');
  // 押したとき、開いている画面ではその項目が開く。
  await dialog.locator('footer [data-notice="close"]').click();
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'workboard:open-notice', kind: 'task', id: 't1', key: 'inbox:a' } })));
  await expect(root.locator('.sheet')).toContainText('台数を確認する');
});

test('確認リマインダーと、始まる直前に登録した予定は、画面を閉じていてもサーバーが送る', async ({ page }) => {
  const root = await openBoard(page, '管理'), dialog = await settings(root);
  await dialog.getByRole('button', { name: 'この端末で受け取る' }).click();
  await expect.poll(() => server.devices.length).toBe(1);
  await page.evaluate(() => window.WorkBoardWorkflowV152.writeReminder('t1', { at: Date.now() + 5000, note: '合成のメモ' }));
  const startAt = local(Date.now() + 5 * 60000);
  await putDb(`${sharedPath(ROOM)}/schedules/s2`, { id: 's2', title: '合成の急な予定', startAt, endAt: local(Date.now() + 3600000), assignee: '管理', createdAt: 1, updatedAt: 1 });
  await expect.poll(() => [...server.jobs.values()].filter(job => job.sendAt < Date.now() + 60000).length, { timeout: 15_000 }).toBe(2);
  expect(JSON.stringify(server.calls.filter(call => call.action === 'reminders'))).not.toMatch(/合成|管理/);
  await page.close();
  await expect.poll(async () => { await server.tick(); return server.delivered.length; }, { timeout: 20_000 }).toBe(2);
});

test('確認リマインダーのお知らせは、件名を出さず、そのタスクを開くための番号を持つ', async ({ page }) => {
  const root = await openBoard(page, '管理'), dialog = await settings(root);
  await dialog.getByRole('button', { name: 'この端末で受け取る' }).click();
  await expect(dialog.locator('.notice-push')).toContainText('閉じていても届きます');
  await expect.poll(async () => { await deliver(page, { kind: 'reminder', board: ROOM, item: 't1', tag: 'task:t1:5' }); return shown(page); })
    .toEqual([{ title: 'Matoria', body: '確認リマインダーの時刻です。', tag: 'task:t1:5', data: { board: ROOM, kind: 'task', id: 't1', key: 'task:t1:5' } }]);
});

test('通知から開いたときは、ログインの後でその予定が開き、アドレスには残らない', async ({ page }) => {
  const root = await openBoard(page, '管理', { query: '&open=schedule.s1' });
  await expect(root.locator('.sheet')).toContainText('合成の打ち合わせ');
  expect(new URL(page.url()).searchParams.has('open')).toBe(false);
});

test('ログアウトすると、この端末の届け先はサーバーにも端末にも残らない', async ({ page }) => {
  const root = await openBoard(page, '管理'), dialog = await settings(root);
  await dialog.getByRole('button', { name: 'この端末で受け取る' }).click();
  await expect.poll(() => server.devices.length).toBe(1);
  await page.evaluate(() => void window.WorkBoardSession.signOut());
  await expect(page.locator('#boardSessionEmail')).toBeVisible();
  expect(server.devices).toHaveLength(0);
  expect(await page.evaluate(() => [localStorage.getItem('workBoardPush'), localStorage.getItem('synthetic-push')])).toEqual([null, null]);
});

test('配信サービスにつながらないときは、理由と、Braveでの直し方を示す', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const root = await openBoard(page, '管理'), dialog = await settings(root), error = dialog.locator('.notice-push-error'), start = dialog.getByRole('button', { name: 'この端末で受け取る' });
  await page.evaluate(() => { PushManager.prototype.subscribe = async () => { throw new DOMException('Registration failed - push service error', 'AbortError'); }; });
  await start.click();
  await expect(error).toContainText('配信サービスにつながりませんでした');
  await page.evaluate(() => Object.defineProperty(navigator, 'brave', { configurable: true, value: {} }));
  await start.click();
  await expect(error).toContainText('brave://settings/privacy');
  await expect(error).toContainText('開き直してください');
  await expect(start).toBeEnabled();
  expect(server.devices).toHaveLength(0);
  await error.scrollIntoViewIfNeeded(); await shot(page, 'push-brave-390');
  expect(await dialog.locator('.origin-bulk-review-body').evaluate(body => body.scrollWidth - body.clientWidth)).toBe(0);
});

test('ブラウザを閉じるとログアウトする端末では、使えない理由を示す', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const root = await openBoard(page, '管理', { keep: false }), box = (await settings(root)).locator('.notice-push');
  await expect(box).toContainText('ログインしたままにする');
  await expect(box.getByRole('button')).toHaveCount(0);
  await box.scrollIntoViewIfNeeded(); await shot(page, 'push-keep-390');
  expect(await box.evaluate(node => { const body = node.closest('.origin-bulk-review-body'); return [body.scrollWidth - body.clientWidth, ...[...body.querySelectorAll('*')].filter(item => item.getBoundingClientRect().right > body.getBoundingClientRect().right).map(item => item.tagName + '.' + item.className)]; })).toEqual([0]);
});
