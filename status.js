// 稼働状況のページ（status.html）。ログインしなくても、開いた端末からそれぞれの保存先につながるかを確かめる。
// 不具合の知らせは、管理者ボードから載せたものを workboard-site が返す。中身のデータは読まない。
(function installStatusPage(root) {
  'use strict';
  const TIME = 10000, STATES = Object.freeze({ checking: '確認中', fixing: '対応中', done: '解決済み' });
  const el = (tag, attributes = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  };
  const { firebaseConfig: firebase = {}, WORK_BOARD_SITE: site = {} } = root;
  const load = async url => {
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(TIME) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  };
  // intakeForms の下は、受付フォームのためにだれでも読める。無い番号を読み、答えが返ることだけを確かめる。
  const PARTS = [
    { name: '画面', detail: 'このサイトの配信', check: () => load('release-manifest.js') },
    { name: 'ログイン', detail: '本人の確認', check: () => load(`https://identitytoolkit.googleapis.com/v1/projects?key=${encodeURIComponent(firebase.apiKey)}`) },
    { name: 'タスク・予定・文書', detail: '毎日の仕事の保存と読み込み', check: () => load(new URL('intakeForms/status-check.json', firebase.databaseURL)) },
    { name: '会話・添付ファイル', detail: 'メッセージの送受信とファイル', check: async () => { incidents = (await (await load(`${site.endpoint}?forceFunctionRegion=${site.region}`)).json()).incidents; } }
  ];
  const at = value => new Date(value).toLocaleString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const summary = document.getElementById('statusSummary'), list = document.getElementById('statusParts'), again = document.getElementById('statusAgain');
  let incidents = null;

  const partRow = (part, state) => el('li', { 'data-state': state === null ? 'wait' : state ? 'ok' : 'stop' }, el('h3', {}, part.name), el('p', {}, el('strong', {}, state === null ? '確かめています…' : state ? '使えます' : 'つながりません'), `　${part.detail}`));
  function showIncidents() {
    const box = document.getElementById('statusIncidents');
    if (!incidents) return box.replaceChildren(el('p', {}, 'お知らせを読み込めませんでした。'));
    if (!incidents.length) return box.replaceChildren(el('p', {}, 'この31日間のお知らせはありません。'));
    box.replaceChildren(...incidents.map(item => el('article', { class: 'incident' }, el('h3', {}, `${STATES[item.state] || ''}：${item.title}`), el('p', { class: 'note' }, `${at(item.started_at)}から${item.updated_at === item.started_at ? '' : `　${at(item.updated_at)}に更新`}`), el('p', { class: 'incident-body' }, item.body))));
  }
  async function run() {
    again.disabled = true; incidents = null;
    summary.textContent = 'いまの状態を確かめています…';
    list.replaceChildren(...PARTS.map(part => partRow(part, null)));
    const results = await Promise.all(PARTS.map((part, n) => part.check().then(() => true, error => { console.warn(`${part.name}を確かめられませんでした`, error); return false; }).then(ok => { list.children[n].replaceWith(partRow(part, ok)); return ok; })));
    const stopped = PARTS.filter((_, n) => !results[n]), open = (incidents || []).filter(item => item.state !== 'done');
    summary.textContent = stopped.length === PARTS.length ? 'どこにもつながりません。この端末のインターネット接続を確かめてください。'
      : stopped.length ? `${stopped.map(part => part.name).join('、')}につながりません。` : open.length ? '不具合に対応しています。' : 'すべて使えます。';
    document.getElementById('statusChecked').textContent = `${at(Date.now())}に確かめました。`;
    showIncidents();
    again.disabled = false;
  }
  again.addEventListener('click', () => void run());
  void run();
})(window);
