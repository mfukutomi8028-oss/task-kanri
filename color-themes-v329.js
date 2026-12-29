/* 画面の色。利用者・ルームごとに、この端末だけに保存する。選ぶ画面はOriginの設定にある。 */
(function initColorThemesV329() {
  'use strict';
  const THEMES = Object.freeze([
    { id: 'default', label: 'オリジナル' },
    { id: 'sky', label: 'スカイブルー' },
    { id: 'lavender', label: 'ラベンダー' },
    { id: 'mint', label: 'ミントグリーン' },
    { id: 'rose', label: 'ローズピンク' },
    { id: 'peach', label: 'ピーチ' },
    { id: 'amber', label: 'アンバー' },
    { id: 'slate', label: 'スレート' },
    { id: 'pure-blue', label: 'ピュアブルー', group: 'pure' },
    { id: 'pure-red', label: 'ピュアレッド', group: 'pure' },
    { id: 'pure-green', label: 'ピュアグリーン', group: 'pure' },
    { id: 'pure-yellow', label: 'ピュアイエロー', group: 'pure' },
    { id: 'pure-orange', label: 'ピュアオレンジ', group: 'pure' },
    { id: 'pure-purple', label: 'ピュアパープル', group: 'pure' },
    { id: 'pure-cyan', label: 'ピュアシアン', group: 'pure' },
    { id: 'pure-pink', label: 'ピュアピンク', group: 'pure' },
    { id: 'pastel-blue', label: 'パステルブルー', group: 'pastel' },
    { id: 'pastel-lilac', label: 'パステルライラック', group: 'pastel' },
    { id: 'pastel-mint', label: 'パステルミント', group: 'pastel' },
    { id: 'pastel-rose', label: 'パステルローズ', group: 'pastel' },
    { id: 'pastel-peach', label: 'パステルピーチ', group: 'pastel' },
    { id: 'pastel-lemon', label: 'パステルレモン', group: 'pastel' },
    { id: 'night-navy', label: 'ミッドナイト', mode: 'dark' },
    { id: 'night-charcoal', label: 'チャコール', mode: 'dark' },
    { id: 'night-forest', label: 'ディープフォレスト', mode: 'dark' },
    { id: 'night-plum', label: 'ナイトプラム', mode: 'dark' },
    { id: 'night-mocha', label: 'モカブラウン', mode: 'dark' }
  ]);
  const STORAGE_PREFIX = 'workBoardColorThemeV329:';
  // Origin can show either mode with any color; an explicit choice is kept beside the color.
  const MODE_PREFIX = 'workBoardColorModeV685:';
  const root = document.documentElement;

  function scopeKey(prefix = STORAGE_PREFIX) {
    let room = new URLSearchParams(location.search).get('room');
    let user = '';
    try {
      room = room || localStorage.getItem('systemTaskRoomId');
      user = localStorage.getItem('systemTaskUser') || '';
    } catch (_) { /* Private browsing may block storage. */ }
    room = String(room || 'default').replace(/[.#$/\[\]]/g, '-').slice(0, 60);
    return prefix + encodeURIComponent(room) + ':' + encodeURIComponent(user);
  }
  function isValid(id) { return THEMES.some(theme => theme.id === id); }
  function load() {
    try {
      const saved = localStorage.getItem(scopeKey());
      return isValid(saved) ? saved : 'default';
    } catch (_) { return 'default'; }
  }

  function readMode() {
    try {
      const saved = localStorage.getItem(scopeKey(MODE_PREFIX));
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (_) { /* Fall back to the mode of the selected color. */ }
    return THEMES.find(theme => theme.id === load()).mode || 'light';
  }
  function saveMode(mode) {
    if (mode !== 'dark' && mode !== 'light') return;
    try { localStorage.setItem(scopeKey(MODE_PREFIX), mode); }
    catch (_) { /* Apply for the current session even when storage is unavailable. */ }
  }

  function apply(themeId) {
    const current = isValid(themeId) ? themeId : 'default';
    const selected = THEMES.find(item => item.id === current);
    root.dataset.wbColorTheme = current;
    root.dataset.wbColorMode = selected.mode === 'dark' ? 'dark' : 'light';
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      const color = current === 'default'
        ? '#255f9f'
        : getComputedStyle(root).getPropertyValue('--wb-theme-hero-a').trim();
      if (color) themeMeta.content = color;
    }
  }

  function selectTheme(id) {
    if (!isValid(id)) return false;
    try {
      if (id === 'default') localStorage.removeItem(scopeKey());
      else localStorage.setItem(scopeKey(), id);
      // Picking a color also picks the light or dark side it was designed for.
      localStorage.removeItem(scopeKey(MODE_PREFIX));
    } catch (_) { /* Apply for the current session even when storage is unavailable. */ }
    apply(id);
    return true;
  }

  const refresh = () => apply(load());
  window.addEventListener('storage', event => {
    if (event.key === 'systemTaskUser' || event.key === 'systemTaskRoomId'
      || event.key === null || (event.key && (event.key.startsWith(STORAGE_PREFIX) || event.key.startsWith(MODE_PREFIX)))) refresh();
  });
  window.addEventListener('pageshow', refresh);
  window.WorkBoardColorThemes = Object.freeze({ readMode, saveMode, select: selectTheme });
  apply(load());
})();
