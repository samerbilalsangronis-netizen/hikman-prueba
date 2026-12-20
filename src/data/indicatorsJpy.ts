import type { IndicatorMeta } from '../types';

// Indicadores de JPY. Mismo criterio que CAD/AUD/NZD: la hoja "JPY" del
// Excel compartido (CAD/JPY/AUD/CHF/NZD) solo traía un snapshot puntual
// (Reciente/Anterior/Más Alto/Más Bajo) con datos de 2025 sin serie
// histórica utilizable — se usó solo para identificar QUÉ indicadores
// importan y los pesos del score (hoja DECISIONES); histórico y valor
// actual se reconstruyeron desde cero, verificando cada serie contra el
// comunicado oficial y contra lo que reportan agregadores antes de
// automatizar.
//
// Lecciones de esta divisa — la MÁS automatizada de las no-USD hasta
// ahora (14 de 18 indicadores):
//
// 1. **La API principal de e-Stat (api.e-stat.go.jp) exige un appId
//    registrado** — mismo problema que la Aotearoa Data Explorer de Stats
//    NZ, se descarta. Pero existe una segunda API, distinta y sin key: el
//    "e-Stat Dashboard API" (dashboard.e-stat.go.jp/api/1.0/), pensado
//    para series estándar tipo tablero — de ahí sale CPI, desempleo,
//    empleo, PIB y ventas minoristas. Formato:
//    `dashboard.e-stat.go.jp/api/1.0/Json/getData?IndicatorCode={code}&RegionCode=00000&TimeFrom={periodo}&IsSeasonalAdjustment={1|2}`
//    — `RegionCode=00000` filtra a nivel nacional server-side,
//    `IsSeasonalAdjustment=1` es la serie original (no desestacionalizada)
//    y `2` la desestacionalizada; ambos filtros SÍ funcionan del lado del
//    servidor (a diferencia de lo que pareció en una prueba inicial). El
//    período mensual usa formato `YYYYMM00`, el trimestral `YYYYnQ00`
//    (ej. `20261Q00` = Q1 2026) — usar el formato equivocado no da error,
//    simplemente responde "sin datos".
//
// 2. **A diferencia de RBNZ, el sitio del BOJ (boj.or.jp y
//    stat-search.boj.or.jp) NO está bloqueado** — devuelve 200 sin
//    problema. La tasa de política (uncollateralized overnight call rate,
//    la tasa operativa desde que Japón salió de tasas negativas en
//    mar-2024) se sincroniza de un CSV diario público, serie FM01:
//    `stat-search.boj.or.jp/ssi/mtshtml/csv/fm01_d_1.csv`. El CSV viene en
//    Shift-JIS pero las filas de datos (fecha,valor) son ASCII puro, así
//    que no hace falta decodificar — alcanza con ignorar las líneas de
//    cabecera en japonés. La serie vieja "Basic Loan Rate" (ir01_*, el
//    antiguo tipo de descuento) NO es la tasa operativa actual — no usar.
//
// 3. **El "Core CPI" de Japón es "CPI ex alimentos frescos"**
//    (生鮮食品を除く総合), NO "ex alimentos y energía" (eso es la
//    "core-core CPI" japonesa, una serie aparte) — es la medida que el
//    BOJ target-ea y la que reportan los agregadores como "Japan Core
//    CPI". Se deriva del índice de nivel (con y sin desestacionalizar
//    ambos existen) igual que el CPI general — Japón no publica el % ya
//    calculado como serie del Dashboard para m/m, así que jpy_cpi/
//    jpy_core_cpi/jpy_cpi_yoy/jpy_core_cpi_yoy salen los 4 de derivar
//    niveles (código de índice ...090000 general, ...090010 core).
//    Verificado: CPI general a/a 1.52% calculado (redondea a 1.5%) y Core
//    CPI a/a 1.44% calculado (redondea a 1.4%) para mayo-2026, ambos
//    coinciden exacto con lo reportado.
//
// 4. **Balanza Comercial: el Dashboard de e-Stat tiene una serie con ese
//    nombre pero es la incorrecta** (código de balanza de pagos, no la de
//    aduana que reportan los medios — probado: daba superávit chico
//    cuando el dato real era un déficit grande, signo Y escala mal). La
//    fuente correcta es el CSV público de Aduanas de Japón (Ministry of
//    Finance): `customs.go.jp/toukei/suii/html/data/d41ma.csv` ("World
//    Monthly Data", en miles de yenes) — se calcula Exportaciones menos
//    Importaciones. Los meses todavía no publicados vienen con "0,0", hay
//    que filtrarlos.
//
// 5. **Ventas Minoristas NO tiene versión desestacionalizada en el
//    Dashboard** (solo la serie original/NSA) — a diferencia de CPI/
//    desempleo/PIB. El m/m puede tener ruido estacional real (ej. dic
//    siempre sube fuerte por fin de año). Se deriva igual del nivel
//    (m/m y a/a), documentado como limitación conocida.
//
// 6. **Cambios en el Empleo**: se deriva de "Empleados (ambos sexos)"
//    desestacionalizado del Dashboard (código ...0010010), NO existe un
//    "employment change" mensual como serie separada con la convención
//    m/m que usan el resto de las divisas — Japón reporta más bien el
//    cambio interanual en sus comunicados. Unidad nativa: 万人 (decenas de
//    miles de personas) — se multiplica x10000 para guardar personas
//    crudas. Verificado: nivel de 68.82 millones para mayo-2026, coincide
//    con lo reportado ("employment rose to a record high of 68.82
//    million").
//
// 7. **PIB a/a tampoco viene como serie directa** — se deriva del nivel
//    real (desestacionalizado) comparando 4 trimestres atrás, mismo
//    patrón que AUD/NZD. El t/t SÍ viene directo (código ...040000,
//    desestacionalizado, SIN anualizar — Japón también publica una
//    versión anualizada que no se usa acá para mantener la misma
//    convención "sin anualizar" que el resto de las divisas no-USD).
//    Verificado: t/t 0.5% (coincide exacto con el dato oficial revisado
//    de junio-2026) y a/a 0.32% calculado (~0.3%, cerca del 0.4% que
//    reportan algunos agregadores — la diferencia es normal entre
//    vintages/revisiones, mismo motivo que documenta la lección NZD #7).
//
// 8. Tankan (encuesta de confianza empresarial del propio BOJ) SÍ tiene
//    API/descarga propia en stat-search.boj.or.jp — a diferencia de las
//    encuestas privadas del resto de las divisas. Queda pendiente de
//    integrar (no se automatizó en esta primera pasada); jpy_business_
//    confidence queda manual por ahora, igual que consumer confidence
//    (Gabinete de Japón, sin URL de descarga estable encontrada) y los
//    PMI (S&P Global / au Jibun Bank, privados).
//
// 9. **Salarios (Monthly Labour Survey del MHLW) SÍ están en el Dashboard
//    de e-Stat**, agregados a pedido del usuario (5-ago-2026) — el
//    endpoint getIndicatorInfo (sin key) devuelve el árbol completo de
//    metadata (~9MB de JSON) donde se puede buscar por texto en japonés
//    el nombre del indicador para encontrar su código; así se encontraron
//    `0302020000000030000` (現金給与総額 a/a — ingresos totales) y
//    `0302020003000030010` (所定外給与 a/a — horas extra), ambos YA
//    calculados como % interanual directo (no hace falta derivar de un
//    nivel, a diferencia de CPI/desempleo/PIB). Sin versión
//    desestacionalizada (`IsSeasonalAdjustment=1`, 原数値) — el MHLW no
//    publica una versión ajustada del a/a de salarios, es la convención
//    real que sigue el mercado para este dato. Verificado: ingresos
//    totales +3.6% para abril-2026 (coincide exacto con lo reportado por
//    agregadores) y +3.3% calculado para mayo-2026 vs +3.2% oficial
//    (~0.1pp de margen, mismo tipo de diferencia normal ya documentado
//    en la lección 3). Histórico completo desde 2015-01.
//
// 10. **PPI (equivalente japonés: Corporate Goods Price Index, CGPI,
//     企業物価指数)** no lo publica e-Stat — es un dato del propio BOJ,
//     agregado a pedido del usuario (12-ago-2026). Mismo sitio y mismo
//     formato de CSV plano que ya usamos para la tasa de política (serie
//     FM01), esta vez serie PR01: `stat-search.boj.or.jp/ssi/mtshtml/csv/
//     pr01_m_1.csv`. El archivo trae 9 columnas de datos por fila (4 tasas
//     a/a ya calculadas + 5 niveles, base 2020=100) — la primera columna es
//     "[国内企業物価指数] 総平均（前年比）" (CGPI doméstico, total, a/a),
//     exactamente el "Japan PPI y/y" que reporta la prensa; la quinta
//     columna es su nivel, del que se deriva el m/m (el BOJ no publica el
//     m/m ya calculado, misma limitación que CPI — ver lección 3). El CSV
//     viene en Shift-JIS pero, igual que FM01, las filas de datos son ASCII
//     puro y decodificar como UTF-8 alcanza (los encabezados en japonés
//     simplemente no matchean el regex y se ignoran). Verificado: 7.2% a/a
//     para julio-2026, coincide exacto con lo reportado (venía de 7.3% en
//     junio) — a diferencia del resto de PPI de esta app (siempre
//     derivado), este SÍ es el a/a oficial ya calculado por el BOJ.
//
// 11. **PIB — la prensa/investing.com titula el PIB "interanual" de Japón
//     con la tasa ANUALIZADA del trimestre**, no con una interanual real
//     (comparar contra el mismo trimestre del año pasado) — confirmado
//     18-ago-2026 contra el comunicado oficial del Cabinet Office (PDF
//     "Quarterly Estimates of GDP for April-June 2026", esri.cao.go.jp):
//     Japón reporta oficialmente t/t (0.3% para Q2-2026) y su anualizado
//     ("前期比の年率換算" — qué pasaría si el ritmo del trimestre se
//     repitiera 4 trimestres seguidos: (1+t/t)^4−1, con el t/t SIN
//     redondear, no el 0.3% ya redondeado — verificado: 1.1% para
//     Q2-2026 y 1.9% para Q1-2026, coincide exacto con investing.com y
//     con el PDF oficial), no una interanual real. jpy_gdp_yoy (ya
//     existía, correcta, derivada del nivel real contra 4 trimestres
//     atrás) sigue siendo la interanual real — se agregó
//     jpy_gdp_annualized_qoq aparte para la que efectivamente cita la
//     prensa, sin tocar la que ya estaba bien.
//
//     De paso, revisando el mismo PDF oficial para actualizar los
//     subcomponentes: el Dashboard de e-Stat NO tiene una serie de
//     "contribución al PIB" desglosada por consumo/inversión/gasto
//     público con datos recientes (los códigos por componente con base
//     2011/2015 dejaron de actualizarse) — solo tiene el desglose de 2
//     vías Demanda Externa (exportaciones netas) / Demanda Interna
//     (0705020501000020050, base 2020, SÍ vigente — automatizado acá,
//     coincide exacto con "GDP External Demand" de investing.com: 0.5pp
//     Q2-2026, 0.3pp Q1-2026). jpy_gdp_consumption/investment/government
//     quedaron redefinidos como el crecimiento t/t DEL PROPIO componente
//     (lo que de hecho cita investing.com como "Capital Expenditure QoQ"
//     etc.), no como contribución al PIB — con 5 trimestres de historia
//     real cargados a mano desde el PDF oficial (no hay fuente
//     automatizable vigente para esto). Verificado Q2-2026: Consumo
//     Privado -0.0% (primera caída en 8 trimestres), Inversión (Capital
//     Expenditure / 民間企業設備) -1.2% (coincide exacto con investing.com),
//     Gasto Público +1.6%.
//
// 12. **El "Corporate Services Price Index" (CSPI) que reporta
//     investing.com NO es el mismo dato que jpy_ppi** — a pedido del
//     usuario (26-ago-2026), que preguntó por la diferencia al ver un
//     dato nuevo en el calendario. El CGPI (Corporate Goods Price Index,
//     serie PR01, ya agregado como "PPI") mide precios de BIENES
//     transados entre empresas; el CSPI (Corporate Services Price Index,
//     serie PR02) mide precios de SERVICIOS transados entre empresas
//     (transporte, publicidad, leasing, financieros, etc.) — canasta y
//     release completamente separados del BOJ, mismo sitio/formato de CSV
//     plano (`stat-search.boj.or.jp/ssi/mtshtml/csv/pr02_m_1.csv`). La
//     primera columna de datos es "総平均（前年比）" (promedio total,
//     a/a, YA calculado — el "Japan CSPI y/y" de la prensa); la quinta es
//     su nivel (2020=100), del que se deriva el m/m (igual limitación que
//     CGPI/CPI, el BOJ no publica el m/m como serie separada). Verificado:
//     3.6% a/a para julio-2026, coincide exacto con investing.com (venía
//     de 3.4% en junio).
//
// 13. **Falta agregar el "core-core CPI" de Tokio** — a pedido del usuario
//     (28-ago-2026, con captura de investing.com: "CPI Tokyo Ex Food &
//     Energy" m/m y a/a para agosto-2026). Es una serie DISTINTA de la que
//     excluye solo alimentos frescos (ver lección 3) — esta excluye
//     alimentos frescos Y energía, la "core-core CPI" japonesa que la
//     lección 3 ya mencionaba que existía pero nunca se había agregado. Sí
//     está en el e-Stat Dashboard, mismo patrón que el resto de CPI
//     (índice de nivel, hay que derivar m/m y a/a): código
//     0703010501010090040 ("消費者物価指数（生鮮食品及びエネルギーを除く
//     総合）2020年基準"), encontrado vía el parámetro SearchIndicatorWord
//     de getIndicatorInfo (el Dashboard también tiene el mismo código en
//     base 2015 y uno nuevo en base 2025 — se usa 2020 para mantener
//     consistencia con CPI_LEVEL/CORE_CPI_LEVEL, que ya usan esa base). Con
//     RegionCode=13100 da el desglose de Tokio.
//
// 14. **Se sacó jpy_tokyo_core_cpi_yoy (ex alimentos frescos, Tokio)** — a
//     pedido del usuario (28-ago-2026), que solo quiere la versión "ex
//     alimentos Y energía" de la lección 13 para Tokio, no las dos. El
//     "Core CPI" NACIONAL (jpy_core_cpi/jpy_core_cpi_yoy, también ex
//     alimentos frescos) queda intacto — es la medida que el BOJ target-ea
//     de verdad, no un duplicado del de Tokio.
//
// 15. **Japón cambió la base del IPC de Tokio de 2020=100 a 2025=100 justo
//     en el comunicado del 28-ago-2026** (el propio calendario oficial de
//     stat.go.jp dice "２０２５年基準指数へ切替え" a partir del dato de
//     julio) — descubierto porque el usuario notó que el profesor de
//     economía citaba ~2.0% para "ex alimentos y energía" de agosto,
//     investing.com mostraba 1.4%/1.2%, y la app (todavía en julio) daba
//     2.0%. Verificado contra el PDF oficial
//     (stat.go.jp/data/cpi/sokuhou/tsuki/pdf/kubu.pdf, URL fija, se
//     reemplaza cada mes): el profesor tenía razón (ago: 2.0% a/a para
//     ex alim.+energía, jul: 1.8%) — investing.com mostraba, por lo visto,
//     un dato viejo (1.4%/1.2% coincide con abril/mayo de la serie "ex
//     alimentos frescos", no con agosto/julio de ninguna serie real). nuestro
//     e-Stat Dashboard seguía en los códigos de base 2020
//     (0703010501010090000/...010/...040), que ya no reconcilian exacto con
//     las tasas oficiales recalculadas en base 2025 (julio quedó ~0.2pp
//     distinto del oficial). Los códigos nuevos de base 2025
//     (070301060101009...) existen en el Dashboard pero por ahora solo
//     traen UN punto (julio) — no alcanza para derivar un a/a. Se cargaron
//     julio (corregido) y agosto a mano vía SQL como stopgap (mismo patrón
//     que UMCSENT de USD) — se auto-corrige solo en cuanto el Dashboard
//     acumule histórico en los códigos de base 2025. jpy_cpi/jpy_core_cpi
//     nacionales (CPI_LEVEL/CORE_CPI_LEVEL, también base 2020) tenían el
//     mismo problema, confirmado y corregido de raíz el 19-sep-2026 — ver
//     lección 17.
//
// 16. **jpy_gdp_consumption/investment/government/deflator, automatizados**
//     (8-sep-2026, a pedido del usuario) — la lección 11 decía que no había
//     fuente automatizable vigente para el desglose del PIB por componente,
//     porque el Dashboard de e-Stat efectivamente no lo tiene. Pero el
//     Cabinet Office SÍ publica el desglose completo (consumo/inversión/
//     gobierno/deflactor) en CSVs por release trimestral —
//     esri.cao.go.jp/jp/sna/data_list/sokuhou/files/{año}/qe{código}/tables/
//     {ritu-jk|def-qk}{código}.csv. El problema real era que esa URL cambia
//     de nombre cada trimestre (el código de release, ej. "qe262_2" = 2026
//     Q2 2da estimación) — se resuelve descubriéndolo en runtime desde
//     esri.cao.go.jp/jp/sna/sokuhou/sokuhou_top.html, que SÍ es estable (el
//     Cabinet Office actualiza su contenido cada release manteniendo la
//     URL). Las cabeceras del CSV vienen en japonés (Shift-JIS) pero las
//     filas de datos son ASCII puro, mismo truco que fetchBojRate/fetchCgpi
//     (decodificar como UTF-8 alcanza, las cabeceras simplemente no
//     matchean el regex de fecha y se ignoran). Columnas verificadas contra
//     la revisión oficial del 7-sep-2026 (Q2-2026): consumo 0.0%, capex
//     -0.9%, gasto público +1.7%, deflactor +0.97% t/t — API disparada en
//     vivo contra el CSV real antes de shippear, no solo contra el PDF.
//
// 17. jpy_cpi/jpy_cpi_yoy/jpy_core_cpi/jpy_core_cpi_yoy (CPI NACIONAL)
//     tenían el mismo problema de la leccion 15, confirmado -- el usuario lo
//     noto (19-sep-2026) el mismo dia del comunicado nacional de agosto
//     (stat.go.jp/data/cpi/sokuhou/tsuki/pdf/zenkoku.pdf, 18-sep-2026):
//     general a/a oficial 1.9%, la app mostraba ~2.1% (calculado desde los
//     codigos de base 2020, que ya no reconcilian tras el cambio de base a
//     2025=100 aplicado desde julio-2026). FIX DEFINITIVO (no otro
//     stopgap): los codigos nuevos de base 2025 (0703010601010090000/
//     ...010/...040, mismo patron que la leccion 15 pero con "0601" en vez
//     de "0501") ya tienen historico completo desde 2015 -- verificado en
//     vivo contra el Dashboard antes de shippear. Se migro CPI_LEVEL/
//     CORE_CPI_LEVEL/EX_FOOD_ENERGY_CPI_LEVEL a los codigos nuevos
//     (19-sep-2026), lo que corrige de raiz jpy_cpi/jpy_cpi_yoy/
//     jpy_core_cpi/jpy_core_cpi_yoy y de paso jpy_tokyo_cpi_yoy/
//     jpy_tokyo_core_core_cpi_mom/jpy_tokyo_core_core_cpi_yoy (comparten los
//     mismos codigos base, con RegionCode 13100) -- ya no hace falta el
//     stopgap manual de Tokio de la leccion 15, el sync automatico los va a
//     recalcular bien desde ahora. Verificado con los codigos nuevos contra
//     el PDF oficial: agosto-2026 general 1.9% a/a (exacto), core 1.69%
//     calculado (redondea a 1.7%, exacto) -- julio-2026 general dio 2.0%
//     calculado contra 1.9% oficial (~0.1pp, probablemente ruido de
//     redondeo de un mes, ya que agosto coincidio exacto).
export const JPY_INDICATORS: IndicatorMeta[] = [
  // Tasas / BOJ — una sola tasa operativa (uncollateralized overnight call
  // rate), como el resto de los bancos centrales no-USD.
  {
    id: 'jpy_boj_rate',
    label: 'Tasa del BOJ (objetivo de política)',
    shortLabel: 'BOJ Rate',
    section: 'tasas',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'area',
    currency: 'JPY',
    source: 'Bank of Japan (comunicado de política monetaria)',
    sourceUrl: 'https://www.boj.or.jp/en/mopo/mpmdeci/mpr_2026/index.htm',
    goodDirection: 'neutral',
    description:
      'Objetivo oficial del BOJ para la tasa a un día sin garantía (la cifra que reportan Investing.com y la prensa, ej. 1.50% desde el 21-dic-2026). Carga manual tras cada decisión: período = mes en que entra en vigor. Hasta dic-2026 se mostraba el call rate de mercado (serie FM01, ~1.23% con objetivo 1.25%); los meses viejos del gráfico siguen siendo ese call rate, que va pegado al objetivo.',
    // Una carga por decisión: el "Anterior" es el nivel previo a la última
    // decisión, no el mes anterior.
    stepSeries: true,
  },
  // Inflación — ambas (general y "core" ex alimentos frescos) se derivan
  // del índice de nivel desestacionalizado, m/m y a/a. Ver lección 3.
  {
    id: 'jpy_cpi',
    label: 'CPI (Inflación al Consumidor, m/m)',
    shortLabel: 'CPI',
    section: 'inflacion',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'e-Stat Dashboard (Consumer Price Index, todos los rubros, desestacionalizado)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'neutral',
    description:
      'Variación mensual del CPI general de Japón (índice desestacionalizado). Se deriva del nivel — el Dashboard de e-Stat no publica el % m/m como serie separada.',
  },
  {
    id: 'jpy_cpi_yoy',
    label: 'CPI Interanual (a/a)',
    shortLabel: 'CPI a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (CPI 総合, 前年同月比 oficial, base 2025)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'neutral',
    description: 'CPI general respecto al mismo mes del año anterior, tomado directamente del 前年同月比 oficial del Statistics Bureau (ya calculado, no derivado del índice). Hasta dic-2026 se derivaba del índice desestacionalizado y daba 2.6% para nov-2026 frente al 2.5% oficial. Verificado nov-2026: 2.5%.',
  },
  {
    id: 'jpy_core_cpi',
    label: 'Core CPI — ex Alimentos Frescos (m/m)',
    shortLabel: 'Core CPI',
    section: 'inflacion',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'e-Stat Dashboard (CPI ex alimentos frescos, desestacionalizado)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'neutral',
    description:
      'Medida de inflación subyacente que target-ea el BOJ ("CPI ex alimentos frescos", no "ex alimentos y energía" — esa es otra serie, la "core-core CPI"). Se deriva del nivel.',
  },
  {
    id: 'jpy_core_cpi_yoy',
    label: 'Core CPI Interanual (a/a)',
    shortLabel: 'Core CPI a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (CPI 生鮮食品を除く総合, 前年同月比 oficial, base 2025)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'neutral',
    description: 'Core CPI respecto al mismo mes del año anterior, tomado directamente del 前年同月比 oficial (no derivado del índice). Verificado nov-2026: 2.6%.',
  },
  {
    id: 'jpy_core_core_cpi_yoy',
    label: 'CPI ex Alim. Frescos y Energía (a/a)',
    shortLabel: 'CPI ex A.F.+E. a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (CPI 生鮮食品及びエネルギーを除く総合, nacional, 前年同月比 oficial, base 2025)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'neutral',
    description:
      '"Core-core CPI" nacional (excluye alimentos frescos Y energía) respecto al mismo mes del año anterior — "National CPI Ex Food & Energy (YoY)" en investing.com. Es la medida subyacente que más mira el BOJ. Oficial nov-2026: 2.2%.',
  },
  // CPI de Tokio (23 barrios especiales) — el mismo Dashboard de e-Stat
  // publica el desglose municipal del CPI nacional con el código RegionCode
  // 13100, pero SOLO en valores crudos (sin desestacionalizar, a diferencia
  // del nacional) — coincide con la convención real, el mercado siempre mira
  // el a/a crudo de Tokio, nunca uno desestacionalizado. Se sigue mirando de
  // cerca porque el CPI de Tokio se publica ~3-4 semanas antes que el
  // nacional del mismo mes (es un adelanto, no un dato retrasado) — sirve
  // como el mejor indicador líder disponible de hacia dónde va el CPI
  // nacional del mes siguiente. Solo a/a (no hay m/m que el mercado siga
  // para esta serie, a diferencia del CPI nacional).
  {
    id: 'jpy_tokyo_cpi_yoy',
    label: 'CPI de Tokio Interanual (a/a, adelanto)',
    shortLabel: 'CPI Tokio a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (CPI, desglose municipal Tokio-23-barrios, RegionCode 13100)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'neutral',
    description:
      'CPI general de los 23 barrios especiales de Tokio, adelanto del CPI nacional (se publica ~3-4 semanas antes que el dato nacional del mismo mes). Julio/agosto-2026 cargados a mano como stopgap (1.8%/1.9%) tras el cambio de base del IPC a 2025=100 — ver lección 15, el e-Stat Dashboard todavía no reconcilia exacto con el dato oficial.',
    releaseStage: 'preliminar',
  },
  // "Core-core CPI" de Tokio — ex alimentos frescos Y energía. Reemplaza a
  // jpy_tokyo_core_cpi_yoy (ex alimentos frescos solamente), que se sacó a
  // pedido del usuario — ver lección 14. El Core CPI NACIONAL
  // (jpy_core_cpi/jpy_core_cpi_yoy, ex alimentos frescos) no se tocó.
  {
    id: 'jpy_tokyo_core_core_cpi_mom',
    label: 'CPI de Tokio ex Alim. Frescos y Energía (m/m, adelanto)',
    shortLabel: 'CPI Tokio ex A.F.+E. m/m',
    section: 'inflacion',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'e-Stat Dashboard (CPI ex alimentos frescos y energía, desglose municipal Tokio-23-barrios, RegionCode 13100)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'neutral',
    description:
      'Variación mensual del "core-core CPI" de Tokio (excluye alimentos frescos Y energía, no solo alimentos frescos) — "CPI Tokyo Ex Food & Energy (MoM)" en investing.com. Se deriva del índice de nivel. Julio/agosto-2026 cargados a mano como stopgap (0.3%/0.3%) tras el cambio de base del IPC a 2025=100 — ver lección 15.',
    releaseStage: 'preliminar',
  },
  {
    id: 'jpy_tokyo_core_core_cpi_yoy',
    label: 'CPI de Tokio ex Alim. Frescos y Energía (a/a, adelanto)',
    shortLabel: 'CPI Tokio ex A.F.+E. a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (CPI ex alimentos frescos y energía, desglose municipal Tokio-23-barrios, RegionCode 13100)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'neutral',
    description:
      '"Core-core CPI" de Tokio (excluye alimentos frescos Y energía) respecto al mismo mes del año anterior — "CPI Tokyo Ex Food & Energy (YoY)" en investing.com, adelanto del dato nacional equivalente (que esta app todavía no tiene agregado). Se deriva del índice de nivel. Verificado contra el comunicado oficial (2025=100): 2.0% para agosto-2026, 1.8% para julio — el 1.4%/1.2% que llegó a mostrar investing.com no correspondía a estos meses (ver lección 15).',
    releaseStage: 'preliminar',
  },
  // PPI — equivalente japonés: Corporate Goods Price Index (CGPI) del BOJ,
  // no de e-Stat. Ver lección 10.
  {
    id: 'jpy_ppi',
    label: 'PPI (Índice de Precios Corporativos, m/m)',
    shortLabel: 'PPI',
    section: 'inflacion',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'Bank of Japan (Corporate Goods Price Index, serie PR01, doméstico total)',
    sourceUrl: 'https://www.stat-search.boj.or.jp/index_en.html',
    goodDirection: 'neutral',
    description:
      'Variación mensual del Corporate Goods Price Index (CGPI) doméstico total — el equivalente japonés al PPI. Se deriva del nivel — el BOJ no publica el % m/m como serie separada.',
  },
  {
    id: 'jpy_ppi_yoy',
    label: 'PPI Interanual (a/a)',
    shortLabel: 'PPI a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'Bank of Japan (Corporate Goods Price Index, serie PR01, doméstico total)',
    sourceUrl: 'https://www.stat-search.boj.or.jp/index_en.html',
    goodDirection: 'neutral',
    description:
      'CGPI doméstico total respecto al mismo mes del año anterior — a diferencia del resto de PPI de esta app, este a/a lo publica el BOJ ya calculado (no se deriva). Verificado: 7.2% para julio-2026, coincide exacto con lo reportado (bajó desde 7.3% en junio).',
  },
  // Corporate Services Price Index (CSPI, 企業向けサービス価格指数) — a
  // pedido del usuario (26-ago-2026). NO es el mismo dato que jpy_ppi de
  // arriba: el CGPI (PR01) mide precios de BIENES transados entre empresas,
  // el CSPI (PR02) mide precios de SERVICIOS transados entre empresas
  // (transporte, publicidad, leasing, financieros, etc.) — canasta y
  // release separados del BOJ, ver lección 12. Se agrega junto al PPI, sin
  // reemplazarlo.
  {
    id: 'jpy_cspi',
    label: 'CSPI (Índice de Precios de Servicios Corporativos, m/m)',
    shortLabel: 'CSPI',
    section: 'inflacion',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'Bank of Japan (Corporate Services Price Index, serie PR02, promedio total)',
    sourceUrl: 'https://www.stat-search.boj.or.jp/index_en.html',
    goodDirection: 'neutral',
    description:
      'Variación mensual del Corporate Services Price Index (CSPI) — precios de servicios transados entre empresas (transporte, publicidad, leasing, financieros, etc.), distinto del CGPI (jpy_ppi, que es de bienes). Se deriva del nivel — el BOJ no publica el % m/m como serie separada.',
  },
  {
    id: 'jpy_cspi_yoy',
    label: 'CSPI Interanual (a/a)',
    shortLabel: 'CSPI a/a',
    section: 'inflacion',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'Bank of Japan (Corporate Services Price Index, serie PR02, promedio total)',
    sourceUrl: 'https://www.stat-search.boj.or.jp/index_en.html',
    goodDirection: 'neutral',
    description:
      'CSPI (promedio total) respecto al mismo mes del año anterior — el BOJ lo publica ya calculado (no se deriva). Verificado: 3.6% para julio-2026, coincide exacto con investing.com (venía de 3.4% en junio).',
  },
  // Empleo
  {
    id: 'jpy_unemployment',
    label: 'Tasa de Desempleo',
    shortLabel: 'Desempleo',
    section: 'empleo',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (Labour Force Survey, desestacionalizado)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'down',
    description: 'Tasa de desempleo de Japón, serie desestacionalizada. Verificado: 2.5% para mayo-2026, coincide con lo reportado.',
  },
  {
    id: 'jpy_employment_change',
    label: 'Cambios en el Empleo',
    shortLabel: 'Empleo',
    section: 'empleo',
    format: 'thousands',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'e-Stat Dashboard (Labour Force Survey, desestacionalizado)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description:
      'Variación mensual del empleo total, en miles de personas — derivado del nivel de empleados desestacionalizado (Japón no publica esta variación como serie m/m separada). Verificado: nivel de 68.82 millones para mayo-2026, coincide con lo reportado.',
  },
  // Salarios (毎月勤労統計調査 — Monthly Labour Survey del MHLW). A diferencia
  // del resto de indicadores de esta sección (derivados de un nivel), el
  // Dashboard de e-Stat SÍ publica el a/a ya calculado como serie propia para
  // estos dos — no hace falta derivar nada. Series sin desestacionalizar
  // (原数値, IsSeasonalAdjustment=1) — el MHLW no publica una versión
  // desestacionalizada del a/a de salarios, es la convención real que sigue
  // el mercado para este dato.
  {
    id: 'jpy_wage_yoy',
    label: 'Ingresos Salariales Totales (a/a)',
    shortLabel: 'Salarios a/a',
    section: 'empleo',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (Monthly Labour Survey — 現金給与総額, sin desestacionalizar)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description:
      'Ingresos salariales en efectivo totales (sueldo regular + horas extra + pagos especiales/bonos) respecto al mismo mes del año anterior. Verificado: +3.6% para abril-2026, coincide exacto con lo reportado; +3.3% calculado para mayo-2026 vs +3.2% oficial (margen normal de ~0.1pp, mismo tipo de diferencia ya documentada para otras series derivadas de JPY).',
  },
  {
    id: 'jpy_overtime_pay_yoy',
    label: 'Pago de Horas Extraordinarias (a/a)',
    shortLabel: 'Horas Extra a/a',
    section: 'empleo',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (Monthly Labour Survey — 所定外給与, sin desestacionalizar)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description:
      'Pago de horas extraordinarias (所定外給与) respecto al mismo mes del año anterior — el BOJ lo sigue de cerca como indicador adelantado de la demanda de trabajo real (a diferencia de los ingresos totales, no incluye bonos estacionales que distorsionan la lectura mes a mes).',
  },
  // Confianza — sin automatizar en esta primera pasada (ver lección 8).
  {
    id: 'jpy_business_confidence',
    label: 'Confianza Empresarial',
    shortLabel: 'Conf. Empresarial',
    section: 'confianza',
    format: 'index',
    frequency: 'quarterly',
    chart: 'line',
    currency: 'JPY',
    source: 'BOJ Tankan Survey',
    sourceUrl: 'https://www.boj.or.jp/en/statistics/tk/index.htm',
    goodDirection: 'up',
    description:
      'Índice de difusión (DI) de la encuesta Tankan del BOJ — a diferencia del resto de las divisas, esta encuesta la hace el propio banco central y tiene descarga pública (stat-search.boj.or.jp), pero no se automatizó en esta primera pasada. Carga manual por ahora.',
  },
  {
    id: 'jpy_consumer_confidence',
    label: 'Confianza de los Hogares',
    shortLabel: 'Conf. Hogares',
    section: 'confianza',
    format: 'index',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'Gabinete de Japón (Consumer Confidence Survey)',
    sourceUrl: 'https://www.esri.cao.go.jp/jp/stat/shouhi/shouhi.html',
    goodDirection: 'up',
    description:
      'Índice de confianza del consumidor del Gabinete de Japón (encuesta a ~5.000 hogares) — algunos agregadores (ej. Investing.com) la traducen como "Household Confidence" en vez de "Consumer Confidence", mismo dato. Sin URL de descarga estable encontrada — carga manual.',
  },
  // Crecimiento — PMI van acá (actividad, no confianza pura).
  {
    id: 'jpy_pmi_manuf',
    label: 'PMI Manufactura',
    shortLabel: 'PMI Manuf.',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'au Jibun Bank / S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'PMI manufacturero de Japón. >50 = expansión, <50 = contracción. Sin API pública — carga manual.',
    // Valor por defecto — el mes en curso suele ser el flash hasta que se
    // reemplaza por la final ~1 semana después (el selector Preliminar/
    // Final en Actualizar.tsx pisa esto por punto).
    releaseStage: 'preliminar',
  },
  // Subcomponentes del PMI (a pedido del usuario, mismo patrón en todas las
  // divisas): precios, producción, nuevas órdenes, empleo.
  {
    id: 'jpy_pmi_manuf_new_orders',
    label: 'PMI Manufactura — Nuevas Órdenes',
    shortLabel: 'Nuevas Órdenes',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'au Jibun Bank / S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Manufactura de Japón. Carga manual.',
    parentId: 'jpy_pmi_manuf',
  },
  {
    id: 'jpy_pmi_manuf_production',
    label: 'PMI Manufactura — Producción',
    shortLabel: 'Producción',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'au Jibun Bank / S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Manufactura de Japón. Carga manual.',
    parentId: 'jpy_pmi_manuf',
  },
  {
    id: 'jpy_pmi_manuf_employment',
    label: 'PMI Manufactura — Empleo',
    shortLabel: 'Empleo',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'au Jibun Bank / S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Manufactura de Japón. Carga manual.',
    parentId: 'jpy_pmi_manuf',
  },
  {
    id: 'jpy_pmi_manuf_prices',
    label: 'PMI Manufactura — Precios',
    shortLabel: 'Precios',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'au Jibun Bank / S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'neutral',
    description: 'Subcomponente del PMI Manufactura de Japón. Presión de precios en insumos. Carga manual.',
    parentId: 'jpy_pmi_manuf',
  },
  {
    id: 'jpy_pmi_serv',
    label: 'PMI Servicios',
    shortLabel: 'PMI Serv.',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'au Jibun Bank / S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'PMI de servicios de Japón. Sin API pública — carga manual.',
    releaseStage: 'preliminar',
  },
  {
    id: 'jpy_pmi_serv_new_orders',
    label: 'PMI Servicios — Nuevas Órdenes',
    shortLabel: 'Nuevas Órdenes',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'au Jibun Bank / S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Servicios de Japón. Carga manual.',
    parentId: 'jpy_pmi_serv',
  },
  {
    id: 'jpy_pmi_serv_business_activity',
    label: 'PMI Servicios — Actividad de Negocios',
    shortLabel: 'Actividad de Negocios',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'au Jibun Bank / S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Servicios de Japón. Carga manual.',
    parentId: 'jpy_pmi_serv',
  },
  {
    id: 'jpy_pmi_serv_employment',
    label: 'PMI Servicios — Empleo',
    shortLabel: 'Empleo',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'au Jibun Bank / S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'up',
    description: 'Subcomponente del PMI Servicios de Japón. Carga manual.',
    parentId: 'jpy_pmi_serv',
  },
  {
    id: 'jpy_pmi_serv_prices',
    label: 'PMI Servicios — Precios',
    shortLabel: 'Precios',
    section: 'crecimiento',
    format: 'index',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'au Jibun Bank / S&P Global',
    sourceUrl: 'https://www.pmi.spglobal.com/Public/Home/PressRelease',
    goodDirection: 'neutral',
    description: 'Subcomponente del PMI Servicios de Japón. Presión de precios en insumos. Carga manual.',
    parentId: 'jpy_pmi_serv',
  },
  {
    id: 'jpy_retail_sales',
    label: 'Ventas Minoristas (m/m, sin desestacionalizar)',
    shortLabel: 'Ventas Min. (NSA)',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'e-Stat Dashboard (Current Survey of Commerce, serie original — sin desestacionalizar)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description:
      'Variación mensual de ventas minoristas de Japón, derivada del nivel. A diferencia de CPI/desempleo/PIB, esta serie NO tiene versión desestacionalizada en el Dashboard de e-Stat — puede tener ruido estacional real (ej. diciembre sube fuerte por fin de año). OJO: NO es comparable con el "Retail Sales (MoM)" de investing.com, que es desestacionalizado (oct-2026: +1.8% oficial vs 4.98% de esta serie).',
  },
  {
    id: 'jpy_retail_sales_yoy',
    label: 'Ventas Minoristas Interanual (a/a)',
    shortLabel: 'Ventas Min. a/a',
    section: 'crecimiento',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (Current Survey of Commerce, serie original — sin desestacionalizar)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description: 'Ventas minoristas respecto al mismo mes del año anterior. Verificado: +5.0% calculado para mayo-2026, cerca del +5.3% que reportan agregadores (diferencia normal entre el cálculo desde el nivel y el índice oficial).',
  },
  {
    id: 'jpy_household_spending',
    label: 'Gasto de los Hogares (m/m)',
    shortLabel: 'Gasto Hogares',
    section: 'crecimiento',
    format: 'pct',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'e-Stat Dashboard (Encuesta de Hogares del MIC — hogares de 2+ personas, real, desestacionalizado)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description:
      'Variación mensual del gasto de consumo de hogares de 2+ personas, en términos reales (ajustado por inflación) y desestacionalizado — la misma serie que reportan investing.com/la prensa. Verificado: -6.4% para junio-2026 (vs. +3.7% en mayo), séptimo mes consecutivo de caída interanual.',
  },
  {
    id: 'jpy_household_spending_yoy',
    label: 'Gasto de los Hogares Interanual (a/a)',
    shortLabel: 'Gasto Hogares a/a',
    section: 'crecimiento',
    format: 'pct',
    frequency: 'monthly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (Encuesta de Hogares del MIC — hogares de 2+ personas, real, sin desestacionalizar)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description:
      'Gasto de consumo de hogares de 2+ personas respecto al mismo mes del año anterior, en términos reales. Verificado: -3.3% para junio-2026, la caída más pronunciada de la racha actual (mal clima + conflicto en Irán, según el MIC).',
  },
  {
    id: 'jpy_gdp_qoq',
    label: 'PIB Trimestral (t/t)',
    shortLabel: 'PIB t/t',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'JPY',
    source: 'e-Stat Dashboard (PIB real, desestacionalizado)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description:
      'Crecimiento del PIB real, variación trimestral SIN anualizar (Japón también publica una versión anualizada — no se usa acá para mantener la misma convención que el resto de las divisas no-USD). Verificado: +0.5% para el primer trimestre de 2026, coincide exacto con el dato oficial revisado.',
    releaseStage: 'final',
  },
  // La tasa que efectivamente titulan la prensa e investing.com como "PIB
  // (a/a)" de Japón — es la anualización del t/t (qué pasaría si el ritmo
  // del trimestre se repitiera 4 trimestres seguidos), NO una interanual
  // real. Ver lección 11. jpy_gdp_yoy (más abajo) sigue siendo la
  // interanual real de verdad.
  {
    id: 'jpy_gdp_annualized_qoq',
    label: 'PIB Trimestral Anualizado',
    shortLabel: 'PIB Anualizado',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'JPY',
    source: 'e-Stat Dashboard (PIB real, desestacionalizado) — derivado',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description:
      'La cifra que investing.com y la prensa citan como "PIB (a/a)" de Japón — en realidad es el t/t anualizado ((1+t/t)^4−1), no una interanual real. Se deriva del mismo nivel real que jpy_gdp_qoq/jpy_gdp_yoy. Verificado: +1.1% para el segundo trimestre de 2026, coincide exacto con investing.com y con el comunicado oficial del Cabinet Office (esri.cao.go.jp).',
    releaseStage: 'final',
  },
  {
    id: 'jpy_gdp_deflator',
    label: 'Deflactor del PIB',
    shortLabel: 'Deflactor PIB',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'JPY',
    source: 'Cabinet Office (esri.cao.go.jp) — CSV "def-qk" (deflactor trimestral, nivel 2020=100)',
    sourceUrl: 'https://www.esri.cao.go.jp/en/sna/menu.html',
    goodDirection: 'neutral',
    description:
      'Medida de inflación implícita en el PIB de Japón (t/t) — derivada del nivel del deflactor trimestral (base 2020=100) publicado por el Cabinet Office. Automatizado 8-sep-2026, ver lección 16.',
    parentId: 'jpy_gdp_qoq',
  },
  {
    id: 'jpy_gdp_consumption',
    label: 'PIB — Consumo Privado (t/t)',
    shortLabel: 'Consumo',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'JPY',
    source: 'Cabinet Office (esri.cao.go.jp) — Quarterly Estimates of GDP',
    sourceUrl: 'https://www.esri.cao.go.jp/en/sna/menu.html',
    goodDirection: 'up',
    description:
      'Crecimiento trimestral (t/t) del consumo privado (民間最終消費支出) — su propia variación, no su contribución al PIB total (ver lección 11: el Dashboard de e-Stat no tiene contribución por componente vigente, solo el desglose Demanda Externa/Interna). Automatizado 8-sep-2026 desde el CSV oficial del Cabinet Office (ver lección 16). Verificado: 0.0% para el segundo trimestre de 2026 (revisión del 7-sep-2026, primera caída/estancamiento en 8 trimestres), coincide con lo reportado.',
    parentId: 'jpy_gdp_qoq',
  },
  {
    id: 'jpy_gdp_investment',
    label: 'PIB — Inversión Empresarial / Capex (t/t)',
    shortLabel: 'Capex',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'JPY',
    source: 'Cabinet Office (esri.cao.go.jp) — Quarterly Estimates of GDP',
    sourceUrl: 'https://www.esri.cao.go.jp/en/sna/menu.html',
    goodDirection: 'up',
    description:
      'Crecimiento trimestral (t/t) de la inversión privada no residencial (民間企業設備 — "Capital Expenditure", así lo titula investing.com) — su propia variación, no su contribución al PIB (ver lección 11). Automatizado 8-sep-2026 desde el CSV oficial del Cabinet Office (ver lección 16). Verificado: -0.9% para el segundo trimestre de 2026 (revisión del 7-sep-2026, mejoró desde el preliminar de -1.2%), coincide exacto con lo reportado.',
    parentId: 'jpy_gdp_qoq',
  },
  {
    id: 'jpy_gdp_government',
    label: 'PIB — Gasto Público (t/t)',
    shortLabel: 'Gasto Público',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'JPY',
    source: 'Cabinet Office (esri.cao.go.jp) — Quarterly Estimates of GDP',
    sourceUrl: 'https://www.esri.cao.go.jp/en/sna/menu.html',
    goodDirection: 'up',
    description:
      'Crecimiento trimestral (t/t) del consumo del gobierno (政府最終消費支出) — su propia variación, no su contribución al PIB (ver lección 11). Automatizado 8-sep-2026 desde el CSV oficial del Cabinet Office (ver lección 16). Verificado: +1.7% para el segundo trimestre de 2026 (revisión del 7-sep-2026, desde +1.6% preliminar).',
    parentId: 'jpy_gdp_qoq',
  },
  {
    id: 'jpy_gdp_net_exports',
    label: 'PIB — Exportaciones Netas',
    shortLabel: 'Export. Netas',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'bar',
    currency: 'JPY',
    source: 'e-Stat Dashboard (寄与度・実質・2020年基準)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description:
      'Contribución de las exportaciones netas (Demanda Externa) al crecimiento del PIB de Japón — "GDP External Demand" en investing.com. Automatizado 18-ago-2026 (única contribución por componente que el Dashboard de e-Stat sigue publicando vigente, ver lección 11). Verificado: +0.5pp para el segundo trimestre de 2026, coincide exacto con investing.com y con el comunicado oficial.',
    parentId: 'jpy_gdp_qoq',
  },
  {
    id: 'jpy_gdp_yoy',
    label: 'PIB Interanual (a/a)',
    shortLabel: 'PIB a/a',
    section: 'crecimiento',
    format: 'pct1',
    frequency: 'quarterly',
    chart: 'line',
    currency: 'JPY',
    source: 'e-Stat Dashboard (PIB real, desestacionalizado)',
    sourceUrl: 'https://dashboard.e-stat.go.jp/',
    goodDirection: 'up',
    description:
      'PIB real respecto al mismo trimestre del año anterior — la cifra de "PIB" usada en el score. Se deriva del nivel (Japón no publica esta tasa como serie directa). Verificado: +0.32% calculado para el primer trimestre de 2026.',
    releaseStage: 'final',
  },
  {
    id: 'jpy_trade_balance',
    label: 'Balanza Comercial',
    shortLabel: 'Balanza Com.',
    section: 'crecimiento',
    format: 'trade_jpy',
    frequency: 'monthly',
    chart: 'bar',
    currency: 'JPY',
    source: 'Aduanas de Japón / Ministry of Finance (Trade Statistics)',
    sourceUrl: 'https://www.customs.go.jp/toukei/info/index_e.htm',
    goodDirection: 'up',
    description:
      'Balance de comercio internacional de Japón (exportaciones menos importaciones, base aduanera). El Dashboard de e-Stat tiene una serie con este nombre pero es la de balanza de pagos, no la aduanera que reportan los medios — se usa el CSV directo de Aduanas.',
  },
];
