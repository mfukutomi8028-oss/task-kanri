import test from 'node:test';
import assert from 'node:assert/strict';
import {validProductionBoardReadPath} from '../security/production-board-read-path-v1.mjs';

const scope={roomId:'room-a',uid:'alice'};

test('allows only the exact reviewed board leaf paths',()=>{
  for(const leaf of ['tasks','schedules','knowledge','businessMemos','taskStarts'])
    assert.equal(validProductionBoardReadPath('roomsV2/room-a/shared/'+leaf,scope),true,leaf);
  for(const leaf of ['todos','stickyNotes','inbox','reminders','statusSettings'])
    assert.equal(validProductionBoardReadPath('roomsV2/room-a/personal/alice/'+leaf,scope),true,leaf);
});
test('rejects root, unreviewed, legacy, malformed and prototype-key paths',()=>{
  for(const path of [null,{},'rooms/room-a/tasks','roomsV2/room-a','roomsV2/room-a/shared','roomsV2/room-a/shared/tasks/a',
    'roomsV2/room-a/personal','roomsV2/room-a/personal/alice','roomsV2/room-a/personal/alice/todos/a','roomsV2/room-a/internal/identities',
    'roomsV2/room-a/operations','roomsV2/room-a/access/members','roomsV2/room-a/shared/unknown',
    '/roomsV2/room-a/shared/tasks','roomsV2/room-a/shared/tasks/','roomsV2/../shared/tasks',
    'roomsV2/constructor/shared/tasks','roomsV2/room-a/personal/__proto__/todos','roomsV2/room-a/personal/a%2Fb/todos',
    'roomsV2/'+ 'x'.repeat(81)+'/shared/tasks'])
    assert.equal(validProductionBoardReadPath(path,scope),false,String(path));
});

test('rejects a valid leaf belonging to another room or UID or missing scope',()=>{
  assert.equal(validProductionBoardReadPath('roomsV2/room-b/shared/tasks',scope),false);
  assert.equal(validProductionBoardReadPath('roomsV2/room-a/personal/bob/todos',scope),false);
  assert.equal(validProductionBoardReadPath('roomsV2/room-a/shared/tasks'),false);
});
