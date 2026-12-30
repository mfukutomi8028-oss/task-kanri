// 画面の行き先。幅770px以下では、業務メモと「その他」は下のタブの「メニュー」から開く。
// 幅を渡さないときは、いまの画面の幅で選ぶ。
export async function openRoute(root, width, route) {
  width ||= (root.viewportSize?.() || root.page().viewportSize()).width;
  if (width > 770) return root.locator(`#desktopNav [data-route="${route}"]`).click();
  if (!['notes', 'tools'].includes(route)) return root.locator(`#mobileNav [data-route="${route}"]`).click();
  await root.locator('#sideToggle').click();
  await root.locator(route === 'notes' ? '.phone-menu [data-memo-nav-mode="business"]' : '.phone-menu [data-route="tools"]').click();
}

// 設定は、広い画面では右上のボタン、幅770px以下では「メニュー」から開く。
export async function openSettings(root) {
  const toggle = root.locator('#originSettingsToggle');
  // 開いた直後はまだ見えないことがあるので、見えるかではなく、置かれているかで分ける。
  if (await toggle.evaluate(node => getComputedStyle(node).display !== 'none')) return toggle.click();
  await root.locator('#sideToggle').click();
  await root.locator('.phone-menu button', { hasText: '設定' }).click();
}
