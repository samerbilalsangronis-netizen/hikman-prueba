import { FREQUENCY_STALE_DAYS } from '../data/indicators';
import type { Frequency, FreshnessInfo, SeriesPoint } from '../types';

export function getFreshness(points: SeriesPoint[], frequency: Frequency, now: Date = new Date(), lagDays = 0): FreshnessInfo {
  if (points.length === 0) {
    return { level: 'stale', daysSince: Infinity, lastDate: null };
  }
  const lastDate = points[points.length - 1][0];
  const days = Math.floor((now.getTime() - new Date(lastDate + 'T00:00:00').getTime()) / 86400000);
  const thresholds = FREQUENCY_STALE_DAYS[frequency];
  let level: FreshnessInfo['level'] = 'ok';
  if (days > thresholds.stale + lagDays) level = 'stale';
  else if (days > thresholds.warn + lagDays) level = 'warning';
  return { level, daysSince: days, lastDate };
}

// Punto "anterior" a mostrar junto al último: el penúltimo de la serie, o —
// en series escalón (`stepSeries`, ej. tasa de la Fed, que el sync guarda a
// diario aunque solo cambie en cada reunión) — el último con un valor
// distinto al actual, para que "Anterior" muestre el nivel previo a la
// última decisión y no repita el actual.
export function getPreviousPoint(points: SeriesPoint[], stepSeries = false): SeriesPoint | undefined {
  const last = points[points.length - 1];
  if (!last) return undefined;
  if (!stepSeries) return points[points.length - 2];
  for (let i = points.length - 2; i >= 0; i--) {
    if (points[i][1] !== last[1]) return points[i];
  }
  return points[points.length - 2];
}
