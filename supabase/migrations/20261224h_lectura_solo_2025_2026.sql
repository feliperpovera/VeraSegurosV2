-- Alcance de la lectura (Felipe, 2026-12-23: "Yo solo necesitaba las pólizas del 2025 al 2026, no de tanto historial").
-- Aplicado en la base con la migración lectura_solo_2025_2026; aquí queda el resumen versionado.
-- 1. config_interna.lectura_desde = '202501': el lector solo trabaja documentos de póliza (carátula, renovación, póliza, certificado, endoso) desde ese mes.
-- 2. Crons: lectura-vigente envía al modelo preciso desde 202501; lectura-historia y lectura-otros quedan apagados (active = false), no borrados.
-- 3. lectura_dificiles() y lectura_mejorar() usan ese mismo alcance; lectura_resumen() le da al CRM las cifras de Gerencia › Agente diario.
-- 4. Lo ya leído de años anteriores (2.554 documentos, US$ 1,30) se queda en la base: no se borra ni se vuelve a enviar.
insert into public.config_interna (k, v) values ('lectura_desde', '202501') on conflict (k) do update set v = excluded.v;
select cron.alter_job(jobid, active := false) from cron.job where jobname in ('lectura-historia', 'lectura-otros');
