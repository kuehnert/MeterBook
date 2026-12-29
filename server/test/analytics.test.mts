import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY,
  absenceRate,
  advances,
  bucketLabel,
  bucketStart,
  buckets,
  buildSeries,
  calendarDaysBetween,
  checkReading,
  consumption,
  costs,
  readingIntervals,
  valueAt,
} from '../src/stats/analytics.ts';

const d = (s: string) => new Date(s);
const t = (s: string) => new Date(s).getTime();

test('Gerätewechsel wird herausgerechnet', () => {
  const pts = buildSeries(
    [
      { readAt: d('2024-01-01T00:00'), value: 1000 },
      { readAt: d('2024-07-01T00:00'), value: 50 },
    ],
    [{ exchangedAt: d('2024-06-01T00:00'), oldFinalValue: 1500, newInitialValue: 0 }],
  );
  assert.deepEqual(
    pts.map((p) => p.v),
    [1000, 1500, 1550],
  );
});

test('Interpolation und Hochrechnung', () => {
  const pts = buildSeries(
    [
      { readAt: d('2025-01-01T00:00'), value: 0 },
      { readAt: d('2025-01-11T00:00'), value: 100 },
    ],
    [],
  );
  assert.equal(valueAt(pts, t('2025-01-06T00:00'))!.v, 50);
  assert.equal(valueAt(pts, t('2025-01-21T00:00')), null);
  const ex = valueAt(pts, t('2025-01-21T00:00'), true)!;
  assert.equal(ex.kind, 'extrapolated');
  assert.ok(Math.abs(ex.v - 200) < 1e-6);
});

test('Verbrauch über Monatsgrenzen, geschätzt bei großen Lücken', () => {
  const pts = buildSeries(
    [
      { readAt: d('2024-07-01T00:00'), value: 0 },
      { readAt: d('2025-07-01T00:00'), value: 3650 },
    ],
    [],
  );
  const c = consumption(pts, t('2024-08-01T00:00'), t('2024-09-01T00:00'))!;
  assert.ok(Math.abs(c.value - 310) < 0.01);
  assert.equal(c.estimated, true);
  const year = consumption(pts, t('2024-07-01T00:00'), t('2025-07-01T00:00'))!;
  assert.equal(year.value, 3650);
  assert.equal(year.estimated, false);
});

test('Abrechnungsperiode beginnt im Juli', () => {
  const b = { month: 7, day: 1 };
  assert.equal(bucketStart(t('2026-03-15T12:00'), 'billing', b), t('2025-07-01T00:00'));
  assert.equal(bucketStart(t('2026-08-15T12:00'), 'billing', b), t('2026-07-01T00:00'));
  assert.equal(bucketLabel(t('2025-07-01T00:00'), 'billing'), '2025/26');
  assert.equal(bucketLabel(t('2025-01-01T00:00'), 'billing'), '2025');
  assert.equal(buckets(t('2024-08-01T00:00'), t('2026-08-01T00:00'), 'billing', b).length, 3);
  assert.equal(bucketLabel(t('2026-10-19T00:00'), 'week'), 'KW 43/2026 (19.10.2026)');
});

test('Kosten mit Tarifwechsel', () => {
  const pts = buildSeries(
    [
      { readAt: d('2025-01-01T00:00'), value: 0 },
      { readAt: d('2025-12-31T00:00'), value: 364 },
    ],
    [],
  );
  const r = costs(
    { ht: pts },
    [
      { validFrom: t('2025-01-01T00:00'), basePricePerYear: 120, pricePerUnit: { ht: 0.3 } },
      { validFrom: t('2025-07-02T00:00'), basePricePerYear: 144, pricePerUnit: { ht: 0.4 } },
    ],
    t('2025-01-01T00:00'),
    t('2025-12-31T00:00'),
  );
  // 182 Tage zu 0,30 €, 182 Tage zu 0,40 € (1 Einheit pro Tag)
  assert.ok(Math.abs(r.energy - (182 * 0.3 + 182 * 0.4)) < 0.01);
  assert.equal(r.missingTariff, false);
  assert.ok(r.base > 130 && r.base < 135);
});

test('Abschläge zeitanteilig', () => {
  const sum = advances([{ validFrom: t('2025-01-01T00:00'), amountPerMonth: 100 }], t('2025-01-01T00:00'), t('2026-01-01T00:00'));
  assert.ok(Math.abs(sum - 1200) < 2);
});

