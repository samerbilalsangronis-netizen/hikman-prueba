import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

// Función serverless autocontenida (mismo motivo que el resto de los
// *-sync.ts: Vercel empaqueta cada función de /api por separado y no
// rastrea imports que cruzan a /src).
//
// CNY se sincroniza desde **chinadata.live**, un agregador de terceros
// (no oficial) que republica datos de la NBS (National Bureau of
// Statistics of China) y la Aduanas china (GACC) vía JSON sin key. La API
// oficial de la NBS (data.stats.gov.cn) bloquea con un WAF cualquier IP no
// china (403 "UrlACL") — no se pudo usar directamente, ver
// indicatorsCny.ts para el detalle completo. 12 series automatizadas; la
// Balanza Comercial es manual desde 19-dic-2026 (ver abajo). (A pedido
// explícito del usuario: solo Inflación y Crecimiento, sin Tasas/Empleo/
// Confianza/Banqueros Centrales).

const BACKFILL_POINTS = 40;
const USER_AGENT = 'Mozilla/5.0 (HikmanDashboard sync bot)';
const BASE_URL = 'https://chinadata.live/api/v2/data';

interface Observation {
  date: string; // YYYY-MM-01
  value: number;
}

// chinadata.live usa fechas "YYYY-MM" para series mensuales y "YYYY-Qn"
// para trimestrales — ambas se normalizan a "YYYY-MM-01" (el trimestre usa
// el mes de inicio: Q1→01, Q2→04, Q3→07, Q4→10).
function normalizeDate(raw: string): string {
  const q = raw.match(/^(\d{4})-Q([1-4])$/);
  if (q) {
    const month = (Number(q[2]) - 1) * 3 + 1;
    return `${q[1]}-${String(month).padStart(2, '0')}-01`;
  }
  return `${raw}-01`;
}

async function fetchChinaDataSeries(slug: string): Promise<Map<string, number>> {
  const res = await fetch(`${BASE_URL}/${slug}`, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`chinadata.live ${slug}: HTTP ${res.status}`);
  // OJO: desde ~oct-2026 chinadata.live devuelve los valores como TEXTO
  // ("0.6", no 0.6). El chequeo viejo `typeof p.value !== 'number'`
  // descartaba todos los puntos → "sin datos" → los 12 indicadores quedaron
  // congelados en ago-2026 sin que nada avisara en la UI (detectado
  // 19-dic-2026). Se acepta número o texto numérico.
  const json = (await res.json()) as { success?: boolean; data?: { data?: { date: string; value: number | string }[] } };
  const points = json.data?.data ?? [];
  const out = new Map<string, number>();
  for (const p of points) {
    if (p.value === null || p.value === undefined || p.value === '') continue;
    const num = typeof p.value === 'number' ? p.value : Number(p.value);
    if (Number.isNaN(num)) continue;
    out.set(normalizeDate(p.date), num);
  }
  if (out.size === 0) throw new Error(`chinadata.live ${slug}: sin datos`);
  return out;
}

// Cada valor ya viene como % de cambio (no como índice) — solo hay que
// convertir a fracción.
function pctSeries(level: Map<string, number>): Observation[] {
  return [...level.entries()].map(([date, value]) => ({ date, value: value / 100 })).sort((a, b) => a.date.localeCompare(b.date));
}

// PMI (índice, no %) se guarda tal cual.
function rawSeries(level: Map<string, number>): Observation[] {
  return [...level.entries()].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
}

// china-gdp-index viene como "mismo trimestre del año anterior = 100".
function indexToYoySeries(level: Map<string, number>): Observation[] {
  return [...level.entries()].map(([date, value]) => ({ date, value: value / 100 - 1 })).sort((a, b) => a.date.localeCompare(b.date));
}

// CPI a/a: se usa la serie OFICIAL de la NBS "mismo mes del año anterior =
// 100" (`china-cpi-index-yoy`), restando 100. Antes se derivaba
// encadenando 12 tasas m/m redondeadas, y el error acumulado llegó a
// 0.3pp (nov-2026: 0.9% derivado vs 0.6% oficial) — ver lección 1 en
// indicatorsCny.ts.
function indexYoyToPctSeries(level: Map<string, number>): Observation[] {
  return [...level.entries()].map(([date, value]) => ({ date, value: (value - 100) / 100 })).sort((a, b) => a.date.localeCompare(b.date));
}

