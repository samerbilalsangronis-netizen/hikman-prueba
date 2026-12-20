-- Copia motivos al Panel de Control desde el Cuaderno del 23 al 27 de noviembre.
-- Ejecutar con el Panel cerrado. Los titulares generales sin divisa quedan
-- en el informe final para revisión. El estímulo chino se carga en AUD y NZD.
do $importar$
declare
  insertados integer;
  sin_divisa text;
begin
  lock table public.currency_bias_reasons in share row exclusive mode;

  with titulares as (
    select btrim(h.titular->>'title') as titulo,
           h.titular->>'id' as id,
           h.titular->>'color' as color,
           e.entry_date,
           h.posicion
    from public.hikman_journal_entries e
    cross join lateral jsonb_array_elements(e.headlines)
      with ordinality as h(titular, posicion)
    where e.kind = 'economia'
      and e.entry_date between date '2026-11-23' and date '2026-11-27'
      and nullif(btrim(h.titular->>'title'), '') is not null
  ), clasificados as (
    select *,
           upper(substring(titulo from '^(...)[[:space:]]*:')) as prefijo,
           case
             when titulo ~* '(^|[^[:alnum:]])(RBA|AUSTRALIA)([^[:alnum:]]|$)' then 'AUD'
             when titulo ~* '(^|[^[:alnum:]])(RBNZ|NUEVA ZELANDA)([^[:alnum:]]|$)' then 'NZD'
             when titulo ~* '(^|[^[:alnum:]])(BOE|BANCO DE INGLATERRA)([^[:alnum:]]|$)' then 'GBP'
             when titulo ~* '(^|[^[:alnum:]])(BCE|ECB)([^[:alnum:]]|$)' then 'EUR'
             when titulo ~* '(^|[^[:alnum:]])(FED|FOMC)([^[:alnum:]]|$)' then 'USD'
             when titulo ~* '(^|[^[:alnum:]])(BOJ|TOKIO)([^[:alnum:]]|$)' then 'JPY'
             when titulo ~* '(^|[^[:alnum:]])(SNB|BNS)([^[:alnum:]]|$)' then 'CHF'
             when titulo ~* '(^|[^[:alnum:]])(BOC|MACKLEM)([^[:alnum:]]|$)' then 'CAD'
           end as divisa_por_titulo,
           titulo ~* '(china.*est[ií]mulo|est[ií]mulo.*chin[ao])' as estimulo_chino
    from titulares
  ), asignados as (
    select c.*,
           case
             when prefijo in ('AUD','CAD','CHF','CNY','EUR','GBP','JPY','NZD','USD') then prefijo
             when estimulo_chino then 'CNY'
             else divisa_por_titulo
           end as divisa
    from clasificados c
  ), candidatos as (
    select divisa,
           case color
             when 'verde_fuerte' then 'hawkish'
             when 'verde_claro' then 'neutral_alcista'
             when 'naranja' then 'neutral_bajista'
             when 'naranja_tenue' then 'neutral_bajista'
             when 'rojo' then 'dovish'
             else 'neutral'
           end as tono,
           btrim(regexp_replace(titulo, '^[[:alpha:]]{3}[[:space:]]*:[[:space:]]*', '')) as motivo,
           coalesce(id, md5(titulo)) as origen,
           entry_date,
           posicion
    from asignados
    where divisa is not null and not (estimulo_chino and divisa in ('AUD', 'NZD'))
    union all
    select divisa, 'neutral_alcista',
           'Estímulo económico de China: posible apoyo a las divisas cíclicas',
           'estimulo-china', date '2026-11-27', 0
    from (values ('AUD'), ('NZD')) as ciclicas(divisa)
  ), normalizados as (
    select *, lower(regexp_replace(motivo, '[[:space:]]+', ' ', 'g')) as clave
    from candidatos
    where motivo <> ''
  ), motivos_unicos as (
    select distinct on (divisa, clave) *
    from normalizados
    order by divisa, clave, entry_date, posicion, origen
  ), guardados as (
    insert into public.currency_bias_reasons (id, currency, label, color)
    select 'cuaderno-2026-11-23:' || divisa || ':' || origen, divisa, motivo, tono
    from motivos_unicos m
    where not exists (
      select 1
      from public.currency_bias_reasons existente
      where existente.currency = m.divisa
        and (
          m.clave = lower(regexp_replace(
            btrim(regexp_replace(existente.label, '^[[:alpha:]]{3}[[:space:]]*:[[:space:]]*', '')),
            '[[:space:]]+', ' ', 'g'
          ))
          or (m.origen = 'estimulo-china' and existente.label ~* '(china.*est[ií]mulo|est[ií]mulo.*chin[ao])')
        )
    )
    order by entry_date, posicion, divisa
    on conflict (id) do nothing
    returning id
  )
  select (select count(*) from guardados),
         (select string_agg(titulo, ' | ' order by entry_date, posicion)
            from asignados where divisa is null)
  into insertados, sin_divisa;

  raise notice 'Motivos agregados: %', insertados;
  if sin_divisa is not null then
    raise notice 'Titulares sin divisa explícita para revisar: %', sin_divisa;
  end if;
end;
$importar$;
