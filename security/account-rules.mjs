// ログイン方式の Realtime Database Rules を組み立てる。
// `node security/account-rules.mjs --write` で firebase-rules.json を更新する。
// 切替時は、本番の現行 Rules を書き出したファイルから反映用の候補を作る:
//   node security/account-rules.mjs <本番の書き出し.json> <新しい候補.json>
// このプログラムは本番へ接続せず、反映もしない。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RULES_FILE = fileURLToPath(new URL('../firebase-rules.json', import.meta.url));

// ログインの方法は、パスワードか、会社のMicrosoftアカウント（サーバーの isAccount と同じ判定）。
// メッセージ機能の旧方式が作った匿名の利用者は、ログイン済みとして扱わない。
const signedIn = 'auth != null && auth.token.firebase.sign_in_provider.matches(/^(password|microsoft[.]com)$/)';
const member = uid => `root.child('roomsV2/' + $board + '/access/members/' + ${uid})`;
const role = `${member('auth.uid')}.child('role').val()`;
const isSelf = `${signedIn} && auth.uid === $uid`;
// 企業のルーム（1つの企業に1つ）の中に、部署 d- と限定プロジェクト p- を、同じ形の別の場所として置く。
// どちらも origin/company に企業のルームを持つ。Ver.711までに作った限定プロジェクトは from が企業のルーム。
const isSub = '$board.matches(/^[dp]-/)';
const companyFrom = origin => `(${isSub} ? ${origin}.child(${origin}.hasChild('company') ? 'company' : 'from').val() : $board)`;
const company = companyFrom("root.child('roomsV2/' + $board + '/access/origin')");
const running = `!root.child('companies/' + ${company} + '/paused').exists()`;
// 停止中の企業では、誰も読み書きできない。企業を抜けた人は、部署と限定プロジェクトの登録が残っていても入れない。
// 外された端末（ログイン1回ごとの記録 logins に out が付いたもの）からは、読み書きできない。
const loginHere = "'s' + auth.token.auth_time";
const keptInOf = home => `!root.child('roomsV2/' + ${home} + '/access/logins/' + auth.uid + '/' + ${loginHere} + '/out').exists()`, keptIn = keptInOf(company);
// 企業が2段階認証を求めているときは、認証アプリのコードも使ったログインだけを通す。
const usedSecond = 'auth.token.firebase.sign_in_second_factor != null';
const isStrongOf = home => `(!root.child('roomsV2/' + ${home} + '/access/secondFactor').exists() || ${usedSecond})`, isStrong = isStrongOf(company);
// 企業が日数を決めているときは、ログインしてからその日数を過ぎた端末を断る。
const loginDays = home => `root.child('roomsV2/' + ${home} + '/access/loginDays')`, isFreshOf = home => `(!${loginDays(home)}.isNumber() || now < (auth.token.auth_time + ${loginDays(home)}.val() * 86400) * 1000)`, isFresh = isFreshOf(company);
// 部署での権限に終わり（until）を付けた人は、過ぎると読み書きできない。
const inPeriod = `(!${member('auth.uid')}.hasChild('until') || ${member('auth.uid')}.child('until').val() > now)`;
// 社外の人（企業のルームの access/guests）は、決めた1つの部署か限定プロジェクトだけを、決めた日まで使える。企業のほかの場所、会話、名簿には入れない。
const guest = `root.child('roomsV2/' + ${company} + '/access/guests/' + auth.uid)`;
const isGuestHere = `(${guest}.child('place').val() === $board && ${guest}.child('until').val() > now)`;
const isOpen = `${running} && ${keptIn} && ${isStrong} && ${isFresh} && (!${isSub} || (${inPeriod} && (root.child('roomsV2/' + ${company} + '/access/members/' + auth.uid).exists() || ${isGuestHere})))`;
const isListed = `${signedIn} && ${member('auth.uid')}.exists()`;
const isInside = `${isListed} && ${isOpen}`;
// お試し期間（trialEnd）が過ぎた企業は、読むことだけできる。
const trialEnd = `root.child('companies/' + ${company} + '/trialEnd')`, inTerm = `!(${trialEnd}.isNumber() && ${trialEnd}.val() < now)`;
const isWritable = `${isOpen} && ${inTerm}`;
const canEdit = `${signedIn} && (${role} === 'editor' || ${role} === 'admin') && ${isWritable}`;
// 登録だけできる人。新しいタスクの作成と、コメントの追加のほかは、共有データを書けない。
const isContributor = `${signedIn} && ${role} === 'contributor' && ${isWritable}`, canPost = `${signedIn} && (${role} === 'editor' || ${role} === 'admin' || ${role} === 'contributor') && ${isWritable}`;
const isAdmin = `${signedIn} && ${role} === 'admin' && ${isOpen}`;
// CSVなどの書き出しは、先に操作の記録を残す。記録できない人は書き出せない。
const exportFrom = `root.child('roomsV2/' + ${company} + '/access/exportFrom')`, mayExport = `(!${exportFrom}.exists() || ${role} === 'admin' || (${exportFrom}.val() === 'editor' && ${role} === 'editor'))`;
const isOwner = `${isSelf} && ${member('$uid')}.exists() && ${isOpen}`;
// Matoria全体の管理者。登録は Firebase の画面からだけ行い、アプリからは誰も変えられない。
const isSiteAdmin = `${signedIn} && root.child('siteAdmins/' + auth.uid).val() === true`;
// 代理確認。企業の管理者が許した1つの場所を、許した時間だけ、全体の管理者が読める。開いた時刻（openedAt）を残してからでないと読めず、書くことはできない。
const isSupport = `(${isSiteAdmin} && root.child('siteSupport/' + $board + '/until').val() > now && root.child('siteSupport/' + $board + '/openedAt').exists())`;
const canRead = `((${isInside}) || ${isSupport})`;
// 社外の人にも、画面の動きを決める企業の設定だけは読ませる。
const isGuestOf = `(${signedIn} && root.child('roomsV2/' + $board + '/access/guests/' + auth.uid + '/until').val() > now)`;
// 企業が「使わない」と決めた機能は、画面から隠すだけでなく、新しい書き込みも断る。それまでの内容は読める。
export const FEATURES = ['bulletin', 'apply', 'checks', 'intake', 'bookings', 'duty', 'meetings', 'ledger', 'worklogs'];
// 契約したプランで使えない機能（companies/…/plan/off）も、同じように断る。
const inUse = key => `!root.child('roomsV2/' + ${company} + '/access/off/${key}').exists() && !root.child('companies/' + ${company} + '/plan/off/${key}').exists()`;
const featureName = `$feature.matches(/^(${FEATURES.join('|')})$/)`;
const name = 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 12';
// 企業のロゴの上限。画面（company-brand-core.js）は、これより小さくしてから保存する。
const LOGO_MAX = 30000;
const noOther = { $other: { '.validate': false } };

// 個人データと共有データを1回の更新で変えるとき、変更前の版をここへ添える。
// root は書き込み前の状態なので、別の端末が先に変えていれば更新全体が拒否される。
const unchanged = target => {
  const current = `root.child(${target})`, revision = `${current}.child('revision')`;
  return `newData.isNumber() && newData.val() === (${current}.exists() ? (${revision}.isNumber() ? ${revision}.val() : 0) : -1)`;
};
// この更新で、その番号のコメントが新しく足されること。
const addsComment = key => `newData.parent().child('comments/' + ${key}).exists() && !data.parent().child('comments/' + ${key}).exists()`;
// 新しい場所は、まだ何も無いところにだけ作れる。企業のルーム b- は全体の管理者だけが作り、自分は中に入らない。
// 部署 d- と限定プロジェクト p- は、元の場所の管理者が作り、作った人が最初の管理者になる。
const LOGIN_DAYS = 90, isLoginHere = `$uid === auth.uid && $login === ${loginHere}`;
const boardIsNew = "!root.child('roomsV2/' + $board).exists()";
const creates = access => `${signedIn} && ${isSub} && ${boardIsNew} && ${access}.child('origin/by').val() === auth.uid`;
const originOf = "newData.child('from').val()";
const makesDepartment = `$board.matches(/^d-/) && !${originOf}.matches(/^[dp]-/) && newData.child('company').val() === ${originOf} && newData.parent().parent().parent().child(${originOf} + '/access/departments/' + $board + '/slot').exists()`;
const makesPrivate = `$board.matches(/^p-/) && !${originOf}.matches(/^p-/) && newData.child('company').val() === (${originOf}.matches(/^d-/) ? root.child('roomsV2/' + ${originOf} + '/access/origin/company').val() : ${originOf})`;

// 人数と部署数の上限。使う分だけ s1, s2 … の番号付きの席を埋め、上限より大きい番号は断る。席の番号は必ず続きにする。
// 席の値は、人なら利用者番号、招待中なら招待の番号、部署なら部署の番号。相手の側にも同じ席の番号を書く。
const LIMITS = { seats: 100, departments: 60, guests: 100 };
const inAccess = 'newData.parent().parent()', rooted = `${inAccess}.parent().parent().parent()`;
const planLimit = kind => `${rooted}.child('companies/' + $board + '/plan/${kind}').val()`;
// 使い終わった招待は、席の番号が残っていても席を使っていない。
const sits = at => `(${at}.isNumber() && 's' + ${at}.val() === $slot && !${at}.parent().hasChild('usedBy'))`;
function slots(kind, holders, extra = 'false') {
  const seatOf = (base, value) => holders.map(([list, field]) => `${base}.child('${list}/' + ${value} + '/${field}')`);
  const now = seatOf(inAccess, 'newData.val()'), before = seatOf(inAccess, 'data.val()');
  return {
    '.read': `(${isAdmin}) || (${isSiteAdmin})`,
    $slot: {
      '.write': `((${isAdmin}) || (${isSiteAdmin}) || (${extra})) && (!data.exists() || newData.val() === data.val() || !(${before.map(at => sits(at)).join(' || ')}))`,
      '.validate': `newData.isString() && $slot.matches(/^s[1-9][0-9]{0,2}$/) && (${now.map(at => `(${sits(at)} && ${at}.val() <= ${planLimit(kind)} && (${at}.val() === 1 || newData.parent().child('s' + (${at}.val() - 1)).exists()))`).join(' || ')})`
    }
  };
}
const registered = `${rooted}.child('companies/' + $board + '/plan').exists()`;

