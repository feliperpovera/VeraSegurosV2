-- Segunda parte de las cotizaciones por enlace. Va aparte porque quita una regla de la tabla enlace (para volver a ponerla con los tipos nuevos)
-- y porque la acción «limpiar» borra filas: solo lo que la prueba automática creó para la identidad de prueba (cédula 1000000000).

-- 1. Tipos de enlace: el de siniestro y las dos cotizaciones.
alter table public.enlace drop constraint enlace_tipo_check;
alter table public.enlace add constraint enlace_tipo_check check (tipo in ('siniestro', 'cotizacion_salud', 'cotizacion_vida'));

-- 2. La prueba automática crea enlaces de los tres tipos y limpia lo que crea (también la oportunidad de prueba y sus notas).
create or replace function public.atencion_prueba(p_accion text, p_token text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare per uuid := (select id from public.persona where cedula = '1000000000'); e public.enlace; rutas jsonb;
begin
  if per is null then return jsonb_build_object('error', 'falta la identidad de prueba'); end if;
  if p_accion in ('crear', 'crear_salud', 'crear_vida') then
    insert into public.enlace (persona_id, tipo)
    values (per, case p_accion when 'crear_salud' then 'cotizacion_salud' when 'crear_vida' then 'cotizacion_vida' else 'siniestro' end) returning * into e;
    return jsonb_build_object('token', e.token, 'tipo', e.tipo);
  end if;
  select * into e from public.enlace where token = p_token and persona_id = per;
  if not found then return jsonb_build_object('error', 'no'); end if;
  if p_accion = 'vencer' then
    update public.enlace set vence = now() - interval '1 minute' where id = e.id;
    return jsonb_build_object('ok', true);
  elsif p_accion = 'limpiar' then
    rutas := coalesce((select jsonb_agg(a.ruta) from public.siniestro_archivo a where a.siniestro_id = e.siniestro_id), '[]'::jsonb);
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

revoke execute on function public.atencion_prueba(text, text) from public, anon, authenticated;
grant execute on function public.atencion_prueba(text, text) to service_role;
