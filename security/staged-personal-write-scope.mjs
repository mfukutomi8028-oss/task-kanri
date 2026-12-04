// Shared private collection boundary for isolated trusted room transactions.
// The caller supplies a UID derived from a verified formal account token.
export const record = value => value !== null && typeof value === 'object'
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
export const own = (value, key) => Object.hasOwn(value, key);
export const safeKey = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)
  && !['constructor', 'prototype', '__proto__'].includes(value);
export const deny = reason => ({action:'deny',reason});
// Persisted suspension markers take precedence over a stale approval flag.
export const isActiveApprovedIdentity = value => record(value) && value.approved === true
  && !own(value,'suspendedAt') && !own(value,'suspendedByUid');
const roles = new Set(['viewer', 'editor', 'admin']);
const map = (parent, key) => !own(parent,key) ? {} : record(parent[key]) ? parent[key] : null;

export function resolvePersonalWriteScope(room,uid,collection,ledger,tombstones) {
  if (!record(room)) return deny('room-unavailable');
  if (!safeKey(uid)) return deny('invalid-intent');
  const members=room.access?.members, identities=room.internal?.identities;
  if (!record(members) || !own(members,uid) || !roles.has(members[uid])
    || !record(identities) || !own(identities,uid) || !isActiveApprovedIdentity(identities[uid])) return deny('not-authorized');
  const personal=map(room,'personal'), operations=map(room,'operations');
  if (!personal || !operations) return deny('room-unavailable');
  const person=map(personal,uid), allWrites=map(operations,ledger), allDeleted=map(operations,tombstones);
  if (!person || !allWrites || !allDeleted) return deny('room-unavailable');
  const records=map(person,collection), writes=map(allWrites,uid), deleted=map(allDeleted,uid);
  if (!records || !writes || !deleted) return deny('room-unavailable');
  return {personal,operations,person,allWrites,allDeleted,records,writes,deleted,identities};
}
