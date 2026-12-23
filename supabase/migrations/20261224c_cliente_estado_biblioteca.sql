-- Estado de cada cliente (Vigente, Asegurado, Por vincular, Histórico), Biblioteca y catálogo de clausulados (Felipe, 2026-12-23).
-- Se aplicó por partes desde la sesión del 23-dic: tabla cliente_estado y función cliente_estado_refrescar(), columnas estado_cliente y estado_motivo al final de cliente_resumen,
-- vistas cliente_estado_resumen y biblioteca_vigencia, tabla clausulado. Aquí queda lo que faltaba para los lotes de clausulados.
alter table public.lectura_lote add column if not exists clase text not null default 'documento';
