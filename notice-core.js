// お知らせの種類と、受け取るかどうかの判断。画面（notice-settings.js）と、サーバーのお知らせ（security/board-push.mjs）で共用する。
(function installNoticeCore(root) {
  'use strict';
  if (root.WorkBoardNoticeCore) return;

  // types は受信箱に届くお知らせの種類。place が screen のものは、受信箱ではなく画面に出る。
  const KINDS = Object.freeze([
    { id: 'mention', label: 'メンション・返信', note: '見落としを防ぐため、受け取りは止められません。', types: ['mention', 'reply'], fixed: true, pc: false },
    { id: 'assign', label: '担当になったとき', note: '', types: ['assign'], pc: false },
    { id: 'comment', label: 'コメント・リアクション', note: '担当しているタスクや、自分のコメントに付いたもの', types: ['comment', 'reaction'], pc: false },
    { id: 'status', label: '状態の変更', note: '担当しているタスク', types: ['status'], pc: false },
    { id: 'watch', label: '見守っているタスク', note: '', types: ['watch'], pc: false },
    { id: 'rule', label: '自動のきまり', note: '管理者が決めたきまりによるお知らせ', types: ['rule'], pc: false },
    { id: 'intake', label: '受付に届いた依頼', note: '確認するまで画面に残ります。', types: [], place: 'screen', pc: true },
    { id: 'schedule', label: '予定・確認リマインダー', note: '確認するまで画面に残ります。', types: [], place: 'screen', pc: true },
    { id: 'due', label: 'タスクの期限', note: '担当しているタスクを、前の日と当日に1回ずつ、まとめて知らせます。', types: [], place: 'screen', pc: true }
  ]);
  // 期限のお知らせを出す時刻。
  const DUE = Object.freeze({ evening: '17:00', morning: '08:30' });
  const QUIET = Object.freeze({ on: false, from: '22:00', to: '07:00', holidays: false });
  const kindOfType = type => KINDS.find(kind => kind.types.includes(type)) || null;
  const time = (value, fallback) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;

  function normalize(value) {
    const saved = value && typeof value === 'object' ? value : {}, kinds = {};
    for (const kind of KINDS) {
      const item = saved.kinds?.[kind.id] || {};
      kinds[kind.id] = { on: kind.fixed || item.on !== false, pc: typeof item.pc === 'boolean' ? item.pc : kind.pc };
    }
    const quiet = saved.quiet || {};
    return { kinds, due: { evening: time(saved.due?.evening, DUE.evening), morning: time(saved.due?.morning, DUE.morning) }, quiet: { on: quiet.on === true, from: time(quiet.from, QUIET.from), to: time(quiet.to, QUIET.to), holidays: quiet.holidays === true } };
  }

  // 夜をまたぐ時間帯（22:00〜07:00）も扱う。始まりと終わりが同じなら、1日中とはみなさない。
  function isQuiet(quiet, now, holiday = false) {
    const date = new Date(now), minutes = date.getHours() * 60 + date.getMinutes();
    if (quiet.holidays && (holiday || date.getDay() === 0 || date.getDay() === 6)) return true;
    if (!quiet.on) return false;
    const [from, to] = [quiet.from, quiet.to].map(value => { const [hour, minute] = value.split(':').map(Number); return hour * 60 + minute; });
    return from < to ? minutes >= from && minutes < to : from > to && (minutes >= from || minutes < to);
  }

  root.WorkBoardNoticeCore = Object.freeze({ KINDS, kindOfType, normalize, isQuiet });
})(globalThis);
