import { test, expect } from '@playwright/test';

// 前提タスクの線と、日程の連動を、端末内だけの合成データで確認する。
const later = (date, days) => new Date(Date.parse(date) + days * 864e5).toISOString().slice(0, 10);
async function open(page, { width = 1366, height = 900, links = { 設定: ['納品'], 立会い: ['設定'] } } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-links');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-links', JSON.stringify(['田中']));
  });
  await page.goto('/?room=test-links');
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  await page.evaluate(async wanted => {
    const bridge = window.WorkBoardPaletteBridge, day = 864e5;
    const send = values => { const { roomId, currentUser } = bridge.readSnapshot(); return bridge.dispatch({ ownerRoom: roomId, ownerUser: currentUser, ...values }); };
    const at = days => new Date(Date.parse(bridge.readSnapshot().today) + days * day).toISOString().slice(0, 10), ids = {};
    const project = await send({ type: 'project.save', values: { name: '端末の入れ替え', color: 'teal' } });
    for (const [title, start, due, parent] of [['納品', 0, 2], ['設定', 3, 5], ['立会い', 6, 7], ['別の作業', 1, 4], ['梱包', 1, 2, '納品']]) {
      const made = await send({ type: 'task.create', revision: 0, title, status: '未着手', assignee: '田中', category: 'PC', priority: '中', description: '', requester: '', tags: '', checklist: '', checklistDone: [],
        dueDate: at(due), dueTime: '', pinned: false, projectId: project.id, parentId: ids[parent] || '' });
      if (!made.ok) throw new Error(JSON.stringify(made));
      ids[title] = made.id;
      await send({ type: 'task.plan', items: [{ id: made.id, revision: bridge.readSnapshot().tasks.find(task => task.id === made.id).revision, patch: { startDate: at(start), dueDate: at(due) } }] });
    }
    for (const [title, before] of Object.entries(wanted)) await window.WorkBoardWorkflowV152.writeDependencies(ids[title], before.map(name => ids[name]), []);
  }, links);
  const root = page.locator('#modernOriginRoot');
  if (await root.locator('#sideToggle').isVisible()) await root.locator('#sideToggle').click();
  await root.locator('.side-list [data-action="project-open"]').filter({ hasText: '端末の入れ替え' }).click();
  await root.locator('[data-action="project-tab"][data-value="tasks"]').click();
  await root.locator('[data-action="project-layout"][data-value="gantt"]').click();
  return root;
}
const task = (page, title) => page.evaluate(name => {
  const found = window.WorkBoardPaletteBridge.readSnapshot().tasks.find(item => item.title === name);
  return { id: found.id, due: found.dueDate, start: window.WorkBoardOriginStartBridge.readSnapshot()[found.id]?.date || '', revision: found.revision, before: window.WorkBoardWorkflowV152.depIds(found.id) };
}, title);
const all = async page => Object.fromEntries(await Promise.all(['納品', '設定', '立会い', '別の作業', '梱包'].map(async title => [title, await task(page, title)])));
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up();
}
// 描き直しの直後は端のつまみが一瞬消えるので、見えてから位置を測る。
const middle = async locator => { await expect(locator).toBeVisible(); const box = await locator.boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };

