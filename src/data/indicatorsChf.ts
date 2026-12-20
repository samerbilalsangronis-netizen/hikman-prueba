import type { IndicatorMeta } from '../types';

// Indicadores de CHF. Mismo criterio que CAD/AUD/NZD/JPY: la hoja "CHF" del
// Excel compartido (CAD/JPY/AUD/CHF/NZD) solo traía un snapshot puntual
// (Reciente/Anterior/Más Alto/Más Bajo, datos de 2025) sin serie histórica
// utilizable — se usó solo para identificar QUÉ indicadores importan y los
// pesos del score (hoja DECISIONES); histórico y valor actual se
// reconstruyeron desde cero, verificando cada serie contra el comunicado
// oficial y contra lo que reportan agregadores antes de automatizar.
//
// Lecciones de esta divisa — 9 de 16 indicadores automáticos, la mejor
// proporción de todas las no-USD hasta ahora:
//
// 1. **SNB Data Portal (data.snb.ch)**: API REST sin key, NO bloqueada
//    (a diferencia de rbnz.govt.nz). Formato:
//    `data.snb.ch/api/cube/{cubeId}/data/json/en` — cada cubo trae una o
//    más series bajo `timeseries[].header[0].dimItem`. La tasa de política
//    vive en el cubo `snboffzisa` (dimItem "Switzerland - SNB policy rate"),
//    mensual, verificado 0.0% para jun-2026 (coincide con el comunicado del
//    18-jun-2026). El CPI general vive en `plkopr` (nivel de índice, para
//    derivar m/m) + `plkoprinfla` (tasa a/a oficial ya calculada, dimItem
//    "SFSO - Inflation according to the national consumer price index",
//    miembro TLK) — verificado 0.45% calculado → redondea a 0.5% a/a para
//    jun-2026, coincide con lo reportado. El Core CPI (definición SFSO
//    "Kernanflation 1" — la que efectivamente reportan los agregadores como
//    "Swiss Core CPI", NO es "ex alimentos y energía" per se sino la
//    definición propia del SFSO) sale del mismo patrón: nivel de índice en
//    `plkoprex` (miembro K1) para m/m + tasa a/a directa en `plkoprinfla`
//    (miembro K1) — verificado 0.3% a/a para jun-2026, coincide exacto.
//
// 2. **PIB y Balanza Comercial: SECO publica un feed CSV plano en
//    scheduler.swissdatas.ch** (encontrado en el HTML de
//    seco.admin.ch/en/gross-domestic-product, no documentado en ningún
//    lado — hay que raspar el link directo). El PIB real (serie
//    `gdp,real,cssa` — calendario+estacional+eventos deportivos ajustado,
//    la convención que SECO destaca en sus propios comunicados) se deriva
//    del nivel para t/t y a/a: verificado +0.44% t/t para Q1-2026 (coincide
//    con "GDP grew by 0.4%" reportado). **OJO**: ese mismo feed trae una
//    fila `trade_balance` pero es la del cálculo de cuentas nacionales
//    (bienes+servicios, base trimestral, ~CHF 15-30bn/trimestre) — NO es la
//    balanza comercial mensual de Aduanas (BAZG) que reportan los medios
//    (~CHF 4-6bn/mes, solo bienes) — mismo tipo de trampa que la lección
//    JPY #4 (nombre de serie coincide pero es un concepto distinto). No se
//    encontró un endpoint público estable para la cifra mensual de BAZG en
//    esta primera pasada — `chf_trade_balance` queda manual.
//
// 3. **Confianza Empresarial = KOF Economic Barometer** (KOF Swiss Economic
//    Institute, ETH Zúrich) — el indicador líder que Trading Economics
//    reporta como "Switzerland Business Confidence". API v2 pública sin key:
//    `tsdb-api.kof.ethz.ch/v2/ts?keys=ch.kof.barometer&mime=csv&access_type=public`.
//    Verificado: 101.2 calculado para jun-2026, coincide exacto con "KOF
//    Barometer... level of 101.2" reportado.
//
// 4. **Confianza del Consumidor = índice trimestral de SECO**
//    (Konsumentenstimmungsindex), vía el mismo tipo de feed swissdatas.ch
//    (encontrado en seco.admin.ch/en/consumer-sentiment): serie
//    `ks_i62_index_q` (csa), trimestral. Verificado: -41.1 calculado para
//    Q2-2026, cerca del "-40" reportado por prensa especializada (diferencia
//    normal de redondeo/revisión, mismo patrón que la lección NZD #7 sobre
//    vintages de PIB).
//
// 5. **No se encontró fuente automatizable confiable para Desempleo,
//    Cambios en el Empleo, Ventas Minoristas ni la Balanza Comercial
//    mensual**: SECO publica la tasa de desempleo mensual solo vía
//    amstat.ch (dashboard sin API descubierta) y PDFs; el FRED de "Registered
//    Unemployment" para Suiza está discontinuado desde dic-2023; el de
//    "Retail Trade: Value" está discontinuado desde nov-2023; el de
//    "Trade Balance: Commodities" tiene ~3 meses de rezago real (abr-2026
//    como último dato con el sistema ya en jul-2026, verificado contra el
//    dato real de jun-2026 que sí existía en prensa) — mismo patrón de "200
//    OK pero desactualizado" que motivó descartar FRED para GBP/CAD. Los
//    PMI (procure.ch) son de una asociación privada sin API pública, igual
//    que en el resto de las divisas. Los 6 quedan manuales.
//
// 6. **Los 5 subcomponentes del PIB (Deflactor/Consumo/Inversión/Gasto
//    Público/Exportaciones Netas) nunca tuvieron datos cargados** — a
//    pedido del usuario (29-ago-2026, "actualiza el PIB y la inflación"),
//    al revisar por qué encontré que estaban vacíos desde que se agregaron.
//    El mismo feed CSV de SECO de la lección 2 (scheduler.swissdatas.ch/
//    scheduled/ch-seco-gdp.csv) SÍ trae la contribución de cada componente
//    ya calculada — columna "type"="gc_q" (growth contribution, quarterly),
//    algo que no se había notado en la primera pasada. Verificado sumando
//    los 4 componentes de Q2-2026: cons_priv (0.146) + cons_gov (0.050) +
//    inv (1.732) + trade_balance (-0.387) = 1.541pp, coincide EXACTO con el
//    +1.54% del PIB total del mismo trimestre (chf_gdp_qoq) — confirma que
//    "gc_q" es certeramente la contribución en puntos porcentuales, no hace
//    falta derivarla a mano. Structures usadas: `cons_priv` (consumo
//    privado), `cons_gov` (gasto de gobierno), `inv` (inversión fija +
//    variación de existencias, ya combinado), `trade_balance` (exportaciones
//    netas, YA combina exp+imp con el signo correcto — ojo, esta es la
//    MISMA estructura mencionada en la lección 2 para la trampa de la
//    Balanza Comercial mensual, acá se usa con type="gc_q" en vez de
//    "real", un uso totalmente distinto y sí correcto para este caso). El
//    Deflactor no tiene una columna de % directo en este feed — se deriva
//    del cociente PIB nominal/PIB real (ambos "cssa", misma base de
//    ajuste) — a diferencia de los otros 4, esto no se pudo verificar
//    contra un número oficial publicado (SECO no destaca esta cifra en su
//    comunicado), queda con menos confianza que el resto.
//
// 7. **Confianza del Consumidor pasó a mensual** (19-dic-2026). El feed
//    trimestral scheduler.swissdatas.ch/scheduled/ks-q.csv empezó a
//    devolver HTTP 404 (el sync quedó clavado en -33.3 del 3T-2026 sin que
//    se viera en la tarjeta). SECO publica ahora el índice mensual
//    (encuesta online) en ks-seco.csv, enlazado desde
//    seco.admin.ch/en/consumer-sentiment. Serie usada:
//    structure=ks_i63_index_m, type=index, seas_adj=na (type=sd es el
//    desvío estándar). Verificado contra el comunicado de SECO del
//    14-dic-2026: nov-2026 -36.1, oct-2026 -44.9, nov-2025 -33.8.
export const CHF_INDICATORS: IndicatorMeta[] = [
  // Tasas / SNB — una sola tasa oficial, como el resto de los bancos
  // centrales no-USD.
  {
    id: 'chf_snb_rate',
    label: 'Tasa del SNB',
    shortLabel: 'SNB Rate',
    section: 'tasas',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'area',
    currency: 'CHF',
    source: 'SNB Data Portal (cubo snboffzisa, SNB policy rate)',
    sourceUrl: 'https://data.snb.ch/en/topics/snb/cube/snboffzisa',
    goodDirection: 'neutral',
    description: 'Tasa de política del Banco Nacional Suizo. Verificado: 0.0% para jun-2026, coincide con el comunicado del 18-jun-2026.',
  },
  // Inflación — headline y core (definición SFSO "Kernanflation 1"), cada
  // una con su m/m (derivado del nivel de índice) seguido de su a/a (tasa
  // oficial, ya calculada por el SNB Data Portal).
  {
    id: 'chf_cpi',
    label: 'CPI (Inflación al Consumidor, m/m)',
    shortLabel: 'CPI',
    section: 'inflacion',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'SNB Data Portal (cubo plkopr, índice nacional)',
    sourceUrl: 'https://data.snb.ch/en/topics/uvo/cube/plkopr',
    goodDirection: 'neutral',
    description: 'Variación mensual del CPI general de Suiza, derivada del índice de nivel.',
  },
  {
    id: 'chf_cpi_yoy',
    label: 'CPI Interanual (a/a)',
    shortLabel: 'CPI a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'CHF',
    source: 'SNB Data Portal (cubo plkoprinfla, SFSO inflation según el índice nacional)',
    sourceUrl: 'https://data.snb.ch/en/topics/uvo/cube/plkoprinfla',
    goodDirection: 'neutral',
    description: 'CPI general respecto al mismo mes del año anterior — tasa oficial del SFSO. Verificado: 0.5% para jun-2026, coincide exacto.',
  },
  {
    id: 'chf_core_cpi',
    label: 'Core CPI (m/m)',
    shortLabel: 'Core CPI',
    section: 'inflacion',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'SNB Data Portal (cubo plkoprex, Core inflation 1)',
    sourceUrl: 'https://data.snb.ch/en/topics/uvo/cube/plkoprex',
    goodDirection: 'neutral',
    description: 'CPI subyacente según la definición "Kernanflation 1" del SFSO (la que reportan los agregadores como "Swiss Core CPI"), derivado del índice de nivel.',
  },
  {
    id: 'chf_core_cpi_yoy',
    label: 'Core CPI Interanual (a/a)',
    shortLabel: 'Core CPI a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'CHF',
    source: 'SNB Data Portal (cubo plkoprinfla, SFSO Core inflation 1)',
    sourceUrl: 'https://data.snb.ch/en/topics/uvo/cube/plkoprinfla',
    goodDirection: 'neutral',
    description: 'Core CPI respecto al mismo mes del año anterior. Verificado: 0.3% para jun-2026, coincide exacto con lo reportado.',
  },
  // Empleo — sin fuente automatizable confiable encontrada (ver lección 5).
  {
    id: 'chf_unemployment',
    label: 'Tasa de Desempleo',
    shortLabel: 'Desempleo',
    section: 'empleo',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'line',
    currency: 'CHF',
    source: 'SECO (amstat.ch)',
    sourceUrl: 'https://www.amstat.ch/',
    goodDirection: 'down',
    description: 'Tasa de desempleo registrado de Suiza (definición SECO). Sin API pública encontrada — carga manual.',
  },
  {
    id: 'chf_employment_change',
    label: 'Cambios en el Empleo (t/t)',
    shortLabel: 'Empleo',
    section: 'empleo',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'CHF',
    source: 'BFS (Statistik der Beschäftigten, BESTA)',
    sourceUrl: 'https://www.bfs.admin.ch/bfs/en/home/statistics/work-income/labour-market/labour-market-indicators/employment-indicators-total-economy.html',
    goodDirection: 'up',
    description:
      'Variación trimestral (t/t) del empleo total en Suiza — corregido 14-sep-2026: el formato original ("thousands") no encajaba con lo que BFS realmente publica (variación %, no un conteo absoluto). Sin fuente automatizable — carga manual. Verificado: +0.5% para Q2-2026 (+0.4% en Q1-2026).',
  },
  // Confianza
  {
    id: 'chf_business_confidence',
    label: 'Confianza Empresarial',
    shortLabel: 'Conf. Empresarial',
    section: 'confianza',
    format: 'index',
    frequency: 'monthly',
    chart: 'line',
    currency: 'CHF',
    source: 'KOF Swiss Economic Institute (ETH Zúrich) — KOF Economic Barometer',
    sourceUrl: 'https://kof.ethz.ch/en/forecasts-and-indicators/indicators/kof-economic-barometer.html',
    goodDirection: 'up',
    description:
      'Barómetro de coyuntura del KOF, el indicador líder que se reporta como "Business Confidence" de Suiza. Verificado: 101.2 para jun-2026, coincide exacto con lo reportado.',
  },
  {
    id: 'chf_consumer_confidence',
    label: 'Confianza del Consumidor',
    shortLabel: 'Conf. Consumidor',
    section: 'confianza',
    format: 'index',
    frequency: 'monthly',
    chart: 'line',
    currency: 'CHF',
    source: 'SECO (Konsumentenstimmungsindex)',
    sourceUrl: 'https://www.seco.admin.ch/en/consumer-sentiment',
    goodDirection: 'up',
    description:
      'Índice mensual de sentimiento del consumidor de SECO (Konsumentenstimmungsindex, sin ajuste estacional). Hasta el 3T-2026 el tablero usaba la serie trimestral (feed ks-q.csv, dado de baja): los puntos viejos de la gráfica son trimestrales. Verificado: -36.1 para nov-2026 (-44.9 oct), coincide con el comunicado de SECO del 14-dic-2026 (lección 7).',
  },
  // Crecimiento — PMI van acá (actividad, no confianza pura).
  {
    id: 'chf_pmi_manuf',
    label: 'PMI Manufactura',
    shortLabel: 'PMI Manuf.',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'procure.ch',
    sourceUrl: 'https://www.procure.ch/de/leistungen/pmi.html',
    goodDirection: 'up',
    description: 'PMI manufacturero de Suiza. >50 = expansión, <50 = contracción. Sin API pública — carga manual.',
  },
  // Subcomponentes del PMI (a pedido del usuario, mismo patrón en todas las
  // divisas): precios, producción, nuevas órdenes, empleo.
  {
    id: 'chf_pmi_manuf_new_orders',
    label: 'PMI Manufactura — Nuevas Órdenes',
    shortLabel: 'Nuevas Órdenes',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'procure.ch',
    sourceUrl: 'https://www.procure.ch/de/leistungen/pmi.html',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Manufactura de Suiza. Carga manual.',
    parentId: 'chf_pmi_manuf',
  },
  {
    id: 'chf_pmi_manuf_production',
    label: 'PMI Manufactura — Producción',
    shortLabel: 'Producción',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'procure.ch',
    sourceUrl: 'https://www.procure.ch/de/leistungen/pmi.html',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Manufactura de Suiza. Carga manual.',
    parentId: 'chf_pmi_manuf',
  },
  {
    id: 'chf_pmi_manuf_employment',
    label: 'PMI Manufactura — Empleo',
    shortLabel: 'Empleo',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'procure.ch',
    sourceUrl: 'https://www.procure.ch/de/leistungen/pmi.html',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Manufactura de Suiza. Carga manual.',
    parentId: 'chf_pmi_manuf',
  },
  {
    id: 'chf_pmi_manuf_prices',
    label: 'PMI Manufactura — Precios',
    shortLabel: 'Precios',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'procure.ch',
    sourceUrl: 'https://www.procure.ch/de/leistungen/pmi.html',
    goodDirection: 'neutral',
    description: 'Subcomponente del PMI Manufactura de Suiza. Presión de precios en insumos. Carga manual.',
    parentId: 'chf_pmi_manuf',
  },
  {
    id: 'chf_pmi_serv',
    label: 'PMI Servicios',
    shortLabel: 'PMI Serv.',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'procure.ch',
    sourceUrl: 'https://www.procure.ch/de/leistungen/pmi.html',
    goodDirection: 'up',
    description: 'PMI de servicios de Suiza. Sin API pública — carga manual.',
  },
  {
    id: 'chf_pmi_serv_new_orders',
    label: 'PMI Servicios — Nuevas Órdenes',
    shortLabel: 'Nuevas Órdenes',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'procure.ch',
    sourceUrl: 'https://www.procure.ch/de/leistungen/pmi.html',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Servicios de Suiza. Carga manual.',
    parentId: 'chf_pmi_serv',
  },
  {
    id: 'chf_pmi_serv_business_activity',
    label: 'PMI Servicios — Actividad de Negocios',
    shortLabel: 'Actividad de Negocios',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'procure.ch',
    sourceUrl: 'https://www.procure.ch/de/leistungen/pmi.html',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Servicios de Suiza. Carga manual.',
    parentId: 'chf_pmi_serv',
  },
  {
    id: 'chf_pmi_serv_employment',
    label: 'PMI Servicios — Empleo',
    shortLabel: 'Empleo',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'procure.ch',
    sourceUrl: 'https://www.procure.ch/de/leistungen/pmi.html',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Servicios de Suiza. Carga manual.',
    parentId: 'chf_pmi_serv',
  },
  {
    id: 'chf_pmi_serv_prices',
    label: 'PMI Servicios — Precios',
    shortLabel: 'Precios',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'procure.ch',
    sourceUrl: 'https://www.procure.ch/de/leistungen/pmi.html',
    goodDirection: 'neutral',
    description: 'Subcomponente del PMI Servicios de Suiza. Presión de precios en insumos. Carga manual.',
    parentId: 'chf_pmi_serv',
  },
  {
    id: 'chf_retail_sales',
    label: 'Ventas Minoristas (m/m)',
    shortLabel: 'Ventas Min.',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'BFS (Detailhandelsumsatzindex)',
    sourceUrl: 'https://www.bfs.admin.ch/bfs/en/home/statistics/industry-services/retail-trade.html',
    goodDirection: 'up',
    description: 'Variación mensual del índice de ventas minoristas de Suiza. Sin fuente automatizable encontrada en esta primera pasada — carga manual.',
  },
  {
    id: 'chf_retail_sales_yoy',
    label: 'Ventas Minoristas Interanual (a/a)',
    shortLabel: 'Ventas Min. a/a',
    section: 'crecimiento',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'CHF',
    source: 'BFS (Detailhandelsumsatzindex)',
    sourceUrl: 'https://www.bfs.admin.ch/bfs/en/home/statistics/industry-services/retail-trade.html',
    goodDirection: 'up',
    description: 'Ventas minoristas respecto al mismo mes del año anterior. Carga manual.',
  },
  {
    id: 'chf_gdp_qoq',
    label: 'PIB Trimestral (t/t)',
    shortLabel: 'PIB t/t',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'CHF',
    source: 'SECO (PIB real, ajustado por calendario, estacionalidad y eventos deportivos)',
    sourceUrl: 'https://www.seco.admin.ch/en/gross-domestic-product',
    goodDirection: 'up',
    description:
      'Crecimiento del PIB real de Suiza, variación trimestral (serie "cssa" — la convención que SECO destaca en sus comunicados). Verificado: +0.4% para el primer trimestre de 2026, coincide exacto con lo reportado.',
  },
  {
    id: 'chf_gdp_deflator',
    label: 'Deflactor del PIB',
    shortLabel: 'Deflactor PIB',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'CHF',
    source: 'SECO (PIB nominal / PIB real, ambos "cssa") — derivado',
    sourceUrl: 'https://www.seco.admin.ch/en/gross-domestic-product',
    goodDirection: 'neutral',
    description:
      'Medida de inflación implícita en el PIB de Suiza, variación trimestral — se deriva del cociente PIB nominal/PIB real (el feed de SECO no trae un índice de precios directo para esto). Automatizado 29-ago-2026 (antes de carga manual, sin datos cargados nunca — ver lección 3).',
    parentId: 'chf_gdp_qoq',
  },
  {
    id: 'chf_gdp_consumption',
    label: 'PIB — Consumo',
    shortLabel: 'Consumo',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'CHF',
    source: 'SECO (contribución al PIB, serie "gc_q" cssa — ya calculada por SECO)',
    sourceUrl: 'https://www.seco.admin.ch/en/gross-domestic-product',
    goodDirection: 'up',
    description:
      'Contribución del consumo privado al crecimiento del PIB de Suiza, en puntos porcentuales. Automatizado 29-ago-2026 (antes de carga manual, sin datos cargados nunca — ver lección 3). Verificado: junto con Gasto Público + Inversión + Exportaciones Netas suman exacto el +1.54% del PIB del segundo trimestre de 2026.',
    parentId: 'chf_gdp_qoq',
  },
  {
    id: 'chf_gdp_investment',
    label: 'PIB — Inversión',
    shortLabel: 'Inversión',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'CHF',
    source: 'SECO (contribución al PIB, serie "gc_q" cssa — ya calculada por SECO)',
    sourceUrl: 'https://www.seco.admin.ch/en/gross-domestic-product',
    goodDirection: 'up',
    description:
      'Contribución de la inversión (formación bruta de capital fija + variación de existencias) al crecimiento del PIB de Suiza, en puntos porcentuales. Automatizado 29-ago-2026 (antes de carga manual, sin datos cargados nunca — ver lección 3).',
    parentId: 'chf_gdp_qoq',
  },
  {
    id: 'chf_gdp_government',
    label: 'PIB — Gasto Público',
    shortLabel: 'Gasto Público',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'CHF',
    source: 'SECO (contribución al PIB, serie "gc_q" cssa — ya calculada por SECO)',
    sourceUrl: 'https://www.seco.admin.ch/en/gross-domestic-product',
    goodDirection: 'up',
    description:
      'Contribución del gasto público (consumo de gobierno) al crecimiento del PIB de Suiza, en puntos porcentuales. Automatizado 29-ago-2026 (antes de carga manual, sin datos cargados nunca — ver lección 3).',
    parentId: 'chf_gdp_qoq',
  },
  {
    id: 'chf_gdp_net_exports',
    label: 'PIB — Exportaciones Netas',
    shortLabel: 'Export. Netas',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'CHF',
    source: 'SECO (contribución al PIB, serie "trade_balance" gc_q cssa — ya calculada por SECO)',
    sourceUrl: 'https://www.seco.admin.ch/en/gross-domestic-product',
    goodDirection: 'up',
    description:
      'Contribución de las exportaciones netas (exportaciones menos importaciones) al crecimiento del PIB de Suiza, en puntos porcentuales — el feed de SECO ya trae esta combinación calculada bajo la estructura "trade_balance". Automatizado 29-ago-2026 (antes de carga manual, sin datos cargados nunca — ver lección 3).',
    parentId: 'chf_gdp_qoq',
  },
  {
    id: 'chf_gdp_yoy',
    label: 'PIB Interanual (a/a)',
    shortLabel: 'PIB a/a',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'line',
    currency: 'CHF',
    source: 'SECO (PIB real, ajustado por calendario, estacionalidad y eventos deportivos)',
    sourceUrl: 'https://www.seco.admin.ch/en/gross-domestic-product',
    goodDirection: 'up',
    description: 'PIB real de Suiza respecto al mismo trimestre del año anterior — la cifra de "PIB" usada en el score. Se deriva del nivel (SECO no lo publica como serie directa en este feed).',
  },
  {
    id: 'chf_trade_balance',
    label: 'Balanza Comercial',
    shortLabel: 'Balanza Com.',
    section: 'crecimiento',
    // En millones de CHF (no USD) — se muestra "CHF X.XXB".
    format: 'trade_chf',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'CHF',
    source: 'BAZG / Swiss-Impex (Administración Federal de Aduanas)',
    sourceUrl: 'https://www.bazg.admin.ch/en/swiss-foreign-trade-statistics-total-exports-imports',
    goodDirection: 'up',
    description:
      'Balance de comercio internacional de Suiza, solo bienes (exportaciones menos importaciones), base aduanera — la cifra mensual que reportan los medios. El feed de PIB de SECO trae una serie con el mismo nombre pero es la trimestral de cuentas nacionales (bienes+servicios), un concepto distinto — no usarla acá (ver lección 2). Carga manual.',
  },
];
