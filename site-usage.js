// 管理者ボードの「無料枠」と「月末の人数」。測るのはサーバー（workboard-site）で、毎日23時50分に1回。ここは並べるだけ。
(function installSiteUsage(root) {
  'use strict';
  const GB = 1e9, MB = 1e6, WARN = 70, FULL = 90;
  // 無料で使える量。Firebase（Spark）と Supabase（Free）の公開されている上限。添付だけは、上限の手前で止まるよう800MBに決めてある。
  const LIMITS = Object.freeze([
    { key: 'firebase_bytes', label: 'ボードの保存量', limit: GB, note: 'タスク、予定、文書、メッセージなど（Firebase）' },
    { key: 'firebase_sent', label: '今月の通信量', limit: 10 * GB, note: '画面を開いたときに届くデータ。月の初めに0へ戻る（Firebase）' },
    { key: 'firebase_connections', label: '同時に開いている数', limit: 100, note: '直近1日でいちばん多かったとき。超えた分の画面はつながらない（Firebase）', count: true },
    { key: 'database_bytes', label: '添付とお知らせの台帳', limit: 500 * MB, note: 'ファイルの一覧、端末の登録など（Supabase）' },
    { key: 'file_bytes', label: '添付ファイル', limit: 800 * MB, note: 'メッセージ、タスク、文書に付けたファイル（Supabase）' }
  ]);
  // Firebaseの3つは、サーバーから読むのにGoogle側の支払いの登録が要る。登録するまでは、Firebaseの画面で見てもらう。
  const CONSOLE = 'https://console.firebase.google.com/project/task-kanri-2ad16/overview';
  const byHand = item => item.key.startsWith('firebase_');
  const STATES = Object.freeze({ active: '利用中', trial: 'お試し中', closing: '解約の手続き中', paused: '停止中' });
  const known = value => value !== null && value !== undefined && Number.isFinite(Number(value));
  const size = value => value >= GB ? `${(value / GB).toFixed(2)}GB` : value >= MB ? `${(value / MB).toFixed(1)}MB` : `${Math.ceil(value / 1000)}KB`;
  const text = (item, value) => !known(value) ? '測れていません' : item.count ? `${value}` : size(Number(value));
  const percent = (item, value) => known(value) ? Math.round(Number(value) / item.limit * 100) : null;
  const date = day => day.replaceAll('-', '/');
  const warnings = days => days[0] ? LIMITS.filter(item => percent(item, days[0][item.key]) >= WARN).map(item => item.label) : [];

  function usageMarkup(days) {
    const latest = days[0];
    if (!latest) return '<section class="panel"><p class="note">まだ記録がありません。毎日23時50分に測ります。</p></section>';
    const row = item => {
      const value = latest[item.key], rate = percent(item, value), tone = rate >= FULL ? 'stop' : rate >= WARN ? 'warn' : '';
      return `<div class="meter"><div class="meter-head"><strong>${item.label}</strong><span>${text(item, value)}${rate === null ? '' : `／${item.count ? item.limit : size(item.limit)}（${rate}%）`}</span></div>${rate === null ? '' : `<div class="meter-bar ${tone}" role="img" aria-label="${rate}%"><i style="width:${Math.min(100, Math.max(rate, 1))}%"></i></div>`}<p class="note">${item.note}${rate === null && byHand(item) ? `。Googleに支払い方法を登録するまでは、ここに出せません。<a href="${CONSOLE}" target="_blank" rel="noopener">Firebaseの画面で見る</a>` : ''}</p></div>`;
    };
    return `<section class="panel"><h2>${date(latest.day)}の値</h2>${LIMITS.map(row).join('')}</section>
<section class="panel"><h2>日ごとの記録</h2><div class="scroll" tabindex="0" role="region" aria-label="日ごとの記録の表"><table><thead><tr><th scope="col">日付</th>${LIMITS.map(item => `<th scope="col">${item.label}</th>`).join('')}</tr></thead><tbody>${days.map(day => `<tr><td class="number">${date(day.day)}</td>${LIMITS.map(item => `<td class="number">${known(day[item.key]) ? text(item, day[item.key]) : '－'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  }

  // 定期の作業が動いているか。ok はサーバーが、最後にうまく終わった時刻から決める。お知らせは送るものがあるときだけ動くので、止まったとは判断しない。
  const JOBS = Object.freeze([['backup', '自動の控え', '毎日0時から6時の間に、全部の場所の控えを取る'], ['site', '測定と異動', '毎日23時50分と6時50分に、利用量を測り、予約した異動を入れ替える'], ['push', 'お知らせの送信', '予定、確認リマインダー、期限の時刻に送る']]);
  const stopped = answer => JOBS.filter(([name]) => answer?.fresh?.[name] === false).map(([, label]) => label);
  function jobsMarkup(answer, { esc, clock }) {
    const rows = JOBS.map(([name, label, detail]) => {
      const row = (answer.jobs || []).find(item => item.job === name), ok = answer.fresh?.[name];
      return `<div class="meter"><div class="meter-head"><strong>${label}</strong><span class="tag ${ok === false ? 'warn' : ok ? 'ok' : ''}">${ok === false ? '止まっています' : ok ? '動いています' : '送るときだけ動きます'}</span></div><p class="note">${detail}。${row?.ok_at ? `最後に終わったのは${clock(Date.parse(row.ok_at))}` : 'まだ動いた記録がありません'}。${row?.note ? esc(row.note) : ''}</p></div>`;
    });
    return `<section class="panel"><h2>定期の作業</h2>${rows.join('')}</section>`;
  }

  const HEADINGS = ['月', '企業', '企業の番号', 'プラン', '人数', '人数の上限', '部署', '部署数の上限', '社外の人', '状態', '測った日'];
  const cells = (month, row) => [month, row.name, row.company_id, row.plan || '', row.people, row.seat_limit, row.departments, row.department_limit, row.guests || 0, STATES[row.state] || row.state, row.measured_on];
  // Excelで開いたときに式として動かないよう、記号で始まる文字には印を付ける。
  const cell = value => { const safe = /^[=+\-@\t\r]/.test(String(value)) ? `'${value}` : String(value); return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe; };
  const csv = (month, rows) => `\ufeff${[HEADINGS, ...rows.map(row => cells(month, row))].map(row => row.map(cell).join(',')).join('\r\n')}\r\n`;

  root.WorkBoardSiteUsage = Object.freeze({ LIMITS, STATES, percent, warnings, usageMarkup, stopped, jobsMarkup, csv });
})(globalThis);
