import Anthropic from '@anthropic-ai/sdk';
import { BadRequestException, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { round } from '../common/util';
import { config } from '../config';
import { MeterData, MetersService } from '../meters/meters.service';
import { PrismaService } from '../prisma.service';
import { DAY, readingIntervals } from '../stats/analytics';
import { StatsService } from '../stats/stats.service';
import { FAKE_CONTENT, InsightContent, SCHEMA, SYSTEM, parseContent } from './prompt';

/** Meist werden mehrere Zähler nacheinander abgelesen: erst danach eine gemeinsame Einschätzung erstellen. */
const DELAY = 2 * 60_000;
/** So viele Zeiträume zwischen Ablesungen und so viele Monate gehen je Zähler an die KI */
const MAX_INTERVALS = 40;
const MAX_MONTHS = 25;

export interface InsightState {
  /** false = kein API-Schlüssel oder abgeschaltet */
  enabled: boolean;
  /** NONE | PENDING (wird gerade erstellt oder steht kurz bevor) | DONE | FAILED */
  status: string;
  generatedAt: Date | null;
  error: string | null;
  /** Jüngste fertige Einschätzung – bleibt sichtbar, bis die neue da ist */
  content: InsightContent | null;
}

/** Lokale Zeit ohne Zeitzone, z. B. 2026-12-28 18:05 */
function stamp(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

@Injectable()
export class InsightsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(InsightsService.name);
  private readonly client = config.anthropicApiKey ? new Anthropic({ apiKey: config.anthropicApiKey }) : null;
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly meters: MetersService,
    private readonly stats: StatsService,
  ) {}

  get enabled() {
    return config.insightsModel !== 'off' && (this.client !== null || config.ocrFake);
  }

  /** Einschätzungen, die bei einem Neustart noch ausstanden, wieder anstoßen. */
  async onApplicationBootstrap() {
    if (process.env.MB_CLI || !this.enabled) return;
    for (const r of await this.prisma.insightReport.findMany({ where: { status: 'PENDING' } })) this.arm(r.userId, r.dueAt);
  }

  onModuleDestroy() {
    for (const t of this.timers.values()) clearTimeout(t);
  }

  async get(userId: string): Promise<InsightState> {
    const r = await this.prisma.insightReport.findUnique({ where: { userId } });
    return {
      enabled: this.enabled,
      status: r?.status ?? 'NONE',
      generatedAt: r?.generatedAt ?? null,
      error: r?.error ?? null,
      content: r?.content ? (JSON.parse(r.content) as InsightContent) : null,
    };
  }

  /**
   * Nach neuen oder geänderten Ablesungen und Abwesenheiten aufrufen. Weitere Aufrufe verschieben
   * den Termin. Fehler hier dürfen das Speichern der Ablesung nie scheitern lassen.
   */
  async schedule(userId: string, delay = DELAY): Promise<void> {
    if (!this.enabled || process.env.MB_CLI) return;
    try {
      const dueAt = new Date(Date.now() + delay);
      await this.prisma.insightReport.upsert({
        where: { userId },
        create: { userId, status: 'PENDING', dueAt },
        update: { status: 'PENDING', dueAt, error: null },
      });
      this.arm(userId, dueAt);
    } catch (e) {
      this.log.warn(`KI-Einschätzung nicht vorgemerkt: ${e instanceof Error ? e.message : e}`);
    }
  }

  /** Von Hand neu erstellen – ohne Wartezeit, aber nicht doppelt, wenn schon eine läuft. */
  async refresh(userId: string): Promise<InsightState> {
    if (!this.enabled) throw new BadRequestException('KI-Einschätzungen sind nicht eingerichtet (ANTHROPIC_API_KEY)');
    const r = await this.prisma.insightReport.findUnique({ where: { userId } });
    const running = r?.status === 'PENDING' && r.dueAt.getTime() <= Date.now();
    if (!running) await this.schedule(userId, 0);
    return this.get(userId);
  }

  private arm(userId: string, dueAt: Date) {
    clearTimeout(this.timers.get(userId));
    const timer = setTimeout(
      () => {
        this.timers.delete(userId);
        void this.run(userId);
      },
      Math.max(0, dueAt.getTime() - Date.now()),
    );
    this.timers.set(userId, timer);
  }

  private async run(userId: string) {
    let dueAt: Date | null = null;
    try {
      const row = await this.prisma.insightReport.findUnique({ where: { userId } });
      if (!row || row.status !== 'PENDING') return;
      dueAt = row.dueAt;
      const { facts, meterIds } = await this.facts(userId);
      if (meterIds.length === 0) {
        await this.finish(userId, dueAt, { status: 'FAILED', error: 'Dafür werden mindestens zwei Ablesungen eines Zählers gebraucht.' });
        return;
      }
      const { content, model } = await this.generate(facts, meterIds);
      await this.finish(userId, dueAt, { status: 'DONE', content: JSON.stringify(content), model, generatedAt: new Date(), error: null });
      this.log.log(`KI-Einschätzung erstellt (${content.items.length} Punkte)`);
    } catch (e) {
      this.log.warn(`KI-Einschätzung fehlgeschlagen: ${e instanceof Error ? e.message : e}`);
      if (dueAt) {
        await this.finish(userId, dueAt, { status: 'FAILED', error: 'Die Einschätzung konnte nicht erstellt werden.' }).catch(() => {});
      }
    }
  }

  /** Nur speichern, wenn inzwischen keine neuere Einschätzung angefordert wurde. */
  private async finish(
    userId: string,
    dueAt: Date,
    data: { status: string; error: string | null; content?: string; model?: string; generatedAt?: Date },
  ) {
    await this.prisma.insightReport.updateMany({ where: { userId, dueAt }, data });
  }

  private async generate(facts: object, meterIds: string[]): Promise<{ content: InsightContent; model: string }> {
    if (!this.client) return { content: FAKE_CONTENT(meterIds), model: 'fake' };
    const response = await this.client.beta.messages.create({
      model: config.insightsModel,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: JSON.stringify(facts) }],
    });
    if (response.stop_reason !== 'end_turn') throw new Error(`Antwort unvollständig (${response.stop_reason})`);
    const block = response.content.find((b) => b.type === 'text');
    if (!block || block.type !== 'text') throw new Error('Leere Antwort');
    return { content: parseContent(block.text, meterIds), model: response.model };
  }

  // --- Zahlen für die KI: alles fertig gerechnet, sie soll nur deuten ---------

  private async facts(userId: string): Promise<{ facts: object; meterIds: string[] }> {
    const list = await this.meters.list(userId);
    const absences = await this.prisma.absence.findMany({ where: { userId }, orderBy: { startAt: 'desc' }, take: 10 });
    const meters: object[] = [];
    const meterIds: string[] = [];
    for (const m of list) {
      const facts = this.meterFacts(await this.meters.loadData(userId, m.id));
      if (!facts) continue;
      meters.push(facts);
      meterIds.push(m.id);
    }
    return {
      meterIds,
      facts: {
        jetzt: stamp(Date.now()),
        abwesenheiten: absences.map((a) => ({
          von: stamp(a.startAt.getTime()),
          bis_ausschliesslich: a.endAt ? stamp(a.endAt.getTime()) : null,
          rueckkehr_offen: !a.endAt,
        })),
        zaehler: meters,
      },
    };
  }

  private meterFacts(data: MeterData): object | null {
    const { meter } = data;
    const intervals = readingIntervals(data.series, data.absences);
    if (intervals.length === 0) return null;
    const name = new Map(meter.registers.map((r) => [r.id, r.name]));
    const byName = (v: Record<string, number>) => Object.fromEntries(Object.entries(v).map(([id, x]) => [name.get(id) ?? id, round(x, 3)]));
    const watts = (perDay: number) => (meter.unit.toLowerCase() === 'kwh' ? round((perDay * 1000) / 24, 0) : undefined);
    const describe = (i: (typeof intervals)[number]) => ({
      von: stamp(i.from),
      bis: stamp(i.to),
      tage: round((i.to - i.from) / DAY, 2),
      pro_tag: round(i.perDay, 3),
      ...(meter.registers.length > 1 ? { pro_tag_je_zaehlwerk: byName(i.registers) } : {}),
      mittlere_leistung_watt: watts(i.perDay),
      anteil_abwesend: round(i.awayShare, 2),
    });
    const lowest = intervals
      .filter((i) => i.to >= Date.now() - 365 * DAY && i.to - i.from >= DAY)
      .reduce<(typeof intervals)[number] | null>((min, i) => (!min || i.perDay < min.perDay ? i : min), null);
    const billing = this.stats.computeBilling(data);
    const period = (p: (typeof billing)[number] | undefined) =>
      p && {
        zeitraum: p.label,
        verbrauch_bisher: p.total,
        prognose_verbrauch: p.forecastTotal,
        kosten_bisher_eur: p.cost && !p.cost.missingTariff ? p.cost.total : null,
        prognose_kosten_eur: p.forecastCost,
        nachzahlung_positiv_guthaben_negativ_eur: p.balance,
      };
    const tariff = [...data.tariffs].filter((t) => t.validFrom <= Date.now()).sort((a, b) => b.validFrom - a.validFrom)[0];
    return {
      meter_id: meter.id,
      name: meter.name,
      art: meter.medium,
      symbol: meter.icon ?? undefined,
      einheit: meter.unit,
      ort: meter.location ?? undefined,
      notizen_des_nutzers: meter.notes ?? undefined,
      preis_je_einheit_eur: tariff ? byName(tariff.pricePerUnit) : undefined,
      niedrigster_zeitraum_letzte_12_monate: lowest ? describe(lowest) : null,
      zeitraeume_zwischen_ablesungen: intervals.slice(-MAX_INTERVALS).map(describe),
      monate: this.stats
        .computeSeries(data, 'month')
        .slice(-MAX_MONTHS)
        .map((b) => ({
          monat: b.label,
          verbrauch: b.total,
          vorjahr: b.previousYearTotal,
          geschaetzt: Object.values(b.registers).some((r) => r.estimated) || undefined,
          unvollstaendig: b.open || Object.values(b.registers).some((r) => r.partial) || undefined,
        })),
      laufende_abrechnung: period(billing.find((p) => p.current)),
      vorige_abrechnung: period(billing.find((p) => !p.current)),
    };
  }
}