// 受付フォーム。リンクを知っている人は、ログインせずに1件ずつ送れる。送った内容は外からは読めない。
const token = '/^[A-Za-z0-9]{24,40}$/';
const intakeItem = (base, id) => `${base}.child('roomsV2/' + $board + '/intake/' + ${id})`;
const text = (min, max) => ({ '.validate': `newData.isString() && newData.val().length >= ${min} && newData.val().length <= ${max}` });
// 場所の番号から、その管理者かを確かめる。外した端末、2段階認証、ログインの日数は、home（その場所の企業）の決まりで見る。
// 停止中でも読める記録（契約、解約の手続き）があるため、停止とお試しの終わりは、書き込みを許す所で activeIn も合わせて確かめる。
const adminOf = (board, home = board) => `(root.child('roomsV2/' + ${board} + '/access/members/' + auth.uid + '/role').val() === 'admin' && ${keptInOf(home)} && ${isStrongOf(home)} && ${isFreshOf(home)})`;
const homeOf = board => { const origin = `root.child('roomsV2/' + ${board} + '/access/origin')`; return `(${board}.matches(/^[dp]-/) ? ${origin}.child(${origin}.hasChild('company') ? 'company' : 'from').val() : ${board})`; };
const activeIn = home => `(!root.child('companies/' + ${home} + '/paused').exists() && !(root.child('companies/' + ${home} + '/trialEnd').isNumber() && root.child('companies/' + ${home} + '/trialEnd').val() < now))`;
const formOf = "root.child('intakeForms/' + newData.child('form').val())";
const HOUR = 3600000, INTAKE_GAP = 3000, INTAKE_PER_DAY = 100;
// 24時間の枠。枠の中なら開始時刻を引き継いで1件足し、過ぎていれば新しい枠を始める。
const gateOpen = `(data.parent().child('from').isNumber() && now < data.parent().child('from').val() + ${24 * HOUR})`;
const personal = child => `'roomsV2/' + $board + '/personal/' + $uid + '/${child}`;

// プロジェクトを限定の場所へ移す・戻す間だけ、管理者が、ほかの人の作った記録を日時や名前ごと写せるようにする。
// 印は2分で切れ、移す更新と同時に消す。印があっても、すでにある記録は書き換えられない。
// 印を付けられるのは使える状態の管理者だけなので、ここでは役割と印の新しさだけを見る。単独で書き込みを許す所では isAdmin も合わせて確かめる。
const moving = `(${role} === 'admin' && root.child('roomsV2/' + $board + '/access/moving/' + auth.uid).isNumber() && root.child('roomsV2/' + $board + '/access/moving/' + auth.uid).val() > now - 120000)`;
const movedIn = `(!data.exists() && ${moving})`;
// ごみ箱から文書を戻すときも、作った人・日時・版をそのまま書けるようにする。写しは、文書があったときにしか作れない。
const documentBack = `(!data.exists() && (${moving} || root.child('roomsV2/' + $board + '/trash/index/document-' + $id).exists()))`;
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

// 社外の人の招待。企業の管理者が、場所、名前、権限、使える最後の日を決める。参加する人は、招待と同じ内容の記録を自分で1回だけ書く。
const GUEST_DAYS = 400, OUTSIDE_ROLES = "(newData.val() === 'editor' || newData.val() === 'contributor' || newData.val() === 'viewer')";
const guestInvite = "root.child('roomsV2/' + $board + '/access/guestInvites/' + newData.child('invite').val())";
const joinsAsGuest = `(${isSelf} && !data.exists() && newData.exists() && !${member('auth.uid')}.exists() && newData.child('invite').isString() && ${guestInvite}.exists() && !${guestInvite}.hasChild('usedBy') && ${guestInvite}.child('expiresAt').val() > now && ${['place', 'name', 'role', 'until', 'seat'].map(field => `${guestInvite}.child('${field}').val() === newData.child('${field}').val()`).join(' && ')} && newData.parent().parent().child('guestInvites/' + newData.child('invite').val() + '/usedBy').val() === auth.uid)`;
// 社外の人が使う限定プロジェクトの操作の記録は、ほかの人と同じく、もとの場所に残す。
const isGuestBelow = `(${signedIn} && ${guest}.child('until').val() > now && root.child('roomsV2/' + ${guest}.child('place').val() + '/access/origin/from').val() === $board && ${running} && ${keptIn} && ${isStrong} && ${isFresh})`;
// 権限と安全の設定を変えるときは、同じ更新で操作の記録を足していること。改造した画面からでも、記録を残さずには変えられない。
// 記録の番号は auditLast に書く。残す場所は、その場所・元の場所・企業のルームのどれか。rooms は、書き込んだ後の roomsV2。
const LOGGED = '/^(member|department|privacy|guest|support)[.]/';
const loggedAt = (rooms, place) => `(${rooms}.child(${place} + '/auditLast').isString() && ${rooms}.child(${place} + '/audit/' + ${rooms}.child(${place} + '/auditLast').val() + '/at').val() === now)`;
const originIn = rooms => `${rooms}.child($board + '/access/origin')`;
const loggedOnce = rooms => `(${loggedAt(rooms, '$board')} || (${isSub} && (${loggedAt(rooms, `${originIn(rooms)}.child('from').val()`)} || ${loggedAt(rooms, companyFrom(originIn(rooms)))})))`;
const roomsAbove = steps => `newData${'.parent()'.repeat(steps)}`;
const loggedHere = loggedAt(roomsAbove(3), '$board'), loggedBelow = loggedAt(roomsAbove(4), '$board');
const supportLogged = loggedAt("newData.parent().parent().child('roomsV2')", "(newData.exists() ? newData : data).child('company').val()");
const isInsidePlace = `newData.isString() && root.child('roomsV2/' + newData.val() + '/access/origin/company').val() === $board`;
const guestUntil = { '.validate': `newData.isNumber() && (newData.val() === data.val() || (newData.val() > now && newData.val() <= now + ${GUEST_DAYS * 24} * 3600000))` };
// 部署と限定プロジェクトの人は、企業の人でなければならず、名前も同じにする。企業の管理者は、必ずその中でも管理者。
const inCompany = `newData.parent().parent().parent().parent().child(${companyFrom("newData.parent().parent().child('origin')")} + '/access/members/' + $uid)`;
const asGuest = `newData.parent().parent().parent().parent().child(${companyFrom("newData.parent().parent().child('origin')")} + '/access/guests/' + $uid)`;
const isOutside = `(newData.child('guest').val() === true && newData.child('role').val() !== 'admin' && ${asGuest}.child('place').val() === $board && ${asGuest}.child('name').val() === newData.child('name').val())`;
// 参加するときだけ、本人が、招待と同じ権限で自分を加えられる。
const entersPlace = `(${isSelf} && ${isSub} && !data.exists() && newData.child('guest').val() === true && !root.child('roomsV2/' + ${company} + '/access/guests/' + auth.uid).exists() && ${asGuest}.child('role').val() === newData.child('role').val())`;
const keepsAdmin = `(!${isSub} || ${inCompany}.child('role').val() !== 'admin' || newData.child('role').val() === 'admin')`;
const keepsSeat = "(!newData.exists() || !data.hasChild('seat') || newData.hasChild('seat'))";
// 運営者が作った招待の名前として保存する値。画面には出ない。保存済みの招待と本番のRulesが一致しなくなるので、製品名に合わせて変えない。
const OPERATOR = 'Matomia';
// 代理確認で開いた人の名前。操作の記録に出る。画面（board-session.js の SUPPORT_NAME）と同じにする。
const SUPPORT_NAME = '運営者';
// 全体の管理者が企業の管理者を招くとき、企業の側の操作の記録へ残せる2つだけ。招待は、この記録が同じ更新に無いと断る。
const operatorInvites = action => `(${isSiteAdmin} && !${isSub} && (${action} === 'support.invite' || ${action} === 'support.uninvite'))`;
const dateText = { '.validate': 'newData.isString() && newData.val().matches(/^20[0-9]{2}-[01][0-9]-[0-3][0-9]$/)' };
const limitOf = (kind, slot, min) => ({ '.validate': `newData.isNumber() && newData.val() % 1 === 0 && newData.val() >= ${min} && newData.val() <= ${LIMITS[kind]} && !newData.parent().parent().parent().parent().child('roomsV2/' + $board + '/access/${slot}/s' + (newData.val() + 1)).exists()` });
const wanted = (kind, min) => ({ '.validate': `newData.isNumber() && newData.val() % 1 === 0 && newData.val() >= ${min} && newData.val() <= ${LIMITS[kind]}` });
const notice = { '.validate': "newData.hasChildren(['text', 'until', 'at'])", text: text(1, 200), until: { '.validate': 'newData.isNumber()' }, at: { '.validate': 'newData.val() === now' }, ...noOther };

