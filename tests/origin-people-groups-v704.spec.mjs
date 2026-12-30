import { openMoreFields } from './helpers/origin-phone.mjs';
import { openRoute } from './helpers/origin-nav.mjs';
import { test, expect } from '@playwright/test';

// お知らせの相手のグループを、端末内だけの合成データで確認する。
async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-groups');
    localStorage.setItem('systemTaskUser', '田中');
    if (!localStorage.getItem('system-task-users:test-groups')) localStorage.setItem('system-task-users:test-groups', JSON.stringify(['田中', '佐藤', '鈴木', '高橋']));
    localStorage.setItem('system-task-room-name:test-groups', 'システム課');
  });
  await page.goto('/?room=test-groups');
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  const root = page.locator('#modernOriginRoot');
  await openRoute(root,null,'tools');
  await root.locator('[data-action="tool-tab"][data-value="settings"]').click();
  return root;
}
async function make(root, name, members) {
  await root.locator('[data-action="group-edit"]:not([data-id])').click();
  const dialog = root.locator('#originGroupDialog');
  await dialog.locator('[name="name"]').fill(name);
  for (const member of members) await dialog.getByRole('checkbox', { name: member }).check();
  await dialog.getByRole('button', { name: '保存する' }).click();
  return dialog;
}
const snapshot = page => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot());

for (const width of [1366, 390]) test(`${width}px：グループを作り、相手をまとめて選ぶ`, async ({ page }) => {
  const root = await open(page, { width });
  await expect(await make(root, '外来', ['田中', '佐藤', '鈴木'])).toHaveCount(0);
  await expect(root.locator('.group-list')).toContainText('3人：田中、佐藤、鈴木');
  await expect(root.locator('[data-action="group-edit"]:not([data-id])')).toBeFocused();
  if (process.env.SHOT) await root.locator('[data-group="groups"]').screenshot({ path: `${process.env.SHOT}/g-list-${width}.png` });
  await root.locator('[data-action="group-edit"][data-id]').click();
  expect(await root.locator('#originGroupDialog').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/g-edit-${width}.png` });
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  expect((await snapshot(page)).peopleGroups[0]).toMatchObject({ name: '外来', members: ['田中', '佐藤', '鈴木'] });

  if (width < 771) { await root.locator('#createBtn').click(); await root.locator('#createMenu [data-kind="tasks"]').click(); await openMoreFields(root.locator('#editForm')); }
  else await root.locator('[data-action="new"]:visible').first().click();
  const picker = root.locator('.people-picker:visible'), everyone = picker.getByRole('button', { name: '全社の全員（3人）' }), group = picker.locator('[data-action="people-group"]:not([data-id="everyone"])'), chosen = () => picker.locator('[name="notify"]:checked').evaluateAll(boxes => boxes.map(box => box.value));
  await expect(group).toHaveText('外来（2人）'); // 自分は数えない
  await picker.getByRole('checkbox', { name: '佐藤' }).check();
  await picker.getByRole('checkbox', { name: '高橋' }).check();
  await group.click();
  expect((await chosen()).sort()).toEqual(['佐藤', '鈴木', '高橋'].sort());
  if (process.env.SHOT) { await picker.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOT}/g-pick-${width}.png` }); }
  await group.click();
  expect(await chosen()).toEqual(['高橋']);
  await everyone.click();
  expect((await chosen()).sort()).toEqual(['佐藤', '鈴木', '高橋'].sort());
  await everyone.click();
  expect(await chosen()).toEqual([]);
});

test('紛らわしい名前は断り、いなくなった人は自動で外れる', async ({ page }) => {
  const root = await open(page);
  for (const name of ['佐藤', 'システム課', '全員']) {
    const dialog = await make(root, name, ['鈴木']);
    await expect(dialog.locator('[role="alert"]')).toContainText('同じ名前は使えません');
    await page.keyboard.press('Escape');
  }
  const empty = await make(root, '委員会', []);
  await expect(empty.locator('[role="alert"]')).toContainText('1人以上');
  await page.keyboard.press('Escape');
  await make(root, '委員会', ['鈴木', '高橋']);
  const twice = await make(root, '委員会', ['佐藤']);
  await expect(twice.locator('[role="alert"]')).toContainText('同じ名前のグループ');
  await page.keyboard.press('Escape');
  // 担当者の候補には混ざらない
  expect((await snapshot(page)).assignees).not.toContain('委員会');
  await page.evaluate(() => localStorage.setItem('system-task-users:test-groups', JSON.stringify(['田中', '佐藤', '鈴木'])));
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  await openRoute(root,null,'tools');
  await root.locator('[data-action="tool-tab"][data-value="settings"]').click();
  await expect(root.locator('.group-list')).toContainText('1人：鈴木');
  await root.locator('[data-action="group-edit"][data-id]').click();
  await root.locator('[data-group-command="delete"]').click();
  await expect(root.locator('.group-list')).toHaveCount(0);
});