for (const width of [1366, 390]) test(`${width}px：線は棒の端から次の棒へ引かれ、選んだタスクの前後だけ濃くなる`, async ({ page }) => {
  const root = await open(page, { width }), tasks = await all(page), lines = root.locator('.gantt-links path');
  await expect(lines).toHaveCount(2);
  const first = root.locator(`.gantt-links path[data-to="${tasks['設定'].id}"]`);
  // 折れ線の始めと終わり（矢じりの分を戻した位置）を、画面上の座標で比べる。
  const line = await first.evaluate(path => { const box = path.ownerSVGElement.getBoundingClientRect(), at = path.getPointAtLength(0), [, x] = path.getAttribute('d').match(/H([\d.]+) m/); return { x: box.x + at.x, y: box.y + at.y, end: box.x + Number(x) }; });
  const from = await root.locator(`[data-bar="${tasks['納品'].id}"]`).boundingBox(), to = await root.locator(`[data-bar="${tasks['設定'].id}"]`).boundingBox();
  expect(Math.abs(line.x - (from.x + from.width))).toBeLessThan(2);
  expect(Math.abs(line.y - (from.y + from.height / 2))).toBeLessThan(2);
  expect(Math.abs(line.end - to.x)).toBeLessThan(2);
  await root.locator(`[data-bar="${tasks['納品'].id}"]`).focus();
  await expect(root.locator('.gantt-links path.is-near')).toHaveCount(1);
  await root.locator(`[data-bar="${tasks['設定'].id}"]`).focus();
  await expect(root.locator('.gantt-links path.is-near')).toHaveCount(2);
  await expect(root.locator(`[data-bar="${tasks['設定'].id}"]`)).toHaveAccessibleName(/前提：納品/);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/links-${width}.png` });
});

test('棒の端から引いて結べ、輪になる結び方は断る', async ({ page }) => {
  const root = await open(page), tasks = await all(page);
  const bar = title => root.locator(`[data-bar="${tasks[title].id}"]`);
  await bar('立会い').hover();
  await drag(page, await middle(bar('立会い').locator('.gantt-link')), await middle(bar('別の作業')));
  await expect(root.locator('.gantt-links path')).toHaveCount(3);
  expect((await task(page, '別の作業')).before).toEqual([tasks['立会い'].id]);
  // 「別の作業」は「立会い」より先に始まる予定なので点線になる
  await expect(root.locator('.gantt-links path.is-over')).toHaveCount(1);
  await bar('別の作業').hover();
  await drag(page, await middle(bar('別の作業').locator('.gantt-link')), await middle(bar('納品')));
  await expect(root.locator('#originToast')).toContainText('結べません');
  expect((await task(page, '納品')).before).toEqual([]);
  // 引いても、日程とタスクの内容は変わらず、詳細も開かない
  expect((await task(page, '立会い')).revision).toBe(tasks['立会い'].revision);
  await expect(root.locator('#sheet')).toBeHidden();
});

test('前のタスクを延ばすと、対象と日付を見せてから、後ろもまとめてずらす', async ({ page }) => {
  const root = await open(page), before = await all(page), bar = root.locator(`[data-bar="${before['設定'].id}"]`);
  const extend = async (locator, days) => { await locator.focus(); for (let i = 0; i < Math.abs(days); i += 1) await page.keyboard.press(days > 0 ? 'Shift+ArrowRight' : 'Shift+ArrowLeft'); await page.keyboard.press('Enter'); };
  await extend(bar, 2);
  const ask = root.locator('.gantt-ask');
  await expect(ask).toContainText('このタスクが終わるのを待つタスクが1件あります');
  await expect(ask.locator('.shift-list li')).toHaveCount(1);
  await expect(ask.locator('.shift-list li')).toContainText('立会い');
  expect((await task(page, '設定')).due, '答えるまでは保存しない').toBe(before['設定'].due);
  await ask.getByRole('button', { name: 'やめる' }).click();
  expect((await task(page, '設定')).due).toBe(before['設定'].due);
  await extend(bar, 2);
  await ask.getByRole('button', { name: '後ろも一緒に動かす' }).click();
  await expect.poll(async () => (await task(page, '設定')).due).toBe(later(before['設定'].due, 2));
  const after = await all(page);
  expect([after['設定'].start, after['立会い'].start, after['立会い'].due]).toEqual([before['設定'].start, later(before['立会い'].start, 2), later(before['立会い'].due, 2)]);
  expect(after['別の作業']).toEqual(before['別の作業']);
  // 早く終わるときは尋ねない
  await extend(bar, -1);
  await expect.poll(async () => (await task(page, '設定')).due).toBe(later(before['設定'].due, 1));
  await expect(ask).toHaveCount(0);
});

test('子と後ろの両方があるときは、どこまで一緒に動かすかを選べる', async ({ page }) => {
  const root = await open(page), before = await all(page), bar = root.locator(`[data-bar="${before['納品'].id}"]`), ask = root.locator('.gantt-ask');
  await bar.focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
  await expect(ask.locator('.shift-list li')).toHaveText([/^子 梱包/, /^後ろ 設定/, /^後ろ 立会い/]);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/links-ask.png` });
  await ask.getByRole('button', { name: '子だけ一緒に動かす' }).click();
  await expect.poll(async () => (await task(page, '梱包')).due).toBe(later(before['梱包'].due, 1));
  expect((await task(page, '設定')).due).toBe(before['設定'].due);
});