// ---- 掲示板・点検表・申請・部署間の依頼 ----
const day = '/^20[0-9]{2}-[01][0-9]-[0-3][0-9]$/', mine = "data.child('uid').val() === auth.uid", madeByMe = { by: { '.validate': `${kept} || ${memberName}` }, uid: { '.validate': `${kept} || newData.val() === auth.uid` } };
const roomMember = (board, uid) => `root.child('roomsV2/' + ${board} + '/access/members/' + ${uid})`;
const once = { '.validate': `newData.val() === (data.exists() ? data.val() : now)` }, nowOnly = { '.validate': 'newData.val() === now' };
const bulletins = {
  '.read': canRead,
  items: {
    $id: {
      '.write': `${canEdit} && ${inUse('bulletin')} && (!data.exists() || ${mine} || ${role} === 'admin')`,
      '.validate': "$id.matches(/^[A-Za-z0-9_-]{10,40}$/) && newData.hasChildren(['title', 'body', 'by', 'uid', 'at', 'updatedAt'])",
      title: text(1, 80), body: text(1, 3000), ...madeByMe, at: once, updatedAt: nowOnly,
      until: { '.validate': `newData.isString() && newData.val().matches(${day})` }, confirm: { '.validate': 'newData.val() === true' }, ...noOther
    }
  },
  // 読んだ印は本人だけが付けられる。お知らせを消すときは、印も同じ更新で消す。
  reads: {
    $id: {
      '.write': `${canEdit} && !newData.exists() && !newData.parent().parent().child('items/' + $id).exists()`,
      $uid: { '.write': `${isSelf} && ${isListed} && ${isWritable} && newData.exists()`, '.validate': "newData.val() === now && root.child('roomsV2/' + $board + '/bulletins/items/' + $id).exists()" }
    }
  },
  ...noOther
};
// 点検の記録は、付けた本人が24時間以内に直せるだけで、あとからは誰も変えられない。
const checks = {
  '.read': canRead,
  sheets: {
    $id: {
      '.write': `${canEdit} && ${inUse('checks')} && (newData.exists() || !root.child('roomsV2/' + $board + '/checks/records/' + $id).exists())`,
      '.validate': "$id.matches(/^[A-Za-z0-9_-]{10,40}$/) && newData.hasChildren(['title', 'cycle', 'items', 'start', 'by', 'uid', 'at', 'updatedAt'])",
      title: text(1, 60), cycle: { '.validate': 'newData.isString() && newData.val().matches(/^(day|weekday|week|month)$/)' }, items: text(2, 16000),
      start: { '.validate': `newData.isString() && newData.val().matches(${day})` }, stopped: { '.validate': `newData.isString() && newData.val().matches(${day})` },
      ...madeByMe, at: once, updatedAt: nowOnly, ...noOther
    }
  },
  records: {
    $sheet: {
      $period: {
        $item: {
          '.write': `${canPost} && ${inUse('checks')} && (!data.exists() || (${mine} && data.child('at').val() > now - ${24 * HOUR}))`,
          '.validate': "$period.matches(/^20[0-9]{2}-[01][0-9](-[0-3][0-9])?$/) && newData.hasChildren(['result', 'by', 'uid', 'at']) && root.child('roomsV2/' + $board + '/checks/sheets/' + $sheet).exists()",
          result: { '.validate': "newData.val() === 'ok' || newData.val() === 'ng'" }, note: text(1, 200),
          by: { '.validate': memberName }, uid: { '.validate': 'newData.val() === auth.uid' }, at: nowOnly, ...noOther
        }
      }
    }
  },
  ...noOther
};
// 申請の書式。確認する人は3人まで、順番に置く。書式は、それを使う場所（全社か部署）に置く。
const STEPS = [1, 2, 3];
const approvalForms = {
  '.read': canRead,
  $id: {
    '.write': `${isAdmin} && ${inTerm} && ${inUse('apply')}`,
    '.validate': "$id.matches(/^[A-Za-z0-9_-]{10,40}$/) && newData.hasChildren(['title', 'steps', 'by', 'uid', 'at', 'updatedAt'])",
    title: text(1, 60), description: text(1, 500), fields: text(2, 12000), stopped: { '.validate': 'newData.val() === true' },
    steps: { $n: {
      '.validate': `($n === '1' || ($n === '2' && newData.parent().hasChild('1')) || ($n === '3' && newData.parent().hasChild('2'))) && newData.hasChildren(['uid', 'name'])`,
      uid: { '.validate': `${roomMember(company, 'newData.val()')}.exists()` }, name: { '.validate': `newData.val() === ${roomMember(company, "newData.parent().child('uid').val()")}.child('name').val()` }, ...noOther
    } },
    ...madeByMe, at: once, updatedAt: nowOnly, ...noOther
  }
};
// 申請。企業のルームに置き、出した人・確認する人・企業の管理者だけが読める。出したあとは中身を変えられず、差し戻されたときだけ直せる。
// 状態は step1〜step3（その順番の人の確認待ち）、returned、done、rejected、withdrawn。出した人自身の順番は飛ばす。
const waits = (item, n) => `(${item}.child('steps/${n}/uid').isString() && ${item}.child('steps/${n}/uid').val() !== ${item}.child('uid').val())`;
const nextStep = (item, from) => `(${STEPS.filter(n => n > from).map(n => `${waits(item, n)} ? 'step${n}' : `).join('')}'done')`;
// 不在の間は、本人が決めた代理の人も確認できる。出した人自身が代理になることはできない。
const away = uid => `root.child('roomsV2/' + $board + '/absences/' + ${uid})`;
const standsIn = uid => `(${away(uid)}.child('deputy').val() === auth.uid && ${away(uid)}.child('from').val() <= now && ${away(uid)}.child('to').val() > now)`;
const confirms = (item, n) => `(${item}.child('steps/${n}/uid').val() === auth.uid || (${item}.child('steps/${n}/uid').isString() && ${item}.child('uid').val() !== auth.uid && ${standsIn(`${item}.child('steps/${n}/uid').val()`)}))`;
const itemNew = 'newData.parent()', itemOld = 'data.parent()', formAt = item => `root.child('roomsV2/' + ${item}.child('place').val() + '/approvalForms/' + ${item}.child('form').val())`;
const decisionKey = n => `${itemOld}.child('round').val() + '-${n}'`;
const decided = n => `(data.val() === 'step${n}' && ${confirms(itemOld, n)} && !${itemOld}.child('decisions/' + ${decisionKey(n)}).exists() && ${itemNew}.child('decisions/' + ${decisionKey(n)}).exists() && newData.val() === (${itemNew}.child('decisions/' + ${decisionKey(n)} + '/result').val() === 'ok' ? ${nextStep(itemOld, n)} : ${itemNew}.child('decisions/' + ${decisionKey(n)} + '/result').val() === 'return' ? 'returned' : 'rejected'))`;
const owns = `${itemOld}.child('uid').val() === auth.uid`, inside = `${isListed} && ${isWritable} && !${isSub}`;
const sendsAgain = `${itemOld}.child('status').val() === 'returned' && ${owns} && ${itemNew}.child('status').val() === ${nextStep(itemOld, 0)}`;
// 新しい申請のときと、差し戻しから出し直すときだけ書ける欄。
const resent = rule => ({ '.write': `${inside} && newData.exists() && ${sendsAgain}`, '.validate': rule });
const stepOwner = STEPS.map(n => confirms('data', n)).join(' || ');
const approvals = {
  items: {
    '.read': isAdmin, '.indexOn': ['at'],
    $id: {
      '.read': `${canRead} && (${mine} || ${stepOwner})`,
      '.write': `${inside} && ${inUse('apply')} && !data.exists() && newData.exists()`,
      '.validate': `data.exists() || ($id.matches(/^[A-Za-z0-9_-]{10,40}$/) && newData.hasChildren(['form', 'place', 'title', 'content', 'by', 'uid', 'at', 'sentAt', 'round', 'status', 'steps']) && !newData.hasChild('decisions') && ${formAt('newData')}.exists() && !${formAt('newData')}.hasChild('stopped') && ${roomMember("newData.child('place').val()", 'auth.uid')}.exists() && (newData.child('place').val() === $board || root.child('roomsV2/' + newData.child('place').val() + '/access/origin/company').val() === $board) && ${STEPS.map(n => `${formAt('newData')}.child('steps/${n}').exists() === newData.child('steps/${n}').exists()`).join(' && ')})`,
      form: { '.validate': 'newData.isString()' }, place: text(1, 60),
      title: resent('newData.isString() && newData.val().length >= 1 && newData.val().length <= 80'), content: resent('newData.isString() && newData.val().length >= 2 && newData.val().length <= 16000'),
      sentAt: resent('newData.val() === now'), round: resent(`newData.val() === (data.exists() ? data.val() + 1 : 1) && newData.val() <= 50`),
      by: { '.validate': memberName }, uid: { '.validate': 'newData.val() === auth.uid' }, at: nowOnly,
      status: {
        '.write': `${inside} && data.exists() && newData.exists()`,
        '.validate': `(!data.exists() && newData.val() !== 'done' && newData.val() === ${nextStep(itemNew, 0)}) || (${owns} && data.val().matches(/^(step[1-3]|returned)$/) && newData.val() === 'withdrawn') || (${sendsAgain} && newData.val() !== 'done' && ${itemNew}.child('round').val() === ${itemOld}.child('round').val() + 1) || ${STEPS.map(decided).join(' || ')}`
      },
      // 確認する人が異動や退職でいなくなったときは、企業の管理者が、まだ確認していない順番の人を替えられる。
      steps: { $n: {
        '.write': `${isAdmin} && ${inTerm} && data.exists() && newData.exists() && (${STEPS.map(n => `(data.parent().parent().child('status').val() === 'step${n}' && ($n === '${n}'${STEPS.filter(m => m > n).map(m => ` || $n === '${m}'`).join('')}))`).join(' || ')})`,
        '.validate': `$n.matches(/^[1-3]$/) && newData.hasChildren(['uid', 'name']) && (data.exists() ? newData.child('uid').val() !== newData.parent().parent().child('uid').val() : newData.child('uid').val() === ${formAt('newData.parent().parent()')}.child('steps/' + $n + '/uid').val())`,
        uid: { '.validate': `${roomMember('$board', 'newData.val()')}.exists()` }, name: { '.validate': `newData.val() === ${roomMember('$board', "newData.parent().child('uid').val()")}.child('name').val()` }, ...noOther
      } },
      decisions: { $key: {
        '.write': `${inside} && !data.exists() && newData.exists()`,
        '.validate': `newData.hasChildren(['result', 'by', 'uid', 'at']) && (${STEPS.map(n => `(data.parent().parent().child('status').val() === 'step${n}' && ${confirms('data.parent().parent()', n)} && (data.parent().parent().child('steps/${n}/uid').val() === auth.uid ? !newData.hasChild('for') : newData.child('for').val() === data.parent().parent().child('steps/${n}/name').val()) && $key === data.parent().parent().child('round').val() + '-${n}')`).join(' || ')}) && newData.parent().parent().child('status').val() !== data.parent().parent().child('status').val()`,
        result: { '.validate': "newData.val() === 'ok' || (newData.val().matches(/^(return|reject)$/) && newData.parent().hasChild('comment'))" }, comment: text(1, 500),
        // for は、代理で確認したときの、本来の人の名前。
        by: { '.validate': memberName }, uid: { '.validate': 'newData.val() === auth.uid' }, at: nowOnly, for: { '.validate': 'newData.isString()' }, ...noOther
      } },
      ...noOther
    }
  },
  // 自分に関わる申請の番号。値は、申請を出した日時。
  index: { $uid: {
    '.read': `(${isSelf} || (${signedIn} && ${standsIn('$uid')})) && ${canRead}`, '.indexOn': ['.value'],
    $id: {
      '.write': `(${inside} && !data.exists() && newData.exists()) || (${isAdmin} && !newData.exists())`,
      '.validate': `newData.val() === newData.parent().parent().parent().child('items/' + $id + '/at').val() && (${[`newData.parent().parent().parent().child('items/' + $id + '/uid').val() === $uid`, ...STEPS.map(n => `newData.parent().parent().parent().child('items/' + $id + '/steps/${n}/uid').val() === $uid`)].join(' || ')}) && (newData.parent().parent().parent().child('items/' + $id + '/uid').val() === auth.uid || ${role} === 'admin')`
    }
  } },
  ...noOther
};
// 部署間の依頼。受け付ける部署だけが、名前と案内を企業の全員へ見せる。依頼は、その部署の受付（intake）へ入る。
const deskOf = "root.child('roomsV2/' + newData.child('company').val() + '/desks/' + $board)";
const sendsInside = `(${signedIn} && newData.child('form').val() === 'internal' && newData.child('from').val() === auth.uid && newData.child('company').val() === ${company} && ${deskOf}.exists() && ${isWritable} && ${inUse('intake')} && ${roomMember("newData.child('company').val()", 'auth.uid')}.child('name').val() === newData.child('name').val())`;
const desks = {
  '.read': canRead,
  $dept: {
    '.write': `${signedIn} && ${isOpen} && ${inTerm} && ${roomMember('$dept', 'auth.uid')}.child('role').val() === 'admin' && ($dept === $board || root.child('roomsV2/' + $dept + '/access/origin/company').val() === $board)`,
    '.validate': "newData.hasChildren(['name', 'at'])", name: text(1, 30), note: text(1, 500), at: nowOnly, ...noOther
  }
};
const sent = { $uid: {
  '.read': `${isSelf} && ${canRead}`, '.indexOn': ['at'],
  $id: { '.write': `${isSelf} && ${isInside}`, '.validate': `$id.matches(${token}) && newData.hasChildren(['place', 'name', 'title', 'at'])`, place: text(1, 60), name: text(1, 30), title: text(1, 80), at: nowOnly, ...noOther }
} };

