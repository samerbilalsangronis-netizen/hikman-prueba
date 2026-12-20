import type { IndicatorMeta } from '../types';

// Indicadores de GBP, extraídos de GBP_ENDO_2.xlsx (jul-2026). El workbook
// tenía además 6 hojas que eran restos del Excel de USD (ISM, CPIAUCSL,
// PPIFGS, CPILFESL, PermitsSA, C.Jobs — datos de EE.UU. desde 1939-1960,
// mismo patrón que pasó con el Excel de EUR) — se ignoraron.
//
// A diferencia de EUR (varios indicadores auto vía FRED/Eurostat), acá
// prácticamente todo queda manual: la API vieja de ONS (api.ons.gov.uk) fue
// dada de baja en nov-2024, y la nueva (api.beta.ons.gov.uk) tiene varios
// datasets clave congelados/desactualizados — verificado: cpih01 trae un
// alert explícito "no longer being updated... up to January 2026", y
// retail-sales-index sigue en su versión de feb-2026 pese a que el
// next_release anunciado (27-mar-2026) ya pasó. Automatizar contra eso
// arriesgaría mostrar un dato viejo sin avisar — el bug exacto que este
// proyecto existe para evitar. Pero no TODO el ONS beta está congelado —
// ver lecciones 13/14/15 (LMS y DRSI sí están vivos; "retail-sales-index",
// el dataset viejo, es un id DISTINTO al DRSI actual — no es la misma
// fuente re-verificada, es un dataset nuevo). Automatizables: gbp_boe_rate,
// gbp_trade_balance, gbp_unemployment, gbp_employment_change,
// gbp_wage_incl_bonus_yoy, gbp_wage_excl_bonus_yoy, gbp_retail_sales(_yoy)
// y gbp_core_retail_sales(_yoy) (ver api/gbp-sync.ts).
//
// lección 12 (ago-2026): el usuario reportó "datos de empleo faltantes"
// (evolución trimestral del empleo, evolución del desempleo). Investigado:
// gbp_unemployment tenía carga manual con las fechas desalineadas respecto
// a su propio período de referencia (ej. el dato de la ventana Dic25-Feb26
// estaba guardado bajo la fecha 2026-04 en vez de 2026-02/2026-01) y un
// valor erróneo en 2026-04 (5.0% guardado vs 4.9% real), además de estar
// desactualizado. No existía ningún indicador de nivel/variación de empleo.
// Se automatizó gbp_unemployment vía FRED LRHUTTTTGBM156S (tasa de
// desempleo ILO, LFS, 3 meses móviles) — reemplaza el histórico completo.
// Se agregó gbp_employment_change (nuevo), inicialmente derivado de FRED
// LFEMTTTTGBQ647S (nivel de empleados, trimestral) como diferencia
// t − (t-1). Ver lección 13 para el reemplazo de esa fuente.
//
// lección 13 (ago-2026): el usuario señaló que "Evolución Trimestral del
// Empleo" (agregado en la lección 12) debía ser MENSUAL — investing.com la
// publica como "Employment Change 3M/3M (MoM)": una variación de 3 meses
// contra los 3 meses anteriores, pero PUBLICADA cada mes (ventana móvil),
// no una vez por trimestre. FRED LFEMTTTTGBQ647S solo daba 4 puntos/año.
// Se reemplazó por la serie nativa del ONS que YA es esa variación 3m/3m
// publicada mensualmente (dataset LMS, CDID FV2A) — verificado que el
// dataset SÍ está vivo (releaseDate 2026-08-17, el mismo día), a diferencia
// de cpih01/retail-sales-index.
//
// lección 14 (ago-2026): el usuario reportó que desempleo, evolución del
// empleo y salarios seguían mostrando el dato de un mes atrás (mayo cuando
// el ONS ya había publicado junio). Dos causas distintas, ambas en
// api/gbp-sync.ts:
//   - gbp_unemployment vía FRED (LRHUTTTTGBM156S) tenía varias semanas de
//     retraso frente a la publicación original del ONS — se reemplaza por
//     la serie nativa del ONS (dataset LMS, CDID MGSX), sin ese retraso.
//   - Las series LFS de 3 meses móviles del ONS (MGSX, FV2A) fechan cada
//     punto por el MES MEDIO de su ventana de 3 meses, no por el mes final
//     (la convención de investing.com/FRED que usa el resto del
//     dashboard) — se corrige sumando 1 mes al parsear.
// Se agregó además gbp_wage_incl_bonus_yoy / gbp_wage_excl_bonus_yoy (no
// tenían ninguna automatización) vía ONS KAC3/KAI9 — estas SÍ fechan por
// el mes final directamente, sin el desfase de las series LFS.
//
// lección 15 (ago-2026): el usuario pidió actualizar Ventas Minoristas,
// agregar la interanual y buscar el histórico completo. gbp_retail_sales/
// gbp_core_retail_sales estaban de carga manual — se investigó de nuevo si
// había API disponible (el header de este archivo decía que el dataset de
// ventas minoristas del ONS estaba congelado, verificado meses atrás bajo
// el id "retail-sales-index"). Resultó que el dataset VIVO actual tiene
// otro id, "DRSI" ("Retail Sales Index"), con releaseDate del mismo día
// (20-ago-2026) — no es el mismo dataset frozen re-chequeado, es uno
// distinto. Se automatizaron los 4 indicadores (m/m y a/a, headline y
// subyacente) vía ONS DRSI (CDID J5EC/J5EB/J45W/J45U — todas "All
// Business", volumen, desestacionalizado). A diferencia de las series LFS
// (lección 14), DRSI fecha cada punto por el mes real sin desfase de
// ventana móvil — no hace falta ningún shift. Verificado contra el
// comunicado oficial de julio-2026: -0.5% m/m headline, coincide exacto.
export const GBP_INDICATORS: IndicatorMeta[] = [
  // Tasas / BoE — a diferencia de la Fed y el BCE, el BoE mueve una sola
  // tasa (Bank Rate), no un corredor. Único indicador GBP automatizado.
  {
    id: 'gbp_boe_rate',
    label: 'Bank Rate del BoE',
    shortLabel: 'BoE Rate',
    section: 'tasas',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'area',
    currency: 'GBP',
    source: 'Bank of England (IADB: IUDBEDR)',
    sourceUrl: 'https://www.bankofengland.co.uk/monetary-policy/the-interest-rate-bank-rate',
    goodDirection: 'neutral',
    description: 'Tasa de referencia del Banco de Inglaterra — la única tasa oficial (a diferencia del corredor de 3 tasas del BCE).',
  },
  // Inflación
  {
    id: 'gbp_cpi',
    label: 'CPI (Inflación al Consumidor, m/m)',
    shortLabel: 'CPI',
    section: 'inflacion',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/economy/inflationandpriceindices/bulletins/consumerpriceinflation/latest',
    goodDirection: 'neutral',
    description: 'Variación mensual del Índice de Precios al Consumidor del Reino Unido. Sin API confiable — carga manual.',
  },
  {
    id: 'gbp_cpi_yoy',
    label: 'CPI Interanual (a/a)',
    shortLabel: 'CPI a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/economy/inflationandpriceindices/bulletins/consumerpriceinflation/latest',
    goodDirection: 'neutral',
    description: 'Variación del CPI respecto al mismo mes del año anterior — la cifra "titular" de inflación del Reino Unido. Carga manual.',
  },
  {
    id: 'gbp_core_cpi',
    label: 'Core CPI (m/m)',
    shortLabel: 'Core CPI',
    section: 'inflacion',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/economy/inflationandpriceindices/bulletins/consumerpriceinflation/latest',
    goodDirection: 'neutral',
    description: 'CPI subyacente del Reino Unido, excluye energía, alimentos, alcohol y tabaco. Carga manual.',
  },
  {
    id: 'gbp_core_cpi_yoy',
    label: 'Core CPI Interanual (a/a)',
    shortLabel: 'Core CPI a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/economy/inflationandpriceindices/bulletins/consumerpriceinflation/latest',
    goodDirection: 'neutral',
    description: 'CPI subyacente respecto al mismo mes del año anterior. Carga manual.',
  },
  // Empleo
  {
    id: 'gbp_unemployment',
    label: 'Tasa de Desempleo',
    shortLabel: 'Desempleo',
    section: 'empleo',
    format: 'pct1',
    frequency: 'monthly',
    // El ONS publica el trimestre móvil a mediados del 2.º mes siguiente
    // (ej. 3m a oct → 15-dic): sin esto la insignia marca 'desactualizado'
    // un dato que está al día.
    lagDays: 35,
    chart: 'line',
    currency: 'GBP',
    source: 'Office for National Statistics (dataset LMS, CDID MGSX)',
    sourceUrl: 'https://www.ons.gov.uk/employmentandlabourmarket/peoplenotinwork/unemployment/timeseries/mgsx/lms',
    goodDirection: 'down',
    description: 'Tasa de desempleo del Reino Unido (ILO), promedio móvil de 3 meses. Automatizado directo desde la API del ONS (más al día que FRED) — ver lección 14.',
  },
  {
    id: 'gbp_employment_change',
    label: 'Evolución del Empleo (3m/3m)',
    shortLabel: 'Empleo 3m/3m',
    section: 'empleo',
    format: 'thousands',
    frequency: 'monthly',
    // El ONS publica el trimestre móvil a mediados del 2.º mes siguiente
    // (ej. 3m a oct → 15-dic): sin esto la insignia marca 'desactualizado'
    // un dato que está al día.
    lagDays: 35,
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics (dataset LMS, CDID FV2A)',
    sourceUrl: 'https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/employmentandemployeetypes/timeseries/fv2a/lms',
    goodDirection: 'up',
    description: 'Variación del número de personas empleadas en el Reino Unido, ventana móvil de 3 meses contra los 3 meses anteriores — publicada mensualmente ("Employment Change 3M/3M" en investing.com). Automatizado directo desde la API del ONS — ver lección 13.',
  },
  {
    id: 'gbp_ccc',
    label: 'Variación del Claimant Count (CCC)',
    shortLabel: 'CCC',
    section: 'empleo',
    format: 'thousands',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/employmentandemployeetypes/bulletins/uklabourmarket/latest',
    goodDirection: 'down',
    description: 'Variación mensual de personas que reclaman beneficios por desempleo. Un aumento es una señal negativa (más gente sin trabajo). Carga manual.',
  },
  {
    id: 'gbp_wage_incl_bonus_yoy',
    label: '% Salario + Bonus Interanual',
    shortLabel: 'Salario +Bonus a/a',
    section: 'empleo',
    format: 'pct',
    frequency: 'monthly',
    // El ONS publica el trimestre móvil a mediados del 2.º mes siguiente
    // (ej. 3m a oct → 15-dic): sin esto la insignia marca 'desactualizado'
    // un dato que está al día.
    lagDays: 35,
    chart: 'line',
    currency: 'GBP',
    source: 'Office for National Statistics (dataset LMS, CDID KAC3)',
    sourceUrl: 'https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/earningsandworkinghours/timeseries/kac3/lms',
    goodDirection: 'up',
    description: 'Crecimiento interanual del salario promedio semanal (Average Weekly Earnings), Total Pay, incluyendo bonos. Automatizado directo desde la API del ONS — ver lección 14.',
  },
  {
    id: 'gbp_wage_excl_bonus_yoy',
    label: '% Salario - Bonus Interanual',
    shortLabel: 'Salario -Bonus a/a',
    section: 'empleo',
    format: 'pct',
    frequency: 'monthly',
    // El ONS publica el trimestre móvil a mediados del 2.º mes siguiente
    // (ej. 3m a oct → 15-dic): sin esto la insignia marca 'desactualizado'
    // un dato que está al día.
    lagDays: 35,
    chart: 'line',
    currency: 'GBP',
    source: 'Office for National Statistics (dataset LMS, CDID KAI9)',
    sourceUrl: 'https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/earningsandworkinghours/timeseries/kai9/lms',
    goodDirection: 'up',
    description: 'Crecimiento interanual del salario promedio semanal (Average Weekly Earnings), Regular Pay, excluyendo bonos — mide mejor la tendencia subyacente. Automatizado directo desde la API del ONS — ver lección 14.',
  },
  // Confianza / Sentimiento
  {
    id: 'gbp_consumer_confidence',
    label: 'Confianza del Consumidor (GfK)',
    shortLabel: 'GfK Confianza',
    section: 'confianza',
    format: 'index',
    frequency: 'monthly',
    chart: 'line',
    currency: 'GBP',
    source: 'GfK Consumer Confidence Barometer',
    sourceUrl: 'https://www.gfk.com/press',
    goodDirection: 'up',
    description: 'Barómetro de confianza del consumidor del Reino Unido. Encuesta privada, sin API pública — carga manual.',
  },
  // Crecimiento (PMI van acá, no a confianza — son indicadores de actividad)
  {
    id: 'gbp_pmi_manuf_flash',
    label: 'PMI Manufactura (Flash)',
    shortLabel: 'PMI Manuf.',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'PMI manufacturero preliminar del Reino Unido. >50 = expansión, <50 = contracción. Sin API pública — carga manual.',
    releaseStage: 'preliminar',
  },
  // Subcomponentes del PMI Flash (a pedido del usuario, mismo patrón en
  // todas las divisas): precios, producción, nuevas órdenes, empleo.
  {
    id: 'gbp_pmi_manuf_flash_new_orders',
    label: 'PMI Manufactura (Flash) — Nuevas Órdenes',
    shortLabel: 'Nuevas Órdenes',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Manufactura Flash. Carga manual.',
    parentId: 'gbp_pmi_manuf_flash',
    releaseStage: 'preliminar',
  },
  {
    id: 'gbp_pmi_manuf_flash_production',
    label: 'PMI Manufactura (Flash) — Producción',
    shortLabel: 'Producción',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Manufactura Flash. Carga manual.',
    parentId: 'gbp_pmi_manuf_flash',
    releaseStage: 'preliminar',
  },
  {
    id: 'gbp_pmi_manuf_flash_employment',
    label: 'PMI Manufactura (Flash) — Empleo',
    shortLabel: 'Empleo',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Manufactura Flash. Carga manual.',
    parentId: 'gbp_pmi_manuf_flash',
    releaseStage: 'preliminar',
  },
  {
    id: 'gbp_pmi_manuf_flash_prices',
    label: 'PMI Manufactura (Flash) — Precios',
    shortLabel: 'Precios',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'neutral',
    description: 'Subcomponente del PMI Manufactura Flash. Presión de precios en insumos. Carga manual.',
    parentId: 'gbp_pmi_manuf_flash',
    releaseStage: 'preliminar',
  },
  {
    id: 'gbp_pmi_serv_flash',
    label: 'PMI Servicios (Flash)',
    shortLabel: 'PMI Serv.',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'PMI de servicios preliminar del Reino Unido. >50 = expansión, <50 = contracción. Sin API pública — carga manual.',
    releaseStage: 'preliminar',
  },
  {
    id: 'gbp_pmi_serv_flash_new_orders',
    label: 'PMI Servicios (Flash) — Nuevas Órdenes',
    shortLabel: 'Nuevas Órdenes',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Servicios Flash. Carga manual.',
    parentId: 'gbp_pmi_serv_flash',
    releaseStage: 'preliminar',
  },
  {
    id: 'gbp_pmi_serv_flash_business_activity',
    label: 'PMI Servicios (Flash) — Actividad de Negocios',
    shortLabel: 'Actividad de Negocios',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Servicios Flash. Carga manual.',
    parentId: 'gbp_pmi_serv_flash',
    releaseStage: 'preliminar',
  },
  {
    id: 'gbp_pmi_serv_flash_employment',
    label: 'PMI Servicios (Flash) — Empleo',
    shortLabel: 'Empleo',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Servicios Flash. Carga manual.',
    parentId: 'gbp_pmi_serv_flash',
    releaseStage: 'preliminar',
  },
  {
    id: 'gbp_pmi_serv_flash_prices',
    label: 'PMI Servicios (Flash) — Precios',
    shortLabel: 'Precios',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'neutral',
    description: 'Subcomponente del PMI Servicios Flash. Presión de precios en insumos. Carga manual.',
    parentId: 'gbp_pmi_serv_flash',
    releaseStage: 'preliminar',
  },
  {
    id: 'gbp_retail_sales',
    label: 'Ventas Minoristas (m/m)',
    shortLabel: 'Ventas Min.',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics (dataset DRSI, CDID J5EC)',
    sourceUrl: 'https://www.ons.gov.uk/businessindustryandtrade/retailindustry/timeseries/j5ec/drsi',
    goodDirection: 'up',
    description: 'Variación mensual del volumen de ventas minoristas del Reino Unido (todo el comercio, incl. combustible, desestacionalizado). Automatizado directo desde la API del ONS — ver lección 15. Verificado: +0.5% para agosto-2026, coincide exacto con el comunicado oficial.',
  },
  {
    id: 'gbp_retail_sales_yoy',
    label: 'Ventas Minoristas Interanual (a/a)',
    shortLabel: 'Ventas Min. a/a',
    section: 'crecimiento',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'GBP',
    source: 'Office for National Statistics (dataset DRSI, CDID J5EB)',
    sourceUrl: 'https://www.ons.gov.uk/businessindustryandtrade/retailindustry/timeseries/j5eb/drsi',
    goodDirection: 'up',
    description: 'Ventas minoristas respecto al mismo mes del año anterior. Automatizado directo desde la API del ONS — ver lección 15. Verificado: +2.4% para agosto-2026 (julio quedó revisado a +1.2%, la ONS revisa este dato mes a mes).',
  },
  {
    id: 'gbp_core_retail_sales',
    label: 'Ventas Minoristas Subyacentes (m/m)',
    shortLabel: 'Ventas Subyac.',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics (dataset DRSI, CDID J45W)',
    sourceUrl: 'https://www.ons.gov.uk/businessindustryandtrade/retailindustry/timeseries/j45w/drsi',
    goodDirection: 'up',
    description: 'Ventas minoristas excluyendo combustible. Automatizado directo desde la API del ONS — ver lección 15. Verificado: +0.6% para agosto-2026.',
  },
  {
    id: 'gbp_core_retail_sales_yoy',
    label: 'Ventas Minoristas Subyacentes Interanual (a/a)',
    shortLabel: 'Ventas Subyac. a/a',
    section: 'crecimiento',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'GBP',
    source: 'Office for National Statistics (dataset DRSI, CDID J45U)',
    sourceUrl: 'https://www.ons.gov.uk/businessindustryandtrade/retailindustry/timeseries/j45u/drsi',
    goodDirection: 'up',
    description: 'Ventas minoristas subyacentes respecto al mismo mes del año anterior. Automatizado directo desde la API del ONS — ver lección 15. Verificado: +2.7% para agosto-2026 (julio quedó revisado a +1.8%).',
  },
  {
    id: 'gbp_productivity',
    label: 'Productividad Laboral (t/t)',
    shortLabel: 'Productividad',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/labourproductivity/bulletins/labourproductivity/latest',
    goodDirection: 'up',
    description: 'Variación trimestral de la productividad laboral (producción por hora trabajada) del Reino Unido. Carga manual.',
  },
  // GDP — el Excel lo trae pero no está en el score (Resumen GBP no lo
  // incluye). Se agrega igual como informativo, mismo patrón que eur_gdp_*.
  {
    id: 'gbp_gdp_mom',
    label: 'PIB Mensual (m/m)',
    shortLabel: 'PIB m/m',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'monthly',
    // El PIB mensual sale ~6 semanas después del mes (oct → 11-dic).
    lagDays: 35,
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/economy/grossdomesticproductgdp/bulletins/gdpmonthlyestimateuk/latest',
    goodDirection: 'up',
    description: 'El Reino Unido, a diferencia de EE.UU. y la Eurozona, publica una estimación de PIB mensual (no solo trimestral). Carga manual.',
  },
  {
    id: 'gbp_gdp_deflator',
    label: 'Deflactor del PIB',
    shortLabel: 'Deflactor PIB',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/economy/grossdomesticproductgdp/bulletins/gdpmonthlyestimateuk/latest',
    goodDirection: 'neutral',
    description: 'Medida de inflación implícita en el PIB del Reino Unido. Subcomponente de PIB Mensual. Carga manual.',
    parentId: 'gbp_gdp_mom',
  },
  {
    id: 'gbp_gdp_consumption',
    label: 'PIB — Consumo',
    shortLabel: 'Consumo',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/economy/grossdomesticproductgdp/bulletins/gdpmonthlyestimateuk/latest',
    goodDirection: 'up',
    description: 'Contribución del consumo privado al crecimiento del PIB de el Reino Unido. Carga manual.',
    parentId: 'gbp_gdp_mom',
  },
  {
    id: 'gbp_gdp_investment',
    label: 'PIB — Inversión',
    shortLabel: 'Inversión',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/economy/grossdomesticproductgdp/bulletins/gdpmonthlyestimateuk/latest',
    goodDirection: 'up',
    description: 'Contribución de la inversión (formación bruta de capital) al crecimiento del PIB de el Reino Unido. Carga manual.',
    parentId: 'gbp_gdp_mom',
  },
  {
    id: 'gbp_gdp_government',
    label: 'PIB — Gasto Público',
    shortLabel: 'Gasto Público',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/economy/grossdomesticproductgdp/bulletins/gdpmonthlyestimateuk/latest',
    goodDirection: 'up',
    description: 'Contribución del gasto público al crecimiento del PIB de el Reino Unido. Carga manual.',
    parentId: 'gbp_gdp_mom',
  },
  {
    id: 'gbp_gdp_net_exports',
    label: 'PIB — Exportaciones Netas',
    shortLabel: 'Export. Netas',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'Office for National Statistics',
    sourceUrl: 'https://www.ons.gov.uk/economy/grossdomesticproductgdp/bulletins/gdpmonthlyestimateuk/latest',
    goodDirection: 'up',
    description: 'Contribución de las exportaciones netas (exportaciones menos importaciones) al crecimiento del PIB de el Reino Unido. Carga manual.',
    parentId: 'gbp_gdp_mom',
  },
  {
    id: 'gbp_trade_balance',
    label: 'Balanza Comercial',
    shortLabel: 'Balanza Com.',
    section: 'crecimiento',
    format: 'trade_gbp',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'GBP',
    source: 'FRED (XTNTVA01GBM664S, vía ONS)',
    sourceUrl: 'https://fred.stlouisfed.org/series/XTNTVA01GBM664S',
    goodDirection: 'up',
    description:
      'Balance comercial de bienes (mercancías) del Reino Unido, desestacionalizado — solo bienes, no incluye servicios (a diferencia de la balanza de USD, que sí los incluye). Verificado contra el comunicado de ONS de abril-2026.',
  },
];
