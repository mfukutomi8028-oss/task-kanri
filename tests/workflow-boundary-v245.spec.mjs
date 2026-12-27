import { test, expect } from '@playwright/test';
import { useLocalMode } from './helpers/local-mode.mjs';

async function boot(page) {
  await page.setViewportSize({ width: 1366, height: 900 });
  await useLocalMode(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30_000 });
}

test('Ver.245 product: normal runtime uses the v152 conflict-protected reminder writer', async ({ page }) => {
  await boot(page);
  const state = await page.evaluate(async () => ({
    release: Number(window.WORK_BOARD_RELEASE?.version || 0),
    has150: Boolean(window.WorkBoardWorkflowV150),
    has152: Boolean(window.WorkBoardWorkflowV152),
    sameWriter: window.WorkBoardWorkflowV150?.writeReminder === window.WorkBoardWorkflowV152?.writeReminder,
    hasSharedWriter: Boolean(window.WorkBoardReminderPersistenceV541),
    writerSource: String(window.WorkBoardWorkflowV152?.writeReminder || ''),
    sharedSource: await fetch('workspace-reminder-v541.js').then(r => r.text())
  }));

  expect(state.release).toBeGreaterThanOrEqual(245);
  expect(state.has150).toBe(true);
  expect(state.has152).toBe(true);
  expect(state.sameWriter).toBe(true);
  expect(state.hasSharedWriter).toBe(true);
  expect(state.writerSource).toContain('expectedReminder');
  expect(state.writerSource).toContain('reminderPersistence.write(');
  expect(state.writerSource).toContain('arguments.length >= 4');
  expect(state.sharedSource).toContain('runTransaction(target, current =>');
  expect(state.sharedSource).toContain('sameReminderValue(current, expected)');
  expect(state.sharedSource).toContain('conflict: true');
  expect(state.sharedSource).toContain("'/personal/' + ownerUid + '/reminders/'");
  expect(state.sharedSource).toContain('applyLocally: false');
  expect(state.sharedSource).not.toContain('r.set(target,next)');
  expect(state.sharedSource).not.toContain('r.get(target)');
});
