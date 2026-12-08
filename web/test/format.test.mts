import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usage, shortWeek, fromPriceInput, toPriceInput, unitPrice, usesCent } from '../src/lib/format.ts';

test('Arbeitspreise: kWh in Cent, Wasser in Euro', () => {
  assert.equal(usesCent('kWh'), true);
  assert.equal(usesCent('m³'), false);
  assert.equal(fromPriceInput(31.5, 'kWh'), 0.315);
  assert.equal(toPriceInput(0.315, 'kWh'), 31.5);
  assert.equal(toPriceInput(0.3214, 'kWh'), 32.14);
  assert.equal(fromPriceInput(2.1, 'm³'), 2.1);
  assert.equal(unitPrice(0.315, 'kWh'), '31,50 ct/kWh');
  assert.equal(unitPrice(2.1, 'm³'), '2,10 €/m³');
});

test('Sehr kleine Kubikmeter als Liter', () => {
  assert.equal(usage(0.03, 'm³'), '30 l');
  assert.equal(usage(0.5, 'm³', 2), '0,50 m³');
  assert.equal(usage(0, 'm³'), '0,0 m³');
  assert.equal(usage(0.03, 'kWh'), '0,0 kWh');
});

test('Kalenderwoche kurz', () => {
  assert.equal(shortWeek('KW 45/2026 (02.11.2026)'), 'KW 45 (02.11.)');
  assert.equal(shortWeek('KW 45/2026 (02.11.2026)*'), 'KW 45 (02.11.)*');
});
