// 画面（Origin）の読み込みだけを止め、データの窓口へ合成の相手を差し込んでから動かす。
// Originは起動時に窓口をつかむため、差し込みはその前に済ませる必要がある。
// 通信ではなくページの中で止める。WebKitでは、2回目以降の読み込みがお知らせ用のService Workerを
// 通るため、page.route では止められない。
let holds = 0;
export async function holdOrigin(page) {
  // 呼んだあとの最初の読み込みだけを止める。
  await page.addInitScript(token => {
    if (window.top !== window || location.protocol === 'about:' || sessionStorage.getItem(token)) return;
    sessionStorage.setItem(token, 'used');
    const append = Node.prototype.appendChild;
    Node.prototype.appendChild = function (node) {
      if (node?.dataset?.workboardStable !== 'origin-modern-v372.js') return append.call(this, node);
      Node.prototype.appendChild = append;
      window.__releaseOrigin = () => { delete window.__releaseOrigin; append.call(this, node); };
      return node;
    };
  }, `hold-origin-${++holds}`);
  return {
    // Originの1つ前までの部品がそろい、窓口が使えるようになるのを待つ。
    ready: () => page.waitForFunction(() => Boolean(window.WorkBoardPaletteBridge && window.__releaseOrigin), undefined, { timeout: 30000 }),
    release: () => page.evaluate(() => window.__releaseOrigin())
  };
}
