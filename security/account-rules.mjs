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
// 登録だけできる人。新しいタスクの作成と、コメントの追加のほかは、共有データを書けない。
const isContributor = `${signedIn} && ${role} === 'contributor'`, canPost = `${signedIn} && (${role} === 'editor' || ${role} === 'admin' || ${role} === 'contributor')`;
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
// この更新で、その番号のコメントが新しく足されること。
const addsComment = key => `newData.parent().child('comments/' + ${key}).exists() && !data.parent().child('comments/' + ${key}).exists()`;
// 新しいボードは、いまのボードの管理者だけが、まだ何も無い場所にだけ作れる。
// 作る人・元のボード・最初の管理者・使用ボードの4か所を、1回の更新でまとめて書く。
const boardIsNew = "!root.child('roomsV2/' + $board).exists()";
// b- は別の組織のボード、p- は選んだ人だけが見られる限定プロジェクト。
const boardId = '/^[bp]-[a-z0-9]{20,40}$/';
const creates = access => `${signedIn} && ${boardIsNew} && ${access}.child('origin/by').val() === auth.uid`;

// 受付フォーム。リンクを知っている人は、ログインせずに1件ずつ送れる。送った内容は外からは読めない。
const token = '/^[A-Za-z0-9]{24,40}$/';
const intakeItem = (base, id) => `${base}.child('roomsV2/' + $board + '/intake/' + ${id})`;
const text = (min, max) => ({ '.validate': `newData.isString() && newData.val().length >= ${min} && newData.val().length <= ${max}` });
const adminOf = board => `root.child('roomsV2/' + ${board} + '/access/members/' + auth.uid + '/role').val() === 'admin'`;
const formOf = "root.child('intakeForms/' + newData.child('form').val())";
const HOUR = 3600000, INTAKE_GAP = 3000, INTAKE_PER_DAY = 100;
// 24時間の枠。枠の中なら開始時刻を引き継いで1件足し、過ぎていれば新しい枠を始める。
const gateOpen = `(data.parent().child('from').isNumber() && now < data.parent().child('from').val() + ${24 * HOUR})`;
const personal = child => `'roomsV2/' + $board + '/personal/' + $uid + '/${child}`;

// プロジェクトを限定の場所へ移す・戻す間だけ、管理者が、ほかの人の作った記録を日時や名前ごと写せるようにする。
// 印は2分で切れ、移す更新と同時に消す。印があっても、すでにある記録は書き換えられない。
const moving = `(${isAdmin} && root.child('roomsV2/' + $board + '/access/moving/' + auth.uid).isNumber() && root.child('roomsV2/' + $board + '/access/moving/' + auth.uid).val() > now - 120000)`;
const movedIn = `(!data.exists() && ${moving})`;
// ごみ箱から文書を戻すときも、作った人・日時・版をそのまま書けるようにする。写しは、文書があったときにしか作れない。
const documentBack = `(!data.exists() && (${moving} || (${canEdit} && root.child('roomsV2/' + $board + '/trash/index/document-' + $id).exists())))`;
const placeNow = value => `root.child('roomsV2/' + $board + '/' + ${value}.child('place').val()).exists()`;
const kindIs = kind => `newData.parent().child('kind').val() === '${kind}'`;
const trashPlaces = `(${kindIs('task')} ? 'shared/tasks/' : ${kindIs('schedule')} ? 'shared/schedules/' : ${kindIs('memo')} ? 'shared/businessMemos/' : ${kindIs('knowledge')} ? 'shared/knowledge/' : ${kindIs('project')} ? 'shared/projects/' : 'documents/index/')`;

// 作業時間の記録と、タスクごとの合計（分）。2つは同じ更新で書き、合計の増減が記録の増減と同じときだけ認める。
const logTask = "(newData.exists() ? newData : data).child('task').val()";
const minutesIn = snapshot => `(${snapshot}.child('minutes').isNumber() ? ${snapshot}.child('minutes').val() : 0)`;
const totalIn = base => `${base}.child('workTotals/' + ${logTask})`;
const oldTotal = totalIn("root.child('roomsV2/' + $board)"), newTotal = totalIn('newData.parent().parent()');
const totalMatches = `(${moving} || ${newTotal}.val() === (${oldTotal}.isNumber() ? ${oldTotal}.val() : 0) + ${minutesIn('newData')} - ${minutesIn('data')})`;

