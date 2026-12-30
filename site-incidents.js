// 管理者ボードの「稼働状況」。だれでも読めるページ（status.html）に、不具合や作業の知らせを載せる。
// 保存はサーバー（workboard-site）が行う。Firebaseが止まっていても読めるよう、知らせはSupabaseに置く。
(function installSiteIncidents(root) {
  'use strict';
  const STATES = Object.freeze({ checking: '確認中', fixing: '対応中', done: '解決済み' });
  const form = (esc, item, errorBox) => `<form data-form="incident" data-id="${esc(item?.id || '')}"><label>件名<input name="title" maxlength="60" required autocomplete="off" value="${esc(item?.title || '')}"></label><label>内容（影響、いつごろ直るか、それまでの進め方）<textarea name="body" maxlength="500" required>${esc(item?.body || '')}</textarea></label><label>状態<select name="state">${Object.entries(STATES).map(([id, label]) => `<option value="${id}"${item?.state === id ? ' selected' : ''}>${label}</option>`).join('')}</select></label>${errorBox}<div class="actions"><button type="submit" class="primary">${item ? '更新する' : '載せる'}</button></div></form>`;
  function markup({ esc, clock, items, errorBox }) {
    const head = '<div class="head"><div><h1 tabindex="-1">稼働状況</h1><p class="note">だれでも読めるページに載ります。企業や人の名前は書かないでください。</p></div><a class="button" href="status.html" target="_blank" rel="noopener">ページを開く</a></div>';
    if (items === null) return `${head}<p class="note" role="status">読み込んでいます…</p>`;
    if (items === false) return `${head}<section class="panel"><p>読み込めませんでした。通信を確認して、もう一度お試しください。</p><div class="actions"><button type="button" data-action="incidents-reload">もう一度読み込む</button></div></section>`;
    const open = items.filter(item => item.state !== 'done'), done = items.filter(item => item.state === 'done');
    return `${head}${open.map(item => `<section class="panel"><h2>${esc(item.title)}</h2><p class="note">${clock(Date.parse(item.started_at))}に載せました</p>${form(esc, item, '')}</section>`).join('')}
<section class="panel"><h2>新しく載せる</h2>${form(esc, null, errorBox)}</section>
${done.length ? `<section class="panel"><h2>解決したもの（31日間）</h2><dl class="facts">${done.map(item => `<dt>${clock(Date.parse(item.updated_at))}</dt><dd>${esc(item.title)}</dd>`).join('')}</dl></section>` : ''}`;
  }
  // 読み取りはだれでもできるので、稼働状況のページと同じ窓口から読む。
  async function load(endpoint) {
    try { const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(15000) }); return response.ok ? (await response.json()).incidents : false; }
    catch (error) { console.warn('稼働状況のお知らせを読めませんでした', error); return false; }
  }
  root.WorkBoardSiteIncidents = Object.freeze({ STATES, markup, load });
})(globalThis);
