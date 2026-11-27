-- Cuaderno de Economía: reubica los titulares cargados el viernes 27
-- según el día acordado en UTC−4. Cada titular conserva su JSON completo.
begin;

-- Evita escrituras concurrentes durante el traslado. Ejecutar con el
-- Cuaderno cerrado y volver a abrirlo después para recargar los datos.
lock table public.hikman_journal_entries in share row exclusive mode;

create temporary table titulares_por_mover on commit drop as
with destinos(titulo, fecha) as (
  values
    ('JPY: BOJ CORE CPI', date '2026-11-25'),
    ('USD: PCE', date '2026-11-25'),
    ('USD: PIB', date '2026-11-25'),
    ('USD: SOLICITUDES POR DESEMPLEO', date '2026-11-25'),
    ('AUD: INVERSION EMPRESARIAL', date '2026-11-25'),
    ('EUR: ACTAS DEL BCE', date '2026-11-26'),
    ('JPY: TOKIO CPI', date '2026-11-26')
)
select d.fecha, h.titular, h.posicion
from public.hikman_journal_entries e
cross join lateral jsonb_array_elements(e.headlines)
  with ordinality as h(titular, posicion)
join destinos d on d.titulo = translate(
  upper(regexp_replace(btrim(h.titular->>'title'), '[[:space:]]+', ' ', 'g')),
  'ÁÉÍÓÚ', 'AEIOU'
)
where e.kind = 'economia' and e.entry_date = date '2026-11-27';

insert into public.hikman_journal_entries as destino (id, kind, entry_date, headlines)
select gen_random_uuid()::text, 'economia', m.fecha,
       jsonb_agg(m.titular order by m.posicion)
from titulares_por_mover m
group by m.fecha
on conflict (kind, entry_date) do update
set headlines = destino.headlines || excluded.headlines,
    updated_at = now();

update public.hikman_journal_entries e
set headlines = coalesce((
      select jsonb_agg(h.titular order by h.posicion)
      from jsonb_array_elements(e.headlines) with ordinality as h(titular, posicion)
      where not exists (select 1 from titulares_por_mover m where m.posicion = h.posicion)
    ), '[]'::jsonb),
    updated_at = now()
where e.kind = 'economia' and e.entry_date = date '2026-11-27'
  and exists (select 1 from titulares_por_mover);

select fecha as fecha_utc_menos_4, titular->>'title' as titular_movido
from titulares_por_mover
order by fecha, posicion;

commit;
