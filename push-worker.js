// ボードを閉じている間に届いたお知らせの表示と、スマートフォンの「共有」から届いた内容の受け取りだけを受け持つ。
// 画面の部品を端末へ控える処理は、古い画面が残るため置かない。
'use strict';

// 件名や名前は届かない。種類ごとに決めた言葉だけを出す。
const TEXT = Object.freeze({
  schedule: 'まもなく予定の時刻です。',
  reminder: '確認リマインダーの時刻です。',
  assign: '担当になりました。',
  mention: 'メンションか返信があります。',
  due: '期限の近いタスクがあります。',
  test: 'この端末で、閉じていてもお知らせを受け取れます。'
});
const APP = 'Matoria';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function show(message) {
  const kind = TEXT[message.kind] ? message.kind : '', tag = String(message.tag || 'work-board');
  // 開いている画面が、件名の入った同じお知らせを先に出していれば、それを残す。
  const [shown] = await self.registration.getNotifications({ tag });
  if (shown) return self.registration.showNotification(shown.title, { body: shown.body, tag, icon: shown.icon, data: shown.data, requireInteraction: true, silent: true });
  return self.registration.showNotification(APP, {
    body: TEXT[kind] || 'お知らせがあります。', tag, icon: 'assets/matoria-app-192.png', renotify: true, requireInteraction: true,
    data: { board: String(message.board || ''), kind: kind === 'schedule' || kind === 'due' ? kind : ['reminder', 'assign', 'mention'].includes(kind) ? 'task' : '', id: String(message.item || ''), key: tag }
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

// 「共有」から届いた内容は、サーバーへ送らずに端末の中へ置き、ボードを開く。読むのは origin-app-entry.js。
// ログインが必要なときも、ログインした後に読まれるまで残る。
async function receiveShare(request) {
  const home = new URL('./', self.registration.scope);
  try {
    const form = await request.formData(), field = name => String(form.get(name) || '').slice(0, 4000);
    const cache = await caches.open('matomia-share');
    await cache.put('shared', new Response(JSON.stringify({ title: field('title'), text: field('text'), url: field('url'), at: Date.now() })));
  } catch (error) { console.warn('共有された内容を受け取れませんでした', error); }
  return Response.redirect(home.href, 303);
}
self.addEventListener('fetch', event => {
  if (event.request.method === 'POST' && event.request.url === new URL('./share', self.registration.scope).href) event.respondWith(receiveShare(event.request));
});
