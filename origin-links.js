// タスク・予定・業務メモ・文書を直接開けるリンク。リンクには内部の番号だけを入れ、件名などの中身は入れない。
// 閉じているときのお知らせ（push-worker.js）から開くときも、同じ形のアドレスを使う。
(function installOriginLinks(root) {
  'use strict';
  if (root.WorkBoardOriginLinks) return;
  const KINDS = ['task', 'schedule', 'memo', 'document'];
  // 文書は「プロジェクト.文書」、ほかは番号1つ。
  const PATTERN = /^(task|schedule|memo|document)\.([^.]{1,120}(?:\.[^.]{1,120})?)$/;

  // 期限のお知らせから開くときは、項目ではなく、その日が期限のタスクの一覧を開く。
  const DUE = /^due\.(\d{4}-\d{2}-\d{2})$/;

  function parse(value) {
    const day = DUE.exec(value || '')?.[1];
    if (day) return { kind: 'due', id: day };
    const [, kind, id] = PATTERN.exec(value || '') || [];
    return kind && (kind === 'document') === id.includes('.') ? { kind, id } : null;
  }
  const build = (base, room, kind, id) => KINDS.includes(kind) ? `${base}?room=${encodeURIComponent(room)}&open=${encodeURIComponent(`${kind}.${id}`)}` : '';

  async function copyText(text) {
    try { await root.navigator.clipboard.writeText(text); return true; } catch { /* 許可がない環境では下の方法を使う */ }
    const area = document.createElement('textarea');
    area.value = text; area.style.cssText = 'position:fixed;opacity:0';
    document.body.append(area); area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  }

  // has(kind, id) は、その項目がこの人に見えているか。open は詳細を開く。
  function create({ notify, getSnapshot, has, open }) {
    const { location, history } = root;
    async function copy(kind, id) {
      const link = build(`${location.origin}${location.pathname}`, getSnapshot().roomId, kind, id);
      notify(link && await copyText(link) ? 'リンクをコピーしました。開けるのは、このボードを使える人だけです。' : 'リンクをコピーできませんでした。');
    }
    // リンクから開かれたとき。使い終わった指定はアドレスから消し、読み込み直しで何度も開かないようにする。
    function openFromAddress() {
      const url = new URL(location.href);
      if (!url.searchParams.has('open')) return;
      const target = parse(url.searchParams.get('open'));
      url.searchParams.delete('open');
      history.replaceState(history.state, '', url);
      if (!target) return notify('リンクが正しくないため、開けませんでした。');
      // ボードの内容が届いてから開く。限定プロジェクトなどは少し遅れて届くため、見つからなくても5秒は待つ。
      const started = Date.now();
      let readyAt = 0;
      const timer = setInterval(() => {
        const mode = getSnapshot()?.connectionMode, ready = document.documentElement.dataset.modernOriginReady === 'true' && (mode === 'remote-online' || mode === 'local-only');
        if (ready) readyAt ||= Date.now();
        const found = ready && (target.kind === 'due' || has(target.kind, target.id));
        if (!found && Date.now() - (readyAt || started) < (readyAt ? 5000 : 60000)) return;
        clearInterval(timer);
        if (found) open(target.kind, target.id);
        else if (readyAt) notify('リンクの項目が見つかりません。削除されたか、見る権限がない項目です。');
      }, 200);
    }
    return Object.freeze({ copy, openFromAddress });
  }

  root.WorkBoardOriginLinks = Object.freeze({ create, parse, build, copyText });
})(globalThis);
