// 企業のロゴと色の計算。色の読みやすさの確かめと直し、ロゴを収める大きさ。画面にも保存先にも触れない。
(function installCompanyBrandCore(root) {
  'use strict';
  if (root.WorkBoardCompanyBrandCore) return;
  // 許可の設定の上限（30,000文字）より小さい値にそろえる。
  const LOGO = Object.freeze({ width: 240, height: 80, chars: 28000, file: 3 * 1024 * 1024 }), READABLE = 4.5;
  const parts = color => /^#[0-9a-f]{6}$/i.test(color || '') ? [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16)) : null;
  const hex = values => `#${values.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
  // WCAG の相対輝度とコントラスト比。
  const light = color => { const [r, g, b] = parts(color).map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y); return (high + 0.05) / (low + 0.05); };
  /** 白い文字が読める濃さになるまで、色あいを変えずに暗くする。 */
  function readable(color) {
    const from = parts(color);
    if (!from) return '';
    for (let step = 100; step >= 0; step -= 2) { const value = hex(from.map(part => part * step / 100)); if (contrast(value, '#ffffff') >= READABLE) return value; }
    return '#000000';
  }
  /** 縦横の比を保って、枠に収める。小さい画像は大きくしない。 */
  function fit(width, height) {
    if (!(width > 0 && height > 0)) return null;
    const scale = Math.min(1, LOGO.width / width, LOGO.height / height);
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  }
  const isLogo = value => typeof value === 'string' && value.length <= LOGO.chars && /^data:image\/(png|webp);base64,[A-Za-z0-9+/]+=*$/.test(value);
  root.WorkBoardCompanyBrandCore = Object.freeze({ LOGO, contrast, readable, fit, isLogo });
})(globalThis);
