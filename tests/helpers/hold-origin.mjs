// 画面（Origin）の読み込みだけを止め、データの窓口へ合成の相手を差し込んでから動かす。
// Originは起動時に窓口をつかむため、差し込みはその前に済ませる必要がある。
export async function holdOrigin(page) {
  let release;
  const released = new Promise(resolve => { release = resolve; });
  await page.route('**/origin-modern-v372.js?v=*', async route => { await released; await route.continue(); }, { times: 1 });
  return {
    // Originの1つ前までの部品がそろい、窓口が使えるようになるのを待つ。
    ready: () => page.waitForFunction(() => Boolean(window.WorkBoardPaletteBridge)
      && document.querySelector('script[data-workboard-stable="origin-modern-v372.js"]'), undefined, { timeout: 30000 }),
    release
  };
}
