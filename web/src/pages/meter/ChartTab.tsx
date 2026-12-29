import { Card, Center, Group, Loader, SegmentedControl, SimpleGrid, Stack, Switch, Table, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { MeterInsights } from '../../components/Insights';
import { get } from '../../lib/api';
import { date, eur, lastDay, num, shortWeek, usage } from '../../lib/format';
import { type MonthSlot, monthAxisLabels, periodStarts } from '../../lib/monthAxis';
import { type ChartGranularity, DAY_RANGES, type DayRange, getChartGranularity, getDayRange, setChartGranularity, setDayRange } from '../../lib/prefs';
import type { AbsenceSummary, Meter, SeriesBucket } from '../../lib/types';

const HUES = ['blue', 'teal', 'grape', 'orange'];
/** Je Zählwerk eine Farbe; die übergeordnete Periode (Woche, Monat, Jahr) wechselt zwischen dunkel und hell. */
const color = (i: number, band = 0) => `var(--mantine-color-${HUES[i % HUES.length]}-${band ? 3 : 7})`;
const SO_FAR = 'Bisher';
const FORECAST = 'Prognose';
const GRAY = 'var(--mantine-color-gray-6)';
const GRAY_LIGHT = 'var(--mantine-color-gray-4)';

export function ChartTab({ meter }: { meter: Meter }) {
  const [granularity, setGranularityState] = useState<ChartGranularity>(getChartGranularity);
  const setGranularity = (g: string) => {
    setGranularityState(g as ChartGranularity);
    setChartGranularity(g as ChartGranularity);
  };
  const [days, setDaysState] = useState<DayRange>(getDayRange);
  const setDays = (v: string) => {
    const d = Number(v) as DayRange;
    setDaysState(d);
    setDayRange(d);
  };
  const [showCost, setShowCost] = useState(false);
  // Auf dem Handy passen fünf Einteilungen nur mit kurzen Namen in eine Zeile
  const narrow = useMediaQuery('(max-width: 30em)');
  const q = useQuery({
    queryKey: ['series', meter.id, granularity, granularity === 'day' ? days : null],
    queryFn: () => {
      const from = granularity === 'day' ? `&from=${encodeURIComponent(dayjs().startOf('day').subtract(days - 1, 'day').toISOString())}` : '';
      return get<{ buckets: SeriesBucket[]; absence: AbsenceSummary | null }>(`/stats/meters/${meter.id}/series?granularity=${granularity}${from}`);
    },
  });
  const buckets = q.data?.buckets ?? [];
  const anyEstimated = buckets.some((b) => Object.values(b.registers).some((r) => r.estimated || (r.partial && !b.open)));
  const hasCost = buckets.some((b) => b.cost !== null);

  const hasOpen = buckets.some((b) => b.open);
  const away = awayRuns(buckets);
  const absence = away.length > 0 ? q.data?.absence : null;

  const data = buckets.map((b) => {
    const row: Record<string, string | number | null> = { label: axisLabel(b), band: b.band };
    const start = new Date(b.start);
    row.month = start.getMonth();
    row.period = b.period ?? String(start.getFullYear());
    if (b.open) {
      // Noch nicht (ganz) abgelesen: bisheriger Verbrauch grau, darüber hell der Rest bis zur Prognose
      const soFar = (showCost ? b.cost : b.total) ?? 0;
      const forecast = showCost ? b.forecastCost : b.forecastTotal;
      row[SO_FAR] = soFar || null;
      row[FORECAST] = forecast !== null ? Math.max(0, forecast - soFar) : null;
      row.forecastTotal = forecast;
    } else if (showCost) row['Kosten'] = b.cost;
    else for (const r of meter.registers) row[r.name] = b.registers[r.id]?.value ?? null;
    row['Vorjahr'] = showCost ? null : b.previousYearTotal;
    return row;
  });
  const fmt = (v: number) => (showCost ? `${num(v, 2)} €` : usage(v, meter.unit));

  const withData = buckets.filter((b) => b.total !== null);
  const total = withData.reduce((s, b) => s + (b.total ?? 0), 0);
  const costTotal = withData.reduce((s, b) => s + (b.cost ?? 0), 0);
  const perDay = withData.length ? withData.reduce((s, b) => s + (b.perDay ?? 0), 0) / withData.length : null;

  return (
    <Stack>
      <Group justify="space-between">
        <SegmentedControl
          value={granularity}
          onChange={setGranularity}
          size={narrow ? 'xs' : 'sm'}
          fullWidth={narrow}
          data={[
            { value: 'day', label: 'Tage' },
            { value: 'week', label: 'Wochen' },
            { value: 'month', label: 'Monate' },
            { value: 'year', label: 'Jahre' },
            { value: 'billing', label: narrow ? 'Abrechn.' : 'Abrechnungsjahre' },
          ]}
        />
        {granularity === 'day' && (
          <SegmentedControl
            value={String(days)}
            onChange={setDays}
            size={narrow ? 'xs' : 'sm'}
            data={DAY_RANGES.map((d) => ({ value: String(d), label: `${d} Tage` }))}
          />
        )}
        {hasCost && <Switch label="Kosten anzeigen" checked={showCost} onChange={(e) => setShowCost(e.currentTarget.checked)} />}
      </Group>

      <SimpleGrid cols={{ base: 1, xs: 3 }}>
        <Stat label="Verbrauch im Zeitraum" value={usage(total, meter.unit, 0)} />
        <Stat label="Ø pro Tag" value={usage(perDay, meter.unit, 2)} />
        <Stat label="Kosten im Zeitraum" value={hasCost ? eur(costTotal) : '–'} />
      </SimpleGrid>

      <Card withBorder>
        {q.isLoading ? (
          <Center h={320}><Loader /></Center>
        ) : buckets.length === 0 ? (
          <Center h={200}>
            <Text c="dimmed">Für den Verlauf werden mindestens zwei Ablesungen gebraucht.</Text>
          </Center>
        ) : (
          <ResponsiveContainer width="100%" height={340}>
            <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--mantine-color-default-border)" />
              {away.map((a) => (
                <ReferenceArea key={a.from} x1={a.from} x2={a.to} fill="var(--mantine-color-gray-5)" fillOpacity={0.15} />
              ))}
              <XAxis
                dataKey="label"
                tick={
                  granularity === 'month'
                    ? (p: MonthTickProps) => <MonthTick {...p} rows={data as unknown as MonthSlot[]} />
                    : { fontSize: 12, fill: 'var(--mantine-color-dimmed)' }
                }
                tickLine={false}
                axisLine={false}
                interval={granularity === 'month' ? 0 : 'preserveStartEnd'}
                minTickGap={8}
                // Tage: Jahreszahl auf der Achse weglassen (steht im Tooltip)
                tickFormatter={(v: string) => (granularity === 'day' ? v.replace(/\d{4}/, '') : granularity === 'week' ? shortWeek(v) : v)}
              />
              <YAxis
                tick={{ fontSize: 12, fill: 'var(--mantine-color-dimmed)' }}
                tickLine={false}
                axisLine={false}
                width={64}
                tickFormatter={(v: number) => axisNumber(v, showCost)}
              />
              <Tooltip
                formatter={(v, name, item) => {
                  if (name === FORECAST) {
                    const f = (item.payload as { forecastTotal?: number | null }).forecastTotal;
                    return [typeof f === 'number' ? fmt(f) : '–', 'Prognose gesamt'];
                  }
                  return [typeof v === 'number' ? fmt(v) : '–', name];
                }}
                contentStyle={{ background: 'var(--mantine-color-body)', border: '1px solid var(--mantine-color-default-border)', borderRadius: 8 }}
                cursor={{ fill: 'var(--mantine-color-default-hover)' }}
              />
              <Legend wrapperStyle={{ fontSize: 13 }} />
              {showCost ? (
                <Bar dataKey="Kosten" stackId="a" fill={color(0)} maxBarSize={40} radius={[3, 3, 0, 0]}>
                  {data.map((d, k) => (
                    <Cell key={k} fill={color(0, Number(d.band))} />
                  ))}
                </Bar>
              ) : (
                meter.registers.map((r, i) => (
                  <Bar key={r.id} dataKey={r.name} stackId="a" fill={color(i)} maxBarSize={40}>
                    {data.map((d, k) => (
                      <Cell key={k} fill={color(i, Number(d.band))} />
                    ))}
                  </Bar>
                ))
              )}
              {hasOpen && <Bar dataKey={SO_FAR} stackId="a" fill={GRAY} maxBarSize={40} />}
              {hasOpen && (
                <Bar
                  dataKey={FORECAST}
                  stackId="a"
                  fill={GRAY_LIGHT}
                  fillOpacity={0.45}
                  stroke={GRAY}
                  strokeDasharray="4 3"
                  maxBarSize={40}
                />
              )}
              {!showCost && (
                <Line dataKey="Vorjahr" stroke="var(--mantine-color-gray-6)" strokeDasharray="4 3" dot={false} strokeWidth={2} connectNulls={false} />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
        {hasOpen && (
          <Text size="xs" c="dimmed" mt="xs">
            Grau: noch nicht bis zum Ende abgelesen – dunkel der Verbrauch bis zur letzten Ablesung, hell gestrichelt die Prognose.
          </Text>
        )}
        {absence && (
          <Text size="xs" c="dimmed" mt="xs">
            Grau hinterlegt: abwesend seit {date(absence.from)}
            {absence.to ? ` bis ${lastDay(absence.to)}` : ''}
            {absence.perDay !== null && `, gemessen Ø ${usage(absence.perDay, meter.unit, 2)} pro Tag`}
            {absence.perDay !== null && absence.usualPerDay !== null && ` (in den 30 Tagen davor ${usage(absence.usualPerDay, meter.unit, 2)})`}.
          </Text>
        )}
        {anyEstimated && (
          <Text size="xs" c="dimmed" mt="xs">
            * geschätzt: Zwischen den Ablesungen liegen mehr als 45 Tage oder der Zeitraum ist nur teilweise abgedeckt. Häufigeres Ablesen macht die Werte genauer.
          </Text>
        )}
      </Card>

      <MeterInsights meter={meter} />

      {buckets.length > 0 && <RecentTable buckets={buckets} meter={meter} granularity={granularity} hasCost={hasCost} />}
    </Stack>
  );
}

/** Beschriftung einer Säule; * = geschätzt (offene Perioden haben dafür den Prognose-Balken) */
function axisLabel(b: SeriesBucket): string {
  return Object.values(b.registers).some((r) => r.estimated || (r.partial && !b.open)) ? `${b.label}*` : b.label;
}

/** Zusammenhängende Säulen, in denen man überwiegend abwesend war */
function awayRuns(buckets: SeriesBucket[]): { from: string; to: string }[] {
  const runs: { from: string; to: string }[] = [];
  buckets.forEach((b, i) => {
    if (!b.away) return;
    if (i > 0 && buckets[i - 1].away) runs[runs.length - 1].to = axisLabel(b);
    else runs.push({ from: axisLabel(b), to: axisLabel(b) });
  });
  return runs;
}

/** y-Achse: Nachkommastellen nur, wenn der Wert sie braucht (0,5 € statt gerundet „1“) */
function axisNumber(v: number, cost: boolean): string {
  if (Number.isInteger(v)) return num(v, 0);
  return cost ? num(v, 2) : v.toLocaleString('de-DE', { maximumFractionDigits: 3 });
}

const UNIT_NAME: Record<ChartGranularity, string> = {
  day: 'Tage',
  week: 'Wochen',
  month: 'Monate',
  year: 'Jahre',
  billing: 'Abrechnungsjahre',
};

/** Verbrauch und Kosten der letzten 10 Einheiten der gewählten Einteilung (Tage, Wochen, …), neueste oben. */
function RecentTable({ buckets, meter, granularity, hasCost }: { buckets: SeriesBucket[]; meter: Meter; granularity: ChartGranularity; hasCost: boolean }) {
  const rows = buckets.slice(-10).reverse();
  return (
    <Card withBorder padding="sm">
      <Text fw={600} mb="xs">
        Letzte {rows.length} {UNIT_NAME[granularity]}
      </Text>
      <Table horizontalSpacing="sm" verticalSpacing={4} className="tabular">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Zeitraum</Table.Th>
            <Table.Th ta="right">Verbrauch</Table.Th>
            {hasCost && <Table.Th ta="right">Kosten</Table.Th>}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((b) => {
            const est = Object.values(b.registers).some((r) => r.estimated || (r.partial && !b.open));
            return (
              <Table.Tr key={b.label}>
                <Table.Td>
                  {b.label}
                  {b.current && <Text span size="xs" c="dimmed"> (laufend)</Text>}
                </Table.Td>
                <Table.Td ta="right">{b.total === null ? '–' : `${est ? '≈ ' : ''}${usage(b.total, meter.unit, 2)}`}</Table.Td>
                {hasCost && <Table.Td ta="right">{eur(b.cost)}</Table.Td>}
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Card>
  );
}

interface MonthTickProps {
  x?: number;
  y?: number;
  index?: number;
  width?: number;
}

/**
 * Monatsachse: Alle Beschriftungen hängen an der ersten Säule und werden über die
 * Säulenbreite positioniert – Periode (Kalender- oder Heizjahr) am Anfang, letzter Monat am Ende.
 */
function MonthTick({ x = 0, y = 0, index = 0, width = 0, rows }: MonthTickProps & { rows: MonthSlot[] }) {
  if (index !== 0 || rows.length === 0) return <g />;
  const slot = width / rows.length;
  const left = x - slot / 2;
  return (
    <g>
      {periodStarts(rows).map((k) => (
        // Trennstrich an der Grenze zweier Perioden
        <line key={`sep-${k}`} x1={left + k * slot} x2={left + k * slot} y1={y - 2} y2={y + 14} stroke="var(--mantine-color-default-border)" />
      ))}
      {monthAxisLabels(rows, slot).map((l) => (
        <text
          key={`${l.text}-${l.at}`}
          x={left + l.at * slot}
          y={y}
          dy={12}
          textAnchor={l.anchor}
          fontSize={12}
          fill="var(--mantine-color-dimmed)"
          fontWeight={l.strong ? 600 : undefined}
        >
          {l.text}
        </text>
      ))}
    </g>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card withBorder padding="sm">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={600} size="lg" className="tabular">
        {value}
      </Text>
    </Card>
  );
}
