// 画面で起きた不具合の記録。端末の中だけに新しい順で50件まで残し、外へは送らない。
// エラーの文章には件名や氏名が入りうるため、時刻・画面・種類・コードの場所だけを残す。
(function installTroubleLog(root) {
  'use strict';
  if (root.WorkBoardTroubleLog) return;
  const KEY = 'work-board-trouble-log', LIMIT = 50, SAME_MS = 60 * 1000;
  const NAME = /^[A-Za-z][A-Za-z0-9]{0,39}$/, CODE = /^[A-Za-z][A-Za-z0-9_/-]{0,59}$/;
  // 「…/app.js?v=807:120:15」のうち、ファイル名と行だけを取り出す。
  const placeOf = stack => { const found = /([\w.-]+\.m?js)(?:\?[^\s:)]*)?:(\d+)(?::\d+)?/.exec(String(stack || '')); return found ? `${found[1]}:${found[2]}` : ''; };
  // 値からは、決まった形の種類・符号・場所だけを写す。文章は写さない。
  function describe(error, fallback = '') {
    const value = error && typeof error === 'object' ? error : {};
    const name = NAME.test(value.name || '') ? value.name : 'Error', code = typeof value.code === 'string' && CODE.test(value.code) ? value.code : '';
    return { kind: [name, code].filter(Boolean).join(' '), at: placeOf(value.stack) || placeOf(fallback) };
  }
  function read() {
    try { const saved = JSON.parse(root.localStorage.getItem(KEY) || '[]'); return Array.isArray(saved) ? saved : []; } catch { return []; }
  }
  function write(items) { try { root.localStorage.setItem(KEY, JSON.stringify(items)); return true; } catch { return false; } }

  let screen = () => '';
  function add(error, fallback) {
    const found = describe(error, fallback), now = Date.now(), items = read();
    let view = ''; try { view = String(screen() || ''); } catch { /* 画面の名前が分からなくても残す。 */ }
    // 同じ不具合が続けて起きたときは、回数だけを増やす。
    const last = items[0];
    if (last && last.kind === found.kind && last.at === found.at && last.view === view && now - last.time < SAME_MS) { last.count = (last.count || 1) + 1; last.time = now; }
    else items.unshift({ time: now, version: String(root.WORK_BOARD_RELEASE?.version || ''), view, ...found, count: 1 });
    write(items.slice(0, LIMIT));
  }
  const text = item => `${new Date(item.time).toLocaleString('ja-JP')}\tVer.${item.version}\t${item.view || '—'}\t${item.kind}\t${item.at || '—'}${item.count > 1 ? `\t${item.count}回` : ''}`;

  root.addEventListener('error', event => { if (event.error || event.message) add(event.error, `${event.filename}:${event.lineno}`); });
  root.addEventListener('unhandledrejection', event => add(event.reason));
  // 画面では案内して続けた失敗（保存や通信など）も、原因を調べるときに要る。
  for (const level of ['warn', 'error']) {
    const original = root.console[level];
    root.console[level] = function (...values) {
      const error = values.find(value => value instanceof Error);
      if (error) add(error);
      return original.apply(this, values);
    };
  }

  root.WorkBoardTroubleLog = Object.freeze({ add, read, clear: () => write([]), text, describe, setScreen(value) { screen = value; } });
})(window);
