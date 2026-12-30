// iPhoneと同じ、画面の大きさは変わらず、見えている範囲だけが縮むキーボードをまねる。
// goto より前に useKeyboard、入力欄を選んだあとに raise を呼ぶ。pan は、欄を見せるために画面が送られた量。
export async function useKeyboard(page) {
  await page.addInitScript(() => {
    const shown = new EventTarget(), state = { cover: 0, pan: 0 };
    for (const [name, read] of Object.entries({
      width: () => innerWidth, height: () => innerHeight - state.cover, offsetTop: () => state.pan, offsetLeft: () => 0,
      pageTop: () => scrollY + state.pan, pageLeft: () => scrollX, scale: () => 1
    })) Object.defineProperty(shown, name, { get: read });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: shown });
    addEventListener('resize', () => shown.dispatchEvent(new Event('resize')));
    window.phoneKeyboard = (cover, pan = 0) => { Object.assign(state, { cover, pan }); shown.dispatchEvent(new Event('resize')); shown.dispatchEvent(new Event('scroll')); };
  });
}

export const raise = (page, cover = 336, pan = 0) => page.evaluate(([cover, pan]) => window.phoneKeyboard(cover, pan), [cover, pan]);
export const lower = page => raise(page, 0);

// 欄と、その欄がある面が、見えている範囲に入っているか。はみ出した量を返す（0以下なら入っている）。
export const outside = (field, frame) => field.evaluate((node, selector) => {
  const box = (selector ? node.closest(selector) : node).getBoundingClientRect(), shown = window.visualViewport;
  return Math.round(Math.max(shown.offsetTop - box.top, box.bottom - (shown.offsetTop + shown.height)));
}, frame);
