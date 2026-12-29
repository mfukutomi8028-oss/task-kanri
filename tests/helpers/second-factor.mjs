// 認証用エミュレータは認証アプリ（TOTP）に対応していないため、その分だけを代わりに答える。
// 通行証には本番と同じ印（sign_in_second_factor）を付けるので、許可の設定は本物で判定される。
export const CODE = '246810';
const AUTH = 'http://127.0.0.1:9099/', FACTOR = 'synthetic-factor';
const open = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
function mark(token) {
  const claims = open(token), body = { ...claims, firebase: { ...claims.firebase, sign_in_second_factor: 'totp', second_factor_identifier: FACTOR } };
  return `${token.split('.')[0]}.${Buffer.from(JSON.stringify(body)).toString('base64url')}.`;
}
// enrolled は、設定を済ませた人の番号。複数の画面で同じものを渡す。
export async function serveSecondFactor(page, enrolled) {
  const strong = new Set(), waiting = new Map(), info = [{ mfaEnrollmentId: FACTOR, displayName: '認証アプリ', enrolledAt: new Date(0).toISOString(), totpInfo: {} }];
  const pass = ({ idToken, refreshToken }) => { strong.add(refreshToken); return { idToken: mark(idToken), refreshToken }; };
  await page.route(`${AUTH}**`, async route => {
    const request = route.request(), url = request.url(), json = value => route.fulfill({ json: value, headers: { 'access-control-allow-origin': '*' } });
    const refuse = message => route.fulfill({ status: 400, json: { error: { code: 400, message } }, headers: { 'access-control-allow-origin': '*' } });
    if (request.method() !== 'POST') return route.continue();
    if (url.includes('/v1/token')) {
      const answer = await (await route.fetch()).json(), used = strong.has(new URLSearchParams(request.postData()).get('refresh_token'));
      if (used) { strong.add(answer.refresh_token); answer.id_token = mark(answer.id_token); answer.access_token = answer.id_token; }
      return json(answer);
    }
    const action = /(mfa\w+|accounts):(\w+)/.exec(url)?.slice(1).join(':'), body = request.postDataJSON() || {}, right = body.totpVerificationInfo?.verificationCode === CODE;
    if (action === 'mfaEnrollment:start') return json({ totpSessionInfo: { sharedSecretKey: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', verificationCodeLength: 6, hashingAlgorithm: 'SHA1', periodSec: 30, sessionInfo: 'synthetic', finalizeEnrollmentTime: new Date(Date.now() + 600000).toISOString() } });
    if (action === 'mfaEnrollment:finalize') { if (!right) return refuse('INVALID_CODE'); enrolled.add(open(body.idToken).user_id); return json(pass({ idToken: body.idToken, refreshToken: page.lastRefresh })); }
    if (action === 'mfaEnrollment:withdraw') { enrolled.delete(open(body.idToken).user_id); return json({ idToken: body.idToken, refreshToken: page.lastRefresh }); }
    if (action === 'mfaSignIn:finalize') return right ? json(pass(waiting.get(body.mfaPendingCredential))) : refuse('INVALID_CODE');
    if (action === 'accounts:signInWithPassword') {
      const response = await route.fetch(), answer = await response.json();
      if (!response.ok()) return route.fulfill({ response });
      page.lastRefresh = answer.refreshToken;
      if (!enrolled.has(answer.localId)) return route.fulfill({ response });
      waiting.set(answer.localId, answer);
      return json({ localId: answer.localId, email: answer.email, mfaPendingCredential: answer.localId, mfaInfo: info });
    }
    if (action === 'accounts:lookup') {
      const answer = await (await route.fetch()).json();
      for (const user of answer.users || []) if (enrolled.has(user.localId)) user.mfaInfo = info;
      return json(answer);
    }
    return route.continue();
  });
}