// 名簿。企業の全員に見える項目は本人と管理者が、管理者だけのメモは管理者が書く。
const inHouse = `!${isSub} && ${member('$uid')}.exists()`;
const people = { '.read': canRead, $uid: {
  '.write': `!${isSub} && ((${isOwner}) || (${isAdmin})) && ${inTerm}`, '.validate': `${inHouse} && newData.hasChildren(['at'])`,
  title: text(1, 40), phone: text(1, 40), work: text(1, 200), at: nowOnly, ...noOther
} };
const peopleNotes = { '.read': isAdmin, $uid: { '.write': `!${isSub} && ${isAdmin} && ${inTerm}`, '.validate': `${inHouse} && newData.hasChildren(['text', 'by', 'at'])`, text: text(1, 500), by: { '.validate': memberName }, at: nowOnly, ...noOther } };
// 不在の期間と代理。理由は持たない。1人に1つで、次の不在は、前の分を書き換えて入れる。
const absences = { '.read': canRead, $uid: {
  '.write': `!${isSub} && ((${isOwner}) || (${isAdmin})) && ${inTerm}`, '.validate': `${inHouse} && newData.hasChildren(['name', 'from', 'to'])`,
  name: { '.validate': `newData.val() === ${member('$uid')}.child('name').val()` }, from: { '.validate': 'newData.isNumber()' },
  to: { '.validate': `newData.isNumber() && newData.val() > now && newData.val() > newData.parent().child('from').val() && newData.val() <= newData.parent().child('from').val() + ${366 * 24 * HOUR}` },
  deputy: { '.validate': `newData.val() !== $uid && newData.parent().hasChild('deputyName') && ${member('newData.val()')}.exists()` },
  deputyName: { '.validate': `newData.val() === ${member("newData.parent().child('deputy').val()")}.child('name').val()` }, ...noOther
} };