// プロジェクトの文書。本文・一覧・版を1回の更新で書き、版の番号が1つずつ続くときだけ認める。
const docBody = "newData.parent().parent().child('body/' + $id)", pastBody = "newData.parent().parent().parent().child('body/' + $id)";
const memberName = `newData.val() === ${member('auth.uid')}.child('name').val()`, kept = 'newData.val() === data.val()';
const addOrRemove = `${canEdit} && (!data.exists() || !newData.exists())`, removeOnly = `${canEdit} && !newData.exists()`;
const isLatest = `$revision === '' + ${pastBody}.child('revision').val()`;

// 招待リンク。1つで1人だけ、期限まで使える。名前と権限は管理者が決め、参加する人は変えられない。
// 参加する人は「招待を使用済みにする」「メンバーに加わる」「使用ボードに足す」の3か所を、1回の更新でまとめて書く。
const inviteToken = '/^[A-Za-z0-9]{32}$/', INVITE_DAYS = 7;
const invited = "root.child('roomsV2/' + $board + '/access/invites/' + newData.child('invite').val())";
const joins = `${isSelf} && !data.exists() && newData.child('invite').isString() && ${invited}.exists() && !${invited}.hasChild('usedBy') && ${invited}.child('expiresAt').val() > now && ${invited}.child('role').val() === newData.child('role').val() && ${invited}.child('name').val() === newData.child('name').val() && newData.parent().parent().child('invites/' + newData.child('invite').val() + '/usedBy').val() === auth.uid`;
const fixed = '(!data.exists() || newData.val() === data.val())';