test('Plausibilität: fallender Stand und hoher Verbrauch', () => {
  const pts = buildSeries(
    [
      { readAt: d('2025-01-01T00:00'), value: 0 },
      { readAt: d('2025-02-01T00:00'), value: 31 },
    ],
    [],
  );
  assert.equal(checkReading(pts, t('2025-03-01T00:00'), 20, 'kWh')[0].code, 'DECREASING');
  assert.equal(checkReading(pts, t('2025-03-01T00:00'), 500, 'kWh')[0].code, 'HIGH_USAGE');
  assert.equal(checkReading(pts, t('2025-03-01T00:00'), 31 + 28, 'kWh').length, 0);
  assert.ok(DAY > 0);
});

test('Hochrechnung nutzt den Vorjahresverlauf', () => {
  const pts = buildSeries(
    [
      { readAt: d('2024-07-01T00:00'), value: 0 },
      { readAt: d('2025-01-01T00:00'), value: 3000 }, // Winterhalbjahr
      { readAt: d('2025-07-01T00:00'), value: 3500 },
      { readAt: d('2025-10-01T00:00'), value: 3800 },
    ],
    [],
  );
  // Okt 2025 → Jul 2026 entspricht Okt 2024 → Jul 2025 (interpoliert)
  const v = valueAt(pts, t('2026-07-01T00:00'), true)!;
  const expected = 3800 + (3500 - valueAt(pts, t('2024-10-01T00:00'))!.v);
  assert.equal(v.kind, 'extrapolated');
  assert.ok(Math.abs(v.v - expected) < 1e-6);
});

test('Ablesung gestern Abend gilt als „gestern“, nicht als „heute“', () => {
  assert.equal(calendarDaysBetween(t('2026-11-06T18:30'), t('2026-11-07T13:00')), 1);
  assert.equal(calendarDaysBetween(t('2026-11-07T00:10'), t('2026-11-07T23:50')), 0);
  // über die Zeitumstellung hinweg (25.10.2026)
  assert.equal(calendarDaysBetween(t('2026-10-24T12:00'), t('2026-10-26T12:00')), 2);
});

test('Boni werden übers erste Vertragsjahr verteilt abgezogen', () => {
  const series = { ht: buildSeries([{ readAt: d('2025-01-01T00:00'), value: 0 }, { readAt: d('2027-01-01T00:00'), value: 7300 }], []) };
  const tariffs = [{ validFrom: t('2025-09-01T00:00'), basePricePerYear: 120, pricePerUnit: { ht: 0.3 }, bonus: 240 }];
  // Ganzes erstes Vertragsjahr: voller Bonus
  const firstYear = costs(series, tariffs, t('2025-09-01T00:00'), t('2026-09-01T00:00'));
  assert.ok(Math.abs(firstYear.bonus - 240) < 0.7, `Bonus ${firstYear.bonus}`);
  assert.ok(Math.abs(firstYear.total - (firstYear.energy + firstYear.base - firstYear.bonus)) < 1e-9);
  // Kalenderjahr 2026: Jan–Aug, also gut zwei Drittel
  const y2026 = costs(series, tariffs, t('2026-01-01T00:00'), t('2027-01-01T00:00'));
  assert.ok(Math.abs(y2026.bonus - 240 * (243 / 365.2425)) < 0.7, `Bonus 2026 ${y2026.bonus}`);
  // Nach dem ersten Vertragsjahr kein Bonus mehr
  assert.equal(costs(series, tariffs, t('2026-10-01T00:00'), t('2026-12-01T00:00')).bonus, 0);
});

// Ablesungen wie im Urlaub: vorher 8/Tag, danach nur noch 4/Tag, letzte Ablesung am 21.12. mittags
const holiday = () =>
  buildSeries(
    [
      { readAt: d('2026-11-13T12:00'), value: 0 },
      { readAt: d('2026-12-13T12:00'), value: 240 },
      { readAt: d('2026-12-21T12:00'), value: 272 },
    ],
    [],
  );
const away = (to: string | null) => [{ from: t('2026-12-13T00:00'), to: to === null ? null : t(to), expectedPercent: 50 }];

test('Kosten eines Tages nach der letzten Ablesung sind nie negativ', () => {
  const tariffs = [{ validFrom: t('2026-01-01T00:00'), basePricePerYear: 313, pricePerUnit: { r: 0.24 } }];
  const c = costs({ r: holiday() }, tariffs, t('2026-12-23T00:00'), t('2026-12-21T12:00'));
  assert.equal(c.total, 0);
  assert.equal(c.base, 0);
});