// ---- 予約・当番・会議の記録・台帳・受付の案内・自動のきまり ----
const itemId = '$id.matches(/^[A-Za-z0-9_-]{10,40}$/)', isDay = { '.validate': `newData.isString() && newData.val().matches(${day})` };
const joinsIn = `${isListed} && ${isWritable}`, yes = { '.validate': 'newData.val() === true' };
// 控えから戻すときだけ、作った人と日時をそのまま書ける。
const orMoved = rule => ({ '.validate': `(${rule['.validate']}) || ${moving}` });
const madeOrMoved = { by: orMoved(madeByMe.by), uid: orMoved(madeByMe.uid), at: orMoved(once), updatedAt: orMoved(nowOnly) };
// 番号を1つずつ進め、ほかの人の変更へ気付かずに重ねて保存することを防ぐ。
const nextRevision = orMoved({ '.validate': "newData.val() === (data.exists() ? data.val() + 1 : 1)" });
// 会議室と備品の予約。企業のルームに置く。30分ごとの枠を1つずつ埋めるので、同じ枠には1件しか入らない。
const bookings = {
  '.read': canRead,
  resources: { $id: {
    '.write': `!${isSub} && ${isAdmin} && ${inTerm} && ${inUse('bookings')} && (newData.exists() || !root.child('roomsV2/' + $board + '/bookings/slots/' + $id).exists())`,
    '.validate': `${itemId} && newData.hasChildren(['title', 'at', 'updatedAt'])`,
    title: text(1, 40), note: text(1, 200), stopped: yes, at: once, updatedAt: nowOnly, ...noOther
  } },
  slots: { $resource: { $day: { $slot: {
    '.write': `!${isSub} && ${joinsIn} && ${inUse('bookings')} && ((!data.exists() && newData.exists()) || (data.exists() && !newData.exists() && (${mine} || ${role} === 'admin')))`,
    '.validate': `$slot.matches(/^s([0-3][0-9]|4[0-7])$/) && $day.matches(${day}) && newData.hasChildren(['id', 'title', 'by', 'uid', 'at']) && root.child('roomsV2/' + $board + '/bookings/resources/' + $resource).exists() && !root.child('roomsV2/' + $board + '/bookings/resources/' + $resource + '/stopped').exists()`,
    id: text(10, 40), title: text(1, 60), by: { '.validate': memberName }, uid: { '.validate': 'newData.val() === auth.uid' }, at: nowOnly, ...noOther
  } } } },
  ...noOther
};
// 当番表。交代は、当番の本人が頼み、頼まれた人が引き受けたときに入れ替わる。
const swapAt = "root.child('roomsV2/' + $board + '/duties/swaps/' + $id + '/' + $period)", turnAt = "root.child('roomsV2/' + $board + '/duties/turns/' + $id + '/' + $period)";
const takesTurn = `(${joinsIn} && newData.child('uid').val() === auth.uid && ${swapAt}.child('to').val() === auth.uid && ${swapAt}.child('from').val() === data.child('uid').val())`;
const onPeriod = '$period.matches(/^20[0-9]{2}-[01][0-9](-[0-3][0-9])?$/)', turnName = field => ({ '.validate': `newData.val() === ${member(`newData.parent().child('${field}').val()`)}.child('name').val()` });
const duties = {
  '.read': canRead,
  sheets: { $id: {
    '.write': `${canEdit} && ${inUse('duty')}`,
    '.validate': `${itemId} && newData.hasChildren(['title', 'cycle', 'people', 'by', 'uid', 'at', 'updatedAt'])`,
    title: text(1, 60), cycle: { '.validate': 'newData.isString() && newData.val().matches(/^(day|weekday|sat|holiday|week|month)$/)' }, people: text(2, 4000), note: text(1, 500), stopped: yes, ...madeByMe, at: once, updatedAt: nowOnly, ...noOther
  } },
  turns: { $id: {
    // 当番表を消すときだけ、割り当てもまとめて消せる。
    '.write': `${canEdit} && !newData.exists() && !newData.parent().parent().child('sheets/' + $id).exists()`,
    $period: {
      '.write': `${inUse('duty')} && ((${canEdit}) || ${takesTurn})`,
      '.validate': `${onPeriod} && newData.hasChildren(['uid', 'name']) && root.child('roomsV2/' + $board + '/duties/sheets/' + $id).exists()`,
      uid: { '.validate': `${kept} || ${member('newData.val()')}.exists()` }, name: { '.validate': `${kept} || ${turnName('uid')['.validate']}` }, ...noOther
    }
  } },
  swaps: { $id: {
    '.write': `${canEdit} && !newData.exists() && !newData.parent().parent().child('sheets/' + $id).exists()`,
    $period: {
      '.write': `${joinsIn} && ${inUse('duty')} && (newData.exists() ? ${turnAt}.child('uid').val() === auth.uid : (data.child('from').val() === auth.uid || data.child('to').val() === auth.uid || ${role} === 'editor' || ${role} === 'admin'))`,
      '.validate': `${onPeriod} && newData.hasChildren(['from', 'fromName', 'to', 'toName', 'at'])`,
      from: { '.validate': 'newData.val() === auth.uid' }, fromName: turnName('from'), to: { '.validate': `newData.val() !== auth.uid && ${member('newData.val()')}.exists()` }, toName: turnName('to'), at: nowOnly, note: text(1, 200), ...noOther
    }
  } },
  ...noOther
};
const meetings = { '.read': canRead, '.indexOn': ['day'], $id: {
  '.write': `${canEdit} && ${inUse('meetings')}`,
  '.validate': `${itemId} && newData.hasChildren(['title', 'day', 'by', 'uid', 'at', 'updatedAt', 'revision'])`,
  title: text(1, 80), day: isDay, people: text(1, 500), agenda: text(1, 5000), decisions: text(1, 5000), homework: text(2, 12000), project: text(1, 80), revision: nextRevision, ...madeOrMoved, ...noOther
} };
// 週報。番号はその週の月曜日。書くのはその場所の管理者で、入っている人は読める。
const weeklies = { '.read': canRead, $week: {
  '.write': `${isAdmin} && ${inTerm}`,
  '.validate': "$week.matches(/^20[0-9]{2}-[01][0-9]-[0-3][0-9]$/) && newData.hasChildren(['text', 'by', 'uid', 'at', 'updatedAt', 'revision'])",
  text: text(1, 6000), revision: nextRevision, ...madeOrMoved, ...noOther
} };
// 機器・備品と、契約の台帳。alert は、期限を知らせ始める日。
const ledger = { '.read': canRead, '.indexOn': ['alert'], $id: {
  '.write': `${canEdit} && ${inUse('ledger')}`,
  '.validate': `${itemId} && newData.hasChildren(['kind', 'title', 'by', 'uid', 'at', 'updatedAt', 'revision'])`,
  kind: { '.validate': `(newData.val() === 'asset' || newData.val() === 'contract') && ${fixed}` }, title: text(1, 80), number: text(1, 40), partner: text(1, 80), place: text(1, 60), state: { '.validate': 'newData.isString() && newData.val().matches(/^(use|lent|repair|done)$/)' },
  holder: text(1, 40), back: isDay, check: isDay, end: isDay, notice: { '.validate': 'newData.isNumber() && newData.val() >= 0 && newData.val() <= 730 && newData.val() % 1 === 0' }, auto: yes, amount: text(1, 40), url: text(1, 500), note: text(1, 1000),
  person: { uid: { '.validate': 'newData.isString()' }, name: { '.validate': name }, ...noOther }, alert: isDay, revision: nextRevision, ...madeOrMoved, ...noOther
} };
// 受付の返事の目安と、よくある質問。public を付けた分は、受付フォームを開いた人にも見せる。
const reception = {
  '.read': `data.child('public').val() === true || (${canRead}) || (${signedIn} && ${isOpen} && root.child('roomsV2/' + ${company} + '/desks/' + $board).exists())`,
  '.write': `${isAdmin} && ${inTerm} && ${inUse('intake')}`, '.validate': "newData.hasChildren(['by', 'at'])",
  promise: text(2, 1500), faq: text(2, 30000), public: yes, by: { '.validate': memberName }, at: nowOnly, ...noOther
};
// 自動のきまり。決まった組み合わせだけを、管理者が選ぶ。
const automation = { '.read': canRead, $id: {
  '.write': `${isAdmin} && ${inTerm}`,
  '.validate': `${itemId} && newData.hasChildren(['when', 'by', 'uid', 'at', 'updatedAt']) && (newData.hasChild('tell') || newData.hasChild('assign'))`,
  when: { '.validate': 'newData.isString() && newData.val().matches(/^(status|created|overdue|intake)$/)' }, value: text(1, 40), project: text(1, 80), days: { '.validate': 'newData.isNumber() && newData.val() >= 0 && newData.val() <= 60 && newData.val() % 1 === 0' },
  tell: { $n: { '.validate': `$n.matches(/^[0-9]$/) && newData.isString() && ${member('newData.val()')}.exists()` } }, assign: { '.validate': `newData.isString() && ${member('newData.val()')}.exists()` },
  ...madeByMe, at: once, updatedAt: nowOnly, ...noOther
} };

