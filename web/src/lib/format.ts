import type { Medium } from './types';

export const MEDIUM_LABEL: Record<Medium, string> = {
  ELECTRICITY: 'Strom',
  WATER: 'Wasser',
  GAS: 'Gas',
  HEAT: 'Wärme',
  OTHER: 'Sonstiges',
};

export const MEDIUM_COLOR: Record<Medium, string> = {
  ELECTRICITY: 'yellow',
  WATER: 'blue',
  GAS: 'orange',
  HEAT: 'red',
  OTHER: 'gray',
};

export function num(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  return n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Unterhalb dieser Menge (in m³) wird in Litern angegeben. */
const LITER_BELOW_M3 = 0.1;

/** Verbrauchsmenge mit Einheit; sehr kleine m³-Werte (z. B. 0,03) erscheinen als Liter („30 l“). */
export function usage(n: number | null | undefined, unit: string, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  if (unit.trim() === 'm³' && n !== 0 && Math.abs(n) < LITER_BELOW_M3) return `${num(n * 1000, 0)} l`;
  return `${num(n, digits)} ${unit}`;
}

export function eur(n: number | null | undefined): string {
  if (n === null || n === undefined) return '–';
  return n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

/** Arbeitspreise je kWh werden in Cent angegeben (üblich bei Strom und Wärme), alles andere in Euro. */
export function usesCent(unit: string): boolean {
  return unit.trim().toLowerCase() === 'kwh';
}

/** Arbeitspreis aus € pro Einheit, z. B. „31,50 ct/kWh“ oder „2,10 €/m³“ */
export function unitPrice(eurPerUnit: number, unit: string): string {
  if (usesCent(unit)) {
    return `${(eurPerUnit * 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} ct/${unit}`;
  }
  return `${price(eurPerUnit)}/${unit}`;
}

/** Umrechnung zwischen gespeicherten €/Einheit und der Eingabe (ct/kWh bzw. €/Einheit) */
export function toPriceInput(eurPerUnit: number, unit: string): number {
  return usesCent(unit) ? Math.round(eurPerUnit * 100 * 1e6) / 1e6 : eurPerUnit;
}
export function fromPriceInput(value: number, unit: string): number {
  return usesCent(unit) ? Math.round((value / 100) * 1e8) / 1e8 : value;
}

/** Preis pro Einheit mit bis zu 4 Nachkommastellen (z. B. 0,3125 €) */
export function price(n: number): string {
  return `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €`;
}

export function date(s: string | Date | null | undefined): string {
  if (!s) return '–';
  return new Date(s).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function dateTime(s: string | Date | null | undefined): string {
  if (!s) return '–';
  return new Date(s).toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Letzter Tag einer Periode, deren Ende exklusiv angegeben ist. */
export function lastDay(endExclusive: string): string {
  return date(new Date(new Date(endExclusive).getTime() - 86_400_000));
}

/** Kalenderwoche kürzen: „KW 45/2026 (02.11.2026)“ → „KW 45 (02.11.)“ */
export function shortWeek(label: string): string {
  return label.replace(/^(KW \d+)\/\d{4} \((\d{2}\.\d{2}\.)\d{4}\)(\*?)$/, '$1 ($2)$3');
}

export function daysAgo(n: number | null): string {
  if (n === null) return 'noch nie abgelesen';
  if (n === 0) return 'heute abgelesen';
  if (n === 1) return 'gestern abgelesen';
  return `vor ${n} Tagen abgelesen`;
}

export const MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];
