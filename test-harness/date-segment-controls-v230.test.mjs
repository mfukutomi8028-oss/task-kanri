import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('Ver.230 controller keeps the proven v127 DOM contract without injecting presentation CSS', () => {
  const controller = read('date-segment-controls-v230.js');

  assert.match(controller, /const SELECTOR = 'input\[type="date"\], input\[type="datetime-local"\]';/);
  assert.match(controller, /const DATE_MIN = "1900-01-01";/);
  assert.match(controller, /const DATE_MAX = "9999-12-31";/);
  assert.match(controller, /function buildControl\(source\)/);
  assert.match(controller, /source\.dataset\.dateSegmentV127 = "true"/);
  assert.match(controller, /wrapper\.__syncDateSegmentsV127/);
  assert.match(controller, /function isValidDateParts\(year, month, day\)/);
  assert.match(controller, /function isValidTimeParts\(hour, minute\)/);
  assert.match(controller, /typeof source\.showPicker === "function"/);
  assert.doesNotMatch(controller, /document\.querySelectorAll/, '付ける場所は呼び出す側が渡す');

  assert.doesNotMatch(controller, /function installStyle\s*\(/);
  assert.doesNotMatch(controller, /dateSegmentControlStyleV127/);
  assert.doesNotMatch(controller, /style\.textContent\s*=/);
  assert.doesNotMatch(controller, /document\.head\.appendChild\(style\)/);
});

test('Ver.230 presentation owns the former inline date-segment styling', () => {
  const presentation = read('ui-date-segment-controls-v230.css');

  for (const selector of [
    '.date-segment-control-v127',
    '.date-segment-control-v127:focus-within',
    '.date-segment-control-v127.is-invalid',
    'input.date-segment-input-v127',
    'input.date-segment-year-v127',
    'input.date-segment-two-v127',
    '.date-segment-picker-v127',
    'input.date-native-source-v127'
  ]) {
    assert.ok(presentation.includes(selector), `presentation selector missing: ${selector}`);
  }
  assert.match(presentation, /@media \(max-width: 520px\)/);
  assert.match(presentation, /min-height:\s*52px\s*!important/);
  assert.match(presentation, /border-radius:\s*16px\s*!important/);
});
