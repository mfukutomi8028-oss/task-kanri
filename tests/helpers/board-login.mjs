// Firebase Emulator だけで使う、合成アカウントの準備とログイン。
// 本番の Rules（firebase-rules.json）をそのまま適用し、アカウントもここで作る。
import fs from 'node:fs';
import path from 'node:path';

const HOST = '127.0.0.1', DATABASE_PORT = 9000, AUTH_PORT = 9099;
export const PASSWORD = 'synthetic-pass-1';
const RULES = new URL('../../firebase-rules.json', import.meta.url);
const OWNER = { Authorization: 'Bearer owner', 'content-type': 'application/json' };

// 表示名ごとに決まった利用者番号を使い、テストから保存場所を組み立てられるようにする。
export const uidOf = name => `u${Buffer.from(name).toString('hex').slice(0, 24)}`;
export const emailOf = name => `${uidOf(name)}@example.com`;

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, headers: OWNER });
  const text = await response.text();
  if (!response.ok) throw new Error(`${options.method || 'GET'} ${url}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
export function database(project, child, method = 'GET', value) {
  const target = child.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return request(`http://${HOST}:${DATABASE_PORT}/${target}.json?ns=${project}`,
    { method, body: value === undefined ? undefined : JSON.stringify(value) });
}

export async function createAccount(project, name) {
  const base = `http://${HOST}:${AUTH_PORT}/identitytoolkit.googleapis.com/v1/projects/${project}/accounts`;
  // 作り直すと、並行して動く別の検査のログインが切れるため、既にあればそのまま使う。
  await request(base, { method: 'POST', body: JSON.stringify({ localId: uidOf(name), email: emailOf(name), password: PASSWORD }) })
    .catch(error => { if (!/DUPLICATE_LOCAL_ID|EMAIL_EXISTS/.test(error.message)) throw error; });
}

// members: { 表示名: 'admin' | 'editor' | 'viewer' }
export async function prepareBoard(project, room, members) {
  await request(`http://${HOST}:${DATABASE_PORT}/.settings/rules.json?ns=${project}`,
    { method: 'PUT', body: fs.readFileSync(RULES, 'utf8') });
  for (const [name, role] of Object.entries(members)) {
    await createAccount(project, name);
    await database(project, `roomsV2/${room}/access/members/${uidOf(name)}`, 'PUT', { role, name });
    await database(project, `userBoards/${uidOf(name)}/${room}`, 'PUT', true);
  }
}

// gstatic へ接続できない環境では、npm で取得した同じ版の配布ファイルを使う。
export async function serveFirebaseSdk(target) {
  const directory = process.env.WORK_BOARD_FIREBASE_SDK_DIR;
  if (!directory) return;
  await target.route('https://www.gstatic.com/firebasejs/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: fs.readFileSync(path.join(directory, path.basename(new URL(route.request().url()).pathname)))
  }));
}

export async function login(page, name) {
  await page.locator('#boardSessionEmail').fill(emailOf(name));
  await page.locator('#boardSessionPassword').fill(PASSWORD);
  await page.getByRole('button', { name: 'ログイン', exact: true }).click();
}

// 複数の検査が共有する、合成データ用のボード。
const PROJECT = 'demo-task-kanri';
export const readDb = child => database(PROJECT, child);
export const putDb = (child, value) => database(PROJECT, child, 'PUT', value);
export const deleteDb = child => database(PROJECT, child, 'DELETE');
export const sharedPath = room => `roomsV2/${room}/shared`;
export const personalPath = (room, name) => `roomsV2/${room}/personal/${uidOf(name)}`;
export async function resetBoard(room, members = { 福冨: 'admin', 森井: 'editor', 佐藤: 'editor', 土屋: 'editor' }) {
  await deleteDb(`roomsV2/${room}`);
  await prepareBoard(PROJECT, room, members);
}
// 画面の初期設定（systemTaskUser）と同じ人でログインし、ボードを開く。
export async function openBoard(page, room) {
  await serveFirebaseSdk(page);
  await page.goto(`/?room=${encodeURIComponent(room)}`, { waitUntil: 'domcontentloaded' });
  await login(page, await page.evaluate(() => localStorage.getItem('systemTaskUser')));
}
