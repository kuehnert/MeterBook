import type { OcrResult } from './ocr.service';

/** Ab dieser Erkennungssicherheit wird ein Wert ohne Nachfrage übernommen. */
export const AUTO_ACCEPT_CONFIDENCE = 0.95;

/**
 * Darf eine Erkennung ohne Rückfrage als Ablesung gespeichert werden? Nur wenn der Zähler
 * feststeht, die Zählernummer nicht widerspricht, jedes Zählwerk mit mindestens 95 % Sicherheit
 * erkannt wurde und die Plausibilitätsprüfung nichts beanstandet.
 */
export function canAutoAccept(
  ocr: OcrResult | null,
  meterRegisterIds: string[],
  warnings: Array<{ warnings: unknown[] }>,
): boolean {
  if (!ocr || !ocr.meterId || ocr.serialNumberMatches === false) return false;
  if (warnings.some((w) => w.warnings.length > 0)) return false;
  return (
    meterRegisterIds.length > 0 &&
    meterRegisterIds.every((id) => {
      const r = ocr.registers.find((x) => x.registerId === id);
      return !!r && r.value !== null && r.confidence >= AUTO_ACCEPT_CONFIDENCE;
    })
  );
}
