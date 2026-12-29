-- Segunda parte de los enlaces de atención (aplicada el 2026-12-28). Va aparte porque quita una regla de la tabla ticket (para volver a ponerla
-- con el canal nuevo) y porque la acción «limpiar» borra filas: solo lo que la prueba automática creó para la identidad de prueba (cédula 1000000000).

-- 1. El ticket que nace de un enlace entra por el canal «enlace».
alter table public.ticket drop constraint ticket_canal_check;
alter table public.ticket add constraint ticket_canal_check check (canal in ('correo', 'portal', 'crm', 'enlace'));
update public.ticket set canal = 'enlace' where hilo like 'enlace:%' and canal <> 'enlace';

-- 2. La prueba automática limpia lo que crea.
create or replace function public.atencion_prueba(p_accion text, p_token text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare per uuid := (select id from public.persona where cedula = '1000000000'); e public.enlace; rutas jsonb;
begin
  if per is null then return jsonb_build_object('error', 'falta la identidad de prueba'); end if;
  if p_accion = 'crear' then
    insert into public.enlace (persona_id) values (per) returning * into e;
    return jsonb_build_object('token', e.token);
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
    delete from public.enlace where id = e.id;
    delete from public.ticket where hilo = 'enlace:' || e.id;
    return jsonb_build_object('ok', true, 'rutas', rutas);
  end if;
  return jsonb_build_object('error', 'accion');
end $$;

revoke execute on function public.atencion_prueba(text, text) from public, anon, authenticated;
grant execute on function public.atencion_prueba(text, text) to service_role;
