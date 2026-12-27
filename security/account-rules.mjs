// ログイン方式の Realtime Database Rules を組み立てる。
// `node security/account-rules.mjs --write` で firebase-rules.json を更新する。
// 切替時は、本番の現行 Rules を書き出したファイルから反映用の候補を作る:
//   node security/account-rules.mjs <本番の書き出し.json> <新しい候補.json>
// このプログラムは本番へ接続せず、反映もしない。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RULES_FILE = fileURLToPath(new URL('../firebase-rules.json', import.meta.url));

// メッセージ機能の旧方式が作った匿名の利用者は、ログイン済みとして扱わない。
const signedIn = "auth != null && auth.token.firebase.sign_in_provider === 'password'";
const member = uid => `root.child('roomsV2/' + $board + '/access/members/' + ${uid})`;
const role = `${member('auth.uid')}.child('role').val()`;
const isSelf = `${signedIn} && auth.uid === $uid`;
const canRead = `${signedIn} && ${member('auth.uid')}.exists()`;
const canEdit = `${signedIn} && (${role} === 'editor' || ${role} === 'admin')`;
const isAdmin = `${signedIn} && ${role} === 'admin'`;
const isOwner = `${isSelf} && ${member('$uid')}.exists()`;
const name = 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 12';
const noOther = { $other: { '.validate': false } };

// 個人データと共有データを1回の更新で変えるとき、変更前の版をここへ添える。
// root は書き込み前の状態なので、別の端末が先に変えていれば更新全体が拒否される。
const unchanged = target => {
  const current = `root.child(${target})`, revision = `${current}.child('revision')`;
  return `newData.isNumber() && newData.val() === (${current}.exists() ? (${revision}.isNumber() ? ${revision}.val() : 0) : -1)`;
};
const personal = child => `'roomsV2/' + $board + '/personal/' + $uid + '/${child}`;

export const accountRules = {
  roomsV2: {
    $board: {
      access: {
        members: {
          // 担当者名から通知の届け先を引くため、同じボードの利用者どうしは一覧を読める。
          '.read': canRead,
          $uid: {
            // 管理者が誤って自分を外し、管理できる人がいなくなることを防ぐ。
            '.write': `${isAdmin} && auth.uid !== $uid`,
            '.validate': "newData.hasChildren(['role', 'name'])",
            role: { '.validate': "newData.val() === 'admin' || newData.val() === 'editor' || newData.val() === 'viewer'" },
            name: { '.validate': name },
            ...noOther
          }
        },
        requests: {
          '.read': isAdmin,
          $uid: {
            '.read': isSelf,
            '.write': `(${isSelf} && !data.exists() && newData.exists()) || (${isAdmin} && !newData.exists())`,
            '.validate': "newData.hasChildren(['email', 'name', 'requestedAt'])",
            email: { '.validate': 'newData.val() === auth.token.email' },
            name: { '.validate': name },
            requestedAt: { '.validate': 'newData.val() === now' },
            ...noOther
          }
        }
      },
      shared: {
        '.read': canRead,
        '.write': canEdit,
        tasks: { '.indexOn': ['status', 'assignee', 'priority', 'dueDate', 'updatedAt'] }
      },
      personal: {
        $uid: {
          '.read': isOwner,
          '.write': isOwner,
          writeGuard: {
            tasks: { $id: { '.validate': unchanged("'roomsV2/' + $board + '/shared/tasks/' + $id") } },
            todos: { $id: { '.validate': unchanged(`${personal("todos/' + $id")}`) } },
            statusSettings: { '.validate': unchanged(`${personal("statusSettings'")}`).replace(' : -1)', ' : 0)') },
            ...noOther
          },
          inbox: {
            $event: {
              // 同じボードの編集者は、相手の受信箱へ新しい通知を1件ずつ追加できる。読取と変更はできない。
              '.write': `${canEdit} && !data.exists() && newData.child('from').val() === auth.uid && ${member('$uid')}.exists()`
            }
          }
        }
      }
    }
  },
  userBoards: {
    $uid: {
      '.read': isSelf,
      $board: { '.write': isAdmin, '.validate': 'newData.val() === true' }
    }
  }
};

// 旧保存場所（rooms）の許可を外し、ログイン方式の許可へ置き換える。メッセージ機能の許可は変えない。
export function composeAccountRules(live) {
  const current = live?.rules;
  if (!current || typeof current !== 'object' || Array.isArray(current)) throw new TypeError('Rules の書き出しを確認してください。');
  const known = ['.read', '.write', 'rooms', 'roomsV2', 'userBoards',
    'messagingAccessV1', 'messagingV1', 'messagingRosterV1', 'messagingControlV1'];
  const unknown = Object.keys(current).filter(key => !known.includes(key));
  if (unknown.length) throw new Error(`内容を確認していない許可があります: ${unknown.join(', ')}`);
  const messaging = Object.fromEntries(Object.entries(current).filter(([key]) => key.startsWith('messaging')));
  return { rules: { '.read': false, '.write': false, ...structuredClone(accountRules), ...structuredClone(messaging) } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [source, output, ...extra] = process.argv.slice(2);
  const text = value => `${JSON.stringify(value, null, 2)}\n`;
  if (source === '--write' && !output) {
    fs.writeFileSync(RULES_FILE, text(composeAccountRules({ rules: {} })));
    console.log('firebase-rules.json を更新しました。');
  } else if (source && output && !extra.length) {
    const candidate = composeAccountRules(JSON.parse(fs.readFileSync(source, 'utf8')));
    fs.writeFileSync(output, text(candidate), { flag: 'wx' });
    console.log('候補を作成しました。本番の設定は変更していません。');
  } else {
    console.error('使い方: node security/account-rules.mjs <本番の書き出し.json> <新しい候補.json>');
    process.exitCode = 1;
  }
}