// Balanza Comercial (`cny_trade_balance`) YA NO se sincroniza: desde
// 19-dic-2026 es de carga manual. `china-trade-monthly` de chinadata.live
// dejó de coincidir con Aduanas (GACC) / Investing en todos los meses
// revisados (oct-2026: 127.3B vs 105.28B oficial; sep: 159.7B vs 133.53B;
// ago: 139.3B vs 119.09B). Decisión del usuario: pasarla a manual.

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    res.status(500).json({ error: 'Falta configurar VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY en Vercel.' });
    return;
  }
  const supabase = createClient(supabaseUrl, supabaseAnonKey);

  const updated: { indicatorId: string; date: string; value: number; points: number }[] = [];
  const errors: { indicatorId: string; error: string }[] = [];

  async function syncSeries(indicatorId: string, series: Observation[]) {
    const trimmed = series.slice(-BACKFILL_POINTS);
    if (trimmed.length === 0) return;
    const rows = trimmed.map((p) => ({ indicator_id: indicatorId, date: p.date, value: p.value }));
    const { error } = await supabase.from('indicator_overrides').upsert(rows);
    if (error) throw new Error(error.message);
    const latest = trimmed[trimmed.length - 1];
    updated.push({ indicatorId, date: latest.date, value: latest.value, points: trimmed.length });
  }

  // OJO CPI/PPI: chinadata.live (agregador de terceros, ver nota arriba) va
  // con su propio rezago frente a la NBS — no republica el mes nuevo el
  // mismo día que la NBS lo publica, sino unos días/semanas después según
  // cuándo el propio chinadata.live actualice su base. Confirmado
  // 17-ago-2026: la NBS publicó julio-2026 el 9-ago (CPI -0.1% m/m / +0.5%
  // a/a, PPI -0.7% m/m / +3.5% a/a — verificado contra el comunicado
  // oficial), pero chinadata.live seguía en junio-2026 para las 4 series.
  // Se cargó julio a mano en historical-series.json como parche temporal —
  // se autocorrige solo apenas chinadata.live se ponga al día (el override
  // de Supabase con esa misma fecha pisa el seed).
  const jobs: { id: string; run: () => Promise<Observation[]> }[] = [
    { id: 'cny_cpi', run: async () => pctSeries(await fetchChinaDataSeries('china-cpi-mom')) },
    { id: 'cny_cpi_yoy', run: async () => indexYoyToPctSeries(await fetchChinaDataSeries('china-cpi-index-yoy')) },
    { id: 'cny_ppi', run: async () => pctSeries(await fetchChinaDataSeries('china-ppi-mom')) },
    { id: 'cny_ppi_yoy', run: async () => pctSeries(await fetchChinaDataSeries('china-ppi')) },
    { id: 'cny_retail_sales_yoy', run: async () => pctSeries(await fetchChinaDataSeries('china-retail-sales-yoy')) },
    { id: 'cny_industrial_output_yoy', run: async () => pctSeries(await fetchChinaDataSeries('china-industrial-output')) },
    { id: 'cny_fixed_asset_investment', run: async () => pctSeries(await fetchChinaDataSeries('china-fai')) },
    { id: 'cny_pmi_manuf', run: async () => rawSeries(await fetchChinaDataSeries('china-pmi')) },
    { id: 'cny_pmi_non_manuf', run: async () => rawSeries(await fetchChinaDataSeries('china-pmi-non-manufacturing')) },
    { id: 'cny_pmi_composite', run: async () => rawSeries(await fetchChinaDataSeries('china-pmi-composite')) },
    { id: 'cny_gdp_qoq', run: async () => pctSeries(await fetchChinaDataSeries('china-gdp-growth-qoq')) },
    { id: 'cny_gdp_yoy', run: async () => indexToYoySeries(await fetchChinaDataSeries('china-gdp-index')) },
  ];

  for (const job of jobs) {
    try {
      await syncSeries(job.id, await job.run());
    } catch (err) {
      errors.push({ indicatorId: job.id, error: (err as Error).message });
    }
  }

  res.status(200).json({ updated, errors, syncedAt: new Date().toISOString() });
}
