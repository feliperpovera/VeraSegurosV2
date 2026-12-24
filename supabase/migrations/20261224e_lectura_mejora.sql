-- Mejora con el sobrante (Felipe, 2026-12-23: aprovechar el crédito de API que vence el 26-dic a las 7 p. m. dejando US$ 5 de reserva).
-- Cada media hora se calcula cuánto del tope queda libre después de apartar todo lo que ya está en fila o por llegar
-- (clausulados, correos, respuestas tipo, documentos en fila y lo que el Mac aún alcanza a extraer). Solo ese sobrante se usa
-- en releer con el modelo fuerte las pólizas de 2024 y 2025 que leyó el modelo económico, de la más reciente hacia atrás.
-- Los precios son los mismos estimados con los que la función lectura revisa el tope, así nada de lo apartado se queda sin cupo.
insert into public.config_interna (k, v) values ('lectura_cierre', '2026-12-26 14:00:00-05') on conflict (k) do update set v = excluded.v;

create or replace function public.lectura_mejorar() returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  tope numeric := coalesce((select nullif(v, '')::numeric from public.config_interna where k = 'lectura_tope'), 0);
  cierre timestamptz := (select nullif(v, '')::timestamptz from public.config_interna where k = 'lectura_cierre');
  horas numeric := greatest(extract(epoch from cierre - now()) / 3600, 0);
  gastado numeric := coalesce((select sum(coalesce(usd, estimado)) from public.lectura_lote), 0);
  apartado numeric; libre numeric; n int := 0;
begin
  if cierre is null or horas = 0 then return jsonb_build_object('cerrado', true); end if;
  apartado :=
      (select count(*) from public.clausulado where estado = 'texto') * 0.075
    + (select count(*) from public.correo_ejemplo where estado = 'texto') * 0.000575
    + greatest(32 - (select count(distinct tema || '|' || destinatario) from public.agente_saber), 0) * 0.25
    + (select coalesce(sum(case when relectura or (periodo >= '202511' and coalesce(tipo, 'Otro') in ('Carátula', 'Renovación', 'Póliza', 'Certificado', 'Endoso')) then 0.014145 else 0.00069 end), 0)
         from public.lectura_doc where estado in ('texto', 'imagen', 'error'))
    -- Lo que el Mac aún no ha extraído: todo, hasta que falten pocas horas; desde ahí solo lo que alcanza a salir (5.000 documentos por hora).
    -- Solo cuenta lo que sigue en OneDrive y tiene fecha en el nombre, que es lo que el Mac extrae. La historia vieja cuesta US$ 0,00063 por documento: se aparta a 0,00069.
    + least((select count(*) from public.documento_cliente d where not d.falta and d.ruta ilike '%.pdf' and d.nombre ~ '^20\d\d[-_ ]?(0[1-9]|1[0-2])'
               and not exists (select 1 from public.lectura_doc l where l.ruta = d.ruta)) * 0.00069, horas * 3.45);
  libre := tope - gastado - apartado;
  n := least(floor(libre / 0.014145)::int, 800);
  if n >= 20 then
    update public.lectura_doc d set relectura = true, estado = 'texto'
      from (select u.ruta from (select distinct on (coalesce(l.hash, l.ruta)) l.ruta, l.periodo from public.lectura_doc l
              where l.estado = 'leido' and l.modelo like '%haiku%' and l.texto is not null and not l.relectura and l.periodo >= '202401'
                and coalesce(l.tipo, 'Otro') in ('Carátula', 'Renovación', 'Póliza', 'Certificado', 'Endoso')
                and not exists (select 1 from public.lectura_doc o where o.hash = l.hash and o.ruta <> l.ruta and (o.relectura or o.modelo like '%sonnet%'))
              order by coalesce(l.hash, l.ruta), l.periodo desc) u order by u.periodo desc, u.ruta limit n) x
      where d.ruta = x.ruta;
    get diagnostics n = row_count;
  else n := 0; end if;
  return jsonb_build_object('tope', tope, 'gastado', round(gastado, 2), 'apartado', round(apartado, 2), 'libre', round(libre, 2), 'marcados', n);
end $$;
revoke execute on function public.lectura_mejorar() from public, anon, authenticated;
select cron.schedule('lectura-mejora', '14,44 * * * *', 'select public.lectura_mejorar()');
