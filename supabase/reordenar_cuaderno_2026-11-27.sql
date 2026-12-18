-- Ejecutar el bloque completo con el Cuaderno cerrado.
-- Cada titular conserva su JSON completo y su día se corrige en UTC−4.
do $reordenar$
declare
  movidos integer;
begin
  lock table public.hikman_journal_entries in share row exclusive mode;

  with destinos(titulo, fecha) as (
    values
      ('JPY: BOJ CORE CPI', date '2026-11-25'),
      ('USD: PCE', date '2026-11-25'),
      ('USD: PIB', date '2026-11-25'),
      ('USD: SOLICITUDES POR DESEMPLEO', date '2026-11-25'),
      ('AUD: INVERSION EMPRESARIAL', date '2026-11-25'),
      ('EUR: ACTAS DEL BCE', date '2026-11-26'),
      ('JPY: TOKIO CPI', date '2026-11-26')
  ), titulares_por_mover as (
    select d.fecha, h.titular, h.posicion
    from public.hikman_journal_entries e
    cross join lateral jsonb_array_elements(e.headlines)
      with ordinality as h(titular, posicion)
    join destinos d on d.titulo = translate(
      upper(regexp_replace(btrim(h.titular->>'title'), '[[:space:]]+', ' ', 'g')),
      'ÁÉÍÓÚ', 'AEIOU'
    )
    where e.kind = 'economia' and e.entry_date = date '2026-11-27'
  ), destinos_guardados as (
    insert into public.hikman_journal_entries as destino (id, kind, entry_date, headlines)
    select gen_random_uuid()::text, 'economia', m.fecha,
           jsonb_agg(m.titular order by m.posicion)
    from titulares_por_mover m
    group by m.fecha
    on conflict (kind, entry_date) do update
    set headlines = destino.headlines || coalesce((
          select jsonb_agg(n.titular order by n.posicion)
          from jsonb_array_elements(excluded.headlines)
            with ordinality as n(titular, posicion)
          where not exists (
            select 1
            from jsonb_array_elements(destino.headlines) as previo(titular)
            where previo.titular->>'id' = n.titular->>'id'
          )
        ), '[]'::jsonb),
        updated_at = now()
    returning entry_date
  ), viernes_actualizado as (
    update public.hikman_journal_entries e
    set headlines = coalesce((
          select jsonb_agg(h.titular order by h.posicion)
          from jsonb_array_elements(e.headlines) with ordinality as h(titular, posicion)
          where not exists (select 1 from titulares_por_mover m where m.posicion = h.posicion)
        ), '[]'::jsonb),
        updated_at = now()
    where e.kind = 'economia' and e.entry_date = date '2026-11-27'
      and exists (select 1 from destinos_guardados)
    returning id
  )
  select count(*) into movidos
  from titulares_por_mover
  where exists (select 1 from viernes_actualizado);

  raise notice 'Titulares reubicados: %', movidos;
end;
$reordenar$;
