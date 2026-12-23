import { ActionIcon, Alert, Button, Card, Group, NumberInput, Stack, Table, Text, Title } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { notifications } from '@mantine/notifications';
import { IconPencil, IconPlaneDeparture, IconTrash } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { Link } from 'react-router';
import { del, get, post, put } from '../lib/api';
import { date, lastDay } from '../lib/format';
import { parseDateOnlyInput } from '../lib/parse';
import type { Absence } from '../lib/types';
import { DateField } from './DateFields';

const useAbsences = () => useQuery({ queryKey: ['absences'], queryFn: () => get<Absence[]>('/me/absences') });

const isActive = (a: Absence) => !dayjs(a.startAt).isAfter(dayjs()) && (!a.endAt || dayjs(a.endAt).isAfter(dayjs()));

interface Form {
  id: string | null;
  from: string;
  /** letzter Abwesenheitstag; null = offen */
  until: string | null;
  percent: number;
}

const payload = (f: Form) => ({
  startAt: dayjs(f.from).startOf('day').toISOString(),
  endAt: f.until ? dayjs(f.until).add(1, 'day').startOf('day').toISOString() : null,
  expectedPercent: f.percent,
});

/** Einstellungen: Zeiträume mit deutlich niedrigerem Verbrauch, z. B. Urlaub. */
export function AbsenceSettings() {
  const qc = useQueryClient();
  const list = useAbsences().data ?? [];
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await qc.invalidateQueries();
      setForm(null);
    } catch (e) {
      notifications.show({ color: 'red', message: e instanceof Error ? e.message : 'Fehler' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card withBorder id="abwesenheit">
      <Stack>
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div>
            <Title order={4}>Abwesenheit</Title>
            <Text size="sm" c="dimmed">
              Im Urlaub rechnet MeterBook mit weniger Verbrauch – in der Prognose und beim Prüfen neuer Ablesungen.
            </Text>
          </div>
          {!form && (
            <Button variant="default" onClick={() => setForm({ id: null, from: dayjs().format('YYYY-MM-DD'), until: null, percent: 50 })}>
              Eintragen
            </Button>
          )}
        </Group>

        {form && (
          <Stack gap="sm">
            <Group grow align="flex-start">
              <DateField label="Erster Tag" value={form.from} onChange={(from) => setForm({ ...form, from })} />
              <DateInput
                label="Letzter Tag"
                placeholder="noch offen"
                clearable
                value={form.until}
                minDate={form.from}
                valueFormat="DD.MM.YYYY"
                dateParser={(s) => parseDateOnlyInput(s)}
                onChange={(v) => setForm({ ...form, until: v ? v.slice(0, 10) : null })}
              />
            </Group>
            <NumberInput
              label="Erwarteter Verbrauch"
              description="Anteil am Üblichen. Gilt nur, bis Ablesungen aus der Abwesenheit vorliegen – danach zählt der gemessene Verbrauch."
              suffix=" %"
              min={0}
              max={100}
              allowDecimal={false}
              value={form.percent}
              onChange={(v) => setForm({ ...form, percent: Number(v) || 0 })}
            />
            <Text size="xs" c="dimmed">
              Ohne letzten Tag gilt die Abwesenheit jeweils bis heute; mit Datum stimmt auch die Prognose für Woche, Monat und Jahr.
            </Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setForm(null)}>
                Abbrechen
              </Button>
              <Button loading={busy} onClick={() => void run(() => (form.id ? put(`/me/absences/${form.id}`, payload(form)) : post('/me/absences', payload(form))))}>
                Speichern
              </Button>
            </Group>
          </Stack>
        )}

        {list.length > 0 && (
          <Table>
            <Table.Tbody>
              {list.map((a) => (
                <Table.Tr key={a.id}>
                  <Table.Td>
                    {date(a.startAt)} – {a.endAt ? lastDay(a.endAt) : 'offen'}
                  </Table.Td>
                  <Table.Td ta="right">{a.expectedPercent} %</Table.Td>
                  <Table.Td>
                    <Group gap={4} justify="flex-end" wrap="nowrap">
                      <ActionIcon
                        variant="subtle"
                        aria-label="Abwesenheit bearbeiten"
                        onClick={() =>
                          setForm({
                            id: a.id,
                            from: dayjs(a.startAt).format('YYYY-MM-DD'),
                            until: a.endAt ? dayjs(a.endAt).subtract(1, 'day').format('YYYY-MM-DD') : null,
                            percent: a.expectedPercent,
                          })
                        }
                      >
                        <IconPencil size={16} />
                      </ActionIcon>
                      <ActionIcon variant="subtle" color="red" aria-label="Abwesenheit löschen" disabled={busy} onClick={() => void run(() => del(`/me/absences/${a.id}`))}>
                        <IconTrash size={16} />
                      </ActionIcon>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Card>
  );
}

/** Übersicht: Hinweis, solange der Abwesenheitsmodus läuft. */
export function AbsenceAlert() {
  const active = useAbsences().data?.find(isActive);
  if (!active) return null;
  return (
    <Alert color="gray" variant="light" icon={<IconPlaneDeparture size={18} />}>
      <Group justify="space-between">
        <Text size="sm">
          Abwesend seit {date(active.startAt)}
          {active.endAt ? ` bis ${lastDay(active.endAt)}` : ''} – es wird weniger Verbrauch erwartet.
        </Text>
        <Button size="xs" variant="default" component={Link} to="/settings">
          Ändern
        </Button>
      </Group>
    </Alert>
  );
}
