// 部署ごとの状況。企業の管理者が「業務レポート」で開く、件数だけの表。件名や担当者の名前は出さない。
// 読み取りは company-store.js の overview、数え方は company-work-core.js。
(function installOriginCompanyOverview(root) {
  'use strict';
  const store = root.WorkBoardCompany, core = root.WorkBoardCompanyWorkCore;
  if (!store || !core || root.WorkBoardOriginCompanyOverview) return;

  const css = `
.overview-page{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
.overview-page h2,.overview-page p{margin:0}
.overview-scroll{overflow-x:auto;border:1px solid var(--line);border-radius:12px}
.overview-table{width:100%;min-width:680px;border-collapse:separate;border-spacing:0;font-size:14px;font-variant-numeric:tabular-nums}
.overview-table th,.overview-table td{padding:11px 14px;border-bottom:1px solid var(--line);text-align:right;font-weight:400;white-space:nowrap;background:var(--paper)}
.overview-table tbody tr:last-child>*,.overview-table tfoot tr:last-child>*{border-bottom:0}
.overview-table tbody tr:last-child>*{border-bottom:1px solid var(--line)}
.overview-table thead th{color:var(--ink-soft);font-size:12px;font-weight:650}
.overview-table th:first-child{position:sticky;left:0;z-index:1;text-align:left;font-weight:650;max-width:220px;overflow:hidden;text-overflow:ellipsis}
.overview-table .is-late{color:var(--red);font-weight:700}
.overview-table tfoot>tr>*{font-weight:700}
.overview-trend{display:inline-flex;align-items:flex-end;gap:2px;width:118px;height:34px;vertical-align:middle}
.overview-trend i{flex:1;min-height:2px;border-radius:2px 2px 0 0;background:var(--completed)}`;

  function create({ esc, icon, refresh }) {
    let result = null, loading = false, failed = false;
    const available = () => store.state() === 'ready' && store.isCompanyAdmin() && store.departments().length > 0;
    async function load() {
      loading = true; failed = false;
      try { result = await store.overview(); } catch (error) { console.warn('部署ごとの状況を読めませんでした', error); failed = true; }
      loading = false;
      refresh();
    }
    const recent = weeks => weeks.slice(-4).reduce((sum, value) => sum + value, 0);
    const name = at => at === core.WEEKS - 1 ? '今週' : `${core.WEEKS - 1 - at}週前`;
    // 部署ごとに山の高さをそろえる。件数の多い部署と比べるのではなく、その部署の増減を見るため。
    function trend(weeks) {
      const top = Math.max(1, ...weeks);
      return `<span class="overview-trend" role="img" aria-label="${esc(weeks.map((value, at) => `${name(at)}${value}件`).join('、'))}">${weeks.map((value, at) => `<i style="height:${Math.round(value / top * 100)}%" title="${name(at)}：${value}件"></i>`).join('')}</span>`;
    }
    const cells = row => `<td>${row.open}件</td><td${row.late ? ' class="is-late"' : ''}>${row.late}件</td><td>${row.undated}件</td><td>${recent(row.weeks)}件</td><td>${trend(row.weeks)}</td>`;
    function markup() {
      if (!result && !loading && !failed) void load();
      const at = result && new Date(result.at), body = !result
        ? `<p class="work-note" role="status">${failed ? '部署ごとの状況を読めませんでした。通信を確認して、もう一度お試しください。' : '読み込んでいます…'}</p>`
        : `<div class="overview-scroll" tabindex="0" role="region" aria-label="部署ごとの状況の表" data-origin-scroll-key="company-overview"><table class="overview-table"><thead><tr><th scope="col">部署</th><th scope="col">未完了</th><th scope="col">期限超過</th><th scope="col">期限なし</th><th scope="col">完了（最近4週間）</th><th scope="col">週ごとの完了（${core.WEEKS}週間）</th></tr></thead>
<tbody>${result.rows.map(row => `<tr><th scope="row" title="${esc(row.name)}">${esc(row.name)}</th>${cells(row)}</tr>`).join('')}</tbody><tfoot><tr><th scope="row">合計</th>${cells(result.total)}</tr></tfoot></table></div>
<p class="work-note">限定プロジェクトの分は含みません。棒の高さは、その行の中での多い・少ないを表します。</p>`;
      return `<div class="overview-page"><div class="work-bar"><h2>部署ごとの状況</h2><button type="button" class="secondary-button" data-action="overview-reload"${loading ? ' disabled' : ''}>${icon('clock', 16)} 最新にする</button>${at ? `<span class="work-note">${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')} 時点</span>` : ''}</div>
<p class="work-note">タスクの件数だけを並べています。企業の管理者だけが見られます。</p>${body}</div>`;
    }
    function reload() { if (!loading) { void load(); refresh(); } }
    return Object.freeze({ available, markup, reload });
  }
  root.WorkBoardOriginCompanyOverview = Object.freeze({ css, create });
})(window);
