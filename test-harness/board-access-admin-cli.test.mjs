import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBoardAccessAdminArgs,boardAccessAdminProject} from '../security/board-access-admin.mjs';
const prod=['--project','task-kanri-2ad16'];
const demo=['--project','demo-task-kanri-native-login','--emulator'];
test('account creation is explicit, dry-run by default and cannot accept a password or role',()=>{
  assert.deepEqual(parseBoardAccessAdminArgs(['create-account',...prod,'--email','new@example.invalid']),{
    projectId:'task-kanri-2ad16',emulator:false,apply:false,command:{action:'create-account',email:'new@example.invalid'}
  });
  assert.equal(parseBoardAccessAdminArgs(['create-account',...demo,'--email','new@example.invalid','--apply']).apply,true);
  for(const args of [
    ['create-account',...prod,'--email','new@example.invalid','--password','secret'],
    ['create-account',...prod,'--email','new@example.invalid','--role','admin'],
    ['create-account',...prod,'--email','new@example.invalid','--apply','--apply'],
    ['create-account','--project','wrong','--email','new@example.invalid']
  ])assert.throws(()=>parseBoardAccessAdminArgs(args));
});
test('grant, role change, revocation and reactivation require exact scoped arguments',()=>{
  assert.deepEqual(parseBoardAccessAdminArgs(['grant-access',...prod,'--room','room-a','--uid','alice','--name','Alice','--role','editor']),{
    projectId:'task-kanri-2ad16',emulator:false,apply:false,
    command:{action:'grant-access',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'}
  });
  assert.equal(parseBoardAccessAdminArgs(['change-role',...prod,'--room','room-a','--uid','alice','--role','viewer','--apply']).command.role,'viewer');
  assert.equal(parseBoardAccessAdminArgs(['revoke-access',...prod,'--room','room-a','--uid','alice']).command.action,'revoke-access');
  assert.equal(parseBoardAccessAdminArgs(['reactivate-access',...prod,'--room','room-a','--uid','alice']).command.action,'reactivate-access');
  assert.equal(parseBoardAccessAdminArgs(['inspect-access',...prod,'--room','room-a','--uid','alice']).apply,false);
  assert.equal(parseBoardAccessAdminArgs(['list-access',...prod,'--room','room-a']).command.action,'list-access');
  assert.throws(()=>parseBoardAccessAdminArgs(['list-access',...prod,'--room','room-a','--apply']));
  assert.throws(()=>parseBoardAccessAdminArgs(['grant-access',...prod,'--room','room-a','--uid','alice','--name','Alice','--role','owner']));
  assert.throws(()=>parseBoardAccessAdminArgs(['revoke-access',...prod,'--room','room-a','--uid','alice','--role','admin']));
});
test('production and emulator projects cannot be mixed or selected by implicit environment',()=>{
  assert.deepEqual(boardAccessAdminProject('task-kanri-2ad16',false,{}),{
    projectId:'task-kanri-2ad16',databaseURL:'https://task-kanri-2ad16-default-rtdb.firebaseio.com'
  });
  assert.throws(()=>boardAccessAdminProject('task-kanri-2ad16',false,{FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9097'}));
  assert.throws(()=>boardAccessAdminProject('demo-task-kanri-native-login',false,{}));
  assert.throws(()=>boardAccessAdminProject('demo-task-kanri-native-login',true,{FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9097'}));
  assert.deepEqual(boardAccessAdminProject('demo-task-kanri-native-login',true,{
    FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9097',FIREBASE_DATABASE_EMULATOR_HOST:'127.0.0.1:9017'
  }),{projectId:'demo-task-kanri-native-login',databaseURL:'http://127.0.0.1:9017/?ns=demo-task-kanri-native-login'});
});
