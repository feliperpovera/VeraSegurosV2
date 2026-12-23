-- Documentos que el Mac no pudo leer de una: escaneados (van por OCR local) y con clave (abren con la cédula del cliente). La función le entrega al Mac la lista y las cédulas a probar.
create function public.lectura_dificiles() returns table (ruta text, estado text, cedulas text[]) language sql stable security definer set search_path to '' as $$
  select l.ruta, l.estado, case when l.estado = 'clave' then array(select distinct z.c from (
      select p.cedula c from public.persona p where p.id = coalesce(dc.persona_id, pe.id)
      union select a.cedula from public.poliza_asegurado a where a.persona_id = coalesce(dc.persona_id, pe.id)
      union select q.datos ->> 'documento' from public.poliza q where q.persona_id = coalesce(dc.persona_id, pe.id)) z where z.c ~ '^\d{5,}$') end
  from public.lectura_doc l left join public.documento_cliente dc on dc.ruta = l.ruta
    left join lateral (select p.id from public.persona p where p.carpeta = split_part(l.ruta, '/', 1) limit 1) pe on dc.persona_id is null
  where l.estado in ('imagen', 'clave') order by l.periodo desc nulls last limit 3000 $$;
revoke execute on function public.lectura_dificiles() from public, anon, authenticated;
