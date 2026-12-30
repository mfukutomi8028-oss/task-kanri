// 画面の通しの検査で使う、閉じていても届くお知らせのサーバー。判断は本番と同じ処理が行い、配信サービスの代わりに送り先を控える。
import { createBoardPushAdapters } from '../../security/board-push-runtime.mjs';
import { createBoardPushHandler } from '../../security/board-push.mjs';
import { createFakePushStore } from '../../test-harness/fake-push-store.mjs';
import { readDb } from './board-login.mjs';

const ENDPOINT = 'https://push.example.test/', ORIGIN = 'https://board.example.test';
const verifyIdToken = async token => { const value = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); return { ...value, uid: value.user_id }; };
export function createPushServer({ clock = Date.now } = {}) {
  const store = createFakePushStore({ clock }), calls = [], delivered = [];
  const database = { ref: (path = '') => ({ get: async () => { const value = await readDb(path); return { val: () => value }; } }) };
  const fetchImpl = async url => { delivered.push(url); return new Response(null, { status: 201 }); };
  const handle = createBoardPushHandler({ allowedOrigins: [ORIGIN], service: createBoardPushAdapters({ auth: { verifyIdToken }, database, supabase: store.supabase, subject: ORIGIN, fetchImpl, clock }) });
  async function connect(page) {
    await page.addInitScript(endpoint => Object.defineProperty(window, 'WORK_BOARD_PUSH', { configurable: true, get: () => ({ enabled: true, endpoint }), set() {} }), ENDPOINT);
    await page.route(`${ENDPOINT}**`, async route => {
      const request = route.request(), headers = { ...await request.allHeaders(), origin: ORIGIN };
      for (const name of Object.keys(headers)) if (name.startsWith(':')) delete headers[name];
      const body = request.postData();
      if (body) calls.push(JSON.parse(body));
      const response = await handle(new Request(ENDPOINT, { method: request.method(), headers, ...(body ? { body } : {}) }));
      await route.fulfill({ status: response.status, headers: { ...Object.fromEntries(response.headers), 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: Buffer.from(await response.arrayBuffer()) });
    });
  }
  // 本番の呼び出しは1分に1回。検査では次の1分まで待たずに、呼ぶたびに新しい1分として扱う。1分に1回しか動かないことは board-push-server.test.mjs が確かめる。
  const tick = () => { for (const row of store.work) row.slot = 0; return handle(new Request(ENDPOINT, { method: 'POST', body: '{"action": "tick"}' })); };
  return { ...store, calls, delivered, connect, tick };
}