test('詳細で期限を延ばしたときも、後ろをずらすか尋ねる', async ({ page }) => {
  const root = await open(page), before = await all(page);
  await root.locator(`.gantt-name [data-id="${before['設定'].id}"][data-action="open"]`).click();
  await root.locator('#originWorkflow summary').click();
  await expect(root.locator('#originWorkflow')).toContainText('このタスクを待っているタスク');
  if (process.env.SHOT) await root.locator('#originWorkflow').screenshot({ path: `${process.env.SHOT}/links-detail.png` });
  const send = days => page.evaluate(async ([id, due]) => {
    const root = document.querySelector('#modernOriginRoot').shadowRoot, form = root.querySelector('#editForm');
    form.elements.due.value = due; form.elements.due.dispatchEvent(new Event('input', { bubbles: true })); form.elements.due.dispatchEvent(new Event('change', { bubbles: true }));
  }, [before['設定'].id, later(before['設定'].due, days)]);
  await root.locator('#sheet [data-action="edit"]').first().click();
  await send(3);
  await root.locator('#sheet .primary-button').filter({ hasText: '保存' }).last().click();
  const dialog = root.locator('#originShiftAsk');
  await expect(dialog).toContainText('立会い');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/links-dialog.png` });
  await dialog.getByRole('button', { name: '1件をずらす' }).click();
  await expect.poll(async () => (await task(page, '立会い')).due).toBe(later(before['立会い'].due, 3));
  await expect(dialog).toHaveCount(0);
});

const shiftAll = (page, moves) => page.evaluate(async list => {
  const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser, today } = bridge.readSnapshot(), at = days => new Date(Date.parse(today) + days * 864e5).toISOString().slice(0, 10);
  const items = Object.entries(list).map(([title, [start, due]]) => { const task = bridge.readSnapshot().tasks.find(item => item.title === title); return { id: task.id, revision: task.revision, patch: { startDate: at(start), dueDate: at(due) } }; });
  await bridge.dispatch({ type: 'task.plan', items, ownerRoom: roomId, ownerUser: currentUser });
}, moves);

for (const width of [1366, 390]) test(`${width}px：注意の印を言葉で示し、まとまりごとの件数と、注意だけの表示がある`, async ({ page }) => {
  const root = await open(page, { width });
  await expect(root.locator('.gantt-notes')).toContainText('注意の必要なタスクはありません');
  await shiftAll(page, { 納品: [-9, -2], 設定: [-1, 5], 別の作業: [2, 4] });
  await expect(root.locator('.gantt-notes')).toContainText('注意 2件');
  await expect(root.locator('.gantt-notes')).toContainText('期限超過 1・開始遅れ');
  await expect(root.locator('.gantt-alerts')).toHaveText('注意 2');
  await expect(root.locator('.gantt-row').filter({ hasText: '設定' }).locator('.gantt-mark').last()).toHaveText('前提が未完了');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/marks-${width}.png` });
  await root.locator('[data-action="gantt-alert"]').click();
  await expect(root.locator('.gantt-task')).toHaveCount(2);
  await expect(root.locator('[data-action="gantt-alert"]')).toBeFocused();
  await root.locator('[data-action="gantt-alert"]').click();
  await expect(root.locator('.gantt-task')).toHaveCount(5);
  if (width < 700) expect(await root.locator('.gantt-notes').evaluate(box => box.scrollWidth <= box.clientWidth)).toBe(true);
});

test('見えている期間から始めて、A3・A4の横向きで印刷できる', async ({ page }) => {
  const root = await open(page);
  await page.evaluate(() => { const real = window.WorkBoardPrintSheet; window.WorkBoardPrintSheet = { print: value => { window.printed = value; }, real }; });
  await root.locator('[data-action="gantt-print"]').click();
  const dialog = root.locator('#originGanttPrint');
  await expect(dialog).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/print-dialog.png` });
  await dialog.locator('select').selectOption('A3');
  await dialog.getByRole('button', { name: '印刷する' }).click();
  await expect(dialog).toHaveCount(0);
  const printed = await page.evaluate(() => window.printed);
  expect(printed.style).toContain('size:A3 landscape');
  for (const word of ['端末の入れ替え　ガントチャート', '納品', '立会い', '／5件／']) expect(printed.body).toContain(word);
  // 重なるタスクの無い期間では、印刷せずに知らせる
  await root.locator('[data-action="gantt-print"]').click();
  await dialog.locator('form').evaluate(form => { form.elements.from.value = '2020-01-01'; form.elements.to.value = '2020-02-01'; });
  await dialog.getByRole('button', { name: '印刷する' }).click();
  await expect(dialog.locator('[role=alert]')).toContainText('この期間に重なるタスクがありません');
  if (process.env.SHOT) {
    const paper = await page.context().newPage();
    await paper.setContent(`<!doctype html><html lang="ja"><meta charset="utf-8"><style>${printed.style}</style>${printed.body}</html>`);
    await paper.pdf({ path: `${process.env.SHOT}/gantt.pdf`, preferCSSPageSize: true });
  }
});
