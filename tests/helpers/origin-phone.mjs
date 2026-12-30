// スマホの画面の操作。広い画面と同じ検査を、スマホの操作の順番で行う。
import { expect } from '@playwright/test';

// 1件を選ぶ。スマホでは、最初の1件は「…」から選び、続きは行の印で選ぶ。
export async function pickTask(root, id) {
  const box = root.locator(`.origin-task-collection [data-action="bulk-toggle"][data-id="${id}"]`);
  if (await box.count()) {
    await box.evaluate(node => { node.focus({ preventScroll: true }); node.checked = true; node.dispatchEvent(new Event('change', { bubbles: true })); });
  } else {
    await root.locator(`.origin-task-collection .phone-more[data-id="${id}"]`).click();
    await root.locator('#phoneSheet [data-phone-select]').click();
  }
  await expect(box).toBeChecked();
  return box;
}

// 記録を編集する。スマホでは、開いてから「編集する」を押す。
export async function editRecord(root, name) {
  await root.locator('#workspace [data-action="open"], #workspace .memo-card').filter({ hasText: name }).first().click();
  await root.locator('#sheet [data-action="edit"]').first().click();
}

// 行の「…」を押して、その1件でできることの一覧を出す。
export async function openMenu(root, name) {
  await root.getByRole('button', { name: `${name}の操作`, exact: true }).first().click();
  await expect(root.locator('#phoneSheet')).toBeVisible();
}

// 状態を変える。スマホでは「…」の一覧にある状態を押す。
export async function setStatus(root, id, status) {
  await root.locator(`.origin-task-collection .phone-more[data-id="${id}"]`).click();
  await root.locator('#phoneSheet').getByRole('button', { name: status, exact: true }).click();
  await expect(root.locator('#phoneSheet')).toBeHidden();
}

// スマホのタスクの作成・編集では、開始日、プロジェクト、テンプレートなどは「くわしく入力」の中にある。
export async function openMoreFields(form) {
  const more = form.locator('.phone-extra');
  if (await more.count() && await more.getAttribute('open') === null) await more.locator(':scope > summary').click();
}

// タスクの検索欄を出す。スマホでは虫めがねの中にあり、広い画面ではいつも見えている。
export async function openTaskSearch(root) {
  const query = root.locator('#originTaskQuery');
  await query.waitFor({ state: 'attached' });
  if (!await query.isVisible()) await root.locator('[data-action="task-search-toggle"]').click();
  await expect(query).toBeVisible();
  return query;
}
