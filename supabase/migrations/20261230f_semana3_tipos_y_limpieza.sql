-- Segunda parte de la semana 3. Va aparte porque quita una regla de la tabla enlace (para volver a ponerla con el tipo nuevo)
-- y porque las acciones de limpieza borran filas: solo lo que las pruebas automáticas crearon para la identidad de prueba (cédula 1000000000).

-- 1. Tipos de enlace: siniestro y las tres cotizaciones.
alter table public.enlace drop constraint enlace_tipo_check;
alter table public.enlace add constraint enlace_tipo_check check (tipo in ('siniestro', 'cotizacion_salud', 'cotizacion_vida', 'cotizacion_empresarial'));

-- 2. La prueba de los enlaces crea también el empresarial y, al limpiar, devuelve las rutas de todos los archivos para borrarlos del cubo.
create or replace function public.atencion_prueba(p_accion text, p_token text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare per uuid := (select id from public.persona where cedula = '1000000000'); e public.enlace; rutas jsonb;
begin
  if per is null then return jsonb_build_object('error', 'falta la identidad de prueba'); end if;
  if p_accion in ('crear', 'crear_salud', 'crear_vida', 'crear_empresarial') then
    insert into public.enlace (persona_id, tipo)
    values (per, case p_accion when 'crear_salud' then 'cotizacion_salud' when 'crear_vida' then 'cotizacion_vida' when 'crear_empresarial' then 'cotizacion_empresarial' else 'siniestro' end) returning * into e;
    return jsonb_build_object('token', e.token, 'tipo', e.tipo, 'id', e.id);
  end if;
  select * into e from public.enlace where token = p_token and persona_id = per;
  if not found then return jsonb_build_object('error', 'no'); end if;
  if p_accion = 'vencer' then
    update public.enlace set vence = now() - interval '1 minute' where id = e.id;
    return jsonb_build_object('ok', true);
  elsif p_accion = 'limpiar' then
    rutas := coalesce((select jsonb_agg(x.ruta) from (select a.ruta from public.siniestro_archivo a where a.siniestro_id = e.siniestro_id
                                                     union all select b.ruta from public.enlace_archivo b where b.enlace_id = e.id) x), '[]'::jsonb);
    delete from public.tarea where clave = 'enlace:' || e.id;
    delete from public.siniestro where id = e.siniestro_id;
    delete from public.evento where persona_id = per and oportunidad_id = e.oportunidad_id;
    delete from public.oportunidad where id = e.oportunidad_id and persona_id = per and origen = 'prueba';
    delete from public.enlace where id = e.id;
    delete from public.ticket where hilo = 'enlace:' || e.id;
    return jsonb_build_object('ok', true, 'rutas', rutas);
  end if;
  return jsonb_build_object('error', 'accion');
end $$;

-- 3. La prueba del portal limpia las solicitudes que la identidad de prueba creó desde que empezó (las de demostración, anteriores, se quedan).
create or replace function public.portal_prueba(p_accion text, p_desde timestamptz default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare per uuid := (select id from public.persona where cedula = '1000000000'); claves text[]; n int;
begin
  if per is null then return jsonb_build_object('error', 'falta la identidad de prueba'); end if;
  if p_accion <> 'limpiar' or p_desde is null then return jsonb_build_object('error', 'accion'); end if;
  select coalesce(array_agg('portal:' || s.id), '{}') into claves from public.portal_solicitud s where s.doc = '1000000000' and s.creado >= p_desde;
  delete from public.tarea where clave = any(claves);
  delete from public.evento where persona_id = per and canal = 'portal' and creado >= p_desde;
  delete from public.portal_solicitud where doc = '1000000000' and creado >= p_desde;
  get diagnostics n = row_count;
  delete from public.ticket where hilo = any(claves);
  return jsonb_build_object('ok', true, 'solicitudes', n);
end $$;

revoke execute on function public.atencion_prueba(text, text), public.portal_prueba(text, timestamptz) from public, anon, authenticated;
grant execute on function public.atencion_prueba(text, text), public.portal_prueba(text, timestamptz) to service_role;