export const accountRules = {
  roomsV2: {
    $board: {
      access: {
        origin: {
          // 限定プロジェクトがどのボードのものかを、中の人が知るため。
          '.read': canRead,
          '.write': `${signedIn} && ${boardIsNew} && $board.matches(${boardId}) && newData.child('by').val() === auth.uid && ${adminOf("newData.child('from').val()")}`,
          '.validate': "newData.hasChildren(['from', 'by'])",
          from: { '.validate': 'newData.isString() && newData.val().matches(/^[^\\/.#$\\[\\]]{1,60}$/)' },
          by: { '.validate': 'newData.isString()' },
          ...noOther
        },
        moving: { $uid: { '.write': `${isAdmin} && auth.uid === $uid`, '.validate': 'newData.val() === now' } },
        members: {
          // 担当者名から通知の届け先を引くため、同じボードの利用者どうしは一覧を読める。
          '.read': canRead,
          $uid: {
            // 管理者が誤って自分を外し、管理できる人がいなくなることを防ぐ。
            '.write': `(${isAdmin} && auth.uid !== $uid) || (${creates('newData.parent().parent()')} && auth.uid === $uid && newData.child('role').val() === 'admin') || (${joins})`,
            '.validate': "newData.hasChildren(['role', 'name'])",
            role: { '.validate': "newData.val() === 'admin' || newData.val() === 'editor' || newData.val() === 'contributor' || newData.val() === 'viewer'" },
            name: { '.validate': name },
            // どの招待で加わったか。管理者が権限を変えても残してよい。
            invite: { '.validate': `newData.isString() && newData.val().matches(${inviteToken})` },
            ...noOther
          }
        },
        invites: {
          '.read': isAdmin,
          $token: {
            // リンクの文字列を知っている人だけが、その1件を開ける。一覧は管理者だけが読める。
            '.read': true,
            '.write': `(${isAdmin} && (!newData.exists() || (!data.exists() && !newData.hasChild('usedBy')))) || (${signedIn} && data.exists() && !data.hasChild('usedBy') && data.child('expiresAt').val() > now && newData.child('usedBy').val() === auth.uid && newData.parent().parent().child('members/' + auth.uid + '/invite').val() === $token)`,
            '.validate': `$token.matches(${inviteToken}) && newData.hasChildren(['board', 'role', 'name', 'by', 'createdAt', 'expiresAt'])`,
            board: { '.validate': `newData.isString() && newData.val().length <= 40 && ${fixed}` },
            role: { '.validate': `(newData.val() === 'editor' || newData.val() === 'contributor' || newData.val() === 'viewer') && ${fixed}` },
            name: { '.validate': `${name} && ${fixed}` },
            by: { '.validate': `data.exists() ? newData.val() === data.val() : newData.val() === ${member('auth.uid')}.child('name').val()` },
            createdAt: { '.validate': 'newData.val() === (data.exists() ? data.val() : now)' },
            expiresAt: { '.validate': `newData.isNumber() && (data.exists() ? newData.val() === data.val() : newData.val() > now && newData.val() <= now + ${INVITE_DAYS * 24} * 3600000)` },
            usedBy: { '.validate': 'newData.val() === auth.uid' }, usedAt: { '.validate': 'newData.val() === now' },
            ...noOther
          }
        },
        requests: {
          '.read': isAdmin,
          $uid: {
            '.read': isSelf,
            '.write': `(${isSelf} && !data.exists() && newData.exists() && root.child('roomsV2/' + $board + '/access/members').exists()) || ((${isSelf} || ${isAdmin}) && !newData.exists())`,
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
        tasks: {
          '.indexOn': ['status', 'assignee', 'priority', 'dueDate', 'updatedAt'],
          $id: {
            '.write': `${isContributor} && !data.exists() && newData.child('title').isString() && newData.child('createdBy').val() === ${member('auth.uid')}.child('name').val() && newData.child('revision').val() === 1`,
            // コメントは最後に1件ずつ足す。版は、コメントを足す更新でだけ、1つ進められる。
            comments: { $n: { '.write': `${isContributor} && $n.matches(/^[0-9]{1,6}$/) && !data.exists() && data.parent().parent().exists() && newData.parent().parent().child('lastComment').val() === $n && newData.parent().parent().child('revision').val() !== data.parent().parent().child('revision').val() && newData.child('author').val() === ${member('auth.uid')}.child('name').val() && newData.child('text').isString() && newData.child('text').val().length >= 1 && newData.child('text').val().length <= 6000 && newData.child('createdAt').isNumber() && newData.child('createdAt').val() <= now + 600000 && !newData.hasChild('changes') && !newData.hasChild('reactions') && !newData.hasChild('deletedAt')` } },
            lastComment: { '.write': `${isContributor} && newData.isString() && ${addsComment('newData.val()')}` },
            revision: { '.write': `${isContributor} && newData.val() === (data.isNumber() ? data.val() : 0) + 1 && ${addsComment("newData.parent().child('lastComment').val()")}` }
          }
        },
        // 登録と一緒に決めた開始日。自分が登録したタスクに、1回だけ付けられる。
        taskStarts: { $id: { '.write': `${isContributor} && !data.exists() && newData.exists() && root.child('roomsV2/' + $board + '/shared/tasks/' + $id + '/createdBy').val() === ${member('auth.uid')}.child('name').val()` } }
      },
      // みんなで使う検索条件。作れるのは編集者以上、直す・消すのは作った人と管理者。
      views: {
        '.read': canRead,
        $id: {
          '.write': `${canEdit} && (!data.exists() || data.child('by').val() === auth.uid || ${role} === 'admin')`,
          '.validate': "$id.matches(/^[A-Za-z0-9-]{8,60}$/) && newData.hasChildren(['name', 'query', 'by', 'updatedAt'])",
          name: text(1, 40), query: text(0, 6000), view: text(2, 2000), byName: text(1, 12),
          by: { '.validate': 'newData.val() === (data.exists() ? data.val() : auth.uid)' },
          updatedAt: { '.validate': 'newData.val() === now' },
          ...noOther
        }
      },
      // タスクを見守る人。加える・外すのは本人だけ。
      watchers: {
        '.read': canRead,
        $task: {
          $uid: {
            '.write': `(${isOwner}) || ${moving}`,
            '.validate': `newData.val() === ${member('$uid')}.child('name').val()`
          }
        }
      },
      // 記録できるのは編集者以上。直す・消すのは記録した本人と管理者。
      worklogs: {
        '.read': canRead,
        '.indexOn': ['task', 'date'],
        $id: {
          '.write': `${canEdit} && (data.exists() ? (data.child('uid').val() === auth.uid || ${role} === 'admin') : (newData.child('uid').val() === auth.uid || ${moving})) && ${totalMatches}`,
          '.validate': "$id.matches(/^[A-Za-z0-9-]{8,60}$/) && newData.hasChildren(['task', 'uid', 'by', 'date', 'minutes', 'createdAt', 'updatedAt'])",
          task: { '.validate': 'newData.isString() && newData.val().matches(/^[^\\/.#$\\[\\]]{1,80}$/) && (!data.exists() || newData.val() === data.val())' },
          uid: { '.validate': '!data.exists() || newData.val() === data.val()' },
          by: { '.validate': `newData.val() === (data.exists() ? data.val() : ${member('auth.uid')}.child('name').val()) || ${movedIn}` },
          date: { '.validate': 'newData.isString() && newData.val().matches(/^20[0-9]{2}-[01][0-9]-[0-3][0-9]$/)' },
          minutes: { '.validate': 'newData.isNumber() && newData.val() >= 1 && newData.val() <= 1440 && newData.val() % 1 === 0' },
          note: text(1, 100),
          createdAt: { '.validate': `newData.val() === (data.exists() ? data.val() : now) || ${movedIn}` },
          updatedAt: { '.validate': `newData.val() === now || ${movedIn}` },
          ...noOther
        }
      },
      // 操作の記録。使っている人が本人の名前と今の時刻で1件ずつ足すだけで、直せない。消せるのは、1年より古い記録を管理者が整理するときだけ。
      audit: {
        '.read': isAdmin, '.indexOn': ['at'],
        $id: {
          '.write': `(${canRead} && !data.exists() && newData.exists()) || (${isAdmin} && data.exists() && !newData.exists() && data.child('at').val() < now - ${365 * 24 * HOUR})`,
          '.validate': "newData.hasChildren(['at', 'uid', 'name', 'action', 'target'])",
          at: { '.validate': 'newData.val() === now' },
          uid: { '.validate': 'newData.val() === auth.uid' },
          name: { '.validate': memberName },
          action: { '.validate': 'newData.isString() && newData.val().matches(/^[a-z]{1,20}[.][a-z-]{1,30}$/)' },
          target: text(1, 120), detail: text(1, 80),
          ...noOther
        }
      },
      workTotals: {
        '.read': canRead,
        $task: { '.write': canEdit, '.validate': 'newData.isNumber() && newData.val() >= 0' }
      },
      // プロジェクトのひな形。共有データ全体を読み書きする処理（削除など）に中身を含めないよう、shared の外に置く。
      projectTemplates: {
        '.read': canRead,
        index: {
          $id: {
            '.write': canEdit,
            '.validate': "newData.hasChildren(['name', 'count', 'by', 'savedAt']) && newData.parent().parent().child('body/' + $id).exists()",
            name: text(1, 40), color: text(1, 20), by: text(1, 12),
            count: { '.validate': 'newData.isNumber() && newData.val() >= 1 && newData.val() <= 200' },
            savedAt: { '.validate': 'newData.val() === now' },
            ...noOther
          }
        },
        body: { $id: { '.write': canEdit, ...text(2, 400000) } },
        ...noOther
      },
      // 添付の一覧。書くのはサーバー（workboard-files）だけなので、書き込みの許可は置かない。
      files: { '.read': canRead },
      documents: {
        '.read': canRead,
        index: {
          $id: {
            '.write': canEdit,
            '.validate': `$id.matches(/^[A-Za-z0-9-]{8,60}$/) && newData.hasChildren(['project', 'title', 'order', 'revision', 'size', 'by', 'createdAt', 'updatedAt']) && ${docBody}.exists()`,
            project: text(1, 80), title: text(1, 100), parent: text(1, 80), tasks: text(1, 1400),
            order: { '.validate': 'newData.isNumber()' }, size: { '.validate': 'newData.isNumber()' },
            revision: { '.validate': "newData.val() === newData.parent().parent().parent().child('body/' + $id + '/revision').val()" },
            by: { '.validate': `${kept} || ${memberName} || ${documentBack}` },
            createdAt: { '.validate': `newData.val() === (data.exists() ? data.val() : now) || ${documentBack}` },
            updatedAt: { '.validate': `${kept} || newData.val() === now || ${documentBack}` },
            ...noOther
          }
        },
        body: {
          $id: {
            '.write': canEdit,
            '.validate': "newData.hasChildren(['text', 'revision', 'by', 'uid', 'at', 'since']) && newData.parent().parent().child('index/' + $id + '/revision').val() === newData.child('revision').val()",
            text: text(0, 100000),
            revision: { '.validate': `newData.val() === (data.exists() ? data.val() + 1 : 1) || (newData.isNumber() && ${documentBack})` },
            by: { '.validate': `${memberName} || ${documentBack}` }, uid: { '.validate': `newData.val() === auth.uid || ${documentBack}` },
            at: { '.validate': `newData.val() === now || ${documentBack}` }, since: { '.validate': `newData.val() === now || ${kept} || ${documentBack}` },
            ...noOther
          }
        },
        // 残した版は、後から書き換えられない。古い版の整理と、文書ごと消すときだけ消せる。
        history: {
          $id: {
            '.write': removeOnly,
            $revision: {
              '.write': addOrRemove,
              '.validate': `newData.hasChildren(['by', 'uid', 'at', 'size']) && (${isLatest} || ${moving} || ${documentBack})`,
              by: { '.validate': `${memberName} || ${documentBack}` }, uid: { '.validate': `newData.val() === auth.uid || ${documentBack}` }, at: { '.validate': `newData.val() === now || ${documentBack}` },
              size: { '.validate': 'newData.isNumber()' }, from: { '.validate': 'newData.isNumber()' },
              ...noOther
            }
          }
        },
        text: { $id: { '.write': removeOnly, $revision: { '.write': addOrRemove, '.validate': `(${isLatest} && newData.val() === ${pastBody}.child('text').val()) || (newData.isString() && ${documentBack})` } } },
        // 編集中の印。付ける・外すのは本人だけ。文書を消すときは一緒に消す。
        editing: {
          $id: {
            '.write': removeOnly,
            $uid: {
              '.write': `${isOwner} && ${canEdit}`, '.validate': "newData.hasChildren(['name', 'at'])",
              name: { '.validate': memberName }, at: { '.validate': 'newData.val() === now' },
              ...noOther
            }
          }
        },
        ...noOther
      },
      // ごみ箱。消す前の写しを置く。元がまだある間だけ置け、元へ戻す更新と、管理者が完全に消すときだけ外せる。
      trash: {
        '.read': canRead,
        index: {
          '.indexOn': ['at'],
          $key: {
            '.write': `${canEdit} && (newData.exists() ? (!data.exists() || ${placeNow('data')}) : (!data.exists() || ${isAdmin} || newData.parent().parent().parent().child(data.child('place').val()).exists()))`,
            '.validate': `$key === newData.child('kind').val() + '-' + newData.child('ref').val() && newData.hasChildren(['at', 'by', 'uid', 'kind', 'ref', 'place', 'title', 'group']) && newData.parent().parent().child('body/' + $key).exists() && (${placeNow('newData')} || ${movedIn})`,
            at: { '.validate': `newData.val() === now || ${movedIn}` }, by: { '.validate': `${memberName} || ${movedIn}` }, uid: { '.validate': `newData.val() === auth.uid || ${movedIn}` },
            kind: { '.validate': 'newData.isString() && newData.val().matches(/^(task|schedule|memo|knowledge|document|project)$/)' }, ref: text(1, 120),
            place: { '.validate': `newData.val() === ${trashPlaces} + newData.parent().child('ref').val()` },
            title: text(1, 120), group: text(1, 60), project: text(1, 80), number: { '.validate': 'newData.isNumber()' },
            ...noOther
          }
        },
        // 中身だけを、後から書き換えることはできない。
        body: { $key: { '.write': `${canEdit} && (newData.exists() ? (newData.parent().parent().child('index/' + $key + '/at').val() === now || ${movedIn}) : !newData.parent().parent().child('index/' + $key).exists())`, ...text(2, 3000000) } },
        ...noOther
      },
      intake: {
        '.read': canRead,
        '.indexOn': ['createdAt'],
        $id: {
          '.write': `(${canEdit} && data.exists()) || (!data.exists() && newData.child('status').val() === 'new' && !newData.hasChild('taskId') && !newData.hasChild('handledBy') && !newData.hasChild('reply') && ${formOf}.child('enabled').val() === true && ${formOf}.child('board').val() === $board && newData.parent().parent().parent().parent().child('intakeForms/' + newData.child('form').val() + '/gate/last').val() === $id)`,
          '.validate': `$id.matches(${token}) && newData.hasChildren(['form', 'title', 'body', 'name', 'status', 'createdAt'])`,
          form: { '.validate': `newData.isString() && newData.val().matches(${token}) && (!data.exists() || newData.val() === data.val())` },
          title: text(1, 80), body: text(1, 3000), name: text(1, 40), contact: text(0, 100),
          dept: text(1, 40), kind: text(1, 40), due: { '.validate': 'newData.isString() && newData.val().matches(/^20[0-9]{2}-[01][0-9]-[0-3][0-9]$/)' },
          // プロジェクトに足した項目への答え（文字列にした一覧）
          reply: text(1, 500), extra: text(1, 6000),
          status: { '.validate': "newData.val() === 'new' || newData.val() === 'task' || newData.val() === 'declined' || newData.val() === 'done'" },
          createdAt: { '.validate': 'newData.val() === (data.exists() ? data.val() : now)' },
          taskId: text(1, 80), handledBy: text(1, 12), updatedAt: { '.validate': 'newData.val() === now || newData.val() === data.val()' },
          ...noOther
        }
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
              '.write': `${canPost} && !data.exists() && newData.child('from').val() === auth.uid && ${member('$uid')}.exists()`
            }
          }
        }
      }
    }
  },
  userBoards: {
    $uid: {
      '.read': isSelf,
      $board: {
        '.write': `(${isAdmin}) || (${creates("newData.parent().parent().parent().child('roomsV2/' + $board + '/access')")} && auth.uid === $uid && newData.exists()) || (${isSelf} && newData.exists() && newData.parent().parent().parent().child('roomsV2/' + $board + '/access/members/' + auth.uid).exists())`,
        '.validate': 'newData.val() === true'
      }
    }
  },
  intakeForms: {
    $token: {
      // 一覧は誰にも読めない。リンクの文字列を知っている人だけが、そのフォームを開ける。
      '.read': true,
      '.write': `${signedIn} && (!data.exists() || ${adminOf("data.child('board').val()")}) && (!newData.exists() || ${adminOf("newData.child('board').val()")})`,
      '.validate': `$token.matches(${token}) && newData.hasChildren(['board', 'enabled', 'title', 'createdAt'])`,
      board: { '.validate': 'newData.isString() && newData.val().matches(/^[^\\/.#$\\[\\]]{1,60}$/) && (!data.exists() || newData.val() === data.val())' },
      enabled: { '.validate': 'newData.isBoolean()' },
      title: text(1, 60), description: text(0, 500),
      // 送る人に尋ねる項目。kinds は選択肢を改行で区切ったもの。
      askDept: { '.validate': 'newData.isBoolean()' }, askDue: { '.validate': 'newData.isBoolean()' }, kinds: text(0, 500),
      // 尋ねる「追加の項目」と、その項目があるプロジェクト
      asks: text(1, 6000), project: text(1, 80),
      createdAt: { '.validate': 'newData.val() === now || newData.val() === data.val()' },
      gate: {
        // 新しい受付と同時にだけ進められる。間隔と件数の上限をここで守る。
        '.write': "newData.exists() && data.parent().child('enabled').val() === true",
        '.validate': "newData.hasChildren(['at', 'from', 'count', 'last'])",
        at: { '.validate': `newData.val() === now && (!data.exists() || now >= data.val() + ${INTAKE_GAP})` },
        from: { '.validate': `newData.val() === (${gateOpen} ? data.val() : now)` },
        count: { '.validate': `newData.val() === (${gateOpen} ? data.val() + 1 : 1) && newData.val() <= ${INTAKE_PER_DAY}` },
        last: { '.validate': `newData.isString() && newData.val().matches(${token}) && !root.child('roomsV2/' + newData.parent().parent().child('board').val() + '/intake/' + newData.val()).exists() && newData.parent().parent().parent().parent().child('roomsV2/' + newData.parent().parent().child('board').val() + '/intake/' + newData.val() + '/createdAt').val() === now` },
        ...noOther
      },
      ...noOther
    }
  },
  intakeStatus: {
    $board: {
      $id: {
        // 送った人は、控えの番号を使って状況と返信だけを確認できる。送られた内容は返さない。
        '.read': true,
        '.write': `newData.exists() && ((${canEdit} && ${intakeItem('root', '$id')}.exists()) || (!data.exists() && newData.child('status').val() === 'new' && !newData.hasChild('reply') && !${intakeItem('root', '$id')}.exists() && ${intakeItem('newData.parent().parent().parent()', '$id')}.child('createdAt').val() === now))`,
        '.validate': "newData.hasChildren(['status', 'updatedAt'])",
        status: { '.validate': "newData.val() === 'new' || newData.val() === 'task' || newData.val() === 'declined' || newData.val() === 'done'" },
        updatedAt: { '.validate': 'newData.val() === now' },
        reply: text(1, 500),
        ...noOther
      }
    }
  }
};

// 旧保存場所（rooms）の許可を外し、ログイン方式の許可へ置き換える。メッセージ機能の許可は変えない。
export function composeAccountRules(live) {
  const current = live?.rules;
  if (!current || typeof current !== 'object' || Array.isArray(current)) throw new TypeError('Rules の書き出しを確認してください。');
  const known = ['.read', '.write', 'rooms', 'roomsV2', 'userBoards', 'intakeForms', 'intakeStatus',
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
