// 権限と安全の設定を変える書き込みに、画面（audit-log.js）と同じ操作の記録を足す。
// Rulesの検査は、記録の有無ではなく「だれが何を変えられるか」を確かめるものが多いため、ここで足して揃える。
const GUARDED = /^roomsV2\/([^/]+)\/access\/(?:(?:members|guests)\/([^/]+)(?:\/(?:role|until|name))?|departments\/[^/]+(?:\/[^/]+)?|invites\/[A-Za-z0-9]+|secondFactor|loginDays|exportFrom|guard(?:\/[^/]+)?|taskKeep|messageKeep(?:\/[^/]+)?|off\/[^/]+)$/;
let serial = 0;
export function withLog(changes, { uid, name, at }) {
  const added = {};
  for (const [path, value] of Object.entries(changes)) {
    const support = path.match(/^siteSupport\/[^/]+$/) && value?.company, found = path.match(GUARDED);
    const place = support || (found && found[2] !== uid ? found[1] : '');
    if (!place || changes[`roomsV2/${place}/auditLast`]) continue;
    const id = `log${Date.now().toString(36)}${String(serial += 1).padStart(6, '0')}`;
    added[`roomsV2/${place}/auditLast`] = id;
    added[`roomsV2/${place}/audit/${id}`] = { at, uid, name, action: 'member.role', target: '検査' };
  }
  return { ...changes, ...added };
}
