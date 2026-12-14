/** Display-only mapping of questions 79–80 onto hours.
 *  Same labels and gap rule as backend/app/scales.py and analytics._gap.
 *  This does not score anything; the calculated RTO/RPO still come from the API. */

export const RTO_SCALE_HOURS: Record<string, number | null> = {
  "15 минут": 0.25,
  "30 минут": 0.5,
  "1 час": 1,
  "4 часа": 4,
  "8 часов": 8,
  "24 часа": 24,
  "3 суток": 72,
  "7 суток": 168,
  "более 7 суток": null,
};

export const RPO_SCALE_HOURS: Record<string, number | null> = {
  "0 (потеря недопустима)": 0,
  "2 минуты": 2 / 60,
  "15 минут": 0.25,
  "2 часа": 2,
  "8 часов": 8,
  "24 часа": 24,
  "3 суток": 72,
  "7 суток": 168,
  "2 недели": 336,
  "более 2 недель": null,
};

export function toHours(
  label: string | null | undefined,
  scale: Record<string, number | null>,
): { hours: number | null; beyond: boolean } {
  if (!label) return { hours: null, beyond: false };
  const text = label.trim();
  if (!(text in scale)) return { hours: null, beyond: false };
  const value = scale[text];
  return value === null ? { hours: null, beyond: true } : { hours: value, beyond: false };
}

/** Hours by which current capability misses the objective. Null when unknown. */
export function recoveryGap(
  required: number | null,
  current: number | null,
  beyondScale: boolean,
): number | null {
  if (required === null) return null;
  if (beyondScale) {
    const raw = Math.max(0, 168 - required);
    return raw || 168;
  }
  if (current === null) return null;
  return Math.round((current - required) * 10000) / 10000;
}

export function currentMissing(
  required: number | null,
  current: number | null,
  beyondScale: boolean,
): boolean {
  if (required === null) return false;
  if (beyondScale) return false;
  return current === null;
}
