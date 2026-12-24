-- Alcance de la lectura (Felipe, 2026-12-23).
-- Primero: "Yo solo necesitaba las pólizas del 2025 al 2026, no de tanto historial". Minutos después: "Cuando termines haz 2024" y luego "haz 2023".
-- Aplicado en la base con las migraciones lectura_solo_2025_2026, es_doc_poliza, lectura_suma_2024 y lectura_suma_2023; aquí queda el resumen versionado.
-- 1. config_interna.lectura_desde = '202301': el lector solo trabaja documentos de póliza (carátula, renovación, póliza, certificado, endoso) desde ese mes.
--    config_interna.lectura_precisa_desde = '202501': desde ahí lee el modelo preciso; 2023 y 2024 los lee el económico.
-- 2. Crons: lectura-vigente (Sonnet, desde 202501, solo pólizas); lectura-historia (Haiku, 202301 a 202412, solo pólizas); lectura-otros apagado (active = false), no borrado.
-- 3. es_doc_poliza(nombre): la misma regla por nombre que usa gran_lectura.py, con tildes. documento_cliente.tipo viene de otro clasificador y marcaba recibos y cotizaciones como póliza.
-- 4. lectura_dificiles() y lectura_mejorar() usan ese alcance; la relectura con el modelo preciso va de lo más reciente hacia atrás y solo con lo que quede libre del tope.
-- 5. lectura_resumen() le da al CRM las cifras de Gerencia › Agente diario.
-- 6. Lo ya leído de 2022 hacia atrás (unos 1.200 documentos) se queda en la base: no se borra ni se vuelve a enviar.
insert into public.config_interna (k, v) values ('lectura_desde', '202301'), ('lectura_precisa_desde', '202501') on conflict (k) do update set v = excluded.v;
select cron.alter_job(jobid, active := false) from cron.job where jobname = 'lectura-otros';

create or replace function public.es_doc_poliza(nombre text) returns boolean language sql immutable set search_path to '' as $$
  select case when nombre ~* 'car[aá]tula' then true when nombre ~* 'recibo' then false when nombre ~* 'renovaci' then true when nombre ~* 'cotizaci' then false
    when nombre ~* 'certificad' then true when nombre ~* 'reclamaci|siniestro|c[eé]dula|identificaci|pasaporte' then false when nombre ~* 'p[oó]liza' then true
    when nombre ~* 'contrato' then false when nombre ~* 'endoso' then true else false end $$;
do $$ begin
  assert public.es_doc_poliza('202610-Caratula-Renovacion-X.pdf') and not public.es_doc_poliza('202601-Recibo-Renovacion.pdf') and public.es_doc_poliza('202603-Renovación-Hogar.pdf')
    and not public.es_doc_poliza('202603-Cotizacion-Poliza.pdf') and public.es_doc_poliza('202604-Carátula-NuevoSeguro.pdf') and public.es_doc_poliza('202504-Cancelación-Póliza.pdf')
    and not public.es_doc_poliza('foto.pdf') and not public.es_doc_poliza('202502-ReciboCobro-Poliza4002626.pdf'), 'clasificador';
end $$;
