-- La semana del resumen se guarda separada de las fechas del ciclo original.
-- El usuario confirmó el USD de la semana del 16 al 22 de noviembre.
do $corregir$
begin
  alter table public.currency_bias_history
    add column if not exists week_start date
    check (extract(isodow from week_start) = 1);

  update public.currency_bias_history
     set week_start = date '2026-11-16'
   where id = 'b202983f-8d29-4fff-9c90-d3bdc9b890aa'
     and currency = 'USD'
     and (started_at at time zone 'America/Caracas')::date = date '2026-11-14'
     and (created_at at time zone 'America/Caracas')::date = date '2026-11-27'
     and week_start is null;

  if not exists (
    select 1 from public.currency_bias_history
    where id = 'b202983f-8d29-4fff-9c90-d3bdc9b890aa'
      and currency = 'USD'
      and week_start = date '2026-11-16'
  ) then
    raise exception 'No se pudo identificar el resumen de USD del 16–22 de noviembre.';
  end if;
end;
$corregir$;
