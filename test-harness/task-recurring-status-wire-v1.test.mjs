import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('../security/task-recurring-status-wire-v1.mjs').catch(e=>{if(e.code!=='ERR_MODULE_NOT_FOUND'||!e.message.includes('task-recurring-status-wire-v1.mjs'))throw e;return {};});
const valid=v=>mod.validRecurringTaskStatusIntentV1?.(v);
const cmd={kind:'recurring-status',requestId:'finish-a',taskKey:'rec-series-2027-01-25',expectedRevision:1,status:'\u5b8c\u4e86',completedMemo:'Done'};
test('reviewed completion and reopening commands preserve the same wire contract',()=>{assert.equal(valid(cmd),true);assert.equal(valid({...cmd,status:'\u672a\u7740\u624b',completedMemo:''}),true);});
test('reject a caller-selected topology or identity, an ordinary status command, and unsafe keys',()=>{for(const value of [{...cmd,mode:'root'},{...cmd,uid:'alice'},{...cmd,kind:'status'},{...cmd,taskKey:'../bad'},{...cmd,requestId:'__proto__'}])assert.equal(valid(value),false);});
test('reject invalid revisions, malformed statuses and unsupported completion memos',()=>{for(const value of [{...cmd,expectedRevision:0},{...cmd,expectedRevision:Number.MAX_SAFE_INTEGER-1},{...cmd,status:'\u5b8c \u4e86'},{...cmd,status:'\u672a\u7740\u624b'},{...cmd,completedMemo:'\u0000'},{...cmd,completedMemo:'x'.repeat(2001)}])assert.equal(valid(value),false);});