test('Tage: nach der letzten Ablesung gibt es keinen gemessenen Verbrauch', () => {
  const pts = holiday();
  assert.equal(consumption(pts, t('2026-12-22T00:00'), t('2026-12-23T00:00'), { tail: 0 }), null);
  const half = consumption(pts, t('2026-12-21T00:00'), t('2026-12-22T00:00'), { tail: 0 })!;
  assert.ok(Math.abs(half.value - 2) < 1e-9);
  assert.equal(half.partial, true);
  // dazwischen gleichmäßig verteilt
  for (const day of [14, 17, 20]) {
    const c = consumption(pts, t(`2026-12-${day}T00:00`), t(`2026-12-${day + 1}T00:00`), { tail: 0 })!;
    assert.ok(Math.abs(c.value - 4) < 1e-9);
  }
});

test('Abwesenheit: Prognose folgt dem gemessenen Verbrauch und endet mit der Rückkehr', () => {
  const pts = holiday();
  const absences = away('2026-12-28T00:00');
  assert.ok(Math.abs(absenceRate(pts, absences[0])! * DAY - 4) < 1e-9);
  const day = (s: string, e: string) => consumption(pts, t(s), t(e), { extrapolate: true, absences })!.value;
  assert.ok(Math.abs(day('2026-12-24T00:00', '2026-12-25T00:00') - 4) < 1e-9);
  const usual = consumption(pts, t('2026-12-29T00:00'), t('2026-12-30T00:00'), { extrapolate: true })!.value;
  assert.ok(usual > 5);
  assert.ok(Math.abs(day('2026-12-29T00:00', '2026-12-30T00:00') - usual) < 1e-9);
});

test('Abwesenheit ohne Ablesung: eingestellter Anteil des Üblichen', () => {
  const pts = holiday().slice(0, 2);
  const absences = [{ from: t('2026-12-14T00:00'), to: t('2026-12-28T00:00'), expectedPercent: 25 }];
  const c = consumption(pts, t('2026-12-20T00:00'), t('2026-12-21T00:00'), { extrapolate: true, absences })!;
  assert.ok(Math.abs(c.value - 2) < 1e-9);
});

test('Plausibilität: niedriger Verbrauch ist bei Abwesenheit kein Fehler, hoher schon', () => {
  const pts = holiday().slice(0, 2);
  const at = t('2026-12-21T12:00');
  assert.equal(checkReading(pts, at, 243, 'kWh')[0].code, 'LOW_USAGE');
  assert.equal(checkReading(pts, at, 243, 'kWh', away('2026-12-28T00:00')).length, 0);
  // 100 in 8 Tagen: sonst unauffällig, bei Abwesenheit (erwartet rund 32) zu viel
  assert.equal(checkReading(pts, at, 340, 'kWh').length, 0);
  assert.equal(checkReading(pts, at, 340, 'kWh', away('2026-12-28T00:00'))[0].code, 'HIGH_USAGE');
});

test('Zeiträume zwischen Ablesungen: je Zählwerk, mit Abwesenheitsanteil, ohne Kurzabstände', () => {
  const ht = [
    { t: t('2026-12-01T00:00'), v: 100 },
    { t: t('2026-12-01T03:00'), v: 101 },
    { t: t('2026-12-11T00:00'), v: 200 },
    { t: t('2026-12-15T00:00'), v: 208 },
  ];
  // Ohne den 15.12.: dieser Termin hat nicht alle Zählwerke
  const nt = ht.slice(0, 3).map((p) => ({ t: p.t, v: p.v / 2 }));
  const away = [{ from: t('2026-12-06T00:00'), to: null, expectedPercent: 50 }];
  const res = readingIntervals({ ht, nt }, away, t('2026-12-20T12:00'));
  assert.equal(res.length, 1);
  assert.equal(res[0].registers.ht, 10);
  assert.equal(res[0].registers.nt, 5);
  assert.equal(res[0].perDay, 15);
  assert.equal(res[0].awayShare, 0.5);
  assert.equal(readingIntervals({ ht }, away, t('2026-12-20T12:00'))[1].awayShare, 1);
  assert.deepEqual(readingIntervals({ ht: [], nt }), []);
});
