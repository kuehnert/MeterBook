import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAutoAccept } from '../src/photos/auto-accept.ts';

const ocr = (conf: number, extra = {}) =>
  ({ model: 'x', meterId: 'm', meterConfidence: 1, serialNumberSeen: null, serialNumberMatches: null, issues: [],
     registers: [{ registerId: 'r1', value: 12.3, confidence: conf, digits: '123', box: null }], ...extra }) as never;

test('ab 95 % wird übernommen', () => {
  assert.equal(canAutoAccept(ocr(0.95), ['r1'], []), true);
  assert.equal(canAutoAccept(ocr(0.949), ['r1'], []), false);
});
test('Warnung, falsche Nummer, fehlendes Zählwerk oder kein Zähler verhindern Übernahme', () => {
  assert.equal(canAutoAccept(ocr(0.99), ['r1'], [{ warnings: [{}] }]), false);
  assert.equal(canAutoAccept(ocr(0.99, { serialNumberMatches: false }), ['r1'], []), false);
  assert.equal(canAutoAccept(ocr(0.99), ['r1', 'r2'], []), false);
  assert.equal(canAutoAccept(ocr(0.99, { meterId: null }), ['r1'], []), false);
});
