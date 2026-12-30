// 本文の上に重なる操作（スマホの上下の帯、複数選択の帯など）のガラスの見た目。
// 透けるのは重なる操作だけで、一覧や詳細には使わない。ガラスの上にガラスを重ねない。
// 見づらい人のために、端末の設定か、設定の「重なる部分」で透けない見た目に変えられる。
(function installOriginGlass(root) {
  'use strict';
  if (root.WorkBoardOriginGlass) return;
  const KEY = 'workBoardGlass';
  const SOLID = '--glass-fill:var(--paper);--glass-bar:var(--bg);--glass-veil:color-mix(in srgb,var(--bg) 92%,transparent);--glass-blur:none;';
  const css = `
:host{--glass-fill:color-mix(in srgb,var(--paper) 70%,transparent);--glass-bar:color-mix(in srgb,var(--bg) 80%,transparent);--glass-veil:color-mix(in srgb,var(--bg) 62%,transparent);--glass-blur:blur(20px) saturate(180%);
--glass-rim:inset 0 1px 0 rgba(255,255,255,.7),inset 0 0 0 1px color-mix(in srgb,var(--ink) 9%,transparent),0 10px 30px rgba(20,28,50,.17),0 2px 6px rgba(20,28,50,.08)}
:host([data-theme=dark]){--glass-rim:inset 0 1px 0 rgba(255,255,255,.17),inset 0 0 0 1px rgba(255,255,255,.09),0 12px 32px rgba(0,0,0,.42)}
:host([data-solid]){${SOLID}}
@media(prefers-reduced-transparency:reduce),(prefers-contrast:more){:host{${SOLID}}}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:host{${SOLID}}}`;

  function create({ mount }) {
    const select = mount.querySelector('#originGlass');
    let solid = false;
    try { solid = root.localStorage.getItem(KEY) === 'solid'; } catch { /* 保存できない端末では、いつも透ける見た目で始める。 */ }
    const show = () => { mount.host.toggleAttribute('data-solid', solid); select.value = solid ? 'solid' : 'glass'; };
    select.addEventListener('change', () => {
      solid = select.value === 'solid'; show();
      try { root.localStorage.setItem(KEY, select.value); } catch { /* 保存できない端末では、開いている間だけ変わる。 */ }
    });
    show();
  }

  root.WorkBoardOriginGlass = Object.freeze({ css, create });
})(globalThis);
