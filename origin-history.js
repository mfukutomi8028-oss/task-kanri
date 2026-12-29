// ブラウザの「戻る」「進む」で、前に見ていた画面や詳細へ戻れるようにする。
// 画面そのものは origin-modern-v372.js が持ち、ここは「いまどこを見ているか」を履歴へ写すだけ。
(function installOriginHistory(root) {
  'use strict';
  if (root.WorkBoardOriginHistory) return;

  const keyOf = place => JSON.stringify([place.view, place.sub || '', place.panel ? [place.panel.kind, place.panel.id, Boolean(place.panel.edit)] : 0, Boolean(place.over)]);
  const sameScreen = (a, b) => a.view === b.view && (a.sub || '') === (b.sub || '');
  const depth = place => (place.panel ? 1 : 0) + (place.panel?.edit ? 1 : 0) + (place.over ? 1 : 0);

  // 次の履歴の作り方を決める。entry は { place, prev, doubled, at }。
  // 詳細や窓を閉じて元の画面に戻ったときは、履歴を増やさず書き換える。同じ画面が2つ並ぶため doubled の印を付け、次に進むときに使い回す。
  function step(entry, place) {
    const now = entry && keyOf(entry.place), next = keyOf(place);
    if (!entry) return { how: 'replaceState', entry: { place, prev: '', doubled: false, at: 0 } };
    if (now === next) return null;
    if (sameScreen(entry.place, place) && depth(place) < depth(entry.place)) return { how: 'replaceState', entry: { ...entry, place, doubled: next === entry.prev } };
    if (entry.doubled) return { how: 'replaceState', entry: { ...entry, place, doubled: false } };
    return { how: 'pushState', entry: { place, prev: now, doubled: false, at: entry.at + 1 } };
  }

  // read() は今の場所、go(place) はその場所を開いて、開けたら true を返す。
  function create({ mount, read, go, isActive, unknown }) {
    const { history, location } = root;
    let entry = history.state?.board || null, queued = false, moving = false;
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

    function write(how, value, url) { entry = value; history[how]({ ...history.state, board: value }, '', url); }
    function record() {
      if (moving || !isActive()) return;
      const current = history.state?.board ? entry && { ...entry, ...history.state.board } : null, place = read(), result = step(current, place);
      if (!result) return;
      // 絞り込みの条件はタスク画面のURLだけに付くため、ほかの画面へ条件を持ち越さない。
      const leaving = current && !sameScreen(current.place, place);
      write(result.how, result.entry, leaving ? `${location.pathname}${location.search}` : undefined);
    }
    // 詳細を閉じてすぐ別の詳細を開くような切り替えは、落ち着いた後の1回だけを残す。
    function later() {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; record(); });
    }
    root.addEventListener('popstate', event => {
      if (!isActive()) return;
      const from = entry, target = event.state?.board;
      if (!target) { entry = null; unknown(); record(); return; }
      entry = target;
      // 同じ画面が2つ並んでいるところは、1回の「戻る」で通り過ぎる。
      if (from?.doubled && target.at < from.at && keyOf(target.place) === keyOf(from.place)) { history.back(); return; }
      moving = true;
      let opened = false;
      try { opened = go(target.place) !== false; } finally { moving = false; }
      const place = read();
      if (opened) { if (keyOf(place) !== keyOf(target.place)) write('replaceState', { ...target, place, doubled: false }); return; }
      // 書きかけなどで移らなかったときは、見ている画面に合わせて履歴を戻す。
      write('pushState', { place, prev: keyOf(target.place), doubled: false, at: target.at + 1 });
    });
    // 受信箱やメッセージのように、上に重なる窓の開け閉めも1つの場所として扱う。
    const observer = new MutationObserver(changes => { if (changes.some(change => change.target.localName === 'dialog')) later(); });
    for (const node of [document.documentElement, mount]) observer.observe(node, { subtree: true, attributes: true, attributeFilter: ['open'] });

    return Object.freeze({ record, later });
  }

  root.WorkBoardOriginHistory = Object.freeze({ create, step, keyOf });
})(globalThis);
