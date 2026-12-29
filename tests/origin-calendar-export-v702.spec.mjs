import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// 予定表への書き出しを、端末内だけの合成データで確認する。
const ROOM = 'test-calendar-export';
async function open(page, width = 1366) {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.install({ time: new Date('2027-01-15T10:00:00') });
  await page.addInitScript(room => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    const item = (id, title, startAt, endAt, assignee) => ({ id, title, startAt, endAt, assignee, location: '会議室', memo: '合成のメモ', category: 'PC', createdAt: 1, updatedAt: 1, revision: 1 });
    localStorage.setItem('systemTaskRoomId', room);
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem(`system-task-users:${room}`, JSON.stringify(['田中', '佐藤']));
    localStorage.setItem(`system-task-schedules:${room}`, JSON.stringify([item('s1', '合成の打ち合わせ', '2027-01-16T09:30', '2027-01-16T10:00', '田中'), item('s2', '佐藤の外出', '2027-01-17T09:30', '2027-01-17T10:00', '佐藤')]));
    localStorage.removeItem('workBoardFallbackDisplay');
  }, ROOM);
  await page.goto(`/?room=${ROOM}`);
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, send = values => { const { roomId, currentUser } = bridge.readSnapshot(); return bridge.dispatch({ ownerRoom: roomId, ownerUser: currentUser, ...values }); };
    const project = await send({ type: 'project.save', values: { name: '端末の入れ替え', color: 'teal' } });
    for (const [title, dueDate, projectId] of [['納品', '2027-01-20', project.id], ['別の仕事', '2027-01-21', '']]) {
      const made = await send({ type: 'task.create', revision: 0, title, status: '未着手', assignee: '田中', category: 'PC', priority: '中', description: '', requester: '', tags: '', checklist: '', checklistDone: [], dueDate, dueTime: '', pinned: false, projectId });
      if (!made.ok) throw new Error(made.error);
    }
  });
  return page.locator('#modernOriginRoot');
}
async function save(page, dialog) {
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: '保存する' }).click()]);
  return { name: file.suggestedFilename(), text: (await readFile(await file.path(), 'utf8')).replace(/\r\n /g, '') };
}

for (const width of [1366, 390]) test(`${width}px：予定の画面から、期間と種類を選んで保存する`, async ({ page }) => {
  const root = await open(page, width);
  await root.locator('[data-route="calendar"]').filter({ visible: true }).first().click();
  const button = root.getByRole('button', { name: '予定表へ書き出す' });
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/cal-page-${width}.png` });
  await button.click();
  const dialog = root.locator('#originCalendarExport');
  await expect(dialog.getByRole('status')).toHaveText('書き出すもの：予定 1件、タスクの期限 2件、マイルストーン 0件');
  await dialog.getByText('ほかの人の分も含める').click();
  await expect(dialog.getByRole('status')).toContainText('予定 2件');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/cal-${width}.png` });
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await dialog.getByLabel('予定', { exact: true }).uncheck();
  await dialog.getByLabel('タスクの期限').uncheck();
  await dialog.getByRole('button', { name: '保存する' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('書き出すものがありません。期間か種類を変えてください。');
  await dialog.getByLabel('予定', { exact: true }).check();
  const { name, text } = await save(page, dialog);
  expect(name).toBe('Matoria_予定表_2027-01-15.ics');
  expect(text).toContain('SUMMARY:合成の打ち合わせ'); expect(text).toContain('SUMMARY:佐藤の外出');
  expect(text).not.toContain('合成のメモ');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
});

test('ガントチャートからは、そのプロジェクトの期限だけを書き出す', async ({ page }) => {
  const root = await open(page);
  await root.locator('.side-list [data-action="project-open"]').filter({ hasText: '端末の入れ替え' }).click();
  await root.locator('[data-action="project-tab"][data-value="tasks"]').click();
  await root.locator('[data-action="project-layout"][data-value="gantt"]').click();
  await root.locator('[data-action="gantt-calendar"]').click();
  const dialog = root.locator('#originCalendarExport');
  await expect(dialog).toContainText('「端末の入れ替え」の期限を');
  await expect(dialog.getByLabel('予定', { exact: true })).toHaveCount(0);
  const { text } = await save(page, dialog);
  expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  expect(text).toContain('SUMMARY:期限：納品'); expect(text).toContain('DTSTART;VALUE=DATE:20270120');
});
