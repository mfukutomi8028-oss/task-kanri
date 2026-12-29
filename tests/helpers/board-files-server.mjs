// 画面の通しの検査で使う、添付のサーバー。判断は本番と同じ処理が行い、Firebaseはエミュレータ、Supabaseは記憶だけの代わりにつなぐ。
import { createBoardFilesAdapters } from '../../security/board-files-runtime.mjs';
import { createBoardFilesHandler } from '../../security/board-files.mjs';
import { createFakeAttachmentStore } from '../../test-harness/fake-attachment-store.mjs';
import { putDb, readDb, deleteDb } from './board-login.mjs';

const ENDPOINT = 'https://files.example.test/', ORIGIN = 'https://board.example.test';
// エミュレータのログインの印は署名が無いので、中身だけを読む。
const verifyIdToken = async token => { const value = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); return { ...value, uid: value.user_id }; };
export function createFilesServer() {
  const store = createFakeAttachmentStore(), calls = [];
  const database = { ref: (path = '') => ({ get: async () => { const value = await readDb(path); return { val: () => value }; },
    update: async values => { for (const [path, value] of Object.entries(values)) await (value === null ? deleteDb(path) : putDb(path, value)); } }) };
  const handle = createBoardFilesHandler({ allowedOrigins: [ORIGIN], service: createBoardFilesAdapters({ auth: { verifyIdToken }, database, supabase: store.supabase }) });
  async function connect(page) {
    await page.addInitScript(endpoint => Object.defineProperty(window, 'WORK_BOARD_FILES', { configurable: true, get: () => ({ enabled: true, endpoint }), set() {} }), ENDPOINT);
    await page.route(`${ENDPOINT}**`, async route => {
      const request = route.request(), headers = { ...await request.allHeaders(), origin: ORIGIN };
      const upload = headers['x-workboard-upload'];
      calls.push(upload ? 'upload' : request.method() === 'POST' ? JSON.parse(request.postData()).action : 'preflight');
      for (const name of Object.keys(headers)) if (name.startsWith(':')) delete headers[name];
      const body = request.postDataBuffer(), response = await handle(new Request(ENDPOINT, { method: request.method(), headers, ...(body ? { body: new Blob([body]).stream(), duplex: 'half' } : {}) }));
      await route.fulfill({ status: response.status, headers: { ...Object.fromEntries(response.headers), 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: Buffer.from(await response.arrayBuffer()) });
    });
  }
  return { ...store, calls, connect };
}
