import { Alert, Badge, Button, Card, Collapse, Group, Loader, SimpleGrid, Stack, Text, ThemeIcon } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconActivity,
  IconArrowsDiff,
  IconBulb,
  IconChevronDown,
  IconChevronUp,
  IconCoinEuro,
  IconPlaneDeparture,
  IconPlug,
  IconRefresh,
  IconSparkles,
} from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { get, post } from '../lib/api';
import { dateTime } from '../lib/format';
import type { InsightItem, InsightKind, InsightState, Meter } from '../lib/types';

const ICONS: Record<InsightKind, typeof IconBulb> = {
  absence: IconPlaneDeparture,
  baseline: IconPlug,
  usage: IconActivity,
  comparison: IconArrowsDiff,
  cost: IconCoinEuro,
  tip: IconBulb,
};

const useInsights = () =>
  useQuery({
    queryKey: ['insights'],
    queryFn: () => get<InsightState>('/insights'),
    // Wird im Hintergrund erstellt: nachsehen, bis sie da ist
    refetchInterval: (q) => (q.state.data?.status === 'PENDING' ? 10_000 : false),
  });

function Item({ item, meterName }: { item: InsightItem; meterName?: string }) {
  const Icon = ICONS[item.kind] ?? IconActivity;
  return (
    <Group gap="sm" align="flex-start" wrap="nowrap">
      <ThemeIcon variant="light" size="md" mt={2}>
        <Icon size={16} />
      </ThemeIcon>
      <div>
        <Group gap={6}>
          <Text size="sm" fw={600}>
            {item.title}
          </Text>
          {item.notable && (
            <Badge size="xs" color="orange" variant="light">
              Auffällig
            </Badge>
          )}
        </Group>
        {meterName && (
          <Text size="xs" c="dimmed">
            {meterName}
          </Text>
        )}
        <Text size="sm">{item.text}</Text>
      </div>
    </Group>
  );
}

/** Übersicht: Einschätzung über alle Zähler, Einzelheiten zum Aufklappen. */
export function InsightsCard({ meters }: { meters: Meter[] }) {
  const qc = useQueryClient();
  const s = useInsights().data;
  const [open, setOpen] = useState(false);
  if (!s?.enabled || meters.length === 0) return null;
  const pending = s.status === 'PENDING';
  const refresh = async () => {
    try {
      qc.setQueryData(['insights'], await post<InsightState>('/insights/refresh'));
    } catch (e) {
      notifications.show({ color: 'red', message: e instanceof Error ? e.message : 'Fehler' });
    }
  };
  const items = s.content?.items ?? [];
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Group justify="space-between">
          <Group gap="xs">
            <IconSparkles size={18} />
            <Text fw={600}>KI-Einschätzung</Text>
          </Group>
          {pending ? (
            <Group gap="xs">
              <Loader size="xs" />
              <Text size="xs" c="dimmed">
                wird erstellt …
              </Text>
            </Group>
          ) : (
            <Button size="compact-xs" variant="subtle" leftSection={<IconRefresh size={14} />} onClick={() => void refresh()}>
              {s.content ? 'Neu erstellen' : 'Erstellen'}
            </Button>
          )}
        </Group>
        {s.status === 'FAILED' && s.error && (
          <Alert color="orange" py={6}>
            {s.error}
          </Alert>
        )}
        <Text size="sm">{s.content?.summary ?? 'Nach jeder neuen Ablesung schätzt Claude hier deinen Verbrauch ein – zu Hause und bei Abwesenheit.'}</Text>
        {items.length > 0 && (
          <>
            <Collapse in={open}>
              <SimpleGrid cols={{ base: 1, md: 2 }}>
                {items.map((i, k) => (
                  <Item key={k} item={i} meterName={meters.find((m) => m.id === i.meterId)?.name} />
                ))}
              </SimpleGrid>
            </Collapse>
            <Group justify="space-between">
              <Button
                size="compact-sm"
                variant="light"
                aria-expanded={open}
                rightSection={open ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
                onClick={() => setOpen(!open)}
              >
                {open ? 'Weniger' : `Einzelheiten (${items.length})`}
              </Button>
              {s.generatedAt && (
                <Text size="xs" c="dimmed">
                  Stand {dateTime(s.generatedAt)} · KI kann sich irren
                </Text>
              )}
            </Group>
          </>
        )}
      </Stack>
    </Card>
  );
}

/** Zählerseite: nur die Punkte zu diesem Zähler. */
export function MeterInsights({ meter }: { meter: Meter }) {
  const s = useInsights().data;
  const items = s?.enabled ? (s.content?.items ?? []).filter((i) => i.meterId === meter.id) : [];
  if (items.length === 0) return null;
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Group justify="space-between">
          <Group gap="xs">
            <IconSparkles size={18} />
            <Text fw={600}>KI-Einschätzung</Text>
          </Group>
          {s?.generatedAt && (
            <Text size="xs" c="dimmed">
              Stand {dateTime(s.generatedAt)}
            </Text>
          )}
        </Group>
        {items.map((i, k) => (
          <Item key={k} item={i} />
        ))}
      </Stack>
    </Card>
  );
}
