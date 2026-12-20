-- Borra los valores de la Balanza Comercial de China que escribió el sync
-- automático (chinadata.live), que no coinciden con Aduanas/Investing.
-- Tras correrlo, el gráfico usa la semilla del repo (datos oficiales hasta
-- nov-2026) y desde ahí la serie es de carga manual en Actualizar Datos.
-- Idempotente: se puede correr más de una vez sin efecto extra.
-- Solo toca indicator_overrides y solo la fila de cny_trade_balance.
delete from indicator_overrides where indicator_id = 'cny_trade_balance';
