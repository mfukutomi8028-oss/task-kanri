// Ver.720: 読み上げの情報と色の濃さ。主な画面に「重大」「深刻」な問題と、見出しの順番の飛びが無いこと。
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';

// 「表示の文字と読み上げ名のずれ」は、日付の補足など意図した言い換えが多いため、この検査の対象から外している。
const ROOM = 'accessibility-v720', axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

for (const [width, theme] of [[1366, 'light'], [1366, 'dark'], [390, 'light']]) {
  test(`主な画面は読み上げと色の検査に合格する（幅${width}・${theme}）`, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
      ? route.continue() : route.abort('blockedbyclient'));
    await page.addInitScript(room => {
      Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
      localStorage.setItem('systemTaskUser', '福冨');
      localStorage.setItem('systemTaskRoomId', room);
      localStorage.removeItem('workBoardFallbackDisplay');
    }, ROOM);
    await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true
      && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30000 });
    await page.evaluate(async () => {
      const bridge = window.WorkBoardPaletteBridge, s = bridge.readSnapshot(), owner = { ownerRoom: s.roomId, ownerUser: s.currentUser, revision: 0 };
      const day = new Date().toLocaleDateString('sv-SE'), common = { assignee: s.currentUser, category: s.categories[0] };
      for (const command of [
        { type: 'task.create', title: '電話機の交換', status: '未着手', priority: '高', description: '手順を確認する', requester: '', tags: '保守', checklist: '台数を数える', checklistDone: [false], dueDate: day, dueTime: '', pinned: false, ...common },
        { type: 'todo.create', text: '配線の確認', memo: '' },
        { type: 'schedule.create', id: '', values: { title: '打ち合わせ', startAt: `${day}T10:00`, endAt: `${day}T11:00`, relatedTaskId: '', location: '', memo: '', ...common } }
      ]) { const result = await bridge.dispatch({ ...owner, ...command }); if (!result?.ok) throw new Error(command.type); }
    });
    const root = page.locator('#modernOriginRoot');
    if (await root.getAttribute('data-theme') !== theme) await root.locator('#themeBtn').evaluate(button => button.click());
    await page.addScriptTag({ path: axe });
    const check = async name => {
      await page.waitForTimeout(400);
      const found = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'], rules: { 'label-content-name-mismatch': { enabled: false } } })).violations
        .filter(item => ['critical', 'serious'].includes(item.impact) || item.id === 'heading-order')
        .map(item => `${item.id}: ${item.nodes.slice(0, 3).map(node => `${node.target.flat().join(' ')} ${node.failureSummary}`).join(' / ')}`));
      expect.soft(found, name).toEqual([]);
    };
    const nav = width > 770 ? '#desktopNav' : '#mobileNav';
    for (const name of ['today', 'todos', 'calendar', 'notes', 'tools', 'tasks']) {
      await root.locator(`${nav} [data-route="${name}"]`).click();
      await check(name);
    }
    await root.locator('#workspace .item-name').first().click();
    await check('detail');
    await root.locator('#sheet [data-action="edit"]').first().click();
    await check('edit');
  });
}
