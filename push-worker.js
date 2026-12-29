// ボードを閉じている間に届いたお知らせを出す。受け持つのは表示と、押されたときにボードを開くことだけ。
// 画面の部品を端末へ控える処理は、古い画面が残るため置かない。
'use strict';

// 件名や名前は届かない。種類ごとに決めた言葉だけを出す。
const TEXT = Object.freeze({
  schedule: 'まもなく予定の時刻です。',
  assign: '担当になりました。',
  mention: 'メンションか返信があります。',
  test: 'この端末で、閉じていてもお知らせを受け取れます。'
});
const APP = 'Matomia';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function show(message) {
  const kind = TEXT[message.kind] ? message.kind : '', tag = String(message.tag || 'work-board');
  // 開いている画面が、件名の入った同じお知らせを先に出していれば、それを残す。
  const [shown] = await self.registration.getNotifications({ tag });
  if (shown) return self.registration.showNotification(shown.title, { body: shown.body, tag, icon: shown.icon, data: shown.data, requireInteraction: true, silent: true });
  return self.registration.showNotification(APP, {
    body: TEXT[kind] || 'お知らせがあります。', tag, icon: 'assets/matomia-app-192.png', renotify: true, requireInteraction: true,
    data: { board: String(message.board || ''), kind: kind === 'schedule' ? 'schedule' : kind === 'assign' || kind === 'mention' ? 'task' : '', id: String(message.item || ''), key: tag }
  });
}
self.addEventListener('push', event => {
  let message = {};
  try { message = event.data?.json() || {}; } catch { /* 読めない内容でも、届いたことは知らせる。 */ }
  event.waitUntil(show(message));
});

async function openBoard({ board, kind, id, key }) {
  const home = new URL('./', self.registration.scope);
  const isBoard = client => { const url = new URL(client.url); return [home.pathname, `${home.pathname}index.html`].includes(url.pathname) && url.searchParams.get('room') === board; };
  const opened = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(isBoard);
  if (opened) {
    if (kind) opened.postMessage({ type: 'workboard:open-notice', kind, id, key });
    return opened.focus();
  }
  if (board) home.searchParams.set('room', board);
  if (kind) home.searchParams.set('open', `${kind}.${id}`);
  return self.clients.openWindow(home.href);
}
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(openBoard(event.notification.data || {}));
});
