import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContent } from '../src/insights/prompt.ts';

const item = { meter_id: 'a', kind: 'absence', notable: false, title: 'Titel', text: 'Text' };

test('Antwort der KI: unbekannte Zähler werden zu „mehrere“, leere Punkte fallen weg', () => {
  const c = parseContent(
    JSON.stringify({ summary: ' Kurz. ', items: [item, { ...item, meter_id: 'fremd' }, { ...item, text: ' ' }] }),
    ['a'],
  );
  assert.equal(c.summary, 'Kurz.');
  assert.deepEqual(c.items.map((i) => i.meterId), ['a', null]);
});

test('Antwort der KI: höchstens acht Punkte, falsches Format wird abgelehnt', () => {
  assert.equal(parseContent(JSON.stringify({ summary: '', items: Array(12).fill(item) }), ['a']).items.length, 8);
  assert.throws(() => parseContent('{"summary":"x"}', []));
  assert.throws(() => parseContent('{"summary":', []));
});