export const accountRules = {
  siteAdmins: { $uid: { '.read': isSelf } },
  siteNotice: { '.read': signedIn, '.write': isSiteAdmin, ...notice },
  siteAudit: {
    '.read': isSiteAdmin, '.indexOn': ['at'],
    $id: {
      '.write': `${isSiteAdmin} && !data.exists() && newData.exists()`,
      '.validate': "newData.hasChildren(['at', 'uid', 'action', 'target'])",
      at: { '.validate': 'newData.val() === now' }, uid: { '.validate': 'newData.val() === auth.uid' },
      action: { '.validate': 'newData.isString() && newData.val().matches(/^[a-z]{1,20}[.][a-z-]{1,30}$/)' }, target: text(1, 60), detail: text(1, 120),
      ...noOther
    }
  },
  // 人数・部署数・使える機能の組に付けた名前。企業には、選んだときの値そのものを写す。
  sitePlans: {
    '.read': isSiteAdmin,
    $id: {
      '.write': isSiteAdmin, '.validate': `${itemId} && newData.hasChildren(['name', 'seats', 'departments'])`, name: text(1, 20),
      seats: { '.validate': 'newData.isNumber() && newData.val() >= 1 && newData.val() <= ' + LIMITS.seats + ' && newData.val() % 1 === 0' }, departments: { '.validate': 'newData.isNumber() && newData.val() >= 0 && newData.val() <= ' + LIMITS.departments + ' && newData.val() % 1 === 0' },
      guests: { '.validate': 'newData.isNumber() && newData.val() >= 1 && newData.val() <= ' + LIMITS.guests + ' && newData.val() % 1 === 0' },
      off: { $feature: { '.validate': `newData.val() === true && ${featureName}` } }, ...noOther
    }
  },
  // 控えから戻せるかを確かめた、最後の訓練。それまでの分は siteAudit に残る。
  siteDrill: {
    '.read': isSiteAdmin, '.write': `${isSiteAdmin} && newData.exists()`, '.validate': "newData.hasChildren(['at', 'ok', 'minutes'])",
    at: nowOnly, ok: { '.validate': 'newData.isBoolean()' }, minutes: { '.validate': 'newData.isNumber() && newData.val() >= 1 && newData.val() <= 999 && newData.val() % 1 === 0' }, memo: text(1, 200), ...noOther
  },
  // 使う人から全体の管理者への問い合わせ。送った本人と全体の管理者だけが読める。企業のほかの人には見えない。
  siteInquiries: {
    '.read': `${isSiteAdmin} || (${signedIn} && query.orderByChild === 'uid' && query.equalTo === auth.uid)`, '.indexOn': ['uid', 'at', 'company'],
    $id: {
      '.write': `(${signedIn} && !data.exists() && newData.exists() && root.child('roomsV2/' + newData.child('company').val() + '/access/members/' + auth.uid).exists()) || (${isSiteAdmin} && data.exists())`,
      '.validate': "$id.matches(/^[A-Za-z0-9_-]{10,40}$/) && newData.hasChildren(['company', 'uid', 'name', 'kind', 'text', 'screen', 'version', 'at'])",
      company: { '.validate': `newData.isString() && ${fixed} && !newData.val().matches(/^[dp]-/)` },
      uid: { '.validate': 'newData.val() === (data.exists() ? data.val() : auth.uid)' },
      name: { '.validate': "newData.val() === (data.exists() ? data.val() : root.child('roomsV2/' + newData.parent().child('company').val() + '/access/members/' + auth.uid + '/name').val())" },
      kind: { '.validate': `(newData.val() === 'trouble' || newData.val() === 'question' || newData.val() === 'wish') && ${fixed}` },
      text: { '.validate': `newData.isString() && newData.val().length >= 1 && newData.val().length <= 2000 && ${fixed}` },
      screen: { '.validate': `newData.isString() && newData.val().length >= 1 && newData.val().length <= 60 && ${fixed}` },
      version: { '.validate': `newData.isString() && newData.val().length >= 1 && newData.val().length <= 20 && ${fixed}` },
      at: { '.validate': 'newData.val() === (data.exists() ? data.val() : now)' },
      reply: { '.validate': `${isSiteAdmin} && newData.isString() && newData.val().length >= 1 && newData.val().length <= 1000` },
      closedAt: { '.validate': `${isSiteAdmin} && (newData.val() === now || newData.val() === data.val())` },
      ...noOther
    }
  },
  // 代理確認の許可。番号は、見せる場所（全社か部署）。企業の管理者が3日までの時間を決めて出し、どちらからでも、いつでも終えられる。
  siteSupport: {
    '.read': isSiteAdmin,
    $board: {
      '.read': `${signedIn} && (!data.exists() || ${adminOf("data.child('company').val()")})`,
      '.write': `(${signedIn} && (!data.exists() || ${adminOf("data.child('company').val()")}) && (!newData.exists() || ${adminOf("newData.child('company').val()")}) && ${supportLogged}) || (${isSiteAdmin} && data.exists() && !newData.exists())`,
      '.validate': "newData.hasChildren(['company', 'name', 'until', 'by', 'uid', 'at']) && (newData.child('company').val() === $board ? !$board.matches(/^[dp]-/) : root.child('roomsV2/' + newData.child('company').val() + '/access/departments/' + $board + '/slot').exists())",
      company: { '.validate': 'newData.isString()' }, name: text(1, 40), until: { '.validate': `newData.isNumber() && newData.val() > now && newData.val() <= now + ${72 * HOUR}` },
      by: { '.validate': `newData.val() === ${roomMember("newData.parent().child('company').val()", 'auth.uid')}.child('name').val()` }, uid: { '.validate': 'newData.val() === auth.uid' }, at: nowOnly,
      openedAt: { '.write': `${isSiteAdmin} && data.parent().child('until').val() > now && !data.exists() && newData.exists()`, '.validate': `${isSiteAdmin} && newData.val() === now` },
      ...noOther
    }
  },
  // 企業ごとの約束。中のタスクや会話は、ここからは読めない。
  companies: {
    '.read': isSiteAdmin,
    $board: {
      plan: {
        '.read': `${signedIn} && ${adminOf('$board')}`,
        '.write': `${isSiteAdmin} && newData.exists()`,
        '.validate': `!${isSub} && newData.hasChildren(['name', 'seats', 'departments']) && newData.parent().parent().parent().child('roomsV2/' + $board + '/access').exists()`,
        name: text(1, 40), seats: limitOf('seats', 'seats', 1), departments: limitOf('departments', 'departmentSlots', 0), guests: limitOf('guests', 'guestSeats', 0), start: dateText, until: dateText,
        // 写したプランの名前と、使えない機能。プランを後で変えても、写した企業は変わらない。
        label: text(1, 20), off: { '.read': `${canRead} || ${isGuestOf}`, $feature: { '.validate': `newData.val() === true && ${featureName}` } },
        ...noOther
      },
      contact: { '.write': isSiteAdmin, person: text(1, 40), address: text(1, 120), memo: text(1, 1000), ...noOther },
      paused: { '.read': `(${isListed}) || ${isGuestOf}`, '.write': isSiteAdmin, '.validate': "newData.hasChildren(['at'])", at: { '.validate': 'newData.val() === now' }, reason: text(1, 200), ...noOther },
      notice: { '.read': canRead, '.write': isSiteAdmin, ...notice },
      // お試し期間の終わり。過ぎると、中の人は読むことだけできる。正式な契約にするときに消す。
      trialEnd: { '.read': `(${isListed}) || ${isGuestOf}`, '.write': isSiteAdmin, '.validate': 'newData.isNumber() && newData.val() % 1 === 0' },
      // 人数や部署数を増やす申し込み。企業の管理者が送り、全体の管理者が承認するか見送ると消える。
      request: {
        '.read': `${signedIn} && ${adminOf('$board')}`,
        '.write': `(${isAdmin} && !${isSub} && root.child('companies/' + $board + '/plan').exists()) || (${isSiteAdmin} && !newData.exists())`,
        '.validate': "newData.hasChildren(['seats', 'departments', 'by', 'at'])",
        seats: wanted('seats', 1), departments: wanted('departments', 0), note: text(1, 200),
        by: { '.validate': memberName }, at: { '.validate': 'newData.val() === now' },
        ...noOther
      },
      // 申し込みへの返事。承認も見送りも、企業の管理者が画面で確かめられる。
      answer: { '.read': `${signedIn} && ${adminOf('$board')}`, '.write': isSiteAdmin, '.validate': "newData.hasChildren(['ok', 'at'])", ok: { '.validate': 'newData.isBoolean()' }, text: text(1, 200), at: { '.validate': 'newData.val() === now' }, ...noOther },
      // 企業の管理者が、人と権限を見直した記録。最後の1回だけを残し、それまでの分は操作の記録で確かめる。
      review: {
        '.read': `${signedIn} && ${adminOf('$board')}`, '.write': `${isAdmin} && !${isSub} && newData.exists()`, '.validate': "newData.hasChildren(['at', 'by'])",
        at: { '.validate': 'newData.val() === now' }, by: { '.validate': memberName }, ...noOther
      },
      // 解約の手続き。利用の最終日を過ぎると読むだけになり（trialEnd）、控えを受け取ってもらってから停止する。
      // armedAt は削除の予約。停止から30日たつまで付けられない。実際に消すのはサーバー（board-site.mjs）だけ。
      closing: {
        '.read': `${signedIn} && ${adminOf('$board')}`, '.write': isSiteAdmin, '.validate': "newData.hasChildren(['at', 'lastDay'])",
        at: { '.validate': `newData.val() === (data.exists() ? data.val() : now)` }, lastDay: dateText,
        trialEnd: { '.validate': `newData.isNumber() && ${fixed}` },
        copiedAt: { '.write': `${isAdmin} && !${isSub} && data.parent().exists() && newData.exists()`, '.validate': `newData.val() === now || ${kept}` },
        armedAt: { '.validate': `${kept} || (newData.val() === now && root.child('companies/' + $board + '/paused/at').val() < now - ${30 * 24 * HOUR})` },
        ...noOther
      },
      invite: { '.write': isSiteAdmin, '.validate': "newData.hasChildren(['token', 'name'])", token: { '.validate': `newData.isString() && newData.val().matches(${inviteToken})` }, name: { '.validate': name }, ...noOther },
      createdAt: { '.write': `${isSiteAdmin} && !data.exists()`, '.validate': 'newData.val() === now' },
      // 最後に使われた日。使っている人の番号は残さない。
      lastUsed: { '.write': `${isInside} && (!data.exists() || data.val() < now - ${12 * HOUR})`, '.validate': 'newData.val() === now' },
      ...noOther
    }
  },
  roomsV2: {
    $board: {
      access: {
        origin: {
          // 部署や限定プロジェクトがどの企業のものかを、中の人が知るため。停止中かどうかも、これで確かめられる。
          '.read': `(${isListed}) || ${isSupport}`,
          '.write': `${signedIn} && ${boardIsNew} && $board.matches(/^[bdp]-[a-z0-9]{20,40}$/) && newData.child('by').val() === auth.uid && (($board.matches(/^b-/) && ${originOf} === 'site' && !newData.hasChild('company') && ${isSiteAdmin}) || (((${makesDepartment}) || (${makesPrivate})) && ${adminOf(originOf, "newData.child('company').val()")} && ${activeIn("newData.child('company').val()")}))`,
          '.validate': "newData.hasChildren(['from', 'by'])",
          from: { '.validate': 'newData.isString() && newData.val().matches(/^[^\\/.#$\\[\\]]{1,60}$/)' },
          by: { '.validate': 'newData.isString()' }, company: { '.validate': 'newData.isString()' },
          ...noOther
        },
        seats: slots('seats', [['members', 'seat'], ['invites', 'seat']], `${signedIn} && data.exists() && newData.val() === auth.uid && !${member('auth.uid')}.exists() && ${inAccess}.child('members/' + auth.uid + '/invite').val() === data.val()`),
        // 社外の人。人数は、企業の人とは別の席で数える。
        guestSeats: slots('guests', [['guests', 'seat'], ['guestInvites', 'seat']], `${signedIn} && data.exists() && newData.val() === auth.uid && ${inAccess}.child('guests/' + auth.uid + '/invite').val() === data.val() && !root.child('roomsV2/' + $board + '/access/guests/' + auth.uid).exists()`),
        guests: {
          '.read': isAdmin,
          $uid: {
            '.read': isSelf,
            '.write': `!${isSub} && ((${isAdmin} && data.exists() && ${loggedBelow}) || ${joinsAsGuest})`,
            '.validate': "newData.hasChildren(['place', 'name', 'role', 'until', 'seat', 'invite'])",
            seat: { '.write': `${isAdmin} && data.exists() && newData.exists()`, '.validate': `newData.isNumber() && ${inAccess}.parent().child('guestSeats/s' + newData.val()).val() === $uid` },
            place: { '.validate': `${isInsidePlace} && ${fixed}` }, name: { '.validate': `${name} && ${fixed}` }, role: { '.validate': OUTSIDE_ROLES }, until: guestUntil,
            invite: { '.validate': `newData.isString() && newData.val().matches(${inviteToken}) && ${fixed}` }, ...noOther
          }
        },
        guestInvites: {
          '.read': isAdmin,
          $token: {
            '.read': true,
            '.write': `!${isSub} && ((${isAdmin} && ${inTerm} && (!newData.exists() || (!data.exists() && !newData.hasChild('usedBy')))) || (${signedIn} && data.exists() && !data.hasChild('usedBy') && data.child('expiresAt').val() > now && newData.child('usedBy').val() === auth.uid && newData.parent().parent().child('guests/' + auth.uid + '/invite').val() === $token))`,
            '.validate': `$token.matches(${inviteToken}) && newData.hasChildren(['board', 'place', 'name', 'role', 'until', 'seat', 'by', 'createdAt', 'expiresAt'])`,
            seat: { '.write': `${isAdmin} && data.exists() && newData.exists()`, '.validate': `newData.isNumber() && ${inAccess}.parent().child('guestSeats/s' + newData.val()).val() === $token` },
            board: { '.validate': `newData.isString() && newData.val().length <= 40 && ${fixed}` }, place: { '.validate': `${isInsidePlace} && ${fixed}` },
            name: { '.validate': `${name} && ${fixed}` }, role: { '.validate': `${OUTSIDE_ROLES} && ${fixed}` }, until: guestUntil,
            by: { '.validate': `${kept} || ${memberName}` }, createdAt: once,
            expiresAt: { '.validate': `newData.isNumber() && (${kept} || (newData.val() > now && newData.val() <= now + ${INVITE_DAYS * 24} * 3600000))` },
            usedBy: { '.validate': 'newData.val() === auth.uid' }, usedAt: nowOnly, ...noOther
          }
        },
        // 企業の部署の一覧。入っていない人には、部署の名前も見せない。しまった部署は席を空ける。
        departments: {
          '.read': isAdmin,
          $id: {
            // 中身が何も無い、作りかけの部署だけは消せる。作るときの記録は、管理者をそろえるときに残す。
            '.write': `${isAdmin} && !${isSub} && (!data.exists() || !newData.exists() || ${loggedBelow}) && (newData.exists() || !newData.parent().parent().parent().parent().child($id + '/shared').exists())`,
            '.validate': "$id.matches(/^d-[a-z0-9]{20,40}$/) && newData.hasChildren(['name', 'createdAt']) && newData.hasChild('slot') !== newData.hasChild('archivedAt')",
            name: text(1, 30), createdAt: { '.validate': 'newData.val() === (data.exists() ? data.val() : now)' },
            slot: { '.validate': "newData.isNumber() && newData.parent().parent().parent().child('departmentSlots/s' + newData.val()).val() === $id" },
            archivedAt: { '.validate': 'newData.val() === now || newData.val() === data.val()' },
            // 並べ方だけの階層。上の部署の権限は、下の部署へ及ばない。入っている人にだけ見せる。
            parent: { '.read': `${signedIn} && ${roomMember('$id', 'auth.uid')}.exists()`, '.validate': "newData.isString() && newData.val() !== $id && newData.parent().parent().child(newData.val()).exists()" },
            ...noOther
          }
        },
        departmentSlots: slots('departments', [['departments', 'slot']]),
        // 異動の予約。当日の0時までに、サーバー（board-site.mjs）が権限を入れ替えて、予約を消す。
        moves: {
          '.read': isAdmin,
          $id: {
            '.write': `!${isSub} && ${isAdmin} && ${inTerm} && (!data.exists() || !newData.exists())`,
            '.validate': `$id.matches(/^[A-Za-z0-9_-]{10,40}$/) && newData.hasChildren(['uid', 'name', 'date', 'roles', 'by', 'byUid', 'at']) && ${member("newData.child('uid').val()")}.exists() && ${member("newData.child('uid').val()")}.child('role').val() !== 'admin'`,
            uid: { '.validate': 'newData.isString()' }, name: { '.validate': `newData.val() === ${member("newData.parent().child('uid').val()")}.child('name').val()` }, date: dateText,
            roles: { $department: { '.validate': "newData.isString() && newData.val().matches(/^(none|admin|editor|contributor|viewer)$/) && newData.parent().parent().parent().parent().child('departments/' + $department).exists()" } },
            by: { '.validate': memberName }, byUid: { '.validate': 'newData.val() === auth.uid' }, at: nowOnly, ...noOther
          }
        },
        moving: { $uid: { '.write': `${isAdmin} && auth.uid === $uid`, '.validate': 'newData.val() === now' } },
        members: {
          // 担当者名から通知の届け先を引くため、同じボードの利用者どうしは一覧を読める。
          '.read': canRead,
          $uid: {
            // 管理者が誤って自分を外し、管理できる人がいなくなることを防ぐ。
            '.write': `((${isAdmin} && auth.uid !== $uid && ${loggedOnce(roomsAbove(4))}) || (${creates(inAccess)} && auth.uid === $uid && newData.child('role').val() === 'admin') || (${joins}) || ${entersPlace}) && ${keepsAdmin} && ${keepsSeat}`,
            '.validate': `newData.hasChildren(['role', 'name']) && (${isSub} ? ((${inCompany}.child('name').val() === newData.child('name').val() && !newData.hasChild('guest')) || ${isOutside}) : (!${registered} || newData.hasChild('seat') || data.exists()))`,
            // 人が抜けて席を詰めるとき、管理者は自分の席の番号も直せる。
            seat: { '.write': `${isAdmin} && newData.exists()`, '.validate': `!${isSub} && newData.isNumber() && ${inAccess}.parent().child('seats/s' + newData.val()).val() === $uid` },
            role: { '.validate': "newData.val() === 'admin' || newData.val() === 'editor' || newData.val() === 'contributor' || newData.val() === 'viewer'" },
            name: { '.validate': name },
            // 部署での権限の終わり。管理者には付けない。
            until: { '.validate': `${isSub} && newData.isNumber() && newData.parent().child('role').val() !== 'admin'` },
            // 社外の人の印。使える最後の日は、企業のルームの guests が持つ。
            guest: { '.validate': `${isSub} && newData.val() === true` },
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
            '.write': `(${isAdmin} && (!newData.exists() || (!data.exists() && !newData.hasChild('usedBy') && newData.child('role').val() !== 'admin' && ${loggedOnce(roomsAbove(4))}))) || (${isSiteAdmin} && ${registered} && ${loggedBelow} && (newData.exists() ? !data.exists() && !newData.hasChild('usedBy') && newData.child('role').val() === 'admin' : !data.hasChild('usedBy') && data.child('role').val() === 'admin')) || (${signedIn} && data.exists() && !data.hasChild('usedBy') && data.child('expiresAt').val() > now && newData.child('usedBy').val() === auth.uid && newData.parent().parent().child('members/' + auth.uid + '/invite').val() === $token)`,
            '.validate': `$token.matches(${inviteToken}) && newData.hasChildren(['board', 'role', 'name', 'by', 'createdAt', 'expiresAt']) && (${isSub} || !${registered} || newData.hasChild('seat') || data.exists())`,
            seat: { '.write': `${isAdmin} && data.exists() && newData.exists()`, '.validate': `!${isSub} && newData.isNumber() && ${inAccess}.parent().child('seats/s' + newData.val()).val() === $token` },
            // 参加と同時に入る部署。
            departments: { $id: { '.validate': "newData.val() === true && $id.matches(/^d-/) && (data.exists() || !data.parent().parent().exists())" } },
            board: { '.validate': `newData.isString() && newData.val().length <= 40 && ${fixed}` },
            role: { '.validate': `(newData.val() === 'admin' || newData.val() === 'editor' || newData.val() === 'contributor' || newData.val() === 'viewer') && ${fixed}` },
            name: { '.validate': `${name} && ${fixed}` },
            by: { '.validate': `data.exists() ? newData.val() === data.val() : (newData.val() === ${member('auth.uid')}.child('name').val() || (newData.val() === '${OPERATOR}' && newData.parent().child('role').val() === 'admin'))` },
            createdAt: { '.validate': 'newData.val() === (data.exists() ? data.val() : now)' },
            expiresAt: { '.validate': `newData.isNumber() && (data.exists() ? newData.val() === data.val() : newData.val() > now && newData.val() <= now + ${INVITE_DAYS * 24} * 3600000)` },
            usedBy: { '.validate': 'newData.val() === auth.uid' }, usedAt: { '.validate': 'newData.val() === now' },
            ...noOther
          }
        },
        // 全員に2段階認証を求めるか。求める人は、先に自分が使っていること。まだ使っていない人にも、求められていることは見せる。
        secondFactor: { '.read': `(${isListed}) || ${isGuestOf}`, '.write': `!${isSub} && ${isAdmin} && ${loggedHere} && (!newData.exists() || ${usedSecond})`, '.validate': 'newData.val() === true' },
        // もう一度ログインするまでの日数。過ぎた人にも、理由を見せるため読ませる。
        loginDays: { '.read': `(${isListed}) || ${isGuestOf}`, '.write': `!${isSub} && ${isAdmin} && ${loggedHere} && ${inTerm}`, '.validate': 'newData.val() === 1 || newData.val() === 7 || newData.val() === 30 || newData.val() === 90' },
        // 書き出せる人。無ければ全員。
        exportFrom: { '.read': `${canRead} || ${isGuestOf}`, '.write': `!${isSub} && ${isAdmin} && ${loggedHere} && ${inTerm}`, '.validate': "newData.val() === 'editor' || newData.val() === 'admin'" },
        // 保存の前に確かめる番号の種類。判定は画面だけで行う。
        guard: { '.read': `${canRead} || ${isGuestOf}`, '.write': `!${isSub} && ${isAdmin} && ${loggedHere} && ${inTerm}`, digits: { '.validate': 'newData.isNumber() && newData.val() >= 4 && newData.val() <= 10 && newData.val() % 1 === 0' },
          ...Object.fromEntries(['phone', 'mail', 'number'].map(kind => [kind, { '.validate': 'newData.val() === true' }])), ...noOther },
        // 完了したタスクを残す年数。過ぎたものを一覧に出すだけで、消すのは管理者。
        taskKeep: { '.read': canRead, '.write': `!${isSub} && ${isAdmin} && ${loggedHere} && ${inTerm}`, '.validate': 'newData.val() === 1 || newData.val() === 3 || newData.val() === 5 || newData.val() === 7 || newData.val() === 10' },
        // 会話の保存期間（月）。at から30日たつと、過ぎた会話をサーバーが消し始める。
        messageKeep: { '.read': canRead, '.write': `!${isSub} && ${isAdmin} && ${loggedHere} && ${inTerm} && (!newData.exists() || newData.child('at').val() === now)`, '.validate': "newData.hasChildren(['months', 'at'])",
          months: { '.validate': 'newData.val() === 12 || newData.val() === 36 || newData.val() === 60' }, at: { '.validate': 'newData.isNumber()' }, ...noOther },
        // 企業が使わないと決めた機能。企業の全員が、画面から隠すために読む。
        off: { '.read': `${canRead} || ${isGuestOf}`, $feature: { '.write': `!${isSub} && ${isAdmin} && ${loggedBelow} && ${inTerm}`, '.validate': `newData.val() === true && ${featureName}` } },
        // 左上に出す企業のロゴと色。ロゴは画面で小さくした画像を、文字にして置く。
        brand: { '.read': `${canRead} || ${isGuestOf}`, '.write': `!${isSub} && ${isAdmin} && ${inTerm}`, logo: { '.validate': `newData.isString() && newData.val().length <= ${LOGO_MAX} && newData.val().matches(/^data:image\\/(png|webp);base64,[A-Za-z0-9+\\/]+=*$/)` }, color: { '.validate': 'newData.isString() && newData.val().matches(/^#[0-9a-f]{6}$/)' }, ...noOther },
        // だれが、いつ、どの端末でログインしているか。s とログインした時刻（秒）を番号にする。本人と企業の管理者だけが読む。
        // 書けるのは、いまの端末の分だけ。ほかの端末には out（外した時刻）だけを付けられ、取り消せない。
        // 一覧は管理者だけ（利用を停止した人の記録も探せるように）。1人分は本人も読める。
        logins: { '.read': isAdmin, $uid: {
          '.read': isSelf,
          $login: {
            '.write': `!${isSub} && ((${isOwner}) || (${isAdmin}) || (${isSelf} && ${isGuestOf})) && (newData.exists() ? newData.child('out').val() === data.child('out').val() || !data.hasChild('out') : !data.hasChild('out') && data.child('seen').val() < now - ${LOGIN_DAYS * 24 * HOUR})`,
            '.validate': "$login.matches(/^s[0-9]{10}$/) && newData.hasChildren(['seen', 'device'])",
            seen: { '.validate': `${kept} || (${isLoginHere} && newData.val() === now)` },
            device: { '.validate': `${kept} || (${isLoginHere} && newData.isString() && newData.val().length >= 1 && newData.val().length <= 40)` },
            left: { '.validate': `${kept} || (${isLoginHere} && newData.val() === now)` },
            strong: { '.validate': `${kept} || (${isLoginHere} && newData.val() === true && ${usedSecond})` },
            out: { '.validate': `${kept} || newData.val() === now` },
            ...noOther
          }
        } },
        requests: {
          '.read': isAdmin,
          $uid: {
            '.read': isSelf,
            '.write': `(${isSelf} && !data.exists() && newData.exists() && !${isSub} && root.child('roomsV2/' + $board + '/access/members').exists()) || ((${isSelf} || ${isAdmin}) && !newData.exists())`,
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
        // 1つの場所の共有データを丸ごと消す書き込みは、画面からは行わない。作りかけの部署を片付けるときだけ、管理者が印を付けて消せる。
        '.write': `${canEdit} && (newData.hasChild('meta') || !data.hasChild('meta') || ${moving})`,
        // 企業を作るときの、ルームの名前と最初の管理者の担当者名。
        meta: { '.write': `${isSiteAdmin} && ${boardIsNew} && $board.matches(/^b-/)` },
        tasks: {
          '.indexOn': ['status', 'assignee', 'priority', 'dueDate', 'updatedAt', 'completedAt'],
          $id: {
            '.write': `${isContributor} && !data.exists() && newData.child('title').isString() && newData.child('createdBy').val() === ${member('auth.uid')}.child('name').val() && newData.child('revision').val() === 1`,
            // コメントは最後に1件ずつ足す。版は、コメントを足す更新でだけ、1つ進められる。
            comments: { $n: { '.write': `${isContributor} && $n.matches(/^[0-9]{1,6}$/) && !data.exists() && data.parent().parent().exists() && newData.parent().parent().child('lastComment').val() === $n && newData.parent().parent().child('revision').val() !== data.parent().parent().child('revision').val() && newData.child('author').val() === ${member('auth.uid')}.child('name').val() && newData.child('text').isString() && newData.child('text').val().length >= 1 && newData.child('text').val().length <= 6000 && newData.child('createdAt').isNumber() && newData.child('createdAt').val() <= now + 600000 && !newData.hasChild('changes') && !newData.hasChild('reactions') && !newData.hasChild('deletedAt')` } },
            lastComment: { '.write': `${isContributor} && newData.isString() && ${addsComment('newData.val()')}` },
            revision: { '.write': `${isContributor} && newData.val() === (data.isNumber() ? data.val() : 0) + 1 && ${addsComment("newData.parent().child('lastComment').val()")}` }
          }
        },
        schedules: { '.indexOn': ['assignee'] },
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
            '.write': `(${isOwner}) || (${isAdmin} && ${moving})`,
            '.validate': `newData.val() === ${member('$uid')}.child('name').val()`
          }
        }
      },
      // 記録できるのは編集者以上。直す・消すのは記録した本人と管理者。
      worklogs: {
        '.read': canRead,
        '.indexOn': ['task', 'date'],
        $id: {
          '.write': `${canEdit} && ${inUse('worklogs')} && (data.exists() ? (data.child('uid').val() === auth.uid || ${role} === 'admin') : (newData.child('uid').val() === auth.uid || ${moving})) && ${totalMatches}`,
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
          '.write': `((${operatorInvites("newData.child('action').val()")} || (${isInside}) || ${isSupport} || ${isGuestBelow}) && !data.exists() && newData.exists()) || (${isAdmin} && data.exists() && !newData.exists() && data.child('at').val() < now - ${365 * 24 * HOUR})`,
          '.validate': "newData.hasChildren(['at', 'uid', 'name', 'action', 'target'])",
          at: { '.validate': 'newData.val() === now' },
          uid: { '.validate': 'newData.val() === auth.uid' },
          name: { '.validate': `${memberName} || ((${operatorInvites("newData.parent().child('action').val()")} || ${isSupport}) && newData.val() === '${SUPPORT_NAME}') || (${isGuestBelow} && newData.val() === ${guest}.child('name').val())` },
          action: { '.validate': `newData.isString() && newData.val().matches(/^[a-z]{1,20}[.][a-z-]{1,30}$/) && (newData.val() !== 'export.file' || ${mayExport})` },
          target: text(1, 120), detail: text(1, 80),
          ...noOther
        }
      },
      // 権限と安全の設定を変えたときの、いちばん新しい記録の番号。同じ更新で足した記録だけを指せる。
      auditLast: {
        '.write': `((${operatorInvites("newData.parent().child('audit/' + newData.val() + '/action').val()")} || (${isInside}) || ${isSupport} || ${isGuestBelow}) && newData.exists())`,
        '.validate': `newData.isString() && newData.val().matches(/^[A-Za-z0-9_-]{10,40}$/) && !data.parent().child('audit/' + newData.val()).exists() && newData.parent().child('audit/' + newData.val() + '/at').val() === now && newData.parent().child('audit/' + newData.val() + '/action').val().matches(${LOGGED})`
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
      bulletins, checks, approvalForms, approvals, desks, sent, people, peopleNotes, absences, bookings, duties, meetings, weeklies, ledger, reception, automation,
      intake: {
        '.read': canRead,
        '.indexOn': ['createdAt'],
        $id: {
          '.write': `(${canEdit} && data.exists()) || (!data.exists() && newData.child('status').val() === 'new' && !newData.hasChild('taskId') && !newData.hasChild('handledBy') && !newData.hasChild('reply') && !newData.hasChild('repliedAt') && (${sendsInside} || (newData.child('form').val() !== 'internal' && !newData.hasChild('from') && !newData.hasChild('company') && ${formOf}.child('enabled').val() === true && ${formOf}.child('board').val() === $board && ${running} && ${inTerm} && ${inUse('intake')} && newData.parent().parent().parent().parent().child('intakeForms/' + newData.child('form').val() + '/gate/last').val() === $id)))`,
          '.validate': `$id.matches(${token}) && newData.hasChildren(['form', 'title', 'body', 'name', 'status', 'createdAt'])`,
          form: { '.validate': `newData.isString() && (newData.val() === 'internal' || newData.val().matches(${token})) && ${fixed}` },
          // 社内の別の部署からの依頼。出した人と企業は、あとから変えられない。
          from: { '.validate': `newData.isString() && ${fixed}` }, company: { '.validate': `newData.isString() && ${fixed}` },
          title: text(1, 80), body: text(1, 3000), name: text(1, 40), contact: text(0, 100),
          dept: text(1, 40), kind: text(1, 40), due: { '.validate': 'newData.isString() && newData.val().matches(/^20[0-9]{2}-[01][0-9]-[0-3][0-9]$/)' },
          // プロジェクトに足した項目への答え（文字列にした一覧）
          reply: text(1, 500), extra: text(1, 6000),
          status: { '.validate': "newData.val() === 'new' || newData.val() === 'task' || newData.val() === 'declined' || newData.val() === 'done'" },
          createdAt: { '.validate': 'newData.val() === (data.exists() ? data.val() : now)' },
          // はじめて返事をしたか、未対応でなくした時刻。返事の目安を守れたかを数える。
          repliedAt: { '.validate': `newData.val() === now || ${kept}` },
          taskId: text(1, 80), handledBy: text(1, 12), updatedAt: { '.validate': 'newData.val() === now || newData.val() === data.val()' },
          ...noOther
        }
      },
      personal: {
        $uid: {
          '.read': `(${isOwner}) || (${isSelf} && ${isSupport})`,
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
      '.write': `${signedIn} && (!data.exists() || ${adminOf("data.child('board').val()", homeOf("data.child('board').val()"))}) && (!newData.exists() || (${adminOf("newData.child('board').val()", homeOf("newData.child('board').val()"))} && ${activeIn(homeOf("newData.child('board').val()"))}))`,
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
  const known = ['.read', '.write', 'rooms', ...Object.keys(accountRules), 'messagingAccessV1', 'messagingV1', 'messagingRosterV1', 'messagingControlV1'];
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
