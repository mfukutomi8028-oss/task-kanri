// 画面の通しの検査で使う、管理者ボードのサーバー。判断と削除は本番と同じ処理が、合成データに対して行う。アカウントの削除と計測だけは控えに置き換える。
import { createBoardSiteAdapters } from '../../security/board-site-runtime.mjs';
import { createBoardSiteHandler } from '../../security/board-site.mjs';
import { createFakeSiteStore } from '../../test-harness/fake-site-store.mjs';
import { deleteDb, putDb, readDb } from './board-login.mjs';

const ENDPOINT = 'https://site.example.test/', ORIGIN = 'https://board.example.test';
const verifyToken = async token => { const value = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); return { ...value, uid: value.user_id }; };
export function createSiteServer({ clock = Date.now, metrics = {} } = {}) {
  const store = createFakeSiteStore({ clock }), accounts = [];
  const snapshot = value => ({ val: () => value });
  const ref = (path = '') => ({
    get: async () => snapshot(await readDb(path)), remove: () => deleteDb(path), push: () => ({ key: `server-${Date.now()}` }),
    update: async changes => { for (const [key, value] of Object.entries(changes)) await (value === null ? deleteDb(key) : putDb(key, value)); },
    orderByChild: field => ({ equalTo: value => ({ get: async () => snapshot(Object.fromEntries(Object.entries(await readDb(path) || {}).filter(([, item]) => item[field] === value))) }) })
  });
  const fetchImpl = async url => {
    if (url.includes('/roomsV2.json')) return Response.json(Object.fromEntries(Object.keys(await readDb('roomsV2') || {}).map(key => [key, true])));
    // 自動の控え：一覧と、1か所ずつの中身。
    const tree = /^https:\/\/demo\.firebaseio\.com\/([^?]*)\.json(\?shallow=true)?$/.exec(url);
    if (tree) { const value = await readDb(decodeURIComponent(tree[1])); return Response.json(tree[2] && value ? Object.fromEntries(Object.keys(value).map(key => [key, true])) : value); }
    const value = Object.entries(metrics).find(([name]) => decodeURIComponent(url).includes(name))?.[1];
    return Response.json(value === undefined ? {} : { timeSeries: [{ points: [{ value: { int64Value: String(value) } }] }] });
  };
  const never = async () => { throw new Error('この検査では使わない'); };
  const auth = { deleteUsers: async ids => { accounts.push(...ids); return { failureCount: 0 }; }, updateUser: never, getUserByEmail: never,
    projectConfigManager: () => ({ getProjectConfig: async () => ({ multiFactorConfig: { state: 'ENABLED', providerConfigs: [{ state: 'ENABLED', totpProviderConfig: { adjacentIntervals: 1 } }] } }), updateProjectConfig: never }) };
  const handle = createBoardSiteHandler({ allowedOrigins: [ORIGIN], service: createBoardSiteAdapters({ auth, verifyToken, database: { ref },
    supabase: store.supabase, projectId: 'demo', databaseURL: 'https://demo.firebaseio.com', getAccessToken: async () => ({ access_token: 'server' }), fetchImpl, clock }) });
  async function connect(page) {
    await page.addInitScript(endpoint => Object.defineProperty(window, 'WORK_BOARD_SITE', { configurable: true, get: () => ({ enabled: true, endpoint }), set() {} }), ENDPOINT);
    await page.route(`${ENDPOINT}**`, async route => {
      const request = route.request(), headers = { ...await request.allHeaders(), origin: ORIGIN }, body = request.postData();
      for (const name of Object.keys(headers)) if (name.startsWith(':')) delete headers[name];
      const response = await handle(new Request(ENDPOINT, { method: request.method(), headers, ...(body ? { body } : {}) }));
      await route.fulfill({ status: response.status, headers: { ...Object.fromEntries(response.headers), 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: Buffer.from(await response.arrayBuffer()) });
    });
  }
  return { ...store, accounts, connect, tick: () => handle(new Request(ENDPOINT, { method: 'POST', body: '{"action": "tick"}' })) };
}
