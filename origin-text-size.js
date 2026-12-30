// 文字の大きさ（標準・大きめ・特大）。端末ごとに選ぶ。
// 画面の部品はpxで大きさを決めているため、読み込んだ書式の文字の大きさだけを一定の割合で書き換える。余白や列の幅は変えない。
// スマホの幅では、パソコン向けの細かい文字を先に読みやすい大きさへ直してから、選んだ割合を掛ける。
(function installOriginTextSize(root) {
  'use strict';
  if (root.WorkBoardOriginTextSize) return;
  const KEY = 'workBoardTextSize', SCALES = { standard: 1, large: 1.12, xlarge: 1.25 };
  const PHONE = root.matchMedia?.('(max-width:770px)');
  const phoneSize = size => size < 9 ? size : size <= 12 ? 13 : size < 17 ? size + 1 : size;
  const scaled = (value, scale, phone = false) => { const [, size] = /^([\d.]+)px$/.exec(value) || []; return size > 0 ? `${Math.round((phone ? phoneSize(Number(size)) : size) * scale * 10) / 10}px` : ''; };

  function create({ mount }) {
    const standard = new WeakMap();
    const saved = () => { try { const value = root.localStorage.getItem(KEY); return Object.hasOwn(SCALES, value) ? value : 'standard'; } catch { return 'standard'; } };
    let size = saved();

    function walk(rules, phone) {
      for (const rule of rules) {
        if (rule.style?.fontSize) {
          if (!standard.has(rule)) standard.set(rule, rule.style.fontSize);
          const next = scaled(standard.get(rule), SCALES[size], phone);
          if (next && next !== rule.style.fontSize) rule.style.setProperty('font-size', next, rule.style.getPropertyPriority('font-size'));
        }
        // 印刷の書式は変えない。
        if (rule.cssRules?.length && !/print/.test(rule.media?.mediaText || '')) walk(rule.cssRules, phone);
      }
    }
    function apply() {
      if (size === 'standard' && !PHONE.matches && !apply.changed) return;
      apply.changed = true;
      for (const sheet of [...document.styleSheets, ...mount.styleSheets]) {
        // data-phone の書式は、はじめからスマホの大きさで書いてある。
        try { walk(sheet.cssRules, PHONE.matches && !sheet.ownerNode?.hasAttribute('data-phone')); } catch { /* ほかのサイトの書式は読めない。 */ }
      }
    }
    // 会話の画面などは後から書式を読み込む。
    let queued = false;
    const later = () => { if (queued || size === 'standard' && !PHONE.matches) return; queued = true; root.requestAnimationFrame(() => { queued = false; apply(); }); };
    const isStyle = node => node.localName === 'style' || node.localName === 'link' || node.nodeType === 3 && node.parentNode?.localName === 'style';
    const observer = new MutationObserver(changes => { if (changes.some(change => [...change.addedNodes].some(isStyle))) later(); });
    observer.observe(document.head, { childList: true, subtree: true });
    for (const style of mount.querySelectorAll('style')) observer.observe(style, { childList: true });
    document.addEventListener('load', event => { if (event.target.localName === 'link') later(); }, true);

    const select = mount.querySelector('#originTextSize');
    select.value = size;
    select.addEventListener('change', () => {
      size = Object.hasOwn(SCALES, select.value) ? select.value : 'standard';
      try { root.localStorage.setItem(KEY, size); } catch { /* 保存できない端末では、開いている間だけ変わる。 */ }
      apply();
    });
    PHONE.addEventListener('change', apply);
    apply();
    return Object.freeze({ apply });
  }

  root.WorkBoardOriginTextSize = Object.freeze({ create, scaled, SCALES });
})(globalThis);
