// Server-only path fence for a verified board-read session. No client path,
// room-root read, other user's data, or unmigrated legacy path is accepted.
const shared=new Set(['tasks','schedules','knowledge','businessMemos','taskStarts']);
const personal=new Set(['todos','stickyNotes','inbox','inboxArchive','reminders','statusSettings']);
const key=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&
  !['constructor','prototype','__proto__'].includes(value);
export function validProductionBoardReadPath(path,scope){
  if(typeof path!=='string'||!key(scope?.roomId)||!key(scope?.uid))return false;
  const parts=path.split('/');
  if(parts[0]!=='roomsV2'||parts[1]!==scope.roomId)return false;
  return parts.length===4&&parts[2]==='shared'&&shared.has(parts[3])||
    parts.length===5&&parts[2]==='personal'&&parts[3]===scope.uid&&personal.has(parts[4]);
}
